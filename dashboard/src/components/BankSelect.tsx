import { bankOptionLabel, unassignedBankLabel } from "../pages/sales/options";
import type { BankChoice } from "./bankChoice";
import { Select } from "./Select";

export function BankSelect({
  choice,
  label = "Bank account",
  labelClassName = "text-xs font-medium tracking-wide text-slate-500",
  selectClassName = "mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700",
  className = "block",
  allowUnassigned = false,
}: {
  choice: BankChoice;
  label?: string;
  labelClassName?: string;
  selectClassName?: string;
  className?: string;
  // With no bank account added, offer "Unassigned bank account" (as the POS does) instead of a note.
  allowUnassigned?: boolean;
}) {
  return (
    <label className={className}>
      <span className={labelClassName}>{label}</span>
      {choice.banks.length === 0 && allowUnassigned ? (
        <Select aria-label={label} value="" onChange={() => undefined} className={selectClassName}>
          <option value="">{unassignedBankLabel}</option>
        </Select>
      ) : choice.banks.length === 0 ? (
        <p className="mt-1.5 text-xs font-normal text-slate-400">
          No bank accounts added yet, so this is kept under unassigned bank money. Add one in Finance.
        </p>
      ) : (
        <Select
          aria-label={label}
          value={choice.key}
          onChange={(event) => choice.setKey(event.target.value)}
          className={selectClassName}
        >
          {choice.banks.map((option) => (
            <option key={option.key} value={option.key}>
              {bankOptionLabel(option)}
            </option>
          ))}
        </Select>
      )}
    </label>
  );
}
