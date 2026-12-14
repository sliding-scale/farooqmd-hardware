import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
import { ensureAdmin } from "./auth.mjs";
import {
  abandonPending,
  applySnapshot,
  clearDirty,
  convexId,
  db,
  readFile,
  releaseProducts,
  rememberConvexId,
  setImageUrls,
  tableOf,
  updatedAtOf,
} from "./db.mjs";
import { appRoot } from "./paths.mjs";

function deploymentUrl() {
  const configured = process.env.SHOP_CONVEX_URL || process.env.VITE_CONVEX_URL;
  if (configured) return configured;
  try {
    const text = readFileSync(join(appRoot(), "dashboard", ".env.local"), "utf8");
    const match = text.match(/^VITE_CONVEX_URL=(.+)$/m);
    return match?.[1]?.trim().replace(/^["']|["']$/g, "") ?? "";
  } catch {
    return "";
  }
}

let online = false;
let lastError = "";
let syncing = false;
let probing = false;

function fetchWithTimeout(timeoutMs) {
  return (input, init = {}) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(input, { ...init, signal });
  };
}

async function reachConvex(url, timeoutMs = 2500) {
  try {
    await fetchWithTimeout(timeoutMs)(url, { method: "GET" });
    return true;
  } catch {
    return false;
  }
}

export async function refreshOnline() {
  if (probing) return;
  probing = true;
  try {
    const url = deploymentUrl();
    if (!url) {
      online = false;
      lastError = "Convex is not configured.";
      return;
    }
    const connected = await reachConvex(url);
    if (!connected) {
      online = false;
      lastError = "No internet connection.";
      return;
    }
    if (lastError === "No internet connection.") lastError = "";
    online = true;
  } finally {
    probing = false;
  }
}

export function syncStatus() {
  const pending = db.prepare("SELECT COUNT(*) AS count FROM outbox WHERE status = 'pending'").get().count;
  return { online, pending, error: lastError };
}

function functionRef(name) {
  const [moduleName, fn] = name.split(":");
  return anyApi[moduleName][fn];
}

async function translate(value, client) {
  if (typeof value === "string") {
    if (value.startsWith("file_")) {
      const file = readFile(value);
      if (!file) throw new Error("The product image is missing.");
      const uploadUrl = await client.mutation(anyApi.products.generateUploadUrl, {});
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.mime },
        body: file.bytes,
      });
      if (!response.ok) throw new Error("Could not upload the image.");
      const body = await response.json();
      return body.storageId;
    }
    return convexId(value) ?? value;
  }
  if (Array.isArray(value)) {
    const next = [];
    for (const item of value) next.push(await translate(item, client));
    return next;
  }
  if (value && typeof value === "object") {
    const next = {};
    for (const [key, item] of Object.entries(value)) next[key] = await translate(item, client);
    return next;
  }
  return value;
}

function plainError(caught) {
  const raw = caught instanceof Error ? caught.message : "Could not sync.";
  const line = raw.split("\n").find((part) => part.includes("Uncaught Error:"));
  if (line) return line.replace(/^.*Uncaught Error:\s*/, "").trim();
  const useful = raw.split("\n").map((part) => part.trim()).find((part) => part && !part.startsWith("[CONVEX") && !part.startsWith("at "));
  return useful || "Could not sync.";
}

function convexClient(timeoutMs) {
  const url = deploymentUrl();
  if (!url) throw new Error("Convex is not configured.");
  return new ConvexHttpClient(url, { fetch: fetchWithTimeout(timeoutMs) });
}

async function pushPending() {
  const connected = await reachConvex(deploymentUrl(), 10000);
  if (!connected) throw new Error("No internet connection.");
  const client = convexClient(120000);
  const rows = db.prepare("SELECT * FROM outbox WHERE status = 'pending' ORDER BY id").all();
  for (const row of rows) {
    try {
      const current = db.prepare("SELECT status FROM outbox WHERE id = ?").get(row.id);
      if (current?.status !== "pending") continue;
      const args = await translate(JSON.parse(row.args), client);
      if (JSON.stringify(args).includes("loc_")) continue;
      const localUpdatedAt = updatedAtOf(row.local_id) || row.created_at || Date.now();
      const remoteId = convexId(row.local_id);
      const table = tableOf(row.local_id);
      if (table && remoteId) {
        const remoteUpdated = await client.query(anyApi.sync.revision, { table, id: remoteId });
        if (typeof remoteUpdated === "number" && remoteUpdated > localUpdatedAt) {
          abandonPending(row.local_id);
          lastError = "";
          continue;
        }
      }
      const result = await client.mutation(functionRef(row.name), args);
      if (row.local_id && typeof result === "string") rememberConvexId(row.local_id, result);
      else clearDirty(row.local_id);
      const stampedId = typeof result === "string" ? result : convexId(row.local_id);
      const stampedTable = tableOf(row.local_id) ?? table;
      if (stampedTable && stampedId) {
        await client.mutation(anyApi.sync.stamp, {
          table: stampedTable,
          id: stampedId,
          updatedAt: localUpdatedAt,
        });
      }
      releaseProducts(JSON.parse(row.holds || "[]"));
      db.prepare("UPDATE outbox SET status = 'done', error = NULL WHERE id = ?").run(row.id);
      lastError = "";
    } catch (caught) {
      const message = plainError(caught);
      lastError = message;
      db.prepare("UPDATE outbox SET error = ? WHERE id = ?").run(message, row.id);
    }
  }
  const pending = db.prepare("SELECT COUNT(*) AS count FROM outbox WHERE status = 'pending'").get().count;
  if (pending > 0) throw new Error(lastError || "Could not upload the shop admin.");
}

