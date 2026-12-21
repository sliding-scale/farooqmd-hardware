import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { readBankAmount } from "./bankKeys";
import { returnCredit } from "./partyBalance";

const orderStatus = v.union(v.literal("pending"), v.literal("received"));
const payMethod = v.union(v.literal("cash"), v.literal("bank"), v.literal("transfer"));
type PayMethod = "cash" | "bank" | "transfer";

const lineArg = v.object({
  productId: v.id("products"),
  description: v.string(),
  qty: v.number(),
  cost: v.number(),
});

const purchaseFields = {
  vendorId: v.id("parties"),
  number: v.string(),
  date: v.number(),
  billingAddress: v.string(),
  orderStatus,
  supplierMessage: v.string(),
  memo: v.string(),
  lines: v.array(lineArg),
  payNow: v.optional(v.number()),
  // How the amount paid with the order was paid; a bank name ties it to a bank account.
  payMethod: v.optional(payMethod),
  payBankName: v.optional(v.string()),
  // Split (cash + bank): with payMethod "cash", the part paid from payBankName.
  payBankAmount: v.optional(v.number()),
};

function readPayMethod(args: { payMethod?: PayMethod; payBankName?: string; payBankAmount?: number }) {
  const method = args.payMethod ?? "cash";
  const named = (args.payBankName ?? "").trim() || undefined;
  return { method, bankName: method === "cash" ? undefined : named, splitBankName: named, bankAmount: args.payBankAmount };
}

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
  if (!Number.isFinite(value) || value < 0) throw new Error("Cost must be zero or more.");
  return roundMoney(value);
}

function readDate(value: number) {
  if (!Number.isFinite(value)) throw new Error("Choose a date.");
  return value;
}

// A purchase is "received" once its bill is fully paid, and "pending" while anything is due.
function orderStatusFor(status: string) {
  return status === "paid" ? ("received" as const) : ("pending" as const);
}

function paymentStatus(total: number, paid: number) {
  const due = roundMoney(total - paid);
  if (due <= 0) return "paid" as const;
  if (paid > 0) return "partial" as const;
  return "unpaid" as const;
}

