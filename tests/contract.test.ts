import { expect, it } from "vitest";
import request from "supertest";
import samples from "../data/sample_calls.json" with { type: "json" };
import { app, call, events } from "./fixture.js";

it.each(samples)("matches the supplied $tool example", async (sample) => {
  const { body } = await request(app)
    .post("/tools/" + sample.tool)
    .send(sample.request)
    .expect(200);
  const expected = structuredClone(sample.response);
  if (expected.data.task) expected.data.task.task_id = expect.any(String);
  if (expected.data.feedback) expected.data.feedback.feedback_id = expect.any(String);
  expect(body).toEqual(expected);
});

it("publishes exactly the eight tool schemas with the correct required fields", async () => {
  const { body } = await request(app).get("/tools").expect(200);
  expect(body.map((t: { name: string }) => t.name).sort()).toEqual(samples.map((s) => s.tool).sort());
  const required: Record<string, string[]> = {
    list_students: [],
    get_roadmap: ["student_id"],
    list_sessions: ["student_id"],
    get_progress: ["student_id"],
    search_faqs: ["query"],
    reschedule_session: ["session_id", "new_datetime"],
    escalate_to_coach: ["student_id", "reason", "summary"],
    log_feedback: ["student_id", "text"],
  };
  for (const { name, description, parameters } of body) {
    expect(description.length).toBeGreaterThan(40);
    expect(parameters.type).toBe("object");
    expect(parameters.additionalProperties).toBe(false);
    expect(parameters.required ?? []).toEqual(required[name]);
  }
});

it("rejects malformed JSON with a safe envelope", async () => {
  const { body } = await request(app).post("/tools/list_students").type("json").send("{").expect(400);
  expect(body.error.code).toBe("invalid_request");
});

it.each(["constructor", "unknown", "toString"])("rejects unregistered tool %s", async (name) => {
  expect((await call(name, {})).error.code).toBe("not_found");
});

it.each([undefined, null, "", " \t "])("requests clarification for missing values (%j)", async (value) => {
  expect((await call("get_roadmap", { student_id: value })).error.code).toBe("needs_clarification");
  expect((await call("reschedule_session", {
    session_id: value, new_datetime: "2026-12-28T17:30:00+05:30",
  }, "P014")).error.code).toBe("needs_clarification");
  expect((await call("reschedule_session", {
    session_id: "S005", new_datetime: value,
  }, "P014")).error.code).toBe("needs_clarification");
  expect(events()).toEqual([]);
});

it.each([null, [], "{}", { caller_id: "P001", role: "parent", args: [] }])(
  "rejects non-envelope JSON %j",
  async (body) => {
    const { body: result } = await request(app)
      .post("/tools/list_students").type("json").send(JSON.stringify(body));
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_request" } });
  },
);

it.each([
  ["list_sessions", { student_id: "ST001", status: "later" }],
  ["list_students", { role: "coach" }],
  ["get_progress", { student_id: 1 }],
  ["reschedule_session", { session_id: "S005", new_datetime: 1 }],
  ["get_progress", { student_id: "ST001", from: "2026-02-30" }],
  ["get_progress", { student_id: "ST001", from: "2026-11-01", to: "2026-10-31" }],
  ["search_faqs", { query: " " }],
  ["log_feedback", { student_id: "ST001", text: "  " }],
  ["escalate_to_coach", { student_id: "ST001", reason: " ", summary: "hello" }],
  ["escalate_to_coach", { student_id: "ST001", coach_id: "C03", reason: "move", summary: "hello" }],
] as const)("rejects invalid %s arguments %j", async (name, args) => {
  expect((await call(name, args)).error.code).toBe("invalid_request");
});
