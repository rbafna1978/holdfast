// One partner's /mcp endpoint, and its daily cleanup.
import { createPartner } from "../kit/partner.js";
import { withFaults } from "./faults.js";
export const makeHandler = ({ site, caller, store, now = Date.now }) =>
  withFaults(createPartner({ prefix: site.prefix, items: site.options, store, allowedOrigins: [caller], now }), { store, now });
export const purgeOld = (store, now = Date.now()) => store.purge(now - 86_400_000);
