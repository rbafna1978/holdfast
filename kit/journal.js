// Keeps the plan in the browser, so a reload can finish or undo it. It never holds the contact.
export { resumePlan as resume } from "./coordinator.js";
const DAY = 86_400_000; // partners remember a requestId for a day

export function journal(storage, now = Date.now, KEY = "holdfast-plan") {
  return {
    async save(plan) { storage.setItem(KEY, JSON.stringify(plan)); },
    load() {
      let p; try { p = JSON.parse(storage.getItem(KEY)); } catch { return null; }
      return Array.isArray(p?.legs) && now() - p.createdAt < DAY ? p : null;
    },
    clear(id) { if (this.load()?.id === id) storage.removeItem(KEY); }, // another tab may have saved its own plan since
  };
}

// One tab at a time works on a plan. Another tab gets "busy" and must send nothing, or waits for its turn.
export const withPlanLock = (locks, fn, { wait = false, name = "holdfast-plan" } = {}) => locks.request(name, { ifAvailable: !wait }, lock => (lock ? fn() : "busy"));
