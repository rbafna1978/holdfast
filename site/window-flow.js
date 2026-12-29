// The fallback flow: each hold is confirmed in that site's own window, through the reference action bridge.
import { bookingAnswer } from "./kit/client.js";
const LOAD_MS = 10_000;

// Returns holdLeg for bookAll. Windows open one at a time. After the first one that does not hold, no more are opened.
export function windowHolds(plan) {
  let turn = Promise.resolve(), stop = false;
  const never = (leg, reason) => { stop = true; leg.releaseSent = true; return { state: "none", reason }; }; // nothing was sent, so there is nothing to release
  return leg => (turn = turn.then(async () => {
    if (stop || plan.undo) return never(leg, "Not asked");
    const { ActionBridgeClient } = await import("./runtime/action-transport.js"), { origin, searchParams } = new URL(leg.mcpUrl), fault = searchParams.get("fault");
    const bridge = new ActionBridgeClient(`${origin}/bridge/action-bridge.html`, leg.label);
    // The runtime waits 2 minutes for a window to load. This gives up sooner, and at once if the visitor closes it.
    let opened = 0; const guard = setInterval(() => { if (bridge.popup && !bridge.port) { opened ||= Date.now(); if (bridge.popup.closed || Date.now() - opened > LOAD_MS) bridge.dispose(); } }, 250);
    try {
      const ready = bridge.connect(true); document.querySelector(".ns-action-window:last-of-type button")?.scrollIntoView({ block: "nearest" });
      try { await ready; } catch { return never(leg, bridge.popup ? "Its window closed or did not load" : "You did not open its window"); } finally { clearInterval(guard); }
      const r = await bridge.request("execute", { name: "hold_in_window", requestId: leg.requestId, slyData: {}, args: { requestId: leg.requestId, sandbox: plan.sandbox, item: leg.item, date: plan.date, price: leg.price, people: plan.people, ...(fault && { demoFault: fault }) } }).then(a => bookingAnswer(a, leg.requestId), () => ({ lost: true }));
      stop = r.state !== "held"; return r;
    } finally { bridge.dispose(); }
  }));
}
