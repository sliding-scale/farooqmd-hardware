import { all, get, insert, patch, remove } from "../db.mjs";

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

function bankById(accounts, id) {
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

function bankPaymentEntries(account, accounts, payments) {
  const rows = [];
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

function cashEntries(book, accounts, moves) {
  const rows = [];
  for (const invoice of all("invoices")) {
    if (invoice.source !== "pos") continue;
    if (invoice.paymentMethod && invoice.paymentMethod !== "cash") continue;
    if (!(invoice.total > 0) || !onOrAfter(invoice.date, book.asOfDate)) continue;
    rows.push(entry(`sale:${invoice._id}`, invoice.date, "Sale", `Sale ${invoice.number}`, true, invoice.total));
  }
  for (const payment of all("payments")) {
    if (!onOrAfter(payment.date, book.asOfDate)) continue;
    if (payment.direction === "in" && payment.invoiceId) {
      const invoice = get("invoices", payment.invoiceId);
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
  for (const expense of all("expenses")) {
    if (expense.paymentMethod !== "cash" || !onOrAfter(expense.date, book.asOfDate)) continue;
    const category = get("expenseCategories", expense.categoryId);
    rows.push(
      entry(
        `exp:${expense._id}`,
        expense.date,
        "Payment Out",
        textOr(expense.description, textOr(expense.payee, category?.name ?? "Expense")),
        false,
        expense.amount,
      ),
    );
  }
  for (const row of all("salesReturns")) {
    if (row.refundMethod !== "cash" || !(row.total > 0) || !onOrAfter(row.date, book.asOfDate)) continue;
    rows.push(entry(`sret:${row._id}`, row.date, "Payment Out", `Sales return ${row.number}`, false, row.total));
  }
  for (const row of all("purchaseReturns")) {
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

export const queries = {
  "finance:overview"() {
    const accounts = all("bankAccounts").sort((a, b) => a.bankName.localeCompare(b.bankName) || a.accountTitle.localeCompare(b.accountTitle));
    const moves = all("financeMoves");
    const payments = all("payments");
    const banks = accounts.map((account) => {
      const transactions = sortEntries([
        ...moves.map((move) => bankMoveEntry(account, move, accounts)).filter(Boolean),
        ...bankPaymentEntries(account, accounts, payments),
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
    const book = cashBook();
    const transactions = cashEntries(book, accounts, moves);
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
    saveMove({
      date: requireDate(args.date),
      kind: "cash_adjust",
      direction,
      amount: positiveAmount(args.amount),
      description: args.description,
    });
    return null;
  },
  "finance:adjustBank"(args) {
    requireBank(args.accountId);
    const direction = args.direction === "out" ? "out" : args.direction === "in" ? "in" : "";
    if (!direction) throw new Error("Choose add or reduce.");
    saveMove({
      date: requireDate(args.date),
      kind: "bank_adjust",
      direction,
      amount: positiveAmount(args.amount),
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
      saveMove({ date, kind, amount, accountId: args.accountId, description: args.description, direction: "out" });
      return null;
    }
    if (kind !== "bank_to_bank") throw new Error("Choose a transfer.");
    requireBank(args.accountId);
    requireBank(args.counterAccountId);
    if (args.accountId === args.counterAccountId) throw new Error("Choose two different bank accounts.");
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
