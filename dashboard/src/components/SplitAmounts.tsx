import { splitAmounts, type SplitDraft } from "./splitPayment";

// Cash and bank boxes for a split payment, as on the POS. Typing one fills the other with
// what is left of the total.
export function SplitAmounts({
  value,
  onChange,
  total,
  bankLabel = "Bank amount (Rs.)",
  cashLabel = "Cash amount (Rs.)",
  labelClassName = "text-xs font-medium tracking-wide text-slate-500",
  inputClassName = "mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]",
  className = "grid grid-cols-2 gap-3",
}: {
  value: SplitDraft;
  onChange: (value: SplitDraft) => void;
  total: number;
  bankLabel?: string;
  cashLabel?: string;
  labelClassName?: string;
  inputClassName?: string;
  className?: string;
}) {
  const parts = splitAmounts(value, total);
  const shown = (field: "cash" | "bank") => {
    if (value.last === field) return value.text;
    if (value.text.trim() === "") return "";
    const amount = parts[field];
    return Number.isFinite(amount) ? String(amount) : "";
  };
  return (
    <div className={className}>
      <label className="block">
        <span className={labelClassName}>{cashLabel}</span>
        <input
          aria-label="Cash amount"
          inputMode="decimal"
          value={shown("cash")}
          onChange={(event) => onChange({ last: "cash", text: event.target.value })}
          placeholder="0"
          className={inputClassName}
        />
      </label>
      <label className="block">
        <span className={labelClassName}>{bankLabel}</span>
        <input
          aria-label="Bank amount"
          inputMode="decimal"
          value={shown("bank")}
          onChange={(event) => onChange({ last: "bank", text: event.target.value })}
          placeholder="0"
          className={inputClassName}
        />
      </label>
    </div>
  );
}
