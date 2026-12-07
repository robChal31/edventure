"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LanguageSwitcher, useI18n } from "@/i18n/provider";
import { ErrorList, Field, inputClass } from "@/components/ui/panels";
import PixelButton from "@/components/ui/pixel-button";
import { useHydrated, useLmsReady } from "@/lms/hooks";
import { ensureLmsMigrated } from "@/lms/migrations";
import { authenticateAccount, destinationForRole } from "@/lms/repositories/authentication-repository";
import { ROLE_LABELS, type Role } from "@/lms/types";
import { signInStaff, signOutStaff } from "@/lms/session/staff-session";
import { signInStudent, signOutStudent } from "@/lms/session/student-session";

const DEMO_ACCOUNTS: readonly { role: Role; username: string; password: string }[] = [
    { role: "super_admin", username: "dev", password: "dev12345" },
    { role: "school_admin", username: "admin.harapan", password: "admin123" },
    { role: "teacher", username: "bu.sari", password: "guru123" },
    { role: "student", username: "TUNA11", password: "TUNA11" },
];

/** One credential form for every account; the account role chooses the destination. */
export default function AccountLogin() {
    const { t } = useI18n();
    const router = useRouter();
    const hydrated = useHydrated();
    const lmsReady = useLmsReady();
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [errors, setErrors] = useState<string[]>([]);
    const ready = hydrated && lmsReady;

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        ensureLmsMigrated();
        const account = authenticateAccount(username, password);
        if (!account) {
            setErrors(["Wrong username or password."]);
            return;
        }

        if (account.kind === "student") {
            signOutStaff();
            signInStudent(account.account.id);
        } else {
            signOutStudent();
            signInStaff(account.account.id);
        }
        router.replace(destinationForRole(account.role));
    };

    return (
        <main className="staff-theme flex min-h-dvh flex-1 flex-col items-center justify-center bg-linear-to-b from-sky-900 via-slate-900 to-slate-950 px-4 py-10 text-slate-100">
            <div className="absolute right-4 top-4"><LanguageSwitcher compact /></div>
            <div className="w-full max-w-md">
                <div className="text-center">
                    <div className="lw-bob text-5xl" aria-hidden>🌍</div>
                    <h1 className="mt-3 font-pixel text-lg text-amber-300">LEARNING WORLD</h1>
                    <p className="mt-3 text-sm text-sky-200">{t("Sign in with your username and password. Your account role opens the right workspace automatically.")}</p>
                </div>

                <form className="pixel-panel mt-6 flex flex-col gap-4 rounded-2xl bg-slate-900 p-6" onSubmit={submit}>
                    <Field label={t("Username")}>
                        <input
                            value={username}
                            onChange={(event) => { setUsername(event.target.value); setErrors([]); }}
                            autoComplete="username"
                            className={inputClass}
                            autoFocus
                            required
                        />
                    </Field>
                    <Field label={t("Password")}>
                        <input
                            type="password"
                            value={password}
                            onChange={(event) => { setPassword(event.target.value); setErrors([]); }}
                            autoComplete="current-password"
                            className={inputClass}
                            required
                        />
                    </Field>
                    <ErrorList errors={errors} />
                    <PixelButton tone="emerald" type="submit" disabled={!ready}>{t("Sign in")}</PixelButton>
                </form>

                <div className="mt-5 rounded-xl border-2 border-dashed border-slate-700 p-4 text-xs text-slate-400">
                    <p className="font-semibold text-slate-300">{t("Demo accounts")}</p>
                    <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {DEMO_ACCOUNTS.map((account) => (
                            <li key={account.username} className="rounded-lg bg-slate-900/70 px-2 py-1.5">
                                <span className="block text-slate-300">{t(ROLE_LABELS[account.role])}</span>
                                <code className="mt-0.5 block font-mono text-[11px] text-amber-200">{account.username} / {account.password}</code>
                            </li>
                        ))}
                    </ul>
                    <p className="mt-3 text-slate-500">{t("Prototype only: accounts live in this browser. Passwords are not secure.")}</p>
                </div>
            </div>
        </main>
    );
}
