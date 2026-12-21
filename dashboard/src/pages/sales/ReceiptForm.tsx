import { useState } from "react";
import { BankSelect } from "../../components/BankSelect";
import { useBankChoice } from "../../components/bankChoice";
import { Select } from "../../components/Select";
import { SlideTable } from "../../components/SlideTable";
import { api, useMutation, useQuery } from "../../lib/localApi";
import { formatMoney } from "../../lib/money";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import {
  dateInputToMillis,
  errorMessage,
  formatDate,
  todayInput,
} from "./format";
import { paymentMethods, splitPayment, splitPaymentLabel, type PaymentMethod } from "./options";
import { SplitAmounts } from "../../components/SplitAmounts";
import { emptySplit, splitBank, splitError, type SplitDraft } from "../../components/splitPayment";

function amountOf(value: string) {
  if (value.trim() === "") return 0;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : Number.NaN;
}

// Money received from one customer, applied to their unpaid invoices (oldest first).
// Opened from the customer ledger; onDone hands control back after saving or cancelling.
export function ReceiptForm({
  customerId,
  onDone,
}: {
  customerId: string;
  onDone: () => void;
}) {
  const open = useQuery(api.invoices.openInvoices, {
    customerId: customerId as Id<"parties">,
  });
  const receive = useMutation(api.invoices.receivePayment);
  const bankChoice = useBankChoice();
  const [date, setDate] = useState(() => todayInput());
  const [method, setMethod] = useState<PaymentMethod | typeof splitPayment>("cash");
  // Split (cash + bank): the part received by bank.
  const [bankAmount, setBankAmount] = useState<SplitDraft>(emptySplit);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [parts, setParts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const invoices = open?.invoices ?? [];
  const applied = Object.values(parts).reduce(
    (sum, value) => sum + (amountOf(value) || 0),
    0,
  );
  const needsBank = method !== "cash";

  function setPart(id: string, value: string, openBalance: number) {
    const next = { ...parts, [id]: value };
    setParts(next);
    const total = Object.values(next).reduce(
      (sum, item) => sum + (amountOf(item) || 0),
      0,
    );
    setAmount(total ? String(Math.round(total * 100) / 100) : "");
    setError(
      value.trim() !== "" && amountOf(value) - openBalance > 0.001
        ? "A receipt cannot be more than the open balance."
        : "",
    );
  }

  function spread(value: string) {
    setAmount(value);
    setError("");
    const total = amountOf(value);
    if (!Number.isFinite(total) || total < 0) return;
    let left = total;
    const next: Record<string, string> = {};
    for (const invoice of invoices) {
      if (left <= 0.001) break;
      const take = Math.min(invoice.open, left);
      next[invoice.id] = String(Math.round(take * 100) / 100);
      left = Math.round((left - take) * 100) / 100;
    }
    setParts(next);
    if (left > 0.001)
      setError(`Only ${formatMoney(total - left)} is owed on open invoices.`);
  }

  async function save() {
    const when = dateInputToMillis(date);
    if (!Number.isFinite(when)) {
      setError("Choose a receipt date.");
      return;
    }
    const lines = invoices
      .map((invoice) => ({
        invoiceId: invoice.id,
        amount: amountOf(parts[invoice.id] ?? ""),
      }))
      .filter((line) => line.amount !== 0);
    if (
      lines.some((line) => !Number.isFinite(line.amount) || line.amount < 0)
    ) {
      setError("Receipt amounts must be numbers.");
      return;
    }
    if (lines.length === 0) {
      setError("Enter an amount on at least one invoice.");
      return;
    }
    const split = method === splitPayment;
    const total = Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
    if (split) {
      const message = splitError(bankAmount, total);
      if (message) {
        setError(message);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      await receive({
        customerId: customerId as Id<"parties">,
        date: when,
        method: split ? "cash" : method,
        bankName: needsBank ? bankChoice.bankName : "",
        bankAmount: split ? splitBank(bankAmount, total) : undefined,
        reference,
        note,
        lines: lines.map((line) => ({
          invoiceId: line.invoiceId as Id<"invoices">,
          amount: line.amount,
        })),
      });
      onDone();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this receipt."));
      setSaving(false);
    }
  }

  const label =
    "text-[11px] font-medium tracking-wide text-slate-400 uppercase";
  const field =
    "mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700";

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
        Receipt
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        Record money received from {open?.name ?? "this customer"} against their
        unpaid invoices.
      </p>

      <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className={label}>Receipt date</span>
              <input
                aria-label="Receipt date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className={field}
              />
            </label>
            <label className="block">
              <span className={label}>Method</span>
              <Select
                aria-label="Receipt method"
                value={method}
                onChange={(event) =>
                  setMethod(event.target.value as PaymentMethod | typeof splitPayment)
                }
                className={field}
              >
                {paymentMethods.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
                <option value={splitPayment}>{splitPaymentLabel}</option>
              </Select>
            </label>
            <label className="block">
              <span className={label}>Reference #</span>
              <input
                aria-label="Reference number"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Ref #"
                className={`${field} outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]`}
              />
            </label>
            <label className="block">
              <span className={label}>Amount received</span>
              <input
                aria-label="Amount received"
                inputMode="decimal"
                value={amount}
                onChange={(event) => spread(event.target.value)}
                placeholder="0"
                className={`${field} text-right outline-none focus:border-[#1e4bb8]`}
              />
            </label>
            {needsBank ? (
              <BankSelect
                choice={bankChoice}
                label="Bank"
                labelClassName={label}
                allowUnassigned={method === splitPayment}
              />
            ) : null}
            {method === splitPayment ? (
              <SplitAmounts
                className="contents"
                value={bankAmount}
                onChange={setBankAmount}
                total={Math.round(applied * 100) / 100}
                cashLabel="Cash amount"
                bankLabel="Bank amount"
                labelClassName={label}
                inputClassName={`${field} text-right outline-none focus:border-[#1e4bb8]`}
              />
            ) : null}
          </div>
          <div className="text-right">
            <p className={label}>Customer balance</p>
            <p className="text-2xl font-bold text-[#1e4bb8]">
              {open ? formatMoney(open.balance) : "—"}
            </p>
            <p className="text-sm font-medium text-emerald-600">
              After receipt: {open ? formatMoney(open.balance - applied) : "—"}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <SlideTable>
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-3 font-medium">Invoice</th>
                <th className="px-3 py-3 font-medium">Date</th>
                <th className="px-3 py-3 text-right font-medium">Total</th>
                <th className="px-3 py-3 text-right font-medium">
                  Open balance
                </th>
                <th className="w-36 px-3 py-3 text-right font-medium">
                  Received
                </th>
              </tr>
            </thead>
            <tbody>
              {open === undefined ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-3 py-12 text-center text-slate-500"
                  >
                    Loading invoices...
                  </td>
                </tr>
              ) : invoices.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-3 py-12 text-center text-slate-500"
                  >
                    This customer has no unpaid invoices.
                  </td>
                </tr>
              ) : (
                invoices.map((invoice) => (
                  <tr key={invoice.id} className="border-t border-slate-100">
                    <td className="px-3 py-3 font-medium text-[#1e4bb8]">
                      {invoice.number}
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      {formatDate(invoice.date)}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-700">
                      {formatMoney(invoice.total)}
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-slate-800">
                      {formatMoney(invoice.open)}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <input
                        aria-label={`Received for ${invoice.number}`}
                        inputMode="decimal"
                        value={parts[invoice.id] ?? ""}
                        onChange={(event) =>
                          setPart(invoice.id, event.target.value, invoice.open)
                        }
                        className="h-9 w-28 rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </SlideTable>
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <label className="block min-w-64 flex-1">
          <span className={label}>Memo</span>
          <input
            aria-label="Memo"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Add a note for this receipt..."
            className={`${field} outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]`}
          />
        </label>
        <div className="flex items-center gap-3">
          <p className="text-sm text-slate-600">
            Total received:{" "}
            <span className="font-semibold text-slate-900">
              {formatMoney(applied)}
            </span>
          </p>
          <button
            type="button"
            onClick={onDone}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || invoices.length === 0}
            onClick={() => void save()}
            className="rounded-lg bg-[#1e4bb8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#183f9a] disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save receipt"}
          </button>
        </div>
      </div>
      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
    </div>
  );
}
