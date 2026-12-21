export const paymentMethods = [
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank Transfer" },
  { value: "transfer", label: "Account Transfer" },
] as const;

export type PaymentMethod = (typeof paymentMethods)[number]["value"];

// Split payment: part paid into one bank account, the rest in cash. Saved as "cash" plus a bank amount.
export const splitPayment = "split";
export const splitPaymentLabel = "Split (Cash + Bank)";
// With no bank account added, the bank part of a split is kept as unassigned bank money.
export const unassignedBankLabel = "Unassigned bank account";

export function paymentLabel(value: string) {
  if (value === splitPayment) return splitPaymentLabel;
  return paymentMethods.find((item) => item.value === value)?.label ?? "—";
}

export const refundMethods = [
  { value: "cash", label: "Cash refund" },
  { value: "transfer", label: "Account transfer" },
  { value: "credit", label: "Store credit" },
] as const;

export const returnReasons = ["Damaged", "Wrong item", "Changed mind", "Other"] as const;

export type RefundMethod = (typeof refundMethods)[number]["value"];

export function refundLabel(value: string) {
  if (value === splitPayment) return splitPaymentLabel;
  return refundMethods.find((item) => item.value === value)?.label ?? "—";
}

export const purchaseRefundMethods = [
  { value: "credit", label: "Credit to account" },
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank" },
  { value: "transfer", label: "Account transfer" },
] as const;

export type PurchaseRefundMethod = (typeof purchaseRefundMethods)[number]["value"];

export const purchaseReturnReasons = ["Damaged", "Wrong item", "Defective", "Other"] as const;

export function purchaseRefundLabel(value: string) {
  if (value === splitPayment) return splitPaymentLabel;
  return purchaseRefundMethods.find((item) => item.value === value)?.label ?? "—";
}

export type BankOption = { key: string; bankName: string; accountTitle: string; accountNumber: string };

export function bankOptionLabel(option: BankOption) {
  const parts = [option.bankName];
  if (option.accountTitle) parts.push(option.accountTitle);
  return parts.join(" · ");
}

export function priceListLabel(value: string | undefined) {
  return value === "wholesale" ? "Wholesale" : "Retail";
}
