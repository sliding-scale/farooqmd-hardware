export const paymentMethods = [
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank" },
  { value: "transfer", label: "Account transfer" },
] as const;

export type PaymentMethod = (typeof paymentMethods)[number]["value"];

export function paymentLabel(value: string) {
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
  return purchaseRefundMethods.find((item) => item.value === value)?.label ?? "—";
}
