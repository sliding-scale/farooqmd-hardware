import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";

async function assertUniqueName(
  ctx: MutationCtx,
  name: string,
  exceptId?: Id<"categories">,
) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Enter a name.");
  const existing = await ctx.db.query("categories").collect();
  const taken = existing.some(
    (row) => row._id !== exceptId && row.name.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken) throw new Error("A category with this name already exists.");
  return trimmed;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("categories").collect();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const name = await assertUniqueName(ctx, args.name);
    return await ctx.db.insert("categories", {
      name,
      description: args.description.trim() || undefined,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("categories"),
    name: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const category = await ctx.db.get(args.id);
    if (!category) throw new Error("That category is no longer on the list.");
    const name = await assertUniqueName(ctx, args.name, args.id);
    await ctx.db.patch(args.id, {
      name,
      description: args.description.trim() || undefined,
    });
  },
});

export const remove = mutation({
  args: { id: v.id("categories") },
  handler: async (ctx, args) => {
    const category = await ctx.db.get(args.id);
    if (!category) return;
    const products = await ctx.db.query("products").collect();
    for (const product of products) {
      if (product.categoryId === args.id) {
        await ctx.db.patch(product._id, { categoryId: undefined });
      }
    }
    await ctx.db.delete(args.id);
  },
});
