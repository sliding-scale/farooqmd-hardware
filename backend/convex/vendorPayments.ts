import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { readBankAmount, splitAcross } from "./bankKeys";
import { returnCredit } from "./partyBalance";

const method = v.union(v.literal("cash"), v.literal("bank"), v.literal("transfer"));
const clearanceStatus = v.union(v.literal("cleared"), v.literal("not_cleared"));

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function money(value: number) {
  if (!Number.isFinite(value) || value <= 0) throw new Error("Amount must be more than zero.");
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
  if (due <= 0.001) return "paid" as const;
  if (paid > 0) return "partial" as const;
  return "unpaid" as const;
}

async function nextNumber(ctx: MutationCtx) {
  const rows = await ctx.db.query("payments").collect();
  let max = 0;
  for (const row of rows) {
    const match = /^PMT-(\d+)$/.exec(row.number ?? "");
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `PMT-${String(max + 1).padStart(4, "0")}`;
}

async function vendorOrThrow(ctx: MutationCtx, id: Id<"parties">) {
  const party = await ctx.db.get(id);
  if (!party || party.type === "customer" || party.isWalkIn) throw new Error("Choose a vendor.");
  return party;
}

export const openBills = query({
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
    const bills = purchases
      .map((purchase) => ({
        id: purchase._id,
        number: purchase.number,
        date: purchase.date,
        total: purchase.total,
        open: roundMoney(purchase.total - purchase.amountPaid),
      }))
      .filter((bill) => bill.open > 0.001)
      .sort((a, b) => a.date - b.date || a.number.localeCompare(b.number));
    const owed = purchases.reduce((sum, purchase) => sum + (purchase.total - purchase.amountPaid), 0);
    const returned = returnCredit("vendor", returns);
    return {
      name: party.name,
      balance: roundMoney((party.vendorOpeningBalance ?? 0) + owed - returned),
      bills,
    };
  },
});

export const transactions = query({
  args: {},
  handler: async (ctx) => {
    const payments = await ctx.db.query("payments").collect();
    const purchases = await ctx.db.query("purchases").collect();
    const parties = await ctx.db.query("parties").collect();
    const purchaseById = new Map(purchases.map((purchase) => [purchase._id, purchase]));
    const partyById = new Map(parties.map((party) => [party._id, party]));
    const rows = payments
      .filter((payment) => payment.direction === "out")
      .map((payment) => {
        const purchase = payment.purchaseId ? purchaseById.get(payment.purchaseId) : undefined;
        const party = partyById.get(payment.partyId);
        return {
          id: payment._id,
          number: payment.number ?? "",
          date: payment.date,
          vendorId: payment.partyId,
          vendorName: party?.name ?? "Vendor",
          billNumber: purchase?.number ?? "",
          billTotal: purchase ? purchase.total : null,
          billOpen: purchase ? Math.max(0, roundMoney(purchase.total - purchase.amountPaid)) : null,
          method: payment.method ?? "cash",
          reference: payment.reference ?? "",
          bankName: payment.bankName ?? "",
          status: payment.clearanceStatus ?? "cleared",
          amount: payment.amount,
          note: payment.note ?? "",
        };
      })
      .sort((a, b) => b.date - a.date || b.number.localeCompare(a.number));
    const openBills = purchases
      .map((purchase) => ({
        date: purchase.date,
        open: roundMoney(purchase.total - purchase.amountPaid),
      }))
      .filter((bill) => bill.open > 0.001);
    const vendors = parties
      .filter((party) => !party.isWalkIn && party.type !== "customer")
      .map((party) => ({ id: party._id, name: party.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { rows, openBills, vendors };
  },
});

export const record = mutation({
  args: {
    vendorId: v.id("parties"),
    date: v.number(),
    method,
    reference: v.string(),
    bankName: v.string(),
    // Split (cash + bank): with method "cash", the part paid by bank from bankName.
    bankAmount: v.optional(v.number()),
    status: clearanceStatus,
    note: v.string(),
    lines: v.array(
      v.object({
        purchaseId: v.id("purchases"),
        amount: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const vendor = await vendorOrThrow(ctx, args.vendorId);
    const date = readDate(args.date);
    if (args.lines.length === 0) throw new Error("Choose a bill to pay.");
    const reference = args.reference.trim();
    const bankName = args.bankName.trim();
    const amounts = args.lines.map((line) => money(line.amount));
    // Split (cash + bank): the bank amount pays the first bills, the rest is cash.
    const bank = readBankAmount(args.method, args.bankAmount, roundMoney(amounts.reduce((sum, amount) => sum + amount, 0)));
    const parts = splitAcross(amounts, bank);
    for (const [index, line] of args.lines.entries()) {
      const amount = money(line.amount);
      const purchase = await ctx.db.get(line.purchaseId);
      if (!purchase || purchase.vendorId !== vendor._id) throw new Error("That bill is not for this vendor.");
      const open = roundMoney(purchase.total - purchase.amountPaid);
      if (amount - open > 0.001) throw new Error(`${purchase.number} only has ${open} left to pay.`);
      const amountPaid = roundMoney(purchase.amountPaid + amount);
      await ctx.db.patch(purchase._id, {
        amountPaid,
        status: paymentStatus(purchase.total, amountPaid),
        orderStatus: orderStatusFor(paymentStatus(purchase.total, amountPaid)),
      });
      const pay = async (part: number, method: typeof args.method, partBank: string | undefined) => {
        if (!(part > 0)) return;
        await ctx.db.insert("payments", {
          number: await nextNumber(ctx),
          partyId: vendor._id,
          direction: "out",
          amount: part,
          date,
          purchaseId: purchase._id,
          note: args.note.trim() || undefined,
          method,
          reference: reference || undefined,
          bankName: partBank,
          clearanceStatus: args.status,
        });
      };
      if (bank > 0) {
        await pay(parts[index].bank, "bank", bankName || undefined);
        await pay(parts[index].cash, "cash", undefined);
      } else {
        await pay(amount, args.method, args.method === "cash" ? undefined : bankName || undefined);
      }
    }
  },
});

export const setStatus = mutation({
  args: { id: v.id("payments"), status: clearanceStatus },
  handler: async (ctx, args) => {
    const payment = await ctx.db.get(args.id);
    if (!payment || payment.direction !== "out") throw new Error("That payment is no longer on the list.");
    await ctx.db.patch(payment._id, { clearanceStatus: args.status });
  },
});

export const remove = mutation({
  args: { id: v.id("payments") },
  handler: async (ctx, args) => {
    const payment = await ctx.db.get(args.id);
    if (!payment || payment.direction !== "out") throw new Error("That payment is no longer on the list.");
    if (payment.purchaseId) {
      const purchase = await ctx.db.get(payment.purchaseId);
      if (purchase) {
        const amountPaid = Math.max(0, roundMoney(purchase.amountPaid - payment.amount));
        await ctx.db.patch(purchase._id, {
          amountPaid,
          status: paymentStatus(purchase.total, amountPaid),
          orderStatus: orderStatusFor(paymentStatus(purchase.total, amountPaid)),
        });
      }
    }
    await ctx.db.delete(payment._id);
  },
});
