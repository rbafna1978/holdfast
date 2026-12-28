// Screenshots of each stage. Usage: node scripts/shots.mjs <folder>
import { start } from "./dev.mjs"; import { ASK, launch, quit, visit } from "../test/browser/driver.mjs";
const out = process.argv[2], s = await start(); await launch();
const shot = (v, n) => v.page.screenshot({ path: `${out}/${n}.png` });
await Promise.all([
  (async () => { const v = await visit(); await v.say(ASK); await v.page.locator(".ask-card").waitFor(); await shot(v, "1-ask"); await v.consent(); await v.dialog(); await shot(v, "2-dialog"); await v.confirm(); await v.outcome("booked"); await v.settled(); await v.page.waitForTimeout(500); await shot(v, "3-booked"); await v.close(); })(),
  (async () => { const v = await visit({ fault: "silent-then-expired" }); await v.say(ASK); await v.consent(); await v.confirm(false); await v.settled(); await shot(v, "4-options"); await v.say("Try again"); await v.consent(); await v.confirm(); await v.outcome("unknown"); await v.settled(); await v.page.waitForTimeout(500); await shot(v, "5-unknown"); await v.close(); })(),
  (async () => { const v = await visit(); await v.page.setViewportSize({ width: 390, height: 844 }); await v.say(ASK); await v.consent(); await v.dialog(); await shot(v, "6-phone"); await v.close(); })(),
]);
await quit(); for (const x of Object.values(s)) await x.close();
