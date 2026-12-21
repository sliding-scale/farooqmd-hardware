import { all, get, insert, patch, remove } from "../db.mjs";
import { bankKey } from "./shared.mjs";

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

function dayKey(value) {
  const date = new Date(value);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function textOr(value, fallback) {
  const trimmed = String(value ?? "").trim();
  return trimmed || fallback;
}

function positiveAmount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error("Amount must be more than zero.");
  return roundMoney(number);
}

function finiteAmount(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`Enter ${label}.`);
  return roundMoney(number);
}

function requireDate(value) {
  if (!Number.isFinite(value)) throw new Error("Choose a date.");
  return value;
}

function cashRow() {
  const rows = all("cashBooks");
  if (rows.length === 0) return null;
  return rows.sort((a, b) => a._creationTime - b._creationTime)[0];
}

function defaultAsOf() {
  return new Date(2000, 0, 1, 12, 0, 0, 0).getTime();
}

function cashBook() {
  const row = cashRow();
  return {
    openingAmount: row?.openingAmount ?? 0,
    asOfDate: row?.asOfDate ?? defaultAsOf(),
  };
}

function onOrAfter(date, asOf) {
  return dayKey(date) >= dayKey(asOf);
}

function entry(id, date, type, description, incoming, amount) {
  return {
    id,
    date,
    type,
    description,
    amount: incoming ? roundMoney(amount) : -roundMoney(amount),
  };
}

function sortEntries(rows) {
  return rows.sort((a, b) => b.date - a.date || String(b.id).localeCompare(String(a.id)));
}

// Bank or transfer money that is not in a named account. It can be moved like any bank account.
export const UNASSIGNED = "unassigned";
const unassignedAccount = {
  _id: UNASSIGNED,
  bankName: "Unassigned bank deposits",
  accountTitle: "",
  accountNumber: "",
  openingBalance: 0,
  asOfDate: 0,
};

function bankById(accounts, id) {
  if (id === UNASSIGNED) return unassignedAccount;
  return accounts.find((account) => account._id === id);
}

function moveTouchesBank(account, move) {
  if (move.kind === "bank_adjust" || move.kind === "bank_to_cash" || move.kind === "cash_to_bank") {
    return move.accountId === account._id;
  }
  if (move.kind === "bank_to_bank") return move.accountId === account._id || move.counterAccountId === account._id;
  return false;
}

