import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";

async function assertUniqueName(ctx: MutationCtx, name: string, exceptId?: Id<"expenseCategories">) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Enter a name.");
  const existing = await ctx.db.query("expenseCategories").collect();
  const taken = existing.some(
    (row) => row._id !== exceptId && row.name.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken) throw new Error("An expense category with this name already exists.");
  return trimmed;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("expenseCategories").collect();
  },
});

export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const name = await assertUniqueName(ctx, args.name);
    return await ctx.db.insert("expenseCategories", { name });
  },
});

export const update = mutation({
  args: { id: v.id("expenseCategories"), name: v.string() },
  handler: async (ctx, args) => {
    const category = await ctx.db.get(args.id);
    if (!category) throw new Error("That category is no longer on the list.");
    const name = await assertUniqueName(ctx, args.name, args.id);
    await ctx.db.patch(args.id, { name });
  },
});

export const remove = mutation({
  args: { id: v.id("expenseCategories") },
  handler: async (ctx, args) => {
    const category = await ctx.db.get(args.id);
    if (!category) return;
    const used = await ctx.db
      .query("expenses")
      .withIndex("by_category", (q) => q.eq("categoryId", args.id))
      .first();
    if (used) throw new Error("This category is on an expense, so it stays on the list.");
    await ctx.db.delete(args.id);
  },
});
