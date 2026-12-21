import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { bankOptions as listBankOptions, readBankAmount, resolveBankAccount, splitAcross } from "./bankKeys";
import { returnCredit } from "./partyBalance";

const lineArg = v.object({
  productId: v.id("products"),
  qty: v.number(),
  rate: v.number(),
  description: v.string(),
  discount: v.number(),
});

const paymentMethod = v.union(v.literal("cash"), v.literal("bank"), v.literal("transfer"));
const priceList = v.union(v.literal("retail"), v.literal("wholesale"));
const discountMode = v.union(v.literal("pkr"), v.literal("percent"));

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

function readDate(value: number) {
  if (!Number.isFinite(value)) throw new Error("Choose a date.");
  return value;
}

function statusFor(total: number, paid: number) {
  const due = Math.round((total - paid) * 100) / 100;
  if (due <= 0) return "paid" as const;
  if (paid > 0) return "partial" as const;
  return "unpaid" as const;
}

function itemLabel(names: string[]) {
  if (names.length === 0) return "—";
  if (names.length === 1) return names[0] ?? "—";
  return `${names[0]} +${names.length - 1}`;
}

async function nextNumber(ctx: MutationCtx, prefix: "INV" | "PMT") {
  const rows =
    prefix === "INV"
      ? await ctx.db.query("invoices").collect()
      : await ctx.db.query("payments").collect();
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const row of rows) {
    const number = row.number;
    if (!number) continue;
    const match = pattern.exec(number);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

async function customerOrThrow(ctx: MutationCtx, id: Id<"parties">) {
  const party = await ctx.db.get(id);
  if (!party || party.type === "vendor") throw new Error("Choose a customer.");
  return party;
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

async function restoreInvoiceStock(ctx: MutationCtx, invoiceId: Id<"invoices">) {
  const lines = await ctx.db
    .query("invoiceLines")
    .withIndex("by_invoice", (q) => q.eq("invoiceId", invoiceId))
    .collect();
  for (const line of lines) {
    const product = await ctx.db.get(line.productId);
    if (product) {
      await ctx.db.patch(product._id, { qtyOnHand: roundQty(product.qtyOnHand + line.qty) });
    }
    await deleteMovements(ctx, line.productId, invoiceId);
    await ctx.db.delete(line._id);
  }
}

function billTotal(
  subtotal: number,
  otherCharges: number,
  discount: number,
  mode: "pkr" | "percent",
) {
  const charges = money(otherCharges);
  let off = 0;
  if (mode === "percent") {
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
      throw new Error("Percent discount must be between 0 and 100.");
    }
    off = Math.round(subtotal * (discount / 100) * 100) / 100;
  } else {
    off = money(discount);
  }
  const total = Math.round((subtotal + charges - off) * 100) / 100;
  if (total < -0.001) throw new Error("Discount is larger than the bill.");
  return Math.max(0, total);
}

async function walkInCustomer(ctx: MutationCtx) {
  const parties = await ctx.db.query("parties").collect();
  const existing = parties.find((party) => party.isWalkIn);
  if (existing) return existing;
  let max = 0;
  for (const party of parties) {
    const match = /^P-(\d+)$/.exec(party.code);
    if (match) max = Math.max(max, Number(match[1]));
  }
  const id = await ctx.db.insert("parties", {
    code: `P-${String(max + 1).padStart(4, "0")}`,
    name: "Walk-in customer",
    type: "customer",
    openingBalance: 0,
    isWalkIn: true,
    isActive: true,
  });
  const created = await ctx.db.get(id);
  if (!created) throw new Error("Could not add the walk-in customer.");
  return created;
}

async function invoiceNumber(ctx: MutationCtx, number: string, exceptId?: Id<"invoices">) {
  const trimmed = number.trim();
  if (!trimmed) throw new Error("Enter an invoice number.");
  const invoices = await ctx.db.query("invoices").collect();
  const taken = invoices.some(
    (invoice) => invoice._id !== exceptId && invoice.number.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken) throw new Error("Another invoice already uses this number.");
  return trimmed;
}

async function sellLines(
  ctx: MutationCtx,
  invoiceId: Id<"invoices">,
  date: number,
  lines: {
    productId: Id<"products">;
    qty: number;
    rate: number;
    description: string;
    discount: number;
  }[],
) {
  if (lines.length === 0) throw new Error("Add at least one product.");
  if (lines.length > 100) throw new Error("An invoice can have up to 100 products.");
  const seen = new Set<string>();
  let total = 0;
  for (const line of lines) {
    if (seen.has(line.productId)) throw new Error("Each product can only be added once.");
    seen.add(line.productId);
    const product = await ctx.db.get(line.productId);
    if (!product) throw new Error("A product is no longer on the list.");
    const qty = quantity(line.qty);
    if (product.qtyOnHand + 0.0005 < qty) {
      throw new Error(`${product.name} only has ${product.qtyOnHand} in stock.`);
    }
    const rate = money(line.rate);
    const gross = Math.round(qty * rate * 100) / 100;
    const discount = money(line.discount);
    if (discount - gross > 0.001) throw new Error(`${product.name} discount is larger than the line.`);
    const lineTotal = Math.round((gross - discount) * 100) / 100;
    const description = line.description.trim();
    await ctx.db.patch(product._id, { qtyOnHand: roundQty(product.qtyOnHand - qty) });
    await ctx.db.insert("invoiceLines", {
      invoiceId,
      productId: product._id,
      qty,
      rate,
      unitCost: product.averageCost,
      lineTotal,
      discount,
      description: description || undefined,
    });
    await ctx.db.insert("stockMovements", {
      productId: product._id,
      date,
      qtyDelta: -qty,
      unitCost: product.averageCost,
      reason: "sale",
      sourceId: invoiceId,
    });
    total = Math.round((total + lineTotal) * 100) / 100;
  }
  return total;
}

async function assertCanChange(ctx: MutationCtx, invoiceId: Id<"invoices">) {
  const invoice = await ctx.db.get(invoiceId);
  if (!invoice) throw new Error("That invoice is no longer on the list.");
  const lines = await ctx.db
    .query("invoiceLines")
    .withIndex("by_invoice", (q) => q.eq("invoiceId", invoiceId))
    .collect();
  const productIds = new Set(lines.map((line) => line.productId));
  const returns = await ctx.db
    .query("salesReturns")
    .withIndex("by_customer", (q) => q.eq("customerId", invoice.customerId))
    .collect();
  for (const row of returns) {
    if (row.invoiceId === invoiceId) {
      throw new Error("This invoice has a sales return, so it stays on the list.");
    }
    const returnLines = await ctx.db
      .query("salesReturnLines")
      .withIndex("by_return", (q) => q.eq("salesReturnId", row._id))
      .collect();
    if (returnLines.some((line) => productIds.has(line.productId))) {
      throw new Error("A return includes a product from this invoice, so it stays on the list.");
    }
  }
  return invoice;
}

export const bankOptions = query({
  args: {},
  handler: async (ctx) => await listBankOptions(ctx),
});

export const ledger = query({
  args: {},
  handler: async (ctx) => {
    const [invoices, payments, returns, parties, products, invoiceLines, returnLines] =
      await Promise.all([
        ctx.db.query("invoices").collect(),
        ctx.db.query("payments").collect(),
        ctx.db.query("salesReturns").collect(),
        ctx.db.query("parties").collect(),
        ctx.db.query("products").collect(),
        ctx.db.query("invoiceLines").collect(),
        ctx.db.query("salesReturnLines").collect(),
      ]);
    const partyName = new Map(parties.map((party) => [party._id, party.name]));
    const productName = new Map(products.map((product) => [product._id, product]));
    const invoiceNumber = new Map(invoices.map((invoice) => [invoice._id, invoice.number]));

    const linesFor = <T extends { invoiceId?: Id<"invoices">; salesReturnId?: Id<"salesReturns"> }>(
      rows: T[],
      id: string,
      key: "invoiceId" | "salesReturnId",
    ) => rows.filter((row) => row[key] === id);

    function detail(
      rows: { productId: Id<"products">; qty: number; rate: number; lineTotal: number; reason?: string }[],
    ) {
      return rows.map((row) => {
        const product = productName.get(row.productId);
        return {
          name: product?.name ?? "Removed product",
          sku: product?.sku ?? "",
          qty: row.qty,
          rate: row.rate,
          lineTotal: row.lineTotal,
          reason: row.reason ?? "",
        };
      });
    }

    const incoming = payments.filter((payment) => payment.direction === "in" && payment.note !== "POS sale");
    const rows = [
      ...invoices.map((invoice) => {
        const lines = detail(linesFor(invoiceLines, invoice._id, "invoiceId"));
        return {
          id: invoice._id as string,
          kind: "invoice" as const,
          number: invoice.number,
          date: invoice.date,
          createdAt: invoice._creationTime ?? 0,
          source: invoice.source,
          priceList: invoice.priceList ?? ("retail" as const),
          customerName: partyName.get(invoice.customerId) ?? "Unknown",
          items: itemLabel(lines.map((line) => line.name)),
          amount: invoice.total,
          status: invoice.status === "paid" ? ("paid" as const) : ("unpaid" as const),
          due: Math.max(0, Math.round((invoice.total - invoice.amountPaid) * 100) / 100),
          lines,
          refundMethod: "",
          notes: "",
          invoiceNumber: "",
          note: "",
        };
      }),
      ...incoming.map((payment) => ({
          id: payment._id as string,
          kind: "payment" as const,
          number: payment.number ?? "Payment",
          date: payment.date,
          createdAt: payment._creationTime ?? 0,
        source: undefined,
        priceList: undefined,
          customerName: partyName.get(payment.partyId) ?? "Unknown",
          items: "—",
          amount: payment.amount,
          status: "paid" as const,
          due: 0,
          lines: [],
          refundMethod: "",
          notes: "",
          invoiceNumber: payment.invoiceId ? (invoiceNumber.get(payment.invoiceId) ?? "") : "",
          note: payment.note ?? "",
        })),
      ...returns.map((row) => {
        const lines = detail(linesFor(returnLines, row._id, "salesReturnId"));
        return {
          id: row._id as string,
          kind: "return" as const,
          number: row.number,
          date: row.date,
          createdAt: row._creationTime ?? 0,
          source: undefined,
          priceList: undefined,
          customerName: partyName.get(row.customerId) ?? "Unknown",
          items: itemLabel(lines.map((line) => line.name)),
          amount: row.total,
          status: "none" as const,
          due: 0,
          lines,
          refundMethod: row.refundMethod ?? "",
          notes: row.notes ?? "",
          invoiceNumber: row.invoiceId ? (invoiceNumber.get(row.invoiceId) ?? "") : "",
          note: "",
        };
      }),
    ].sort((a, b) => (b.createdAt || b.date) - (a.createdAt || a.date) || b.date - a.date);

    const itemsSold = invoiceLines.reduce((sum, line) => sum + line.qty, 0);
    return {
      rows,
      summary: {
        invoiceCount: invoices.length,
        sales: Math.round(invoices.reduce((sum, invoice) => sum + invoice.total, 0) * 100) / 100,
        payments: Math.round(incoming.reduce((sum, payment) => sum + payment.amount, 0) * 100) / 100,
        returns: Math.round(returns.reduce((sum, row) => sum + row.total, 0) * 100) / 100,
        itemsSold: roundQty(itemsSold),
      },
    };
  },
});

export const get = query({
  args: { id: v.id("invoices") },
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get(args.id);
    if (!invoice) return null;
    const lines = await ctx.db
      .query("invoiceLines")
      .withIndex("by_invoice", (q) => q.eq("invoiceId", invoice._id))
      .collect();
    const detailed = await Promise.all(
      lines.map(async (line) => {
        const product = await ctx.db.get(line.productId);
        return {
          productId: line.productId,
          qty: line.qty,
          rate: line.rate,
          lineTotal: line.lineTotal,
          description: line.description ?? "",
          discount: line.discount ?? 0,
          name: product?.name ?? "Removed product",
          sku: product?.sku ?? "",
        };
      }),
    );
    const customer = await ctx.db.get(invoice.customerId);
    return { ...invoice, customerIsWalkIn: customer?.isWalkIn ?? false, lines: detailed };
  },
});

