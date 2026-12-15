import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { appRoot } from "./paths.mjs";

const defaultZoom = 0.8;
const defaultZoomLevel = Math.log(defaultZoom) / Math.log(1.2);

function chromeTimestamp() {
  return ((BigInt(Date.now()) + 11644473600000n) * 1000n).toString();
}

export function setDefaultZoom(profile) {
  const directory = join(profile, "Default");
  mkdirSync(directory, { recursive: true });
  const prefsPath = join(directory, "Preferences");
  let prefs = {};
  if (existsSync(prefsPath)) {
    prefs = JSON.parse(readFileSync(prefsPath, "utf8"));
  }
  const partition = prefs.partition && typeof prefs.partition === "object" ? prefs.partition : {};
  const defaults =
    partition.default_zoom_level && typeof partition.default_zoom_level === "object"
      ? partition.default_zoom_level
      : {};
  const keys = new Set(["x", ...Object.keys(defaults)]);
  for (const key of keys) defaults[key] = defaultZoomLevel;
  partition.default_zoom_level = defaults;

  const hosts =
    partition.per_host_zoom_levels && typeof partition.per_host_zoom_levels === "object"
      ? partition.per_host_zoom_levels
      : {};
  const stamp = chromeTimestamp();
  for (const key of new Set(["x", ...Object.keys(hosts)])) {
    const bucket = hosts[key] && typeof hosts[key] === "object" ? hosts[key] : {};
    bucket["127.0.0.1"] = { zoom_level: defaultZoomLevel, last_modified: stamp };
    bucket.localhost = { zoom_level: defaultZoomLevel, last_modified: stamp };
    hosts[key] = bucket;
  }
  partition.per_host_zoom_levels = hosts;
  prefs.partition = partition;
  writeFileSync(prefsPath, JSON.stringify(prefs));
}

function chromePath() {
  const candidates =
    process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          join(homedir(), "Applications", "Google Chrome.app", "Contents", "MacOS", "Google Chrome"),
        ]
      : [
          join(process.env.PROGRAMFILES || "", "Google", "Chrome", "Application", "chrome.exe"),
          join(process.env["PROGRAMFILES(X86)"] || "", "Google", "Chrome", "Application", "chrome.exe"),
          join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
        ];
  return candidates.find((path) => path && existsSync(path)) || "";
}

export function notify(message) {
  if (process.platform === "darwin") {
    spawnSync("osascript", ["-e", `display dialog ${JSON.stringify(message)} with title "FarooqMD Hardware" buttons {"OK"} default button 1`], {
      stdio: "ignore",
    });
    return;
  }
  const script = `
$shell = New-Object -ComObject WScript.Shell
$shell.Popup(@'
${message.replace(/'@/g, "' @")}
'@, 0, 'FarooqMD Hardware', 48) | Out-Null
`;
  spawnSync("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", script], { windowsHide: true });
}

export function openShopWindow(port, options = {}) {
  const chrome = chromePath();
  if (!chrome) {
    notify("Install Google Chrome, then open FarooqMD Hardware again.");
    return null;
  }
  const profile = join(appRoot(), "chrome-profile");
  mkdirSync(profile, { recursive: true });
  try {
    setDefaultZoom(profile);
  } catch {
    // An open Chrome profile can lock Preferences. The window still opens.
  }
  const child = spawn(
    chrome,
    [
      `--app=http://127.0.0.1:${port}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
    ],
    { stdio: "ignore", windowsHide: false, detached: Boolean(options.detached) },
  );
  if (options.detached) child.unref();
  return child;
}
