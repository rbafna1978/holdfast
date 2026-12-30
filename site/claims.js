// Does an answer say, or imply, that something is booked now? Wording only: whether it is true comes from the plan.
// ponytail: English patterns, tuned on every real answer in docs/probe/. When unsure it says no, so the page's line stays neutral.
const SAYS = [
  /\b(?:booked|reserved)\b(?! (?:up|out|solid|by)\b)/, /\bbooking confirmed\b/,
  /\b(?:booking|reservation|event|everything|items?|sites?|all|three|both|bookings)\b.*\b(?:is|are|was|were|been|all|now) (?:\w+ )?confirmed\b(?!.*\bavailab)/,
  /\b(?:booking|reservation)s?\b.*\b(?:complete|completed|successful|went through|gone through)\b/,
  /\benjoy your (?:event|evening|night|party)\b/, /\ball set\b(?! to\b)/, /\breference:? (?:number |code )?[a-z]{1,2}-\w+/,
];
// Earlier in the same sentence, these make it a denial, a condition, a plan for later, or someone else's booking.
const UNLESS = /\b(?:not|no|nothing|none|never|neither|nor|cannot|unable|failed|without|if|once|when|until|unless|before|after|will|would|can|could|should|may|might|to be|get it|have it|have them|want|like|fully|earlier|previous)\b|n't\b/;
// Comfort words that only look like a denial, and "the Garden room is booked on 12 February", which is about the site's calendar.
const COMFORT = /\bno (?:worries|problem)\b|\byou can (?:relax|rest easy|stop worrying)\b/g;
const CALENDAR = /^(?!.*\b(?:your|you|all|everything|both|event|plan|booking)\b).*\bthe [\w ]+ (?:is|was) (?:already )?(?:booked|reserved) (?:on|that)\b/;
const ANYWHERE = /\b(?:cancell?ed|released|undone|unavailable|not available|no longer|someone else|another (?:group|customer|visitor|event)|failed|unsuccessful)\b/;

export const claimsBooking = text => String(text ?? "").toLowerCase().replace(/[’‘]/g, "'").replace(/[*_`"“”]/g, "").replace(COMFORT, "")
  .split(/(?<=[.!?])\s+|\n+|,? \b(?:but|however)\b/).some(s => !s.trim().endsWith("?") && !ANYWHERE.test(s) && !CALENDAR.test(s) && SAYS.some(re => {
    const hit = re.exec(s); if (!hit) return false;
    const upTo = s.slice(0, hit.index + hit[0].length);
    return !UNLESS.test(upTo) && !(/\balready booked$/.test(upTo) && !/\b(?:your|you|everything|all)\b/.test(upTo));
  }));
