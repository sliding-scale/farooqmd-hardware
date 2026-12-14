import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { appRoot } from "./paths.mjs";

function chromePath() {
  const candidates = [
    join(process.env.PROGRAMFILES || "", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env["PROGRAMFILES(X86)"] || "", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
  ];
  return candidates.find((path) => path && existsSync(path)) || "";
}

export function notify(message) {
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
