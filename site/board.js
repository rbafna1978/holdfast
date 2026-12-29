// Draws the event form and the plan. Everything that came from a site is set as text, never as HTML.
import { VISITOR, emptyCalendar, fixed, App, PARTNERS, bookPlan, cancelEverything, checkAgain, heldUntil, pageCheck, pageCheckIsWarning, propose, setEvent, startOver, today } from "./app.js";
import { FAULTS } from "./config.js";
export const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const $ = s => document.querySelector(s);
export const longDate = d => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const time = ms => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const STATES = { waiting: "Asking for a hold", held: "Held", booked: "Booked", refused: "Said no", released: "Released", expired: "Hold ran out", none: "Not booked", expiring: "Not booked", unknown: "No answer yet" };

function stub(id) {
  const { label, offers } = PARTNERS[id], s = App.sites[id] ?? {}, leg = App.plan?.legs.find(l => l.partner === id), li = el("li", { className: "stub" }, el("h3", { textContent: label }));
  li.dataset.state = leg?.state ?? "open";
  if (App.plan) {
    if (!leg) { li.append(el("p", { textContent: "Not part of this plan." })); return li; }
    li.append(el("p", { className: "item" }, el("span", { textContent: leg.item }), el("b", { textContent: `$${leg.price}` })), el("p", { className: "stamp", textContent: STATES[leg.state] ?? leg.state }));
    if (leg.reference || leg.reason) li.append(el("p", { className: "note", textContent: leg.reference ? `Reference ${leg.reference}` : leg.reason }));
    return li;
  }
  if (App.blocked.has(id)) { li.append(el("p", { textContent: "Holdfast is not set up to contact this site, so nothing is sent to it." })); return li; }
  if (!s.options) { li.append(el("p", { textContent: s.reading ? "Reading their list" : s.failed ? "No answer. Ask again in a moment." : `Offers ${offers}. Not asked yet.` })); return li; }
  const group = el("fieldset", {}, el("legend", { className: "sr", textContent: `Choose from ${label}` }));
  for (const o of [...s.options, null]) {
    const input = el("input", { type: "radio", name: id, checked: (App.picks[id] ?? null) === (o?.item ?? null), disabled: o?.free === false }), small = o && App.event.people > o.capacity;
    input.onchange = () => { if (o) App.picks[id] = o.item; else delete App.picks[id]; draw(); };
    const note = o && [o.detail, o.free ? "" : "Not free that day", small ? `Up to ${o.capacity}, too small for ${App.event.people}` : `Up to ${o.capacity} people`].filter(Boolean).join(". ");
    group.append(el("label", {}, input, el("span", {}, o ? o.item : "Nothing from here", ...(o ? [el("small", { textContent: note })] : [])), ...(o ? [el("b", { textContent: `$${o.price}` })] : [])));
  }
  if (s.agentDown) li.append(el("p", { className: "fine", textContent: "This site's agent files could not be read. You can still choose from its price list." }));
  li.append(group); return li;
}

const OUTCOME = {
  booked: p => `Booked. ${p.legs.length === 1 ? "The site" : `All ${p.legs.length} sites`} confirmed.`,
  none: p => {
    const no = p.legs.filter(l => ["refused", "expired", "expiring"].includes(l.state)), why = { refused: "said no", expired: "did not book in time", expiring: "did not answer" }[no[0]?.state];
    return `${no.length === 1 ? `${no[0].label} ${why}, so nothing is booked.` : "Nothing is booked."} ${no.some(l => l.state === "expiring") ? "The unpaid hold runs out by itself." : "Every other hold was released."}`;
  },
};
function outcome() {
  const p = App.plan; if (!p) return "";
  if (OUTCOME[p.outcome]) return OUTCOME[p.outcome](p);
  if (App.elsewhere) return "This plan is open in another tab. Finish it there.";
  const quiet = p.legs.filter(l => l.state === "unknown").map(l => l.label).join(" and ");
  if (p.undo && (App.running || !quiet)) return "One site said no or did not answer. Undoing the rest.";
  if (p.undo) return `Cancelling. ${quiet} has not answered, so we cancel it as soon as it does.`;
  if (App.running || !quiet) return p.confirmSent ? "Every site is holding. Booking now." : App.confirmOn === "window" ? "Open each site's window from the chat and confirm its hold there. Nothing is booked yet." : "Asking every site for a hold. Nothing is booked yet.";
  return `We don't know yet. ${quiet} stopped answering, so we keep checking. If it did not book, the others are cancelled.${Date.now() > heldUntil(p) ? " Its hold time has passed. You can keep waiting or cancel everything." : ` Its hold ends at ${time(heldUntil(p))}.`}`;
}

