// The fallback flow: this site's own window, where Holdfast's visitor checks one item and confirms the hold here.
// Agents never get this action. It is not in the manifest's agentTools.
import { SITE, CALLER } from "../site.js";
const MINUTES = 10; // the longest hold the contract allows, so the first one outlasts the other sites' windows
const text = maxLength => ({ type: "string", maxLength }), el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const tool = async (name, args, fault) => {
  const r = await fetch(`/mcp${fault ? `?fault=${encodeURIComponent(fault)}` : ""}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const m = await r.json(); if (m.error) throw new Error(m.error.message);
  return JSON.parse(m.result.content[0].text);
};

async function ask({ demoFault, ...want }, { callerOrigin }) {
  const { requestId, item, date, price, people } = want, real = (await tool("list_options", { date, sandbox: want.sandbox })).options.find(o => o.item === item);
  if (!real || real.price !== price) return { requestId, state: "refused", reason: real ? `The price is $${real.price}` : "No such item" };
  return new Promise((resolve, reject) => {
    document.title = `${SITE.label}: hold this?`; document.documentElement.lang = "en";
    document.head.append(el("meta", { name: "viewport", content: "width=device-width, initial-scale=1" }), el("link", { rel: "stylesheet", href: new URL("../styles.css", import.meta.url).href })); document.documentElement.style.setProperty("--brand", SITE.color);
    const day = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }), until = new Date(Date.now() + MINUTES * 60_000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const yes = el("button", { textContent: "Hold it" }), no = el("button", { textContent: "Don't hold it", className: "quiet" }), title = el("h2", { textContent: "Hold this for you?", tabIndex: -1 });
    yes.onclick = () => { yes.disabled = no.disabled = true; tool("hold_slot", { ...want, holdSeconds: MINUTES * 60 }, demoFault).then(resolve, reject); };
    no.onclick = () => resolve({ requestId, state: "none", reason: "You said no in this site's window" });
    document.body.append(el("p", { className: "demo", textContent: "Demo business. Nothing here is real." }), el("header", {}, el("h1", { textContent: SITE.label })), el("main", {}, title,
      el("p", { textContent: `Holdfast at ${new URL(callerOrigin).host} asks us to hold this:` }),
      el("ul", {}, el("li", {}, el("b", { textContent: item }), el("span", { textContent: `${day}, ${people} people` }), el("b", { textContent: `$${real.price}` }))),
      el("p", { textContent: `We hold it for ${MINUTES} minutes, until about ${until}. Nothing is booked yet. We book it if your other sites can hold their part too, and let it go if they can't.` }),
      el("div", { className: "buttons" }, yes, no)));
    title.focus();
  });
}
export const holdWindow = {
  name: "hold_in_window", description: "Ask the visitor, in this site's own window, to hold one item. It is booked only if every other site holds its part.",
  effect: "irreversible", availability: "bridge", callerOrigins: [CALLER], confirmsInWindow: true, execute: ask,
  inputSchema: { type: "object", additionalProperties: false, required: ["requestId", "sandbox", "item", "date", "price", "people"], properties: { requestId: text(36), sandbox: text(36), item: text(80), date: text(10), price: { type: "number" }, people: { type: "integer" }, demoFault: text(30) } },
};
