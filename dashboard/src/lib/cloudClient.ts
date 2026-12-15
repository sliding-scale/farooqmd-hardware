import { hashSync } from "bcryptjs";
import { ConvexClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

const url = import.meta.env.VITE_CONVEX_URL?.trim() ?? "";
const client = new ConvexClient(url);

function plainError(caught: unknown) {
  const message = caught instanceof Error ? caught.message : "Could not complete that.";
  const line = message.split("\n").find((part) => part.includes("Uncaught Error:"));
  if (!line) return message;
  return line.slice(line.indexOf("Uncaught Error:") + "Uncaught Error:".length).trim();
}

function omitUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(omitUndefined);
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (item === undefined) continue;
      next[key] = omitUndefined(item);
    }
    return next;
  }
  return value;
}

function hashUserPassword(name: string, args: Record<string, unknown>) {
  if (name !== "users:create" && name !== "users:update") return args;
  const next = { ...args };
  const password = String(next.password ?? "");
  delete next.password;
  if (typeof next.passwordHash === "string" && next.passwordHash) return next;
  if (!password) {
    if (name === "users:create") throw new Error("Enter a password.");
    return next;
  }
  if (password.length < 8) throw new Error("Password must be at least 8 characters.");
  next.passwordHash = hashSync(password, 10);
  return next;
}

function preparedArgs(name: string, args: Record<string, unknown>) {
  return omitUndefined(hashUserPassword(name, args)) as Record<string, unknown>;
}

export function subscribeQuery(
  name: string,
  args: Record<string, unknown>,
  onValue: (value: unknown) => void,
) {
  return client.onUpdate(makeFunctionReference<"query">(name), omitUndefined(args) as Record<string, unknown>, onValue, () => undefined);
}

export async function runMutation(name: string, args: Record<string, unknown>) {
  const prepared = preparedArgs(name, args);
  try {
    return await client.mutation(makeFunctionReference<"mutation">(name), prepared);
  } catch (caught) {
    throw new Error(plainError(caught));
  }
}

export async function signIn(email: string, password: string) {
  try {
    return await client.action(makeFunctionReference<"action">("login:signIn"), { email, password });
  } catch (caught) {
    throw new Error(plainError(caught));
  }
}

export function watchConnection(onChange: (online: boolean) => void) {
  const publish = () => onChange(client.client.connectionState().isWebSocketConnected);
  publish();
  return client.client.subscribeToConnectionState(() => publish());
}
