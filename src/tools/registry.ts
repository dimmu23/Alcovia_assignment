import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Access } from "../policies/access.js";
import type { Store } from "../store/store.js";
import { fail } from "../shared/errors.js";
import { listSessions, reschedule } from "./sessions.js";
import { searchFaqs } from "./faqs.js";

type Context = { store: Store; access: Access };
const text = z.string().trim().min(1);
const student_id = text.describe("Exact student_id returned by list_students.");
const session_id = text.describe("Exact session_id returned by list_sessions.");
const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

function tool<S extends z.ZodObject>(
  name: string,
  description: string,
  schema: S,
  handle: (context: Context, args: z.output<S>) => unknown,
) {
  return {
    spec: { name, description, parameters: z.toJSONSchema(schema, { io: "input" }) },
    run(context: Context, args: Record<string, unknown>) {
      for (const key of ["student_id", "session_id", "new_datetime"]) {
        const value = args[key];
        if (key in schema.shape && (value == null || (typeof value === "string" && !value.trim()))) {
          const message = key === "new_datetime"
            ? "Ask for the new date and time, including its time zone."
            : `Ask which record to use and supply ${key}.`;
          fail("needs_clarification", message);
        }
      }
      const result = schema.safeParse(args);
      if (!result.success) {
        const issue = result.error.issues[0];
        if (issue.code === "unrecognized_keys")
          fail("invalid_request", "Use only the arguments listed by GET /tools.");
        fail("invalid_request", `Check ${issue.path.join(".") || "arguments"}: ${issue.message}`);
      }
      return handle(context, result.data);
    },
  };
}

const tools = [
  tool(
    "list_students",
    "Find students this caller can act for. Optional name matches part of a name, ignoring case. If multiple match, ask which one before using an ID. Never guess an ID.",
    z.strictObject({ name: text.optional() }),
    ({ store, access }, { name }) => {
      const students = [...store.data.students.values()]
        .filter(access.canAccess)
        .filter((s) => !name || normalize(s.name).includes(normalize(name)))
        .map(({ student_id, name, grade, coach_id, status }) => ({
          student_id,
          name: name.trim(),
          grade,
          coach_id,
          status,
        }));
      return { students };
    },
  ),
  tool(
    "get_roadmap",
    "Read recorded goals, milestones, statuses and due dates. Check updated_at against recent progress. If records disagree, explain the discrepancy. not_found means no record is available.",
    z.strictObject({ student_id }),
    ({ store, access }, args) => {
      access.requireStudent(args.student_id);
      return store.data.roadmaps.get(args.student_id) ?? fail("not_found", "No roadmap is available.");
    },
  ),
  tool(
    "list_sessions",
    "Find session IDs, times and family summaries, earliest first. Use upcoming for the next scheduled session, past for elapsed non-cancelled sessions, or omit status for all including cancellations. An empty list means no matching records.",
    z.strictObject({ student_id, status: z.enum(["upcoming", "past"]).optional() }),
    ({ store, access }, args) => {
      access.requireStudent(args.student_id);
      return listSessions(store.data, args.student_id, args.status);
    },
  ),
  tool(
    "get_progress",
    "Read dated progress entries, earliest first. Optional from and to are inclusive YYYY-MM-DD dates. Empty results mean no entries were recorded for this range.",
    z.strictObject({ student_id, from: z.iso.date().optional(), to: z.iso.date().optional() }),
    ({ store, access }, args) => {
      access.requireStudent(args.student_id);
      const { from, to } = args;
      if (from && to && from > to) fail("invalid_request", "from must be on or before to.");
      return {
        entries: store.data.entries.filter(
          (e) => e.student_id === args.student_id && (!from || e.date >= from) && (!to || e.date <= to),
        ),
      };
    },
  ),
  tool(
    "search_faqs",
    "Search current programme FAQs visible to the caller. Use a short specific question or keywords. Use list_sessions for a student's schedule. If results are empty or irrelevant, say the answer is unavailable. Never infer a policy.",
    z.strictObject({ query: text }),
    ({ store, access }, { query }) => searchFaqs(store.data.faqs, access.caller.role === "coach", query),
  ),
  tool(
    "reschedule_session",
    "Move one confirmed upcoming session. Use list_sessions and an ISO datetime with UTC offset. Ask for missing details on needs_clarification. Requires 12 hours' notice, availability and remaining monthly quota. On forbidden stop. Only confirm a move on success.",
    z.strictObject({
      session_id,
      new_datetime: z.iso
        .datetime({ offset: true })
        .describe("New start, e.g. 2026-12-28T17:30:00+05:30 or UTC with Z."),
    }),
    ({ store, access }, args) => reschedule(store, access, args.session_id, args.new_datetime),
  ),
  tool(
    "escalate_to_coach",
    "Create a follow-up task for the assigned coach when human help is needed. Provide a short reason and factual summary. Do not promise a message was sent.",
    z.strictObject({ student_id, reason: text, summary: text }),
    ({ store, access }, { student_id, reason, summary }) => {
      const { coach_id } = access.requireStudent(student_id);
      if (!store.data.coaches.get(coach_id)?.student_ids.includes(student_id)) {
        fail("not_found", "No confirmed coach assignment.");
      }
      const task_id = "T-" + randomUUID();
      store.commit(access.caller, student_id, {
        action: "escalate_to_coach",
        task_id,
        coach_id,
        reason,
        summary,
      });
      return { task: { task_id, student_id, coach_id, reason } };
    },
  ),
  tool(
    "log_feedback",
    "Record the caller's feedback or complaint for one student. Preserve their meaning. This creates no coach task and sends no message. On invalid_request correct the arguments before retrying.",
    z.strictObject({ student_id, text }),
    ({ store, access }, { student_id, text }) => {
      access.requireStudent(student_id);
      const feedback_id = "FB-" + randomUUID();
      store.commit(access.caller, student_id, { action: "log_feedback", feedback_id, text });
      return { feedback: { feedback_id, student_id } };
    },
  ),
];

export const registry = new Map(tools.map((t) => [t.spec.name, t]));
