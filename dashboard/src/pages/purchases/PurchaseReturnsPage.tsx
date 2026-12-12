import { useMutation, useQuery } from "convex/react";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dayKey, errorMessage, formatDate, inputDayKey } from "../sales/format";
import { purchaseRefundLabel } from "../sales/options";
import { RowMenu } from "../sales/RowMenu";

export function PurchaseReturnsPage() {
  const returns = useQuery(api.purchaseReturns.list);
  const removeReturn = useMutation(api.purchaseReturns.remove);
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pendingId, setPendingId] = useState<Id<"purchaseReturns"> | null>(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");

  const fromKey = inputDayKey(from);
  const toKey = inputDayKey(to);
  const needle = query.trim().toLowerCase();
  const rows = (returns ?? []).filter((row) => {
    const key = dayKey(row.date);
    if (fromKey !== null && key < fromKey) return false;
    if (toKey !== null && key > toKey) return false;
    if (!needle) return true;
    return `${row.number} ${row.vendorName} ${row.items} ${purchaseRefundLabel(row.refundMethod)}`
      .toLowerCase()
      .includes(needle);
  });
  const pending = (returns ?? []).find((row) => row.id === pendingId) ?? null;
  const loading = returns === undefined;

  async function confirmDelete() {
    if (!pending) return;
    setActing(true);
    setActionError("");
    try {
      await removeReturn({ id: pending.id });
      setPendingId(null);
    } catch (caught) {
      setActionError(errorMessage(caught, "Could not delete that return."));
    } finally {
      setActing(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Purchase returns</h1>
          <p className="mt-1 text-sm text-slate-500">Stock sent back to a vendor. The amount comes off what you owe.</p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/purchases/returns/new")}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#1e4bb8] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#183f9a]"
        >
          <Plus className="size-4" />
          New return
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Search returns</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search vendor or item"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
          />
        </label>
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

      {actionError && !pending ? <p className="mt-4 text-sm text-rose-600">{actionError}</p> : null}

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Vendor</th>
                <th className="px-4 py-3 font-medium">Items</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-slate-500">
                    Loading returns...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-slate-500">
                    {returns.length === 0 ? "No purchase returns yet." : "Nothing matches these filters."}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="px-4 py-3 text-slate-600">{formatDate(row.date)}</td>
                    <td className="px-4 py-3 text-slate-800">{row.vendorName}</td>
                    <td className="px-4 py-3 text-slate-600">{row.items}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">{formatMoney(row.total)}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                        {purchaseRefundLabel(row.refundMethod)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <RowMenu
                        label={`Actions for ${row.number}`}
                        items={[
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
        </div>
      </div>

      {pending ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onMouseDown={() => setPendingId(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-slate-900">Delete this return?</h2>
            <p className="mt-2 text-sm text-slate-500">
              {formatMoney(pending.total)} goes back onto {pending.vendorName}, and deducted items return to stock.
            </p>
            {actionError ? <p className="mt-3 text-sm text-rose-600">{actionError}</p> : null}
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
