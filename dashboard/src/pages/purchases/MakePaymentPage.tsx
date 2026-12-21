import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { BankSelect } from "../../components/BankSelect";
import { useBankChoice } from "../../components/bankChoice";
import { useAuth } from "../../lib/auth";
import { Search } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, formatDate, todayInput } from "../sales/format";
import { paymentMethods, splitPayment, splitPaymentLabel, type PaymentMethod } from "../sales/options";
import { SplitAmounts } from "../../components/SplitAmounts";
import { emptySplit, splitBank, splitError, type SplitDraft } from "../../components/splitPayment";
import { Select } from "../../components/Select";

type Clearance = "cleared" | "not_cleared";

type Draft = {
  vendorId: string;
  date: string;
  method: PaymentMethod | typeof splitPayment;
  reference: string;
  bankName: string;
  // Split (cash + bank): the part paid by bank.
  bankAmount: SplitDraft;
  status: Clearance;
  amount: string;
  note: string;
  payments: Record<string, string>;
};

function emptyDraft(): Draft {
  return {
    vendorId: "",
    date: todayInput(),
    method: "cash",
    reference: "",
    bankName: "",
    bankAmount: emptySplit,
    status: "cleared",
    amount: "",
    note: "",
    payments: {},
  };
}

function amountOf(value: string) {
  if (value.trim() === "") return 0;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : Number.NaN;
}

