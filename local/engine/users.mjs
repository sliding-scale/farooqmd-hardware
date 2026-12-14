import { deleteSessions, hashPassword, normalizeEmail } from "../auth.mjs";
import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { uniqueName } from "./shared.mjs";

function userRole(role) {
  if (role !== "admin" && role !== "worker") throw new Error("Choose admin or worker.");
  return role;
}

function demoteAdmins(exceptId) {
  for (const user of all("users")) {
    if (user._id === exceptId || user.role !== "admin") continue;
    patch("users", user._id, { role: "worker" });
  }
}

function userEmail(email, exceptId) {
  let trimmed;
  try {
    trimmed = normalizeEmail(email);
  } catch {
    throw new Error("Enter a valid email.");
  }
  const taken = all("users").some((user) => user._id !== exceptId && user.email?.toLowerCase() === trimmed);
  if (taken) throw new Error("A user with this email already exists.");
  return trimmed;
}

export const queries = {
  "users:list"() {
    return all("users").map((user) => ({
      _id: user._id,
      _creationTime: user._creationTime,
      name: user.name,
      email: user.email ?? "",
      role: user.role,
    }));
  },
};

export const mutations = {
  "users:create"(args) {
    const userName = uniqueName("users", args.name, undefined, "A user with this name already exists.");
    const email = userEmail(args.email);
    const role = userRole(args.role);
    const passwordHash = hashPassword(args.password, true);
    const hasAdmin = all("users").some((user) => user.role === "admin");
    if (role === "worker" && !hasAdmin) throw new Error("The first person has to be the admin.");
    if (role === "admin") demoteAdmins();
    const fields = { name: userName, email, passwordHash, role };
    const id = insert("users", fields);
    enqueue("users:create", fields, id);
    return id;
  },
  "users:update"(args) {
    const current = get("users", args.id);
    if (!current) throw new Error("That user is no longer on the list.");
    const userName = uniqueName("users", args.name, args.id, "A user with this name already exists.");
    const email = userEmail(args.email, args.id);
    const role = userRole(args.role);
    const nextHash = hashPassword(args.password, false);
    const passwordHash = nextHash ?? current.passwordHash;
    if (!passwordHash) throw new Error("Enter a password.");
    if (role === "worker" && current.role === "admin") {
      const otherAdmin = all("users").some((user) => user._id !== args.id && user.role === "admin");
      if (!otherAdmin) throw new Error("The shop needs one admin. Make someone else the admin first.");
    }
    if (role === "admin") demoteAdmins(args.id);
    const fields = { name: userName, email, passwordHash, role };
    patch("users", args.id, fields);
    enqueue("users:update", { id: args.id, ...fields }, args.id);
    return null;
  },
  "users:remove"(args) {
    const current = get("users", args.id);
    if (!current) return null;
    if (current.role === "admin") {
      throw new Error("The admin stays on the list. Make someone else the admin first.");
    }
    deleteSessions(args.id);
    remove("users", args.id);
    enqueue("users:remove", { id: args.id }, null);
    return null;
  },
};
