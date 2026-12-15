import { useCallback, useEffect, useRef, useState } from "react";
import type { FunctionReference, FunctionReturnType, OptionalRestArgs } from "convex/server";
import type { OptionalRestArgsOrSkip, ReactMutation } from "convex/react";
import type { api as ConvexApi } from "../../../backend/convex/_generated/api";

const base = import.meta.env.DEV ? import.meta.env.VITE_LOCAL_API || "http://127.0.0.1:4180" : "";
const tokenKey = "shop-session";
const cloudUserKey = "shop-cloud-user";
const convexUrl = import.meta.env.VITE_CONVEX_URL?.trim() ?? "";

function shopComputer() {
  if (typeof window === "undefined") return true;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

// The hosted site uses Convex. Dev and the shop computer keep the local database.
export const cloudMode = convexUrl.length > 0 && !shopComputer();

export const localBase = base;

export function sessionToken() {
  return localStorage.getItem(tokenKey);
}

export function setSessionToken(token: string | null) {
  if (token) localStorage.setItem(tokenKey, token);
  else localStorage.removeItem(tokenKey);
}

export type CloudUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "worker";
};

export function cloudUser(): CloudUser | null {
  const raw = localStorage.getItem(cloudUserKey);
  if (!raw) return null;
  try {
    const user = JSON.parse(raw) as CloudUser;
    if (!user?.id || !user.name || !user.email || (user.role !== "admin" && user.role !== "worker")) return null;
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  } catch {
    return null;
  }
}

export function setCloudUser(user: CloudUser | null) {
  if (user) localStorage.setItem(cloudUserKey, JSON.stringify(user));
  else localStorage.removeItem(cloudUserKey);
}

export function authHeader(): Record<string, string> {
  const token = sessionToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}

type FnRef = { functionName: string };

function moduleApi(): Record<string, Record<string, FnRef>> {
  return new Proxy({} as Record<string, Record<string, FnRef>>, {
    get(_target, moduleName) {
      if (typeof moduleName !== "string") return undefined;
      return new Proxy({} as Record<string, FnRef>, {
        get(_inner, functionName) {
          if (typeof functionName !== "string") return undefined;
          return { functionName: `${moduleName}:${functionName}` };
        },
      });
    },
  });
}

export const api = moduleApi() as unknown as typeof ConvexApi;

export type LocalStatus = {
  reachable: boolean;
  online: boolean;
  pending: number;
  error: string;
};

let status: LocalStatus = { reachable: false, online: false, pending: 0, error: "" };
const listeners = new Set<() => void>();
let pollTimer: number | undefined;

async function refreshStatus() {
  try {
    const response = await fetch(`${base}/status`);
    if (!response.ok) throw new Error("The shop database is not running.");
    const body = (await response.json()) as { online?: boolean; pending?: number; error?: string };
    status = {
      reachable: true,
      online: Boolean(body.online),
      pending: body.pending ?? 0,
      error: body.error ?? "",
    };
  } catch (caught) {
    status = {
      reachable: false,
      online: false,
      pending: status.pending,
      error: caught instanceof Error ? caught.message : "The shop database is not running.",
    };
  }
  for (const listener of listeners) listener();
}

function watchStatus(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refreshStatus();
    pollTimer = window.setInterval(() => void refreshStatus(), 2000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && pollTimer !== undefined) {
      window.clearInterval(pollTimer);
      pollTimer = undefined;
    }
  };
}

export function useLocalStatus() {
  const [, setTick] = useState(0);
  const [cloudOnline, setCloudOnline] = useState(false);
  useEffect(() => {
    if (!cloudMode) return watchStatus(() => setTick((value) => value + 1));
    let stop = () => {};
    let cancelled = false;
    void import("./cloudClient").then(({ watchConnection }) => {
      if (cancelled) return;
      stop = watchConnection(setCloudOnline);
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, []);
  if (cloudMode) return { reachable: true, online: cloudOnline, pending: 0, error: "" };
  return status;
}

async function post(path: string, name: string, args: unknown) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeader() },
    body: JSON.stringify({ name, args: args ?? {} }),
  });
  const body = (await response.json().catch(() => ({}))) as { value?: unknown; error?: string };
  if (response.status === 401) {
    setSessionToken(null);
    window.dispatchEvent(new Event("shop-unauthorized"));
  }
  if (!response.ok) throw new Error(body.error || "Could not complete that.");
  return body.value;
}

export function useQuery<Query extends FunctionReference<"query">>(
  ref: Query,
  ...rest: OptionalRestArgsOrSkip<Query>
): FunctionReturnType<Query> | undefined {
  const name = (ref as unknown as FnRef).functionName;
  const args = rest[0] as unknown;
  const skip = args === "skip";
  const key = skip ? "skip" : JSON.stringify(args ?? {});
  const argsRef = useRef(args);
  argsRef.current = args;
  const [value, setValue] = useState<FunctionReturnType<Query> | undefined>(undefined);

  useEffect(() => {
    if (cloudMode) return;
    if (skip) return;
    let cancelled = false;
    async function load() {
      try {
        const next = await post("/query", name, argsRef.current ?? {});
        if (!cancelled) setValue(next as FunctionReturnType<Query>);
      } catch {
        // Keep the last list on screen when a refresh fails.
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    function onChange() {
      void load();
    }
    window.addEventListener("shop-refresh", onChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("shop-refresh", onChange);
    };
  }, [name, key, skip]);

  useEffect(() => {
    if (!cloudMode || skip) return;
    let cancelled = false;
    let unsubscribe = () => {};
    void import("./cloudClient").then(({ subscribeQuery }) => {
      if (cancelled) return;
      const subscription = subscribeQuery(name, (argsRef.current ?? {}) as Record<string, unknown>, (next) => {
        if (!cancelled) setValue(next as FunctionReturnType<Query>);
      });
      unsubscribe = () => subscription();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [name, key, skip]);

  return skip ? undefined : value;
}

export function useMutation<Mutation extends FunctionReference<"mutation">>(
  ref: Mutation,
): ReactMutation<Mutation> {
  const name = (ref as unknown as FnRef).functionName;
  return useCallback(
    async (...args: OptionalRestArgs<Mutation>) => {
      if (cloudMode) {
        const { runMutation } = await import("./cloudClient");
        const value = await runMutation(name, (args[0] ?? {}) as Record<string, unknown>);
        return value as FunctionReturnType<Mutation>;
      }
      const value = await post("/mutation", name, args[0]);
      window.dispatchEvent(new Event("shop-refresh"));
      return value as FunctionReturnType<Mutation>;
    },
    [name],
  ) as ReactMutation<Mutation>;
}
