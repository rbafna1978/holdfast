# Holdfast design

Status: approved by Rishit on Dec 28. Deadline: Jan 11, 2027, 8:00 AM PT. Site stays live through Jan 18, 5 PM PT.

## Intent

A student club needs a room, food and AV for the same night. Booking them one by one can leave the club with a paid room and no projector. Holdfast asks each site for a short hold, books only when every hold is in, and undoes everything if one site says no. If a site goes silent it says "unknown" and keeps checking.

The reusable part is a small contract any booking site can implement (hold, confirm, release, status), a client library, and a test kit that breaks partners on purpose.

**Goals**
- Every plan ends as all booked or nothing booked once every site has answered.
- "Unknown" is shown as unknown. A silent site is never reported as booked or as free.
- One consent card and one confirmation for the whole plan in the default flow.
- Passes `check_site.mjs` and `check_partner.mjs` on the live URLs.

**Non-goals:** payments, sign-in, real bookings, email, a server that finishes a plan after the tab is closed.

**This has failed if** it sends a write without a confirmation, repeats a write whose outcome is unknown, puts a visitor's key or contact details anywhere they should not go, or claims a booking it has not read back.

## Does the one-step flow conform to the spec?

Source: `docs/worldwide_agentic_web_mvp_spec.md`, MVP Profile 0.3, commit `1dea725`. L = line number.

**What the spec requires for writes**

| Where | Exact text | One-step flow |
|---|---|---|
| §3.1, L204-205 | "The runtime MUST validate arguments and show the user the destination and arguments before a write or irreversible operation. Cross-site action transport is an extension." | The dialog lists each origin, item, date and price before anything is sent. |
| §3.1, L200-201 | "Support MCP as the baseline interface for tools and data. Ask for user approval before discovering or calling a third-party MCP service." | Partners expose the contract as MCP tools. The first call comes after the dialog. |
| §3.1, L208-210 | "Timeouts and disconnects after a write begins MUST be reported as having an unknown outcome. [...] the browser runtime MUST NOT independently repeat a write whose outcome is unknown." | A lost write is followed only by status reads. |
| §3.2, L238-241 | "it MUST identify the external origin and purpose of the contact and obtain the user's approval before each contact" | The card shows every site's origin and exact question, each with its own checkbox. |
| §5, L421-422 | "User-owned writes: The runtime, not the model, owns confirmation. The executed action, origin, arguments, request identifier, and receipt are bound to the reviewed proposal." | Code sends exactly what the dialog showed, under request IDs created for that plan. |

**What it says about cross-site actions**
- §1.2, L84-86: "A cross-site action is owned by another origin and requires a transport mechanism, origin checks, authorization, and any required user confirmation; cross-site action transport is outside the minimum profile."
- §3.2, L268-269: "Cross-origin invocation of site-registered actions is an extension and is not required for MVP conformance. Such actions remain on their owning origin and retain that origin's authentication and authorization controls."

**Partner windows.** The words "window" and "popup" do not appear in any requirement in the spec. "Popup" appears once, at L456 in section 7 (extensions, outside the minimum profile), in a link to nsDeploy's action notes. The window rule itself is in:
- README L196-197: "A shared write, such as a booking, opens the partner's own window, where the visitor confirms it."
- README L567-568, and `linking.md`, which describe the reference runtime.
- nsDeploy's `actions.md`: "Remote writes always use a popup with first-party review."

Organizers, Nov 24 Q&A: the runtime is "one example implementation" and "The only hard requirement is compliance with the spec".

**Conclusion.** No spec requirement is broken, and calling the partner as an MCP service is the path section 3.1 names. The unclear part: the README states the window as how shared writes work, and the spec never says *where* "any required user confirmation" must happen. A judge could reasonably expect the window. So the question goes to the forum ([draft](../../forum-question.md)) and both flows ship behind a toggle.

## Approaches considered

