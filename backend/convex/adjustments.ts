import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";

const reason = v.union(
  v.literal("damage"),
  v.literal("count"),
  v.literal("expiry"),
  v.literal("return"),
  v.literal("loss"),
  v.literal("found"),
  v.literal("other"),
);

const direction = v.union(v.literal("in"), v.literal("out"));

function quantity(value: number) {
  if (!Number.isFinite(value) || value <= 0) throw new Error("Quantity must be more than zero.");
  return Math.round(value * 1000) / 1000;
}

async function nextNumber(ctx: MutationCtx) {
  const rows = await ctx.db.query("stockAdjustments").collect();
  let max = 0;
  for (const row of rows) {
    const match = /^ADJ-(\d+)$/.exec(row.number);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `ADJ-${String(max + 1).padStart(4, "0")}`;
}

async function applyLine(
  ctx: MutationCtx,
  adjustmentId: Id<"stockAdjustments">,
  date: number,
  note: string,
  line: { productId: Id<"products">; direction: "in" | "out"; qty: number },
) {
  const product = await ctx.db.get(line.productId);
  if (!product) throw new Error("A product on this adjustment is no longer on the list.");
  const qty = quantity(line.qty);
  const delta = line.direction === "in" ? qty : -qty;
  const nextQty = Math.round((product.qtyOnHand + delta) * 1000) / 1000;
  if (nextQty < 0) {
    throw new Error(`${product.name} only has ${product.qtyOnHand} in stock.`);
  }
  await ctx.db.patch(product._id, { qtyOnHand: nextQty });
  await ctx.db.insert("stockAdjustmentLines", {
    adjustmentId,
    productId: product._id,
    direction: line.direction,
    qty,
    qtyBefore: product.qtyOnHand,
  });
  await ctx.db.insert("stockMovements", {
    productId: product._id,
    date,
    qtyDelta: delta,
    unitCost: product.averageCost,
    reason: "adjustment",
    sourceId: adjustmentId,
    note,
  });
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const [adjustments, lines, products] = await Promise.all([
      ctx.db.query("stockAdjustments").collect(),
      ctx.db.query("stockAdjustmentLines").collect(),
      ctx.db.query("products").collect(),
    ]);
    const productById = new Map(products.map((product) => [product._id, product]));
    return adjustments
      .map((adjustment) => {
        const adjustmentLines = lines
          .filter((line) => line.adjustmentId === adjustment._id)
          .map((line) => {
            const product = productById.get(line.productId);
            return {
              ...line,
              productName: product?.name ?? "Removed product",
              sku: product?.sku ?? "",
            };
          });
        const inQty = adjustmentLines
          .filter((line) => line.direction === "in")
          .reduce((sum, line) => sum + line.qty, 0);
        const outQty = adjustmentLines
          .filter((line) => line.direction === "out")
          .reduce((sum, line) => sum + line.qty, 0);
        return { ...adjustment, lines: adjustmentLines, inQty, outQty };
      })
      .sort((a, b) => b.date - a.date || b.number.localeCompare(a.number));
  },
});

export const create = mutation({
  args: {
    date: v.number(),
    reason,
    reference: v.optional(v.string()),
    notes: v.optional(v.string()),
    lines: v.array(
      v.object({
        productId: v.id("products"),
        direction,
        qty: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    if (args.lines.length === 0) throw new Error("Add at least one product.");
    if (args.lines.length > 100) throw new Error("An adjustment can include up to 100 products.");
    const seen = new Set<string>();
    for (const line of args.lines) {
      if (seen.has(line.productId)) throw new Error("Each product can only appear once.");
      seen.add(line.productId);
      quantity(line.qty);
    }
    const adjustmentId = await ctx.db.insert("stockAdjustments", {
      number: await nextNumber(ctx),
      date: args.date,
      reason: args.reason,
      reference: args.reference?.trim() || undefined,
      notes: args.notes?.trim() || undefined,
    });
    for (const line of args.lines) {
      await applyLine(ctx, adjustmentId, args.date, args.reason, line);
    }
    return adjustmentId;
  },
});

export const remove = mutation({
  args: { id: v.id("stockAdjustments") },
  handler: async (ctx, args) => {
    const adjustment = await ctx.db.get(args.id);
    if (!adjustment) return;
    const lines = await ctx.db
      .query("stockAdjustmentLines")
      .withIndex("by_adjustment", (q) => q.eq("adjustmentId", args.id))
      .collect();
    for (const line of lines) {
      const product = await ctx.db.get(line.productId);
      if (!product) continue;
      const delta = line.direction === "in" ? -line.qty : line.qty;
      const nextQty = Math.round((product.qtyOnHand + delta) * 1000) / 1000;
      if (nextQty < 0) {
        throw new Error(
          `${product.name} no longer has enough stock to undo this adjustment.`,
        );
      }
      await ctx.db.patch(product._id, { qtyOnHand: nextQty });
      const movements = await ctx.db
        .query("stockMovements")
        .withIndex("by_product", (q) => q.eq("productId", line.productId))
        .collect();
      for (const movement of movements) {
        if (movement.sourceId === args.id) await ctx.db.delete(movement._id);
      }
    }
    for (const line of lines) await ctx.db.delete(line._id);
    await ctx.db.delete(args.id);
  },
});

export const resetAll = mutation({
  args: { date: v.number() },
  handler: async (ctx, args) => {
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    const products = (await ctx.db.query("products").collect()).filter(
      (product) => product.qtyOnHand > 0,
    );
    if (products.length === 0) throw new Error("Every product is already at zero.");
    const adjustmentId = await ctx.db.insert("stockAdjustments", {
      number: await nextNumber(ctx),
      date: args.date,
      reason: "count",
      reference: "RESET",
      notes: "Reset all stock to zero",
    });
    for (const product of products) {
      await applyLine(ctx, adjustmentId, args.date, "Reset all stock", {
        productId: product._id,
        direction: "out",
        qty: product.qtyOnHand,
      });
    }
    return adjustmentId;
  },
});
