export type LedgerSide = "customer" | "vendor";

// Returns that were paid back in cash or into a bank leave the party balance where it was:
// the return credit and the refund cancel out. Only a store-credit return reduces what is owed.
const refundedMethods: Record<LedgerSide, readonly string[]> = {
  customer: ["cash", "transfer"],
  vendor: ["cash", "bank", "transfer"],
};

export function isRefunded(side: LedgerSide, refundMethod: string | undefined) {
  return Boolean(refundMethod) && refundedMethods[side].includes(refundMethod ?? "");
}

// The part of these returns that counts against the party balance.
export function returnCredit(side: LedgerSide, returns: { total: number; refundMethod?: string }[]) {
  return returns.reduce((sum, row) => (isRefunded(side, row.refundMethod) ? sum : sum + row.total), 0);
}
