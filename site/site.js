// Starts the page, mounts the unchanged agent runtime, and owns the two questions the visitor is asked:
// which sites may be contacted, and whether to book.
import { App, CONTACT, PARTNERS, agentFiles, allowSite, blockSite, bookPlan, hear, propose, proposeForAgent, restore, setEvent, want, wanted } from "./app.js";
import { checkLine, el, longDate, setUp } from "./board.js";
import { claimsBooking } from "./claims.js";
const $ = s => document.querySelector(s), host = id => new URL(PARTNERS[id].origin).host;
const always = new Set(); // sites the visitor said not to ask about again, until the page is reloaded
let engine = null, queue = Promise.resolve();
// One question at a time. While an agent is working, its clock stops for the visitor.
const askVisitor = (fn, composition) => (engine ? engine.askVisitor(fn, composition) : (queue = queue.then(fn, fn)));

// One card for every site asked in the same step. Each has its own box, its address and the whole question.
function askCard(asks) {
  return new Promise(resolve => {
    const n = asks.length, rows = asks.map(a => { const box = el("input", { type: "checkbox", checked: a.sure || wanted(a.id) }); return { a, box, row: el("label", {}, box, el("span", {}, el("b", { textContent: PARTNERS[a.id].label }), ` at ${host(a.id)}`, el("small", { textContent: a.text }), ...(box.checked ? [] : [el("small", { className: "extra", textContent: `You didn't ask for ${PARTNERS[a.id].offers}. Tick to include it.` })]))) }; });
    const again = el("input", { type: "checkbox" }), title = el("h3", { textContent: n === 1 ? "Ask this site?" : `Ask these ${n} sites?`, tabIndex: -1 });
    const card = el("div", { className: "ns-msg bot ask-card" }, title, ...rows.map(r => r.row), el("p", { textContent: "This page also reads each site's price list for your date. Nothing is booked." }), el("label", { className: "again" }, again, el("span", { textContent: "Don't ask me again for these sites in this visit" })));
    card.setAttribute("role", "group"); card.setAttribute("aria-label", title.textContent);
    const done = yes => {
      card.dataset.done = "yes"; title.textContent = yes ? "You said yes to the ticked sites" : "You said no. Nothing was sent."; for (const i of card.querySelectorAll("button, input")) i.disabled = true;
      if (!yes) for (const r of rows) r.box.checked = false;
      const ok = rows.filter(r => r.box.checked).map(r => r.a.id); if (again.checked) ok.forEach(id => always.add(id));
      ok.forEach(want); ok.forEach(allowSite); resolve(asks.map(a => ok.includes(a.id))); $("#ns-input")?.focus();
    };
    card.append(el("div", { className: "buttons" }, el("button", { textContent: n === 1 ? "Ask it" : `Ask all ${n}`, onclick: () => done(true) }), el("button", { className: "quiet", textContent: "Don't ask", onclick: () => done(false) })));
    card.decline = () => done(false);
    const count = () => { const k = rows.filter(x => x.box.checked).length; const b = card.querySelector("button"); b.disabled = !k; b.textContent = k === n ? (n === 1 ? "Ask it" : `Ask all ${n}`) : `Ask ${k}`; };
    for (const r of rows) r.box.onchange = count; count();
    ($("#ns-msgs") ?? $("#ask-here")).append(card); card.scrollIntoView({ block: "nearest" });
    if (document.activeElement === document.body || document.activeElement?.closest("#agent-app")) title.focus();
  });
}

function bookDialog({ date, people, legs, total }) {
  return new Promise(resolve => {
    const title = el("h1", { id: "book-title", textContent: legs.length === 1 ? "Book this?" : `Book all ${legs.length}, or none?`, tabIndex: -1, autofocus: true });
    const dialog = el("dialog", {}, el("form", { method: "dialog" }, title, el("p", { textContent: `${longDate(date)}, ${people} people` }),
      el("ul", {}, ...legs.map(l => el("li", {}, el("span", {}, el("b", { textContent: l.item }), el("small", { textContent: `${l.label}, sent to ${new URL(l.origin).host}` })), el("b", { textContent: `$${l.price}` })))),
      el("p", { className: "total", textContent: `Total $${total}` }),
      el("p", { textContent: legs.length === 1 ? (App.confirmOn === "window" ? "Next, the site opens its own window, where you confirm the hold. Holdfast books it once the site is holding it." : "Holdfast asks the site for a short hold first, and books it once the site is holding it.") : App.confirmOn === "window" ? "Next, each site opens its own window, where you confirm its hold. Holdfast books only when all of them are holding, and undoes the rest if one says no." : "Holdfast asks every site for a short hold first. It books only when all of them are holding, and undoes the rest if one says no." }),
      el("p", { className: "fine", textContent: `Demo booking. We send a made-up guest, not you: ${CONTACT.name}, ${CONTACT.email}. Each site keeps the booking and a scrambled code for your network address, to stop abuse, and deletes both within 3 days. Holdfast keeps the booking IDs and that code until the plan is settled.` }),
      el("div", { className: "buttons" }, el("button", { value: "yes", textContent: legs.length === 1 ? "Book it" : `Book all ${legs.length}` }), el("button", { value: "no", className: "quiet", textContent: "Don't book" }))));
    dialog.setAttribute("aria-labelledby", "book-title");
    dialog.onclose = () => { const yes = dialog.returnValue === "yes"; dialog.remove(); resolve(yes); };
    document.body.append(dialog); dialog.showModal();
  });
}
App.confirm = bookDialog;

