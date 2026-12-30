import test from "node:test";
import assert from "node:assert/strict";
import { partnerClient } from "../kit/client.js";

test("confirms and releases outlive the tab, holds do not", async () => {
  const seen = {}, c = partnerClient("https://partner.test/mcp", { fetchImpl: async (_, o) => { seen[JSON.parse(o.body).params.name] = o.keepalive; throw new Error("offline"); } });
  for (const op of ["hold", "confirm", "release", "status"]) await c[op]({ requestId: "x" });
  assert.deepEqual(seen, { hold_slot: false, confirm_slot: true, release_slot: true, slot_status: false });
});
