import { test } from "node:test";
import assert from "node:assert/strict";
import { authenticateAccount, destinationForRole } from "../src/lms/repositories/authentication-repository";
import { addStudents, sanitizeStudent, studentCredentialsMatch } from "../src/lms/repositories/student-repository";

test("unified login: username/password identifies students and staff, then routes by role", () => {
    const data = new Map<string, string>();
    const storage = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
        removeItem: (key: string) => { data.delete(key); },
    };
    Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: { localStorage: storage },
    });

    const teacher = authenticateAccount("BU.SARI", "guru123");
    assert.equal(teacher?.kind, "staff");
    if (!teacher || teacher.kind !== "staff") assert.fail("staff credentials should be recognized");
    assert.equal(teacher.role, "teacher");
    assert.equal(teacher.account.role, "teacher");
    assert.equal(destinationForRole(teacher.role), "/teacher");

    const student = authenticateAccount("tuna-11", "TUNA11");
    assert.equal(student?.kind, "student");
    if (!student || student.kind !== "student") assert.fail("student credentials should be recognized");
    assert.equal(student.account.id, "student-demo-josh");
    assert.equal(student.role, "student");
    assert.equal(destinationForRole(student.role), "/student/play");
    assert.equal(authenticateAccount("TUNA11", "wrongpass"), null);
    assert.equal(authenticateAccount("unknown", "unknown"), null);
});

test("new roster students receive a distinct username/password pair accepted by unified sign-in", () => {
    const [student] = addStudents(["Ari"], { schoolId: "school-demo", classId: null });
    assert.ok(student);
    assert.notEqual(student.code, student.password);
    assert.ok(student.password.length >= 6);
    const account = authenticateAccount(student.code, student.password);
    assert.equal(account?.kind, "student");
    assert.equal(account?.account.id, student.id);
});

test("student credential migration: old code-only accounts use their code as the initial password", () => {
    const student = sanitizeStudent({ id: "legacy", name: "Mira", code: "orca47", avatar: "🦊" });
    assert.ok(student);
    assert.equal(student.code, "ORCA47");
    assert.equal(student.password, "ORCA47");
    assert.equal(studentCredentialsMatch(student, "orca47", "ORCA47"), true);
    assert.equal(studentCredentialsMatch(student, "ORCA47", "not-the-code"), false);
});