setUp({
  ask: ids => askVisitor(async () => {
    const fresh = ids.filter(id => !always.has(id)); for (const id of ids) if (always.has(id)) { want(id); allowSite(id); }
    if (fresh.length) await askCard(fresh.map(id => ({ id, sure: true, text: App.event.date ? `Price list for ${longDate(App.event.date)}` : "Price list for your date, once you add one" })));
  }),
  book: args => askVisitor(async () => { try { if (await propose(args)) await bookPlan(args); } catch { /* the reasons are on the page */ } }),
});
const restored = restore();
fetch("/api/sweep").catch(() => {}); // settles plans that other browsers left behind (see plans-api.js)

try {
  const { boot } = await import("./runtime/index.js"), base = new URL("./", import.meta.url).href;
  ({ engine } = await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: `${base}runtime/sandbox-worker.js` }));
  window.holdfast = { engine }; // for the console and the tests

  const siteAt = h => Object.keys(PARTNERS).find(k => host(k) === h), may = (engine.top.manifest.allowed_peers ?? []).filter(o => URL.canParse(o)).map(o => new URL(o).origin);
  for (const [id, p] of Object.entries(PARTNERS)) if (!may.includes(new URL(p.origin).origin)) blockSite(id);
  // The runtime tells only the model when a site's agent files are broken. The board tells the visitor.
  engine.trace.addEventListener("event", ({ detail: e }) => { const id = e.kind === "remote_fetch" && e.phase === "end" && siteAt(e.peerOrigin); if (id) agentFiles(id, e.status !== "error"); });

  // The runtime asks about each site on its own. Questions that arrive together share one card.
  const rule = engine.requestConsent.bind(engine); let batch = null;
  engine.requestConsent = (info, composition) => {
    const id = siteAt(info.peerOrigin);
    if (info.kind !== "network" || !id) return rule(info, composition);
    if (App.blocked.has(id)) return Promise.resolve("decline");
    if (always.has(id) && wanted(id)) { allowSite(id); return Promise.resolve("allow"); }
    if (!batch) { const mine = batch = { asks: [] }; mine.answer = new Promise(r => setTimeout(r, 30)).then(() => { batch = null; return askVisitor(() => askCard(mine.asks), composition); }); }
    const b = batch, n = b.asks.push({ id, text: info.requestText }) - 1;
    return b.answer.then(ok => (ok[n] ? "allow" : "decline"));
  };
  engine.onActionConfirm = items => {
    if (items.length !== 1 || items[0].action !== "book_plan" || items[0].origin !== location.origin) throw new Error("Nothing ran. Only book_plan, on its own, can be confirmed here.");
    return proposeForAgent(items[0].arguments);
  };
  // The visitor's own words set the event. A chat button's words were written by the model, so they do not.
  const run = engine.runTurn.bind(engine); engine.runTurn = (text, options) => { if (!options?.interaction) hear(String(text)); return run(text, options); };
  const stream = engine.streamTurn.bind(engine); engine.streamTurn = (...args) => { const s = stream(...args), { steer } = s; s.steer = text => { const ok = steer(text); if (ok) hear(String(text)); return ok; }; return s; };

  const msgs = $("#ns-msgs"), first = msgs.querySelector(".ns-msg.bot"), needsKey = !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  if (first && !needsKey) first.textContent = "Tell me the date, how many people, and what you need. I ask the three sites what they have, pick a plan that fits, and you decide whether to book it.";
  $("#assistant-status").textContent = engine.mockLLM ? "Demo mode: scripted answers, no AI model. Messages go to Holdfast's own server, which keeps nothing. Add your own key under AI model settings to use a real one." : needsKey ? "Add your AI provider key under AI model settings to start." : "A real AI model is answering, using your key.";
  $("#ns-input").placeholder ||= "Type a request…"; $("#ns-input").setAttribute("aria-label", "Your request");
  // Under every answer, the page says what is really booked.
  new MutationObserver(changes => {
    for (const m of changes.flatMap(c => [...c.addedNodes])) if (m.matches?.(".ns-msg.bot:not(.ns-turn-status, .ns-consent, .ns-linker, .ask-card)")) { const line = checkLine(el("p", { className: "page-check", claimed: claimsBooking(m.innerText) })); if (App.plan) line.dataset.plan = App.plan.id; m.after(line); }
    for (const n of changes.flatMap(c => [...c.removedNodes])) if (n.matches?.(".ask-card:not([data-done])")) n.decline(); // New chat was pressed
    msgs.scrollTop = msgs.scrollHeight;
  }).observe(msgs, { childList: true });
} catch (e) { console.error("Assistant startup failed", e); $("#assistant-status").textContent = "The assistant could not load. You can still ask the sites and book from the plan."; }
await Promise.race([restored, new Promise(r => setTimeout(r, 300))]);
document.body.dataset.ready = "yes";
