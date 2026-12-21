import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { bankKey } from "./bankKeys";
import { isRefunded, returnCredit, type LedgerSide } from "./partyBalance";

// A party ledger is worked out from the records the shop already keeps, so it always agrees
// with invoices, bills and balances. Balance is debit minus credit: above zero the party owes the shop (receivable), below zero the shop owes them (payable).
// Keep this file in step with local/engine/partyLedger.mjs.

const side = v.union(v.literal("customer"), v.literal("vendor"));

type RowType = "Sale" | "Rcpt" | "SlRt" | "Pur" | "Pymt" | "PRt" | "Rfnd";
type SourceType = "invoice" | "payment" | "salesReturn" | "purchase" | "purchaseReturn";

type Draft = {
  date: number;
  created: number;
  rank: number;
  type: RowType;
  voucher: string;
  sourceType: SourceType;
  sourceId: string;
  part: string;
  account: string;
  debit: number;
  credit: number;
  narration: string;
};

const CASH = "Cash in Hand";
const UNASSIGNED_BANK = "Bank (unassigned)";
// Notes the app writes by itself; they say nothing the row does not already show.
const autoNotes = new Set([
  "POS sale",
  "Invoice payment",
  "Invoice payment (cash)",
  "Invoice payment (bank)",
  "Marked as paid",
  "Paid with purchase order",
  "Dues payment",
]);
const rank: Record<RowType, number> = { Sale: 1, Pur: 1, Rcpt: 2, Pymt: 2, SlRt: 3, PRt: 3, Rfnd: 4 };

function roundMoney(value: number) {
  return Math.round(Number(value) * 100) / 100;
}

function narrationOf(note: string | undefined) {
  const text = String(note ?? "").trim();
  return text && !autoNotes.has(text) ? text : "";
}

function accountLabel(account: Doc<"bankAccounts">) {
  const title = (account.accountTitle ?? "").trim();
  if (!title || title.toLowerCase() === account.bankName.trim().toLowerCase()) return account.bankName;
  return `${account.bankName} – ${title}`;
}

