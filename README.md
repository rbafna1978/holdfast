# Holdfast

All of it gets booked, or none of it.

A student club needs a room, food and AV for the same night. Holdfast's agents ask three separate booking sites what they have, choose a plan that fits, and book all three only once every site is holding its part. If one says no, the others are released.

This README is a work in progress while the site is being built. The three booking sites are ours, and nothing in them is real.

## Measured results

### One slot, 20 requests at the same moment

In 10 rounds of 20 simultaneous requests for the same slot, exactly 1 was held in every round. The other 19 were told "Just taken".

How it was measured, on Dec 28, 2026:

- One Node process on a laptop sent all 20 requests at once with `Promise.all`, each with its own request ID. It used a new calendar for each round.
- Each request went through the same handler the booking sites use, to a Neon Postgres database (free plan, over HTTPS).
- The slowest round took 743 ms for all 20.
- What decides the winner is a unique index in the database ([schema.sql](kit/schema.sql)), not a check in the code.

This measures the handler and the database. It is not a load test of the deployed sites.

Run it yourself with your own database: `node kit/setup-db.mjs`, then `node kit/measure-race.mjs 10 20`.
