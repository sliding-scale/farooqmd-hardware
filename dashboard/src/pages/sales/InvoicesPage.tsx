import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { Banknote, FileText, Package, Plus, RotateCcw, Search, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dayKey, errorMessage, formatDate, formatQty, inputDayKey } from "./format";
import { priceListLabel, refundLabel } from "./options";
import { useBankChoice, usePaymentSource } from "../../components/bankChoice";
import { BankSelect } from "../../components/BankSelect";
import { SplitAmounts } from "../../components/SplitAmounts";
import { emptySplit, splitBank, splitError, type SplitDraft } from "../../components/splitPayment";
import { PaymentSourceSelect } from "../../components/PaymentSourceSelect";
import { RowMenu } from "./RowMenu";
import { Select } from "../../components/Select";

type KindFilter = "all" | "invoice" | "payment" | "return";
type StatusFilter = "all" | "paid" | "unpaid";

const typeLabel = { invoice: "Invoice", payment: "Payment", return: "Return" };
const typeClass = {
  invoice: "bg-blue-50 text-blue-700",
  payment: "bg-emerald-50 text-emerald-700",
  return: "bg-amber-50 text-amber-700",
};

export function InvoicesPage() {
  const ledger = useQuery(api.invoices.ledger);
  const markPaid = useMutation(api.invoices.markPaid);
  const removeInvoice = useMutation(api.invoices.remove);
  const removePayment = useMutation(api.invoices.removePayment);
  const removeReturn = useMutation(api.salesReturns.remove);
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");
  const [payingId, setPayingId] = useState<string | null>(null);
  const paySource = usePaymentSource();
  const splitAccount = useBankChoice();
  const [payBankAmount, setPayBankAmount] = useState<SplitDraft>(emptySplit);

  const fromKey = inputDayKey(from);
  const toKey = inputDayKey(to);
  const needle = query.trim().toLowerCase();
  const rows = (ledger?.rows ?? []).filter((row) => {
    if (kind !== "all" && row.kind !== kind) return false;
    if (status !== "all" && row.status !== status) return false;
    const key = dayKey(row.date);
    if (fromKey !== null && key < fromKey) return false;
    if (toKey !== null && key > toKey) return false;
    if (!needle) return true;
    return `${row.number} ${row.customerName} ${row.items}`.toLowerCase().includes(needle);
  });
  const loading = ledger === undefined;
  const summary = ledger?.summary;
  const viewing = (ledger?.rows ?? []).find((row) => row.id === viewingId) ?? null;
  const pending = (ledger?.rows ?? []).find((row) => row.id === pendingId) ?? null;

  async function confirmDelete() {
    if (!pending) return;
    setActing(true);
    setActionError("");
    try {
      if (pending.kind === "invoice") await removeInvoice({ id: pending.id as Id<"invoices"> });
      else if (pending.kind === "payment") await removePayment({ id: pending.id as Id<"payments"> });
      else await removeReturn({ id: pending.id as Id<"salesReturns"> });
      setPendingId(null);
    } catch (caught) {
      setActionError(errorMessage(caught, "Could not delete that row."));
    } finally {
      setActing(false);
    }
  }

  const paying = (ledger?.rows ?? []).find((row) => row.id === payingId) ?? null;

  async function pay() {
    if (!paying) return;
    if (paySource.split) {
      const message = splitError(payBankAmount, paying.due);
      if (message) {
        setActionError(message);
        return;
      }
    }
    setActing(true);
    setActionError("");
    try {
      await markPaid({
        id: paying.id as Id<"invoices">,
        method: paySource.method,
        bankName: paySource.split ? splitAccount.bankName || undefined : paySource.bankName,
        bankAmount: paySource.split ? splitBank(payBankAmount, paying.due) : undefined,
      });
      setPayingId(null);
    } catch (caught) {
      setActionError(errorMessage(caught, "Could not mark this invoice as paid."));
    } finally {
      setActing(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">All Invoices</h1>
          <p className="mt-1 text-sm text-slate-500">
            Invoices, payments, and returns for your customers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/sales/invoices/new")}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus className="size-4" />
          Add invoice
        </button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Summary
          label="Total invoices"
          value={loading || !summary ? "—" : String(summary.invoiceCount)}
          card="bg-blue-50"
          iconClass="bg-blue-100 text-blue-600"
          icon={<FileText className="size-5" />}
        />
        <Summary
          label="Total sales"
          value={loading || !summary ? "—" : formatMoney(summary.sales)}
          card="bg-emerald-50"
          iconClass="bg-emerald-100 text-emerald-600"
          icon={<Banknote className="size-5" />}
        />
        <Summary
          label="Total payments"
          value={loading || !summary ? "—" : formatMoney(summary.payments)}
          card="bg-amber-50"
          iconClass="bg-amber-100 text-amber-600"
          icon={<Wallet className="size-5" />}
        />
        <Summary
          label="Total returns"
          value={loading || !summary ? "—" : formatMoney(summary.returns)}
          card="bg-rose-50"
          iconClass="bg-rose-100 text-rose-600"
          icon={<RotateCcw className="size-5" />}
        />
        <Summary
          label="Total items sold"
          value={loading || !summary ? "—" : formatQty(summary.itemsSold)}
          card="bg-violet-50"
          iconClass="bg-violet-100 text-violet-600"
          icon={<Package className="size-5" />}
        />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Search invoices</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search receipt no or customer"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
          />
        </label>
        <Select
          aria-label="Filter by type"
          value={kind}
          onChange={(event) => setKind(event.target.value as KindFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All types</option>
          <option value="invoice">Invoice</option>
          <option value="payment">Payment</option>
          <option value="return">Returns</option>
        </Select>
        <Select
          aria-label="Filter by status"
          value={status}
          onChange={(event) => setStatus(event.target.value as StatusFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All statuses</option>
          <option value="paid">Paid</option>
          <option value="unpaid">Unpaid</option>
        </Select>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-slate-500">
            From
            <input
              aria-label="From date"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-500">
            To
            <input
              aria-label="To date"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
            />
          </label>
        </div>
      </div>

      {actionError ? <p className="mt-4 text-sm text-rose-600">{actionError}</p> : null}

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">No.</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Items</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center text-slate-500">
                    Loading invoices...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center text-slate-500">
                    {ledger.rows.length === 0 ? "No invoices yet." : "Nothing matches these filters."}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={`${row.kind}-${row.id}`} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-medium text-slate-800">{row.number}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(row.date)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          row.kind === "invoice" && row.source === "pos"
                            ? "bg-violet-50 text-violet-700"
                            : typeClass[row.kind]
                        }`}
                      >
                        {row.kind === "invoice" && row.source === "pos" ? "POS" : typeLabel[row.kind]}
                      </span>
                      {row.kind === "invoice" ? (
                        <span
                          className={`ml-1 inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                            row.priceList === "wholesale" ? "bg-amber-50 text-amber-700" : "bg-sky-50 text-sky-700"
                          }`}
                        >
                          {priceListLabel(row.priceList)}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{row.customerName}</td>
                    <td className="px-4 py-3 text-slate-600">{row.items}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">
                      {formatMoney(row.amount)}
                    </td>
                    <td className="px-4 py-3">
                      {row.status === "none" ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
                            row.status === "paid"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {row.status === "paid"
                            ? "Paid"
                            : row.kind === "invoice" && row.due > 0
                              ? `Unpaid · ${formatMoney(row.due)}`
                              : "Unpaid"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <RowMenu
                        label={`Actions for ${row.number}`}
                        items={[
                          ...(row.kind === "invoice" && row.status !== "paid"
                            ? [
                                {
                                  label: "Mark as paid",
                                  onClick: () => {
                                    setActionError("");
                                    paySource.setValue("cash");
                                    setPayBankAmount(emptySplit);
                                    setPayingId(row.id);
                                  },
                                },
                              ]
                            : []),
                          { label: "View", onClick: () => setViewingId(row.id) },
                          ...(row.kind === "invoice"
                            ? [
                                {
                                  label: "Edit",
                                  onClick: () => navigate(`/sales/invoices/new?id=${row.id}`),
                                },
                              ]
                            : []),
                          {
                            label: "Delete",
                            danger: true,
                            onClick: () => {
                              setActionError("");
                              setPendingId(row.id);
                            },
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </SlideTable>
      </div>

      {viewing ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onMouseDown={() => setViewingId(null)}
        >
          <div
            className="max-h-[80vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-5 shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{viewing.number}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {typeLabel[viewing.kind]}
                  {viewing.kind === "invoice" ? ` · ${priceListLabel(viewing.priceList)}` : ""} ·{" "}
                  {formatDate(viewing.date)} · {viewing.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingId(null)}
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
            {viewing.kind === "payment" ? (
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Amount</dt>
                  <dd className="font-medium text-slate-800">{formatMoney(viewing.amount)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Invoice</dt>
                  <dd className="text-slate-800">{viewing.invoiceNumber || "—"}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Note</dt>
                  <dd className="text-slate-800">{viewing.note || "—"}</dd>
                </div>
              </dl>
            ) : (
              <>
                {viewing.kind === "return" ? (
                  <p className="mt-3 text-sm text-slate-600">
                    Refund: {refundLabel(viewing.refundMethod)}
                    {viewing.invoiceNumber ? ` · Bill ${viewing.invoiceNumber}` : ""}
                  </p>
                ) : null}
                {viewing.notes ? <p className="mt-2 text-sm text-slate-600">{viewing.notes}</p> : null}
                <table className="mt-4 w-full text-sm">
                  <thead className="text-left text-xs text-slate-500">
                    <tr>
                      <th className="py-2 font-medium">Product</th>
                      <th className="py-2 text-right font-medium">Qty</th>
                      <th className="py-2 text-right font-medium">Rate</th>
                      <th className="py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {viewing.lines.map((line) => (
                      <tr key={`${line.name}-${line.sku}`} className="border-t border-slate-100">
                        <td className="py-2 text-slate-700">
                          {line.name}
                          {line.reason ? <span className="block text-xs text-slate-400">{line.reason}</span> : null}
                        </td>
                        <td className="py-2 text-right text-slate-600">{formatQty(line.qty)}</td>
                        <td className="py-2 text-right text-slate-600">{formatMoney(line.rate)}</td>
                        <td className="py-2 text-right font-medium text-slate-800">
                          {formatMoney(line.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 text-right text-sm font-semibold text-slate-900">
                  {formatMoney(viewing.amount)}
                </p>
              </>
            )}
          </div>
        </div>
      ) : null}

      {paying ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Mark {paying.number} as paid</h2>
            <p className="mt-2 text-sm text-slate-500">
              {paying.customerName} pays the remaining {formatMoney(paying.due)}.
            </p>
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="text-xs font-medium tracking-wide text-slate-500">Payment method</span>
                <PaymentSourceSelect
                  source={paySource}
                  allowSplit
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
                />
              </label>
              {paySource.split ? (
                <>
                  <BankSelect choice={splitAccount} label="Paid into bank" allowUnassigned />
                  <SplitAmounts value={payBankAmount} onChange={setPayBankAmount} total={paying.due} />
                </>
              ) : null}
            </div>
            {actionError ? <p className="mt-3 text-sm text-rose-600">{actionError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayingId(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={acting}
                onClick={() => void pay()}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {acting ? "Saving..." : "Mark as paid"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pending ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Delete {pending.number}?</h2>
            <p className="mt-2 text-sm text-slate-500">
              {pending.kind === "invoice"
                ? "The invoice is removed and the items go back into stock."
                : pending.kind === "return"
                  ? "The return is removed and the items leave stock again."
                  : "The payment is removed and the invoice can show as unpaid."}
            </p>
            {actionError ? <p className="mt-3 text-sm text-rose-600">{actionError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingId(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={acting}
                onClick={() => void confirmDelete()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {acting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Summary({
  label,
  value,
  card,
  iconClass,
  icon,
}: {
  label: string;
  value: string;
  card: string;
  iconClass: string;
  icon: ReactNode;
}) {
  return (
    <div className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${card}`}>
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>{icon}</span>
      <div className="min-w-0">
        <p className="text-sm text-slate-500">{label}</p>
        <p className="truncate text-xl font-semibold text-slate-900">{value}</p>
      </div>
    </div>
  );
}
