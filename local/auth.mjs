import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { all, db, enqueue, get, insert } from "./db.mjs";

const require = createRequire(import.meta.url);
const bcrypt = require("bcrypt");

const sessionMs = 30 * 24 * 60 * 60 * 1000;
const initialAdmin = {
  name: "Admin",
  email: "admin@gmail.com",
  password: "@Admin123",
};

let placeholderHash = "";

function placeholder() {
  if (!placeholderHash) placeholderHash = bcrypt.hashSync("not-a-user", 10);
  return placeholderHash;
}

export function hashPassword(password, required) {
  const value = String(password ?? "");
  if (!value) {
    if (required) throw new Error("Enter a password.");
    return null;
  }
  if (value.length < 8) throw new Error("Password must be at least 8 characters.");
  return bcrypt.hashSync(value, 10);
}

function matches(password, hash) {
  try {
    return bcrypt.compareSync(String(password ?? ""), hash || placeholder());
  } catch {
    return false;
  }
}

export function normalizeEmail(email) {
  const trimmed = String(email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) throw new Error("Enter a valid email.");
  return trimmed;
}

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export function ensureAdmin() {
  const users = all("users");
  if (users.some((user) => user.role === "admin")) return;
  if (users.some((user) => user.email?.toLowerCase() === initialAdmin.email)) return;
  const fields = {
    name: initialAdmin.name,
    email: initialAdmin.email,
    passwordHash: hashPassword(initialAdmin.password, true),
    role: "admin",
  };
  const id = insert("users", fields);
  enqueue("users:create", fields, id);
}

export function login(email, password) {
  let normalized = "";
  try {
    normalized = normalizeEmail(email);
  } catch {
    throw new Error("That email or password is not correct.");
  }
  if (!String(password ?? "")) throw new Error("That email or password is not correct.");
  const user = all("users").find((row) => row.email?.toLowerCase() === normalized);
  if (!user || !matches(password, user.passwordHash)) {
    throw new Error("That email or password is not correct.");
  }
  const token = randomUUID();
  db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").run(
    token,
    user._id,
    Date.now() + sessionMs,
  );
  return { token, user: publicUser(user) };
}

export function sessionUser(token) {
  if (!token) return null;
  const row = db.prepare("SELECT user_id, expires_at FROM sessions WHERE token = ?").get(token);
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    return null;
  }
  const user = get("users", row.user_id);
  if (!user) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    return null;
  }
  return publicUser(user);
}

export function logout(token) {
  if (!token) return;
  db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

export function deleteSessions(userId) {
  if (!userId) return;
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}
