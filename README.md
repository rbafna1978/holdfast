# Holdfast

All of it gets booked, or none of it.

**Try it:** [holdfast-events.vercel.app](https://holdfast-events.vercel.app). No login and no key needed. The three demo booking sites are [Riverside Hall](https://holdfast-riverside-hall.vercel.app), [Larkspur Catering](https://holdfast-larkspur-catering.vercel.app) and [Stagecraft AV](https://holdfast-stagecraft-av.vercel.app).

A student club needs a room, food and AV for the same night. Holdfast's agents ask three separate booking sites what they have, choose a plan that fits, and book all three only once every site is holding its part. If one says no, the others are released.

The three booking sites are made up. I built them for this project, with sample data, and nothing you book on them is real.

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com).

## How it works

You type what you need. From there:

1. The **planner** agent asks all three sites what they have. One card shows you the exact question going to each site, and nothing is sent until you agree.
2. Each site's own agent answers from its own data. The planner picks options and the **booker** agent proposes a plan.
3. Code checks the plan before you see it: that you asked for each part, the date, room for everyone, your budget, and that each option and price is real. A plan that fails is stopped and the page says why.
4. One dialog lists every site, item and price. If you confirm, code (not the model) asks every site to hold its part, and books only when all of them are holding.

```mermaid
flowchart LR
  you([You]) --> planner
  subgraph page["Holdfast page, in your browser"]
    planner[Planner agent] --> booker[Booker agent]
    booker -->|proposes| check[Plan check]
    board[Plan board] -->|or you pick| check
    check --> dialog[One dialog]
    dialog -->|you confirm| coordinator[Coordinator, plain code]
  end
  planner <-->|asks, after you agree| nets[The sites' own agent networks]
  coordinator -->|hold, confirm, release, status| hall[Riverside Hall]
  coordinator --> food[Larkspur Catering]
  coordinator --> av[Stagecraft AV]
  hall & food & av --> db[(Neon Postgres)]
```

The agents are the main way to use it. The plan board on the right shows what each site says, and it is also the fallback: if your model can't propose a plan, you can pick options there and book them through the same check and the same dialog.

**When a site goes silent.** Holdfast doesn't guess. It says "We don't know yet", keeps asking, and never sends the booking again. Once the site answers, everything ends up booked or everything is undone. A menu on the page makes Stagecraft AV fail in five ways so you can watch this happen.

## Try it

You need Node 24 or newer. Chrome is only needed for the browser tests.

```bash
npm ci
npm run dev
```

Open http://127.0.0.1:8080. This keeps bookings in memory, so it needs no database.

