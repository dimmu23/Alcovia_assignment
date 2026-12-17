import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { loadData } from "./loader.js";
import type { Caller } from "../policies/access.js";

const message = z.string().min(1);
const action = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reschedule_session"),
    session_id: message,
    old_start: message,
    new_start: z.iso.datetime({ offset: true }),
  }),
  z.object({ action: z.literal("log_feedback"), feedback_id: message, text: message }),
  z.object({
    action: z.literal("escalate_to_coach"),
    task_id: message,
    coach_id: message,
    reason: message,
    summary: message,
  }),
]);
const event = z.intersection(
  action,
  z.object({
    student_id: message,
    caller_id: message,
    role: z.enum(["teen", "parent", "coach"]),
    created_at: z.iso.datetime({ offset: true }),
  }),
);
type Event = z.infer<typeof event>;

export class Store {
  data = loadData();
  private history: Event[] = [];

  constructor(private readonly path = "actions_log.jsonl") {
    if (!existsSync(path)) return;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      const record = event.parse(JSON.parse(line));
      if (record.action === "reschedule_session") {
        const session = this.data.sessions.get(record.session_id);
        if (session?.student_id !== record.student_id || session.start !== record.old_start) {
          throw new Error("Action log does not match session state");
        }
      }
      this.apply(record);
    }
  }

  private apply(record: Event) {
    if (record.action === "reschedule_session") {
      this.data.sessions.get(record.session_id)!.start = record.new_start;
    }
    this.history.push(record);
  }

  monthlyMoves(studentId: string) {
    const month = this.data.now.toFormat("yyyy-MM");
    return this.history.filter(
      (e) =>
        e.action === "reschedule_session" &&
        e.student_id === studentId &&
        e.created_at.startsWith(month),
    ).length;
  }

  // No await between checking policy and applying a write. One process, one writer.
  commit(caller: Caller, student_id: string, change: z.infer<typeof action>) {
    const record = event.parse({ ...caller, student_id, ...change, created_at: this.data.now.toISO() });
    appendFileSync(this.path, JSON.stringify(record) + "\n", { flush: true });
    this.apply(record);
  }

  reset() {
    const original = loadData();
    writeFileSync(this.path, "");
    this.data = original;
    this.history = [];
  }
}
