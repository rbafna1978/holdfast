# Holdfast

All of it gets booked, or none of it.

A student club needs a room, food and AV for the same night. Holdfast's agents ask three separate booking sites what they have, choose a plan that fits, and book all three only once every site is holding its part. If one says no, the others are released.

This README is a work in progress while the site is being built. The three booking sites are ours, and nothing in them is real.

## Two ways to confirm

A control under the plan says "Confirm each hold on". You can switch it at any time before booking.

- **This page** (default): one dialog on Holdfast lists every item, site and price. After you confirm, the page asks all three sites for a hold.
- **Each site's own window:** after the same dialog, each site opens its own window, where you check its item and confirm the hold there. This follows the reference runtime's approach for changes on a partner site. It takes 8 clicks for three sites instead of 2.

Both end the same way: everything is booked, or the holds are released. To open the page in the second mode, add `?confirm=window` to the address.

## If you close the tab while it is booking

The page does the booking, so nothing on our side finishes it for you.

- **Before the confirms go out:** the holds run out by themselves and nothing is booked.
- **After they go out:** the browser finishes sending them even though the tab is gone. When you open Holdfast again in the same browser, it reads what each site says. If all three booked, it shows the booking. If only some did, it cancels those without asking you to click anything.
- **The gap that is left:** if the browser crashes or loses its connection at that moment, or a site refuses its confirm after the tab is gone, a site that already confirmed stays booked until you open Holdfast again in that browser. The other holds running out does not cancel it. The page keeps the plan for one day.

## Sharing the demo

- **Your calendar is your own.** Each browser gets its own copy of the three sites' calendars, so visitors can't take each other's slots. "Start with an empty calendar" gives you a new copy.
- **Two visitors, one slot.** "Open a second visitor" opens another window that shares your copy on purpose. Both windows say so. Book the same thing in both: one gets it, and the other is told "Just taken" and gets nothing.
- **Limits.** Each site accepts 20 new requests a day per calendar and 60 an hour per network address. People behind one shared network share the 60. Confirming or undoing a hold you already have is never limited.
- **What is stored.** Each site keeps the booking, a random calendar ID and a keyed hash of your network address, not the address itself. It deletes them within 3 days.

## Tests

`npm test` runs everything. Without a database address, the Neon tests are skipped and the same tests run on Postgres in memory. The browser tests need Chrome. They cover each fault in the page's demo menu and broken setups: a partner that is down, broken manifest or network files, a partner the manifest does not allow, a refused card and a rejected key.

`npm run check` runs the reference build check, `check_partner` and our own contract check. `scripts/stage1.sh <spec repo folder>` runs the official Stage 1 check in both confirm modes. GitHub Actions runs all of these on every push.

## Measured results

### Which AI models can run it

The agents need a model that is good at calling tools. We gave each model the same request on the finished page ([details and raw results](docs/model-probe.md)).

| Model | Where it ran | Booked correctly |
|---|---|---|
| llama3.2:3b | laptop | 0 of 10 |
| qwen3:8b, thinking off | laptop | 10 of 10 on Dec 28, 9 of 10 on Dec 29 after the page changed |
| Nemotron 3 Ultra, free on OpenRouter | hosted | 3 of 3. OpenRouter's free limit cut off 3 more rounds before they finished |

**A model can say "booked" when nothing is.** qwen3:8b did so in 1 of those 20 rounds: it never tried to book, then told the visitor it had. That is why the page adds its own "Page check" line under every answer, written by code from what the sites said. In that round it read "nothing is booked in this plan". The line now turns red when an answer claims a booking and the page knows there is none: "the agent said this is booked, but nothing is booked in this plan." It spots the claim by its English wording, so an unusual phrasing can be missed. The plain line is still there then, and it is still true.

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
