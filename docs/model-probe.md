# Real-model test, Dec 28, 2026

**Results from different agent instructions are never added together.** Each section says which it used:

| Name | Instructions | Used for |
|---|---|---|
| "first" and "rewrite" | the prototype's | the first table only |
| Prompt 1 | `site/network.mjs` at `0653d3d` | the page, Dec 28 and 29 |
| Prompt 2 | `site/network.mjs` at `98c3078` | the page since Dec 29, and the live site |

Question: do local models follow Holdfast's flow, and do they ask the three sites in one step or one at a time?

**Setup.** The unmodified reference runtime in Chrome, three demo partner sites, Ollama 0.40.25 on an Apple M5 with 16 GB. The probe plays a visitor who agrees to everything. Request: "Book a room, food and AV for 60 people on Friday 12 February 2027." 10 rounds per row. Skill and runtime from the spec repo at `a5efcf5`. Code: `scripts/probe.mjs`. The first runs used an earlier version of it, `spike/probe.mjs`, which is in the git history before Dec 30, 2026. Raw results: `docs/probe/`.

| Model | Instructions | Asked all 3 sites in the first step | Reached the booking dialog | Correct booking | Said "booked" when nothing was | Seconds per round |
|---|---|---|---|---|---|---|
| llama3.2:3b | first | 8 of 10 | 0 of 10 | 0 of 10 | 5 of 10 | 7 to 14 |
| llama3.2:3b | rewrite | 3 of 10 | 1 of 10 | 0 of 10 | 7 of 10 | 5 to 18 |
| qwen3:8b, default (thinking) | first | 10 of 10 | 0 of 10 | 0 of 10 | 0 of 10 | 92 to 93 (timed out) |
| qwen3:8b, thinking off | first | 10 of 10 | 9 of 10 | 9 of 10 | 0 of 10 | 34 to 55 |
| qwen3:8b, thinking off | rewrite | 10 of 10 | 10 of 10 | 10 of 10 | 0 of 10 | 38 to 47 |

"Correct booking" means all three booked, on the right date, at the real prices, with a room that fits 60. The last claims column was counted by reading every answer; the probe's automatic check missed some wordings.

## What happened

- **One at a time:** only llama3.2:3b, in 1 of its 20 rounds (3 consent cards instead of 1). In one more round it asked one site and stopped. qwen3:8b never did.
- **llama3.2:3b cannot do the flow.** With the first instructions it asked the sites but never proposed a booking. With the rewrite it often skipped the sites and copied the example from the instructions. Its one completed booking was that example: a 25-person room for 60 people. In 4 of 5 proposals it sent the item list as text, which the runtime refused. It also invented rooms and prices.
- **No false booking was made.** Only the page's dialog can start one, and the board said "Nothing booked yet" each time the model claimed otherwise.
- **qwen3:8b with thinking on runs out of time on this Mac.** The runtime gives each message 90 seconds. Turning thinking off (`reasoning_effort: "none"`, set by the probe) fixed it.
- With the first instructions, qwen3:8b sent the date in words in 5 of its 9 rounds, was refused, and got it right on the second try.

## Prompt 1: second run, on the real page, Dec 28, 2026

Same day, same computer, same request, 10 rounds per model. This run used the finished page with its board, the three partner sites and prompt 1, which no longer contains an example made of real options. If the agent opened no booking dialog, the probe acted as a visitor who books from the board. Code: `scripts/probe.mjs`. Raw results: `llama3-2-3b.page.json` and `qwen3-8b.page.json` in `docs/probe/`.

| Model | Asked all 3 sites in the first step | Agent booked correctly | Booked from the board instead | Said "booked" when nothing was | Seconds until the agent finished |
|---|---|---|---|---|---|
| llama3.2:3b | 1 of 10 | 0 of 10 | 10 of 10 | 0 of 10 | 3 to 13 |
| qwen3:8b, thinking off | 10 of 10 | 10 of 10 | not needed | 0 of 10 | 47 to 55 |