export const balance = query({
  args: {
    customerId: v.id("parties"),
    exceptInvoiceId: v.optional(v.id("invoices")),
  },
  handler: async (ctx, args) => {
    const party = await ctx.db.get(args.customerId);
    if (!party || party.type === "vendor" || party.isWalkIn) return 0;
    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_customer", (q) => q.eq("customerId", args.customerId))
      .collect();
    const returns = await ctx.db
      .query("salesReturns")
      .withIndex("by_customer", (q) => q.eq("customerId", args.customerId))
      .collect();
    const owed = invoices
      .filter((invoice) => invoice._id !== args.exceptInvoiceId)
      .reduce((sum, invoice) => sum + (invoice.total - invoice.amountPaid), 0);
    const returned = returnCredit("customer", returns);
    return Math.round((party.openingBalance + owed - returned) * 100) / 100;
  },
});

export const suggestNumber = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("invoices").collect();
    let max = 0;
    for (const row of rows) {
      const match = /^INV-(\d+)$/.exec(row.number);
      if (match) max = Math.max(max, Number(match[1]));
    }
    return `INV-${String(max + 1).padStart(4, "0")}`;
  },
});

const invoiceFields = {
  walkIn: v.boolean(),
  customerId: v.optional(v.id("parties")),
  number: v.string(),
  date: v.number(),
  billingAddress: v.string(),
  paymentMethod,
  bankAccount: v.optional(v.string()),
  priceList,
  otherCharges: v.number(),
  discount: v.number(),
  discountMode,
  lines: v.array(lineArg),
};

