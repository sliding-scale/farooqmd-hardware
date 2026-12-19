import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildMacInstaller } from "./build-mac.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const release = join(root, "release");
const dist = join(root, "dashboard", "dist");
const require = createRequire(join(root, "local", "package.json"));
const esbuild = require("esbuild");
const { inject } = require("postject");

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with code ${result.status}`);
}

function convexUrl() {
  const text = readFileSync(join(root, "dashboard", ".env.local"), "utf8");
  const match = text.match(/^VITE_CONVEX_URL=(.+)$/m);
  const url = match?.[1]?.trim().replace(/^["']|["']$/g, "") ?? "";
  if (!url) throw new Error("dashboard/.env.local has no VITE_CONVEX_URL.");
  return url;
}

function dashboardFiles() {
  const files = {};
  const walk = (dir, prefix = "") => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel);
      else {
        const ext = entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase();
        files[`/${rel}`] = {
          type: mime[ext] || "application/octet-stream",
          data: readFileSync(join(dir, entry.name)).toString("base64"),
        };
      }
    }
  };
  walk(dist);
  if (!files["/index.html"]) throw new Error("dashboard/dist is missing index.html.");
  return files;
}

function hideConsole(exePath) {
  const fd = openSync(exePath, "r+");
  const dos = Buffer.alloc(64);
  readSync(fd, dos, 0, 64, 0);
  if (dos.readUInt16LE(0) !== 0x5a4d) throw new Error("The program is not a Windows executable.");
  const peOffset = dos.readUInt32LE(0x3c);
  const optional = Buffer.alloc(2);
  readSync(fd, optional, 0, 2, peOffset + 24);
  if (optional.readUInt16LE(0) !== 0x20b) throw new Error("The program is not a 64-bit executable.");
  const subsystemAt = peOffset + 24 + 68;
  const subsystem = Buffer.alloc(2);
  readSync(fd, subsystem, 0, 2, subsystemAt);
  if (subsystem.readUInt16LE(0) !== 3) throw new Error("The program console flag was not where it was expected.");
  subsystem.writeUInt16LE(2);
  writeSync(fd, subsystem, 0, 2, subsystemAt);
  closeSync(fd);
}

async function assertShopDownload(folder, url) {
  const sqlite = join(folder, "data", "shop.sqlite");
  const ready = join(folder, "data", "ready");
  const log = join(folder, "data", "install-sync.log");
  if (!existsSync(ready)) {
    const detail = existsSync(log) ? readFileSync(log, "utf8") : "No install log was written.";
    throw new Error(`Shop download did not finish.\n${detail}`);
  }
  const db = new DatabaseSync(sqlite, { readOnly: true });
  const count = (table) => db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
  const users = count("users");
  const products = count("products");
  const invoices = count("invoices");
  db.close();
  const { ConvexHttpClient } = require("convex/browser");
  const { anyApi } = require("convex/server");
  const snapshot = await new ConvexHttpClient(url).query(anyApi.sync.snapshot, {});
  const remote = {
    users: snapshot.users?.length ?? 0,
    products: snapshot.products?.length ?? 0,
    invoices: snapshot.invoices?.length ?? 0,
  };
  if (remote.users === 0) {
    if (users !== 1) throw new Error("A new shop should have created one admin.");
  } else if (users !== remote.users || products !== remote.products || invoices !== remote.invoices) {
    throw new Error(
      `Downloaded counts do not match the cloud. local users=${users} products=${products} invoices=${invoices}; cloud users=${remote.users} products=${remote.products} invoices=${remote.invoices}.`,
    );
  }
  console.log(`Shop download checked. users=${users} products=${products} invoices=${invoices}`);
}

function compileInstaller(exePath) {
  const payload = join(release, "payload");
  rmSync(payload, { recursive: true, force: true });
  mkdirSync(payload, { recursive: true });
  copyFileSync(exePath, join(payload, "FarooqMDHardware.exe"));
  copyFileSync(join(root, "installer", "install.cmd"), join(payload, "install.cmd"));
  copyFileSync(join(root, "installer", "uninstall.cmd"), join(payload, "uninstall.cmd"));
  const setup = join(release, "FarooqMD Hardware Setup.exe");
  rmSync(setup, { force: true });
  const sed = join(release, "hardware-shop.sed");
  writeFileSync(
    sed,
    [
      "[Version]",
      "Class=IEXPRESS",
      "SEDVersion=3",
      "[Options]",
      "PackagePurpose=InstallApp",
      "ShowInstallProgramWindow=1",
      "HideExtractAnimation=0",
      "UseLongFileName=1",
      "InsideCompressed=0",
      "CAB_FixedSize=0",
      "CAB_ResvCodeSigning=0",
      "RebootMode=N",
      "InstallPrompt=%InstallPrompt%",
      "DisplayLicense=",
      "FinishMessage=%FinishMessage%",
      "TargetName=%TargetName%",
      "FriendlyName=%FriendlyName%",
      "AppLaunched=%AppLaunched%",
      "PostInstallCmd=<None>",
      "AdminQuietInstCmd=",
      "UserQuietInstCmd=",
      "SourceFiles=SourceFiles",
      "[Strings]",
      "InstallPrompt=This installs FarooqMD Hardware, then downloads the shop data.",
      "FinishMessage=FarooqMD Hardware is installed. Open the desktop shortcut and sign in.",
      `TargetName="${setup}"`,
      "FriendlyName=FarooqMD Hardware Setup",
      "AppLaunched=install.cmd",
      'FILE0="FarooqMDHardware.exe"',
      'FILE1="install.cmd"',
      'FILE2="uninstall.cmd"',
      "[SourceFiles]",
      `SourceFiles0=${payload}\\`,
      "[SourceFiles0]",
      "%FILE0%=",
      "%FILE1%=",
      "%FILE2%=",
      "",
    ].join("\r\n"),
  );
  run(join(process.env.SystemRoot || "C:\\Windows", "System32", "iexpress.exe"), ["/N", "/Q", sed]);
  if (!existsSync(setup)) throw new Error("The installer was not created.");
}

const installerOnly = process.argv.includes("--installer-only");
// --windows skips the Mac installer.
const windowsOnly = process.argv.includes("--windows");
const url = installerOnly ? "" : convexUrl();
const exe = join(release, "FarooqMD Hardware.exe");
if (installerOnly && !existsSync(exe)) throw new Error("Build the shop program before the installer.");
if (!installerOnly) {
mkdirSync(release, { recursive: true });
console.log("Building the dashboard.");
run("npm", ["run", "build"], { cwd: join(root, "dashboard"), shell: true });

console.log("Bundling the shop program.");
const files = dashboardFiles();
await esbuild.build({
  absWorkingDir: root,
  entryPoints: [join(root, "local", "server.mjs")],
  outfile: join(release, "app.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["node:*"],
  define: {
    "process.env.SHOP_CONVEX_URL": JSON.stringify(url),
  },
  plugins: [
    {
      name: "shop-assets",
      setup(build) {
        build.onResolve({ filter: /shop-assets\.mjs$/ }, () => ({ path: "shop-assets", namespace: "shop-assets" }));
        build.onLoad({ filter: /.*/, namespace: "shop-assets" }, () => ({
          contents: `exports.files = ${JSON.stringify(files)};`,
          loader: "js",
        }));
      },
    },
  ],
});

console.log("Creating the executable.");
writeFileSync(
  join(release, "sea-config.json"),
  JSON.stringify({ main: "app.cjs", output: "sea-prep.blob", disableExperimentalSEAWarning: true }, null, 2),
);
run(process.execPath, ["--experimental-sea-config", "sea-config.json"], { cwd: release });
copyFileSync(process.execPath, exe);
const icon = join(root, "dashboard", "public", "favicon.ico");
if (!existsSync(icon)) throw new Error("dashboard/public/favicon.ico is missing.");
console.log("Setting the application icon.");
const { rcedit } = await import(pathToFileURL(join(root, "local", "node_modules", "rcedit", "lib", "index.js")).href);
await rcedit(exe, {
  icon,
  "file-version": "1.0.0",
  "product-version": "1.0.0",
  "version-string": {
    FileDescription: "FarooqMD Hardware",
    ProductName: "FarooqMD Hardware",
    CompanyName: "FarooqMD Hardware",
    OriginalFilename: "FarooqMD Hardware.exe",
    InternalFilename: "FarooqMD Hardware",
  },
});
await inject(exe, "NODE_SEA_BLOB", readFileSync(join(release, "sea-prep.blob")), {
  sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  overwrite: true,
});
hideConsole(exe);

const trial = join(tmpdir(), "hardware-shop-setup-test");
rmSync(trial, { recursive: true, force: true });
mkdirSync(trial, { recursive: true });
const trialExe = join(trial, "FarooqMD Hardware.exe");
copyFileSync(exe, trialExe);
console.log("Downloading shop data to check the executable.");
const trialRun = spawnSync(trialExe, ["--install-sync"], { stdio: "inherit", timeout: 180000 });
if (trialRun.status !== 0) {
  const log = join(trial, "data", "install-sync.log");
  const detail = existsSync(log) ? readFileSync(log, "utf8") : "The executable exited before writing a log.";
  throw new Error(`Install sync failed with code ${trialRun.status}.\n${detail}`);
}
await assertShopDownload(trial, url);
rmSync(trial, { recursive: true, force: true });
}

console.log("Compiling the installer.");
compileInstaller(exe);
if (!installerOnly && !windowsOnly) {
  await buildMacInstaller({
    root,
    release,
    blobPath: join(release, "sea-prep.blob"),
    inject,
  });
}
rmSync(join(release, "app.cjs"), { force: true });
rmSync(join(release, "sea-prep.blob"), { force: true });
rmSync(join(release, "sea-config.json"), { force: true });
rmSync(join(release, "hardware-shop.sed"), { force: true });
rmSync(join(release, "payload"), { recursive: true, force: true });
console.log(`Installer ready: ${join(release, "FarooqMD Hardware Setup.exe")}`);
if (!installerOnly && !windowsOnly) console.log(`Mac installer ready: ${join(release, "FarooqMD Hardware Mac.zip")}`);