// partyId and onDone let another screen (the vendor ledger) open this form for one vendor.
export function MakePaymentPage({ partyId, onDone }: { partyId?: string; onDone?: () => void } = {}) {
  const parties = useQuery(api.parties.list);
  const [draft, setDraft] = useState(() => ({ ...emptyDraft(), vendorId: partyId ?? "" }));
  const vendorId = draft.vendorId ? (draft.vendorId as Id<"parties">) : undefined;
  const open = useQuery(api.vendorPayments.openBills, vendorId ? { vendorId } : "skip");
  const record = useMutation(api.vendorPayments.record);
  const navigate = useNavigate();
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const vendors = [...(parties ?? [])]
    .filter((party) => !party.isWalkIn && party.type !== "customer" && (party.isActive || party._id === draft.vendorId))
    .sort((a, b) => a.name.localeCompare(b.name));
  const needle = query.trim().toLowerCase();
  const bills = (open?.bills ?? []).filter((bill) => !needle || bill.number.toLowerCase().includes(needle));
  const applied = Object.values(draft.payments).reduce((sum, value) => sum + (amountOf(value) || 0), 0);
  const balanceReady = !vendorId || open != null;
  const after = (open?.balance ?? 0) - applied;
  const needsBank = draft.method !== "cash";
  const bankChoice = useBankChoice();

  function setPayment(id: string, value: string, openBalance: number) {
    setDraft((current) => {
      const payments = { ...current.payments, [id]: value };
      const next = Object.values(payments).reduce((sum, item) => sum + (amountOf(item) || 0), 0);
      return { ...current, payments, amount: next ? String(Math.round(next * 100) / 100) : "" };
    });
    if (value.trim() !== "" && amountOf(value) - openBalance > 0.001) {
      setError("A payment cannot be more than the open balance.");
    } else {
      setError("");
    }
  }

  function toggle(id: string, openBalance: number, checked: boolean) {
    setPayment(id, checked ? String(openBalance) : "", openBalance);
  }

  function fillFromAmount(value: string) {
    const total = amountOf(value);
    setDraft((current) => {
      if (!open || !Number.isFinite(total) || total < 0) return { ...current, amount: value };
      let left = total;
      const payments: Record<string, string> = {};
      for (const bill of open.bills) {
        if (left <= 0.001) break;
        const take = Math.min(bill.open, left);
        payments[bill.id] = String(Math.round(take * 100) / 100);
        left = Math.round((left - take) * 100) / 100;
      }
      return { ...current, amount: value, payments };
    });
    setError("");
  }

  async function save() {
    if (!vendorId || !open) {
      setError("Choose a vendor.");
      return;
    }
    const date = dateInputToMillis(draft.date);
    if (!Number.isFinite(date)) {
      setError("Choose a payment date.");
      return;
    }
    const lines = open.bills
      .map((bill) => ({ purchaseId: bill.id, amount: amountOf(draft.payments[bill.id] ?? "") }))
      .filter((line) => line.amount > 0);
    if (lines.length === 0) {
      setError("Enter a payment on at least one bill.");
      return;
    }
    if (lines.some((line) => !Number.isFinite(line.amount))) {
      setError("Payment amounts must be numbers.");
      return;
    }
    const split = draft.method === splitPayment;
    const total = Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
    if (split) {
      const message = splitError(draft.bankAmount, total);
      if (message) {
        setError(message);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      await record({
        vendorId,
        date,
        method: draft.method === splitPayment ? "cash" : draft.method,
        reference: draft.reference,
        bankName: needsBank ? bankChoice.bankName : "",
        bankAmount: split ? splitBank(draft.bankAmount, total) : undefined,
        status: draft.status,
        note: draft.note,
        lines,
      });
      if (onDone) onDone();
      else navigate(user.role === "worker" ? "/dashboard" : "/purchases/transactions");
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this payment."));
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Make payment</h1>
        <p className="mt-1 text-sm text-slate-500">Apply a payment to a vendor’s unpaid bills.</p>
      </div>

      <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <label className="block min-w-64 flex-1">
            <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Vendor</span>
            <Select
              aria-label="Vendor"
              value={draft.vendorId}
              onChange={(event) => setDraft({ ...emptyDraft(), vendorId: event.target.value, date: draft.date })}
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
          <div className="text-right">
            <p className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Vendor balance</p>
            <p className="text-2xl font-bold text-[#1e4bb8]">{balanceReady ? formatMoney(open?.balance ?? 0) : "—"}</p>
            <p className="text-sm font-medium text-emerald-600">After payment: {balanceReady ? formatMoney(after) : "—"}</p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Payment date</span>
            <input
              aria-label="Payment date"
              type="date"
              value={draft.date}
              onChange={(event) => setDraft((current) => ({ ...current, date: event.target.value }))}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Method</span>
            <Select
              aria-label="Payment method"
              value={draft.method}
              onChange={(event) => setDraft((current) => ({ ...current, method: event.target.value as Draft["method"] }))}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
            >
              {paymentMethods.map((method) => (
                <option key={method.value} value={method.value}>
                  {method.label}
                </option>
              ))}
              <option value={splitPayment}>{splitPaymentLabel}</option>
            </Select>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Reference #</span>
            <input
              aria-label="Reference number"
              value={draft.reference}
              onChange={(event) => setDraft((current) => ({ ...current, reference: event.target.value }))}
              placeholder="Ref #"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Amount</span>
            <input
              aria-label="Amount"
              inputMode="decimal"
              value={draft.amount}
              onChange={(event) => fillFromAmount(event.target.value)}
              placeholder="0"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-right text-sm outline-none focus:border-[#1e4bb8]"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Status</span>
            <Select
              aria-label="Payment status"
              value={draft.status}
              onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value as Clearance }))}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
            >
              <option value="cleared">Cleared</option>
              <option value="not_cleared">Not cleared</option>
            </Select>
          </label>
          {needsBank ? (
            <BankSelect
              choice={bankChoice}
              label="Bank"
              labelClassName="text-[11px] font-medium tracking-wide text-slate-400 uppercase"
              allowUnassigned={draft.method === splitPayment}
            />
          ) : null}
          {draft.method === splitPayment ? (
            <SplitAmounts
              className="contents"
              value={draft.bankAmount}
              onChange={(bankAmount) => setDraft((current) => ({ ...current, bankAmount }))}
              total={Math.round(applied * 100) / 100}
              cashLabel="Cash amount"
              bankLabel="Bank amount"
              labelClassName="text-[11px] font-medium tracking-wide text-slate-400 uppercase"
            />
          ) : null}
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Search bills</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search bill #..."
            className="h-10 w-full rounded-lg border border-slate-200 pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
          />
        </label>

        <SlideTable className="mt-4">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="w-10 px-3 py-3" />
                <th className="px-3 py-3 font-medium">Bill</th>
                <th className="px-3 py-3 font-medium">Due date</th>
                <th className="px-3 py-3 text-right font-medium">Original</th>
                <th className="px-3 py-3 text-right font-medium">Open balance</th>
                <th className="w-36 px-3 py-3 text-right font-medium">Payment</th>
              </tr>
            </thead>
            <tbody>
              {!vendorId ? (
                <tr>
                  <td colSpan={6} className="px-3 py-12 text-center text-slate-500">
                    Select a vendor to see unpaid bills.
                  </td>
                </tr>
              ) : open === undefined ? (
                <tr>
                  <td colSpan={6} className="px-3 py-12 text-center text-slate-500">
                    Loading bills...
                  </td>
                </tr>
              ) : !open || bills.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-12 text-center text-slate-500">
                    {!open || open.bills.length === 0 ? "This vendor has no unpaid bills." : "No bill matches that number."}
                  </td>
                </tr>
              ) : (
                bills.map((bill) => {
                  const value = draft.payments[bill.id] ?? "";
                  const checked = amountOf(value) > 0;
                  return (
                    <tr key={bill.id} className="border-t border-slate-100">
                      <td className="px-3 py-3">
                        <input
                          aria-label={`Pay ${bill.number}`}
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => toggle(bill.id, bill.open, event.target.checked)}
                          className="size-4 accent-[#1e4bb8]"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-[#1e4bb8]">{bill.number}</p>
                        <p className="text-xs text-slate-400">{formatDate(bill.date)}</p>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{formatDate(bill.date)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{formatMoney(bill.total)}</td>
                      <td className="px-3 py-3 text-right font-medium text-slate-800">{formatMoney(bill.open)}</td>
                      <td className="px-3 py-3 text-right">
                        <input
                          aria-label={`Payment for ${bill.number}`}
                          inputMode="decimal"
                          value={value}
                          onChange={(event) => setPayment(bill.id, event.target.value, bill.open)}
                          className="h-9 w-28 rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </SlideTable>
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <label className="block min-w-64 flex-1">
          <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Memo</span>
          <input
            aria-label="Memo"
            value={draft.note}
            onChange={(event) => setDraft((current) => ({ ...current, note: event.target.value }))}
            placeholder="Add a note for this payment..."
            className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
          />
        </label>
        <div className="flex items-center gap-3">
          <p className="text-sm text-slate-600">
            Amount to apply: <span className="font-semibold text-slate-900">{formatMoney(applied)}</span>
          </p>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="rounded-lg bg-[#1e4bb8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#183f9a] disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save payment"}
          </button>
        </div>
      </div>
      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
    </div>
  );
}
