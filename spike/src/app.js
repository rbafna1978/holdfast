import { bookAll } from "./coordinator.js";
export const PARTNERS = {
  riverside_hall: { label: "Riverside Hall", origin: "http://localhost:8081" },
  larkspur_catering: { label: "Larkspur Catering", origin: "http://127.0.0.1:8082" },
  stagecraft_av: { label: "Stagecraft AV", origin: "http://[::1]:8083" },
};
export const App = { contact: null, legs: [] };
export function show(legs, outcome) {
  App.legs = legs;
  document.querySelector("#legs").replaceChildren(...legs.map(l => {
    const li = document.createElement("li"); li.dataset.state = l.state;
    const a = document.createElement("span"); a.textContent = `${l.label}: ${l.item}, $${l.price}`;
    const b = document.createElement("b"); b.textContent = l.state + (l.reason ? ` (${l.reason})` : ""); li.append(a, b); return li;
  }));
  if (outcome) document.querySelector("#outcome").textContent = { booked: "Everything is booked.", none: "Nothing is booked. Every hold was released or expires by itself.", unknown: "We don't know yet. Check with the site marked unknown before trying again." }[outcome];
}
export const itemsOf = args => args.items.map(i => ({ ...i, date: args.date, ...PARTNERS[i.partner] }));
export async function bookPlan(args) {
  const { outcome, legs } = await bookAll(itemsOf(args), App.contact, l => show(l));
  App.contact = null; show(legs, outcome);
  return { ok: outcome === "booked", outcome, items: legs.map(({ label, item, state, reason, reference }) => ({ label, item, state, reason, reference })) };
}
