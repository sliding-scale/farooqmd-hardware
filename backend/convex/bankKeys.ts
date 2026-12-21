import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

// Invoices name the bank account they were paid into with this text key, so it survives syncing.
export function bankKey(account: Pick<Doc<"bankAccounts">, "bankName" | "accountTitle" | "accountNumber">) {
  return [account.bankName, account.accountTitle, account.accountNumber]
    .map((part) => String(part ?? "").trim().toLowerCase())
    .join("|");
}

export async function bankOptions(ctx: QueryCtx) {
  const accounts = await ctx.db.query("bankAccounts").collect();
  return accounts
    .sort((a, b) => b._creationTime - a._creationTime)
    .map((account) => ({
      key: bankKey(account),
      bankName: account.bankName,
      accountTitle: account.accountTitle ?? "",
      accountNumber: account.accountNumber ?? "",
    }));
}

// Cash sales have no bank. A named account is kept if it still exists; otherwise the newest account is used.
export async function resolveBankAccount(
  ctx: QueryCtx,
  paymentMethod: string | undefined,
  requested: string | undefined,
  fallback?: string,
) {
  if (!paymentMethod || paymentMethod === "cash") return undefined;
  const options = await bankOptions(ctx);
  for (const key of [requested, fallback]) {
    if (key && options.some((option) => option.key === key)) return key;
  }
  return options[0]?.key;
}

// Split payment (cash + bank): saved as "cash" plus the part paid by bank. Returns that bank part, 0 when not split.
export function readBankAmount(method: string, bankAmount: number | undefined, total: number) {
  if (bankAmount === undefined || bankAmount === 0) return 0;
  if (method !== "cash") throw new Error("A split payment is saved as cash plus a bank amount.");
  if (!Number.isFinite(bankAmount) || bankAmount < 0) throw new Error("Bank amount must be zero or more.");
  const bank = Math.round(bankAmount * 100) / 100;
  if (bank - total > 0.001) throw new Error("Bank amount is more than the amount paid.");
  return bank;
}

// Spreads a split's bank amount over several amounts in order; what is left of each is cash.
export function splitAcross(amounts: number[], bank: number) {
  let left = bank;
  return amounts.map((amount) => {
    const bankPart = Math.round(Math.min(amount, left) * 100) / 100;
    left = Math.round((left - bankPart) * 100) / 100;
    return { bank: bankPart, cash: Math.round((amount - bankPart) * 100) / 100 };
  });
}