| | Trade-off | Decision |
|---|---|---|
| Reference windows for hold and again for confirm | 12 clicks for two partners, measured in the spike | Dropped |
| One window per partner covering hold and booking | Closest to the README. Partner sees its own confirmation. More clicks | **Fallback** |
| One dialog on the page, partners called over MCP | 2 clicks, measured. Partner relies on the caller's dialog, so it only suits bookings with no sign-in or payment | **Default** (picked by Rishit, Dec 22) |

Default is one-step unless the organizers say no. Changing it is one constant.

## Parts

```
Holdfast page (site/)
  planner ──asks──> 3 partner networks (each reads its own live options)
     └──> booker ──proposes──> book_plan ──> dialog ──> coordinator (code)
                                                          │ MCP: hold, confirm, release, status
                              Riverside Hall   Larkspur Catering   Stagecraft AV
                                    └──────── one Neon table ────────┘
```

- **`kit/`**: the reusable part. Contract text, partner handler, coordinator, client, memory and Neon stores, test kit.
- **`site/`**: the Holdfast page on the unmodified reference runtime. Two agents: `planner` (front) and `booker`.
- **`partners/`**: one template and three data files, built into three sites on three origins. Catering is cut first.

The spike's `scout` was dropped: the planner asks the partners itself, which saves a model call.

## The agent is the main path, the board is the fallback

The visitor types a request. The agents ask the sites, choose, and propose a plan. That is what the video and README show.

- **Your event.** Code (not the model) reads the date, number of people and budget from the visitor's own message and shows them in a small editable form. Whatever it cannot read stays empty, and a missing date or number of people blocks booking. The model cannot fill or change this form.
- **Options.** Once the visitor allows a site on the card, the page's code also reads that site's list for the date (`list_options`). The card says so. The board shows these real options.
- **Board booking.** The visitor can pick options on the board and book them through the same checks and the same dialog. This is for models that ask the sites but cannot propose a plan (llama3.2:3b in the [model test](../../model-probe.md)).
- **Status line.** Under every answer, code writes what is true, such as "Page check: nothing is booked." It is built from what the sites answered, never from the model's text.

## Checks before the dialog

`checkPlan` runs on every proposal, from the agent or the board. If anything fails the dialog does not open, nothing is sent, and the reason goes to the page and the model.

| Check | Compared with |
|---|---|
| Date is a real date, not past, and the one the visitor asked for | Your event |
| Capacity of every option is at least the number of people (25 for 60 is refused) | Your event and the site's own list |
| Total is within the budget, if one was given | Your event and the site's own prices |
| Site was allowed and has answered in this visit | The page's record |
| Option exists at that site for that date, at that price | The site's own list |
| Each site appears once | The proposal |

The partner checks capacity, price and date again when it receives the hold.

## The contract

Five MCP tools at `POST /mcp`. **`requestId` is a required UUID on every booking call.** `list_options` books nothing, so it has none. The caller creates one per item per plan. A missing or malformed ID is an error and changes nothing.

| Tool | Arguments | Effect |
|---|---|---|
| `list_options` | `date, sandbox` | read only: `{ options: [{ item, detail, price, capacity, free }] }` |
| `hold_slot` | `requestId, sandbox, item, date, price, people, holdSeconds?` | held, or refused with a reason |
| `confirm_slot` | `requestId, contact` | held becomes booked |
| `release_slot` | `requestId` | held or booked becomes released |
| `slot_status` | `requestId` | read only |

The other four return `{ requestId, state, expiresAt?, reference?, reason? }`. States: `held`, `booked`, `refused`, `released`, `expired`, `none`.

Rules a partner must follow:
1. The same call with the same `requestId` any number of times has one effect and gives the same answer. (In the spike, one confirm reached the partner twice.)
2. The same `requestId` with a different item, date, price or number of people is an error.
3. `refused`, `released` and `expired` are final. A late confirm cannot revive them.
4. Releasing an ID the partner has never seen records it as `released`, so a hold that arrives late does nothing.
5. The partner checks that the item exists, the price is current, the date has not passed and the item holds that many people. The model's numbers are never trusted.
6. Hold time is 10 to 600 seconds, 300 by default. The partner's clock decides expiry.
7. IDs are remembered for at least 24 hours.

