import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { ensureAdmin, login, logout, sessionUser } from "./auth.mjs";
import { db } from "./db.mjs";
import { notify, openShopWindow } from "./desktop.mjs";
import { keepUpload, mutate, query, storedFile } from "./engine.mjs";
import { dataDir, isPackaged, readyFile } from "./paths.mjs";
import { files as packedFiles } from "./shop-assets.mjs";
import { installFromCloud, refreshOnline, syncOnce, syncStatus } from "./sync.mjs";

function runMutation(name, args) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = mutate(name, args);
    db.exec("COMMIT");
    return value;
  } catch (caught) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The statement already ended the transaction.
    }
    throw caught;
  }
}

const port = isPackaged() ? 47180 : 4180;

function send(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
  });
  response.end(JSON.stringify(body));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

function bearer(request) {
  const header = request.headers.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(Array.isArray(header) ? header[0] : header);
  return match?.[1]?.trim() || "";
}

function requireUser(request, response) {
  const user = sessionUser(bearer(request));
  if (!user) {
    send(response, 401, { error: "Sign in again." });
    return null;
  }
  return user;
}

function packedAsset(pathname) {
  if (!isPackaged() || !packedFiles) return null;
  const path = decodeURIComponent(pathname);
  if (packedFiles[path]) return packedFiles[path];
  if (path.endsWith("/") && packedFiles[`${path}index.html`]) return packedFiles[`${path}index.html`];
  return null;
}

function sendAsset(response, asset) {
  response.writeHead(200, { "content-type": asset.type, "cache-control": "no-cache" });
  response.end(Buffer.from(asset.data, "base64"));
}

function logInstall(line) {
  mkdirSync(dataDir(), { recursive: true });
  appendFileSync(join(dataDir(), "install-sync.log"), `${new Date().toISOString()}  ${line}\n`);
}

const server = createServer(async (request, response) => {
  if (request.method === "OPTIONS") {
    send(response, 204, {});
    return;
  }
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  try {
    if (request.method === "GET" && url.pathname === "/status") {
      send(response, 200, syncStatus());
      return;
    }
    if (request.method === "POST" && url.pathname === "/login") {
      const payload = JSON.parse((await readBody(request)).toString() || "{}");
      send(response, 200, login(payload.email, payload.password));
      return;
    }
    if (request.method === "POST" && url.pathname === "/logout") {
      logout(bearer(request));
      send(response, 200, {});
      return;
    }
    if (request.method === "GET" && url.pathname === "/me") {
      const user = sessionUser(bearer(request));
      if (!user) {
        send(response, 401, { error: "Sign in again." });
        return;
      }
      send(response, 200, { user });
      return;
    }
    if (request.method === "GET" && url.pathname.startsWith("/files/")) {
      const file = storedFile(decodeURIComponent(url.pathname.slice("/files/".length)));
      if (!file) {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": file.mime, "access-control-allow-origin": "*" });
      response.end(file.bytes);
      return;
    }
    if (request.method === "POST" && url.pathname === "/upload") {
      if (!requireUser(request, response)) return;
      const bytes = await readBody(request);
      const id = keepUpload(bytes, request.headers["content-type"] || "application/octet-stream");
      send(response, 200, { storageId: id });
      return;
    }
    if (request.method === "POST" && (url.pathname === "/query" || url.pathname === "/mutation")) {
      const user = requireUser(request, response);
      if (!user) return;
      const payload = JSON.parse((await readBody(request)).toString() || "{}");
      const name = String(payload.name ?? "");
      if (name.startsWith("users:") && user.role !== "admin") {
        send(response, 403, { error: "Only the admin can manage users." });
        return;
      }
      if (name.startsWith("finance:") && user.role !== "admin") {
        send(response, 403, { error: "Only the admin can open finance." });
        return;
      }
      if (name.startsWith("partyLedger:") && user.role !== "admin") {
        send(response, 403, { error: "Only the admin can open ledgers." });
        return;
      }
      const value = url.pathname === "/query" ? query(name, payload.args ?? {}) : runMutation(name, payload.args ?? {});
      send(response, 200, { value });
      return;
    }
    if (request.method === "GET") {
      const asset = packedAsset(url.pathname) || (extname(url.pathname) ? null : packedAsset("/index.html"));
      if (asset) {
        sendAsset(response, asset);
        return;
      }
    }
    send(response, 404, { error: "Not found." });
  } catch (caught) {
    send(response, 400, { error: caught instanceof Error ? caught.message : "Could not complete that." });
  }
});

function runApp() {
  if (isPackaged() && !existsSync(readyFile())) {
    notify("Finish installation first. Run FarooqMD Hardware Setup again if the download did not finish.");
    process.exit(1);
  }
  ensureAdmin();
  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      if (isPackaged()) openShopWindow(port, { detached: true });
      process.exit(0);
    }
    throw error;
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Shop database listening on http://127.0.0.1:${port}`);
    if (!isPackaged()) return;
    const windowProcess = openShopWindow(port);
    if (!windowProcess) {
      server.close();
      process.exit(1);
    }
    windowProcess.on("error", () => {
      notify("Google Chrome could not open FarooqMD Hardware.");
      server.close();
      process.exit(1);
    });
    windowProcess.on("exit", () => {
      server.close();
      process.exit(0);
    });
  });
  setInterval(() => {
    void refreshOnline();
  }, 2000);
  setInterval(() => {
    void syncOnce();
  }, 4000);
  void refreshOnline();
  void syncOnce();
}

async function runInstallSync() {
  if (existsSync(readyFile())) {
    logInstall("Shop data is already on this computer.");
    process.exit(0);
  }
  try {
    const counts = await installFromCloud();
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    writeFileSync(readyFile(), new Date().toISOString());
    logInstall(`Ready. users=${counts.users} products=${counts.products} invoices=${counts.invoices}`);
    db.close();
    process.exit(0);
  } catch (caught) {
    logInstall(caught instanceof Error ? caught.message : "Could not download the shop data.");
    process.exit(1);
  }
}

if (process.argv.includes("--install-sync")) void runInstallSync();
else runApp();
