# Holdfast

A runtime for AI agents that act on real systems. Kill the machine in the middle of a refund and another one picks up at the same step, without paying the customer twice.

[![Holdfast](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/holdfast.yml/badge.svg?branch=main)](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/holdfast.yml)

![The Holdfast console. A second worker took over a run, and it is now waiting for a person to approve a $250 refund.](console.png)

TypeScript, Node.js, PostgreSQL, Docker, Kubernetes, Terraform and GitHub Actions. The only runtime dependency is the PostgreSQL driver. Built with Claude Code. It is a demo: the shop, its orders and its failures are stand-ins, and no client has used it.

## Results

Each test kills workers at random, freezes some of them past their lease, crashes the database, and makes 6% of calls to outside services fail. About half of those fail after the work was done, so the caller can't tell.

| | Plain retry loop | Holdfast | Holdfast, bigger run |
| --- | --- | --- | --- |
| Refund requests | 2,000 | 2,000 | 10,000 |
| Workers killed | 143 | 286 | 540 |
| Workers frozen | 29 | 51 | 74 |
| Database crashes | 3 | 3 | 5 |
| Finished | 2,000 | 2,000 | 10,000 |
| **Refunded more than once** | **454 (22.7%)** | **0** | **0** |
| Emailed more than once | 307 (15.4%) | 1 (0.05%) | 2 (0.02%) |
| Refunded after a person said no | No approvals | 0 | 0 |
| Extra money paid out | $51,865 | $0 | $0 |

The three repeated emails are a known limit, explained [below](#limits). Reports are in [`results/`](results).

**On Kubernetes:** 400 refunds, 12 worker pods deleted without warning and one rolling restart while they ran. All 400 finished, and none was refunded or emailed twice. GitHub repeats this test on every change.

**Speed:** saving a step takes 1.9 ms at the median and 6.9 ms at the 99th percentile with 16 runs going at once, on a 4-core cloud machine with PostgreSQL beside it. That is small next to a call to a language model.

**Tests:** 25, covering 99% of the lines in `src`, leaving out the startup file.

## How it works

```mermaid
flowchart LR
  A[API] -->|new run| P[(PostgreSQL journal)]
  P -->|claim with a lease| W1[Worker]
  P -->|lease ran out| W2[Another worker]
  W1 -->|1. write the intent| P
  W1 -->|2. call with a fixed key| S[Payments, email, orders]
  W1 -->|3. write the result| P
  W2 -->|read the journal, settle the open call| S
  H[Person] -->|approve or turn down| A
```

Every step is saved before it is acted on. If a worker dies between "about to refund" and "refunded", the next one sees an open call and has to find out what happened before doing anything else.

## Decisions worth reading

| Question | Answer | Where |
| --- | --- | --- |
| A call was sent and the worker died | Each tool says how to recover: send again with the same key, look the key up first, or stop and ask a person | `settle` in `src/engine.ts` |
| A frozen worker wakes up and carries on | Its run has a higher fence number by then, so the database refuses its writes | `OWN` in `src/store.ts` |
| The model asks for something it shouldn't | Policy is code that reads the journal. It allows, refuses or asks a person, and the model can't argue | `refundPolicy` in `src/refunds.ts` |
| The model keeps going round in circles | Each run has a step limit and a money budget | `drive` in `src/engine.ts` |
| One run keeps crashing its worker | Crashes are counted apart from service failures, and the run stops for a person after 25 | `LIMITS` in `src/engine.ts` |
| The same request arrives twice | A request key returns the first run | `src/api.ts` |
| One customer reading another's runs | The tenant comes from the key, never from the request | `src/api.ts` |
| Why not Temporal or a queue? | For one kind of work, PostgreSQL is a database most teams already run and back up. With many workflows, timers and languages, Temporal is the better choice | |

## What the crash tests found

- **Runs that gave up too early.** The first 10,000-run test left one run unfinished. Worker crashes were using up the tries meant for a failing service. They are now counted apart, with a test for it.
- **A second email.** GitHub's first run sent one customer two emails. Every one seen since was traced to a worker frozen just before it sent. Freezing workers on purpose 221 times caused it twice, so it is rare and real.

## Limits

- **Only a service with an idempotency key gets a promise of once.** A worker can freeze in the instant between its last check and the network. The payment service refuses the repeat because the key matches. A mail service with no such key can't. Where that matters, set the tool to `ask`.
- The crash tests use a scripted model, so results can be compared. The adapter for OpenAI-style chat models is tested against a stand-in and hasn't been run against a live one.
- The AWS code in `deploy/aws` passes validation and a security scan. It has never been applied to an account.
- The comparison is a plain retry loop that starts again from the top, not another product. Kills are random, so the counts differ between runs.

## Run it

```bash
docker compose up --build
```

Open http://localhost:8080 and enter the key `demo-key-not-a-secret`. Order A8 costs more than $200, so it waits for you. Then kill a worker while orders are running:

```bash
docker compose kill --signal SIGKILL worker && docker compose up -d worker
```

### Repeat the tests

Needs Node.js 22.18 or later and a throwaway PostgreSQL in a container named `pg`.

```bash
docker run -d --name pg -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:17-alpine
npm ci
export DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/postgres
TEST_DATABASE_URL=$DATABASE_URL npm test
npm run chaos -- --runs 2000 --db-container pg
npm run chaos -- --runs 2000 --db-container pg --mode naive
npm run bench
```

## Where things are

| Folder | What's in it |
| --- | --- |
| `src` | The engine, journal, worker, API and the example refund agent |
| `chaos` | The crash tests, the plain retry loop and the speed test |
| `deploy/k8s` | Kubernetes files, and the test that deletes pods |
| `deploy/aws` | Terraform for ECS Fargate, a two-zone PostgreSQL, a load balancer and alarms |
