import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { readBankAmount } from "./bankKeys";
import { returnCredit } from "./partyBalance";

const refundMethod = v.union(v.literal("cash"), v.literal("transfer"), v.literal("credit"));

const reasons = ["Damaged", "Wrong item", "Changed mind", "Other"];

const lineArg = v.object({
  productId: v.id("products"),
  qty: v.number(),
  rate: v.number(),
  reason: v.string(),
});

function roundQty(value: number) {
  return Math.round(value * 1000) / 1000;
}

function quantity(value: number) {
  if (!Number.isFinite(value) || value <= 0) throw new Error("Quantity must be more than zero.");
  return roundQty(value);
}

function money(value: number) {
  if (!Number.isFinite(value) || value < 0) throw new Error("Amount must be zero or more.");
  return Math.round(value * 100) / 100;
}

function itemLabel(names: string[]) {
  if (names.length === 0) return "—";
  if (names.length === 1) return names[0] ?? "—";
  return `${names[0]} +${names.length - 1}`;
}

async function nextNumber(ctx: MutationCtx) {
  const rows = await ctx.db.query("salesReturns").collect();
  let max = 0;
  for (const row of rows) {
    const match = /^SR-(\d+)$/.exec(row.number);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `SR-${String(max + 1).padStart(4, "0")}`;
}

async function deleteMovements(ctx: MutationCtx, productId: Id<"products">, sourceId: string) {
  const movements = await ctx.db
    .query("stockMovements")
    .withIndex("by_product", (q) => q.eq("productId", productId))
    .collect();
  for (const movement of movements) {
    if (movement.sourceId === sourceId) await ctx.db.delete(movement._id);
  }
}

async function customerBalance(ctx: QueryCtx | MutationCtx, customerId: Id<"parties">) {
  const party = await ctx.db.get(customerId);
  const invoices = await ctx.db
    .query("invoices")
    .withIndex("by_customer", (q) => q.eq("customerId", customerId))
    .collect();
  const returns = await ctx.db
    .query("salesReturns")
    .withIndex("by_customer", (q) => q.eq("customerId", customerId))
    .collect();
  const owed = invoices.reduce((sum, invoice) => sum + (invoice.total - invoice.amountPaid), 0);
  const returned = returnCredit("customer", returns);
  return Math.round(((party?.openingBalance ?? 0) + owed - returned) * 100) / 100;
}

async function returnableProducts(
  ctx: QueryCtx | MutationCtx,
  customerId: Id<"parties">,
  invoiceId?: Id<"invoices">,
) {
  const invoices = await ctx.db
    .query("invoices")
    .withIndex("by_customer", (q) => q.eq("customerId", customerId))
    .collect();
  const sold = new Map<
    string,
    { productId: Id<"products">; name: string; sku: string; qty: number; rate: number; date: number }
  >();
  const billQty = new Map<string, number>();

  for (const invoice of invoices) {
    const lines = await ctx.db
      .query("invoiceLines")
      .withIndex("by_invoice", (q) => q.eq("invoiceId", invoice._id))
      .collect();
    for (const line of lines) {
      const product = await ctx.db.get(line.productId);
      const current = sold.get(line.productId) ?? {
        productId: line.productId,
        name: product?.name ?? "Removed product",
        sku: product?.sku ?? "",
        qty: 0,
        rate: line.rate,
        date: invoice.date,
      };
      current.qty += line.qty;
      if (invoice.date >= current.date) {
        current.rate = line.rate;
        current.date = invoice.date;
      }
      sold.set(line.productId, current);
      if (invoiceId && invoice._id === invoiceId) {
        billQty.set(line.productId, (billQty.get(line.productId) ?? 0) + line.qty);
      }
    }
  }

  const returns = await ctx.db
    .query("salesReturns")
    .withIndex("by_customer", (q) => q.eq("customerId", customerId))
    .collect();
  const returned = new Map<string, number>();
  const returnedOnInvoice = new Map<string, number>();
  for (const row of returns) {
    const lines = await ctx.db
      .query("salesReturnLines")
      .withIndex("by_return", (q) => q.eq("salesReturnId", row._id))
      .collect();
    for (const line of lines) {
      returned.set(line.productId, (returned.get(line.productId) ?? 0) + line.qty);
      if (invoiceId && row.invoiceId === invoiceId) {
        returnedOnInvoice.set(line.productId, (returnedOnInvoice.get(line.productId) ?? 0) + line.qty);
      }
    }
  }

  const products = [];
  for (const entry of sold.values()) {
    const customerLeft = entry.qty - (returned.get(entry.productId) ?? 0);
    let available = customerLeft;
    if (invoiceId) {
      const onBill = (billQty.get(entry.productId) ?? 0) - (returnedOnInvoice.get(entry.productId) ?? 0);
      available = Math.min(customerLeft, onBill);
    }
    if (available > 0.0005) {
      products.push({
        productId: entry.productId,
        name: entry.name,
        sku: entry.sku,
        available: roundQty(available),
        rate: entry.rate,
      });
    }
  }
  products.sort((a, b) => a.name.localeCompare(b.name));
  return products;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const returns = await ctx.db.query("salesReturns").collect();
    const rows = await Promise.all(
      returns.map(async (row) => {
        const customer = await ctx.db.get(row.customerId);
        const invoice = row.invoiceId ? await ctx.db.get(row.invoiceId) : null;
        const lines = await ctx.db
          .query("salesReturnLines")
          .withIndex("by_return", (q) => q.eq("salesReturnId", row._id))
          .collect();
        const detailed = await Promise.all(
          lines.map(async (line) => {
            const product = await ctx.db.get(line.productId);
            return {
              name: product?.name ?? "Removed product",
              sku: product?.sku ?? "",
              qty: line.qty,
              rate: line.rate,
              lineTotal: line.lineTotal,
              reason: line.reason ?? "",
            };
          }),
        );
        return {
          _id: row._id,
          number: row.number,
          date: row.date,
          total: row.total,
          refundMethod: (row.bankAmount ?? 0) > 0 ? "split" : (row.refundMethod ?? ""),
          bankAmount: row.bankAmount ?? 0,
          notes: row.notes ?? "",
          customerName: customer?.name ?? "Unknown",
          invoiceNumber: invoice?.number ?? "",
          items: itemLabel(detailed.map((line) => line.name)),
          lines: detailed,
        };
      }),
    );
    rows.sort((a, b) => b.date - a.date || b.number.localeCompare(a.number));
    return rows;
  },
});

