export const paymentMethods = [
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank" },
] as const;

export type PaymentMethod = (typeof paymentMethods)[number]["value"];