async function customerForInvoice(ctx: MutationCtx, walkIn: boolean, customerId?: Id<"parties">) {
  if (walkIn) return await walkInCustomer(ctx);
  if (!customerId) throw new Error("Choose a customer.");
  return await customerOrThrow(ctx, customerId);
}

export const create = mutation({
  args: {
    ...invoiceFields,
    source: v.optional(v.union(v.literal("invoice"), v.literal("pos"))),
    cashReceived: v.optional(v.number()),
    notes: v.optional(v.string()),
    invoiceMessage: v.optional(v.string()),
    amountPaid: v.optional(v.number()),
    // Split payment: this much went into bankAccount and the rest of the payment was cash.
    bankPaid: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const customer = await customerForInvoice(ctx, args.walkIn, args.customerId);
    const date = readDate(args.date);
    const number = await invoiceNumber(ctx, args.number);
    const address = args.billingAddress.trim();
    const source = args.source ?? "invoice";
    const cashReceived = args.cashReceived === undefined ? undefined : money(args.cashReceived);
    const bankPaid = args.bankPaid === undefined || money(args.bankPaid) === 0 ? undefined : money(args.bankPaid);
    if (bankPaid !== undefined && args.paymentMethod !== "cash") {
      throw new Error("A split payment is saved as cash plus a bank amount.");
    }
    // A key sent by the shop computer is kept as it is: its bank accounts are not stored here.
    const bankAccount =
      bankPaid !== undefined
        ? (args.bankAccount ?? (await resolveBankAccount(ctx, "bank", undefined)))
        : args.paymentMethod === "cash"
          ? undefined
          : (args.bankAccount ?? (await resolveBankAccount(ctx, args.paymentMethod, undefined)));
    // With no bank account, the bank part of a split stays unassigned bank money.
    const invoiceId = await ctx.db.insert("invoices", {
      number,
      customerId: customer._id,
      date,
      source,
      status: "unpaid",
      total: 0,
      amountPaid: 0,
      billingAddress: address || undefined,
      paymentMethod: args.paymentMethod,
      bankAccount,
      priceList: args.priceList,
      otherCharges: money(args.otherCharges),
      discount: args.discountMode === "percent" ? args.discount : money(args.discount),
      discountMode: args.discountMode,
      cashReceived,
      bankPaid,
      notes: args.notes?.trim() || undefined,
      invoiceMessage: args.invoiceMessage?.trim() || undefined,
    });
    const subtotal = await sellLines(ctx, invoiceId, date, args.lines);
    const total = billTotal(subtotal, args.otherCharges, args.discount, args.discountMode);
    const bank = bankPaid ?? 0;
    if (bank - total > 0.001) throw new Error("Bank amount is more than this bill.");
    if (source === "pos") {
      // POS: cash received below what is left after the bank amount leaves the rest owing on the invoice.
      const rest = Math.round((total - bank) * 100) / 100;
      const cash = cashReceived === undefined ? rest : Math.min(rest, cashReceived);
      const paid = Math.round((bank + cash) * 100) / 100;
      await ctx.db.patch(invoiceId, { total, amountPaid: paid, status: paid + 0.001 < total ? "unpaid" : "paid" });
    } else {
      const paid = args.amountPaid === undefined ? 0 : money(args.amountPaid);
      if (paid - total > 0.001) throw new Error("Paid amount is more than this bill.");
      if (bank - paid > 0.001) throw new Error("Bank amount is more than the paid amount.");
      await ctx.db.patch(invoiceId, { total, amountPaid: paid, status: statusFor(total, paid) });
      if (bankPaid !== undefined) {
        // Split: one payment per channel so the Cash and Bank books each get their part.
        await ctx.db.insert("payments", {
          number: await nextNumber(ctx, "PMT"),
          partyId: customer._id,
          direction: "in",
          amount: bank,
          date,
          invoiceId,
          method: "bank",
          note: "Invoice payment (bank)",
        });
        const cash = Math.round((paid - bank) * 100) / 100;
        if (cash > 0) {
          await ctx.db.insert("payments", {
            number: await nextNumber(ctx, "PMT"),
            partyId: customer._id,
            direction: "in",
            amount: cash,
            date,
            invoiceId,
            method: "cash",
            note: "Invoice payment (cash)",
          });
        }
      } else if (paid > 0) {
        await ctx.db.insert("payments", {
          number: await nextNumber(ctx, "PMT"),
          partyId: customer._id,
          direction: "in",
          amount: paid,
          date,
          invoiceId,
          note: "Invoice payment",
        });
      }
    }
    return invoiceId;
  },
});

