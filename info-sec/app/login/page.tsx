// info-sec\app\login\page.tsx

import type { Metadata } from "next";
import AuthForm from "@/components/AuthForm";

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in to Atlas.",
};

export default function Page() {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-brand-100 bg-white p-8 shadow-sm loginCard" >
      <h1 className="mb-6 text-3xl font-bold text-brand-900">Login</h1>
      <AuthForm mode="login" />
    </div>
  );
}
