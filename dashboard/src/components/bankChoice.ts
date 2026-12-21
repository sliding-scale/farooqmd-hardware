import { useState } from "react";
import { api, useQuery } from "../lib/localApi";
import type { BankOption } from "../pages/sales/options";

// Bank ledgers find an account by its bank name or account title, so save whichever of the
// two points at this account alone.
export function bankNameFor(option: BankOption, options: BankOption[]) {
  const hits = (needle: string) =>
    options.filter(
      (item) => item.bankName.trim().toLowerCase() === needle || item.accountTitle.trim().toLowerCase() === needle,
    ).length;
  const bank = option.bankName.trim().toLowerCase();
  if (hits(bank) === 1) return option.bankName.trim();
  const title = option.accountTitle.trim().toLowerCase();
  if (title && hits(title) === 1) return option.accountTitle.trim();
  return option.bankName.trim();
}

export type BankChoice = {
  banks: BankOption[];
  key: string;
  setKey: (key: string) => void;
  // The name to save on the record; empty when no bank account has been added.
  bankName: string;
};

// The bank account picked for a payment. Starts on the account named by savedBankName, else the newest account.
export function useBankChoice(savedBankName?: string): BankChoice {
  const options = useQuery(api.invoices.bankOptions);
  const banks: BankOption[] = options ?? [];
  const [picked, setPicked] = useState("");
  const saved = savedBankName
    ? banks.find((option) => bankNameFor(option, banks).toLowerCase() === savedBankName.trim().toLowerCase())
    : undefined;
  const key = picked || saved?.key || banks[0]?.key || "";
  const option = banks.find((item) => item.key === key);
  return { banks, key, setKey: setPicked, bankName: option ? bankNameFor(option, banks) : "" };
}

// One choice for how money moved: cash, bank with no account named, or one of the added accounts.
export const ACCOUNT_PREFIX = "account:";

// Split (cash + bank) in a payment source: saved as "cash" plus a bank amount.
export const SPLIT_SOURCE = "split";

export type PaymentSource = {
  banks: BankOption[];
  value: string;
  setValue: (value: string) => void;
  method: "cash" | "bank";
  // True when "Split (Cash + Bank)" is chosen; method is then "cash".
  split: boolean;
  // The bank account's name to save; undefined for cash or plain "Bank".
  bankName: string | undefined;
};

export function usePaymentSource(saved?: { method?: string; bankName?: string; bankAmount?: number }): PaymentSource {
  const options = useQuery(api.invoices.bankOptions);
  const banks: BankOption[] = options ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const savedAccount = saved?.bankName
    ? banks.find((option) => bankNameFor(option, banks).toLowerCase() === saved.bankName?.trim().toLowerCase())
    : undefined;
  const savedValue =
    (saved?.bankAmount ?? 0) > 0
      ? SPLIT_SOURCE
      : !saved?.method || saved.method === "cash"
        ? "cash"
        : savedAccount
          ? `${ACCOUNT_PREFIX}${savedAccount.key}`
          : "bank";
  const value = picked ?? savedValue;
  const account = value.startsWith(ACCOUNT_PREFIX)
    ? banks.find((option) => option.key === value.slice(ACCOUNT_PREFIX.length))
    : undefined;
  return {
    banks,
    value,
    setValue: setPicked,
    method: value === "cash" || value === SPLIT_SOURCE ? "cash" : "bank",
    split: value === SPLIT_SOURCE,
    bankName: account ? bankNameFor(account, banks) : undefined,
  };
}
