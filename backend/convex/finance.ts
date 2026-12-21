import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { bankKey } from "./bankKeys";

type LedgerType = "Sale" | "Payment In" | "Payment Out";

type LedgerRow = {
  id: string;
  date: number;
  type: LedgerType;
  description: string;
  amount: number;
};

const direction = v.union(v.literal("in"), v.literal("out"));
const UNASSIGNED = "unassigned" as const;
const accountRef = v.union(v.id("bankAccounts"), v.literal(UNASSIGNED));
type AccountRef = Id<"bankAccounts"> | typeof UNASSIGNED;

// Bank or transfer money that is not in a named account. It can be moved like any bank account.
const unassignedAccount = {
  _id: UNASSIGNED,
  bankName: "Unassigned bank deposits",
  accountTitle: "",
  accountNumber: "",
  openingBalance: 0,
  asOfDate: 0,
};

type AnyAccount = Pick<Doc<"bankAccounts">, "bankName" | "accountTitle" | "accountNumber" | "openingBalance" | "asOfDate"> & {
  _id: AccountRef;
};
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

function bankById(accounts: Doc<"bankAccounts">[], id: AccountRef | undefined): AnyAccount | undefined {
  if (!id) return undefined;
  if (id === UNASSIGNED) return unassignedAccount;
  return accounts.find((account) => account._id === id);
}

function moveTouchesBank(account: AnyAccount, move: Doc<"financeMoves">) {
  if (move.kind === "bank_adjust" || move.kind === "bank_to_cash" || move.kind === "cash_to_bank") {
    return move.accountId === account._id;
  }
  if (move.kind === "bank_to_bank") return move.accountId === account._id || move.counterAccountId === account._id;
  return false;
}

