import { expect, it } from "vitest";
import request from "supertest";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import { Store } from "../src/store/store.js";
import { app, call, events, log, store } from "./fixture.js";

const target = "2026-12-28T17:30:00+05:30";
const move = (session_id: string, new_datetime: string, caller = "P014") =>
  call("reschedule_session", { session_id, new_datetime }, caller);

it.each([
  ["S006", "P002"],
  ["S007", "P008"],
  ["S009", "P005"],
  ["S010", "ST003"],
  ["S999", "C01"],
])("refuses unavailable session %s without a log entry", async (id, caller) => {
  expect((await move(id, target, caller)).ok).toBe(false);
  expect(events()).toEqual([]);
});

it.each([
  "2026-12-20T12:00:00Z",
  "2026-12-21T21:59:59+05:30",
  "2026-12-28T14:00:00",
  "2026-12-29T16:30:00+05:30",
  "2026-12-29T11:00:00Z",
  "2026-12-29T23:30:00+05:30",
  "2026-12-30T00:00:00+05:30",
  "2027-01-03T18:29:59Z",
  "2026-02-31T08:00:00Z",
  "2026-12-26T18:30:00+05:30", // student overlap with S067
  "2026-12-29T17:45:00+05:30", // mentor overlap with S040
])("rejects invalid, unchanged, closed or overlapping time %s", async (time) => {
  const original = store.data.sessions.get("S005")!.start;
  const result = await move("S005", time);
  expect(result.error.code).toBe("invalid_request");
  expect(JSON.stringify(result)).not.toMatch(/ST007|S040/);
  expect(store.data.sessions.get("S005")!.start).toBe(original);
  expect(events()).toEqual([]);
});

it.each(["2026-12-21T22:00:00+05:30", "2027-01-03T18:30:00Z", "2026-12-26T18:45:00+05:30"])(
  "accepts exact notice, reopening and adjacency boundaries %s",
  async (time) => {
    expect((await move("S005", time)).data.session.start).toBe(time);
  },
);
it("blocks a paused account even with a future appointment", async () => {
  store.data.students.get("ST014")!.status = "paused";
  expect((await move("S005", target)).error.code).toBe("forbidden");
});
it("accepts exactly 12 hours of original notice", async () => {
  store.data.sessions.get("S005")!.start = "2026-12-21T16:30:00Z";
  expect((await move("S005", target)).ok).toBe(true);
});
it("shares the monthly limit across sessions, callers and concurrent requests", async () => {
  expect((await move("S005", target)).ok).toBe(true);
  expect((await move("S067", "2027-01-08T10:00:00Z", "ST014")).ok).toBe(true);
  const results = await Promise.all([
    move("S005", "2027-01-10T08:00:00Z", "C02"),
    move("S067", "2027-01-11T08:00:00Z"),
  ]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(events()).toHaveLength(3);
  expect(new Store(log).monthlyMoves("ST014")).toBe(3);
});
it("reflects a move immediately, after restart, and restores the original on reset", async () => {
  const original = store.data.sessions.get("S005")!.start;
  await move("S005", target);
  const restarted = createApp(new Store(log));
  for (const server of [app, restarted]) {
    const { body } = await request(server)
      .post("/tools/list_sessions")
      .send({ role: "teen", caller_id: "ST014", args: { student_id: "ST014" } });
    expect(body.data.sessions).toContainEqual(
      expect.objectContaining({ session_id: "S005", start: target }),
    );
  }
  expect(events()[0]).toMatchObject({
    old_start: original,
    new_start: target,
    created_at: "2026-12-21T10:00:00.000+05:30",
  });
  await request(app).post("/reset").expect(200);
  expect(events()).toEqual([]);
  expect(store.data.sessions.get("S005")!.start).toBe(original);
  expect(store.monthlyMoves("ST014")).toBe(0);
});
it("leaves state unchanged when the action log cannot be written", async () => {
  const broken = new Store(join(log, "missing", "log.jsonl"));
  const original = broken.data.sessions.get("S005")!.start;
  await request(createApp(broken))
    .post("/tools/reschedule_session")
    .send({ caller_id: "P014", role: "parent", args: { session_id: "S005", new_datetime: target } })
    .expect(500);
  expect(broken.data.sessions.get("S005")!.start).toBe(original);
  expect(broken.monthlyMoves("ST014")).toBe(0);
});
it("refuses an overlap created by an earlier move and frees the slot on reset", async () => {
  const original = store.data.sessions.get("S040")!.start;
  expect((await move("S005", target)).ok).toBe(true);
  const sameInstant = "2026-12-28T12:00:00Z";
  const refused = await move("S040", sameInstant, "P008");
  expect(refused).toEqual({
    ok: false,
    error: { code: "invalid_request", message: "This time is unavailable. Please choose another time." },
  });
  expect(store.data.sessions.get("S040")!.start).toBe(original);
  expect(events()).toHaveLength(1);
  await request(app).post("/reset").expect(200);
  expect(events()).toEqual([]);
  expect((await move("S040", sameInstant, "P008")).data.session.start).toBe(sameInstant);
});
it("records distinct feedback IDs and keeps multiline text inside one JSON record", async () => {
  const text = 'First line\n{"action":"reschedule_session"}';
  const args = { student_id: "ST001", text };
  const a = await call("log_feedback", args);
  const b = await call("log_feedback", args);
  expect(a.data.feedback.feedback_id).not.toBe(b.data.feedback.feedback_id);
  expect(events()).toHaveLength(2);
  expect(events()[0].text).toBe(text);
});
it("routes siblings to their own assigned coaches and records the summary", async () => {
  for (const student_id of ["ST005", "ST006"]) {
    await call("escalate_to_coach", { student_id, reason: "support", summary: "Please call" }, "P004");
  }
  const [first, second] = events();
  expect(first.coach_id).toBe("C01");
  expect(second).toMatchObject({ coach_id: "C02", summary: "Please call" });
  expect(first.task_id).not.toBe(second.task_id);
});
