import type { FunctionReference } from "convex/server";

export type LedgerType = "Sale" | "Payment In" | "Payment Out";

export type LedgerRow = {
  id: string;
  date: number;
  type: LedgerType;
  description: string;
  amount: number;
};

export type BankAccount = {
  id: string;
  bankName: string;
  accountTitle: string;
  accountNumber: string;
  openingBalance: number;
  asOfDate: number;
  currentBalance: number;
  transactions: LedgerRow[];
};

export type FinanceOverview = {
  banks: BankAccount[];
  /** Bank or transfer sales made when no matching bank account existed. */
  unassignedBank: BankAccount | null;
  totalInBanks: number;
  cash: {
    openingAmount: number;
    asOfDate: number;
    currentBalance: number;
    totalIn: number;
    totalOut: number;
    transactions: LedgerRow[];
  };
};

function asQuery<Args extends Record<string, unknown>, Result>(name: string) {
  return { functionName: name } as unknown as FunctionReference<"query", "public", Args, Result>;
}

function asMutation<Args extends Record<string, unknown>>(name: string) {
  return { functionName: name } as unknown as FunctionReference<"mutation", "public", Args, null>;
}

export const financeApi = {
  overview: asQuery<Record<string, unknown>, FinanceOverview>("finance:overview"),
  createBank: asMutation<{
    bankName: string;
    accountTitle: string | undefined;
    accountNumber: string | undefined;
    openingBalance: number;
    asOfDate: number;
  }>("finance:createBank"),
  removeBank: asMutation<{ id: string }>("finance:removeBank"),
  setCashOpening: asMutation<{ openingAmount: number; asOfDate: number }>("finance:setCashOpening"),
  adjustCash: asMutation<{
    direction: "in" | "out";
    amount: number;
    date: number;
    description: string | undefined;
  }>("finance:adjustCash"),
  adjustBank: asMutation<{
    accountId: string;
    direction: "in" | "out";
    amount: number;
    date: number;
    description: string | undefined;
  }>("finance:adjustBank"),
  transfer: asMutation<{
    kind: "bank_to_cash" | "cash_to_bank" | "bank_to_bank";
    accountId: string;
    counterAccountId: string | undefined;
    amount: number;
    date: number;
    description: string | undefined;
  }>("finance:transfer"),
};
