"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import Button from "@/components/Button";
import FormField from "@/components/FormField";

interface AuthFormProps {
  mode: "login" | "signup";
}

const isValidEmail = (email: string) => /\S+@\S+\.\S+/.test(email);
const todayISO = () => new Date().toISOString().split("T")[0];

type Errors = { name?: string; email?: string; password?: string; dateOfBirth?: string; form?: string };

export default function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const isSignup = mode === "signup";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [signedUp, setSignedUp] = useState(false);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const err: Errors = {};
    if (isSignup && name.trim().length < 2) 
      err.name = "Enter your full name.";
   
    if (!isValidEmail(email)) 
      err.email = "Enter a valid email, like name@example.com.";
   
    if (password.length < 6) 
      err.password = "Password must be at least 6 characters.";
   
    if (isSignup && !dateOfBirth) 
      err.dateOfBirth = "Enter your date of birth.";
   
    else if (isSignup && dateOfBirth >= todayISO()) 
      err.dateOfBirth = "Date of birth must be in the past.";
   
    setErrors(err);
   
    if (Object.keys(err).length > 0) return;

   
    if (isSignup) {
      // const result = signup({ name: name.trim(), email, password, dateOfBirth });
      let result = { ok: true, message: "Signup successful" }; // Mock result for demonstration
      if (!result.ok) 
        return setErrors({ email: result.message });
      
      return setSignedUp(true);
    }
    // const result = login(email, password);
    let result = { ok: true, message: "Login successful" }; // Mock result for demonstration

    if (!result.ok) 
      return setErrors({ form: result.message });
    
    router.push("/welcome");
  }

  if (signedUp) {
    return (
      <div role="status" className="space-y-4">
        <p className="rounded-lg bg-[#eef8f1] p-3 text-leaf">Signup successful! Please log in.</p>
        <Button href="/login">Go to log in</Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {isSignup && <FormField id="name" label="Full name" value={name} onChange={setName} error={errors.name} />}
      <FormField id="email" label="Email address" type="email" value={email} onChange={setEmail} error={errors.email} />
      <FormField id="password" label="Password" type={show ? "text" : "password"} value={password} onChange={setPassword} error={errors.password}
        trailing={<button type="button" onClick={() => setShow((s) => !s)} className="rounded px-2 py-1 text-sm font-medium text-brand-600 hover:bg-brand-100">{show ? "Hide" : "Show"}</button>} />
      {isSignup && <FormField id="dob" label="Date of birth" type="date" value={dateOfBirth} onChange={setDateOfBirth} error={errors.dateOfBirth} />}
      {errors.form && <p role="alert" className="rounded-lg bg-[#f8d7da] p-3 text-sm text-[#721c24]">{errors.form}</p>}
      <Button type="submit" fullWidth>{isSignup ? "Create account" : "Log in"}</Button>
      <p className="text-sm text-brand-700">
        {isSignup ? "Already have an account?" : "Don’t have an account?"}{" "}
        <Link href={isSignup ? "/login" : "/signup"} className="font-semibold underline">{isSignup ? "Log in" : "Sign up here"}</Link>
      </p>
    </form>
  );
}
