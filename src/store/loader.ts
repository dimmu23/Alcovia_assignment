import { readFileSync } from "node:fs";
import { z } from "zod";
import { DateTime } from "luxon";

// Object schemas strip unlisted fields, including contact details and private notes.
const id = z.string().min(1);
const student = z.object({
  student_id: id,
  name: id,
  grade: z.number(),
  coach_id: id,
  parent_ids: z.array(id),
  status: z.enum(["active", "paused"]),
});
const session = z.object({
  session_id: id,
  student_id: id,
  mentor_id: id,
  mentor_name: id,
  type: id,
  start: z.iso.datetime({ offset: true }),
  duration_min: z.number().positive(),
  status: z.enum(["scheduled", "cancelled", "completed"]),
  summary_for_family: z.string().nullable(),
});
const milestone = z.object({
  milestone_id: id,
  title: id,
  status: id,
  due_date: z.iso.date(),
});
const roadmap = z.object({
  student_id: id,
  updated_at: z.iso.date(),
  goals: z.array(z.object({ goal_id: id, title: id, milestones: z.array(milestone) })),
});
const progress = z.object({
  log_id: id,
  student_id: id,
  text: id,
  date: z
    .string()
    .transform((value) =>
      value.includes("/")
        ? DateTime.fromFormat(value, "dd/MM/yyyy", { zone: "utc" }).toISODate()
        : value,
    )
    .pipe(z.iso.date()),
});
const faq = z.object({
  faq_id: id,
  question: id,
  answer: id,
  updated_at: z.iso.date(),
  audience: z.enum(["all", "internal"]),
});

export type Student = z.infer<typeof student>;
export type Session = z.infer<typeof session>;
export type FAQ = z.infer<typeof faq>;

function read(name: string) {
  return JSON.parse(readFileSync(`data/${name}.json`, "utf8"));
}

function index<T>(rows: T[], key: (row: T) => string) {
  const map = new Map<string, T>();
  for (const row of rows) {
    const k = key(row);
    if (map.has(k) && JSON.stringify(map.get(k)) !== JSON.stringify(row)) {
      throw new Error("Conflicting records for " + k);
    }
    map.set(k, row);
  }
  return map;
}

export function loadData() {
  const meta = z.object({ now: z.iso.datetime({ offset: true }), timezone: id }).parse(read("meta"));
  const now = DateTime.fromISO(meta.now, { zone: meta.timezone });
  if (!now.isValid) throw new Error("Invalid application clock");
  const parents = z.array(z.object({ parent_id: id, student_ids: z.array(id) })).parse(read("parents"));
  const coaches = z.array(z.object({ coach_id: id, student_ids: z.array(id) })).parse(read("coaches"));
  return {
    now,
    timezone: meta.timezone,
    parents: index(parents, (p) => p.parent_id),
    coaches: index(coaches, (c) => c.coach_id),
    students: index(student.array().parse(read("students")), (s) => s.student_id),
    sessions: index(session.array().parse(read("sessions")), (s) => s.session_id),
    roadmaps: index(roadmap.array().parse(read("roadmaps")), (r) => r.student_id),
    entries: progress
      .array()
      .parse(read("progress_logs"))
      .sort((a, b) => a.date.localeCompare(b.date)),
    faqs: faq.array().parse(read("faqs")),
  };
}

export type Data = ReturnType<typeof loadData>;
