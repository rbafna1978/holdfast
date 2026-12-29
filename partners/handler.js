// One partner's /mcp endpoint, and its daily cleanup.
import { createPartner } from "../kit/partner.js";
import { withFaults } from "./faults.js";
import { callerKey } from "./caller.js";
export const makeHandler = ({ site, caller, store, now = Date.now, secret = "local" }) =>
  withFaults(createPartner({ prefix: site.prefix, items: site.options, store, allowedOrigins: [caller], now, callerOf: request => callerKey(request, secret) }), { store, now });
export const purgeOld = (store, now = Date.now()) => store.purge(now - 86_400_000);
