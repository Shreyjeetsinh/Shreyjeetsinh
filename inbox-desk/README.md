# Inbox desk: an approval-first inbox agent

A demo for the kind of work that eats an owner's evening. An agent reads each email and drafts a plan: who it's from, what they want, a visit time, a task and a reply. The owner approves, edits or turns it down. Only then does anything happen in the CRM, task list, calendar or mailbox.

TypeScript, an MCP server, SQLite, and clients for the Twenty and Linear APIs. Built with Claude Code. Fernhill Joinery, its customers and its emails are made up.

## Try it with Claude Code as the agent

Needs Node.js 22.13 or later.

```bash
npm install
npm start
claude mcp add --transport http inbox-desk http://localhost:4870/mcp
claude "Work through the inbox-desk emails"
```

Open http://localhost:4870 beside it. Plans appear as Claude submits them.

`npm run build` also writes `dist/page.html`: the same screen and the same code in one file, with nine saved plans and no server.

## Decisions worth reading

| Question | Answer | Where |
| --- | --- | --- |
| Can the agent act by itself? | No. Its five MCP tools read, look up and propose. None of them sends, books or creates | `src/server/mcp.ts` |
| What if it makes something up? | Every fact needs a word-for-word quote. Every number in a reply has to come from the email, the price list or the visit being held | `src/core/check.ts` |
| What if an email gives it orders? | It has no recipient field to fill in, so a reply can only go to the sender. The checks run in code, whatever the model was talked into | `src/core/types.ts`, `check.ts` |
| A service saves the work, then goes silent | Each step's ID is stored before the call. A retry looks for that ID first | `src/core/desk.ts` |
| Two customers want the same visit | The time is checked again at approval, and the reply has to name the time being held | `visitProblem` in `check.ts` |
| The process dies halfway | The plan comes back as "stopped" and carries on from the unfinished step | `src/server/sqlite.ts` |

## What broke

The first version passed its first 30 tests. Then I wrote emails and replies meant to get past it. Four of six payment-change emails did, such as "Our account details have changed". So did five of seven replies with a wrong price or a giveaway, such as "That's 450 dollars each", and three replies that promised another visit time.

The checks looked for known bad wording, and there is always another wording. Now any mention of payment details goes to the owner, and a number in a reply is refused unless it comes from a source the code trusts. The ones that got through are now tests.

It still can't judge meaning. A price written out in words, or a quote that is real but beside the point, gets past the code. That is why a person approves every plan.

## Tests

`npm test` runs 31 tests in about two seconds. Eight failures (each of the four services down, or silent after saving) run against both the in-memory and SQLite stores.

## What isn't real yet

- Twenty and Linear are stand-ins here. The clients follow their public APIs and haven't been run against a live account.
- The calendar and mailbox are samples. Google or Microsoft connectors come next, with the narrowest permissions that work.
- The owner's screen has no sign-in and only listens on this computer.
- Everything restarts empty.

[HANDOFF.md](HANDOFF.md) is the page the owner would get.