function bankMoveEntry(account, move, accounts) {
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

function matchedAccount(accounts, bankName) {
  const needle = String(bankName ?? "").trim().toLowerCase();
  if (!needle) return null;
  const matches = accounts.filter((account) => {
    const bank = account.bankName.trim().toLowerCase();
    const title = account.accountTitle.trim().toLowerCase();
    return bank === needle || title === needle;
  });
  return matches.length === 1 ? matches[0] : null;
}

// Bank-side money that is not a sale: vendor and other payments, expenses and refunds paid by
// bank or transfer. Each goes to the account its bank name points at, or to "unassigned".
function bankOtherBuckets(accounts, payments) {
  const buckets = new Map();
  function add(bankName, row) {
    const account = matchedAccount(accounts, bankName);
    if (account && !onOrAfter(row.date, account.asOfDate)) return;
    const id = account?._id ?? UNASSIGNED;
    if (!buckets.has(id)) buckets.set(id, []);
    buckets.get(id).push(row);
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
  for (const expense of all("expenses")) {
    const bankPart = !expense.paymentMethod || expense.paymentMethod === "cash"
      ? splitPart(expense.bankAmount, expense.amount)
      : expense.amount;
    if (!(bankPart > 0)) continue;
    const category = get("expenseCategories", expense.categoryId);
    add(
      expense.bankName,
      entry(
        `exp:${expense._id}`,
        expense.date,
        "Payment Out",
        textOr(expense.description, textOr(expense.payee, category?.name ?? "Expense")),
        false,
        bankPart,
      ),
    );
  }
  for (const row of all("salesReturns")) {
    if (row.refundMethod === "cash" && splitPart(row.bankAmount, row.total) > 0) {
      const bankPart = splitPart(row.bankAmount, row.total);
      add(row.bankName, entry(`sret:${row._id}`, row.date, "Payment Out", `Sales return ${row.number}`, false, bankPart));
      continue;
    }
    if ((row.refundMethod !== "transfer" && row.refundMethod !== "bank") || !(row.total > 0)) continue;
    add(row.bankName, entry(`sret:${row._id}`, row.date, "Payment Out", `Sales return ${row.number}`, false, row.total));
  }
  for (const row of all("purchaseReturns")) {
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
function splitPart(bankAmount, total) {
  return (bankAmount ?? 0) > 0 ? Math.min(total, bankAmount ?? 0) : 0;
}

function paidIntoBank(invoice) {
  return Boolean(invoice?.paymentMethod) && invoice.paymentMethod !== "cash";
}

// Split payment: the part of the bill paid into invoice.bankAccount; the rest was cash.
function splitBank(invoice) {
  return invoice?.bankPaid > 0 ? Math.min(invoice.total, invoice.bankPaid) : 0;
}

// Cash taken at the POS: what was left after the bank part, capped by the cash received.
function posCash(invoice) {
  const rest = Math.round((invoice.total - splitBank(invoice)) * 100) / 100;
  return invoice.cashReceived === undefined ? rest : Math.min(rest, invoice.cashReceived);
}

// How a payment on an invoice was made: its own method if it has one, else the invoice's.
// On a split invoice a payment without a method was cash.
function invoicePaymentChannel(payment, invoice) {
  if (payment.method) return payment.method;
  if (splitBank(invoice) > 0) return "cash";
  return invoice?.paymentMethod ?? "cash";
}

// Sales paid by bank or transfer, grouped by the account they went into; "unassigned" when no account matches.
function bankSaleBuckets(accounts, invoices, payments) {
  const byKey = new Map(accounts.map((account) => [bankKey(account), account]));
  const buckets = new Map();
  function add(invoice, row) {
    const account = byKey.get(invoice.bankAccount ?? "") ?? null;
    if (account && !onOrAfter(row.date, account.asOfDate)) return;
    const id = account?._id ?? "unassigned";
    if (!buckets.has(id)) buckets.set(id, []);
    buckets.get(id).push(row);
  }
  const invoicesById = new Map(invoices.map((invoice) => [invoice._id, invoice]));
  for (const invoice of invoices) {
    if (invoice.source !== "pos") continue;
    if (splitBank(invoice) > 0) {
      add(invoice, entry(`sale:${invoice._id}`, invoice.date, "Sale", `Sale ${invoice.number}`, true, splitBank(invoice)));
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

function cashEntries(book, accounts, moves) {
  const rows = [];
  for (const invoice of all("invoices")) {
    if (invoice.source !== "pos") continue;
    if (invoice.paymentMethod && invoice.paymentMethod !== "cash") continue;
    const taken = posCash(invoice);
    if (!(taken > 0) || !onOrAfter(invoice.date, book.asOfDate)) continue;
    rows.push(entry(`sale:${invoice._id}`, invoice.date, "Sale", `Sale ${invoice.number}`, true, taken));
  }
  for (const payment of all("payments")) {
    if (!onOrAfter(payment.date, book.asOfDate)) continue;
    if (payment.direction === "in" && payment.invoiceId) {
      const invoice = get("invoices", payment.invoiceId);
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
  for (const expense of all("expenses")) {
    if (expense.paymentMethod !== "cash" || !onOrAfter(expense.date, book.asOfDate)) continue;
    const cashPart = roundMoney(expense.amount - splitPart(expense.bankAmount, expense.amount));
    if (!(cashPart > 0)) continue;
    const category = get("expenseCategories", expense.categoryId);
    rows.push(
      entry(
        `exp:${expense._id}`,
        expense.date,
        "Payment Out",
        textOr(expense.description, textOr(expense.payee, category?.name ?? "Expense")),
        false,
        cashPart,
      ),
    );
  }
  for (const row of all("salesReturns")) {
    if (row.refundMethod !== "cash" || !onOrAfter(row.date, book.asOfDate)) continue;
    const cashPart = roundMoney(row.total - splitPart(row.bankAmount, row.total));
    if (!(cashPart > 0)) continue;
    rows.push(entry(`sret:${row._id}`, row.date, "Payment Out", `Sales return ${row.number}`, false, cashPart));
  }
  for (const row of all("purchaseReturns")) {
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

function totals(rows) {
  let totalIn = 0;
  let totalOut = 0;
  for (const row of rows) {
    if (row.amount >= 0) totalIn += row.amount;
    else totalOut += -row.amount;
  }
  return { totalIn: roundMoney(totalIn), totalOut: roundMoney(totalOut) };
}

function requireBank(id) {
  if (id === UNASSIGNED) return unassignedAccount;
  const account = get("bankAccounts", id);
  if (!account) throw new Error("That bank account is no longer on the list.");
  return account;
}

function saveMove(fields) {
  insert(
    "financeMoves",
    {
      ...fields,
      description: String(fields.description ?? "").trim(),
    },
    { dirty: 0 },
  );
}

function buildOverview() {
  const accounts = all("bankAccounts").sort(
    (a, b) => a.bankName.localeCompare(b.bankName) || (a.accountTitle ?? "").localeCompare(b.accountTitle ?? ""),
  );
  const moves = all("financeMoves");
  const payments = all("payments");
  const sales = bankSaleBuckets(accounts, all("invoices"), payments);
  const others = bankOtherBuckets(accounts, payments);
  const banks = accounts.map((account) => {
    const transactions = sortEntries([
      ...moves.map((move) => bankMoveEntry(account, move, accounts)).filter(Boolean),
      ...(others.get(account._id) ?? []),
      ...(sales.get(account._id) ?? []),
    ]);
    const currentBalance = roundMoney(account.openingBalance + transactions.reduce((sum, row) => sum + row.amount, 0));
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
    ...moves.map((move) => bankMoveEntry(unassignedAccount, move, accounts)).filter(Boolean),
  ]);
  const unassignedBank =
    unassigned.length === 0
      ? null
      : {
          id: UNASSIGNED,
          bankName: unassignedAccount.bankName,
          accountTitle: "",
          accountNumber: "",
          openingBalance: 0,
          asOfDate: 0,
          currentBalance: roundMoney(unassigned.reduce((sum, row) => sum + row.amount, 0)),
          transactions: unassigned,
        };
  const book = cashBook();
  const transactions = cashEntries(book, accounts, moves);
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
function requireFunds(source, amount) {
  const overview = buildOverview();
  if (source === "cash") {
    if (amount - overview.cash.currentBalance > 0.001) {
      throw new Error(`Cash in hand is only ${overview.cash.currentBalance.toFixed(2)}.`);
    }
    return;
  }
  const account = source === UNASSIGNED ? overview.unassignedBank : overview.banks.find((bank) => bank.id === source);
  const balance = account?.currentBalance ?? 0;
  if (amount - balance > 0.001) {
    const name = account?.bankName ?? unassignedAccount.bankName;
    throw new Error(`${name} only has ${balance.toFixed(2)}.`);
  }
}

export const queries = {
  "finance:overview"() {
    return buildOverview();
  },
};

export const mutations = {
  "finance:createBank"(args) {
    const bankName = String(args.bankName ?? "").trim();
    if (!bankName) throw new Error("Select a bank.");
    const openingBalance = finiteAmount(args.openingBalance, "an opening balance");
    const asOfDate = requireDate(args.asOfDate);
    insert(
      "bankAccounts",
      {
        bankName,
        accountTitle: String(args.accountTitle ?? "").trim(),
        accountNumber: String(args.accountNumber ?? "").trim(),
        openingBalance,
        asOfDate,
      },
      { dirty: 0 },
    );
    return null;
  },
  "finance:removeBank"(args) {
    requireBank(args.id);
    for (const move of all("financeMoves")) {
      if (move.accountId === args.id || move.counterAccountId === args.id) remove("financeMoves", move._id);
    }
    remove("bankAccounts", args.id);
    return null;
  },
  "finance:setCashOpening"(args) {
    const openingAmount = finiteAmount(args.openingAmount, "an opening amount");
    const asOfDate = requireDate(args.asOfDate);
    const current = cashRow();
    if (current) patch("cashBooks", current._id, { openingAmount, asOfDate }, false);
    else insert("cashBooks", { openingAmount, asOfDate }, { dirty: 0 });
    return null;
  },
  "finance:adjustCash"(args) {
    const direction = args.direction === "out" ? "out" : args.direction === "in" ? "in" : "";
    if (!direction) throw new Error("Choose add cash or reduce cash.");
    const amount = positiveAmount(args.amount);
    if (direction === "out") requireFunds("cash", amount);
    saveMove({
      date: requireDate(args.date),
      kind: "cash_adjust",
      direction,
      amount,
      description: args.description,
    });
    return null;
  },
  "finance:adjustBank"(args) {
    requireBank(args.accountId);
    const direction = args.direction === "out" ? "out" : args.direction === "in" ? "in" : "";
    if (!direction) throw new Error("Choose add or reduce.");
    const amount = positiveAmount(args.amount);
    if (direction === "out") requireFunds(args.accountId, amount);
    saveMove({
      date: requireDate(args.date),
      kind: "bank_adjust",
      direction,
      amount,
      accountId: args.accountId,
      description: args.description,
    });
    return null;
  },
  "finance:transfer"(args) {
    const kind = args.kind;
    const amount = positiveAmount(args.amount);
    const date = requireDate(args.date);
    if (kind === "bank_to_cash" || kind === "cash_to_bank") {
      requireBank(args.accountId);
      requireFunds(kind === "bank_to_cash" ? args.accountId : "cash", amount);
      saveMove({ date, kind, amount, accountId: args.accountId, description: args.description, direction: "out" });
      return null;
    }
    if (kind !== "bank_to_bank") throw new Error("Choose a transfer.");
    requireBank(args.accountId);
    requireBank(args.counterAccountId);
    if (args.accountId === args.counterAccountId) throw new Error("Choose two different bank accounts.");
    requireFunds(args.accountId, amount);
    saveMove({
      date,
      kind,
      amount,
      accountId: args.accountId,
      counterAccountId: args.counterAccountId,
      description: args.description,
      direction: "out",
    });
    return null;
  },
};
