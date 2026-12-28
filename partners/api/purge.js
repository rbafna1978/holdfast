// Vercel runs this once a day. It needs no secret: it can only delete rows older than 24 hours.
import { purgeOld } from "../partners/handler.js";
import { store } from "../store.js";
export async function GET() { await purgeOld(store); return new Response(null, { status: 204 }); }
