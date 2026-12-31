# Loyalty card

A stamp card for small shops: the customer's phone shows a code, staff scan it, and ten stamps give a free coffee. It is a demo with sample data, built with Claude Code. It is not client work and has not been used by a real shop.

![The customer's card beside the till](screenshots/till.png)

![Six attempts to cheat, and what the system answered](screenshots/cheats.png)

Stack: TypeScript, React, Node.js, MongoDB, Docker, GitHub Actions.

## The rules, and where they are

| Rule | Where |
| --- | --- |
| A code is signed, lasts 30 to 60 seconds and works once | `src/core/codes.ts`, `src/core/service.ts` |
| A retry with the same request id never adds a second stamp | `src/core/service.ts` |
| The checks and the write are one MongoDB statement, so two tills cannot both pass | `src/server/mongo.ts` |
| The shop comes from the session, never from the request | `src/server/app.ts` |
| Only the last stamp can be undone, within five minutes, by the person who added it | `src/core/service.ts`, `src/server/mongo.ts` |
| Only the owner sees the history and full phone numbers | `src/core/service.ts` |
| Passwords use scrypt, session tokens are stored hashed, five tries per 15 minutes | `src/server/auth.ts` |

## Run it

You need Node.js 22.13 or later and a MongoDB.

    npm ci
    export MONGO_URL=mongodb://localhost:27017/loyalty
    export CODE_SECRET=$(openssl rand -hex 32)
    npm run seed     # prints a password and a card link
    npm run build
    INSECURE_COOKIE=1 npm start     # only for http://localhost

Open the card link in one window and http://localhost:8080 in another. Paste the code to add a stamp: camera scanning is not built.

`npm test` runs the rules in memory. With `MONGO_URL` set, it also runs them against MongoDB and over HTTP, in databases it creates and removes.

## The prompt behind undo

[prompts/undo-stamp.md](prompts/undo-stamp.md) is the prompt Claude Code worked from to add the undo button. Claude drafted it too.

## Not included

- Apple Wallet and Google Wallet passes. Apple's need a paid developer account and a signing certificate.
- Adding staff or customers on screen, WhatsApp messages, camera scanning.
- A live server. The demo page is static and runs the rules in the browser (`npm run build`, then open `dist/site/index.html`). The server container is built and started in GitHub Actions. It has not been deployed to Google Cloud.
- A limit on wallet requests per visitor. Put one in front of the service before real use.
- History is kept inside each card, which suits years of coffee but not millions of events.
