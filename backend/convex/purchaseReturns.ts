import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { readBankAmount } from "./bankKeys";

const refundMethod = v.union(
  v.literal("cash"),
  v.literal("bank"),
  v.literal("transfer"),
  v.literal("credit"),
);

const reasons = ["Damaged", "Wrong item", "Defective", "Other"];

function roundQty(value: number) {
  return Math.round(value * 1000) / 1000;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function quantity(value: number) {
  if (!Number.isFinite(value) || value <= 0) throw new Error("Quantity must be more than zero.");
  return roundQty(value);
}

function money(value: number) {
  if (!Number.isFinite(value) || value < 0) throw new Error("Rate must be zero or more.");
  return roundMoney(value);
}

function qtyText(value: number) {
  return Number.isInteger(value) ? String(value) : String(roundQty(value));
}

async function nextNumber(ctx: MutationCtx) {
  const rows = await ctx.db.query("purchaseReturns").collect();
  let max = 0;
  for (const row of rows) {
    const match = /^PR-(\d+)$/.exec(row.number);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `PR-${String(max + 1).padStart(4, "0")}`;
}

async function deleteMovements(ctx: MutationCtx, productId: Id<"products">, sourceId: string) {
  const movements = await ctx.db
    .query("stockMovements")
    .withIndex("by_product", (q) => q.eq("productId", productId))
    .collect();
  for (const movement of movements) {
    if (movement.sourceId === sourceId && movement.reason === "purchase_return") {
      await ctx.db.delete(movement._id);
    }
  }
}

function takeStock(qtyOnHand: number, averageCost: number, qty: number, rate: number) {
  if (qtyOnHand + 0.0005 < qty) return null;
  const nextQty = roundQty(qtyOnHand - qty);
  const remaining = qtyOnHand * averageCost - qty * rate;
  const nextCost = nextQty <= 0.0005 ? 0 : Math.max(0, Math.round((remaining / nextQty) * 10000) / 10000);
  return { qtyOnHand: nextQty, averageCost: nextCost };
}

function putStock(qtyOnHand: number, averageCost: number, qty: number, rate: number) {
  const nextQty = roundQty(qtyOnHand + qty);
  const nextCost =
    nextQty <= 0.0005
      ? 0
      : Math.round(((qtyOnHand * averageCost + qty * rate) / nextQty) * 10000) / 10000;
  return { qtyOnHand: nextQty, averageCost: nextCost };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const returns = await ctx.db.query("purchaseReturns").collect();
    const rows = await Promise.all(
      returns.map(async (row) => {
        const vendor = await ctx.db.get(row.vendorId);
        const lines = await ctx.db
          .query("purchaseReturnLines")
          .withIndex("by_return", (q) => q.eq("purchaseReturnId", row._id))
          .collect();
        const detailed = await Promise.all(
          lines.map(async (line) => {
            const product = await ctx.db.get(line.productId);
            return {
              name: product?.name ?? "Removed product",
              qty: line.qty,
              rate: line.cost,
              lineTotal: line.lineTotal,
              reason: line.reason ?? "",
              deduct: line.deduct !== false,
            };
          }),
        );
        return {
          id: row._id,
          number: row.number,
          date: row.date,
          vendorName: vendor?.name ?? "Vendor",
          items: detailed.map((line) => `${line.name} x${qtyText(line.qty)}`).join(", ") || "—",
          total: row.total,
          refundMethod: (row.bankAmount ?? 0) > 0 ? "split" : (row.refundMethod ?? "credit"),
          bankAmount: row.bankAmount ?? 0,
          notes: row.notes ?? "",
          lines: detailed,
        };
      }),
    );
    rows.sort((a, b) => b.date - a.date || b.number.localeCompare(a.number));
    return rows;
  },
});

export const create = mutation({
  args: {
    vendorId: v.id("parties"),
    date: v.number(),
    refundMethod,
    bankName: v.optional(v.string()),
    // Split refund (cash + bank): with refundMethod "cash", the part received through bankName.
    bankAmount: v.optional(v.number()),
    notes: v.string(),
    lines: v.array(
      v.object({
        productId: v.id("products"),
        qty: v.number(),
        rate: v.number(),
        reason: v.string(),
        deduct: v.boolean(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const vendor = await ctx.db.get(args.vendorId);
    if (!vendor || vendor.type === "customer" || vendor.isWalkIn) throw new Error("Choose a vendor.");
    if (!Number.isFinite(args.date)) throw new Error("Choose a return date.");
    if (args.lines.length === 0) throw new Error("Add at least one product.");
    if (args.lines.length > 100) throw new Error("A return can have up to 100 products.");

    const prepared = [];
    let total = 0;
    for (const line of args.lines) {
      const reason = line.reason.trim();
      if (!reasons.includes(reason)) throw new Error("Choose a reason.");
      const product = await ctx.db.get(line.productId);
      if (!product) throw new Error("Choose a product that is still on the list.");
      const qty = quantity(line.qty);
      const rate = money(line.rate);
      const lineTotal = roundMoney(qty * rate);
      if (line.deduct) {
        const next = takeStock(product.qtyOnHand, product.averageCost, qty, rate);
        if (!next) throw new Error(`${product.name} only has ${roundQty(product.qtyOnHand)} in stock.`);
        await ctx.db.patch(product._id, next);
      }
      prepared.push({ productId: product._id, qty, rate, lineTotal, reason, deduct: line.deduct });
      total = roundMoney(total + lineTotal);
    }

    const bankAmount = readBankAmount(args.refundMethod, args.bankAmount, total);
    const returnId = await ctx.db.insert("purchaseReturns", {
      number: await nextNumber(ctx),
      vendorId: vendor._id,
      date: args.date,
      total,
      refundMethod: args.refundMethod,
      bankName:
        args.refundMethod === "transfer" || args.refundMethod === "bank" || bankAmount > 0
          ? args.bankName?.trim() || undefined
          : undefined,
      bankAmount: bankAmount > 0 ? bankAmount : undefined,
      notes: args.notes.trim() || undefined,
    });
    for (const line of prepared) {
      await ctx.db.insert("purchaseReturnLines", {
        purchaseReturnId: returnId,
        productId: line.productId,
        qty: line.qty,
        cost: line.rate,
        lineTotal: line.lineTotal,
        reason: line.reason,
        deduct: line.deduct,
      });
      if (line.deduct) {
        await ctx.db.insert("stockMovements", {
          productId: line.productId,
          date: args.date,
          qtyDelta: -line.qty,
          unitCost: line.rate,
          reason: "purchase_return",
          sourceId: returnId,
        });
      }
    }
    return returnId;
  },
});

export const remove = mutation({
  args: { id: v.id("purchaseReturns") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) throw new Error("That return is no longer on the list.");
    const lines = await ctx.db
      .query("purchaseReturnLines")
      .withIndex("by_return", (q) => q.eq("purchaseReturnId", row._id))
      .collect();
    for (const line of lines) {
      if (line.deduct === false) {
        await ctx.db.delete(line._id);
        continue;
      }
      const product = await ctx.db.get(line.productId);
      if (!product) throw new Error("A product from this return is no longer on the list.");
      await ctx.db.patch(product._id, putStock(product.qtyOnHand, product.averageCost, line.qty, line.cost));
      await deleteMovements(ctx, line.productId, row._id);
      await ctx.db.delete(line._id);
    }
    await ctx.db.delete(row._id);
  },
});
