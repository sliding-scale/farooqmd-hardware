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
