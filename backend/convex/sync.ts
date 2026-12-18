import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

const tables = [
  "shopSettings",
  "parties",
  "categories",
  "brands",
  "units",
  "products",
  "accounts",
  "invoices",
  "invoiceLines",
  "purchases",
  "purchaseLines",
  "payments",
  "salesReturns",
  "salesReturnLines",
  "purchaseReturns",
  "purchaseReturnLines",
  "stockMovements",
  "stockAdjustments",
  "stockAdjustmentLines",
  "expenseCategories",
  "expenses",
  "users",
  "bankAccounts",
  "financeMoves",
  "cashBooks",
  "ledgerMarks",
] as const;

const tableName = v.union(
  v.literal("shopSettings"),
  v.literal("parties"),
  v.literal("categories"),
  v.literal("brands"),
  v.literal("units"),
  v.literal("products"),
  v.literal("accounts"),
  v.literal("invoices"),
  v.literal("invoiceLines"),
  v.literal("purchases"),
  v.literal("purchaseLines"),
  v.literal("payments"),
  v.literal("salesReturns"),
  v.literal("salesReturnLines"),
  v.literal("purchaseReturns"),
  v.literal("purchaseReturnLines"),
  v.literal("stockMovements"),
  v.literal("stockAdjustments"),
  v.literal("stockAdjustmentLines"),
  v.literal("expenseCategories"),
  v.literal("expenses"),
  v.literal("users"),
  v.literal("bankAccounts"),
  v.literal("financeMoves"),
  v.literal("cashBooks"),
  v.literal("ledgerMarks"),
);

export const snapshot = query({
  args: {},
  handler: async (ctx) => {
    const rows: Record<string, unknown[]> = {};
    for (const table of tables) {
      rows[table] = await ctx.db.query(table).collect();
    }
    return rows;
  },
});

export const revision = query({
  args: { table: tableName, id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId(args.table, args.id);
    if (!id) return null;
    const doc = await ctx.db.get(id);
    if (!doc) return null;
    return doc.updatedAt ?? doc._creationTime ?? 0;
  },
});

export const stamp = mutation({
  args: { table: tableName, id: v.string(), updatedAt: v.number() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId(args.table, args.id);
    if (!id) return false;
    const doc = await ctx.db.get(id);
    if (!doc) return false;
    const current = doc.updatedAt ?? doc._creationTime ?? 0;
    if (current > args.updatedAt) return false;
    await ctx.db.patch(id, { updatedAt: args.updatedAt });
    return true;
  },
});
