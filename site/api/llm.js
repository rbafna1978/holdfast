// The no-key demo. It answers like a model, from a script, and runs the same agent network and booking code.
// It keeps nothing. Set as the manifest's router, marked "mock"; a visitor's own key never comes here.
import { parseEvent } from "../kit/check-plan.js";
import { mergeNeeds } from "../needs.js";
const WHO = { riverside_hall: "the hall", larkspur_catering: "the caterer", stagecraft_av: "the AV site" };
const call = (name, args) => ({ name, arguments: JSON.stringify(args) });
function script(all) {
  const messages = all.map(m => (m.role === "system" ? m : { ...m, content: String(m.content ?? "").slice(0, 4000) })); // the patterns below get slow on long junk
  const system = messages.filter(m => m.role === "system").map(m => String(m.content)).join("\n"), last = messages.findLastIndex(m => m.role === "user"), ask = String(messages[last]?.content ?? "");
  const tools = messages.slice(last + 1).filter(m => m.role === "tool").map(m => String(m.content)), today = new Date().toISOString().slice(0, 10);
  if (system.includes("You are the desk of")) {
    if (!tools.length) return { calls: [call("website_check_options", { date: parseEvent(ask, today).date ?? "" })] };
    const list = [...tools.at(-1).matchAll(/\{[^{}]*?"item":"([^"]+)"[^{}]*?"price":(\d+)[^{}]*?"maxPeople":(\d+)/g)].map(m => `${m[1]}, $${m[2]}, up to ${m[3]} people`);
    return { text: list.length ? list.join("; ") : "I could not read our list for that date." };
  }
  if (system.includes("You are the booker")) {
    if (tools.length) return { text: tools.at(-1).slice(0, 600) };
    return { calls: [call("website_book_plan", { date: parseEvent(ask, today).date ?? "", items: [...ask.matchAll(/(\w+): ([^,]+), (\d+)\./g)].map(m => ({ partner: m[1], item: m[2], price: Number(m[3]) })) })] };
  }
  const said = messages.filter(m => m.role === "user").map(m => String(m.content)), event = said.reduce((e, t) => ({ ...e, ...parseEvent(t, today) }), {});
  if (!event.date || !event.people) return { text: `Tell me ${!event.date ? "the date" : ""}${!event.date && !event.people ? " and " : ""}${!event.people ? "how many people are coming" : ""}, and I will ask the sites. For example: a room, food and AV for 60 people on 12 February 2027.` };
  const sites = said.reduce(mergeNeeds, null) ?? Object.keys(WHO), one = sites.length === 1;
  if (!tools.length) return { calls: sites.map(s => call(s, { request: `What do you have for ${event.people} people on ${event.date}, and what does it cost?` })) };
  if (tools.length === sites.length) {
    // The cheapest thing that is big enough, from each site's own answer.
    const picks = tools.map((t, i) => { const fit = [...t.matchAll(/([A-Z][\w ]+), \$(\d+), up to (\d+) people/g)].filter(m => Number(m[3]) >= event.people).sort((a, b) => a[2] - b[2])[0]; return fit && `${sites[i]}: ${fit[1]}, ${fit[2]}.`; });
    const gap = picks.findIndex(p => !p); if (gap >= 0) return { text: `I can't make a full plan: ${WHO[sites[gap]]} gave me nothing for ${event.people} people.` };
    return { calls: [call("booker", { request: `Date ${event.date}. ${picks.join(" ")}` })] };
  }
  const t = tools.at(-1), done = /"outcome"\s*:\s*"(\w+)"/.exec(t.replaceAll("\\", ""))?.[1];
  const reason = /"outcome"\s*:\s*"none","reason"\s*:\s*"([^"]+)"/.exec(t.replaceAll("\\", ""))?.[1]; if (reason) return { text: `Nothing new was booked. ${reason}` };
  return { text: { booked: one ? "It is booked. The reference is on the plan." : "It is all booked. The references are on the plan.", none: one ? "Nothing is booked. The site said no or did not answer." : "Nothing is booked. One site said no or did not answer, so the others were released.", unknown: `I don't know yet. ${one ? "The" : "One"} site stopped answering, and the page keeps checking it.` }[done] ?? (/cancel|declin/i.test(t) ? "You chose not to book, so nothing was sent." : "The page stopped that plan before asking you. The reason is next to the plan.") };
}
export async function POST(request) {
  const text = await request.text(); let body; try { if (text.length <= 200_000) body = JSON.parse(text); } catch {}
  if (!Array.isArray(body?.messages)) return Response.json({ error: { message: "Bad request" } }, { status: 400 });
  const r = script(body.messages), model = "scripted-demo", send = d => `data: ${JSON.stringify({ model, ...d })}\n\n`;
  return new Response(send({ choices: [{ delta: r.calls ? { tool_calls: r.calls.map((f, index) => ({ index, id: `call_${crypto.randomUUID()}`, type: "function", function: f })) } : { content: r.text } }] }) + send({ choices: [{ delta: {}, finish_reason: r.calls ? "tool_calls" : "stop" }] }) + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
}
