import { all, get } from "../db.mjs";

export function money(value, label = "Amount") {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`${label} must be zero or more.`);
  return Math.round(number * 100) / 100;
}

export function roundQty(value) {
  return Math.round(value * 1000) / 1000;
}

export function quantity(value, label = "Quantity") {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`${label} must be zero or more.`);
  return number;
}

export function positive(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${label} must be more than zero.`);
  return Math.round(number * 1000) / 1000;
}

export function nextCode(rows, field, pattern, prefix, width = 4) {
  let max = 0;
  for (const row of rows) {
    const match = pattern.exec(row[field] ?? "");
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(width, "0")}`;
}

// A purchase is "received" once its bill is fully paid, and "pending" while anything is due.
export function orderStatusFor(paymentStatus) {
  return paymentStatus === "paid" ? "received" : "pending";
}

export function statusFor(total, paid) {
  const due = Math.round((total - paid) * 100) / 100;
  if (due <= 0) return "paid";
  if (paid > 0) return "partial";
  return "unpaid";
}

export function itemLabel(names) {
  if (names.length === 0) return "—";
  if (names.length === 1) return names[0] ?? "—";
  return `${names[0]} +${names.length - 1}`;
}

export function linesOf(table, key, id) {
  return all(table).filter((row) => row[key] === id);
}

export function detailLines(rows) {
  return rows.map((row) => {
    const product = get("products", row.productId);
    return {
      name: product?.name ?? "Removed product",
      sku: product?.sku ?? "",
      qty: row.qty,
      rate: row.rate ?? row.cost,
      lineTotal: row.lineTotal,
      reason: row.reason ?? "",
    };
  });
}

export function uniqueName(table, name, exceptId, message) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Enter a name.");
  const taken = all(table).some((row) => row._id !== exceptId && row.name.toLowerCase() === trimmed.toLowerCase());
  if (taken) throw new Error(message);
  return trimmed;
}

// Bank accounts live on this computer only, so invoices name the account they paid into with this text key.
export function bankKey(account) {
  return [account.bankName, account.accountTitle, account.accountNumber]
    .map((part) => String(part ?? "").trim().toLowerCase())
    .join("|");
}

export function bankOptions() {
  return all("bankAccounts")
    .sort((a, b) => b._creationTime - a._creationTime)
    .map((account) => ({
      key: bankKey(account),
      bankName: account.bankName,
      accountTitle: account.accountTitle ?? "",
      accountNumber: account.accountNumber ?? "",
    }));
}

// Cash sales have no bank. A named account is kept if it still exists; otherwise the newest account is used.
export function resolveBankAccount(paymentMethod, requested, fallback) {
  if (!paymentMethod || paymentMethod === "cash") return undefined;
  const options = bankOptions();
  for (const key of [requested, fallback]) {
    if (key && options.some((option) => option.key === key)) return key;
  }
  return options[0]?.key;
}

// Returns that were paid back in cash or into a bank leave the party balance where it was:
// the return credit and the refund cancel out. Only a store-credit return reduces what is owed.
const refundedMethods = {
  customer: ["cash", "transfer"],
  vendor: ["cash", "bank", "transfer"],
};

export function isRefunded(side, refundMethod) {
  return Boolean(refundMethod) && refundedMethods[side].includes(refundMethod);
}

// The part of these returns that counts against the party balance.
export function returnCredit(side, returns) {
  return returns.reduce((sum, row) => (isRefunded(side, row.refundMethod) ? sum : sum + row.total), 0);
}

// Split payment (cash + bank): saved as "cash" plus the part paid by bank. Returns that bank part, 0 when not split.
export function readBankAmount(method, bankAmount, total) {
  if (bankAmount === undefined || bankAmount === null || Number(bankAmount) === 0) return 0;
  if (method !== "cash") throw new Error("A split payment is saved as cash plus a bank amount.");
  const bank = money(bankAmount, "Bank amount");
  if (bank - total > 0.001) throw new Error("Bank amount is more than the amount paid.");
  return bank;
}

// Spreads a split's bank amount over several amounts in order; what is left of each is cash.
export function splitAcross(amounts, bank) {
  let left = bank;
  return amounts.map((amount) => {
    const bankPart = Math.round(Math.min(amount, left) * 100) / 100;
    left = Math.round((left - bankPart) * 100) / 100;
    return { bank: bankPart, cash: Math.round((amount - bankPart) * 100) / 100 };
  });
}
