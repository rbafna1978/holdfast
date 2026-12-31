# Deploying Holdfast

Four Vercel projects on the free Hobby plan, one Neon database on the free plan. Stop if any step asks for a card.

Deployed on Dec 29, 2026. The addresses are under `live` in `origins.json`, and the results are at the end of this page.

## Before

- [x] CI is green on the commit being deployed, and the working tree is clean.
- [x] The second code review's findings are fixed or listed in the README.
- [x] Rishit has said yes to: making the repository public, logging in to Vercel, creating the four projects.
- [x] `node kit/setup-db.mjs` has run on the live database. It is safe to run again.

## Deploy

1. Create four empty Vercel projects with the names in `origins.json`. If a name is taken, change `origins.json` to the address Vercel gave and commit that.
2. Set `DATABASE_URL` as a sensitive production variable on all four projects. Rishit pastes it. Holdfast uses it only for `/api/plans` and `/api/sweep`. Without it, those two fail and the rest of the page works.
3. `node scripts/build.mjs live`. It writes to `dist-live/`, which the tests never touch.
4. In each `dist-live/<name>/` folder: `vercel link`, then `vercel deploy --prod`. Partners first, Holdfast last.

A rate-limit rule in Vercel's firewall is optional. Hobby allows one per project and includes 1,000,000 allowed requests. The docs don't say what happens after that, so skip it if Vercel shows any charge. The partners already have their own limits.

## Check from outside

**After every deploy, all of it:** `gh workflow run deploy-check.yml`, or `scripts/deploy-check.sh <spec repo folder>` on a computer that stays awake. It takes about 11 minutes and can run once an hour. The only item it leaves out is looking up the daily jobs in Vercel.

- [x] The official Stage 1 check passes on the live address, plain and with `?confirm=window`.
- [x] `check_partner.mjs` passes for each partner, with Holdfast's live address as `--origin`.
- [x] A booking confirmed in a site's own window works. This proves the partner accepts its own page behind Vercel's proxy.
- [x] `/api/purge` answers 204 on each partner, and Vercel lists its daily cron job.
- [x] Every demo fault run once, results written down. The command is at the top of `scripts/live-check.mjs`.
- [x] Chrome killed after 1 of 3 confirms and never reopened: the live sweep releases that booking.
- [x] The `Sweep` job in GitHub Actions succeeds when started by hand.
- [ ] It has also run by itself, on its schedule. Not yet, nearly 6 hours after it was added on Dec 30.
- [x] The first request after a quiet spell is answered within 4 seconds. Neon sleeps after 5 minutes, and the page gives up on a slow site after 4 seconds and offers to ask again.
- [x] **Last, and once an hour at most:** `kit/check-contract.mjs` passes for each partner. One run uses 42 of the 60 new requests an hour that a partner allows one network, so a second run fails for that reason alone.
- [x] The page works in a private window with no Vercel login. If it asks for one, turn off Deployment Protection for production.

## Going back

Roll back if a check above fails and the cause isn't clear within 15 minutes, or if a booking ends with some sites booked and the page doesn't say so. In Vercel, open the project's previous deployment and choose Instant Rollback. The first deployment has nothing to go back to, so there you fix and deploy again. The database needs no rollback: demo rows are deleted after a day.

Leave the site alone from Jan 11, 8:00 AM PT to Jan 18, 5:00 PM PT, while judges use it, unless it is broken.

## Results, Dec 30, 2026, with the sweep

[Run on GitHub](https://github.com/rbafna1978/holdfast/actions/runs/52904508455) by `deploy-check.yml`, against the live sites at commit `e8e166a`. All 47 lines passed. An earlier run that day passed too, before opening the page started a sweep.

| Check | Result |
| --- | --- |
| Official Stage 1 check, plain and `?confirm=window` | pass, pass |
| `check_partner.mjs` | OK for all 3 |
| Contract check | 22 of 22 tests for each of the 3 |
| Live bookings, partner windows, every fault, closed and killed tabs | 11 of 11 tests |
| Chrome killed after 1 of 3 confirms and never reopened | that booking was released by the sweep. In the first run from a laptop, 611 seconds after the crash |
| First request after 7 quiet minutes | 3,661 ms at the slowest site. That is close to the page's 4 second limit. Opening the page now wakes the database before the visitor asks anything |
| Daily jobs listed in Vercel | all 4 |

## Results, Dec 29, 2026

Run from a laptop against the live addresses, on commit `01cd411`.

| Check | Result |
| --- | --- |
| `check_site.mjs`, plain and `?confirm=window` | pass, pass. The real model request was skipped, because no Otari key was set |
| `check_partner.mjs` with Holdfast as `--origin` | OK for all 3 |
| `check-contract.mjs` | 22 of 22 tests for each of the 3 |
| Booking from one sentence, no key | all 3 booked |
| Booking confirmed in each site's own window | all 3 booked |
| Someone takes the slot first | nothing booked, the other two released |
| The site is down | nothing booked, the other two released |
| It books, but the reply is lost | read back as booked, no second confirm |
| Goes silent, and the hold runs out | shown as unknown, then everything cancelled |
| Goes silent, but it did book | shown as unknown, then booked |
| Tab closed as the confirms go out | all 3 booked |
| Tab closed after 1 of 3 confirms, then reopened | all released |
| Chrome killed after 1 of 3 confirms, then reopened | all released |
| `/api/purge`, and the daily cron job | 204 on all 3, listed on all 3 |
| A request from another origin | 403 on all 3 |
| A faked `X-Forwarded-For` | ignored: still counted as the same network |
| Server files and settings (7 paths per site) | 404 for all |
| First request after 6 idle minutes | slowest of the 3 sites: 884 ms. The next one: 188 ms. A longer quiet spell was not timed |
