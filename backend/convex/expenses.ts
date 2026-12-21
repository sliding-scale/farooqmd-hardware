import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { readBankAmount } from "./bankKeys";

const paymentMethod = v.union(v.literal("cash"), v.literal("bank"));

function money(value: number) {
  if (!Number.isFinite(value) || value <= 0) throw new Error("Amount must be more than zero.");
  return Math.round(value * 100) / 100;
}

// The bank side of an expense. Split (cash + bank) is saved as "cash" with bankAmount paid from bankName.
function expensePayment(args: { paymentMethod: "cash" | "bank"; bankName?: string; bankAmount?: number; amount: number }) {
  const bankAmount = readBankAmount(args.paymentMethod, args.bankAmount, money(args.amount));
  const named = args.bankName?.trim() || undefined;
  return {
    bankName: args.paymentMethod === "cash" && !(bankAmount > 0) ? undefined : named,
    bankAmount: bankAmount > 0 ? bankAmount : undefined,
  };
}

function optionalText(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const [expenses, categories] = await Promise.all([
      ctx.db.query("expenses").collect(),
      ctx.db.query("expenseCategories").collect(),
    ]);
    const names = new Map(categories.map((category) => [category._id, category.name]));
    return expenses
      .map((expense) => ({
        ...expense,
        categoryName: names.get(expense.categoryId) ?? "Removed category",
      }))
      .sort((a, b) => b.date - a.date);
  },
});

export const create = mutation({
  args: {
    date: v.number(),
    categoryId: v.id("expenseCategories"),
    amount: v.number(),
    paymentMethod,
    bankName: v.optional(v.string()),
    // Split (cash + bank): with paymentMethod "cash", the part paid from bankName.
    bankAmount: v.optional(v.number()),
    payee: v.optional(v.string()),
    reference: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    const category = await ctx.db.get(args.categoryId);
    if (!category) throw new Error("Choose a category.");
    return await ctx.db.insert("expenses", {
      date: args.date,
      categoryId: args.categoryId,
      amount: money(args.amount),
      paymentMethod: args.paymentMethod,
      ...expensePayment(args),
      payee: optionalText(args.payee),
      reference: optionalText(args.reference),
      description: optionalText(args.description),
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("expenses"),
    date: v.number(),
    categoryId: v.id("expenseCategories"),
    amount: v.number(),
    paymentMethod,
    bankName: v.optional(v.string()),
    // Split (cash + bank): with paymentMethod "cash", the part paid from bankName.
    bankAmount: v.optional(v.number()),
    payee: v.optional(v.string()),
    reference: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const expense = await ctx.db.get(args.id);
    if (!expense) throw new Error("That expense is no longer on the list.");
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    const category = await ctx.db.get(args.categoryId);
    if (!category) throw new Error("Choose a category.");
    await ctx.db.patch(args.id, {
      date: args.date,
      categoryId: args.categoryId,
      amount: money(args.amount),
      paymentMethod: args.paymentMethod,
      ...expensePayment(args),
      payee: optionalText(args.payee),
      reference: optionalText(args.reference),
      description: optionalText(args.description),
    });
  },
});

export const remove = mutation({
  args: { id: v.id("expenses") },
  handler: async (ctx, args) => {
    const expense = await ctx.db.get(args.id);
    if (!expense) return;
    await ctx.db.delete(args.id);
  },
});
