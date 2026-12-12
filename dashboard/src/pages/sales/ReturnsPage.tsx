import { useMutation, useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dayKey, errorMessage, formatDate, formatQty, inputDayKey } from "./format";
import { refundLabel } from "./options";
import { RowMenu } from "./RowMenu";

export function ReturnsPage() {
  const returns = useQuery(api.salesReturns.list);
  const removeReturn = useMutation(api.salesReturns.remove);
  const navigate = useNavigate();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");

  const fromKey = inputDayKey(from);
  const toKey = inputDayKey(to);
  const rows = (returns ?? []).filter((row) => {
    const key = dayKey(row.date);
    if (fromKey !== null && key < fromKey) return false;
    if (toKey !== null && key > toKey) return false;
    return true;
  });
  const loading = returns === undefined;
  const viewing = (returns ?? []).find((row) => row._id === viewingId) ?? null;
  const pending = (returns ?? []).find((row) => row._id === pendingId) ?? null;

  async function confirmDelete() {
    if (!pending) return;
    setActing(true);
    setActionError("");
    try {
      await removeReturn({ id: pending._id as Id<"salesReturns"> });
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
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Sales Returns</h1>
          <p className="mt-1 text-sm text-slate-500">Products a customer brought back.</p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/sales/returns/new")}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus className="size-4" />
          New return
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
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
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Invoice</th>
                <th className="px-4 py-3 font-medium">Items</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Refund</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center text-slate-500">
                    Loading returns...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center text-slate-500">
                    {returns.length === 0 ? "No returns yet." : "No returns in this date range."}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row._id} className="border-t border-slate-100">
                    <td className="px-4 py-3 text-slate-600">{formatDate(row.date)}</td>
                    <td className="px-4 py-3 text-slate-700">{row.customerName}</td>
                    <td className="px-4 py-3 text-slate-600">{row.invoiceNumber || "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{row.items}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">{formatMoney(row.total)}</td>
                    <td className="px-4 py-3 text-slate-600">{refundLabel(row.refundMethod)}</td>
                    <td className="px-4 py-3">
                      <RowMenu
                        label={`Actions for ${row.number}`}
                        items={[
                          { label: "View details", onClick: () => setViewingId(row._id) },
                          {
                            label: "Delete",
                            danger: true,
                            onClick: () => {
                              setActionError("");
                              setPendingId(row._id);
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
                  {formatDate(viewing.date)} · {viewing.customerName}
                  {viewing.invoiceNumber ? ` · ${viewing.invoiceNumber}` : ""}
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
            <p className="mt-3 text-sm text-slate-600">Refund: {refundLabel(viewing.refundMethod)}</p>
            {viewing.notes ? <p className="mt-2 text-sm text-slate-600">{viewing.notes}</p> : null}
            <table className="mt-4 w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-2 font-medium">Product</th>
                  <th className="py-2 text-right font-medium">Qty</th>
                  <th className="py-2 text-right font-medium">Rate</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                  <th className="py-2 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody>
                {viewing.lines.map((line) => (
                  <tr key={`${line.name}-${line.sku}`} className="border-t border-slate-100">
                    <td className="py-2 text-slate-700">{line.name}</td>
                    <td className="py-2 text-right text-slate-600">{formatQty(line.qty)}</td>
                    <td className="py-2 text-right text-slate-600">{formatMoney(line.rate)}</td>
                    <td className="py-2 text-right font-medium text-slate-800">{formatMoney(line.lineTotal)}</td>
                    <td className="py-2 text-slate-600">{line.reason || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-right text-sm font-semibold text-slate-900">{formatMoney(viewing.total)}</p>
          </div>
        </div>
      ) : null}

      {pending ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Delete {pending.number}?</h2>
            <p className="mt-2 text-sm text-slate-500">
              The return is removed and the items leave stock again.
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
