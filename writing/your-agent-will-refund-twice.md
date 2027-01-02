# Your agent will refund someone twice

Most AI agents that use tools are a loop: ask the model what to do, do it, ask again. If a call fails, try again. If the process dies, start over. It works in every demo.

[Holdfast](../holdfast) has a test that runs that loop on 2,000 made-up refund requests and kills its workers at random. **454 customers were refunded more than once. That is 22.7%, and $51,865 that should have stayed in the bank.** Nothing in the logs looked wrong. All 2,000 runs said they had finished.

## Where the second refund comes from

There are three ways to get there, and none of them is the model's fault.

1. **The worker dies after the call and before the note.** The refund went through. The process that knew about it is gone.
2. **The answer never arrives.** The payment service did the work and the connection dropped. To the caller, that looks the same as a failure.
3. **Two workers think they own the job.** One froze, its lease ran out, and a second took over. Then the first woke up in the middle of a line of code.

A better prompt fixes none of these.

## What fixes it

**Write down the intent before the call.** "About to refund order A12, key 7f3:3" goes into the database first. Whoever comes next sees an open call, and knows that they don't know.

**Use a key that survives the crash.** The key is made from the run and the step, not at the moment of sending. Any worker that tries the step again sends the same key, and the payment service answers with the first refund.

**Give each owner a number.** Every time a worker takes a job, the number goes up, and every write has to name the current one. The worker that woke up late is holding an old number, so its writes are refused.

With those three in place, a run of 10,000 requests with 540 killed workers and 5 database crashes gave no double refunds.

## What it doesn't fix

Two of those 10,000 customers got the same email twice.

The mail service in the test has no idempotency key, so all a worker can do is check whether the message went out, then send it. A worker that freezes between the check and the send will send when it wakes. No code on the sending side can close that gap. The receiving service has to help.

So each tool has to say which kind it is: safe to send again, possible to look up, or neither. For the last kind, the right move is to stop and ask a person.

## The question to ask

Before an agent touches money, messages or records, ask what happens if the machine dies on this exact line. If the answer is "it tries again", find out what trying again does.

The code, the crash tests and the reports are in [Holdfast](../holdfast).
