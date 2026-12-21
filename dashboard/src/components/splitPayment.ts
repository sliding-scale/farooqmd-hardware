// Split payment (cash + bank): the bank part as typed, and what that leaves in cash.
export function splitParts(bankText: string, total: number) {
  const bank = bankText.trim() === "" ? 0 : Number(bankText);
  const cash = Number.isFinite(bank) ? Math.max(0, Math.round((total - bank) * 100) / 100) : total;
  return { bank, cash };
}

// The message to show when the bank part of a split cannot be saved, or "" when it can.
export function splitBankError(bankText: string, total: number) {
  const { bank } = splitParts(bankText, total);
  if (!Number.isFinite(bank) || bank <= 0) return "Enter the amount paid by bank.";
  if (bank - total > 0.001) return "Bank amount is more than the amount paid.";
  return "";
}
