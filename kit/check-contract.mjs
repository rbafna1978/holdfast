// Checks a live partner against contract.md. Usage: node kit/check-contract.mjs <mcp url> [--origin <caller origin>]
import test from "node:test";
import { contractSuite } from "../test/contract-suite.mjs";
const [url, , origin] = process.argv.slice(2);
if (!URL.canParse(url ?? "")) { console.error("Usage: node kit/check-contract.mjs <mcp url> [--origin <caller origin>]"); process.exit(2); }

const rpc = async (method, params, { origin: from = origin } = {}) => {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(from && { Origin: from }) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return { status: r.status, ...(r.status === 200 ? await r.json() : {}) };
};
const call = async (name, args, o) => { const r = await rpc("tools/call", { name, arguments: args }, o); return { ...r, result: r.result && JSON.parse(r.result.content[0].text) }; };
const { result } = await call("list_options", { date: new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10), sandbox: crypto.randomUUID() });
const strip = ({ free, ...o }) => o, big = result?.options.find(o => o.capacity >= 60), small = result?.options.find(o => o.capacity < 60);
if (!big || !small) { console.error("The site needs one option for 60 or more people and one for fewer."); process.exit(2); }
contractSuite(test, new URL(url).host, { call, rpc, sample: { big: strip(big), small: strip(small) } });
