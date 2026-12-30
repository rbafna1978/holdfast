// Checks a proposed plan against the visitor's own words and the sites' own lists.
// The model's numbers are never used as the measure of anything.
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = `(${MONTHS.flatMap(m => [m, m.slice(0, 3)]).join("|")}|sept)\\b`, monthOf = m => MONTHS.findIndex(x => x.startsWith(m.toLowerCase().slice(0, 3))) + 1;
const PEOPLE = "(?:people|persons|guests|students|attendees|members|friends|kids|adults|of us)\\b", NUM = "(\\d[\\d,]{0,11}(?:\\.\\d{1,2})?)(?![\\d,]{0,12}\\d)";
const isDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) === d;
const only = list => { const s = new Set(list); return s.size === 1 ? [...s][0] : undefined; }; // two answers is no answer

// Reads { date?, people?, budget? } from what the visitor typed. Two candidates is no answer: anything unclear is
// left out for them to fill in. A budget that is mentioned but not readable is "unclear", which blocks booking.
export function parseEvent(text, today) {
  text = text.slice(0, 4000); // the patterns below get slow on long junk
  const all = (re, flags = "gi") => [...text.matchAll(new RegExp(re, flags))], number = s => Number(s.replaceAll(",", ""));
  const day = "(\\d{1,2})(?:st|nd|rd|th)?", year = "(?:\\.?,?\\s+(\\d{4})\\b)?", notPeople = `(?!\\s+${PEOPLE})`;
  const make = (y, m, d) => {
    const iso = n => `${n}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, now = Number(today.slice(0, 4));
    return y ? iso(y) : iso(now) >= today ? iso(now) : iso(now + 1);
  };
  const range = all(`\\d(?:st|nd|rd|th)?\\s*(?:-|\u2013|to|until|and|or|&|/)\\s*${day}\\s+(?:of\\s+)?${MONTH}|\\b${MONTH}\\s+${day}\\s*(?:-|\u2013|to|until|and|or|&)\\s*\\d`).length > 0;
  const date = range ? undefined : only([
    ...all("\\b\\d{4}-\\d{2}-\\d{2}\\b").map(m => m[0]),
    ...all(`\\b${day}\\s+(?:of\\s+)?${MONTH}${year}`).map(m => make(m[3], monthOf(m[2]), m[1])),
    ...all(`\\b${MONTH}\\.?\\s+${day}\\b${notPeople}${year}`).map(m => make(m[3], monthOf(m[1]), m[2])),
  ]);
  // Every number that could be the size of the party, by where it stands in the text.
  const sizes = new Map([...all(`\\b${NUM}\\s+${PEOPLE}`).map(m => [m.index, m[1]]), ...all(`\\bfor\\s+${NUM}(?=\\s+(?:on|at|under|with)\\b|[.,!?]|\\s*$)`).map(m => [m.index + m[0].length - m[1].length, m[1]])]);
  const people = sizes.size === 1 ? number([...sizes.values()][0]) : undefined;
  const limit = "budget|under|below|within|less than|max|maximum|up to|at most|no more than|not more than", spend = all(`\\$\\s*${NUM}k?\\b|\\b${NUM}\\s*(?:dollars|usd|bucks)\\b|\\bbudget(?:\\s+(?:is|of|around|about))*\\s*:?\\s*${NUM}\\b(?!\\s*k\\b)`);
  const amounts = spend.filter(m => !/k$/i.test(m[0])).map(m => number(m[1] ?? m[2] ?? m[3])), limited = all(`\\b(?:${limit})\\b`).length > 0;
  const hinted = all(`\\bbudget|[\u20ac\u00a3]|\\b(?:euros?|pounds|dollars|usd|bucks)\\b|\\$\\s*\\d|\\b(?:${limit})\\s+\\d+(?!\\d)${notPeople}`).length > 0;
  const budget = limited && spend.length === 1 && amounts.length === 1 && amounts[0] > 0 ? amounts[0] : hinted && (limited || spend.length > 1 || all("[\u20ac\u00a3]|\\$\\s*\\d[\\d,.]*k\\b").length) ? "unclear" : undefined;
  return { ...(isDate(date) && { date }), ...(people > 0 && { people }), ...(budget && { budget }) };
}

// Adds what a message said to the event. A message that contradicts it ("5 people are vegan" after "60 people")
// blanks that field, because code cannot tell a correction from a detail. The visitor sets it.
export function mergeEvent(event, said) {
  const next = { ...event }, clashes = [];
  for (const [k, v] of Object.entries(said)) {
    if (next[k] === undefined || next[k] === v) { next[k] = v; continue; }
    if (k === "budget") { next[k] = "unclear"; continue; }
    clashes.push(k === "people" ? `You said ${next[k]} people before and ${v} now. Set the number in your event.` : `You said ${next[k]} before and ${v} now. Set the date in your event.`); delete next[k];
  }
  return { event: next, clashes };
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
  if (event.budget && !Number.isFinite(event.budget)) add("Add your budget to your event, or 0 for no limit.");
  else if (event.budget && !(total <= event.budget)) add(`The total is $${total}, and your budget is $${event.budget}.`);
  return problems;
}
