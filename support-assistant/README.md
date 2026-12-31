# Support assistant demo

A support chatbot inside a sample property management app called Lintel. Lintel, its customers, its guides and its numbers are made up.

## What it does

- Answers from 20 sample guides and links the exact section behind each answer.
- Says it doesn't know when the guides don't cover a question, and offers a handoff.
- Looks up the signed-in person's own account through a permission check on the server.
- Turns a conversation into a ticket, sorted by topic and assigned to a team.
- Shows what people ask, what the guides are missing, what AI costs, and a monthly limit.
- Runs 38 fixed questions through the same code as the chat.

## How answers are kept honest

1. Search picks the help sections that match the question (`lib/search.ts`).
2. A model drafts an answer. Each sentence must name its section and copy the words that support it (`lib/draft.ts`, `lib/ai.ts`).
3. Code checks every quote and number against the guide. One mismatch discards the draft (`checkDraft` in `lib/assistant.ts`).
4. Billing and contract answers always use the guide's own words.
5. Account figures come straight from the account API and never pass through a model (`lib/accounts.ts`).

If no model is available, or the monthly limit is reached, the assistant quotes the best matching guide word for word.

## Run it

```bash
npm install
npm run dev
npm test
```

### One page, no server

`npm run build:page` packs the same screens and the same answer code into one file, `page/dist/index.html`. It opens anywhere, with no server and no key.

- Answers are quoted from the guides. If the page is opened as a Claude artifact by its owner, they can let Claude write the answers through their own account. Visitors from outside get the quoted answers. The same checks apply.
- Everything runs in the browser, permission checks included. That is fine for made-up data and never for real accounts, which need the server version.

### Settings for the server version

| Variable | Purpose |
| --- | --- |
| `AI_GATEWAY_API_KEY` | Turns on AI-written answers outside Vercel. On Vercel the deployment signs in by itself. |
| `AI_MODEL` | Any model on Vercel AI Gateway. Defaults to `anthropic/claude-haiku-5.5`. |
| `SESSION_SECRET` | Signs the session cookie. The demo runs without it. A real product must set it. |

## What a live product would change

- The question log and tickets live in the visitor's browser here. They would move to PostgreSQL, with tickets sent on to Zapier, n8n or a help desk.
- The monthly limit here applies to one browser. The server would enforce it for the whole account.
- Search matches words. With more guides, add embeddings in pgvector next to it.
- The sample sign-in would be replaced by the product's own.
