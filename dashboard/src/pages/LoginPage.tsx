import { useState, type FormEvent } from "react";
import { cloudMode, localBase, setCloudUser, setSessionToken } from "../lib/localApi";

type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "worker";
};

export function LoginPage({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSigningIn(true);
    setError("");
    try {
      if (cloudMode) {
        const { signIn } = await import("../lib/cloudClient");
        const signedIn = (await signIn(email, password)) as SessionUser;
        if (!signedIn?.id || !signedIn.email) throw new Error("That email or password is not correct.");
        setCloudUser(signedIn);
        onSignedIn(signedIn);
        return;
      }
      const response = await fetch(`${localBase}/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        token?: string;
        user?: SessionUser;
        error?: string;
      };
      if (!response.ok || !body.token || !body.user) {
        throw new Error(body.error || "That email or password is not correct.");
      }
      setSessionToken(body.token);
      onSignedIn(body.user);
    } catch (caught) {
      setSessionToken(null);
      const message = caught instanceof Error ? caught.message : "Could not sign in.";
      setError(
        !cloudMode && message === "Failed to fetch"
          ? "The shop database is not running on this computer."
          : message,
      );
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="grid h-full place-items-center bg-[#1e4bb8] p-4">
      <form
        onSubmit={(event) => void onSubmit(event)}
        className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
      >
        <p className="text-sm font-semibold text-[#1e4bb8]">FarooqMD Hardware</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Sign in</h1>
        <p className="mt-1 text-sm text-slate-500">Use the email and password the admin gave you.</p>
        <label className="mt-5 block text-sm font-medium text-slate-800">
          Email
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@shop.com"
            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
          />
        </label>
        <label className="mt-4 block text-sm font-medium text-slate-800">
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-blue-400"
          />
        </label>
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        <button
          type="submit"
          disabled={signingIn}
          className="mt-6 h-10 w-full rounded-lg bg-blue-600 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {signingIn ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </div>
  );
}
