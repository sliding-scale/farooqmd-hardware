import { bankOptionLabel } from "../pages/sales/options";
import { ACCOUNT_PREFIX, type PaymentSource } from "./bankChoice";

export function PaymentSourceSelect({ source, className }: { source: PaymentSource; className: string }) {
  return (
    <select
      aria-label="Payment method"
      value={source.value}
      onChange={(event) => source.setValue(event.target.value)}
      className={className}
    >
      <option value="cash">Cash</option>
      <option value="bank">Bank</option>
      {source.banks.length > 0 ? (
        <optgroup label="Your bank accounts">
          {source.banks.map((option) => (
            <option key={option.key} value={`${ACCOUNT_PREFIX}${option.key}`}>
              {bankOptionLabel(option)}
            </option>
          ))}
        </optgroup>
      ) : null}
    </select>
  );
}