Without a key, the page runs in demo mode: a script plays the model, and everything else is the real agent network and the real booking code. To use a real model, open "AI model settings" and enter a key for any OpenAI-compatible provider that accepts browser calls. The key stays in your browser and goes only to that provider. Pick a model that is good at calling tools ([results below](#which-ai-models-can-run-it)).

## The reusable part

[`kit/`](kit) works without the rest of Holdfast. It holds:

- the [hold and confirm contract](kit/contract.md), five MCP tools any booking site could offer
- a partner server and stores for Postgres and memory
- the coordinator that books several sites as one
- `check-contract.mjs`, which tests any partner's live address against the contract

```bash
node kit/check-contract.mjs https://your-site.example/mcp --origin https://your-page.example
```

## How it conforms to the spec

Holdfast follows the [Worldwide Agentic Web MVP Profile](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md) 0.3. It runs the reference browser runtime unchanged ([`vendor/agentify-website`](vendor/agentify-website), from commit `a5efcf5`). All four sites publish their manifest and network, so other agent sites can call them.

| The spec says | Holdfast |
|---|---|
| "show the user the destination and arguments before a write" (§3.1) | The dialog lists each site's address, item, date and price before anything is sent |
| Ask before contacting another site (§3.2) | One card shows each site and the exact question, with a checkbox for each |
| A write that gets no answer has an unknown outcome and is not repeated (§3.1) | A lost reply is followed only by status reads |
| "The runtime, not the model, owns confirmation." (§5) | Code sends exactly what the dialog showed. A model can only propose |

The official Stage 1 check passes on the locally served page in both confirm modes. It skips its real-model request because it has no key. The spec leaves actions on another site outside its minimum profile, so the three booking calls are an extension. The [design document](docs/superpowers/specs/2026-12-22-holdfast-design.md) quotes the parts that matter.

## Two ways to confirm

A control under the plan says "Confirm each hold on". You can switch it at any time before booking.

- **This page** (default): one dialog on Holdfast lists every item, site and price. After you confirm, the page asks all three sites for a hold.
- **Each site's own window:** after the same dialog, each site opens its own window, where you check its item and confirm the hold there. This follows the reference runtime's approach for changes on a partner site. It takes 8 clicks for three sites instead of 2.

Both end the same way: everything is booked, or the holds are released. To open the page in the second mode, add `?confirm=window` to the address.

## If you close the tab while it is booking

The page does the booking. A small job on Holdfast's server cleans up if the page never comes back.

- **Before the confirms go out:** the holds run out by themselves and nothing is booked.
- **After they go out:** the browser finishes sending them even though the tab is gone. I tested this in Chrome only. When you open Holdfast again in the same browser, it reads what each site says. If all three booked, it shows the booking. If only some did, it cancels those without asking you to click anything.
- **If the browser crashes at that moment and you never come back:** the page leaves the plan's booking IDs on Holdfast's server just before it sends the confirms. A sweep looks at plans that are over 10 minutes old, when no hold can still be active. It asks each site what it has. If all of them are booked, it leaves them alone. If one certainly isn't, it cancels the others. If a site is silent, it cancels nothing on a guess and asks again at the next sweep. It can't confirm anything.
- **How long that takes:** a sweep starts each time anyone opens Holdfast. If nobody does, a GitHub Actions job is set for every 30 minutes, but GitHub can start it late or skip it, and one daily job on Vercel is the backup. Running it more often would keep the free database awake all day and use up its free hours. Until a sweep runs, a site can be booked while the others aren't.
- **What it doesn't cover:** if Holdfast's server can't be reached just before the confirms, the booking goes on with only the browser's own copy, which works when you reopen the page within a day. And if you press "Cancel everything" and the browser dies before any cancel is sent, the sweep sees a complete booking and keeps it.

## Sharing the demo

- **Your calendar is your own.** Each browser gets its own copy of the three sites' calendars, so visitors can't take each other's slots. "Start with an empty calendar" gives you a new copy.
- **Two visitors, one slot.** "Open a second visitor" opens another window that shares your copy on purpose. Both windows say so. Book the same thing in both: one gets it, and the other is told "Just taken" and gets nothing.
- **Limits.** Each site accepts 20 new requests a day per calendar and 60 an hour per network address. People behind one shared network share the 60. Confirming or undoing a hold you already have is never limited.
- **What is stored.** Each site keeps the booking, a random calendar ID and a keyed hash of your network address, not the address itself. It deletes them within 3 days. Holdfast's server keeps a plan's booking IDs, the site names and the same kind of hash from just before the confirms until the plan is settled, for about 2 days at most.

## Tests

`npm test` runs everything. Without a database address, the Neon tests are skipped and the same tests run on Postgres in memory. The browser tests need Chrome. They cover each fault in the page's demo menu and broken setups: a partner that is down, broken manifest or network files, a partner the manifest does not allow, a refused card and a rejected key.

`npm run check` runs the reference build check, `check_partner` and the contract check. `scripts/stage1.sh <spec repo folder>` runs the official Stage 1 check in both confirm modes. GitHub Actions runs all of these on every push. After every deploy, `scripts/deploy-check.sh <spec repo folder>` runs the whole checklist in [docs/deploy.md](docs/deploy.md) against the live sites.

## Security

- **Your key** goes from your browser to the provider you choose, never to Holdfast or the booking sites.
- **Text from a site is untrusted.** It is shown as plain text, and it can't start a booking because only the dialog can.
- **The published manifest decides which sites the page may contact.** The booking code obeys the same list as the agents. The page needs the assistant to load to read that list, so if it can't load, the board uses the addresses built into the page.
- **Only made-up contact details are sent.** It is always "Demo Guest" at example.com, and the sites don't store it.
- The sites accept browser calls only from Holdfast's page and their own. That stops other web pages, not scripts. What protects a booking is its random request ID.

## Known limits

- **A crash or lost connection at the wrong moment** can leave one site booked until you come back or the next sweep runs. See [above](#if-you-close-the-tab-while-it-is-booking).
- For a moment between the first confirm and the last, some sites are booked and others aren't. Holdfast repairs that, and it can't prevent it.
- The three sites are mine and share one database. A real booking site would have to add the contract itself. One that needs sign-in or payment would need its own window.
- The model has to be good at calling tools. The 3B model I tested can't do it.
- Ask for only a room, and Holdfast books only a room. If an agent wants to ask a site you didn't mention, that site starts unticked on the card. This goes by a list of English words, so it can miss an unusual one, and then you tick the site yourself.
- With only one site to book, the 8B model often stops before opening the dialog: it did so in 4 of 5 tries with prompt 2. You can finish from the board. [Details](docs/model-probe.md).
- The page and the "Page check" wording rules are in English only.

## Measured results

### Which AI models can run it

The agents need a model that is good at calling tools. I gave each model the same request on the finished page ([details and raw results](docs/model-probe.md)). I changed the agents' instructions on Dec 29, so results from before and after are kept apart. Prompt 2 is what the live site uses.

**Prompt 2, from Dec 29 on**

| Model | Where it ran | Booked correctly | Not finished |
|---|---|---|---|
| qwen3:8b, thinking off | laptop | 3 of 3 | none |
| Nemotron 3 Ultra, free on OpenRouter | hosted | 3 of 3 | 1: the test browser closed |

**Prompt 1, Dec 28 and 29**

| Model | Where it ran | Booked correctly | Not finished |
|---|---|---|---|
| llama3.2:3b | laptop | 0 of 10 | none |
| qwen3:8b, thinking off | laptop | 10 of 10 on Dec 28, 9 of 10 on Dec 29 after the page changed | none |
| Nemotron 3 Ultra, free on OpenRouter | hosted | 3 of 3 | 3: cut off by OpenRouter's free limit |

**A model can say "booked" when nothing is.** qwen3:8b did so in 1 of its 20 rounds with prompt 1: it never tried to book, then told the visitor it had. That is why the page adds its own "Page check" line under every answer, written by code from what the sites said. In that round it read "nothing is booked in this plan". The line now turns red when an answer claims a booking and the page knows there is none: "the agent said this is booked, but nothing is booked in this plan." It spots the claim by its English wording, so it misses some. The plain line is still there then, and it is still true.

**The 3B model can't do this job.** With prompt 1, it never got as far as the booking dialog, and in 6 of 10 rounds it made up prices. A visitor on a model like that can still book by hand from the plan on the right, which doesn't use the model.

### One slot, 20 requests at the same moment

In 10 rounds of 20 simultaneous requests for the same slot, exactly 1 was held in every round. The other 19 were told "Just taken".

How it was measured, on Dec 29, 2026, with the hold code that is in this repository:

- One Node process on a laptop sent all 20 requests at once with `Promise.all`, each with its own request ID. It used a new calendar for each round.
- Each request went through the same handler the booking sites use, to a Neon Postgres database (free plan, over HTTPS).
- The slowest round took 2,010 ms for all 20. An earlier run that day, with the same code and the same result, had a slowest round of 548 ms.
- New requests at one site wait in line in the database, and a unique index there ([schema.sql](kit/schema.sql)) keeps a slot from being held twice.

This measures the handler and the database. It is not a load test of the deployed sites.

Run it yourself with your own database: `node kit/setup-db.mjs`, then `node kit/measure-race.mjs 10 20`.

## License

Apache-2.0. See [LICENSE](LICENSE). The font is Bricolage Grotesque, under the SIL Open Font License.
