import { bankOptionLabel, splitPaymentLabel } from "../pages/sales/options";
import { ACCOUNT_PREFIX, SPLIT_SOURCE, type PaymentSource } from "./bankChoice";
import { Select } from "./Select";

// allowSplit adds "Split (Cash + Bank)"; the form then asks for the bank account and amount.
export function PaymentSourceSelect({
  source,
  className,
  allowSplit = false,
}: {
  source: PaymentSource;
  className: string;
  allowSplit?: boolean;
}) {
  return (
    <Select
      aria-label="Payment method"
      value={source.value}
      onChange={(event) => source.setValue(event.target.value)}
      className={className}
    >
      <option value="cash">Cash</option>
      <option value="bank">Bank</option>
      {allowSplit ? <option value={SPLIT_SOURCE}>{splitPaymentLabel}</option> : null}
      {source.banks.map((option) => (
        <option key={option.key} value={`${ACCOUNT_PREFIX}${option.key}`}>
          {bankOptionLabel(option)}
        </option>
      ))}
    </Select>
  );
}
