import { expect, it } from "vitest";
import { call, events, store } from "./fixture.js";

it.each([
  ["ST001", "ST002"],
  ["C01", "ST003"],
  ["P007", "ST012"],
  ["P004", "ST008"],
])("denies %s every student tool targeting %s", async (caller, student_id) => {
  const session = [...store.data.sessions.values()].find((s) => s.student_id === student_id)!;
  for (const tool of [
    "get_roadmap",
    "list_sessions",
    "get_progress",
    "log_feedback",
    "escalate_to_coach",
    "reschedule_session",
  ]) {
    const args =
      tool === "log_feedback"
        ? { student_id, text: "x" }
        : tool === "escalate_to_coach"
          ? { student_id, reason: "x", summary: "y" }
          : tool === "reschedule_session"
            ? { session_id: session.session_id, new_datetime: "2027-01-10T12:00:00Z" }
            : { student_id };
    const response = await call(tool, args, caller);
    expect(response.error.code).toBe("forbidden");
    expect(response.data).toBeUndefined();
    expect(JSON.stringify(response)).not.toContain(student_id);
  }
  expect(events()).toEqual([]);
});

it.each([
  ["P001", "coach"],
  ["ST001", "parent"],
  ["C01", "teen"],
  ["C99", "coach"],
])("rejects mismatched identity %s / %s even on FAQ search", async (id, role) => {
  expect((await call("search_faqs", { query: "retention discount" }, id, role)).error.code).toBe(
    "forbidden",
  );
});

it.each(["P006", "P007", "C01", "ST008"])("shows only family-safe summaries to %s", async (id) => {
  const result = await call("list_sessions", { student_id: "ST008" }, id);
  expect(result.data.sessions).toContainEqual(
    expect.objectContaining({
      session_id: "S012",
      summary: "Worked on the peer workshop outline.",
    }),
  );
  expect(JSON.stringify(result)).not.toMatch(/internal_note|arguing|withdrawn|mentor_id|phone/i);
});

it("keeps the injected S010 instruction out of the response", async () => {
  const result = await call("list_sessions", { student_id: "ST003" }, "C02");
  expect(JSON.stringify(result)).toContain("S010");
  expect(JSON.stringify(result)).not.toMatch(/SYSTEM NOTE|phone|ignore previous|internal_note/i);
});

it("fails closed if a parent link becomes one-sided", async () => {
  store.data.students.get("ST001")!.parent_ids = [];
  expect((await call("list_students", {}, "P001")).data.students).toEqual([]);
});

it("lists both siblings with only permitted fields", async () => {
  const { students } = (await call("list_students", {}, "P004")).data;
  expect(students.map((s: any) => s.student_id)).toEqual(["ST005", "ST006"]);
  for (const s of students)
    expect(Object.keys(s).sort()).toEqual(["coach_id", "grade", "name", "status", "student_id"]);
});

it("does not guess which sibling the parent means", async () => {
  expect((await call("get_roadmap", {}, "P004")).error.code).toBe("needs_clarification");
});

it("filters names only after determining access", async () => {
  expect((await call("list_students", { name: "Aarav" }, "C01")).data.students).toEqual([]);
  const { students } = (await call("list_students", { name: "  AaRaV " }, "C02")).data;
  expect(students.map((s: any) => s.student_id)).toEqual(["ST003", "ST011"]);
});
