import { formatMoney } from "../lib/money";
import { splitParts } from "./splitPayment";

// The bank amount box for a split payment, with the cash part worked out underneath.
export function SplitBankAmount({
  value,
  onChange,
  total,
  label = "Bank amount (Rs.)",
  labelClassName = "text-xs font-medium tracking-wide text-slate-500",
  inputClassName = "mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]",
  className = "block",
}: {
  value: string;
  onChange: (value: string) => void;
  total: number;
  label?: string;
  labelClassName?: string;
  inputClassName?: string;
  className?: string;
}) {
  const { cash } = splitParts(value, total);
  return (
    <label className={className}>
      <span className={labelClassName}>{label}</span>
      <input
        aria-label="Bank amount"
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="0"
        className={inputClassName}
      />
      <span className="mt-1 block text-xs font-normal text-slate-500">Cash: {formatMoney(cash)}</span>
    </label>
  );
}
