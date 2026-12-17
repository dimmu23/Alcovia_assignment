import { DateTime } from "luxon";
import type { Session, Student } from "../store/loader.js";
import type { Store } from "../store/store.js";
import { fail } from "../shared/errors.js";

// F017 supersedes F002. F016 defines the winter closure in local time.
const noticeHours = 12;
const monthlyLimit = 3;

function winterBreak(t: DateTime) {
  return (t.month === 12 && t.day >= 30) || (t.month === 1 && t.day <= 3);
}

export function checkMove(store: Store, student: Student, session: Session, proposed: string) {
  const { now, timezone, sessions } = store.data;
  const start = DateTime.fromISO(proposed, { zone: timezone });
  const original = Date.parse(session.start);
  const earliest = now.plus({ hours: noticeHours }).toMillis();
  if (student.status !== "active") fail("forbidden", "The programme is paused.");
  if (session.status !== "scheduled" || original <= now.toMillis()) {
    fail("forbidden", "Only upcoming scheduled sessions can be moved.");
  }
  if (original < earliest) fail("forbidden", "At least 12 hours' notice is required.");
  if (!start.isValid || start.toMillis() < earliest || start.toMillis() === original) {
    fail("invalid_request", "Choose a different valid time at least 12 hours from now.");
  }
  const end = start.plus({ minutes: session.duration_min });
  if (winterBreak(start) || winterBreak(end.minus(1))) {
    fail("invalid_request", "Choose a time outside the Dec 30 to Jan 3 winter break (IST).");
  }
  if (store.monthlyMoves(student.student_id) >= monthlyLimit) {
    fail("forbidden", "The student has reached the monthly limit of three moves.");
  }
  for (const other of sessions.values()) {
    if (other.session_id === session.session_id || other.status !== "scheduled") continue;
    if (other.mentor_id !== session.mentor_id && other.student_id !== student.student_id) continue;
    const otherStart = Date.parse(other.start);
    if (start.toMillis() < otherStart + other.duration_min * 60000 && otherStart < end.toMillis()) {
      fail("invalid_request", "This time is unavailable. Please choose another time.");
    }
  }
}