export const update = mutation({
  args: {
    id: v.id("invoices"),
    ...invoiceFields,
    notes: v.optional(v.string()),
    invoiceMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const invoice = await assertCanChange(ctx, args.id);
    const customer = await customerForInvoice(ctx, args.walkIn, args.customerId);
    const date = readDate(args.date);
    const number = await invoiceNumber(ctx, args.number, invoice._id);
    const address = args.billingAddress.trim();
    // A split payment keeps its bank account: the amounts paid can't be changed here.
    const split = (invoice.bankPaid ?? 0) > 0;
    const bankAccount = split
      ? (args.bankAccount ?? invoice.bankAccount)
      : args.paymentMethod === "cash"
        ? undefined
        : (args.bankAccount ??
          (await resolveBankAccount(ctx, args.paymentMethod, undefined, invoice.bankAccount)) ??
          invoice.bankAccount);
    await restoreInvoiceStock(ctx, invoice._id);
    const subtotal = await sellLines(ctx, invoice._id, date, args.lines);
    const total = billTotal(subtotal, args.otherCharges, args.discount, args.discountMode);
    if (invoice.amountPaid - total > 0.001) {
      throw new Error("Payments on this invoice are more than the new total.");
    }
    await ctx.db.patch(invoice._id, {
      number,
      customerId: customer._id,
      date,
      total,
      status: statusFor(total, invoice.amountPaid),
      billingAddress: address || undefined,
      paymentMethod: split ? "cash" : args.paymentMethod,
      bankAccount,
      priceList: args.priceList,
      otherCharges: money(args.otherCharges),
      discount: args.discountMode === "percent" ? args.discount : money(args.discount),
      discountMode: args.discountMode,
      notes: args.notes?.trim() || undefined,
      invoiceMessage: args.invoiceMessage?.trim() || undefined,
    });
  },
});

