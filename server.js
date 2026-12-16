import http from 'node:http';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
const root = path.dirname(fileURLToPath(import.meta.url));
const types = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml' };
const sessions=new Map(), pending=new Map(), callback='http://localhost:4173/api/swiggy/callback', base='https://mcp.swiggy.com';
function publicOrigin(req){const forwarded=req.headers['x-forwarded-host'];const host=forwarded||req.headers.host||'localhost:4173';const proto=req.headers['x-forwarded-proto']||'http';if(/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)&&!/:\d+$/.test(host))return 'http://localhost:4173';return `${proto}://${host}`}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
async function readBody(req,limit=65536){let s='',n=0;for await(const c of req){n+=c.length;if(n>limit){const e=new Error('Request body too large');e.status=413;throw e}s+=c}if(!s)return{};try{return JSON.parse(s)}catch{const e=new Error('Invalid JSON');e.status=400;throw e}}
async function mcpCall(token,name,args){const headers={'content-type':'application/json','accept':'application/json, text/event-stream','authorization':`Bearer ${token}`};let r=await fetch(base+'/dineout',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:randomBytes(8).toString('hex'),method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'miltehain',version:'1.0.0'}}})});if(!r.ok)throw Error(`Swiggy MCP initialize failed (${r.status})`);const sid=r.headers.get('mcp-session-id');const text=await r.text();let init;try{init=JSON.parse(text)}catch{init={}}if(init.error)throw Error(init.error.message||'Swiggy MCP initialize failed');const h={...headers,'mcp-protocol-version':init.result?.protocolVersion||'2025-03-26'};if(sid)h['mcp-session-id']=sid;await fetch(base+'/dineout',{method:'POST',headers:h,body:JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})});const call=await fetch(base+'/dineout',{method:'POST',headers:h,body:JSON.stringify({jsonrpc:'2.0',id:randomBytes(8).toString('hex'),method:'tools/call',params:{name,arguments:args}})});const body=await call.text();if(!call.ok)throw Error(`Swiggy Dineout request failed (${call.status})`);let parsed;try{parsed=JSON.parse(body)}catch{const match=body.split('\n').find(x=>x.startsWith('data: '));parsed=match?JSON.parse(match.slice(6)):null}if(parsed?.error)throw Error(parsed.error.message||'Swiggy Dineout request failed');const result=parsed?.result||{};if(result.isError)throw Error(result.content?.map(x=>x.text).join(' ')||'Swiggy Dineout tool error');let data=result.structuredContent;if(!data){const t=result.content?.find(x=>x.type==='text')?.text;if(t){try{data=JSON.parse(t)}catch{data={message:t}}}}data=data||result;return data.data&&Object.keys(data).length<4?data.data:data}
// ---- Meetup sync API (multi-device) ----
// Storage: Upstash Redis via REST when UPSTASH_REDIS_REST_URL/TOKEN are set
// (survives restarts/deploys), otherwise a JSON file (DATA_FILE env or
// ./data/meetups.json) with an in-memory cache. File storage is fine for a
// single-instance host; it does not survive redeploys on ephemeral disks.
const MEETUP_TTL_SECONDS=30*24*60*60;
const upstashUrl=(process.env.UPSTASH_REDIS_REST_URL||'').replace(/\/$/,'');
const upstashToken=process.env.UPSTASH_REDIS_REST_TOKEN||'';
const useUpstash=Boolean(upstashUrl&&upstashToken);
const dataFile=process.env.DATA_FILE||path.join(root,'data','meetups.json');
let fileCache=null,fileWriteQueue=Promise.resolve();
async function loadFileStore(){
  if(fileCache)return fileCache;
  try{fileCache=JSON.parse(await readFile(dataFile,'utf8'))||{}}catch{fileCache={}}
  return fileCache;
}
function saveFileStore(){
  const snapshot=JSON.stringify(fileCache);
  fileWriteQueue=fileWriteQueue.then(async()=>{
    await mkdir(path.dirname(dataFile),{recursive:true});
    const tmp=dataFile+'.tmp';
    await writeFile(tmp,snapshot);
    await rename(tmp,dataFile);
  }).catch(e=>console.error('meetup store write failed:',e.message));
  return fileWriteQueue;
}
const meetupKey=id=>`miltehain:meetup:${id}`;
async function storeGetMeetup(id){
  if(useUpstash){
    const r=await fetch(`${upstashUrl}/get/${encodeURIComponent(meetupKey(id))}`,{headers:{authorization:`Bearer ${upstashToken}`}});
    if(!r.ok)throw Error(`Meetup storage unavailable (${r.status})`);
    const j=await r.json();
    return j.result?JSON.parse(j.result):null;
  }
  const all=await loadFileStore();
  const m=all[id]||null;
  if(m&&m.created&&Date.now()-m.created>MEETUP_TTL_SECONDS*1000){delete all[id];saveFileStore();return null}
  return m?structuredClone(m):null;
}
async function storeSetMeetup(m){
  if(useUpstash){
    const r=await fetch(`${upstashUrl}/set/${encodeURIComponent(meetupKey(m.id))}?EX=${MEETUP_TTL_SECONDS}`,
      {method:'POST',headers:{authorization:`Bearer ${upstashToken}`,'content-type':'text/plain'},body:JSON.stringify(m)});
    if(!r.ok)throw Error(`Meetup storage unavailable (${r.status})`);
    return;
  }
  const all=await loadFileStore();
  all[m.id]=structuredClone(m);
  await saveFileStore();
}
// Validation / sanitisation helpers
const cleanStr=(v,max=120)=>typeof v==='string'?v.trim().slice(0,max):'';
const cleanBool=v=>v===true;
const cleanStrArray=(v,maxItems=10,maxLen=40)=>Array.isArray(v)?v.map(x=>cleanStr(x,maxLen)).filter(Boolean).slice(0,maxItems):[];
function cleanCoords(v){
  if(!v||typeof v!=='object')return null;
  const latitude=Number(v.latitude),longitude=Number(v.longitude);
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude))return null;
  if(latitude<-90||latitude>90||longitude<-180||longitude>180)return null;
  return {latitude,longitude};
}
function cleanParticipant(v,owner=false){
  if(!v||typeof v!=='object')return null;
  const name=cleanStr(v.name,40),location=cleanStr(v.location,200);
  if(!name||!location)return null;
  return {
    id:randomBytes(9).toString('base64url'),
    name,location,coordinates:cleanCoords(v.coordinates),
    food:cleanStrArray(v.food),strictVeg:cleanBool(v.strictVeg),
    alcohol:cleanStr(v.alcohol,40)||'Alcohol optional',
    budget:cleanStr(v.budget,40)||'Flexible',strictBudget:cleanBool(v.strictBudget),
    venue:cleanStr(v.venue,40)||'Any place',transport:cleanStr(v.transport,40)||'Car',
    ...(owner?{owner:true}:{}),
  };
}
function cleanVenue(v){
  if(!v||typeof v!=='object')return null;
  const name=cleanStr(v.name,120);
  if(!name)return null;
  const out={name};
  for(const k of ['id','type','area','locality','address','rating','cost','why','cuisine','tag','distance','url']){
    const val=v[k];
    if(typeof val==='string'&&val.trim())out[k]=val.trim().slice(0,300);
    else if(typeof val==='number'&&Number.isFinite(val))out[k]=val;
  }
  if(Array.isArray(v.times))out.times=v.times.map(Number).filter(Number.isFinite).slice(0,30).map(n=>Math.round(n));
  return out;
}
const hashToken=t=>createHash('sha256').update(String(t)).digest('hex');
function isOwner(req,m){
  const token=req.headers['x-owner-token'];
  if(!token||!m.ownerTokenHash)return false;
  const a=Buffer.from(hashToken(token)),b=Buffer.from(m.ownerTokenHash);
  return a.length===b.length&&timingSafeEqual(a,b);
}
function fullMeetup(m){const{ownerTokenHash,...rest}=m;return rest}
function redactedMeetup(m){
  // Privacy-preserving view for friends: no exact locations, coordinates or
  // preferences — just names/ready status, meetup meta and the chosen venue.
  return {
    id:m.id,name:m.name,organizer:m.organizer,expected:m.expected,
    when:m.when,whenLabel:m.whenLabel,status:m.status,created:m.created,
    selected:m.selected||null,
    participants:(m.participants||[]).map(p=>({id:p.id,name:p.name,...(p.owner?{owner:true}:{})})),
  };
}
async function handleMeetupApi(req,res,pathname){
  const match=pathname.match(/^\/api\/meetups(?:\/([A-Za-z0-9_-]+)(?:\/(join|select))?)?$/);
  if(!match)return false;
  const [,meetupId,action]=match;
  try{
    if(!meetupId){
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'}),true;
      const body=await readBody(req,32768);
      const organizer=cleanStr(body.organizer,40);
      const rawParticipants=Array.isArray(body.participants)?body.participants.slice(0,30):[];
      const participants=rawParticipants.map((p,i)=>cleanParticipant(p,i===0)).filter(Boolean);
      if(!organizer||!participants.length)
        return json(res,400,{error:'Organizer name and starting location are required'}),true;
      const expectedRaw=Math.round(Number(body.expected));
      const ownerToken=randomBytes(24).toString('base64url');
      const meetup={
        id:randomBytes(12).toString('base64url'),
        name:cleanStr(body.name,80)||`${organizer}'s meetup`,
        organizer,
        expected:Number.isFinite(expectedRaw)?Math.min(30,Math.max(2,expectedRaw)):2,
        when:cleanStr(body.when,40)||'Flexible',
        whenLabel:cleanStr(body.whenLabel,80)||'Flexible',
        participants,status:'open',created:Date.now(),selected:null,
        ownerTokenHash:hashToken(ownerToken),
      };
      await storeSetMeetup(meetup);
      return json(res,201,{meetup:fullMeetup(meetup),ownerToken}),true;
    }
    const meetup=await storeGetMeetup(meetupId);
    if(!meetup)return json(res,404,{error:'Meetup not found'}),true;
    if(!action){
      if(req.method!=='GET')return json(res,405,{error:'Method not allowed'}),true;
      return json(res,200,{meetup:isOwner(req,meetup)?fullMeetup(meetup):redactedMeetup(meetup)}),true;
    }
    if(action==='join'){
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'}),true;
      const cap=Math.min((meetup.expected||2)+5,30);
      if((meetup.participants||[]).length>=cap)return json(res,409,{error:'This meetup is full'}),true;
      const body=await readBody(req,32768);
      const participant=cleanParticipant(body.participant||body,false);
      if(!participant)return json(res,400,{error:'Your name and starting location are required'}),true;
      meetup.participants=[...(meetup.participants||[]),participant];
      await storeSetMeetup(meetup);
      return json(res,201,{meetup:redactedMeetup(meetup),participantId:participant.id}),true;
    }
    if(action==='select'){
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'}),true;
      if(!isOwner(req,meetup))return json(res,403,{error:'Only the organizer can choose the venue'}),true;
      const body=await readBody(req,32768);
      const selected=cleanVenue(body.selected||body.venue||body);
      if(!selected)return json(res,400,{error:'A venue with a name is required'}),true;
      meetup.selected=selected;
      meetup.status='confirmed';
      await storeSetMeetup(meetup);
      return json(res,200,{meetup:fullMeetup(meetup)}),true;
    }
    return json(res,404,{error:'Not found'}),true;
  }catch(e){
    return json(res,e.status||500,{error:e.message||'Something went wrong'}),true;
  }
}
function activeSession(req){const sid=req.headers.cookie?.match(/mh-session=([^;]+)/)?.[1];return sessions.get(sid)}
http.createServer(async (req,res) => {
  const pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(pathname.startsWith('/api/meetups')&&await handleMeetupApi(req,res,pathname))return;
  if(pathname==='/api/swiggy/status'&&req.method==='GET')return json(res,200,{connected:sessions.has(req.headers.cookie?.match(/mh-session=([^;]+)/)?.[1]||'' )});
  if(pathname==='/api/swiggy/connect'&&req.method==='POST'){
    try{const body=await readBody(req),existing=activeSession(req);if(existing&&existing.expires>Date.now())return json(res,200,{alreadyConnected:true});const meta=await (await fetch(base+'/.well-known/oauth-authorization-server')).json();const redirectUri=`${publicOrigin(req)}/api/swiggy/callback`;const reg=await fetch(meta.registration_endpoint||base+'/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:'MilteHain local',redirect_uris:[redirectUri],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'})});const client=await reg.json();if(!reg.ok)throw Error(client.error_description||client.error||'Swiggy client registration failed');const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url'),state=randomBytes(24).toString('base64url');const returnTo=typeof body.returnTo==='string'&&body.returnTo.startsWith('/')&&!body.returnTo.startsWith('//')?body.returnTo:(body.meetup?`/meetup/${body.meetup}`:'/create');pending.set(state,{verifier,clientId:client.client_id,redirectUri,returnTo,meetup:body.meetup});const url=new URL(meta.authorization_endpoint||base+'/auth/authorize');url.search=new URLSearchParams({response_type:'code',client_id:client.client_id,redirect_uri:redirectUri,code_challenge:challenge,code_challenge_method:'S256',state,scope:'mcp:tools'});return json(res,200,{authorizeUrl:url.toString()})}catch(e){return json(res,502,{error:e.message})}}
  if(pathname==='/api/swiggy/callback'&&req.method==='GET'){
    try{const u=new URL(req.url,'http://localhost'),state=u.searchParams.get('state'),code=u.searchParams.get('code'),p=pending.get(state);if(!p||!code)throw Error('Swiggy sign-in state is missing or expired. Start again.');pending.delete(state);const meta=await(await fetch(base+'/.well-known/oauth-authorization-server')).json();const tokenRes=await fetch(meta.token_endpoint||base+'/auth/token',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({grant_type:'authorization_code',code,code_verifier:p.verifier,redirect_uri:p.redirectUri,client_id:p.clientId})});const token=await tokenRes.json();if(!tokenRes.ok)throw Error(token.error_description||token.error||'Swiggy token exchange failed');const sid=randomBytes(24).toString('base64url');sessions.set(sid,{...token,clientId:p.clientId,expires:Date.now()+(token.expires_in||432000)*1000});res.writeHead(302,{Location:p.returnTo||'/create', 'Set-Cookie':`mh-session=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`});return res.end()}catch(e){res.writeHead(302,{Location:`/create?swiggy_error=${encodeURIComponent(e.message)}`});return res.end()}}
  if(pathname==='/api/dineout/search'&&req.method==='POST'){
    const sid=req.headers.cookie?.match(/mh-session=([^;]+)/)?.[1],session=sessions.get(sid);if(!session)return json(res,401,{error:'Connect Swiggy Dineout first.'});try{const body=await readBody(req),data=await mcpCall(session.access_token,'search_restaurants_dineout',{latitude:Number(body.latitude),longitude:Number(body.longitude),query:body.query||'restaurants cafes'});return json(res,200,data)}catch(e){return json(res,502,{error:e.message})}}
  if(pathname==='/api/dineout/details'&&req.method==='POST'||pathname==='/api/dineout/slots'&&req.method==='POST'||pathname==='/api/dineout/book'&&req.method==='POST'){
    const session=activeSession(req);if(!session)return json(res,401,{error:'Connect Swiggy Dineout first.'});try{const b=await readBody(req);let name,args;if(pathname.endsWith('/details')){name='get_restaurant_details';args={restaurantId:b.restaurantId,latitude:Number(b.latitude),longitude:Number(b.longitude)}}else if(pathname.endsWith('/slots')){name='get_available_slots';args={restaurantId:b.restaurantId,date:b.date,latitude:Number(b.latitude),longitude:Number(b.longitude)}}else{name='book_table';args={restaurantId:b.restaurantId,slotId:b.slotId,itemId:b.itemId,reservationTime:Number(b.reservationTime),guestCount:Number(b.guestCount),latitude:Number(b.latitude),longitude:Number(b.longitude)}}const result=await mcpCall(session.access_token,name,args);return json(res,200,result)}catch(e){return json(res,502,{error:e.message})}}
  if(pathname==='/api/dineout/locations'&&req.method==='GET'){const session=activeSession(req);if(!session)return json(res,401,{error:'Connect Swiggy Dineout first.'});try{return json(res,200,await mcpCall(session.access_token,'get_saved_locations',{}))}catch(e){return json(res,502,{error:e.message})}}
  if(pathname==='/api/swiggy/disconnect'&&req.method==='POST'){const sid=req.headers.cookie?.match(/mh-session=([^;]+)/)?.[1];sessions.delete(sid);res.writeHead(200,{'Set-Cookie':'mh-session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'});return json(res,200,{ok:true})}
  if(pathname.startsWith('/data/')||pathname==='/server.js'||pathname==='/package.json'||pathname.startsWith('/.')){res.writeHead(404);return res.end('Not found')}
  const file = pathname === '/' ? 'index.html' : pathname.replace(/^\//,'');
  try { const data = await readFile(path.join(root,file)); res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'}); res.end(data); }
  catch { try { const data = await readFile(path.join(root,'index.html')); res.writeHead(200,{'Content-Type':types['.html']}); res.end(data); } catch {res.writeHead(404);res.end('Not found')} }
}).listen(process.env.PORT||4173,()=>console.log(`MilteHain running at http://localhost:${process.env.PORT||4173}`));