function bankMoveEntry(account: AnyAccount, move: Doc<"financeMoves">, accounts: Doc<"bankAccounts">[]) {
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

// Bank-side money that is not a sale: vendor and other payments, expenses and refunds paid by
// bank or transfer. Each goes to the account its bank name points at, or to "unassigned".
function bankOtherBuckets(
  accounts: Doc<"bankAccounts">[],
  payments: Doc<"payments">[],
  expenses: Doc<"expenses">[],
  categories: Map<Id<"expenseCategories">, string>,
  salesReturns: Doc<"salesReturns">[],
  purchaseReturns: Doc<"purchaseReturns">[],
) {
  const buckets = new Map<string, LedgerRow[]>();
  function add(bankName: string | undefined, row: LedgerRow) {
    const account = matchedAccount(accounts, bankName);
    if (account && !onOrAfter(row.date, account.asOfDate)) return;
    const id: string = account?._id ?? UNASSIGNED;
    const list = buckets.get(id) ?? [];
    list.push(row);
    buckets.set(id, list);
  }
  for (const payment of payments) {
    const method = payment.method ?? (payment.invoiceId ? "" : "cash");
    if (method === "cash" || method === "") continue;
    // An invoice payment with no named account is counted with the invoice's sales.
    if (payment.invoiceId && !matchedAccount(accounts, payment.bankName)) continue;
    const incoming = payment.direction !== "out";
    add(
      payment.bankName,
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
    const bankPart = expense.paymentMethod === "cash" ? splitPart(expense.bankAmount, expense.amount) : expense.amount;
    if (!(bankPart > 0)) continue;
    add(
      expense.bankName,
      entry(
        `exp:${expense._id}`,
        expense.date,
        "Payment Out",
        textOr(expense.description, textOr(expense.payee, categories.get(expense.categoryId) ?? "Expense")),
        false,
        bankPart,
      ),
    );
  }
  for (const row of salesReturns) {
    if (row.refundMethod === "cash" && splitPart(row.bankAmount, row.total) > 0) {
      const bankPart = splitPart(row.bankAmount, row.total);
      add(row.bankName, entry(`sret:${row._id}`, row.date, "Payment Out", `Sales return ${row.number}`, false, bankPart));
      continue;
    }
    if (row.refundMethod !== "transfer" || !(row.total > 0)) continue;
    add(row.bankName, entry(`sret:${row._id}`, row.date, "Payment Out", `Sales return ${row.number}`, false, row.total));
  }
  for (const row of purchaseReturns) {
    if (row.refundMethod === "cash" && splitPart(row.bankAmount, row.total) > 0) {
      const bankPart = splitPart(row.bankAmount, row.total);
      add(row.bankName, entry(`pret:${row._id}`, row.date, "Payment In", `Purchase return ${row.number}`, true, bankPart));
      continue;
    }
    if ((row.refundMethod !== "transfer" && row.refundMethod !== "bank") || !(row.total > 0)) continue;
    add(row.bankName, entry(`pret:${row._id}`, row.date, "Payment In", `Purchase return ${row.number}`, true, row.total));
  }
  return buckets;
}

// Split (cash + bank): the bank part of a record paid partly in cash, capped at its total; 0 when not split.
function splitPart(bankAmount: number | undefined, total: number) {
  return (bankAmount ?? 0) > 0 ? Math.min(total, bankAmount ?? 0) : 0;
}

function paidIntoBank(invoice: Doc<"invoices"> | undefined): invoice is Doc<"invoices"> {
  return Boolean(invoice?.paymentMethod) && invoice?.paymentMethod !== "cash";
}

// Split payment: the part of the bill paid into invoice.bankAccount; the rest was cash.
function splitBank(invoice: Doc<"invoices"> | undefined) {
  return invoice && (invoice.bankPaid ?? 0) > 0 ? Math.min(invoice.total, invoice.bankPaid ?? 0) : 0;
}

// Cash taken at the POS: what was left after the bank part, capped by the cash received.
function posCash(invoice: Doc<"invoices">) {
  const rest = Math.round((invoice.total - splitBank(invoice)) * 100) / 100;
  return invoice.cashReceived === undefined ? rest : Math.min(rest, invoice.cashReceived);
}

// How a payment on an invoice was made: its own method if it has one, else the invoice's.
// On a split invoice a payment without a method was cash.
function invoicePaymentChannel(payment: Doc<"payments">, invoice: Doc<"invoices">) {
  if (payment.method) return payment.method;
  if (splitBank(invoice) > 0) return "cash";
  return invoice.paymentMethod ?? "cash";
}

// Sales paid by bank or transfer, grouped by the account they went into; "unassigned" when no account matches.
function bankSaleBuckets(accounts: Doc<"bankAccounts">[], invoices: Doc<"invoices">[], payments: Doc<"payments">[]) {
  const byKey = new Map(accounts.map((account) => [bankKey(account), account]));
  const buckets = new Map<string, LedgerRow[]>();
  function add(invoice: Doc<"invoices">, row: LedgerRow) {
    const account = byKey.get(invoice.bankAccount ?? "") ?? null;
    if (account && !onOrAfter(row.date, account.asOfDate)) return;
    const id: string = account?._id ?? UNASSIGNED;
    const list = buckets.get(id) ?? [];
    list.push(row);
    buckets.set(id, list);
  }
  const invoicesById = new Map(invoices.map((invoice) => [invoice._id, invoice]));
  for (const invoice of invoices) {
    if (invoice.source !== "pos") continue;
    const bank = splitBank(invoice);
    if (bank > 0) {
      add(invoice, entry(`sale:${invoice._id}`, invoice.date, "Sale", `Sale ${invoice.number}`, true, bank));
      continue;
    }
    if (!paidIntoBank(invoice)) continue;
    const taken = invoice.cashReceived === undefined ? invoice.total : Math.min(invoice.total, invoice.cashReceived);
    if (!(taken > 0)) continue;
    add(invoice, entry(`sale:${invoice._id}`, invoice.date, "Sale", `Sale ${invoice.number}`, true, taken));
  }
  for (const payment of payments) {
    if (payment.direction !== "in" || !payment.invoiceId || payment.note === "POS sale") continue;
    const invoice = invoicesById.get(payment.invoiceId);
    if (!invoice || invoicePaymentChannel(payment, invoice) === "cash") continue;
    // A payment that names its own bank is already counted by bankOtherBuckets.
    if (payment.method && matchedAccount(accounts, payment.bankName)) continue;
    add(invoice, entry(`pay:${payment._id}`, payment.date, "Sale", `Sale ${invoice.number}`, true, payment.amount));
  }
  return buckets;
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
    const taken = posCash(invoice);
    if (!(taken > 0) || !onOrAfter(invoice.date, book.asOfDate)) continue;
    rows.push(entry(`sale:${invoice._id}`, invoice.date, "Sale", `Sale ${invoice.number}`, true, taken));
  }
  const invoicesById = new Map(invoices.map((invoice) => [invoice._id, invoice]));
  for (const payment of payments) {
    if (!onOrAfter(payment.date, book.asOfDate)) continue;
    if (payment.direction === "in" && payment.invoiceId) {
      const invoice = invoicesById.get(payment.invoiceId);
      if (!invoice || payment.note === "POS sale") continue;
      if (invoicePaymentChannel(payment, invoice) !== "cash") continue;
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
    const cashPart = roundMoney(expense.amount - splitPart(expense.bankAmount, expense.amount));
    if (!(cashPart > 0)) continue;
    rows.push(
      entry(
        `exp:${expense._id}`,
        expense.date,
        "Payment Out",
        textOr(expense.description, textOr(expense.payee, categories.get(expense.categoryId) ?? "Expense")),
        false,
        cashPart,
      ),
    );
  }
  for (const row of salesReturns) {
    if (row.refundMethod !== "cash" || !onOrAfter(row.date, book.asOfDate)) continue;
    const cashPart = roundMoney(row.total - splitPart(row.bankAmount, row.total));
    if (!(cashPart > 0)) continue;
    rows.push(entry(`sret:${row._id}`, row.date, "Payment Out", `Sales return ${row.number}`, false, cashPart));
  }
  for (const row of purchaseReturns) {
    if (row.refundMethod !== "cash" || !onOrAfter(row.date, book.asOfDate)) continue;
    const cashPart = roundMoney(row.total - splitPart(row.bankAmount, row.total));
    if (!(cashPart > 0)) continue;
    rows.push(entry(`pret:${row._id}`, row.date, "Payment In", `Purchase return ${row.number}`, true, cashPart));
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

async function requireBank(ctx: MutationCtx, id: AccountRef) {
  if (id === UNASSIGNED) return unassignedAccount;
  const account = await ctx.db.get(id);
  if (!account) throw new Error("That bank account is no longer on the list.");
  return account;
}

async function buildOverview(ctx: QueryCtx) {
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
    const sales = bankSaleBuckets(sortedAccounts, invoices, payments);
    const others = bankOtherBuckets(sortedAccounts, payments, expenses, categoryNames, salesReturns, purchaseReturns);
    const banks = sortedAccounts.map((account) => {
      const transactions = sortEntries([
        ...moves.map((move) => bankMoveEntry(account, move, sortedAccounts)).filter((row) => row !== null),
        ...(others.get(account._id) ?? []),
        ...(sales.get(account._id) ?? []),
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
    const unassigned = sortEntries([
      ...(sales.get(UNASSIGNED) ?? []),
      ...(others.get(UNASSIGNED) ?? []),
      ...moves.map((move) => bankMoveEntry(unassignedAccount, move, sortedAccounts)).filter((row) => row !== null),
    ]);
    const unassignedBank =
      unassigned.length === 0
        ? null
        : {
            id: UNASSIGNED as string,
            bankName: unassignedAccount.bankName,
            accountTitle: "",
            accountNumber: "",
            openingBalance: 0,
            asOfDate: 0,
            currentBalance: roundMoney(unassigned.reduce((sum, row) => sum + row.amount, 0)),
            transactions: unassigned,
          };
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
      unassignedBank,
      totalInBanks: roundMoney(
        banks.reduce((sum, bank) => sum + bank.currentBalance, 0) + (unassignedBank?.currentBalance ?? 0),
      ),
      cash: {
        openingAmount: book.openingAmount,
        asOfDate: book.asOfDate,
        currentBalance: roundMoney(book.openingAmount + totalIn - totalOut),
        totalIn,
        totalOut,
        transactions,
      },
    };
}

// Money can only leave an account or the cash drawer if it is there.
async function requireFunds(ctx: QueryCtx, source: AccountRef | "cash", amount: number) {
  const overview = await buildOverview(ctx);
  if (source === "cash") {
    if (amount - overview.cash.currentBalance > 0.001) {
      throw new Error(`Cash in hand is only ${overview.cash.currentBalance.toFixed(2)}.`);
    }
    return;
  }
  const account =
    source === UNASSIGNED ? overview.unassignedBank : overview.banks.find((bank) => bank.id === source);
  const balance = account?.currentBalance ?? 0;
  if (amount - balance > 0.001) {
    throw new Error(`${account?.bankName ?? unassignedAccount.bankName} only has ${balance.toFixed(2)}.`);
  }
}

export const overview = query({
  args: {},
  handler: async (ctx) => await buildOverview(ctx),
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
    const amount = positiveAmount(args.amount);
    if (args.direction === "out") await requireFunds(ctx, "cash", amount);
    await ctx.db.insert("financeMoves", {
      date: requireDate(args.date),
      kind: "cash_adjust",
      direction: args.direction,
      amount,
      description: optionalText(args.description),
    });
    return null;
  },
});

export const adjustBank = mutation({
  args: {
    accountId: accountRef,
    direction,
    amount: v.number(),
    date: v.number(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireBank(ctx, args.accountId);
    const amount = positiveAmount(args.amount);
    if (args.direction === "out") await requireFunds(ctx, args.accountId, amount);
    await ctx.db.insert("financeMoves", {
      date: requireDate(args.date),
      kind: "bank_adjust",
      direction: args.direction,
      amount,
      accountId: args.accountId,
      description: optionalText(args.description),
    });
    return null;
  },
});

export const transfer = mutation({
  args: {
    kind: transferKind,
    accountId: accountRef,
    counterAccountId: v.optional(accountRef),
    amount: v.number(),
    date: v.number(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const amount = positiveAmount(args.amount);
    const date = requireDate(args.date);
    if (args.kind === "bank_to_cash" || args.kind === "cash_to_bank") {
      await requireBank(ctx, args.accountId);
      await requireFunds(ctx, args.kind === "bank_to_cash" ? args.accountId : "cash", amount);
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
    await requireFunds(ctx, args.accountId, amount);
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
