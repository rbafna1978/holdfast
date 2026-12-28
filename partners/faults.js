// The demo's "Break something" menu. The page adds ?fault=<name> to one site's address for one plan, so a
// fault never touches another visitor. The booking rules themselves are in kit/partner.js.
export const FAULTS = {
  "taken": "Someone takes the slot first",
  "down": "The site is down",
  "lost-confirm-reply": "It books, but the reply is lost",
  "silent-then-expired": "It goes silent, and the hold runs out",
  "silent-then-booked": "It goes silent, but it did book",
};
const HOLD = 15, EXTRA = 5000; // a silent site comes back 5 seconds after its 15 second hold has run out

export const withFaults = (partner, { store, now }) => async request => {
  const fault = new URL(request.url).searchParams.get("fault");
  if (request.method !== "POST" || !Object.hasOwn(FAULTS, fault ?? "")) return partner(request);
  const silent = async () => new Response(null, { status: 503, headers: (await partner(new Request(request.url, { method: "OPTIONS", headers: request.headers }))).headers });
  if (fault === "down") return silent();
  const text = await request.text(), send = body => partner(new Request(request.url, { method: "POST", headers: request.headers, body }));
  let m; try { m = JSON.parse(text); } catch { return send(text); }
  const op = m?.params?.name, args = m?.params?.arguments ?? {};
  if (op === "hold_slot") {
    if (fault === "taken") await send(JSON.stringify({ ...m, params: { name: op, arguments: { ...args, requestId: crypto.randomUUID(), holdSeconds: HOLD } } })); // a rival gets there first
    return send(fault.startsWith("silent") ? JSON.stringify({ ...m, params: { name: op, arguments: { ...args, holdSeconds: HOLD } } }) : text);
  }
  if (fault === "lost-confirm-reply" && op === "confirm_slot") { await send(text); return silent(); }
  if (fault.startsWith("silent") && typeof args.requestId === "string") {
    if (fault === "silent-then-booked" && op === "confirm_slot") await send(text);
    const row = await store.get(args.requestId.toLowerCase(), now()).catch(() => null);
    if (row?.expiresAt && now() < row.expiresAt + EXTRA) return silent();
  }
  return send(text);
};
