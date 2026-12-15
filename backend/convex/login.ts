"use node";

import bcrypt from "bcryptjs";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";

const placeholder = bcrypt.hashSync("not-a-user", 10);

type SignedIn = {
  id: Id<"users">;
  name: string;
  email: string;
  role: "admin" | "worker";
};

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