## Booking a plan

1. Save the plan (request IDs, no contact details) in the browser.
2. Send all holds. If any is refused or silent, undo.
3. When all are held, record `confirmSent`, then send all confirms.
4. Any lost reply is resolved by reading status, never by sending again.
5. Settle, using the table below.

| What the sites say | What happens |
|---|---|
| All booked | Done |
| Any site is certainly not booked (refused, released, expired, none, or still only held after confirm) | Release every other site, bookings included |
| A site is silent, the others are booked | "Unknown". Check every 5 seconds, slowing to every 30. **Check again** checks now |
| Silent site comes back `expired` | Other bookings are cancelled automatically |
| Silent site comes back `booked` | Plan is booked |
| A cancellation's reply is lost | Read, and send again only if the site says it is still held or booked |

**One case the condition as written cannot cover.** If a site stays silent *past* its hold time, that does not prove the hold lapsed: it may have booked first and then gone down. Cancelling the others on the clock alone could leave the club with only the AV. So the automatic cancel happens when the site answers `expired`. Until then the plan stays "unknown", and after the hold time passes the visitor also gets **Cancel everything**, which releases the others now and the silent site when it returns.

The spec limits the browser runtime to the lifetime of the page (§1.1, "Tab-scoped execution"). If the tab closes mid-plan, reopening Holdfast resumes it: confirms already sent means keep checking, otherwise release. A browser lock stops a second tab from resuming a plan the first is still running.

**Product change, Dec 29: a closing tab no longer cuts the confirms short.** The page starts all the confirms at the same moment, but on a slow network the browser could still be asking each site for permission (the CORS preflight) when the tab closed. It then dropped the unsent ones. With slowed preflights and the tab closed 60 ms after the confirms began, 20 of 20 tries left one site booked and two only held. Confirms and releases now use `keepalive`, which lets the browser finish them after the tab is gone: 20 of 20 tries ended with all three booked. Holds do not use it, because an unfinished hold should lapse. Measured in Chrome only.

**Product change, Dec 29: the plan survives a browser crash.** Chrome can keep `localStorage` in memory for a while. When it was killed after 1 of 3 confirms, the reopened page had forgotten the plan and that site stayed booked. The plan is now also written to IndexedDB with strict durability before the holds and before the confirms. The same crash now ends with everything released. Cancel everything is saved before it acts, for the same reason.

What remains when the tab closes, by how far it got:

| Confirms that reached the sites | While the page is closed | When it is reopened in the same browser within a day |
|---|---|---|
| None | The holds run out. Nothing is booked | Shown as not booked |
| Some | **Those sites stay booked.** The other holds run out | The booked ones are released, with no click |
| All | All booked | Shown as booked |

The middle row now needs more than a closed tab: a crash, lost power or lost network at that moment, or a site refusing its confirm after the tab is gone. Holds running out does not repair it, because a confirmed booking has no time limit. Someone who never comes back, or clears their browser data, left it booked, until the sweep below.

**Product change, Dec 30: a sweep on the server settles plans whose page never came back.** The page posts the plan's ID and each site's name and request ID to `/api/plans` just before the confirms, and deletes them once the plan is settled. `/api/sweep` takes plans over 10 minutes old, the longest any hold can last, and runs the same `resumePlan` as a reopened page: it reads every site, undoes the plan unless all are booked, and never confirms. A silent site means wait for the next sweep. Site addresses come from the server's settings, not from the record.

- Every opening of the page starts a sweep. This was added after GitHub had not run the new schedule once in its first 3 hours.
- It is also scheduled every 30 minutes in GitHub Actions, with Vercel's one free daily job as a backup. Neon's free plan has 100 compute hours a month and stays awake for 5 minutes after each use. Every 5 minutes would keep it awake all month, about 180 hours at the smallest size. Every 30 minutes is about 30 hours.
- The sweep has no secret. Calling it early does nothing, and calling it late does what the page would have done.
- If the record can't be saved within 3 seconds, the booking goes on. Refusing would make every booking depend on one more server, to cover a rare crash.

