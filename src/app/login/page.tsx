import type { Metadata } from "next";
import AccountLogin from "@/components/auth/account-login";

export const metadata: Metadata = {
    title: "Sign in · Learning World",
};

export default function LoginPage() {
    return <AccountLogin />;
}
