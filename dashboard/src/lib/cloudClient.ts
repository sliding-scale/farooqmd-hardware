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

export function subscribeQuery(
  name: string,
  args: Record<string, unknown>,
  onValue: (value: unknown) => void,
) {
  return client.onUpdate(makeFunctionReference<"query">(name), args, onValue, () => undefined);
}

export async function runMutation(name: string, args: Record<string, unknown>) {
  try {
    return await client.mutation(makeFunctionReference<"mutation">(name), args);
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
