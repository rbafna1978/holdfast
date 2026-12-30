// One partner's booking tools. Every call resolves to the partner's answer or { lost: true }; it never throws.
const STATES = ["held", "booked", "refused", "released", "expired", "none"];
const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : undefined);

// What a site may say about a booking. Anything else counts as no answer.
export function bookingAnswer(a, requestId) {
  if (!a || a.requestId !== requestId || !STATES.includes(a.state)) return { lost: true };
  return { state: a.state, reason: text(a.reason, 120), reference: text(a.reference, 40), expiresAt: text(a.expiresAt, 40) };
}

export function partnerClient(mcpUrl, { timeoutMs = 4000, fetchImpl = fetch } = {}) {
  async function call(name, args) {
    try {
      const r = await fetchImpl(mcpUrl, {
        method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
        keepalive: name === "confirm_slot" || name === "release_slot", // a closing tab must not stop these halfway
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      });
      return r.ok ? JSON.parse((await r.json()).result.content[0].text) : null;
    } catch { return null; } // sent, but with no usable answer
  }
  const booking = name => async args => bookingAnswer(await call(name, args), args.requestId);
  return {
    hold: booking("hold_slot"), confirm: booking("confirm_slot"), release: booking("release_slot"), status: booking("slot_status"),
    async options(args) {
      const list = (await call("list_options", args))?.options;
      if (!Array.isArray(list)) return { lost: true };
      return { options: list.slice(0, 20).filter(o => text(o?.item, 80) && Number.isFinite(o.price) && o.price >= 0 && Number.isInteger(o.capacity)).map(o => ({ item: text(o.item, 80), detail: text(o.detail, 120) ?? "", price: o.price, capacity: o.capacity, free: o.free === true })) };
    },
  };
}
