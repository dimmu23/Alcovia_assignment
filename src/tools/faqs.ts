import type { FAQ } from "../store/loader.js";

const ignore = new Set(
  "a an the is are am i my we me to for on in of and at it can do does how what where when will could would please about get there if you your many times much need required policy allowed available".split(
    " ",
  ),
);
const aliases = new Map<string, string>();
for (const group of [
  "reschedule reschedules rescheduling rescheduled move moving postpone postponed rebook rebooking",
  "refund refunds refundable",
  "long duration length minutes",
  "miss misses missed missing skip skips skipped",
  "programme program",
  "pause paused pausing",
  "mentor mentors",
  "coach coaches",
  "session sessions appointment appointments",
  "workshop workshops",
  "parent parents",
  "student students",
  "month monthly",
  "report reports",
  "payment payments pay",
  "instalment instalments installment installments",
  "discount discounts",
  "escalation escalations",
  "sibling siblings",
  "change changing switch",
  "contact reach",
  "university college",
  "applications application",
  "privacy protected protect",
  "winter holiday holidays",
]) {
  const words = group.split(" ");
  for (const word of words) aliases.set(word, words[0]);
}

function words(text: string) {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function questionKey(text: string) {
  return words(text).join(" ");
}

function tokens(text: string) {
  const normalized = text
    .toLowerCase()
    .replace(/\bmoney back\b/g, "refund")
    .replace(/\bpayment plans?\b/g, "payment instalment");
  return new Set(
    words(normalized).filter((w) => !ignore.has(w)).map((w) => aliases.get(w) ?? w),
  );
}

// These terms can support a match, but are shared across unrelated FAQ topics.
const generic = new Set(
  [
    "mentor", "session", "coach", "student", "programme", "parent",
    "discount", "notice", "next", "month", "book",
  ],
);

function project({ faq_id, question, answer, updated_at }: FAQ) {
  return { faq_id, question, answer, updated_at };
}

export function searchFaqs(rows: FAQ[], coach: boolean, query: string) {
  const current = new Map<string, FAQ>();
  for (const row of rows) {
    if (row.audience !== "all" && !coach) continue;
    const key = questionKey(row.question);
    if ((current.get(key)?.updated_at ?? "") < row.updated_at) current.set(key, row);
  }

  const exact = current.get(questionKey(query));
  if (exact) return { results: [project(exact)] };

  const terms = [...tokens(query)];
  if (!terms.length) return { results: [] };
  function score(row: FAQ) {
    const question = tokens(row.question);
    const answer = tokens(row.answer);
    const hits = terms.filter((w) => question.has(w));
    const extra = terms.filter((w) => !question.has(w) && answer.has(w));
    if (![...hits, ...extra].some((w) => !generic.has(w))) return 0;
    // A partial answer-only match needs more than a single shared token.
    if (!hits.length && extra.length < 2 && extra.length !== terms.length) return 0;
    if (hits.length + extra.length < terms.length / 2) return 0;
    return hits.length * 4 + extra.length + hits.length / question.size;
  }
  const ranked = [...current.values()]
    .map((row) => ({ row, score: score(row) }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score);
  const relevant = ranked.filter((match) => match.score >= ranked[0].score / 2);
  return { results: relevant.map(({ row }) => project(row)) };
}
