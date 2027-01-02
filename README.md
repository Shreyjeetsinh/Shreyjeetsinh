<p>
<picture>
<source media="(max-width: 600px)" srcset="https://raw.githubusercontent.com/Shreyjeetsinh/Shreyjeetsinh/main/assets/banner-phone.svg">
<img src="./assets/banner.svg" width="100%" alt="Shreyjeetsinh Dodiya. AI agents that survive the crash. A recording of a real crash test, where one refund passed between four workers and was paid once.">
</picture>
</p>

I'm a full-stack engineer in Ahmedabad, India. I build AI agents and the systems around them: the database, the approvals, the tests and the deployment. Every number on this page comes from a test you can run yourself.

**[Hire me on Upwork](https://www.upwork.com/freelancers/~0174fc6747ced24bc1)** &emsp; **[LinkedIn](https://in.linkedin.com/in/shreyjeetsinh)** &emsp; **[Pact Integration](https://pactintegration.com/)**

[![Holdfast](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/holdfast.yml/badge.svg?branch=main)](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/holdfast.yml) [![Groundwork](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/groundwork.yml/badge.svg?branch=main)](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/groundwork.yml) [![Demos](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/demos.yml/badge.svg?branch=main)](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/demos.yml) [![Loyalty card](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/loyalty-card.yml/badge.svg?branch=main)](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/loyalty-card.yml)

## [Holdfast](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/holdfast): an agent runtime that doesn't pay twice

<a href="https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/holdfast">
<picture>
<source media="(max-width: 600px)" srcset="https://raw.githubusercontent.com/Shreyjeetsinh/Shreyjeetsinh/main/assets/crash-phone.svg">
<img src="./assets/crash.svg" width="100%" alt="The same agent under the same kind of crashes. A plain retry loop refunded 454 of 2,000 customers twice, 22.7%. Holdfast refunded none twice.">
</picture>
</a>

Agents that move money fail in an ugly way: the machine dies after the refund and before the note, and the next one pays again. Holdfast writes every step to PostgreSQL first, so another worker can carry on from the exact line.

- **10,000 of 10,000** runs finished while 540 workers were killed and the database crashed 5 times
- **0** double refunds, and **0** refunds after a person said no
- **2** emails sent twice, which is [a limit I explain](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/holdfast#limits)
- **400 of 400** finished on Kubernetes with 12 pods deleted during the run
- **99%** of lines covered by tests, and **1.9 ms** to save a step

`TypeScript` `Node.js` `PostgreSQL` `Docker` `Kubernetes` `Terraform` `GitHub Actions`

Read next: [Your agent will refund someone twice](https://github.com/Shreyjeetsinh/Shreyjeetsinh/blob/main/writing/your-agent-will-refund-twice.md), a short piece on why it happens and the three fixes.

## [Groundwork](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/groundwork): document search with a score on it

<a href="https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/groundwork">
<picture>
<source media="(max-width: 600px)" srcset="https://raw.githubusercontent.com/Shreyjeetsinh/Shreyjeetsinh/main/assets/search-phone.svg">
<img src="./assets/search.svg" width="100%" alt="85.2% of claims get the right paper in the top 10, out of 5,183. Keywords alone reach 81.1% and meaning alone 78.3%.">
</picture>
</a>

Most "chat with your documents" tools never say how often the search is right. This one is measured on SciFact, a public benchmark. If a change makes the score drop, the build fails.

`Python` `ONNX Runtime` `NumPy` `BM25` `Embeddings` `GitHub Actions`

## More working demos

<p>
<a href="https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/ops-workspace"><img src="./assets/operations.svg" width="410" alt="Operations workspace. 13 times faster: 109 ms to check 200,000 jobs, down from 1,370 ms without the index."></a>
<a href="https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/support-assistant"><img src="./assets/support.svg" width="410" alt="Support assistant. 38 of 38 test questions answered correctly, including attempts to trick it."></a>
<a href="https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/loyalty-card"><img src="./assets/loyalty.svg" width="410" alt="Loyalty card. 1 stamp when the same code is scanned 20 times at the same moment."></a>
<a href="https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/inbox-desk"><img src="./assets/inbox-agent.svg" width="410" alt="Inbox agent. 93% of its lines run in 31 tests. Nothing is sent until the owner approves it."></a>
</p>

- **[Operations workspace](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/ops-workspace):** joins CRM, field jobs, invoicing and support, and finds finished work nobody billed. AI suggests invoice lines and a person approves them. <br>`React` `TypeScript` `Node.js` `PostgreSQL`
- **[Support assistant](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/support-assistant):** quotes its source, says when it doesn't know, and has a monthly cost limit. **[Chat with it](https://claude.ai/artifact/TJDfmE1ZstsYQbbP4BviC7)** <br>`Next.js` `React` `TypeScript` `AI SDK`
- **[Loyalty card](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/loyalty-card):** signed codes that work once, with safe retries. **[Try to cheat it](https://shreyjeetsinh.github.io/Shreyjeetsinh/)** <br>`React` `Node.js` `MongoDB` `Docker`
- **[Inbox agent](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/inbox-desk):** turns an email into a CRM entry, visit, task and draft reply, with an exact quote behind every fact. <br>`TypeScript` `Node.js` `MCP` `SQLite`
- **[AI & Data Lab](https://github.com/Shreyjeetsinh/AI-Data-Lab):** ten Python tools in one app, from document answers and churn drivers to demand forecasts and A/B tests. <br>`Python` `FastAPI` `scikit-learn` `Docker`

These are my own demos with sample data, built with Claude Code. None of it is client work.

## What to look at, by role

| If you're hiring for | Start here |
| --- | --- |
| **Forward deployed engineer** | [Operations workspace](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/ops-workspace): four messy tools joined into one list of work, with late, repeated and broken data handled |
| **Agentic AI engineer** | [The engine](https://github.com/Shreyjeetsinh/Shreyjeetsinh/blob/main/holdfast/src/engine.ts) and [the rules the model can't argue with](https://github.com/Shreyjeetsinh/Shreyjeetsinh/blob/main/holdfast/src/refunds.ts) |
| **Full-stack AI engineer** | [Support assistant](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/support-assistant), from the chat screen to the [checks on every answer](https://github.com/Shreyjeetsinh/Shreyjeetsinh/blob/main/support-assistant/lib/assistant.ts) |
| **DevOps or platform engineer** | [Kubernetes files](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/holdfast/deploy/k8s), [Terraform for AWS](https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/main/holdfast/deploy/aws) and [the pipeline that crashes its own cluster](https://github.com/Shreyjeetsinh/Shreyjeetsinh/blob/main/.github/workflows/holdfast.yml) |

## Working together

You describe the job in a few lines. I send a short scope with the price, the date and what's left out. You get a working link early, and you own the code and the accounts.

**[Tell me what you'd like to stop doing by hand](https://www.upwork.com/freelancers/~0174fc6747ced24bc1)**
