# Submission draft

Draft for Rishit to edit, record and submit. Items marked **[after deploy]** can't be filled in yet.

## Form fields

- **Name:** Holdfast
- **Tagline:** Book a room, food and AV from three sites at once. All of it gets booked, or none of it.
- **Live site:** https://holdfast-events.vercel.app
- **Code:** https://github.com/rbafna1978/holdfast [after it is public]
- **Video:** [after recording]
- **Built with:** JavaScript, HTML, CSS, Node.js, MCP, Neon, Postgres, Vercel, Playwright, GitHub Actions

## Description

### The problem

A student club planning an event needs a room, food and a projector for the same night, usually from different places. If you book the room and then find out the projector is gone, you're stuck with a room you may have to pay for. Doing it by hand means keeping tabs open and hoping nobody takes the last slot.

### What Holdfast does

You type one request, like "Book a room, food and AV for 60 people on Friday 12 February 2027." Holdfast's agents ask three booking sites what they have. Each site answers with its own agent. You see one card with the exact question going to each site, and nothing is sent until you agree.

Then an agent proposes a plan. Code checks it before you see it, because a model can get this wrong: the date, whether the room fits everyone, your budget, and whether the prices are real. You confirm once. Holdfast asks every site to hold its part and books only when all of them are holding. If one says no, the others are released.

### What happens when a site stops answering

This is the part I spent the most time on. If a site goes quiet halfway through a booking, nobody knows if it booked or not. Holdfast says "We don't know yet" and keeps checking. It never sends the booking twice. When the site answers, either everything is booked or everything is undone. You can try this yourself: a menu on the page makes the AV site fail in five different ways.

The page also checks the agent. In one of my test rounds a model told me the event was booked when it hadn't even tried. So under every answer, code writes what the sites actually said, and it turns red if the agent claims a booking that doesn't exist.

### The four sites

- **Holdfast** is the page you use. It has a planner agent and a booker agent.
- **Riverside Hall** offers rooms.
- **Larkspur Catering** offers food.
- **Stagecraft AV** offers sound and projectors.

I built all four. The three businesses are fictional and use sample data. Each has its own address and its own agent network that other agent sites can call.

### For other builders

The booking part works without Holdfast. The `kit/` folder has a short hold and confirm contract that any booking site could add, a working server for it, the code that books several sites as one, and a tool that tests a live site against the contract.

### Security

Your AI key goes from your browser to your provider and nowhere else. Text from the booking sites is shown as plain text and can't start a booking. Only the dialog can, and it shows every site, item and price first. The agents and the booking code can only contact the sites listed in the published manifest.

### How to try it

It works without a key. Demo mode uses a scripted model, labelled on the page, with the real agent network and booking code. To use a real model, add your own key for an OpenAI-compatible provider. Pick one that is good at calling tools: a 3B model I tested couldn't do this, and an 8B one could.

1. Send: Book a room, food and AV for 60 people on Friday 12 February 2027.
2. Agree to the card, then confirm the dialog.
3. Press "Plan another event". Pick "It goes silent, and the hold runs out" in the demo menu, and send it again.
4. Press "Open a second visitor" to have two people try for the same slot.

Each browser gets its own copy of the calendars, so you won't run into another judge's bookings.

### What it can't do

If your browser crashes at the exact moment of confirming, one site can be booked while the others aren't. The server cancels what's left the next time anyone opens the page after 10 minutes, or in a scheduled job, so it isn't instant. The full list is in the README.

### Results

- With the instructions the live site uses now (since Dec 29), Nemotron 3 Ultra, free on OpenRouter, booked correctly in 3 of 3 finished rounds. 1 more did not finish. [update after Jan 6]
- With the earlier instructions, qwen3:8b on a laptop booked correctly in 19 of 20 rounds.
- 20 requests for one slot at the same moment, 10 times over: one got it every time.

### Keywords

agentic web, multi-agent, event planning, booking, student clubs, all or nothing, MCP, bring your own key, consent, human confirmation, failure handling, agent safety

## Screenshots [after deploy, so they show the live addresses]

