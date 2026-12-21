// Split payment (cash + bank). The person types either the cash or the bank part; the other
// part is what that leaves of the total, so the two always add up to it.
export type SplitDraft = { last: "cash" | "bank"; text: string };

export const emptySplit: SplitDraft = { last: "bank", text: "" };

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

// The split saved earlier: its bank part, with cash worked out from the total.
export function splitFromBank(bankAmount: number | undefined): SplitDraft {
  return bankAmount && bankAmount > 0 ? { last: "bank", text: String(bankAmount) } : emptySplit;
}

export function splitAmounts(draft: SplitDraft, total: number) {
  const typed = draft.text.trim() === "" ? 0 : Number(draft.text);
  const other = Number.isFinite(typed) ? roundMoney(total - typed) : total;
  return draft.last === "bank" ? { bank: typed, cash: other } : { cash: typed, bank: other };
}

// The message to show when a split cannot be saved, or "" when it can.
export function splitError(draft: SplitDraft, total: number) {
  const { cash, bank } = splitAmounts(draft, total);
  if (!Number.isFinite(cash) || !Number.isFinite(bank)) return "Cash and bank amounts must be numbers.";
  if (cash < -0.001 || bank < -0.001) return "Cash and bank cannot be more than the amount paid.";
  if (bank <= 0) return "Enter the amount paid by bank.";
  return "";
}

// The bank part to save for a split.
export function splitBank(draft: SplitDraft, total: number) {
  return roundMoney(splitAmounts(draft, total).bank);
}
