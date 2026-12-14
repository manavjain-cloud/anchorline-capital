"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signIn } from "../actions";

export default function Login() {
  const [state, action, pending] = useActionState(signIn, {});
  return (
    <main className="mx-auto mt-16 max-w-sm px-4">
      <Link href="/" className="text-sm text-teal underline">Back to overview</Link>
      <h1 className="mt-3 text-2xl font-bold">Sign in</h1>
      <p className="mt-1 text-sm text-muted">Accounts are issued by the administrator. There is no self-registration.</p>
      <form action={action} className="mt-5 space-y-3 rounded-lg border border-line bg-white p-5">
        <label className="block text-sm font-medium">
          Email
          <input name="email" type="email" required autoComplete="username" className="mt-1 w-full" />
        </label>
        <label className="block text-sm font-medium">
          Password
          <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full" />
        </label>
        {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
        <button disabled={pending} className="w-full rounded bg-navy py-2 font-semibold text-white disabled:opacity-60">
          {pending ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </main>
  );
}
