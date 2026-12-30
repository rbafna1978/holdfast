# Deploying Holdfast

Four Vercel projects on the free Hobby plan, one Neon database on the free plan. Stop if any step asks for a card.

The addresses under `live` in `origins.json` are planned names. Vercel gives each project its real address, so check them before building.

## Before

- [ ] CI is green on the commit being deployed, and the working tree is clean.
- [ ] The second code review's findings are fixed or listed in the README.
- [ ] Rishit has said yes to: making the repository public, logging in to Vercel, creating the four projects.
- [ ] `node kit/setup-db.mjs` has run on the live database. It is safe to run again.

## Deploy

1. Create four empty Vercel projects with the names in `origins.json`. If a name is taken, change `origins.json` to the address Vercel gave and commit that.
2. Set `DATABASE_URL` as a sensitive production variable on the three partner projects only. Rishit pastes it. Holdfast itself needs no secret.
3. `node scripts/build.mjs live`
4. In each `dist/<name>/` folder: `vercel link`, then `vercel deploy --prod`. Partners first, Holdfast last.
5. Rebuild for local work: `npm run build`.

A rate-limit rule in Vercel's firewall is optional. Hobby allows one per project and includes 1,000,000 allowed requests. The docs don't say what happens after that, so skip it if Vercel shows any charge. The partners already have their own limits.

## Check from outside

- [ ] The official Stage 1 check passes on the live address, plain and with `?confirm=window`.
- [ ] `check_partner.mjs` and `kit/check-contract.mjs` pass for each partner, with Holdfast's live address as `--origin`.
- [ ] A booking confirmed in a site's own window works. This proves the partner accepts its own page behind Vercel's proxy.
- [ ] `/api/purge` answers 204 on each partner, and Vercel lists its daily cron job.
- [ ] Every demo fault run once, results written down.
- [ ] The page works in a private window with no Vercel login. If it asks for one, turn off Deployment Protection for production.

## Going back

Roll back if a check above fails and the cause isn't clear within 15 minutes, or if a booking ends with some sites booked and the page doesn't say so. In Vercel, open the project's previous deployment and choose Instant Rollback. The first deployment has nothing to go back to, so there you fix and deploy again. The database needs no rollback: demo rows are deleted after a day.

Leave the site alone from Jan 11, 8:00 AM PT to Jan 18, 5:00 PM PT, while judges use it, unless it is broken.
