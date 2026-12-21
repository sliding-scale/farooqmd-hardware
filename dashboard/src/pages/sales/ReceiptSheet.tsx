import { createPortal } from "react-dom";
import { formatMoney } from "../../lib/money";
import { formatQty } from "./format";
import { priceListLabel } from "./options";
import { amountOf, billOf, lineAmount, lineRate, printReceiptNow } from "./receipt";

// The small 80mm roll receipt, shared by the POS screen and the invoice form.

export type ReceiptLine = {
  productId: string;
  name: string;
  qty: number;
  price: string;
  // Invoice form only: a note under the product and a discount off the line.
  description?: string;
  discount?: number;
};

export type Receipt = {
  number: string;
  printedAt: number;
  // Leave the time off when the receipt is for an earlier day.
  hideTime?: boolean;
  priceList: "retail" | "wholesale";
  customerName: string;
  billingAddress: string;
  paymentLabel: string;
  cashReceived: string;
  // Split payment only: the bank part and the account it went into.
  bankPaid?: number;
  bankLabel?: string;
  lines: ReceiptLine[];
  otherCharges: string;
  discount: string;
  notes: string;
  // Replaces "Thank you for your purchase!" when given.
  message?: string;
};

// The receipt over the page, with Close and Print. Rendered on <body> so printing shows only the receipt.
export function ReceiptOverlay({
  receipt,
  onClose,
  closeLabel = "Close",
}: {
  receipt: Receipt;
  onClose: () => void;
  closeLabel?: string;
}) {
  return createPortal(
    <div className="receipt-print-root fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-900/40 p-4">
      <div className="w-[80mm] max-w-full">
        <div className="receipt-actions mb-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
          >
            {closeLabel}
          </button>
          <button
            type="button"
            onClick={printReceiptNow}
            className="rounded-lg bg-[#1e4bb8] px-3 py-1.5 text-sm font-medium text-white"
          >
            Print
          </button>
        </div>
        <ReceiptSheet receipt={receipt} />
      </div>
    </div>,
    document.body,
  );
}

export function ReceiptSheet({ receipt }: { receipt: Receipt }) {
  const bill = billOf(receipt.lines, receipt.otherCharges, receipt.discount);
  const bank = receipt.bankPaid ?? 0;
  const cashDue = Math.max(0, Math.round((bill.total - bank) * 100) / 100);
  const received = amountOf(receipt.cashReceived);
  const cashGiven = receipt.cashReceived.trim() === "" || !Number.isFinite(received) ? null : received;
  const change = cashGiven === null ? null : Math.round((cashGiven - cashDue) * 100) / 100;
  // Cash kept for the bill: all that was due when the box was left empty, otherwise what was handed over up to that.
  const cashTaken = cashGiven === null ? cashDue : Math.min(cashDue, cashGiven);
  const printed = new Date(receipt.printedAt);
  const rule = <div className="my-2 border-t border-dashed border-slate-400" />;
  return (
    <article className="receipt-sheet mx-auto w-[72mm] bg-white px-3 py-4 font-mono text-[11px] leading-snug text-black shadow-xl">
      <div className="text-center">
        <p className="text-sm font-bold uppercase tracking-wide">FarooqMD Hardware</p>
        <p>Sales Receipt</p>
      </div>
      {rule}
      <div className="space-y-0.5">
        <Row label="Receipt" value={receipt.number} />
        <Row
          label="Date"
          value={
            receipt.hideTime
              ? printed.toLocaleDateString("en-GB")
              : `${printed.toLocaleDateString("en-GB")} ${printed.toLocaleTimeString("en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}`
          }
        />
        <Row label="Customer" value={receipt.customerName} />
        {receipt.billingAddress ? <p className="break-words">{receipt.billingAddress}</p> : null}
        <Row label="Sale type" value={priceListLabel(receipt.priceList)} />
        <Row label="Payment" value={receipt.paymentLabel} />
      </div>
      {rule}
      <div className="space-y-1.5">
        {receipt.lines.map((line, index) => (
          <div key={`${line.productId}-${index}`}>
            <p className="break-words">{line.name}</p>
            {line.description ? <p className="break-words">{line.description}</p> : null}
            <div className="flex justify-between gap-2">
              <span>
                {formatQty(line.qty)} x {formatMoney(lineRate(line))}
                {line.discount && line.discount > 0 ? ` -${formatMoney(line.discount)}` : ""}
              </span>
              <span>{formatMoney(lineAmount(line))}</span>
            </div>
          </div>
        ))}
      </div>
      {rule}
      <div className="space-y-0.5">
        <Row label={`Subtotal (${formatQty(bill.quantity)})`} value={formatMoney(bill.subtotal)} />
        {bill.charges !== 0 ? <Row label="Other charges" value={formatMoney(bill.charges)} /> : null}
        {bill.discount > 0 ? <Row label="Discount" value={`-${formatMoney(bill.discount)}`} /> : null}
        <div className="flex justify-between gap-2 pt-1 text-[13px] font-bold">
          <span>TOTAL</span>
          <span>{formatMoney(bill.total)}</span>
        </div>
        {receipt.bankPaid !== undefined ? (
          <>
            <Row label="Paid by bank" value={formatMoney(bank)} />
            <Row label="Cash" value={formatMoney(cashTaken)} />
            {cashGiven !== null && cashGiven !== cashTaken ? (
              <Row label="Cash received" value={formatMoney(cashGiven)} />
            ) : null}
          </>
        ) : null}
        {change !== null ? (
          <>
            <Row label="Paid" value={formatMoney(receipt.bankPaid !== undefined ? bank + (cashGiven ?? 0) : received)} />
            {change < 0 ? (
              <div className="flex justify-between gap-2 font-bold">
                <span>Balance due</span>
                <span>{formatMoney(-change)}</span>
              </div>
            ) : (
              <Row label="Change" value={formatMoney(change)} />
            )}
          </>
        ) : null}
      </div>
      {receipt.notes.trim() ? (
        <>
          {rule}
          <p className="break-words">{receipt.notes.trim()}</p>
        </>
      ) : null}
      {rule}
      <p className="text-center">{receipt.message?.trim() || "Thank you for your purchase!"}</p>
      <p className="text-center">Please keep this receipt.</p>
    </article>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="shrink-0">{label}</span>
      <span className="min-w-0 break-words text-right">{value}</span>
    </div>
  );
}