1. The one dialog, with all three sites and prices.
2. All three booked.
3. Stagecraft AV silent: "We don't know yet".
4. The card that asks before contacting the sites.

## Video script

233 words. Read it aloud once with a timer before recording: aim for under 1:50, and it must stay under 2:00.

| Time | On screen | Say |
|---|---|---|
| 0:00 | Holdfast page, empty plan | "Hi, I'm Rishit, I'm a student. If you've ever planned a club event, you know this problem. You book the room, and then the projector's gone. Now you've got a room and no projector." |
| 0:13 | Type the request, send | "So I built Holdfast. I just type what I need: a room, food and AV for 60 people." |
| 0:21 | The card | "The agent wants to ask three other sites. Each one is its own website with its own agent. I can see exactly what it's asking, and nothing goes out until I say yes." |
| 0:34 | Agent works, dialog opens | "It picks a plan, and code checks it before I see it, so it can't put 60 people in a room for 25. Then I get one dialog, with every site and every price." |
| 0:47 | Confirm, three stubs turn green | "I confirm once. Every site holds its part first, and it only books when all three are holding. Okay, all booked." |
| 0:58 | Plan another event, choose "It goes silent, and the hold runs out", send, confirm | "Now the bad case. I'll make the AV site go silent right in the middle." |
| 1:08 | "We don't know yet" | "Two are booked, and the third just stopped answering. Holdfast doesn't guess. It says it doesn't know yet, and it keeps checking." |
| 1:20 | Wait, sped up, label "sped up". Everything released | "The site comes back and says the hold ran out. So Holdfast cancels the other two by itself. I didn't click anything." |
| 1:33 | `kit/contract.md` in a plain text editor, no logos | "The booking part is open source, so any site can add it. The three businesses here are made up, but the code is real. You can try it without a key. Thanks for watching." |

## Shot list

- Chrome, 1920x1080, page zoom 100%, bookmarks bar hidden, one tab. No other logos in frame.
- Before each take: "Start with an empty calendar", then "New chat".
- Say which model you used. For a real one, enter the key **before** recording and never open AI model settings on camera.
- Take 1: the full booking. Take 2: the silent site, including the wait. Take 3: the contract file. Don't show the GitHub site, because its logo is a third-party trademark.
- Demo mode is the backup if the model is slow. The page labels it, so say it too.
- Put the words "sped up" on screen wherever you speed it up.
- No music unless you have the rights to it.

## Final checklist

Rules read on Dec 22, 2026. Devpost blocked my automated recheck on Dec 29, so **look at the Rules and Updates pages once more before submitting.**

| Rule | Status |
|---|---|
| Submitted by Jan 11, 2027, 8:00 AM PT (plan: Jan 10) | Rishit |
| You are the age of majority where you live, and not in an excluded place | Rishit confirms |
| Public URL that serves `agent-manifest.json` | yes: https://holdfast-events.vercel.app/agent-manifest.json |
| Official Stage 1 check passes on that URL | yes, Dec 29, in both confirm modes. It skipped the real model request, because no key was set |
| A public JSON file describes the agent network, and a runtime runs it in the browser | done |
| Visitors can enter their own key, and it never reaches our servers | done |
| Demo mode without a key still runs the agent network | done |
| Consent before contacting another site | done |
| Works as the video and text describe | check on the live site after recording |
| New project, started after Nov 11, 2026 | done, first commit Dec 2026 |
| Allowed to use third-party parts: runtime (Apache-2.0), font (OFL) | done |
| Text description in English, says what each partner site does | drafted above |
| Fictional businesses and sample data labelled | done, on the page and above |
| Video under 2 minutes, shows the site running in a browser, you explain it | Rishit |
| Video public on YouTube, link on the form | Rishit |
| No third-party trademarks or copyrighted music in the video | Rishit |
| At least one screenshot | after deploy |
| Extra tools for the community described and linked | drafted, link after the repo is public |
| Free to use, no login, live until Jan 18, 5:00 PM PT | live since Dec 29, free, no login. Keep it up until then |
