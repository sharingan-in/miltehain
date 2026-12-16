# MilteHain

**Less planning. More meeting.**

MilteHain helps a group choose a restaurant or café that is convenient for everyone. One person starts a meetup, friends add where they are coming from and what they like, and the group can explore Swiggy Dineout options together.

![A simple walkthrough: plan a meetup, add preferences, invite friends, and choose a place](docs/how-it-works.svg)

## How it works

1. **Plan a meetup.** Add your name, group size, a day and an easy-to-pick time, plus your starting area.
2. **Add preferences.** Choose food, budget, venue and transport preferences.
3. **Invite friends.** Share the meetup link. Friends can add their own location and preferences.
4. **Choose a place.** Browse restaurants from Swiggy Dineout, compare the available details and travel estimates, then check table availability.

## Try it on your computer

You need Node.js 18 or newer. From the project folder, run:

```sh
npm start
```

Then open [http://localhost:4173](http://localhost:4173).

There are no packages to install for the basic app.

## Swiggy Dineout sign-in

Choose **Plan a Meetup** to connect to Swiggy Dineout. Swiggy opens its sign-in page in your browser and returns you to MilteHain after authentication. Restaurant searches, venue details and booking availability use Swiggy’s Dineout MCP tools.

The app does not receive a Swiggy profile name or dietary preferences, so you enter those yourself. Your name is remembered in this browser to make the next meetup quicker.

## What this version does and doesn’t do

- Meetup details are saved in the current browser. This prototype does not sync meetup responses between different devices, even when friends open the same invitation link.
- Swiggy sign-in is for local development. The access token stays in the running server’s memory; restarting the server means signing in again. Swiggy may rate-limit requests during development.
- Dineout restaurant results and details are real when the Swiggy connection succeeds. Venue distance and individual route times are estimates; when the exact restaurant location cannot be found, the app uses a locality or midpoint estimate.
- Free table reservations can be submitted in the app after you confirm the booking. Paid pre-book deals that require UPI checkout are not implemented yet.
- Location suggestions and route estimates use public OpenStreetMap services. Participant map pins are approximate.
- Demo recommendations are fictional and are labeled as demo data. They should not be used for real-world directions.

## Project files

- `app.js` — screens, meetup flow, preferences and Dineout results.
- `server.js` — local web server and Swiggy OAuth/MCP requests.
- `styles.css` — responsive styling.
- `index.html` — app page and map assets.
- `docs/how-it-works.svg` — visual product walkthrough used above.

## Privacy and credentials

Do not commit `.env` files, access tokens, session dumps or logs. `.gitignore` excludes common local secret and runtime files. The current prototype keeps Swiggy access tokens in server memory rather than writing them to the project.

Meetup names, preferences and locations are stored in this browser’s local storage. Clear site data in your browser to remove them.

## Status

This is an early MVP for local development, not a production service. It needs a persistent backend and secure multi-user authorization before invitations can reliably sync across devices.
