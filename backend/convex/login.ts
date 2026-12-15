"use node";

import bcrypt from "bcryptjs";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { api, internal } from "./_generated/api";
import { action } from "./_generated/server";

const placeholder = bcrypt.hashSync("not-a-user", 10);
const role = v.union(v.literal("admin"), v.literal("worker"));

type SignedIn = {
  id: Id<"users">;
  name: string;
  email: string;
  role: "admin" | "worker";
};

function hashPassword(password: string | undefined, required: boolean) {
  const value = String(password ?? "");
  if (!value) {
    if (required) throw new Error("Enter a password.");
    return undefined;
  }
  if (value.length < 8) throw new Error("Password must be at least 8 characters.");
  return bcrypt.hashSync(value, 10);
}

export const signIn = action({
  args: { email: v.string(), password: v.string() },
  handler: async (ctx, args): Promise<SignedIn> => {
    const email = args.email.trim().toLowerCase();
    const password = String(args.password ?? "");
    const user = email ? await ctx.runQuery(internal.users.credentials, { email }) : null;
    let matches = false;
    try {
      matches = bcrypt.compareSync(password, user?.passwordHash || placeholder);
    } catch {
      matches = false;
    }
    if (!user || !password || !matches) throw new Error("That email or password is not correct.");
    return { id: user._id, name: user.name, email: user.email, role: user.role };
  },
});

export const createUser = action({
  args: {
    name: v.string(),
    email: v.string(),
    role,
    password: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const passwordHash = hashPassword(args.password, true);
    if (!passwordHash) throw new Error("Enter a password.");
    return await ctx.runMutation(api.users.create, {
      name: args.name,
      email: args.email,
      role: args.role,
      passwordHash,
    });
  },
});

export const updateUser = action({
  args: {
    id: v.id("users"),
    name: v.string(),
    email: v.string(),
    role,
    password: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<null> => {
    const passwordHash = hashPassword(args.password, false);
    await ctx.runMutation(api.users.update, {
      id: args.id,
      name: args.name,
      email: args.email,
      role: args.role,
      ...(passwordHash ? { passwordHash } : {}),
    });
    return null;
  },
});
