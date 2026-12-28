// Checks a proposed plan against the visitor's own words and the sites' own lists.
// The model's numbers are never used as the measure of anything.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const isDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) === d;
const only = list => { const s = new Set(list); return s.size === 1 ? [...s][0] : undefined; }; // two answers is no answer

// Reads { date?, people?, budget? } from what the visitor typed. Anything unclear is left out for them to fill in.
export function parseEvent(text, today) {
  const month = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?", day = "(\\d{1,2})(?:st|nd|rd|th)?", year = "(?:,?\\s+(\\d{4}))?";
  const make = (y, m, d) => {
    const iso = n => `${n}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (y) return iso(y);
    const now = Number(today.slice(0, 4)); return iso(now) >= today ? iso(now) : iso(now + 1);
  };
  const dates = [
    ...[...text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)].map(m => m[0]),
    ...[...text.matchAll(new RegExp(`\\b${day}\\s+(?:of\\s+)?${month}\\b${year}`, "gi"))].map(m => make(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1])),
    ...[...text.matchAll(new RegExp(`\\b${month}\\s+${day}\\b${year}`, "gi"))].map(m => make(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2])),
  ];
  const number = m => Number(m[1].replaceAll(",", ""));
  const people = [...text.matchAll(/\b(\d[\d,]*)\s+(?:people|persons|guests|students|attendees|members|of us)\b/gi)].map(number);
  if (!people.length) people.push(...[...text.matchAll(/\bfor\s+(\d[\d,]*)(?=\s+(?:on|at|under|with)\b|[.,!?]|\s*$)/gi)].map(number));
  const budget = [...text.matchAll(/\b(?:budget(?:\s+(?:is|of))?|under|below|max(?:imum)?(?:\s+of)?|up to|at most|no more than)\s*:?\s*(?:\$\s*(\d[\d,]*)|(\d[\d,]*)\s*(?:dollars|usd)\b)/gi)].map(m => number([, m[1] ?? m[2]]));
  const found = { date: only(dates), people: only(people), budget: only(budget) };
  if (!isDate(found.date)) delete found.date;
  for (const k of ["people", "budget"]) if (!(found[k] > 0)) delete found[k];
  return found;
}

// Returns what is wrong, in words for the visitor. An empty list means the dialog may open.
export function checkPlan({ event, date, items, options, today }) {
  const problems = [], add = p => problems.push(p);
  const people = Number.isInteger(event.people) && event.people > 0 ? event.people : null;
  if (!isDate(event.date)) add("Add a real date to your event.");
  else if (event.date < today) add(`${event.date} has passed.`);
  else if (date !== event.date) add(`The plan is for ${date}, and you asked for ${event.date}.`);
  if (!people) add("Add the number of people to your event.");
  if (!Array.isArray(items) || !items.length) return [...problems, "The plan has nothing in it."];
  const used = new Set(); let total = 0;
  for (const i of items) {
    if (typeof i?.partner !== "string" || typeof i.item !== "string") { add("The plan has an item with no site or name."); continue; }
    if (used.has(i.partner)) add(`${i.partner} is in the plan twice.`);
    used.add(i.partner);
    if (!Object.hasOwn(options, i.partner)) { add(`${i.partner} has not been asked yet.`); continue; }
    const real = options[i.partner].find(o => o.item === i.item);
    if (!real) { add(`${i.partner} does not offer "${i.item}" on this date.`); continue; }
    if (!real.free) add(`${i.item} is not free on this date.`);
    if (people && !(real.capacity >= people)) add(`${i.item} holds up to ${real.capacity} people, and you need ${people}.`);
    if (i.price !== real.price) add(`${i.item} costs $${real.price}, not $${i.price}.`);
    total += real.price;
  }
  if (event.budget != null && !(total <= event.budget)) add(`The total is $${total}, and your budget is $${event.budget}.`);
  return problems;
}
