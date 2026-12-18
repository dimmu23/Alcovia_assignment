import { expect, it } from "vitest";
import faqs from "../data/faqs.json" with { type: "json" };
import { call } from "./fixture.js";

async function sessions(student_id: string, status?: string) {
  const result = await call("list_sessions", { student_id, status }, student_id);
  return result.data.sessions as { session_id: string; start: string; summary: string | null }[];
}

it("classifies elapsed S006 by start without inventing a completed status", async () => {
  expect(await sessions("ST002", "past")).toContainEqual(
    expect.objectContaining({ session_id: "S006", status: "scheduled" }),
  );
  expect((await sessions("ST002", "upcoming")).map((s) => s.session_id)).toEqual(["S020"]);
});
it("compares UTC S007 against 10:00 IST and places it first", async () => {
  expect((await sessions("ST007", "upcoming"))[0].session_id).toBe("S007");
});
it("keeps S009 visible only in the unfiltered list", async () => {
  expect((await sessions("ST004")).some((s) => s.session_id === "S009")).toBe(true);
  expect((await sessions("ST004", "upcoming")).map((s) => s.session_id)).toEqual(["S028"]);
});
it("returns a null summary for S011", async () => {
  expect((await sessions("ST009")).find((s) => s.session_id === "S011")?.summary).toBeNull();
});
it("returns duplicate S057 only once", async () => {
  expect((await sessions("ST012")).filter((s) => s.session_id === "S057")).toHaveLength(1);
});
it("preserves pre-existing holiday session S068", async () => {
  expect((await sessions("ST015", "upcoming"))[0].session_id).toBe("S068");
});
it("allows paused students to read history", async () => {
  expect(await sessions("ST013", "past")).toHaveLength(3);
});
it("distinguishes a missing roadmap from an empty collection", async () => {
  const args = { student_id: "ST015" };
  expect((await call("get_roadmap", args, "P015")).error.code).toBe("not_found");
  expect((await call("get_progress", args, "P015")).data.entries).toEqual([]);
});
it.each([
  ["ST002", "2026-12-17"],
  ["ST006", "2026-12-07"],
  ["ST011", "2026-11-09"],
])("normalizes %s day-first dates before inclusive filtering", async (student_id, date) => {
  const result = await call("get_progress", { student_id, from: date, to: date }, student_id);
  expect(result.data.entries).toEqual([expect.objectContaining({ date, student_id })]);
  expect(result.data.entries[0]).not.toHaveProperty("logged_by");
});
it("preserves conflicting evidence in the roadmap and L057", async () => {
  const args = { student_id: "ST002" };
  const roadmap = (await call("get_roadmap", args, "ST002")).data;
  const entries = (await call("get_progress", { ...args, from: "2026-12-18" }, "ST002")).data.entries;
  expect(JSON.stringify(roadmap)).toContain('"title":"Build the first prototype","status":"done"');
  expect(entries[0].text).toContain("still pending");
});

it.each([
  ["move a session", "F017"],
  ["how many times can I reschedule a session", "F017"],
  ["monthly reschedule limit", "F017"],
  ["how do I get my money back", "F018"],
  ["refund policy", "F018"],
  ["mentor session duration", "F004"],
  ["winter break", "F016"],
  ["sibling discount", "F015"],
  ["contact coach", "F006"],
  ["change my mentor", "F010"],
  ["workshops", "F009"],
  ["progress reports", "F007"],
  ["missed a session", "F005"],
  ["How many reschedules are allowed in a month?", "F017"],
  ["What if I skip my mentor appointment?", "F005"],
  ["What payment plans are available?", "F014"],
  ["Can I pay in installments?", "F014"],
])("ranks %s correctly and excludes stale answers", async (query, id) => {
  const { results } = (await call("search_faqs", { query })).data;
  expect(results[0]?.faq_id).toBe(id);
  expect(JSON.stringify(results)).not.toMatch(/F002|F003|F020|F021/);
});
it.each([
  ["escalation SLA", "F021"],
  ["retention discount", "F020"],
])("restricts %s to coaches", async (query, id) => {
  for (const caller of ["ST001", "P001"]) {
    expect((await call("search_faqs", { query }, caller)).data.results).toEqual([]);
  }
  expect((await call("search_faqs", { query }, "C01")).data.results[0].faq_id).toBe(id);
});
it.each([
  "mentor salary",
  "When is my next mentor session?",
  "When is my upcoming coach appointment?",
  "When can I book my next session?",
])(
  "does not substitute a policy for %s",
  async (query) => {
    expect((await call("search_faqs", { query })).data.results).toEqual([]);
  },
);

const replacements: Record<string, string> = { F002: "F017", F003: "F018" };
it.each(faqs)("returns the current, visible answer to the exact $faq_id question", async (faq) => {
  const currentId = replacements[faq.faq_id] ?? faq.faq_id;
  const query = " " + faq.question.toUpperCase().replace(/\?/g, "") + " ";
  for (const caller of ["ST001", "P001", "C01"]) {
    const { results } = (await call("search_faqs", { query }, caller)).data;
    const expected = faq.audience === "internal" && caller !== "C01" ? [] : [currentId];
    expect(results.map((row: { faq_id: string }) => row.faq_id)).toEqual(expected);
  }
});
