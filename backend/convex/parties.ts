import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";

const partyType = v.union(
  v.literal("customer"),
  v.literal("vendor"),
  v.literal("both"),
);

async function nextCode(ctx: MutationCtx) {
  const parties = await ctx.db.query("parties").collect();
  let max = 0;
  for (const party of parties) {
    const match = /^P-(\d+)$/.exec(party.code);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `P-${String(max + 1).padStart(4, "0")}`;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("parties").collect();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    type: partyType,
    phone: v.string(),
    address: v.string(),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name) throw new Error("Enter a name.");
    return await ctx.db.insert("parties", {
      code: await nextCode(ctx),
      name,
      type: args.type,
      phone: args.phone.trim() || undefined,
      address: args.address.trim() || undefined,
      openingBalance: 0,
      isWalkIn: false,
      isActive: args.isActive,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("parties"),
    name: v.string(),
    type: partyType,
    phone: v.string(),
    address: v.string(),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const party = await ctx.db.get(args.id);
    if (!party) throw new Error("That party is no longer on the list.");
    const name = args.name.trim();
    if (!name) throw new Error("Enter a name.");
    await ctx.db.patch(args.id, {
      name,
      type: args.type,
      phone: args.phone.trim() || undefined,
      address: args.address.trim() || undefined,
      isActive: args.isActive,
    });
  },
});

export const remove = mutation({
  args: { id: v.id("parties") },
  handler: async (ctx, args) => {
    const party = await ctx.db.get(args.id);
    if (!party) return;
    if (party.isWalkIn) throw new Error("The walk-in customer stays on the list.");
    await ctx.db.delete(args.id);
  },
});
