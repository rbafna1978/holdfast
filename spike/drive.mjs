import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { servers } from "./server.mjs";
mkdirSync("shots", { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const A = "http://localhost:8081", B = "http://[::1]:8083";
const get = u => fetch(u).then(r => r.json());
async function open(mode = "") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }), page = await ctx.newPage(); page.setDefaultTimeout(12000);
  page.on("pageerror", e => console.log("PAGE ERROR", e.message));
  await page.goto(`http://127.0.0.1:8080/${mode}`); await page.waitForFunction(() => window.engine);
  await page.waitForTimeout(300); return { ctx, page };
}
const say = async (page, t) => { await page.fill("#ns-input", t); await page.press("#ns-input", "Enter"); };
async function baseline() {
  const { ctx, page } = await open("?mode=baseline"); const n = { consentCards: 0, openWindowCards: 0, windows: 0, windowConfirms: 0, clicks: 0 };
  const pops = []; ctx.on("page", p => pops.push(p));
  for (const msg of ["Hold both", "Confirm both"]) {
    await say(page, msg); const word = msg.split(" ")[0];
    for (let i = 0; i < 300; i++) {
      if (await page.getByText(`${word}: done.`).count()) break;
      const allow = page.locator('.ns-consent [data-d="allow"]'), op = page.locator('.ns-action-window [data-d="open"]');
      if (await allow.count()) { await allow.first().click(); n.consentCards++; n.clicks++; }
      else if (await op.count()) { if (n.windows === 0) await page.screenshot({ path: "shots/baseline-card.png" }); await op.first().click(); n.openWindowCards++; n.clicks++; }
      const p = pops.shift();
      if (p) { n.windows++; await p.locator("#ok").waitFor(); if (n.windows === 1) await p.screenshot({ path: "shots/baseline-window.png" }); await p.locator("#ok").click(); n.windowConfirms++; n.clicks++; }
      await page.waitForTimeout(100);
    }
  }
  n.partnerStates = [(await get(`${A}/test/log`)).states, (await get(`${B}/test/log`)).states].flat().join(",");
  await ctx.close(); return n;
}
async function oneStep({ faultA = "", faultB = "", shots = "", decline = "" } = {}) {
  await get(`${A}/test/fault?set=${faultA}`); await get(`${B}/test/fault?set=${faultB}`);
  const { ctx, page } = await open(); const n = { cards: 0, dialogs: 0, windows: 0, clicks: 0, pageSent: [] }; let llmText = ""; ctx.on("page", () => n.windows++);
  const contacts = []; page.on("request", r => { if (r.url().startsWith(A) || r.url().startsWith(B)) contacts.push(r.url()); if (/\/api\/(hold|confirm|release)$/.test(r.url()) && r.method() === "POST") n.pageSent.push((r.url().startsWith(A) ? "hall:" : "av:") + r.url().split("/").pop()); if (r.url().includes("/api/llm/")) llmText += r.postData() || ""; });
  await say(page, "Plan the showcase"); await page.locator(".card").waitFor(); n.beforeConsent = contacts.length;
  if (shots) await page.screenshot({ path: `shots/${shots}-1-ask.png` });
  await page.locator(".card button").first().click(); n.cards = await page.locator(".card").count(); n.clicks++;
  await page.locator("dialog").waitFor(); n.dialogs++;
  if (decline) { await page.getByRole("button", { name: "Don't book" }).click(); }
  else {
    await page.fill("dialog [name=name]", "Sample Visitor"); await page.fill("dialog [name=email]", "visitor@example.test");
    if (shots) await page.screenshot({ path: `shots/${shots}-2-book.png` });
    await page.getByRole("button", { name: "Book all or nothing" }).click();
  }
  n.clicks++;
  await page.getByText("That is the result.").waitFor({ timeout: 15000 });
  if (shots) await page.screenshot({ path: `shots/${shots}-3-result.png` });
  n.board = await page.locator("#legs li b").allTextContents(); n.outcome = await page.locator("#outcome").textContent();
  n.modelSawContact = /visitor@example.test|Sample Visitor/.test(llmText); n.modelRequestsChars = llmText.length;
  const la = await get(`${A}/test/log`), lb = await get(`${B}/test/log`); n.truth = `hall=${la.states} av=${lb.states}`; n.writes = `hall=${la.writes} av=${lb.writes}`;
  await ctx.close(); return n;
}
const show = (t, v) => console.log(`\n## ${t}\n` + JSON.stringify(v));
try {
  await get(`${A}/test/fault`); await get(`${B}/test/fault`);
  show("BASELINE: hold and confirm in partner windows", await baseline());
  show("ONE STEP: all well", await oneStep({ shots: "ok" }));
  if (!process.argv.includes("--count")) {
    show("visitor declines", await oneStep({ decline: "yes" }));
    show("AV just taken at hold", await oneStep({ faultB: "taken", shots: "taken" }));
    show("AV down", await oneStep({ faultB: "down" }));
    show("AV books, but its reply is lost", await oneStep({ faultB: "lost-confirm-reply" }));
    show("AV refuses at confirm, hall already booked", await oneStep({ faultB: "refuses-confirm" }));
    show("AV hangs at confirm, having booked", await oneStep({ faultB: "hang-confirm" }));
    show("AV dies at confirm and stays dead", await oneStep({ faultB: "dies-at-confirm", shots: "unknown" }));
  }
} finally { await browser.close(); servers.forEach(s => s.close()); }
