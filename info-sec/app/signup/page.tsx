// info-sec\app\signup\page.tsx

import type { Metadata } from "next";
import AuthForm from "@/components/AuthForm";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create a FurEver customer account to adopt pets and book vet visits.",
};

export default function Page() {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-brand-100 bg-white p-8 shadow-sm loginCard">
      <h1 className="mb-6 text-3xl font-bold text-brand-900">Create your account</h1>
      <AuthForm mode="signup" />
    </div>
  );
}
