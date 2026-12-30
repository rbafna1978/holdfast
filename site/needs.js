// Which sites the visitor's own words ask for. The page checks the agents against this, and the no-key demo follows it.
// ponytail: English word lists. A missed word only leaves a site unticked on the card, where the visitor can tick it.
const WORDS = {
  riverside_hall: /\b(?:rooms?|venues?|halls?|spaces?|studio)\b/i,
  larkspur_catering: /\b(?:food|cater\w*|buffet|snacks?|lunch|dinner|breakfast|meals?|drinks?|coffee|cookies|eat)\b/i,
  stagecraft_av: /\b(?:av|a\/v|audio|sound|speakers|projectors?|projection|mics?|microphones?|pa|screens?)\b/i,
};
const EVERY = Object.keys(WORDS), NOT = /\b(?:no|without|except|skip|don['\u2019]?t (?:need|want)|not)\b[^.;,]*/gi;
// Null means nothing was named yet, so every site may be asked. A new request replaces the last one, "add food too"
// adds to it, and "no AV" takes away.
export function mergeNeeds(need, said) {
  const text = String(said).slice(0, 4000), without = (text.match(NOT) ?? []).join(" "), wanted = text.replace(NOT, " ");
  const named = /\b(?:everything|all (?:three|3))\b/i.test(wanted) ? EVERY : EVERY.filter(s => WORDS[s].test(wanted)), dropped = EVERY.filter(s => WORDS[s].test(without));
  let next = need;
  if (named.length) next = /\b(?:too|also|add|as well|plus)\b/i.test(text) ? EVERY.filter(s => need?.includes(s) || named.includes(s)) : named;
  if (dropped.length) next = (next ?? EVERY).filter(s => !dropped.includes(s));
  return next?.length ? next : null;
}