// The same matching Finance uses: the bank name must equal exactly one account's bank name or title.
function bankByName(accounts: Doc<"bankAccounts">[], bankName: string | undefined) {
  const needle = String(bankName ?? "").trim().toLowerCase();
  if (!needle) return null;
  const matches = accounts.filter((account) => {
    const bank = account.bankName.trim().toLowerCase();
    const title = (account.accountTitle ?? "").trim().toLowerCase();
    return bank === needle || title === needle;
  });
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

function bankByKey(accounts: Doc<"bankAccounts">[], key: string | undefined) {
  if (!key) return null;
  return accounts.find((account) => bankKey(account) === key) ?? null;
}

function splitBank(invoice: Doc<"invoices">) {
  return (invoice.bankPaid ?? 0) > 0 ? Math.min(invoice.total, invoice.bankPaid ?? 0) : 0;
}

function receiptAccount(payment: Doc<"payments">, invoice: Doc<"invoices"> | undefined, accounts: Doc<"bankAccounts">[]) {
  const method = payment.method ?? (invoice ? (splitBank(invoice) > 0 ? "cash" : (invoice.paymentMethod ?? "cash")) : "cash");
  if (method === "cash") return CASH;
  const account = bankByName(accounts, payment.bankName) ?? (invoice ? bankByKey(accounts, invoice.bankAccount) : null);
  return account ? accountLabel(account) : UNASSIGNED_BANK;
}

function paymentAccount(payment: Doc<"payments">, accounts: Doc<"bankAccounts">[]) {
  if ((payment.method ?? "cash") === "cash") return CASH;
  const account = bankByName(accounts, payment.bankName);
  return account ? accountLabel(account) : UNASSIGNED_BANK;
}

function refundAccount(refundMethod: string | undefined, bankName: string | undefined, accounts: Doc<"bankAccounts">[]) {
  if (refundMethod === "cash") return CASH;
  const account = bankByName(accounts, bankName);
  return account ? accountLabel(account) : UNASSIGNED_BANK;
}

function draft(fields: Omit<Draft, "rank" | "debit" | "credit"> & { debit?: number; credit?: number }): Draft {
  return {
    ...fields,
    rank: rank[fields.type],
    debit: roundMoney(fields.debit ?? 0),
    credit: roundMoney(fields.credit ?? 0),
  };
}

function customerRows(
  invoices: Doc<"invoices">[],
  payments: Doc<"payments">[],
  returns: Doc<"salesReturns">[],
  accounts: Doc<"bankAccounts">[],
  partyId: Id<"parties">,
) {
  const rows: Draft[] = [];
  const invoicesById = new Map(invoices.map((invoice) => [invoice._id as string, invoice]));
  const linked = new Map<string, number>();
  for (const invoice of invoices) {
    rows.push(
      draft({
        date: invoice.date,
        created: invoice._creationTime,
        type: "Sale",
        voucher: invoice.number,
        sourceType: "invoice",
        sourceId: invoice._id,
        part: "",
        account: "Sales",
        debit: invoice.total,
        narration: (invoice.notes ?? "").trim(),
      }),
    );
  }
  for (const payment of payments) {
    if (payment.direction !== "in" || payment.note === "POS sale") continue;
    // A payment on an invoice follows the invoice, even if the invoice moved to another customer.
    const invoice = payment.invoiceId ? invoicesById.get(payment.invoiceId) : undefined;
    if (payment.invoiceId ? !invoice : payment.partyId !== partyId) continue;
    if (invoice) linked.set(invoice._id, (linked.get(invoice._id) ?? 0) + payment.amount);
    rows.push(
      draft({
        date: payment.date,
        created: payment._creationTime,
        type: "Rcpt",
        voucher: payment.number ?? "",
        sourceType: "payment",
        sourceId: payment._id,
        part: "",
        account: receiptAccount(payment, invoice, accounts),
        credit: payment.amount,
        narration: [narrationOf(payment.note), invoice ? `Against ${invoice.number}` : ""].filter(Boolean).join(" · "),
      }),
    );
  }
  // Money taken at the sale itself (POS) is kept on the invoice, not as a payment record.
  for (const invoice of invoices) {
    const paidAtSale = roundMoney(invoice.amountPaid - (linked.get(invoice._id) ?? 0));
    if (paidAtSale <= 0.004) continue;
    const bank = splitBank(invoice) > 0 ? Math.min(paidAtSale, splitBank(invoice)) : 0;
    const base = {
      date: invoice.date,
      created: invoice._creationTime,
      type: "Rcpt" as const,
      voucher: invoice.number,
      sourceType: "invoice" as const,
      sourceId: invoice._id,
      narration: "Paid at sale",
    };
    if (bank > 0) {
      const account = bankByKey(accounts, invoice.bankAccount);
      rows.push(draft({ ...base, part: "paid-bank", account: account ? accountLabel(account) : UNASSIGNED_BANK, credit: bank }));
    }
    const rest = roundMoney(paidAtSale - bank);
    if (rest > 0) {
      const method = bank > 0 ? "cash" : (invoice.paymentMethod ?? "cash");
      const account = method === "cash" ? null : bankByKey(accounts, invoice.bankAccount);
      rows.push(
        draft({
          ...base,
          part: "paid",
          account: method === "cash" ? CASH : account ? accountLabel(account) : UNASSIGNED_BANK,
          credit: rest,
        }),
      );
    }
  }
  for (const row of returns) {
    const base = {
      date: row.date,
      created: row._creationTime,
      voucher: row.number,
      sourceType: "salesReturn" as const,
      sourceId: row._id,
    };
    rows.push(draft({ ...base, type: "SlRt", part: "", account: "Sales", credit: row.total, narration: (row.notes ?? "").trim() }));
    if (isRefunded("customer", row.refundMethod)) {
      // Split refund (cash + bank): the bank part through the named account, the rest in cash.
      const bankPart = row.refundMethod === "cash" && (row.bankAmount ?? 0) > 0 ? Math.min(row.total, row.bankAmount ?? 0) : 0;
      if (bankPart > 0) {
        rows.push(
          draft({
            ...base,
            type: "Rfnd",
            part: "refund-bank",
            account: refundAccount("bank", row.bankName, accounts),
            debit: bankPart,
            narration: "Refund paid",
          }),
        );
      }
      const rest = roundMoney(row.total - bankPart);
      if (rest > 0) {
        rows.push(
          draft({
            ...base,
            type: "Rfnd",
            part: "refund",
            account: refundAccount(row.refundMethod, row.bankName, accounts),
            debit: rest,
            narration: "Refund paid",
          }),
        );
      }
    }
  }
  return rows;
}

function vendorRows(
  purchases: Doc<"purchases">[],
  payments: Doc<"payments">[],
  returns: Doc<"purchaseReturns">[],
  accounts: Doc<"bankAccounts">[],
  partyId: Id<"parties">,
) {
  const rows: Draft[] = [];
  const purchasesById = new Map(purchases.map((purchase) => [purchase._id as string, purchase]));
  const linked = new Map<string, number>();
  for (const purchase of purchases) {
    rows.push(
      draft({
        date: purchase.date,
        created: purchase._creationTime,
        type: "Pur",
        voucher: purchase.number,
        sourceType: "purchase",
        sourceId: purchase._id,
        part: "",
        account: "Purchases",
        credit: purchase.total,
        narration: (purchase.memo ?? "").trim(),
      }),
    );
  }
  for (const payment of payments) {
    if (payment.direction !== "out") continue;
    const purchase = payment.purchaseId ? purchasesById.get(payment.purchaseId) : undefined;
    if (payment.purchaseId ? !purchase : payment.partyId !== partyId) continue;
    if (purchase) linked.set(purchase._id, (linked.get(purchase._id) ?? 0) + payment.amount);
    const reference = (payment.reference ?? "").trim();
    rows.push(
      draft({
        date: payment.date,
        created: payment._creationTime,
        type: "Pymt",
        voucher: payment.number ?? "",
        sourceType: "payment",
        sourceId: payment._id,
        part: "",
        account: paymentAccount(payment, accounts),
        debit: payment.amount,
        narration: [narrationOf(payment.note), purchase ? `Against ${purchase.number}` : "", reference ? `Ref: ${reference}` : ""]
          .filter(Boolean)
          .join(" · "),
      }),
    );
  }
  // Older bills may show money paid with no payment record behind it.
  for (const purchase of purchases) {
    const paidWithBill = roundMoney(purchase.amountPaid - (linked.get(purchase._id) ?? 0));
    if (paidWithBill <= 0.004) continue;
    rows.push(
      draft({
        date: purchase.date,
        created: purchase._creationTime,
        type: "Pymt",
        voucher: purchase.number,
        sourceType: "purchase",
        sourceId: purchase._id,
        part: "paid",
        account: CASH,
        debit: paidWithBill,
        narration: "Paid with bill",
      }),
    );
  }
  for (const row of returns) {
    const base = {
      date: row.date,
      created: row._creationTime,
      voucher: row.number,
      sourceType: "purchaseReturn" as const,
      sourceId: row._id,
    };
    rows.push(draft({ ...base, type: "PRt", part: "", account: "Purchases", debit: row.total, narration: (row.notes ?? "").trim() }));
    if (isRefunded("vendor", row.refundMethod)) {
      // Split refund (cash + bank): the bank part through the named account, the rest in cash.
      const bankPart = row.refundMethod === "cash" && (row.bankAmount ?? 0) > 0 ? Math.min(row.total, row.bankAmount ?? 0) : 0;
      if (bankPart > 0) {
        rows.push(
          draft({
            ...base,
            type: "Rfnd",
            part: "refund-bank",
            account: refundAccount("bank", row.bankName, accounts),
            credit: bankPart,
            narration: "Refund received",
          }),
        );
      }
      const rest = roundMoney(row.total - bankPart);
      if (rest > 0) {
        rows.push(
          draft({
            ...base,
            type: "Rfnd",
            part: "refund",
            account: refundAccount(row.refundMethod, row.bankName, accounts),
            credit: rest,
            narration: "Refund received",
          }),
        );
      }
    }
  }
  return rows;
}

function markKey(sourceType: string, sourceId: string, part: string) {
  return `${sourceType}:${sourceId}:${part}`;
}

// Opening balance of the party record, signed so receivable is positive.
function partyOpening(party: Doc<"parties">, ledgerSide: LedgerSide) {
  if (ledgerSide === "customer") return party.openingBalance;
  return -(party.vendorOpeningBalance ?? 0);
}

function assertSide(party: Doc<"parties"> | null, ledgerSide: LedgerSide): Doc<"parties"> {
  if (!party) throw new Error("That party is no longer on the list.");
  if (party.isWalkIn) throw new Error("The walk-in customer has no ledger.");
  if (ledgerSide === "customer" && party.type === "vendor") throw new Error("This party is not a customer.");
  if (ledgerSide === "vendor" && party.type === "customer") throw new Error("This party is not a vendor.");
  return party;
}

async function loadRows(ctx: QueryCtx, party: Doc<"parties">, ledgerSide: LedgerSide) {
  const [payments, accounts] = await Promise.all([
    ctx.db.query("payments").collect(),
    ctx.db.query("bankAccounts").collect(),
  ]);
  if (ledgerSide === "customer") {
    const [invoices, returns] = await Promise.all([
      ctx.db.query("invoices").withIndex("by_customer", (q) => q.eq("customerId", party._id)).collect(),
      ctx.db.query("salesReturns").withIndex("by_customer", (q) => q.eq("customerId", party._id)).collect(),
    ]);
    return customerRows(invoices, payments, returns, accounts, party._id);
  }
  const [purchases, returns] = await Promise.all([
    ctx.db.query("purchases").withIndex("by_vendor", (q) => q.eq("vendorId", party._id)).collect(),
    ctx.db.query("purchaseReturns").withIndex("by_vendor", (q) => q.eq("vendorId", party._id)).collect(),
  ]);
  return vendorRows(purchases, payments, returns, accounts, party._id);
}

export const statement = query({
  args: {
    partyId: v.id("parties"),
    side,
    from: v.number(),
    to: v.number(),
  },
  handler: async (ctx, args) => {
    const party = assertSide(await ctx.db.get(args.partyId), args.side);
    const drafts = await loadRows(ctx, party, args.side);
    drafts.sort(
      (a, b) =>
        a.date - b.date ||
        a.created - b.created ||
        a.rank - b.rank ||
        markKey(a.sourceType, a.sourceId, a.part).localeCompare(markKey(b.sourceType, b.sourceId, b.part)),
    );

    let balance = roundMoney(partyOpening(party, args.side));
    let openingBalance = balance;
    let debit = 0;
    let credit = 0;
    const rows = [];
    for (const row of drafts) {
      if (row.date >= args.to) break;
      balance = roundMoney(balance + row.debit - row.credit);
      if (row.date < args.from) {
        openingBalance = balance;
        continue;
      }
      debit += row.debit;
      credit += row.credit;
      rows.push({
        key: markKey(row.sourceType, row.sourceId, row.part),
        date: row.date,
        type: row.type,
        voucher: row.voucher,
        sourceType: row.sourceType,
        sourceId: row.sourceId,
        part: row.part,
        account: row.account,
        debit: row.debit,
        credit: row.credit,
        balance,
        narration: row.narration,
      });
    }
    return {
      party: {
        id: party._id,
        name: party.name,
        code: party.code,
        type: party.type,
        phone: party.phone ?? "",
        address: party.address ?? "",
        // The opening balance saved on the party for this side (receivable positive).
        opening: roundMoney(partyOpening(party, args.side)),
      },
      side: args.side,
      from: args.from,
      to: args.to,
      openingBalance,
      rows,
      totals: { debit: roundMoney(debit), credit: roundMoney(credit) },
      closingBalance: rows.length > 0 ? balance : openingBalance,
    };
  },
});

// Parties for the ledger picker, with their balance for all dates (receivable positive).
export const parties = query({
  args: { side },
  handler: async (ctx, args) => {
    const [all, invoices, purchases, salesReturns, purchaseReturns] = await Promise.all([
      ctx.db.query("parties").collect(),
      ctx.db.query("invoices").collect(),
      ctx.db.query("purchases").collect(),
      ctx.db.query("salesReturns").collect(),
      ctx.db.query("purchaseReturns").collect(),
    ]);
    const open = new Map<string, number>();
    const add = (id: string, amount: number) => open.set(id, (open.get(id) ?? 0) + amount);
    if (args.side === "customer") {
      for (const invoice of invoices) add(invoice.customerId, invoice.total - invoice.amountPaid);
      for (const row of salesReturns) add(row.customerId, -returnCredit("customer", [row]));
    } else {
      for (const purchase of purchases) add(purchase.vendorId, -(purchase.total - purchase.amountPaid));
      for (const row of purchaseReturns) add(row.vendorId, returnCredit("vendor", [row]));
    }
    return all
      .filter((party) => !party.isWalkIn)
      .filter((party) => (args.side === "customer" ? party.type !== "vendor" : party.type !== "customer"))
      .map((party) => ({
        id: party._id,
        name: party.name,
        code: party.code,
        type: party.type,
        phone: party.phone ?? "",
        isActive: party.isActive,
        balance: roundMoney(partyOpening(party, args.side) + (open.get(party._id) ?? 0)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

// Opening balance for one side of a party: what was owed before the party's first record here.
// "receivable" means the party owed the shop; "payable" means the shop owed the party.
export const setOpeningBalance = mutation({
  args: {
    partyId: v.id("parties"),
    side,
    amount: v.number(),
    direction: v.union(v.literal("receivable"), v.literal("payable")),
  },
  handler: async (ctx, args) => {
    const party = assertSide(await ctx.db.get(args.partyId), args.side);
    if (!Number.isFinite(args.amount) || args.amount < 0) throw new Error("Amount must be zero or more.");
    const amount = roundMoney(args.amount);
    if (args.side === "customer") {
      await ctx.db.patch(party._id, { openingBalance: args.direction === "receivable" ? amount : -amount });
    } else {
      await ctx.db.patch(party._id, { vendorOpeningBalance: args.direction === "payable" ? amount : -amount });
    }
    return null;
  },
});
