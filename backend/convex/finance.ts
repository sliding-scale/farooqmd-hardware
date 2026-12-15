import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";

type LedgerType = "Sale" | "Payment In" | "Payment Out";

type LedgerRow = {
  id: string;
  date: number;
  type: LedgerType;
  description: string;
  amount: number;
};

const direction = v.union(v.literal("in"), v.literal("out"));
const transferKind = v.union(
  v.literal("bank_to_cash"),
  v.literal("cash_to_bank"),
  v.literal("bank_to_bank"),
);

function roundMoney(value: number) {
  return Math.round(Number(value) * 100) / 100;
}

function dayKey(value: number) {
  const date = new Date(value);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function textOr(value: string | undefined, fallback: string) {
  const trimmed = String(value ?? "").trim();
  return trimmed || fallback;
}

function optionalText(value: string | undefined) {
  const trimmed = String(value ?? "").trim();
  return trimmed || undefined;
}

function positiveAmount(value: number) {
  if (!Number.isFinite(value) || value <= 0) throw new Error("Amount must be more than zero.");
  return roundMoney(value);
}

function finiteAmount(value: number, label: string) {
  if (!Number.isFinite(value)) throw new Error(`Enter ${label}.`);
  return roundMoney(value);
}

function requireDate(value: number) {
  if (!Number.isFinite(value)) throw new Error("Choose a date.");
  return value;
}

function defaultAsOf() {
  return new Date(2000, 0, 1, 12, 0, 0, 0).getTime();
}

function cashBook(rows: Doc<"cashBooks">[]) {
  const row = [...rows].sort((a, b) => a._creationTime - b._creationTime)[0];
  return {
    openingAmount: row?.openingAmount ?? 0,
    asOfDate: row?.asOfDate ?? defaultAsOf(),
  };
}

function onOrAfter(date: number, asOf: number) {
  return dayKey(date) >= dayKey(asOf);
}

function entry(id: string, date: number, type: LedgerType, description: string, incoming: boolean, amount: number) {
  return {
    id,
    date,
    type,
    description,
    amount: incoming ? roundMoney(amount) : -roundMoney(amount),
  };
}

function sortEntries(rows: LedgerRow[]) {
  return rows.sort((a, b) => b.date - a.date || String(b.id).localeCompare(String(a.id)));
}

function bankById(accounts: Doc<"bankAccounts">[], id: Id<"bankAccounts"> | undefined) {
  if (!id) return undefined;
  return accounts.find((account) => account._id === id);
}

function moveTouchesBank(account: Doc<"bankAccounts">, move: Doc<"financeMoves">) {
  if (move.kind === "bank_adjust" || move.kind === "bank_to_cash" || move.kind === "cash_to_bank") {
    return move.accountId === account._id;
  }
  if (move.kind === "bank_to_bank") return move.accountId === account._id || move.counterAccountId === account._id;
  return false;
}

function bankMoveEntry(account: Doc<"bankAccounts">, move: Doc<"financeMoves">, accounts: Doc<"bankAccounts">[]) {
  if (!moveTouchesBank(account, move) || !onOrAfter(move.date, account.asOfDate)) return null;
  if (move.kind === "bank_adjust") {
    const incoming = move.direction !== "out";
    return entry(
      `move:${move._id}:${account._id}`,
      move.date,
      incoming ? "Payment In" : "Payment Out",
      textOr(move.description, "Balance adjusted"),
      incoming,
      move.amount,
    );
  }
  if (move.kind === "bank_to_cash") {
    return entry(
      `move:${move._id}:${account._id}`,
      move.date,
      "Payment Out",
      textOr(move.description, "Transferred to cash"),
      false,
      move.amount,
    );
  }
  if (move.kind === "cash_to_bank") {
    return entry(
      `move:${move._id}:${account._id}`,
      move.date,
      "Payment In",
      textOr(move.description, "Transferred from cash"),
      true,
      move.amount,
    );
  }
  if (move.accountId === account._id) {
    const other = bankById(accounts, move.counterAccountId);
    return entry(
      `move:${move._id}:${account._id}`,
      move.date,
      "Payment Out",
      textOr(move.description, `Transferred to ${other?.bankName ?? "bank"}`),
      false,
      move.amount,
    );
  }
  const other = bankById(accounts, move.accountId);
  return entry(
    `move:${move._id}:${account._id}`,
    move.date,
    "Payment In",
    textOr(move.description, `Transferred from ${other?.bankName ?? "bank"}`),
    true,
    move.amount,
  );
}

function matchedAccount(accounts: Doc<"bankAccounts">[], bankName: string | undefined) {
  const needle = String(bankName ?? "").trim().toLowerCase();
  if (!needle) return null;
  const matches = accounts.filter((account) => {
    const bank = account.bankName.trim().toLowerCase();
    const title = (account.accountTitle ?? "").trim().toLowerCase();
    return bank === needle || title === needle;
  });
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

function bankPaymentEntries(
  account: Doc<"bankAccounts">,
  accounts: Doc<"bankAccounts">[],
  payments: Doc<"payments">[],
) {
  const rows: LedgerRow[] = [];
  for (const payment of payments) {
    const method = payment.method ?? (payment.invoiceId ? "" : "cash");
    if (method === "cash" || method === "") continue;
    const owner = matchedAccount(accounts, payment.bankName);
    if (!owner || owner._id !== account._id || !onOrAfter(payment.date, account.asOfDate)) continue;
    const incoming = payment.direction !== "out";
    rows.push(
      entry(
        `pay:${payment._id}`,
        payment.date,
        incoming ? "Payment In" : "Payment Out",
        textOr(payment.note, incoming ? "Payment received" : "Vendor payment"),
        incoming,
        payment.amount,
      ),
    );
  }
  return rows;
}

function cashEntries(
  book: { openingAmount: number; asOfDate: number },
  accounts: Doc<"bankAccounts">[],
  moves: Doc<"financeMoves">[],
  invoices: Doc<"invoices">[],
  payments: Doc<"payments">[],
  expenses: Doc<"expenses">[],
  categories: Map<Id<"expenseCategories">, string>,
  salesReturns: Doc<"salesReturns">[],
  purchaseReturns: Doc<"purchaseReturns">[],
) {
  const rows: LedgerRow[] = [];
  for (const invoice of invoices) {
    if (invoice.source !== "pos") continue;
    if (invoice.paymentMethod && invoice.paymentMethod !== "cash") continue;
    if (!(invoice.total > 0) || !onOrAfter(invoice.date, book.asOfDate)) continue;
    rows.push(entry(`sale:${invoice._id}`, invoice.date, "Sale", `Sale ${invoice.number}`, true, invoice.total));
  }
  const invoicesById = new Map(invoices.map((invoice) => [invoice._id, invoice]));
  for (const payment of payments) {
    if (!onOrAfter(payment.date, book.asOfDate)) continue;
    if (payment.direction === "in" && payment.invoiceId) {
      const invoice = invoicesById.get(payment.invoiceId);
      if (!invoice || invoice.source === "pos") continue;
      if (invoice.paymentMethod && invoice.paymentMethod !== "cash") continue;
      rows.push(entry(`pay:${payment._id}`, payment.date, "Sale", `Sale ${invoice.number}`, true, payment.amount));
      continue;
    }
    const method = payment.method ?? "cash";
    if (method !== "cash") continue;
    const incoming = payment.direction !== "out";
    rows.push(
      entry(
        `pay:${payment._id}`,
        payment.date,
        incoming ? "Payment In" : "Payment Out",
        textOr(payment.note, incoming ? "Payment received" : "Vendor payment"),
        incoming,
        payment.amount,
      ),
    );
  }
  for (const expense of expenses) {
    if (expense.paymentMethod !== "cash" || !onOrAfter(expense.date, book.asOfDate)) continue;
    rows.push(
      entry(
        `exp:${expense._id}`,
        expense.date,
        "Payment Out",
        textOr(expense.description, textOr(expense.payee, categories.get(expense.categoryId) ?? "Expense")),
        false,
        expense.amount,
      ),
    );
  }
  for (const row of salesReturns) {
    if (row.refundMethod !== "cash" || !(row.total > 0) || !onOrAfter(row.date, book.asOfDate)) continue;
    rows.push(entry(`sret:${row._id}`, row.date, "Payment Out", `Sales return ${row.number}`, false, row.total));
  }
  for (const row of purchaseReturns) {
    if (row.refundMethod !== "cash" || !(row.total > 0) || !onOrAfter(row.date, book.asOfDate)) continue;
    rows.push(entry(`pret:${row._id}`, row.date, "Payment In", `Purchase return ${row.number}`, true, row.total));
  }
  for (const move of moves) {
    if (!onOrAfter(move.date, book.asOfDate)) continue;
    if (move.kind === "cash_adjust") {
      const incoming = move.direction !== "out";
      rows.push(
        entry(
          `move:${move._id}`,
          move.date,
          incoming ? "Payment In" : "Payment Out",
          textOr(move.description, incoming ? "Cash added" : "Cash reduced"),
          incoming,
          move.amount,
        ),
      );
    } else if (move.kind === "bank_to_cash") {
      const bank = bankById(accounts, move.accountId);
      rows.push(
        entry(
          `move:${move._id}`,
          move.date,
          "Payment In",
          textOr(move.description, `From ${bank?.bankName ?? "bank"}`),
          true,
          move.amount,
        ),
      );
    } else if (move.kind === "cash_to_bank") {
      const bank = bankById(accounts, move.accountId);
      rows.push(
        entry(
          `move:${move._id}`,
          move.date,
          "Payment Out",
          textOr(move.description, `To ${bank?.bankName ?? "bank"}`),
          false,
          move.amount,
        ),
      );
    }
  }
  return sortEntries(rows);
}

function totals(rows: LedgerRow[]) {
  let totalIn = 0;
  let totalOut = 0;
  for (const row of rows) {
    if (row.amount >= 0) totalIn += row.amount;
    else totalOut += -row.amount;
  }
  return { totalIn: roundMoney(totalIn), totalOut: roundMoney(totalOut) };
}

async function requireBank(ctx: MutationCtx, id: Id<"bankAccounts">) {
  const account = await ctx.db.get(id);
  if (!account) throw new Error("That bank account is no longer on the list.");
  return account;
}

export const overview = query({
  args: {},
  handler: async (ctx) => {
    const [accounts, moves, payments, invoices, expenses, expenseCategories, salesReturns, purchaseReturns, cashBooks] =
      await Promise.all([
        ctx.db.query("bankAccounts").collect(),
        ctx.db.query("financeMoves").collect(),
        ctx.db.query("payments").collect(),
        ctx.db.query("invoices").collect(),
        ctx.db.query("expenses").collect(),
        ctx.db.query("expenseCategories").collect(),
        ctx.db.query("salesReturns").collect(),
        ctx.db.query("purchaseReturns").collect(),
        ctx.db.query("cashBooks").collect(),
      ]);
    const sortedAccounts = [...accounts].sort(
      (a, b) => a.bankName.localeCompare(b.bankName) || (a.accountTitle ?? "").localeCompare(b.accountTitle ?? ""),
    );
    const categoryNames = new Map(expenseCategories.map((category) => [category._id, category.name]));
    const banks = sortedAccounts.map((account) => {
      const transactions = sortEntries([
        ...moves.map((move) => bankMoveEntry(account, move, sortedAccounts)).filter((row) => row !== null),
        ...bankPaymentEntries(account, sortedAccounts, payments),
      ]);
      const currentBalance = roundMoney(
        account.openingBalance + transactions.reduce((sum, row) => sum + row.amount, 0),
      );
      return {
        id: account._id,
        bankName: account.bankName,
        accountTitle: account.accountTitle ?? "",
        accountNumber: account.accountNumber ?? "",
        openingBalance: account.openingBalance,
        asOfDate: account.asOfDate,
        currentBalance,
        transactions,
      };
    });
    const book = cashBook(cashBooks);
    const transactions = cashEntries(
      book,
      sortedAccounts,
      moves,
      invoices,
      payments,
      expenses,
      categoryNames,
      salesReturns,
      purchaseReturns,
    );
    const { totalIn, totalOut } = totals(transactions);
    return {
      banks,
      totalInBanks: roundMoney(banks.reduce((sum, bank) => sum + bank.currentBalance, 0)),
      cash: {
        openingAmount: book.openingAmount,
        asOfDate: book.asOfDate,
        currentBalance: roundMoney(book.openingAmount + totalIn - totalOut),
        totalIn,
        totalOut,
        transactions,
      },
    };
  },
});

export const createBank = mutation({
  args: {
    bankName: v.string(),
    accountTitle: v.optional(v.string()),
    accountNumber: v.optional(v.string()),
    openingBalance: v.number(),
    asOfDate: v.number(),
  },
  handler: async (ctx, args) => {
    const bankName = args.bankName.trim();
    if (!bankName) throw new Error("Select a bank.");
    await ctx.db.insert("bankAccounts", {
      bankName,
      accountTitle: optionalText(args.accountTitle),
      accountNumber: optionalText(args.accountNumber),
      openingBalance: finiteAmount(args.openingBalance, "an opening balance"),
      asOfDate: requireDate(args.asOfDate),
    });
    return null;
  },
});

export const removeBank = mutation({
  args: { id: v.id("bankAccounts") },
  handler: async (ctx, args) => {
    await requireBank(ctx, args.id);
    const moves = await ctx.db.query("financeMoves").collect();
    for (const move of moves) {
      if (move.accountId === args.id || move.counterAccountId === args.id) {
        await ctx.db.delete(move._id);
      }
    }
    await ctx.db.delete(args.id);
    return null;
  },
});

export const setCashOpening = mutation({
  args: { openingAmount: v.number(), asOfDate: v.number() },
  handler: async (ctx, args) => {
    const openingAmount = finiteAmount(args.openingAmount, "an opening amount");
    const asOfDate = requireDate(args.asOfDate);
    const rows = await ctx.db.query("cashBooks").collect();
    const current = [...rows].sort((a, b) => a._creationTime - b._creationTime)[0];
    if (current) await ctx.db.patch(current._id, { openingAmount, asOfDate });
    else await ctx.db.insert("cashBooks", { openingAmount, asOfDate });
    return null;
  },
});

export const adjustCash = mutation({
  args: {
    direction,
    amount: v.number(),
    date: v.number(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("financeMoves", {
      date: requireDate(args.date),
      kind: "cash_adjust",
      direction: args.direction,
      amount: positiveAmount(args.amount),
      description: optionalText(args.description),
    });
    return null;
  },
});

export const adjustBank = mutation({
  args: {
    accountId: v.id("bankAccounts"),
    direction,
    amount: v.number(),
    date: v.number(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireBank(ctx, args.accountId);
    await ctx.db.insert("financeMoves", {
      date: requireDate(args.date),
      kind: "bank_adjust",
      direction: args.direction,
      amount: positiveAmount(args.amount),
      accountId: args.accountId,
      description: optionalText(args.description),
    });
    return null;
  },
});

export const transfer = mutation({
  args: {
    kind: transferKind,
    accountId: v.id("bankAccounts"),
    counterAccountId: v.optional(v.id("bankAccounts")),
    amount: v.number(),
    date: v.number(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const amount = positiveAmount(args.amount);
    const date = requireDate(args.date);
    if (args.kind === "bank_to_cash" || args.kind === "cash_to_bank") {
      await requireBank(ctx, args.accountId);
      await ctx.db.insert("financeMoves", {
        date,
        kind: args.kind,
        amount,
        accountId: args.accountId,
        description: optionalText(args.description),
        direction: "out",
      });
      return null;
    }
    if (!args.counterAccountId) throw new Error("Choose a transfer.");
    await requireBank(ctx, args.accountId);
    await requireBank(ctx, args.counterAccountId);
    if (args.accountId === args.counterAccountId) throw new Error("Choose two different bank accounts.");
    await ctx.db.insert("financeMoves", {
      date,
      kind: args.kind,
      amount,
      accountId: args.accountId,
      counterAccountId: args.counterAccountId,
      description: optionalText(args.description),
      direction: "out",
    });
    return null;
  },
});
