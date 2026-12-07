// @ts-nocheck -- ported prototype code; strict types pending
import { useState, type FormEvent } from "react";
import { LockKeyhole, ScanLine, Store } from "lucide-react";
import { requireSupabase } from "../integrations/supabase/client";

export function StaffSignIn({ errorMessage }: { errorMessage?: string | null }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const { error: signInError } = await requireSupabase().auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) setError(signInError.message);
    setSubmitting(false);
  };

  return (
    <main className="min-h-dvh bg-background text-foreground flex items-center justify-center p-5">
      <div className="w-full max-w-sm space-y-3">
        <form
          onSubmit={submit}
          className="w-full rounded-xl border border-border bg-card p-6 shadow-lg"
        >
          <div className="w-11 h-11 rounded-xl bg-[#F5A524]/10 text-[#F5A524] flex items-center justify-center mb-5">
            <LockKeyhole size={21} />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5A524]">
            Covert Tickets
          </p>
          <h1 className="text-2xl font-bold mt-1">Staff sign in</h1>
          <p className="text-sm text-[#8C92A0] mt-2">
            Use the same Supabase account you use for Covert OS.
          </p>
          {(error || errorMessage) && (
            <p className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
              {error || errorMessage}
            </p>
          )}
          <label className="block mt-5 text-xs font-semibold text-[#A7ACB8]">
            Email
            <input
              className="co-input mt-1.5"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="block mt-3 text-xs font-semibold text-[#A7ACB8]">
            Password
            <input
              className="co-input mt-1.5"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <button
            disabled={submitting}
            className="mt-5 min-h-11 w-full rounded-lg bg-primary text-primary-foreground font-semibold disabled:opacity-60"
          >
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <div className="grid grid-cols-2 gap-2">
          <a
            href="/tickets?preview=staff"
            className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-[12px] font-semibold text-foreground hover:bg-accent"
          >
            <Store size={15} className="text-primary" />
            View Fan Store
          </a>
          <a
            href="/scan?preview=staff"
            className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-[12px] font-semibold text-foreground hover:bg-accent"
          >
            <ScanLine size={15} className="text-primary" />
            Door Scanner
          </a>
        </div>
      </div>
    </main>
  );
}
