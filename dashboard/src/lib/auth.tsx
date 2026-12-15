import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { cloudMode, cloudUser, localBase, sessionToken, setCloudUser, setSessionToken } from "./localApi";
import { LoginPage } from "../pages/LoginPage";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "worker";
};

const AuthContext = createContext<{ user: SessionUser; logout: () => Promise<void> } | null>(null);

async function readSession(): Promise<SessionUser | null> {
  if (cloudMode) return cloudUser();
  const token = sessionToken();
  if (!token) return null;
  const response = await fetch(`${localBase}/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    setSessionToken(null);
    return null;
  }
  const body = (await response.json()) as { user?: SessionUser };
  return body.user ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const next = await readSession();
        if (!cancelled) setUser(next);
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setReady(true);
      }
    }
    void load();
    function onUnauthorized() {
      setUser(null);
    }
    function onRefresh() {
      void readSession().then((next) => {
        if (!cancelled) setUser(next);
      });
    }
    window.addEventListener("shop-unauthorized", onUnauthorized);
    window.addEventListener("shop-refresh", onRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener("shop-unauthorized", onUnauthorized);
      window.removeEventListener("shop-refresh", onRefresh);
    };
  }, []);

  async function logout() {
    if (cloudMode) {
      setCloudUser(null);
      setUser(null);
      return;
    }
    const token = sessionToken();
    setSessionToken(null);
    setUser(null);
    if (!token) return;
    await fetch(`${localBase}/logout`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    }).catch(() => undefined);
  }

  if (!ready) {
    return (
      <div className="grid h-full place-items-center bg-[#1e4bb8] text-sm text-white">Loading...</div>
    );
  }
  if (!user) return <LoginPage onSignedIn={setUser} />;

  return <AuthContext.Provider value={{ user, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("Sign in before using the shop.");
  return value;
}
