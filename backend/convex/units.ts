import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const list = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("units").collect();
  },
});

// Returns the existing unit when the name is already on the list, so a unit
// added on the shop computer and later synced never makes a duplicate.
export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name) throw new Error("Enter a name.");
    const existing = (await ctx.db.query("units").collect()).find(
      (unit) => unit.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) return existing._id;
    return await ctx.db.insert("units", { name });
  },
});