async function nextPaymentNumber(ctx: MutationCtx) {
  const rows = await ctx.db.query("payments").collect();
  let max = 0;
  for (const row of rows) {
    const match = /^PMT-(\d+)$/.exec(row.number ?? "");
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `PMT-${String(max + 1).padStart(4, "0")}`;
}

function readPayNow(value: number | undefined, open: number) {
  const amount = roundMoney(value ?? 0);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Amount paid must be zero or more.");
  if (amount - open > 0.001) throw new Error(`Amount paid cannot be more than ${open}.`);
  return amount;
}

async function payWithOrder(
  ctx: MutationCtx,
  purchaseId: Id<"purchases">,
  vendorId: Id<"parties">,
  date: number,
  amount: number,
  how: { method: PayMethod; bankName?: string; splitBankName?: string; bankAmount?: number },
) {
  if (amount <= 0) return;
  const pay = async (part: number, method: PayMethod, bankName: string | undefined) => {
    if (!(part > 0)) return;
    await ctx.db.insert("payments", {
      number: await nextPaymentNumber(ctx),
      partyId: vendorId,
      direction: "out",
      amount: part,
      date,
      purchaseId,
      note: "Paid with purchase order",
      method,
      bankName,
      clearanceStatus: "cleared",
    });
  };
  const bank = readBankAmount(how.method, how.bankAmount, amount);
  if (bank > 0) {
    await pay(bank, "bank", how.splitBankName);
    await pay(roundMoney(amount - bank), "cash", undefined);
    return;
  }
  await pay(amount, how.method, how.bankName);
}

function stockIsIn(purchase: { orderStatus: string; stockReceived?: boolean }) {
  return purchase.orderStatus === "received" || purchase.stockReceived === true;
}

async function vendorOrThrow(ctx: MutationCtx | QueryCtx, id: Id<"parties">) {
  const party = await ctx.db.get(id);
  if (!party || party.type === "customer" || party.isWalkIn) throw new Error("Choose a vendor.");
  return party;
}

async function billNumber(ctx: MutationCtx, number: string, except?: Id<"purchases">) {
  const wanted = number.trim();
  if (!wanted) throw new Error("Enter a bill number.");
  const rows = await ctx.db.query("purchases").collect();
  const taken = rows.some(
    (row) => row._id !== except && row.number.toLowerCase() === wanted.toLowerCase(),
  );
  if (taken) throw new Error("That bill number is already used.");
  return wanted;
}

async function deleteMovements(ctx: MutationCtx, productId: Id<"products">, sourceId: string) {
  const movements = await ctx.db
    .query("stockMovements")
    .withIndex("by_product", (q) => q.eq("productId", productId))
    .collect();
  for (const movement of movements) {
    if (movement.sourceId === sourceId && movement.reason === "purchase") await ctx.db.delete(movement._id);
  }
}

type ReadyLine = {
  productId: Id<"products">;
  description: string;
  qty: number;
  cost: number;
  lineTotal: number;
};

async function readLines(ctx: MutationCtx, lines: { productId: Id<"products">; description: string; qty: number; cost: number }[]) {
  if (lines.length === 0) throw new Error("Add a product.");
  const ready: ReadyLine[] = [];
  for (const line of lines) {
    const product = await ctx.db.get(line.productId);
    if (!product) throw new Error("Choose a product that is still on the list.");
    const qty = quantity(line.qty);
    const cost = money(line.cost);
    ready.push({
      productId: product._id,
      description: line.description.trim(),
      qty,
      cost,
      lineTotal: roundMoney(qty * cost),
    });
  }
  return ready;
}

async function applyReceipt(ctx: MutationCtx, purchaseId: Id<"purchases">, date: number, lines: ReadyLine[]) {
  for (const line of lines) {
    const product = await ctx.db.get(line.productId);
    if (!product) throw new Error("Choose a product that is still on the list.");
    const nextQty = roundQty(product.qtyOnHand + line.qty);
    const averageCost =
      nextQty <= 0.0005
        ? line.cost
        : Math.round(((product.qtyOnHand * product.averageCost + line.qty * line.cost) / nextQty) * 10000) / 10000;
    await ctx.db.patch(product._id, { qtyOnHand: nextQty, averageCost });
    await ctx.db.insert("stockMovements", {
      productId: product._id,
      date,
      qtyDelta: line.qty,
      unitCost: line.cost,
      reason: "purchase",
      sourceId: purchaseId,
    });
  }
}

async function reverseReceipt(ctx: MutationCtx, purchaseId: Id<"purchases">) {
  const lines = await ctx.db
    .query("purchaseLines")
    .withIndex("by_purchase", (q) => q.eq("purchaseId", purchaseId))
    .collect();
  for (const line of lines) {
    const product = await ctx.db.get(line.productId);
    if (!product) throw new Error("A product on this order is no longer on the list.");
    if (product.qtyOnHand + 0.0005 < line.qty) {
      throw new Error(`${product.name} no longer has the received quantity in stock.`);
    }
    const nextQty = roundQty(product.qtyOnHand - line.qty);
    const remaining = product.qtyOnHand * product.averageCost - line.qty * line.cost;
    const averageCost =
      nextQty <= 0.0005 ? 0 : Math.max(0, Math.round((remaining / nextQty) * 10000) / 10000);
    await ctx.db.patch(product._id, { qtyOnHand: nextQty, averageCost });
    await deleteMovements(ctx, product._id, purchaseId);
  }
}

async function writeLines(
  ctx: MutationCtx,
  purchaseId: Id<"purchases">,
  date: number,
  lines: { productId: Id<"products">; description: string; qty: number; cost: number }[],
  wasReceived: boolean,
  willReceive: boolean,
) {
  if (wasReceived) await reverseReceipt(ctx, purchaseId);
  const existing = await ctx.db
    .query("purchaseLines")
    .withIndex("by_purchase", (q) => q.eq("purchaseId", purchaseId))
    .collect();
  for (const line of existing) await ctx.db.delete(line._id);
  const ready = await readLines(ctx, lines);
  for (const line of ready) {
    await ctx.db.insert("purchaseLines", {
      purchaseId,
      productId: line.productId,
      qty: line.qty,
      cost: line.cost,
      lineTotal: line.lineTotal,
      description: line.description || undefined,
    });
  }
  if (willReceive) await applyReceipt(ctx, purchaseId, date, ready);
  return roundMoney(ready.reduce((sum, line) => sum + line.lineTotal, 0));
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const purchases = await ctx.db.query("purchases").collect();
    const rows = await Promise.all(
      purchases.map(async (purchase) => {
        const vendor = await ctx.db.get(purchase.vendorId);
        return {
          id: purchase._id,
          number: purchase.number,
          vendorName: vendor?.name ?? "Vendor",
          date: purchase.date,
          orderStatus: orderStatusFor(purchase.status),
          stockReceived: stockIsIn(purchase),
          paymentStatus: purchase.status,
          total: purchase.total,
          amountPaid: purchase.amountPaid,
        };
      }),
    );
    rows.sort((a, b) => b.date - a.date || b.number.localeCompare(a.number));
    return rows;
  },
});

export const get = query({
  args: { id: v.id("purchases") },
  handler: async (ctx, args) => {
    const purchase = await ctx.db.get(args.id);
    if (!purchase) return null;
    const vendor = await ctx.db.get(purchase.vendorId);
    const lines = await ctx.db
      .query("purchaseLines")
      .withIndex("by_purchase", (q) => q.eq("purchaseId", purchase._id))
      .collect();
    const detailed = await Promise.all(
      lines.map(async (line) => {
        const product = await ctx.db.get(line.productId);
        return {
          productId: line.productId,
          name: product?.name ?? "Product",
          sku: product?.sku ?? "",
          description: line.description ?? "",
          qty: line.qty,
          cost: line.cost,
          lineTotal: line.lineTotal,
        };
      }),
    );
    return {
      ...purchase,
      orderStatus: orderStatusFor(purchase.status),
      vendorName: vendor?.name ?? "Vendor",
      lines: detailed,
    };
  },
});

