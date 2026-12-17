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
