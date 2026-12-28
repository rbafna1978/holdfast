import { AsyncLocalStorage } from "node:async_hooks";

export const SAMPLE = {
  big: { item: "Main room", detail: "Stage and chairs", price: 240, capacity: 80 },
  small: { item: "Studio", detail: "One table", price: 120, capacity: 25 },
};
// A partner with a clock the test can move, called in memory.
export function partnerRig(createPartner, store) {
  // Each test moves only its own clock, so tests can run at the same time.
  const skew = new AsyncLocalStorage(), now = () => Date.now() + (skew.getStore() ?? 0);
  const handler = createPartner({ prefix: "RH", items: Object.values(SAMPLE), store, allowedOrigins: ["https://holdfast.test"], now });
  const rpc = async (method, params, { origin = "https://holdfast.test" } = {}) => {
    const r = await handler(new Request("https://hall.test/mcp", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
    return { status: r.status, ...(r.status === 200 ? await r.json() : {}) };
  };
  const call = async (name, args, o) => { const r = await rpc("tools/call", { name, arguments: args }, o); return { ...r, result: r.result && JSON.parse(r.result.content[0].text) }; };
  return { handler, rpc, call, now, clock: { advance: ms => { skew.enterWith((skew.getStore() ?? 0) + ms); } } };
}
