import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDevelopmentDatabase, isPackaged, readyFile, sqliteFile } from "./paths.mjs";

const file = sqliteFile();
const installing = process.argv.includes("--install-sync");
if (installing && isDevelopmentDatabase(file)) {
  console.error("Refusing to sync into the development database.");
  process.exit(1);
}
if (installing && isPackaged() && !existsSync(readyFile())) {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${file}${suffix}`, { force: true });
}
mkdirSync(dirname(file), { recursive: true });

export const db = new DatabaseSync(file);
db.exec("PRAGMA journal_mode = WAL");

const tables = [
  "shopSettings",
  "parties",
  "categories",
  "brands",
  "units",
  "products",
  "accounts",
  "invoices",
  "invoiceLines",
  "purchases",
  "purchaseLines",
  "payments",
  "salesReturns",
  "salesReturnLines",
  "purchaseReturns",
  "purchaseReturnLines",
  "stockMovements",
  "stockAdjustments",
  "stockAdjustmentLines",
  "expenseCategories",
  "expenses",
  "users",
  "bankAccounts",
  "financeMoves",
  "cashBooks",
  "ledgerMarks",
];

for (const table of tables) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${table} (
      local_id TEXT PRIMARY KEY,
      convex_id TEXT UNIQUE,
      body TEXT NOT NULL,
      dirty INTEGER NOT NULL DEFAULT 0,
      hold INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    )
  `);
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((column) => column.name === "updated_at")) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0`);
  }
  const stale = db.prepare(`SELECT local_id, body FROM ${table} WHERE updated_at = 0`).all();
  for (const row of stale) {
    const body = JSON.parse(row.body);
    const stamp = Number(body.updatedAt || body._creationTime || 0);
    if (!stamp) continue;
    body.updatedAt = stamp;
    db.prepare(`UPDATE ${table} SET body = ?, updated_at = ? WHERE local_id = ?`).run(
      JSON.stringify(body),
      stamp,
      row.local_id,
    );
  }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    args TEXT NOT NULL,
    local_id TEXT,
    holds TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    mime TEXT,
    bytes BLOB
  );
  CREATE TABLE IF NOT EXISTS id_map (
    local_id TEXT PRIMARY KEY,
    convex_id TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

function parse(row) {
  if (!row) return null;
  const body = JSON.parse(row.body);
  return { ...body, _id: row.local_id, _creationTime: body._creationTime ?? 0 };
}

export function all(table) {
  return db.prepare(`SELECT local_id, body FROM ${table}`).all().map(parse);
}

export function get(table, id) {
  if (!id) return null;
  return parse(db.prepare(`SELECT local_id, body FROM ${table} WHERE local_id = ?`).get(id));
}

export function insert(table, fields, options = {}) {
  const id = options.id ?? `loc_${randomUUID()}`;
  const updatedAt = Number(fields.updatedAt) || Date.now();
  const body = { ...fields, _creationTime: fields._creationTime ?? Date.now(), updatedAt };
  delete body._id;
  db.prepare(
    `INSERT INTO ${table} (local_id, convex_id, body, dirty, hold, updated_at) VALUES (?, ?, ?, ?, 0, ?)`,
  ).run(id, options.convexId ?? null, JSON.stringify(body), options.dirty ?? 1, updatedAt);
  return id;
}

export function patch(table, id, fields, markDirty = true) {
  const current = get(table, id);
  if (!current) return;
  const updatedAt = markDirty
    ? Date.now()
    : Number(fields.updatedAt ?? current.updatedAt ?? current._creationTime ?? 0);
  const body = { ...current, ...fields, _creationTime: current._creationTime, updatedAt };
  delete body._id;
  for (const key of Object.keys(body)) {
    if (body[key] === undefined) delete body[key];
  }
  db.prepare(`UPDATE ${table} SET body = ?, dirty = ?, updated_at = ? WHERE local_id = ?`).run(
    JSON.stringify(body),
    markDirty ? 1 : 0,
    updatedAt,
    id,
  );
}

export function remove(table, id) {
  db.prepare(`DELETE FROM ${table} WHERE local_id = ?`).run(id);
}

export function holdProducts(ids) {
  for (const id of ids) {
    db.prepare("UPDATE products SET hold = hold + 1 WHERE local_id = ?").run(id);
  }
}

export function releaseProducts(ids) {
  for (const id of ids ?? []) {
    db.prepare("UPDATE products SET hold = MAX(hold - 1, 0) WHERE local_id = ?").run(id);
  }
}

export function tableOf(localId) {
  if (!localId) return null;
  for (const table of tables) {
    const row = db.prepare(`SELECT local_id FROM ${table} WHERE local_id = ?`).get(localId);
    if (row) return table;
  }
  return null;
}

export function updatedAtOf(localId) {
  if (!localId) return 0;
  for (const table of tables) {
    const row = db.prepare(`SELECT updated_at FROM ${table} WHERE local_id = ?`).get(localId);
    if (row) return row.updated_at || 0;
  }
  return 0;
}

export function abandonPending(localId) {
  if (!localId) return;
  const rows = db.prepare("SELECT id, holds FROM outbox WHERE local_id = ? AND status = 'pending'").all(localId);
  for (const row of rows) {
    releaseProducts(JSON.parse(row.holds || "[]"));
    db.prepare("UPDATE outbox SET status = 'done', error = NULL WHERE id = ?").run(row.id);
  }
  clearDirty(localId);
}

export function enqueue(name, args, localId, holds = []) {
  holdProducts(holds);
  db.prepare(
    "INSERT INTO outbox (name, args, local_id, holds, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)",
  ).run(name, JSON.stringify(args), localId ?? null, JSON.stringify(holds), Date.now());
}

export function saveFile(bytes, mime) {
  const id = `file_${randomUUID()}`;
  db.prepare("INSERT INTO files (id, mime, bytes) VALUES (?, ?, ?)").run(id, mime || "application/octet-stream", bytes);
  return id;
}

export function readFile(id) {
  return db.prepare("SELECT mime, bytes FROM files WHERE id = ?").get(id) ?? null;
}

const foreignKeys = {
  products: ["categoryId", "brandId", "unitId"],
  invoices: ["customerId"],
  invoiceLines: ["invoiceId", "productId"],
  purchases: ["vendorId"],
  purchaseLines: ["purchaseId", "productId"],
  payments: ["partyId", "accountId", "invoiceId", "purchaseId"],
  salesReturns: ["customerId", "invoiceId"],
  salesReturnLines: ["salesReturnId", "productId"],
  purchaseReturns: ["vendorId", "purchaseId"],
  purchaseReturnLines: ["purchaseReturnId", "productId"],
  stockMovements: ["productId", "sourceId"],
  ledgerMarks: ["partyId", "sourceId"],
  stockAdjustmentLines: ["adjustmentId", "productId"],
  expenses: ["categoryId"],
  financeMoves: ["accountId", "counterAccountId"],
};

function localIdForConvex(convexId) {
  if (!convexId) return convexId;
  for (const table of tables) {
    const row = db.prepare(`SELECT local_id FROM ${table} WHERE convex_id = ?`).get(convexId);
    if (row) return row.local_id;
  }
  return null;
}

export function applySnapshot(snapshot, force = false) {
  const seen = new Map();
  for (const table of tables) {
    const docs = snapshot[table] ?? [];
    const ids = new Set();
    for (const doc of docs) {
      const remoteId = doc._id;
      ids.add(remoteId);
      const remoteUpdated = Number(doc.updatedAt ?? doc._creationTime ?? 0);
      if (table === "parties" && doc.isWalkIn) {
        const walkIn = db
          .prepare("SELECT local_id, body, updated_at, dirty FROM parties")
          .all()
          .map((row) => ({ ...parse(row), updated_at: row.updated_at ?? 0, dirty: row.dirty }))
          .find((party) => party.isWalkIn);
        if (walkIn && walkIn._id !== remoteId) {
          if (walkIn.updated_at > remoteUpdated) continue;
          if (walkIn.dirty) abandonPending(walkIn._id);
          const body = { ...doc, _creationTime: doc._creationTime ?? walkIn._creationTime, updatedAt: remoteUpdated };
          delete body._id;
          db.prepare("UPDATE parties SET convex_id = ?, body = ?, dirty = 0, updated_at = ? WHERE local_id = ?").run(
            remoteId,
            JSON.stringify(body),
            remoteUpdated,
            walkIn._id,
          );
          continue;
        }
      }
      const existing = db.prepare(`SELECT local_id, dirty, hold, updated_at FROM ${table} WHERE convex_id = ?`).get(remoteId);
      if (existing?.hold > 0) continue;
      const localUpdated = existing?.updated_at ?? 0;
      if (existing && localUpdated > remoteUpdated) continue;
      if (existing?.dirty) abandonPending(existing.local_id);
      const body = { ...doc, updatedAt: remoteUpdated };
      delete body._id;
      for (const key of foreignKeys[table] ?? []) {
        if (body[key]) body[key] = localIdForConvex(body[key]) ?? body[key];
      }
      if (existing) {
        db.prepare(`UPDATE ${table} SET body = ?, dirty = 0, updated_at = ? WHERE local_id = ?`).run(
          JSON.stringify(body),
          remoteUpdated,
          existing.local_id,
        );
      } else {
        db.prepare(
          `INSERT INTO ${table} (local_id, convex_id, body, dirty, hold, updated_at) VALUES (?, ?, ?, 0, 0, ?)`,
        ).run(remoteId, remoteId, JSON.stringify(body), remoteUpdated);
      }
    }
    seen.set(table, ids);
  }
  for (const table of [...tables].reverse()) {
    const ids = seen.get(table) ?? new Set();
    const rows = db.prepare(`SELECT local_id, convex_id, dirty, hold, updated_at FROM ${table}`).all();
    for (const row of rows) {
      if (!row.convex_id || row.hold > 0) continue;
      if (row.dirty && row.updated_at > 0) continue;
      if (!ids.has(row.convex_id)) db.prepare(`DELETE FROM ${table} WHERE local_id = ?`).run(row.local_id);
    }
  }
  if (!force) return;
  const childParents = [
    ["invoiceLines", "invoiceId", "invoices"],
    ["purchaseLines", "purchaseId", "purchases"],
    ["salesReturnLines", "salesReturnId", "salesReturns"],
    ["purchaseReturnLines", "purchaseReturnId", "purchaseReturns"],
    ["stockAdjustmentLines", "adjustmentId", "stockAdjustments"],
  ];
  for (const [child, key, parent] of childParents) {
    for (const row of db.prepare(`SELECT local_id, convex_id, body FROM ${child}`).all()) {
      if (row.convex_id) continue;
      const owner = db.prepare(`SELECT convex_id, dirty FROM ${parent} WHERE local_id = ?`).get(JSON.parse(row.body)[key]);
      if (owner?.convex_id && !owner.dirty) db.prepare(`DELETE FROM ${child} WHERE local_id = ?`).run(row.local_id);
    }
  }
  for (const row of db.prepare("SELECT local_id, convex_id, body FROM payments").all()) {
    if (row.convex_id) continue;
    const body = JSON.parse(row.body);
    const invoice = body.invoiceId
      ? db.prepare("SELECT convex_id, dirty FROM invoices WHERE local_id = ?").get(body.invoiceId)
      : null;
    const purchase = body.purchaseId
      ? db.prepare("SELECT convex_id, dirty FROM purchases WHERE local_id = ?").get(body.purchaseId)
      : null;
    const owner = invoice ?? purchase;
    if (owner?.convex_id && !owner.dirty) db.prepare("DELETE FROM payments WHERE local_id = ?").run(row.local_id);
  }
  for (const row of db.prepare("SELECT local_id, convex_id, body FROM stockMovements").all()) {
    if (row.convex_id) continue;
    const sourceId = JSON.parse(row.body).sourceId;
    const parents = ["invoices", "purchases", "salesReturns", "purchaseReturns", "stockAdjustments", "products"];
    const synced = parents.some((parent) => {
      const owner = db.prepare(`SELECT convex_id, dirty FROM ${parent} WHERE local_id = ?`).get(sourceId);
      return owner?.convex_id && !owner.dirty;
    });
    if (synced) db.prepare("DELETE FROM stockMovements WHERE local_id = ?").run(row.local_id);
  }
}

export function setImageUrls(list) {
  for (const product of list) {
    const row = db.prepare("SELECT local_id, body, dirty, hold FROM products WHERE convex_id = ?").get(product._id);
    if (!row || row.dirty || row.hold > 0 || !product.imageUrl) continue;
    const body = JSON.parse(row.body);
    body.imageUrl = product.imageUrl;
    db.prepare("UPDATE products SET body = ? WHERE local_id = ?").run(JSON.stringify(body), row.local_id);
  }
}

export function convexId(localId) {
  if (!localId) return null;
  const mapped = db.prepare("SELECT convex_id FROM id_map WHERE local_id = ?").get(localId);
  if (mapped?.convex_id) return mapped.convex_id;
  for (const table of tables) {
    const row = db.prepare(`SELECT convex_id FROM ${table} WHERE local_id = ?`).get(localId);
    if (row?.convex_id) return row.convex_id;
  }
  return null;
}

export function clearDirty(localId) {
  if (!localId) return;
  for (const table of tables) {
    const row = db.prepare(`SELECT local_id FROM ${table} WHERE local_id = ?`).get(localId);
    if (!row) continue;
    db.prepare(`UPDATE ${table} SET dirty = 0 WHERE local_id = ?`).run(localId);
    return;
  }
}

export function rememberConvexId(localId, remoteId) {
  if (!localId || !remoteId) return;
  db.prepare(
    "INSERT INTO id_map (local_id, convex_id) VALUES (?, ?) ON CONFLICT(local_id) DO UPDATE SET convex_id = excluded.convex_id",
  ).run(localId, remoteId);
  for (const table of tables) {
    const row = db.prepare(`SELECT local_id FROM ${table} WHERE local_id = ?`).get(localId);
    if (!row) continue;
    db.prepare(`UPDATE ${table} SET convex_id = ?, dirty = 0 WHERE local_id = ?`).run(remoteId, localId);
    return;
  }
}

export { tables, file };
