export const adjustmentReasons = [
  { value: "damage", label: "Damage" },
  { value: "count", label: "Stock count" },
  { value: "expiry", label: "Expiry" },
  { value: "return", label: "Return" },
  { value: "loss", label: "Loss" },
  { value: "found", label: "Found stock" },
  { value: "other", label: "Other" },
] as const;

export type AdjustmentReason = (typeof adjustmentReasons)[number]["value"];

export function reasonLabel(value: string) {
  return adjustmentReasons.find((reason) => reason.value === value)?.label ?? value;
}

export function reasonClass(value: string) {
  if (value === "return" || value === "found") return "bg-emerald-50 text-emerald-700";
  if (value === "damage" || value === "loss") return "bg-rose-50 text-rose-700";
  if (value === "expiry") return "bg-amber-50 text-amber-700";
  if (value === "count") return "bg-blue-50 text-blue-700";
  return "bg-slate-100 text-slate-600";
}