export const markPaid = mutation({
  args: {
    id: v.id("invoices"),
    method: v.optional(paymentMethod),
    bankName: v.optional(v.string()),
    // Split (cash + bank): with method "cash", the part paid into bankName.
    bankAmount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get(args.id);
    if (!invoice) throw new Error("That invoice is no longer on the list.");
    const remaining = Math.round((invoice.total - invoice.amountPaid) * 100) / 100;
    if (invoice.status === "paid" || remaining <= 0) {
      throw new Error("This invoice is already paid.");
    }
    const pay = async (amount: number, method: typeof args.method, bankName: string | undefined) => {
      if (!(amount > 0)) return;
      await ctx.db.insert("payments", {
        number: await nextNumber(ctx, "PMT"),
        partyId: invoice.customerId,
        direction: "in",
        amount,
        date: Date.now(),
        invoiceId: invoice._id,
        note: "Marked as paid",
        method,
        bankName,
      });
    };
    // Split (cash + bank): the bank part into the named bank, the rest in cash.
    const bank = readBankAmount(args.method ?? "", args.bankAmount, remaining);
    if (bank > 0) {
      await pay(bank, "bank", args.bankName?.trim() || undefined);
      await pay(Math.round((remaining - bank) * 100) / 100, "cash", undefined);
    } else {
      await pay(
        remaining,
        args.method,
        args.method && args.method !== "cash" ? args.bankName?.trim() || undefined : undefined,
      );
    }
    await ctx.db.patch(invoice._id, { status: "paid", amountPaid: invoice.total });
  },
});

export const remove = mutation({
  args: { id: v.id("invoices") },
  handler: async (ctx, args) => {
    const invoice = await assertCanChange(ctx, args.id);
    await restoreInvoiceStock(ctx, invoice._id);
    const payments = await ctx.db.query("payments").collect();
    for (const payment of payments) {
      if (payment.invoiceId === invoice._id) await ctx.db.delete(payment._id);
    }
    await ctx.db.delete(invoice._id);
  },
});

