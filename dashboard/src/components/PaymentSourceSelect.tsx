import { bankOptionLabel } from "../pages/sales/options";
import { ACCOUNT_PREFIX, type PaymentSource } from "./bankChoice";
import { Select } from "./Select";

export function PaymentSourceSelect({ source, className }: { source: PaymentSource; className: string }) {
  return (
    <Select
      aria-label="Payment method"
      value={source.value}
      onChange={(event) => source.setValue(event.target.value)}
      className={className}
    >
      <option value="cash">Cash</option>
      <option value="bank">Bank</option>
      {source.banks.map((option) => (
        <option key={option.key} value={`${ACCOUNT_PREFIX}${option.key}`}>
          {bankOptionLabel(option)}
        </option>
      ))}
    </Select>
  );
}
