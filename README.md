# MilteHain

**Less planning. More meeting.**

MilteHain helps a group choose a restaurant or café that is convenient for everyone. One person starts a meetup, friends add where they are coming from and what they like, and the group can explore Swiggy Dineout options together.

![A simple walkthrough: plan a meetup, add preferences, invite friends, and choose a place](docs/how-it-works.svg)

## How it works

1. **Plan a meetup.** Add your name, group size, a day and an easy-to-pick time, plus your starting area.
2. **Add preferences.** Choose food, budget, venue and transport preferences.
3. **Invite friends.** Share the meetup link. Friends open it on their own phone, add their own location and preferences, and everyone sees the same lobby update in near real time.
4. **Choose a place.** Browse restaurants from Swiggy Dineout, compare the available details and travel estimates, then check table availability.

## Try it on your computer

You need Node.js 18 or newer. From the project folder, run:

```sh
npm start
```

Then open [http://localhost:4173](http://localhost:4173).

There are no packages to install for the basic app.

## Multi-device sync

Meetups are stored on the server, so an invite link works on any device:

- `POST /api/meetups` creates a meetup and returns an unguessable meetup id plus a one-time **owner token** (kept in the organizer's browser; only its hash is stored server-side).
- `GET /api/meetups/:id` returns a privacy-preserving view — participant names, ready status, meetup details and the chosen venue. Exact starting locations, coordinates and preferences are only returned when the request carries the organizer's `x-owner-token` header.
- `POST /api/meetups/:id/join` adds a friend; `POST /api/meetups/:id/select` (owner token required) confirms the venue.
- The lobby polls every few seconds, so the organizer sees friends become ready without refreshing.
- If the API is unreachable (for example opening the files without the server), the app falls back to the old browser-only behaviour.

### Storage

No database setup is needed to start. By default meetups persist to a JSON file (`DATA_FILE` env var, or `./data/meetups.json`) with an in-memory cache — fine for a single-instance host, but lost if the host's disk is ephemeral and the service redeploys.

For persistence across restarts, create a free [Upstash Redis](https://upstash.com) database and set two environment variables; the server then stores each meetup in Redis with a 30-day TTL instead:

```sh
UPSTASH_REDIS_REST_URL=https://<your-db>.upstash.io
UPSTASH_REDIS_REST_TOKEN=<token>
```

Meetups expire after 30 days either way.

## Deploy on Render

A `render.yaml` blueprint is included:

1. Push this repo to GitHub.
2. On [Render](https://render.com), choose **New → Blueprint** and select the repo. Render creates the web service from `render.yaml` (Node, no build step, `node server.js`, health check on `/`). `PORT` is provided by Render automatically.
3. Optional but recommended: in the service's **Environment** tab, set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (see Storage above). Without them, meetups use `/tmp` file storage and reset on redeploy.
4. Open the Render URL, create a meetup, and share the invite link — it works across devices.

The Swiggy OAuth callback is derived from the public origin of each request, so no callback URL needs configuring when the domain changes; sign-in returns to the deployed site automatically.

## Swiggy Dineout sign-in

Choose **Plan a Meetup** to connect to Swiggy Dineout. Swiggy opens its sign-in page in your browser and returns you to MilteHain after authentication. Restaurant searches, venue details and booking availability use Swiggy’s Dineout MCP tools.

The app does not receive a Swiggy profile name or dietary preferences, so you enter those yourself. Your name is remembered in this browser to make the next meetup quicker.

## What this version does and doesn’t do

- Meetups sync across devices through the server API (see Multi-device sync). Without Upstash env vars, storage is a JSON file on the host, so meetups can be lost on redeploy on ephemeral disks.
- Swiggy sign-in access tokens stay in the running server’s memory; restarting the server means signing in again. Swiggy may rate-limit requests during development.
- Dineout restaurant results and details are real when the Swiggy connection succeeds. Venue distance and individual route times are estimates; when the exact restaurant location cannot be found, the app uses a locality or midpoint estimate.
- Free table reservations can be submitted in the app after you confirm the booking. Paid pre-book deals that require UPI checkout are not implemented yet.
- Location suggestions and route estimates use public OpenStreetMap services. Participant map pins are approximate.
- Demo recommendations are fictional and are labeled as demo data. They should not be used for real-world directions.

## Project files

- `app.js` — screens, meetup flow, preferences and Dineout results.
- `server.js` — web server, meetup sync API, and Swiggy OAuth/MCP requests.
- `render.yaml` — Render deployment blueprint.
- `styles.css` — responsive styling.
- `index.html` — app page and map assets.
- `docs/how-it-works.svg` — visual product walkthrough used above.

## Privacy and credentials

Do not commit `.env` files, access tokens, session dumps or logs. `.gitignore` excludes common local secret and runtime files. The current prototype keeps Swiggy access tokens in server memory rather than writing them to the project.

Meetup names, preferences and locations are stored on the server so the group can sync. Exact locations and coordinates are only returned to the organizer (owner-token holder); friends see names, ready status and the chosen venue. Meetups expire after 30 days. Your browser also keeps a local cache and your owner token — clearing site data removes organizer access on that device.

## Status

This is an early MVP. Invitations now sync across devices; for anything beyond friends-and-family use it would still want rate limiting, abuse controls and a managed database.
