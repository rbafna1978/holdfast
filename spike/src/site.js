import { App, itemsOf } from "./app.js";
import { boot } from "./runtime/index.js";
const el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
const { engine } = await boot("#agent-app", { originUrl: new URL("./", import.meta.url).href });
window.engine = engine;
document.querySelector("#assistant-status").textContent = "Scripted model, for the spike only.";
if (new URLSearchParams(location.search).get("mode") !== "baseline") {
  // One card for every partner asked in the same step. It names each origin and shows
  // each request in full, and any of them can be declined on its own.
  const rule = engine.requestConsent.bind(engine);
  let batch = null;
  engine.requestConsent = (info, composition) => {
    if (info.kind !== "network") return rule(info, composition);
    if (!batch) {
      const mine = batch = { infos: [] };
      mine.answer = new Promise(r => setTimeout(r, 30)).then(() => { batch = null; return engine.askVisitor(() => askCard(mine.infos), composition); });
    }
    const b = batch, n = b.infos.push(info) - 1;
    return b.answer.then(ok => ok[n] ? "allow" : "decline");
  };
  engine.onActionConfirm = bookDialog;
}
function askCard(infos) {
  return new Promise(resolve => {
    const card = el("div", "", { className: "ns-msg bot ns-consent card" });
    card.append(el("b", `Ask ${infos.length === 1 ? "this site" : `these ${infos.length} sites`}?`));
    const boxes = infos.map(i => {
      const row = el("label", "", { className: "ask" }), box = el("input", "", { type: "checkbox", checked: true });
      row.append(box, ` ${i.peerLabel} `, el("small", i.peerOrigin), el("span", `“${i.requestText}”`)); card.append(row); return box;
    });
    const done = answers => { card.querySelectorAll("button,input").forEach(b => b.disabled = true); resolve(answers); };
    card.append(el("button", "Ask", { onclick: () => done(boxes.map(b => b.checked)) }), el("button", "Don't ask", { className: "ghost", onclick: () => done(infos.map(() => false)) }));
    document.querySelector("#ns-msgs").append(card); card.scrollIntoView({ block: "end" });
  });
}
async function bookDialog(items) {
  if (items.length !== 1 || items[0].action !== "book_plan" || items[0].origin !== location.origin) throw new Error("Unexpected action.");
  const legs = itemsOf(items[0].arguments);
  return new Promise(resolve => {
    const d = el("dialog"), form = el("form", "", { method: "dialog" });
    form.append(el("h2", legs.length === 2 ? "Book both, or neither?" : "Book all of it, or none?"));
    for (const l of legs) { const p = el("div", `${l.label}: ${l.item}, ${l.date}, $${l.price}`, { className: "ask" }); p.append(el("small", `Sent to ${new URL(l.origin).host}`)); form.append(p); }
    form.append(el("p", `Total $${legs.reduce((s, l) => s + l.price, 0)}. We hold each one first and book only if every hold is in. Your name and email go to the sites above, not to the AI model.`));
    const name = el("input", "", { type: "text", name: "name", required: true, autocomplete: "name" }), email = el("input", "", { type: "email", name: "email", required: true, autocomplete: "email" });
    const n = el("label", "Name"), m = el("label", "Email"); n.append(name); m.append(email);
    form.append(n, m, el("button", "Book all or nothing", { value: "yes" }), el("button", "Don't book", { value: "no", className: "ghost", formNoValidate: true }));
    d.append(form); document.body.append(d);
    d.onclose = () => { const yes = d.returnValue === "yes"; if (yes) App.contact = { name: name.value, email: email.value }; d.remove(); resolve(yes); };
    d.showModal();
  });
}
