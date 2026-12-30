// Holdfast's own two endpoints. /api/plans keeps a plan's booking IDs while it is being confirmed. /api/sweep settles
// the ones whose page never came back. The sweep needs no secret: all it can do is finish or undo a plan that is
// over 10 minutes old, by the same rules as the page.
import { sweep } from "./kit/sweep.js";
import { callerKey } from "./partners/caller.js";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const plansApi = ({ store, sites, secret, now = Date.now }) => ({
  async plans(request) {
    const answer = status => new Response(null, { status, headers: { "Cache-Control": "no-store" } }), origin = request.headers.get("Origin");
    if (!["POST", "DELETE"].includes(request.method)) return answer(405);
    if (!URL.canParse(origin ?? "") || new URL(origin).host !== new URL(request.url).host) return answer(403); // the host only: a proxy may pass https on as http
    const text = await request.text(); let p; try { p = text.length <= 2000 && JSON.parse(text); } catch { /* refused below */ }
    if (!p || !UUID.test(p.id)) return answer(400);
    if (request.method === "DELETE") { await store.remove(p.id); return answer(204); }
    const { legs } = p; // the list may hold each site once
    if (!Array.isArray(legs) || !legs.length || !legs.every(l => l && Object.hasOwn(sites, l.partner) && UUID.test(l.requestId)) || new Set(legs.map(l => l.partner)).size !== legs.length) return answer(400);
    await store.save({ id: p.id, legs: legs.map(({ partner, requestId }) => ({ partner, requestId })) }, now(), callerKey(request, secret));
    return answer(204);
  },
  sweep: async () => Response.json(await sweep({ store, sites, now }), { headers: { "Cache-Control": "no-store" } }),
});
