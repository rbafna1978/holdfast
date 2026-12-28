// Keeps the plan in the browser, so a reload can finish or undo it. It never holds the contact.
export { resumePlan as resume } from "./coordinator.js";
const KEY = "holdfast-plan", DAY = 86_400_000; // partners remember a requestId for a day

export function journal(storage, now = Date.now) {
  return {
    async save(plan) { storage.setItem(KEY, JSON.stringify({ ...plan, savedAt: now() })); },
    load() {
      let p; try { p = JSON.parse(storage.getItem(KEY)); } catch { return null; }
      return Array.isArray(p?.legs) && now() - p.savedAt < DAY ? p : null;
    },
    clear() { storage.removeItem(KEY); },
  };
}

// One tab at a time works on a plan. Another tab gets "busy" and must send nothing.
export const withPlanLock = (locks, fn) => locks.request("holdfast-plan", { ifAvailable: true }, lock => (lock ? fn() : "busy"));