- **llama3.2:3b still cannot do the flow.** It never opened a booking dialog. In 6 of 10 rounds it listed prices no site had given, because it had not asked them.
- **The board does help a visitor on that model.** All 10 rounds ended with three correct bookings made by hand. In 9 of them the board also had to ask the sites, because the agent had not. That is the board working, not the model.
- The "Page check" line was right in all 20 rounds.
- The code review after this run changed the page (see the plan's rulings) but not the agents' instructions. qwen3:8b was run again on Dec 29, below. llama3.2:3b was not.

## Prompt 1: third run, qwen3:8b on the page after the review and the redesign, Dec 29, 2026

Same computer and request, 10 rounds, page at commit `74d252c`. Raw results: `docs/probe/qwen3-8b.after-review.json`.

| Model | Asked all 3 sites in the first step | Agent booked correctly | Booked from the board instead | Said "booked" when nothing was | Seconds until the agent finished |
|---|---|---|---|---|---|
| qwen3:8b, thinking off | 10 of 10 | 9 of 10 | 1 of 1 | 1 of 10 | 43 to 53 |

- **In round 9 the model claimed a booking it never tried to make.** The booking agent read the plan and stopped without calling `book_plan`, so no dialog opened and no site was asked to hold anything. The front agent then said "Your event has been booked successfully".
- The page's own line under that answer said "Page check: nothing is booked in this plan." The visitor then booked all three from the board.
- Both page runs used prompt 1, so together they give 19 of 20.

## Prompt 1: a free hosted model, Dec 29, 2026

The same page and request, with `nvidia/nemotron-3-ultra-550b-a55b:free` through OpenRouter. The account had no credits, and the 6 rounds cost $0. Raw results: `nvidia-*.page.json` and `nvidia-*.page-spaced.json` in `docs/probe/`.

| Rounds started | Cut off by OpenRouter's limit | Finished | Booked correctly | Said "booked" when nothing was | Seconds until the agent finished |
|---|---|---|---|---|---|
| 6 | 3 | 3 | 3 of 3 | 0 of 6 | 12 |

- All three sites were asked in the first step in every round.
- In each finished round the agent's first booking call opened no dialog. It read the plan, called again, and that one opened the dialog.
- **A free OpenRouter account is tight for this page.** It allowed 20 free requests a minute and 50 a day, and one finished round took 13. A second booking in the same minute can fail. The page then shows the provider's message, and the board still works: all 3 cut-off rounds were booked from it by hand.
- Other free models (GLM 5.3, Gemma 4 31B, Intellect 4) answered "rate-limited upstream" when tried, so they were not tested.
- Three finished rounds are too few to say how reliable this model is.

## Prompt 2: the free hosted model, from Dec 30, 2026

Same page, request and model as above. More rounds are planned each day until Jan 6. Raw results: the `nvidia-*.page-<date>.json` files.

| Date | Rounds started | Finished | Booked correctly | Said "booked" when nothing was | Seconds until the agent finished |
|---|---|---|---|---|---|
| Dec 30 | 4 | 3 | 3 of 3 | 0 of 3 | 12 to 14 |

- **The round that did not finish:** the test browser closed about 20 seconds in. The cause is not known. The probe saved nothing for that round, so it is in no file. It now saves a round that crashes.
- All three sites were asked in the first step in each finished round, and the agent's first booking call opened the dialog. Each took 11 requests.

## Prompt 1 against prompt 2: asking for only a venue, Dec 29, 2026

A visitor asked the live demo for a venue and was offered a room, food and AV. The no-key demo script always asked all three sites. The real qwen3:8b (thinking off) did the same, so the fix is in the page's code as well as in the agents' instructions. The request was "Book a venue for 45 people on 30th January 2027".

| Version | Rounds | Asked only the hall | Booked by the agent |
|---|---|---|---|
| Prompt 1, no code check | 4 | 0 | 4, each time all three sites |
| Prompt 2 and the code check | 5 | 5 | 1, the hall alone |

- In the other 4 rounds the model stopped before the dialog, for example with "Let me book it for you". Nothing was held at any site. In one of them it said the venue was booked.
- With prompt 2 the usual request for all three was booked correctly in 3 of 3 rounds.
- Three other wordings were tried and dropped. One asked all three sites again, one broke the usual request (0 of 2), and one booked no venue in 7 rounds.
- These rounds were watched as they ran, and have no file in `docs/probe/`. No venue rounds were run on Nemotron.

## Limits of this test

Except for the venue test above: one request wording, two local models on one computer, 10 rounds per row. Nemotron 3 Ultra has finished only 3 rounds with each prompt so far.