export const context = query({
  args: {
    customerId: v.optional(v.id("parties")),
    invoiceNumber: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const number = args.invoiceNumber?.trim();
    let customerId = args.customerId;
    let invoice: { id: Id<"invoices">; number: string } | null = null;
    if (number) {
      const invoices = await ctx.db.query("invoices").collect();
      const match = invoices.find((row) => row.number.toLowerCase() === number.toLowerCase());
      if (!match) {
        return { missing: true, customer: null, invoice: null, products: [] };
      }
      customerId = match.customerId;
      invoice = { id: match._id, number: match.number };
    }
    if (!customerId) {
      return { missing: false, customer: null, invoice: null, products: [] };
    }
    const party = await ctx.db.get(customerId);
    if (!party) {
      return { missing: true, customer: null, invoice: null, products: [] };
    }
    const products = await returnableProducts(ctx, customerId, invoice?.id);
    return {
      missing: false,
      customer: {
        id: party._id,
        name: party.name,
        balance: await customerBalance(ctx, customerId),
      },
      invoice,
      products,
    };
  },
});

export const create = mutation({
  args: {
    customerId: v.id("parties"),
    invoiceId: v.optional(v.id("invoices")),
    date: v.number(),
    refundMethod,
    bankName: v.optional(v.string()),
    // Split refund (cash + bank): with refundMethod "cash", the part paid through bankName.
    bankAmount: v.optional(v.number()),
    notes: v.string(),
    lines: v.array(lineArg),
  },
  handler: async (ctx, args) => {
    const party = await ctx.db.get(args.customerId);
    if (!party || party.type === "vendor") throw new Error("Choose a customer.");
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    if (args.lines.length === 0) throw new Error("Add at least one product.");
    if (args.lines.length > 100) throw new Error("A return can have up to 100 products.");
    if (args.invoiceId) {
      const invoice = await ctx.db.get(args.invoiceId);
      if (!invoice || invoice.customerId !== args.customerId) {
        throw new Error("That bill is not for this customer.");
      }
    }
    const allowed = await returnableProducts(ctx, args.customerId, args.invoiceId);
    const seen = new Set<string>();
    let total = 0;
    const prepared = [];
    for (const line of args.lines) {
      if (seen.has(line.productId)) throw new Error("Each product can only be added once.");
      seen.add(line.productId);
      const reason = line.reason.trim();
      if (!reasons.includes(reason)) throw new Error("Choose a reason.");
      const match = allowed.find((product) => product.productId === line.productId);
      if (!match) throw new Error("That product was not sold to this customer.");
      const qty = quantity(line.qty);
      if (qty - match.available > 0.0005) {
        throw new Error(`${match.name} only has ${match.available} that can be returned.`);
      }
      const product = await ctx.db.get(line.productId);
      if (!product) throw new Error("A product is no longer on the list.");
      const rate = money(line.rate);
      const lineTotal = Math.round(qty * rate * 100) / 100;
      prepared.push({ product, qty, rate, lineTotal, reason });
      total = Math.round((total + lineTotal) * 100) / 100;
    }

    const notes = args.notes.trim();
    const bankAmount = readBankAmount(args.refundMethod, args.bankAmount, total);
    const returnId = await ctx.db.insert("salesReturns", {
      number: await nextNumber(ctx),
      customerId: args.customerId,
      invoiceId: args.invoiceId,
      date: args.date,
      total,
      refundMethod: args.refundMethod,
      bankName: args.refundMethod === "transfer" || bankAmount > 0 ? args.bankName?.trim() || undefined : undefined,
      bankAmount: bankAmount > 0 ? bankAmount : undefined,
      notes: notes || undefined,
    });
    for (const line of prepared) {
      await ctx.db.insert("salesReturnLines", {
        salesReturnId: returnId,
        productId: line.product._id,
        qty: line.qty,
        rate: line.rate,
        unitCost: line.product.averageCost,
        lineTotal: line.lineTotal,
        reason: line.reason,
      });
      await ctx.db.patch(line.product._id, {
        qtyOnHand: roundQty(line.product.qtyOnHand + line.qty),
      });
      await ctx.db.insert("stockMovements", {
        productId: line.product._id,
        date: args.date,
        qtyDelta: line.qty,
        unitCost: line.product.averageCost,
        reason: "sales_return",
        sourceId: returnId,
      });
    }
    return returnId;
  },
});

export const remove = mutation({
  args: { id: v.id("salesReturns") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) return;
    const lines = await ctx.db
      .query("salesReturnLines")
      .withIndex("by_return", (q) => q.eq("salesReturnId", row._id))
      .collect();
    for (const line of lines) {
      const product = await ctx.db.get(line.productId);
      if (!product) throw new Error("A product from this return is no longer on the list.");
      if (product.qtyOnHand + 0.0005 < line.qty) {
        throw new Error(`${product.name} does not have enough stock to undo this return.`);
      }
      await ctx.db.patch(product._id, { qtyOnHand: roundQty(product.qtyOnHand - line.qty) });
      await deleteMovements(ctx, line.productId, row._id);
      await ctx.db.delete(line._id);
    }
    await ctx.db.delete(row._id);
  },
});
