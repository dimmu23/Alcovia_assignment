import type { Session, Data } from "../store/loader.js";
import type { Store } from "../store/store.js";
import type { Access } from "../policies/access.js";
import { checkMove } from "../policies/scheduling.js";
import { fail } from "../shared/errors.js";

function project(s: Session) {
  const { session_id, student_id, type, mentor_name, start, duration_min, status } = s;
  return {
    session_id,
    student_id,
    type,
    mentor_name,
    start,
    duration_min,
    status,
    summary: s.summary_for_family || null,
  };
}

export function listSessions(data: Data, studentId: string, status?: "upcoming" | "past") {
  const sessions = [...data.sessions.values()]
    .filter((s) => {
      if (s.student_id !== studentId) return false;
      if (!status) return true;
      const future = Date.parse(s.start) > data.now.toMillis();
      return status === "upcoming"
        ? future && s.status === "scheduled"
        : !future && s.status !== "cancelled";
    })
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .map(project);
  return { sessions };
}

export function reschedule(store: Store, access: Access, session_id: string, new_start: string) {
  const session = store.data.sessions.get(session_id);
  if (!session) fail("not_found", "Session not found.");
  const student = access.requireStudent(session.student_id);
  checkMove(store, student, session, new_start);
  store.commit(access.caller, student.student_id, {
    action: "reschedule_session",
    session_id,
    old_start: session.start,
    new_start,
  });
  return { session: project(session) };
}
