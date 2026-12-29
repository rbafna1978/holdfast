# Holdfast

All of it gets booked, or none of it.

A student club needs a room, food and AV for the same night. Holdfast's agents ask three separate booking sites what they have, choose a plan that fits, and book all three only once every site is holding its part. If one says no, the others are released.

This README is a work in progress while the site is being built. The three booking sites are ours, and nothing in them is real.

## Two ways to confirm

A control under the plan says "Confirm each hold on". You can switch it at any time before booking.

- **This page** (default): one dialog on Holdfast lists every item, site and price. After you confirm, the page asks all three sites for a hold.
- **Each site's own window:** after the same dialog, each site opens its own window, where you check its item and confirm the hold there. This follows the reference runtime's approach for changes on a partner site. It takes 8 clicks for three sites instead of 2.

Both end the same way: everything is booked, or the holds are released. To open the page in the second mode, add `?confirm=window` to the address.

## Measured results

### Which AI models can run it

The agents need a model that is good at calling tools. We gave each model the same request on the finished page ([details and raw results](docs/model-probe.md)).

| Model | Where it ran | Booked correctly |
|---|---|---|
| llama3.2:3b | laptop | 0 of 10 |
| qwen3:8b, thinking off | laptop | 10 of 10 |
| Nemotron 3 Ultra, free on OpenRouter | hosted | 3 of 3 finished rounds, 3 more were cut off by the free rate limit |

**The 3B model can't do this job.** It never got as far as the booking dialog, and in 6 of 10 rounds it made up prices. A visitor on a model like that can still book by hand from the plan on the right, which doesn't use the model.

### One slot, 20 requests at the same moment

In 10 rounds of 20 simultaneous requests for the same slot, exactly 1 was held in every round. The other 19 were told "Just taken".

How it was measured, on Dec 28, 2026:

- One Node process on a laptop sent all 20 requests at once with `Promise.all`, each with its own request ID. It used a new calendar for each round.
- Each request went through the same handler the booking sites use, to a Neon Postgres database (free plan, over HTTPS).
- The slowest round took 743 ms for all 20.
- What decides the winner is a unique index in the database ([schema.sql](kit/schema.sql)), not a check in the code.

This measures the handler and the database. It is not a load test of the deployed sites.

Run it yourself with your own database: `node kit/setup-db.mjs`, then `node kit/measure-race.mjs 10 20`.