export const suggestNumber = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("purchases").collect();
    let max = 0;
    for (const row of rows) {
      const match = /^PO-(\d+)$/.exec(row.number);
      if (match) max = Math.max(max, Number(match[1]));
    }
    return `PO-${String(max + 1).padStart(4, "0")}`;
  },
});

export const payables = query({
  args: { vendorId: v.id("parties") },
  handler: async (ctx, args) => {
    const party = await ctx.db.get(args.vendorId);
    if (!party || party.type === "customer" || party.isWalkIn) return null;
    const purchases = await ctx.db
      .query("purchases")
      .withIndex("by_vendor", (q) => q.eq("vendorId", args.vendorId))
      .collect();
    const returns = await ctx.db
      .query("purchaseReturns")
      .withIndex("by_vendor", (q) => q.eq("vendorId", args.vendorId))
      .collect();
    const owed = purchases.reduce((sum, purchase) => sum + (purchase.total - purchase.amountPaid), 0);
    const returned = returnCredit("vendor", returns);
    return {
      name: party.name,
      balance: roundMoney((party.vendorOpeningBalance ?? 0) + owed - returned),
    };
  },
});

export const create = mutation({
  args: purchaseFields,
  handler: async (ctx, args) => {
    const vendor = await vendorOrThrow(ctx, args.vendorId);
    const number = await billNumber(ctx, args.number);
    const date = readDate(args.date);
    const purchaseId = await ctx.db.insert("purchases", {
      number,
      vendorId: vendor._id,
      date,
      status: "unpaid",
      orderStatus: args.orderStatus,
      stockReceived: true,
      total: 0,
      amountPaid: 0,
      billingAddress: args.billingAddress.trim() || undefined,
      supplierMessage: args.supplierMessage.trim() || undefined,
      memo: args.memo.trim() || undefined,
    });
    const total = await writeLines(ctx, purchaseId, date, args.lines, false, true);
    const paid = readPayNow(args.payNow, total);
    await payWithOrder(ctx, purchaseId, vendor._id, date, paid, readPayMethod(args));
    const status = paymentStatus(total, paid);
    await ctx.db.patch(purchaseId, { total, amountPaid: paid, status, orderStatus: orderStatusFor(status) });
    return purchaseId;
  },
});

export const update = mutation({
  args: { id: v.id("purchases"), ...purchaseFields },
  handler: async (ctx, args) => {
    const purchase = await ctx.db.get(args.id);
    if (!purchase) throw new Error("That purchase order is no longer on the list.");
    const vendor = await vendorOrThrow(ctx, args.vendorId);
    const number = await billNumber(ctx, args.number, purchase._id);
    const date = readDate(args.date);
    const wasReceived = stockIsIn(purchase);
    const total = await writeLines(
      ctx,
      purchase._id,
      date,
      args.lines,
      wasReceived,
      true,
    );
    const paid = readPayNow(args.payNow, Math.max(0, roundMoney(total - purchase.amountPaid)));
    await payWithOrder(ctx, purchase._id, vendor._id, date, paid, readPayMethod(args));
    const amountPaid = roundMoney(purchase.amountPaid + paid);
    await ctx.db.patch(purchase._id, {
      number,
      vendorId: vendor._id,
      date,
      orderStatus: orderStatusFor(paymentStatus(total, amountPaid)),
      stockReceived: true,
      total,
      amountPaid,
      status: paymentStatus(total, amountPaid),
      billingAddress: args.billingAddress.trim() || undefined,
      supplierMessage: args.supplierMessage.trim() || undefined,
      memo: args.memo.trim() || undefined,
    });
  },
});

export const remove = mutation({
  args: { id: v.id("purchases") },
  handler: async (ctx, args) => {
    const purchase = await ctx.db.get(args.id);
    if (!purchase) return;
    const returns = await ctx.db.query("purchaseReturns").collect();
    if (returns.some((row) => row.purchaseId === purchase._id)) {
      throw new Error("Delete the purchase return for this bill first.");
    }
    if (stockIsIn(purchase)) await reverseReceipt(ctx, purchase._id);
    const lines = await ctx.db
      .query("purchaseLines")
      .withIndex("by_purchase", (q) => q.eq("purchaseId", purchase._id))
      .collect();
    for (const line of lines) await ctx.db.delete(line._id);
    const payments = await ctx.db.query("payments").collect();
    for (const payment of payments) {
      if (payment.purchaseId === purchase._id) await ctx.db.delete(payment._id);
    }
    await ctx.db.delete(purchase._id);
  },
});
