import { authenticateStaff } from "./staff-repository";
import { authenticateStudent } from "./student-repository";
import type { Role, StaffRole, StaffUser, Student } from "../types";

export type AuthenticatedAccount =
    | { kind: "staff"; role: StaffRole; account: StaffUser }
    | { kind: "student"; role: "student"; account: Student };

/** Resolves one shared username/password form against every role in the browser's account stores. */
export function authenticateAccount(username: string, password: string): AuthenticatedAccount | null {
    const staff = authenticateStaff(username, password);
    const student = authenticateStudent(username, password);
    // Do not guess a destination if two roles accidentally share the same credentials.
    if (staff && student) return null;
    if (staff) return { kind: "staff", role: staff.role, account: staff };
    if (student) return { kind: "student", role: "student", account: student };
    return null;
}

/** Students enter the game; every staff role shares the LMS workspace. */
export function destinationForRole(role: Role): "/teacher" | "/student/play" {
    return role === "student" ? "/student/play" : "/teacher";
}
