// Keeps the plan in the browser, so a reload can finish or undo it. It never holds the contact.
export { resumePlan as resume } from "./coordinator.js";
const DAY = 86_400_000; // partners remember a requestId for a day

export function journal(storage, now = Date.now, KEY = "holdfast-plan") {
  return {
    async save(plan, at = now()) { plan.savedAt = at; storage.setItem(KEY, JSON.stringify(plan)); },
    load() {
      let p; try { p = JSON.parse(storage.getItem(KEY)); } catch { return null; }
      return Array.isArray(p?.legs) && now() - p.createdAt < DAY ? p : null;
    },
    clear(id) { if (this.load()?.id === id) storage.removeItem(KEY); }, // another tab may have saved its own plan since
  };
}

// A second copy, in IndexedDB, that is on disk by the time save() returns. If IndexedDB is missing or stuck, the
// journal above still works, so nothing here ever stops a booking.
export function vault(idb, KEY = "holdfast-plan") {
  const act = (mode, run) => Promise.race([new Promise((ok, no) => {
    const open = idb.open("holdfast", 1); open.onupgradeneeded = () => open.result.createObjectStore("plans"); open.onerror = () => no(open.error);
    open.onsuccess = () => { const db = open.result, tx = db.transaction("plans", mode, { durability: "strict" }), r = run(tx.objectStore("plans")); tx.oncomplete = () => { db.close(); ok(r?.result); }; tx.onabort = () => { db.close(); no(tx.error); }; };
  }), new Promise((_, no) => setTimeout(no, 2000, new Error("IndexedDB did not answer")))]).catch(e => { console.warn("No second copy of the plan", e); });
  return {
    save: plan => act("readwrite", s => s.put(JSON.parse(JSON.stringify(plan)), KEY)),
    load: () => act("readonly", s => s.get(KEY)),
    clear: id => act("readwrite", s => { const r = s.get(KEY); r.onsuccess = () => { if (r.result?.id === id) s.delete(KEY); }; }),
  };
}

// One tab at a time works on a plan. Another tab gets "busy" and must send nothing, or waits for its turn.
export const withPlanLock = (locks, fn, { wait = false, name = "holdfast-plan" } = {}) => locks.request(name, { ifAvailable: !wait }, lock => (lock ? fn() : "busy"));