// The line under an answer. `line.claimed` stays with it, so it turns red, or stops being red, when the facts change.
export function checkLine(line) { line.textContent = pageCheck(line.claimed); line.classList.toggle("wrong", pageCheckIsWarning(line.claimed)); return line; }
const EARLIER = " That was the earlier plan.";
let timer, shown;
// Screen readers hear each site's status by name. Changes that come together are read together.
const known = {}; let fresh = [], soon;
function announce() {
  for (const [id, { label }] of Object.entries(PARTNERS)) {
    const s = App.sites[id] ?? {}, leg = App.plan?.legs.find(l => l.partner === id);
    const now = leg ? (leg.state === "waiting" ? "" : [STATES[leg.state], leg.reason, leg.reference && `Reference ${leg.reference}`].filter(Boolean).join(". ")) : App.plan ? "" : s.options ? "price list ready" : s.failed ? "no answer" : "";
    if (now !== known[id]) { known[id] = now; if (now) fresh.push(`${label}: ${now}.`); }
  }
  if (!fresh.length || soon) return;
  soon = setTimeout(() => { soon = 0; $("#announce").append(...fresh.map(textContent => el("p", { textContent }))); fresh = []; while ($("#announce").children.length > 12) $("#announce").firstChild.remove(); }, 150);
}
function showVisitor(n) { $("#visitor").hidden = false; $("#visitor").textContent = `Two-visitor demo. You are visitor ${n}. Visitor ${3 - n}, in the other window, uses the same demo calendar, so only one of you can get a slot.`; }
export function draw() {
  const { event, plan } = App, ids = Object.keys(PARTNERS), picks = ids.filter(id => App.picks[id]), focus = document.activeElement?.name && document.activeElement.type === "radio" ? document.activeElement.name : null;
  for (const [k, v] of [["date", fixed() ? plan.date : event.date], ["people", fixed() ? plan.people : event.people], ["budget", Number.isFinite(event.budget) ? event.budget : undefined]]) { const i = $(`#${k}`); if (document.activeElement !== i) i.value = v ?? ""; i.disabled = fixed(); }
  for (const r of document.querySelectorAll("[name=confirm-on]")) { r.checked = r.value === App.confirmOn; r.disabled = App.running; }
  $("#plan").dataset.outcome = plan ? (App.running ? "working" : plan.outcome) : "open";
  announce(); $("#empty").disabled = App.running || plan?.outcome === "unknown";
  $("#stubs").replaceChildren(...ids.map(stub)); if (focus) $(`input[name="${focus}"]:checked`)?.focus();
  const total = plan ? plan.legs.reduce((n, l) => n + l.price, 0) : picks.reduce((n, id) => n + (App.sites[id]?.options?.find(o => o.item === App.picks[id])?.price ?? 0), 0);
  $("#total").textContent = plan?.outcome === "none" && !App.running ? "Nothing to pay" : total ? `Total $${total}` : "";
  const say = outcome(); if ($("#outcome").textContent !== say) $("#outcome").textContent = say;
  if (shown !== App.problems) { shown = App.problems; $("#problems").replaceChildren(...shown.map(p => el("li", { textContent: p }))); } // redrawing would announce it again
  const missing = ids.filter(id => !App.sites[id]?.options && !App.blocked.has(id));
  $("#ask").hidden = !!plan || !missing.length; $("#ask").textContent = `Ask ${missing.length === 1 ? PARTNERS[missing[0]].label : `${missing.length === 3 ? "all 3" : missing.length} sites`} myself`;
  $("#book").hidden = !!plan || !picks.length; $("#book").textContent = picks.length === 1 ? "Book it" : `Book all ${picks.length} or none`;
  const open = plan?.outcome === "unknown" && !App.running && !App.elsewhere && plan.legs.some(l => l.state === "unknown");
  $("#again").hidden = !open; $("#cancel").hidden = !open || plan.undo || !(Date.now() > heldUntil(plan)); $("#over").hidden = !plan || plan.outcome === "unknown";
  clearTimeout(timer); if (open && Date.now() <= heldUntil(plan)) timer = setTimeout(draw, Math.min(heldUntil(plan) - Date.now() + 100, 60_000));
  const line = [...document.querySelectorAll(".page-check")].at(-1); if (line && (!line.dataset.plan || line.dataset.plan === plan?.id)) { checkLine(line); if (plan) line.dataset.plan = plan.id; }
  else if (line && !line.textContent.endsWith(EARLIER)) line.textContent += EARLIER;
}

export function setUp({ ask, book }) {
  App.changed = draw; $("#date").min = today();
  $("#date").onchange = e => setEvent({ date: e.target.value || undefined });
  for (const k of ["people", "budget"]) $(`#${k}`).onchange = e => setEvent({ [k]: e.target.value === "" ? undefined : Number(e.target.value) });
  for (const r of document.querySelectorAll("[name=confirm-on]")) r.onchange = () => { App.confirmOn = r.value; };
  $("#event").onsubmit = e => e.preventDefault();
  $("#ask").onclick = () => ask(Object.keys(PARTNERS).filter(id => !App.sites[id]?.options && !App.blocked.has(id)));
  $("#book").onclick = () => book({ date: App.event.date ?? "", items: Object.keys(PARTNERS).filter(id => App.picks[id]).map(id => ({ partner: id, item: App.picks[id], price: App.sites[id].options.find(o => o.item === App.picks[id]).price })) });
  const press = (b, fn) => { b.onclick = async () => { b.disabled = true; try { await fn(); } finally { b.disabled = false; draw(); (b.hidden ? $("#plan-title") : b).focus(); } }; };
  press($("#again"), checkAgain); press($("#cancel"), cancelEverything); $("#over").onclick = startOver;
  $("#fault").append(...Object.entries(FAULTS).map(([value, textContent]) => el("option", { value, textContent }))); $("#fault").onchange = e => { App.fault = e.target.value; };
  $("#empty").onclick = emptyCalendar;
  if (VISITOR === 2) { showVisitor(2); $("#second").hidden = true; }
  $("#second").onclick = () => { if (window.open("/?visitor=2", "holdfast-visitor-2", "popup,width=1280,height=900")) showVisitor(1); };
  draw();
}