export async function pullSnapshot() {
  const url = deploymentUrl();
  if (!url) throw new Error("Convex is not configured.");
  const connected = await reachConvex(url, 10000);
  if (!connected) throw new Error("No internet connection.");
  const client = convexClient(120000);
  try {
    const snapshot = await client.query(anyApi.sync.snapshot, {});
    applySnapshot(snapshot, true);
    const products = await client.query(anyApi.products.list, {});
    setImageUrls(products);
    online = true;
    lastError = "";
  } catch (caught) {
    online = false;
    lastError = plainError(caught);
    throw new Error(lastError);
  }
}

export async function installFromCloud() {
  await pullSnapshot();
  ensureAdmin();
  const pending = db.prepare("SELECT COUNT(*) AS count FROM outbox WHERE status = 'pending'").get().count;
  if (pending > 0) await pushPending();
  const count = (table) => db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
  const users = count("users");
  if (users === 0) throw new Error("The shop download did not include a user.");
  return { users, products: count("products"), invoices: count("invoices") };
}

export async function syncOnce() {
  if (syncing) return;
  syncing = true;
  try {
    const url = deploymentUrl();
    if (!url) {
      online = false;
      lastError = "Convex is not configured.";
      return;
    }
    const connected = await reachConvex(url);
    if (!connected) {
      online = false;
      lastError = "No internet connection.";
      return;
    }
    const client = new ConvexHttpClient(url, { fetch: fetchWithTimeout(8000) });
    const rows = db.prepare("SELECT * FROM outbox WHERE status = 'pending' ORDER BY id").all();
    for (const row of rows) {
      try {
        const current = db.prepare("SELECT status FROM outbox WHERE id = ?").get(row.id);
        if (current?.status !== "pending") continue;
        const args = await translate(JSON.parse(row.args), client);
        if (JSON.stringify(args).includes("loc_")) continue;
        const localUpdatedAt = updatedAtOf(row.local_id) || row.created_at || Date.now();
        const remoteId = convexId(row.local_id);
        const table = tableOf(row.local_id);
        if (table && remoteId) {
          const remoteUpdated = await client.query(anyApi.sync.revision, { table, id: remoteId });
          if (typeof remoteUpdated === "number" && remoteUpdated > localUpdatedAt) {
            abandonPending(row.local_id);
            lastError = "";
            continue;
          }
        }
        const result = await client.mutation(functionRef(row.name), args);
        if (row.local_id && typeof result === "string") rememberConvexId(row.local_id, result);
        else clearDirty(row.local_id);
        const stampedId = typeof result === "string" ? result : convexId(row.local_id);
        const stampedTable = tableOf(row.local_id) ?? table;
        let stamped = true;
        if (stampedTable && stampedId) {
          try {
            await client.mutation(anyApi.sync.stamp, {
              table: stampedTable,
              id: stampedId,
              updatedAt: localUpdatedAt,
            });
          } catch (stampError) {
            stamped = false;
            lastError = plainError(stampError);
          }
        }
        releaseProducts(JSON.parse(row.holds || "[]"));
        db.prepare("UPDATE outbox SET status = 'done', error = NULL WHERE id = ?").run(row.id);
        if (stamped) lastError = "";
      } catch (caught) {
        const message = plainError(caught);
        lastError = message;
        db.prepare("UPDATE outbox SET error = ? WHERE id = ?").run(message, row.id);
      }
    }
    const pending = db.prepare("SELECT COUNT(*) AS count FROM outbox WHERE status = 'pending'").get().count;
    const snapshot = await client.query(anyApi.sync.snapshot, {});
    applySnapshot(snapshot, pending === 0);
    const products = await client.query(anyApi.products.list, {});
    setImageUrls(products);
    online = true;
  } catch (caught) {
    online = false;
    lastError = plainError(caught);
  } finally {
    syncing = false;
  }
}
