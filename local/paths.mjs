import { isSea } from "node:sea";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export function isPackaged() {
  if (basename(process.execPath).toLowerCase() === "hardware shop.exe") return true;
  try {
    return isSea();
  } catch {
    return false;
  }
}

function sourceRoot() {
  const fileUrl = import.meta.url;
  if (typeof fileUrl === "string") return join(dirname(fileURLToPath(fileUrl)), "..");
  return process.cwd();
}

export function appRoot() {
  if (process.env.SHOP_ROOT) return process.env.SHOP_ROOT;
  if (isPackaged() && process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "FarooqMD Hardware");
  }
  if (isPackaged()) return dirname(process.execPath);
  return sourceRoot();
}

export function dataDir() {
  return join(appRoot(), "data");
}

export function sqliteFile() {
  return process.env.SHOP_SQLITE || join(dataDir(), "shop.sqlite");
}

export function readyFile() {
  return join(dirname(sqliteFile()), "ready");
}

export function isDevelopmentDatabase(file = sqliteFile()) {
  const folder = `${sep}stock-sst${sep}data${sep}`;
  return resolve(file).toLowerCase().includes(folder);
}
