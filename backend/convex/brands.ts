import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";

async function assertUniqueName(ctx: MutationCtx, name: string, exceptId?: Id<"brands">) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Enter a name.");
  const existing = await ctx.db.query("brands").collect();
  const taken = existing.some(
    (row) => row._id !== exceptId && row.name.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken) throw new Error("A brand with this name already exists.");
  return trimmed;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("brands").collect();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const name = await assertUniqueName(ctx, args.name);
    return await ctx.db.insert("brands", {
      name,
      description: args.description.trim() || undefined,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("brands"),
    name: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const brand = await ctx.db.get(args.id);
    if (!brand) throw new Error("That brand is no longer on the list.");
    const name = await assertUniqueName(ctx, args.name, args.id);
    await ctx.db.patch(args.id, {
      name,
      description: args.description.trim() || undefined,
    });
  },
});

export const remove = mutation({
  args: { id: v.id("brands") },
  handler: async (ctx, args) => {
    const brand = await ctx.db.get(args.id);
    if (!brand) return;
    const products = await ctx.db.query("products").collect();
    for (const product of products) {
      if (product.brandId === args.id) {
        await ctx.db.patch(product._id, { brandId: undefined });
      }
    }
    await ctx.db.delete(args.id);
  },
});
