import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dayKey, errorMessage, formatDate, formatQty, inputDayKey } from "../sales/format";
import { RowMenu } from "../sales/RowMenu";
import { Select } from "../../components/Select";

type OrderFilter = "all" | "pending" | "received";
type StatusFilter = "all" | "paid" | "partial" | "unpaid";

export function PurchasesPage() {
  const orders = useQuery(api.purchases.list);
  const removeOrder = useMutation(api.purchases.remove);
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [orderStatus, setOrderStatus] = useState<OrderFilter>("all");
  const [paymentStatus, setPaymentStatus] = useState<StatusFilter>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [viewingId, setViewingId] = useState<Id<"purchases"> | null>(null);
  const [pendingId, setPendingId] = useState<Id<"purchases"> | null>(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");
  const viewing = useQuery(api.purchases.get, viewingId ? { id: viewingId } : "skip");

  const fromKey = inputDayKey(from);
  const toKey = inputDayKey(to);
  const needle = query.trim().toLowerCase();
  const rows = (orders ?? []).filter((row) => {
    if (orderStatus !== "all" && row.orderStatus !== orderStatus) return false;
    if (paymentStatus !== "all" && row.paymentStatus !== paymentStatus) return false;
    const key = dayKey(row.date);
    if (fromKey !== null && key < fromKey) return false;
    if (toKey !== null && key > toKey) return false;
    if (!needle) return true;
    return `${row.number} ${row.vendorName}`.toLowerCase().includes(needle);
  });
  const loading = orders === undefined;
  const pending = (orders ?? []).find((row) => row.id === pendingId) ?? null;

  async function confirmDelete() {
    if (!pending) return;
    setActing(true);
    setActionError("");
    try {
      await removeOrder({ id: pending.id });
      setPendingId(null);
      if (viewingId === pending.id) setViewingId(null);
    } catch (caught) {
      setActionError(errorMessage(caught, "Could not delete that purchase order."));
    } finally {
      setActing(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">All Purchase Orders</h1>
          <p className="mt-1 text-sm text-slate-500">Bills from your vendors, pending and received.</p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/purchases/new")}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#1e4bb8] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#183f9a]"
        >
          <Plus className="size-4" />
          Create purchase order
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Search purchase orders</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search bill no or vendor"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
          />
        </label>
        <Select
          aria-label="Filter by order status"
          value={orderStatus}
          onChange={(event) => setOrderStatus(event.target.value as OrderFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All orders</option>
          <option value="pending">Pending</option>
          <option value="received">Received</option>
        </Select>
        <Select
          aria-label="Filter by payment status"
          value={paymentStatus}
          onChange={(event) => setPaymentStatus(event.target.value as StatusFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All statuses</option>
          <option value="paid">Paid</option>
          <option value="partial">Partially paid</option>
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
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Bill no.</th>
                <th className="px-4 py-3 font-medium">Vendor name</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Order status</th>
                <th className="px-4 py-3 text-right font-medium">Grand total</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-slate-500">
                    Loading purchase orders...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-slate-500">
                    {orders.length === 0 ? "No purchase orders yet." : "Nothing matches these filters."}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-medium text-slate-800">{row.number}</td>
                    <td className="px-4 py-3 text-slate-700">{row.vendorName}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(row.date)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          row.orderStatus === "received"
                            ? "bg-blue-50 text-blue-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {row.orderStatus === "received" ? "Received" : "Pending"}
                      </span>
                      <span
                        className={`ml-2 inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          row.paymentStatus === "paid"
                            ? "bg-emerald-50 text-emerald-700"
                            : row.paymentStatus === "partial"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {row.paymentStatus === "paid"
                          ? "Paid"
                          : row.paymentStatus === "partial"
                            ? `Partial · ${formatMoney(row.total - row.amountPaid)} due`
                            : "Unpaid"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">{formatMoney(row.total)}</td>
                    <td className="px-4 py-3">
                      <RowMenu
                        label={`Actions for ${row.number}`}
                        items={[
                          { label: "View", onClick: () => setViewingId(row.id) },
                          { label: "Edit", onClick: () => navigate(`/purchases/new?id=${row.id}`) },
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

      {viewingId && viewing ? (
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
                  {viewing.vendorName} · {formatDate(viewing.date)} ·{" "}
                  {viewing.orderStatus === "received" ? "Received" : "Pending"}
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
            {viewing.billingAddress ? (
              <p className="mt-3 text-sm text-slate-600">{viewing.billingAddress}</p>
            ) : null}
            <table className="mt-4 w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-2 font-medium">Product</th>
                  <th className="py-2 text-right font-medium">Qty</th>
                  <th className="py-2 text-right font-medium">Cost</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {viewing.lines.map((line) => (
                  <tr key={`${line.productId}-${line.description}`} className="border-t border-slate-100">
                    <td className="py-2 text-slate-700">
                      {line.name}
                      {line.description ? <span className="block text-xs text-slate-400">{line.description}</span> : null}
                    </td>
                    <td className="py-2 text-right text-slate-600">{formatQty(line.qty)}</td>
                    <td className="py-2 text-right text-slate-600">{formatMoney(line.cost)}</td>
                    <td className="py-2 text-right font-medium text-slate-800">{formatMoney(line.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-right text-sm font-semibold text-[#1e4bb8]">{formatMoney(viewing.total)}</p>
          </div>
        </div>
      ) : null}

      {pending ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onMouseDown={() => setPendingId(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-slate-900">Delete {pending.number}?</h2>
            <p className="mt-2 text-sm text-slate-500">
              {pending.stockReceived
                ? "This removes the bill and takes its stock back out of inventory."
                : "This removes the bill. Stock stays the same because it was not received."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingId(null)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={acting}
                onClick={() => void confirmDelete()}
                className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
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