## Fallback flow: partner windows

Same page dialog, then one "Open Riverside Hall" prompt per site. The partner's window says: "Hold this until 7:05 PM and book it if the rest of the plan can be held too." Confirming there places the hold. When all are held, confirms go over MCP as before. The partner has reviewed the write on its own origin, and each partner is confirmed once. Uses the reference `ActionBridgeClient`, unmodified.

Toggle: a "Confirm on: this page / each site's own window" control, visible on the page without opening settings and described in the README, also `?confirm=window`.

## Consent card

All partner questions sent in one model step share one card. A model that asks one site at a time would show one card per site. The card therefore offers an unticked "Don't ask again for these sites in this visit", which is the "explicit user choice" of §3.2 and is scoped to origin and session (§5, L399). Whether this matters is what the Ollama test answers.

## Data

- **Contact is demo only.** The dialog shows a fixed "Demo Guest, guest@example.com" with no input fields. Partners reject any address outside `@example.com`, and never store the contact.
- **Neon holds** partner, request ID, a random sandbox ID, item, date, price, number of people, state, expiry, reference, times. Also a keyed hash of the caller's network address, for the hourly limit. No names, emails, keys, chat text or raw addresses.
- **Cleanup:** rows older than 24 hours are deleted on every hold and by a daily Vercel cron. Hobby cron runs once a day, so the dialog says: "Demo booking. We send a made-up guest name, not yours. The booking record is deleted within 3 days."
- **Sandbox:** each browser gets its own copy of the demo calendar, so judges do not take each other's slots. Two tabs in one browser do compete.
- **Neon account:** Rishit signs up directly at neon.com. Stop if it asks for a card.

## Security

- Visitor's model key goes from the browser to the provider only. Never to Holdfast or a partner.
- Partner text (reasons, options) is untrusted: rendered as text, reasons cut to 120 characters, states checked against the fixed list. It can never start a write, because only the dialog can.
- Partners accept browser calls from Holdfast's exact origin. That stops other pages, not scripts, so it is not authentication. The unguessable `requestId` is what allows a release. Limits: 60 new rows an hour per network address, 20 rows per sandbox, 5,000 per partner.
- `DATABASE_URL` lives only in Vercel's environment settings.

## No-key demo and fault switch

- `llm_router.mock` with a scripted model at the site's own path, labelled "Demo mode: scripted answers, no AI model". It runs the real agent network and the real booking code. Entering a key switches to a real model.
- A "Break something" menu, labelled as a demo: slot just taken, site down, reply lost after booking, silent then lapses, silent then booked. The fault is stored per booking so it affects one visitor only.

## Tests

| Layer | Covers |
|---|---|
| Contract suite (memory store, Neon, and any live URL) | All seven rules, duplicate confirm, late confirm, bad IDs, wrong origin |
| Coordinator against real local HTTP partners | Every row of the settle table, real dropped connections, resume after reload |
| Browser (Chrome) | Click counts in both flows, refused consent, closed partner window, bad key, peer down, malformed manifest, reload mid-booking |
| Official | `build_network --check`, `check_partner.mjs` per partner, `check_site.mjs` local and live |
| Checks before the dialog | Every row of the check table, including 25 for 60 |
| Real model | Ollama, and one hosted model on OpenRouter's free tier before deploying: does it ask all sites in one step, and does it propose a valid plan |

## Known limits (go in the README)

- If the browser stops partway through the confirms, a site that already confirmed stays booked until Holdfast is reopened in that browser. See the table above.
- Bookings are fictional. All three partners are ours and share one database; real ones would not.
- A real partner that needs sign-in or payment needs its own window.
- For a moment between confirms, some sites are booked and others are not. Holdfast repairs that; it cannot prevent it.

## Left to the builder

Visual design (frontend-design, in the build), exact copy, item lists and prices.
