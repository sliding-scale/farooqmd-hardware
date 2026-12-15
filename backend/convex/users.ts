import bcrypt from "bcryptjs";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internalQuery, mutation, query } from "./_generated/server";

const role = v.union(v.literal("admin"), v.literal("worker"));

function cleanEmail(email: string) {
  const trimmed = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) throw new Error("Enter a valid email.");
  return trimmed;
}

function cleanHash(passwordHash: string | undefined) {
  if (!passwordHash) return undefined;
  if (!/^\$2[aby]\$\d{2}\$/.test(passwordHash)) throw new Error("Password could not be saved.");
  return passwordHash;
}

function hashPassword(password: string | undefined, required: boolean) {
  const value = String(password ?? "");
  if (!value) {
    if (required) throw new Error("Enter a password.");
    return undefined;
  }
  if (value.length < 8) throw new Error("Password must be at least 8 characters.");
  return bcrypt.hashSync(value, 10);
}

async function uniqueName(ctx: MutationCtx, name: string, exceptId?: Id<"users">) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Enter a name.");
  const users = await ctx.db.query("users").collect();
  const taken = users.some(
    (user) => user._id !== exceptId && user.name.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken) throw new Error("A user with this name already exists.");
  return trimmed;
}

async function uniqueEmail(ctx: MutationCtx, email: string, exceptId?: Id<"users">) {
  const trimmed = cleanEmail(email);
  const users = await ctx.db.query("users").collect();
  const taken = users.some((user) => user._id !== exceptId && user.email === trimmed);
  if (taken) throw new Error("A user with this email already exists.");
  return trimmed;
}

async function demoteOtherAdmins(ctx: MutationCtx, exceptId?: Id<"users">) {
  const users = await ctx.db.query("users").collect();
  for (const user of users) {
    if (user._id !== exceptId && user.role === "admin") {
      await ctx.db.patch(user._id, { role: "worker" });
    }
  }
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    return users.map((user) => ({
      _id: user._id,
      _creationTime: user._creationTime,
      name: user.name,
      email: user.email,
      role: user.role,
    }));
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    email: v.string(),
    role,
    password: v.optional(v.string()),
    passwordHash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const name = await uniqueName(ctx, args.name);
    const email = await uniqueEmail(ctx, args.email);
    const passwordHash = cleanHash(args.passwordHash) ?? hashPassword(args.password, true);
    if (!passwordHash) throw new Error("Enter a password.");
    const users = await ctx.db.query("users").collect();
    const hasAdmin = users.some((user) => user.role === "admin");
    if (args.role === "worker" && !hasAdmin) {
      throw new Error("The first person has to be the admin.");
    }
    if (args.role === "admin") await demoteOtherAdmins(ctx);
    return await ctx.db.insert("users", { name, email, passwordHash, role: args.role });
  },
});

export const update = mutation({
  args: {
    id: v.id("users"),
    name: v.string(),
    email: v.string(),
    role,
    password: v.optional(v.string()),
    passwordHash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.id);
    if (!user) throw new Error("That user is no longer on the list.");
    const name = await uniqueName(ctx, args.name, args.id);
    const email = await uniqueEmail(ctx, args.email, args.id);
    const passwordHash =
      cleanHash(args.passwordHash) ?? hashPassword(args.password, false) ?? user.passwordHash;
    if (args.role === "worker" && user.role === "admin") {
      const users = await ctx.db.query("users").collect();
      const otherAdmin = users.some((row) => row._id !== args.id && row.role === "admin");
      if (!otherAdmin) {
        throw new Error("The shop needs one admin. Make someone else the admin first.");
      }
    }
    if (args.role === "admin") await demoteOtherAdmins(ctx, args.id);
    await ctx.db.patch(args.id, { name, email, passwordHash, role: args.role });
  },
});

export const remove = mutation({
  args: { id: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.id);
    if (!user) return;
    if (user.role === "admin") {
      throw new Error("The admin stays on the list. Make someone else the admin first.");
    }
    await ctx.db.delete(args.id);
  },
});

export const credentials = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      passwordHash: user.passwordHash,
    };
  },
});
