import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { ProductPicker } from "../../components/ProductPicker";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, lineAmount, todayInput } from "../sales/format";
import {
  purchaseRefundMethods,
  purchaseReturnReasons,
  splitPayment,
  splitPaymentLabel,
  type PurchaseRefundMethod,
} from "../sales/options";
import { SplitAmounts } from "../../components/SplitAmounts";
import { emptySplit, splitBank, splitError, type SplitDraft } from "../../components/splitPayment";
import { BankSelect } from "../../components/BankSelect";
import { useBankChoice } from "../../components/bankChoice";
import { Select } from "../../components/Select";

type LineDraft = {
  key: string;
  productId: string;
  qty: string;
  rate: string;
  reason: string;
  deduct: boolean;
};

function blankLine(key: string): LineDraft {
  return { key, productId: "", qty: "1", rate: "", reason: "", deduct: true };
}

// partyId and onDone let another screen (the vendor ledger) open this form for one vendor.
export function NewPurchaseReturnPage({ partyId, onDone }: { partyId?: string; onDone?: () => void } = {}) {
  const parties = useQuery(api.parties.list);
  const products = useQuery(api.products.list);
  const createReturn = useMutation(api.purchaseReturns.create);
  const navigate = useNavigate();
  const [vendorId, setVendorId] = useState(partyId ?? "");
  const finish = () => (onDone ? onDone() : navigate("/purchases/returns"));
  const [date, setDate] = useState(() => todayInput());
  const [method, setMethod] = useState<PurchaseRefundMethod | typeof splitPayment>("credit");
  // Split refund (cash + bank): the part received into the bank.
  const [refundBank, setRefundBank] = useState<SplitDraft>(emptySplit);
  const bankChoice = useBankChoice();
  const split = method === splitPayment;
  const refundToBank = method === "bank" || method === "transfer" || split;
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>(() => [blankLine("line-1")]);
  const [nextKey, setNextKey] = useState(2);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const selectedVendor = vendorId ? (vendorId as Id<"parties">) : undefined;
  const payables = useQuery(api.purchases.payables, selectedVendor ? { vendorId: selectedVendor } : "skip");
  const vendors = [...(parties ?? [])]
    .filter((party) => !party.isWalkIn && party.type !== "customer" && (party.isActive || party._id === vendorId))
    .sort((a, b) => a.name.localeCompare(b.name));
  const catalog = [...(products ?? [])]
    .filter((product) => product.isActive)
    .sort((a, b) => a.name.localeCompare(b.name));
  const returnAmount = lines.reduce((sum, line) => sum + (line.productId ? lineAmount(line.qty, line.rate) : 0), 0);
  const balanceReady = !vendorId || payables != null;
  // A refund in cash or into a bank settles the return, so only credit lowers what the shop owes.
  const after = (payables?.balance ?? 0) - (method === "credit" ? returnAmount : 0);

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function chooseProduct(key: string, productId: string) {
    const product = catalog.find((item) => item._id === productId);
    updateLine(key, { productId, rate: product ? String(product.costPrice) : "" });
  }

  async function save() {
    if (!selectedVendor || !payables) {
      setError("Choose a vendor.");
      return;
    }
    const when = dateInputToMillis(date);
    if (!Number.isFinite(when)) {
      setError("Choose a return date.");
      return;
    }
    const filled = lines.filter((line) => line.productId);
    if (filled.length === 0) {
      setError("Add at least one product.");
      return;
    }
    if (filled.some((line) => !Number.isFinite(Number(line.qty)) || Number(line.qty) <= 0)) {
      setError("Quantity must be more than zero.");
      return;
    }
    if (filled.some((line) => line.rate.trim() === "" || !Number.isFinite(Number(line.rate)) || Number(line.rate) < 0)) {
      setError("Enter a rate for each product.");
      return;
    }
    if (filled.some((line) => !line.reason)) {
      setError("Choose a reason for each product.");
      return;
    }
    if (split) {
      const message = splitError(refundBank, Math.round(returnAmount * 100) / 100);
      if (message) {
        setError(message);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      await createReturn({
        vendorId: selectedVendor,
        date: when,
        refundMethod: split ? "cash" : method,
        bankName: refundToBank ? bankChoice.bankName || undefined : undefined,
        bankAmount: split ? splitBank(refundBank, Math.round(returnAmount * 100) / 100) : undefined,
        notes,
        lines: filled.map((line) => ({
          productId: line.productId as Id<"products">,
          qty: Number(line.qty),
          rate: Number(line.rate),
          reason: line.reason,
          deduct: line.deduct,
        })),
      });
      finish();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this return."));
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New purchase return</h1>
        <p className="mt-1 text-sm text-slate-500">Send items back to a vendor and reduce what you owe.</p>
      </div>

      <div className="mt-5 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
            <label className="block">
              <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Vendor</span>
              <Select
                aria-label="Vendor"
                value={vendorId}
                onChange={(event) => setVendorId(event.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
              >
                <option value="">Select vendor...</option>
                {vendors.map((party) => (
                  <option key={party._id} value={party._id}>
                    {party.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Return date</span>
              <input
                aria-label="Return date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Refund method</span>
              <Select
                aria-label="Refund method"
                value={method}
                onChange={(event) => setMethod(event.target.value as PurchaseRefundMethod | typeof splitPayment)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
              >
                {purchaseRefundMethods.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
                <option value={splitPayment}>{splitPaymentLabel}</option>
              </Select>
            </label>
            {refundToBank ? (
              <BankSelect
                choice={bankChoice}
                label="Refunded into bank"
                labelClassName="text-[11px] font-medium tracking-wide text-slate-400 uppercase"
                allowUnassigned={split}
              />
            ) : null}
            {split ? (
              <SplitAmounts
                className="contents"
                value={refundBank}
                onChange={setRefundBank}
                total={Math.round(returnAmount * 100) / 100}
                cashLabel="Received in cash"
                bankLabel="Received by bank"
                labelClassName="text-[11px] font-medium tracking-wide text-slate-400 uppercase"
              />
            ) : null}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-800">Return items</h2>
              <button
                type="button"
                onClick={() => {
                  setLines((current) => [...current, blankLine(`line-${nextKey}`)]);
                  setNextKey((current) => current + 1);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-[#1e4bb8] hover:bg-slate-50"
              >
                <Plus className="size-4" />
                Add item
              </button>
            </div>
            <SlideTable className="mt-3">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-2 py-2 font-medium">Product</th>
                    <th className="w-20 px-2 py-2 font-medium">Qty</th>
                    <th className="w-28 px-2 py-2 font-medium">Rate</th>
                    <th className="w-28 px-2 py-2 text-right font-medium">Amount</th>
                    <th className="w-36 px-2 py-2 font-medium">Reason</th>
                    <th className="w-16 px-2 py-2 text-center font-medium">Deduct</th>
                    <th className="w-10 px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={line.key} className="border-t border-slate-100">
                      <td className="px-2 py-2">
                        <ProductPicker
                          value={line.productId}
                          options={catalog}
                          placeholder="Select..."
                          onChange={(productId) => chooseProduct(line.key, productId)}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          aria-label="Quantity"
                          inputMode="decimal"
                          value={line.qty}
                          onChange={(event) => updateLine(line.key, { qty: event.target.value })}
                          className="h-9 w-full rounded-lg border border-slate-200 px-2 text-sm outline-none focus:border-[#1e4bb8]"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          aria-label="Rate"
                          inputMode="decimal"
                          value={line.rate}
                          onChange={(event) => updateLine(line.key, { rate: event.target.value })}
                          className="h-9 w-full rounded-lg border border-slate-200 px-2 text-sm outline-none focus:border-[#1e4bb8]"
                        />
                      </td>
                      <td className="px-2 py-2 text-right text-slate-700">
                        {formatMoney(line.productId ? lineAmount(line.qty, line.rate) : 0)}
                      </td>
                      <td className="px-2 py-2">
                        <Select
                          aria-label="Reason"
                          value={line.reason}
                          onChange={(event) => updateLine(line.key, { reason: event.target.value })}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                        >
                          <option value="">Select...</option>
                          {purchaseReturnReasons.map((reason) => (
                            <option key={reason} value={reason}>
                              {reason}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-2 py-2 text-center">
                        <input
                          aria-label="Deduct from stock"
                          type="checkbox"
                          checked={line.deduct}
                          onChange={(event) => updateLine(line.key, { deduct: event.target.checked })}
                          className="size-4 accent-[#1e4bb8]"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          aria-label="Delete line"
                          onClick={() =>
                            setLines((current) =>
                              current.length === 1 ? [blankLine("line-1")] : current.filter((item) => item.key !== line.key),
                            )
                          }
                          className="inline-flex size-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SlideTable>
            <p className="mt-3 text-right text-sm text-slate-600">
              Total return amount: <span className="font-semibold text-slate-900">{formatMoney(returnAmount)}</span>
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <label className="block rounded-2xl border border-slate-200 bg-white p-4">
            <span className="text-sm font-semibold text-slate-800">Additional notes</span>
            <textarea
              aria-label="Additional notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Any notes about this return..."
              rows={4}
              className="mt-2 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
            />
          </label>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-800">Vendor balance summary</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Current payable</dt>
                <dd className="font-medium text-slate-800">{balanceReady ? formatMoney(payables?.balance ?? 0) : "—"}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Return amount</dt>
                <dd className="font-medium text-rose-600">
                  {returnAmount > 0 ? `-${formatMoney(returnAmount)}` : formatMoney(0)}
                </dd>
              </div>
              {method !== "credit" && returnAmount > 0 ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Refund received</dt>
                  <dd className="font-medium text-emerald-600">+{formatMoney(returnAmount)}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2">
                <dt className="text-slate-700">After return</dt>
                <dd className="font-semibold text-slate-900">{balanceReady ? formatMoney(after) : "—"}</dd>
              </div>
            </dl>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="h-11 w-full rounded-lg bg-[#1e4bb8] text-sm font-medium text-white hover:bg-[#183f9a] disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save return"}
          </button>
          <button
            type="button"
            onClick={finish}
            className="h-11 w-full rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}