export const removePayment = mutation({
  args: { id: v.id("payments") },
  handler: async (ctx, args) => {
    const payment = await ctx.db.get(args.id);
    if (!payment) return;
    if (payment.invoiceId) {
      const invoice = await ctx.db.get(payment.invoiceId);
      if (invoice) {
        const amountPaid = Math.max(0, Math.round((invoice.amountPaid - payment.amount) * 100) / 100);
        await ctx.db.patch(invoice._id, {
          amountPaid,
          status: statusFor(invoice.total, amountPaid),
        });
      }
    }
    await ctx.db.delete(payment._id);
  },
});

// A customer's unpaid invoices, oldest first, for taking a receipt against them.
export const openInvoices = query({
  args: { customerId: v.id("parties") },
  handler: async (ctx, args) => {
    const party = await ctx.db.get(args.customerId);
    if (!party || party.type === "vendor" || party.isWalkIn) return null;
    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_customer", (q) => q.eq("customerId", args.customerId))
      .collect();
    const returns = await ctx.db
      .query("salesReturns")
      .withIndex("by_customer", (q) => q.eq("customerId", args.customerId))
      .collect();
    const owed = invoices.reduce((sum, invoice) => sum + (invoice.total - invoice.amountPaid), 0);
    return {
      name: party.name,
      balance: Math.round((party.openingBalance + owed - returnCredit("customer", returns)) * 100) / 100,
      invoices: invoices
        .map((invoice) => ({
          id: invoice._id,
          number: invoice.number,
          date: invoice.date,
          total: invoice.total,
          open: Math.round((invoice.total - invoice.amountPaid) * 100) / 100,
        }))
        .filter((invoice) => invoice.open > 0.001)
        .sort((a, b) => a.date - b.date || a.number.localeCompare(b.number)),
    };
  },
});

// Money received from a customer, split across their unpaid invoices. Each part is its own payment.
export const receivePayment = mutation({
  args: {
    customerId: v.id("parties"),
    date: v.number(),
    method: paymentMethod,
    bankName: v.string(),
    // Split (cash + bank): with method "cash", the part paid into bankName.
    bankAmount: v.optional(v.number()),
    reference: v.string(),
    note: v.string(),
    lines: v.array(v.object({ invoiceId: v.id("invoices"), amount: v.number() })),
  },
  handler: async (ctx, args) => {
    const customer = await ctx.db.get(args.customerId);
    if (!customer || customer.type === "vendor" || customer.isWalkIn) throw new Error("Choose a customer.");
    const date = readDate(args.date);
    if (args.lines.length === 0) throw new Error("Choose an invoice to receive against.");
    const bankName = args.bankName.trim() || undefined;
    const amounts = args.lines.map((line) => (Number.isFinite(line.amount) ? Math.round(line.amount * 100) / 100 : 0));
    // Split (cash + bank): the bank amount pays the first invoices, the rest is cash.
    const bank = readBankAmount(args.method, args.bankAmount, amounts.reduce((sum, amount) => sum + amount, 0));
    const parts = splitAcross(amounts, bank);
    for (const [index, line] of args.lines.entries()) {
      if (!Number.isFinite(line.amount) || line.amount <= 0) throw new Error("Amount must be more than zero.");
      const amount = money(line.amount);
      const invoice = await ctx.db.get(line.invoiceId);
      if (!invoice || invoice.customerId !== customer._id) throw new Error("That invoice is not for this customer.");
      const open = Math.round((invoice.total - invoice.amountPaid) * 100) / 100;
      if (amount - open > 0.001) throw new Error(`${invoice.number} only has ${open} left to pay.`);
      const amountPaid = Math.round((invoice.amountPaid + amount) * 100) / 100;
      await ctx.db.patch(invoice._id, { amountPaid, status: statusFor(invoice.total, amountPaid) });
      const pay = async (part: number, method: typeof args.method, partBank: string | undefined) => {
        if (!(part > 0)) return;
        await ctx.db.insert("payments", {
          number: await nextNumber(ctx, "PMT"),
          partyId: customer._id,
          direction: "in",
          amount: part,
          date,
          invoiceId: invoice._id,
          note: args.note.trim() || undefined,
          method,
          reference: args.reference.trim() || undefined,
          bankName: partBank,
        });
      };
      if (bank > 0) {
        await pay(parts[index].bank, "bank", bankName);
        await pay(parts[index].cash, "cash", undefined);
      } else {
        await pay(amount, args.method, args.method === "cash" ? undefined : bankName);
      }
    }
    return null;
  },
});
