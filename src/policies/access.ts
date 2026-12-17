import type { Data, Student } from "../store/loader.js";
import { fail } from "../shared/errors.js";

export type Caller = { caller_id: string; role: "teen" | "parent" | "coach" };

export function authorize(data: Data, caller: Caller) {
  const { role, caller_id: id } = caller;
  const accounts = { teen: data.students, parent: data.parents, coach: data.coaches };
  if (!accounts[role].has(id)) fail("forbidden", "Caller and role do not match an account.");

  function canAccess(s: Student) {
    switch (role) {
      case "teen":
        return s.student_id === id;
      case "parent":
        return s.parent_ids.includes(id) && data.parents.get(id)!.student_ids.includes(s.student_id);
      case "coach":
        return s.coach_id === id && data.coaches.get(id)!.student_ids.includes(s.student_id);
    }
  }

  function requireStudent(studentId: string) {
    const student = data.students.get(studentId);
    if (!student) fail("not_found", "Student not found.");
    if (!canAccess(student)) fail("forbidden", "You cannot access this student.");
    return student;
  }

  return { caller, canAccess, requireStudent };
}

export type Access = ReturnType<typeof authorize>;
