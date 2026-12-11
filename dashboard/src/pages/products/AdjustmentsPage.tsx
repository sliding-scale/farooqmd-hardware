import { useMutation, useQuery } from "convex/react";
import { Activity, Eye, Plus, RotateCcw, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { AdjustmentFormModal } from "./AdjustmentFormModal";
import { adjustmentReasons, reasonClass, reasonLabel, type AdjustmentReason } from "./adjustmentReasons";

const pageSize = 8;

type TypeFilter = "all" | "in" | "out";

function formatQty(value: number) {
  return new Intl.NumberFormat("en-PK", { maximumFractionDigits: 3 }).format(value);
}

function formatDate(value: number) {
  return new Date(value).toLocaleDateString("en-GB");
}

function dayKey(value: number) {
  const date = new Date(value);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function inputDayKey(value: string) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return year * 10000 + month * 100 + day;
}

function dateInputToMillis(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0).getTime();
}

function todayInput() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function todayKey() {
  return dayKey(Date.now());
}

function errorMessage(caught: unknown, fallback: string) {
  if (!(caught instanceof Error)) return fallback;
  const line =
    caught.message.split("\n").find((part) => part.includes("Uncaught Error:")) ?? caught.message;
  return line.replace(/^Uncaught Error:\s*/, "").trim() || fallback;
}

export function AdjustmentsPage() {
  const adjustments = useQuery(api.adjustments.list);
  const products = useQuery(api.products.list);
  const removeAdjustment = useMutation(api.adjustments.remove);
  const resetAll = useMutation(api.adjustments.resetAll);
  const [productFilter, setProductFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [reasonFilter, setReasonFilter] = useState<AdjustmentReason | "all">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [adding, setAdding] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<Id<"stockAdjustments"> | null>(null);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [actionError, setActionError] = useState("");
  const [acting, setActing] = useState(false);

  const filterKey = `${productFilter}|${typeFilter}|${reasonFilter}|${from}|${to}`;
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  if (pageState.key !== filterKey) setPageState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;

  const fromKey = inputDayKey(from);
  const toKey = inputDayKey(to);
  const productOptions = [...(products ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const rows = (adjustments ?? []).filter((adjustment) => {
    if (typeFilter === "in" && adjustment.inQty <= 0) return false;
    if (typeFilter === "out" && adjustment.outQty <= 0) return false;
    if (reasonFilter !== "all" && adjustment.reason !== reasonFilter) return false;
    if (
      productFilter !== "all" &&
      !adjustment.lines.some((line) => line.productId === productFilter)
    ) {
      return false;
    }
    const key = dayKey(adjustment.date);
    if (fromKey !== null && key < fromKey) return false;
    if (toKey !== null && key > toKey) return false;
    return true;
  });

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, pageCount);
  if (pageState.key === filterKey && safePage !== pageState.page) {
    setPageState({ key: filterKey, page: safePage });
  }
  const start = (safePage - 1) * pageSize;
  const visible = rows.slice(start, start + pageSize);
  const fromRecord = rows.length === 0 ? 0 : start + 1;
  const toRecord = start + visible.length;
  const today = todayKey();
  const todayRows = (adjustments ?? []).filter((adjustment) => dayKey(adjustment.date) === today);
  const increasedToday = todayRows.reduce((sum, adjustment) => sum + adjustment.inQty, 0);
  const decreasedToday = todayRows.reduce((sum, adjustment) => sum + adjustment.outQty, 0);
  const loading = adjustments === undefined;
  const viewing = rows.find((adjustment) => adjustment._id === viewingId) ?? null;
  const pendingDelete = (adjustments ?? []).find((adjustment) => adjustment._id === pendingDeleteId) ?? null;

  async function confirmDelete() {
    if (!pendingDelete) return;
    setActing(true);
    setActionError("");
    try {
      await removeAdjustment({ id: pendingDelete._id });
      setPendingDeleteId(null);
      if (viewingId === pendingDelete._id) setViewingId(null);
    } catch (caught) {
      setActionError(errorMessage(caught, "Could not delete this adjustment."));
    } finally {
      setActing(false);
    }
  }

  async function runReset() {
    setResetting(true);
    setActionError("");
    try {
      await resetAll({ date: dateInputToMillis(todayInput()) });
      setConfirmReset(false);
    } catch (caught) {
      setActionError(errorMessage(caught, "Could not reset stock."));
    } finally {
      setResetting(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Stock Adjustments</h1>
          <p className="mt-1 text-sm text-slate-500">
            Correct stock for damage, counts, expiry, returns, and more.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => {
              setActionError("");
              setConfirmReset(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50"
          >
            <RotateCcw className="size-4" />
            Reset all stock
          </button>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus className="size-4" />
            New adjustment
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Summary
          label="Adjustments today"
          value={loading ? "—" : String(todayRows.length)}
          card="bg-blue-50"
          iconClass="bg-blue-100 text-blue-600"
          icon={<Activity className="size-5" />}
        />
        <Summary
          label="Increased today"
          value={loading ? "—" : `+${formatQty(increasedToday)}`}
          card="bg-emerald-50"
          iconClass="bg-emerald-100 text-emerald-600"
          icon={<TrendingUp className="size-5" />}
        />
        <Summary
          label="Decreased today"
          value={loading ? "—" : `−${formatQty(decreasedToday)}`}
          card="bg-rose-50"
          iconClass="bg-rose-100 text-rose-600"
          icon={<TrendingDown className="size-5" />}
        />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter by product"
          value={productFilter}
          onChange={(event) => setProductFilter(event.target.value)}
          className="h-10 max-w-xs rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All products</option>
          {productOptions.map((product) => (
            <option key={product._id} value={product._id}>
              {product.name} · {product.sku}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value as TypeFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All types</option>
          <option value="in">Stock in</option>
          <option value="out">Stock out</option>
        </select>
        <select
          aria-label="Filter by reason"
          value={reasonFilter}
          onChange={(event) => setReasonFilter(event.target.value as AdjustmentReason | "all")}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All reasons</option>
          {adjustmentReasons.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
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

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Adj #</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Products</th>
                <th className="px-4 py-3 text-right font-medium">Items</th>
                <th className="px-4 py-3 text-right font-medium">In</th>
                <th className="px-4 py-3 text-right font-medium">Out</th>
                <th className="px-4 py-3 font-medium">Reason</th>
                <th className="px-4 py-3 font-medium">Ref #</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-16 text-center text-slate-500">
                    Loading adjustments...
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-16 text-center">
                    <span className="mx-auto flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                      <Activity className="size-5" />
                    </span>
                    <p className="mt-3 text-sm text-slate-500">
                      {adjustments.length === 0
                        ? "No adjustments yet."
                        : "No adjustments match these filters."}
                    </p>
                  </td>
                </tr>
              ) : (
                visible.map((adjustment) => {
                  const first = adjustment.lines[0];
                  const extra = adjustment.lines.length - 1;
                  return (
                    <tr key={adjustment._id} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-medium text-slate-800">{adjustment.number}</td>
                      <td className="px-4 py-3 text-slate-600">{formatDate(adjustment.date)}</td>
                      <td className="px-4 py-3 text-slate-700">
                        {first ? first.productName : "—"}
                        {extra > 0 ? <span className="text-slate-400"> +{extra}</span> : null}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">{adjustment.lines.length}</td>
                      <td className="px-4 py-3 text-right font-medium text-emerald-600">
                        {adjustment.inQty > 0 ? `+${formatQty(adjustment.inQty)}` : "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-rose-600">
                        {adjustment.outQty > 0 ? `−${formatQty(adjustment.outQty)}` : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${reasonClass(adjustment.reason)}`}
                        >
                          {reasonLabel(adjustment.reason)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{adjustment.reference || "—"}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`View ${adjustment.number}`}
                            onClick={() => setViewingId(adjustment._id)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                          >
                            <Eye className="size-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${adjustment.number}`}
                            onClick={() => {
                              setActionError("");
                              setPendingDeleteId(adjustment._id);
                            }}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
          <p>
            Showing {fromRecord}–{toRecord} of {rows.length}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPageState({ key: filterKey, page: safePage - 1 })}
              className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40"
            >
              Previous
            </button>
            <span className="min-w-8 rounded-lg border border-slate-200 px-2 py-1.5 text-center text-slate-800">
              {safePage}
            </span>
            <button
              type="button"
              disabled={safePage >= pageCount}
              onClick={() => setPageState({ key: filterKey, page: safePage + 1 })}
              className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {adding && products ? (
        <AdjustmentFormModal
          products={products.map((product) => ({
            _id: product._id,
            name: product.name,
            sku: product.sku,
            qtyOnHand: product.qtyOnHand,
          }))}
          onClose={() => setAdding(false)}
        />
      ) : null}

      {viewing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="adjustment-view-title"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="adjustment-view-title" className="text-lg font-semibold text-slate-900">
              {viewing.number}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {formatDate(viewing.date)} · {reasonLabel(viewing.reason)}
              {viewing.reference ? ` · ${viewing.reference}` : ""}
            </p>
            {viewing.notes ? <p className="mt-3 text-sm text-slate-600">{viewing.notes}</p> : null}
            <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
              {viewing.lines.map((line) => {
                const after = line.direction === "in" ? line.qtyBefore + line.qty : line.qtyBefore - line.qty;
                return (
                  <li key={line._id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-slate-800">{line.productName}</span>
                      <span className="text-slate-400">{line.sku}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={line.direction === "in" ? "font-medium text-emerald-600" : "font-medium text-rose-600"}>
                        {line.direction === "in" ? `+${formatQty(line.qty)}` : `−${formatQty(line.qty)}`}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-400">
                        {formatQty(line.qtyBefore)} → {formatQty(after)}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setViewingId(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-adjustment-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="delete-adjustment-title" className="text-lg font-semibold text-slate-900">
              Delete {pendingDelete.number}?
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Stock goes back to what it was before this adjustment, as long as later sales have not used it.
            </p>
            {actionError ? <p className="mt-3 text-sm text-rose-600">{actionError}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={acting}
                onClick={() => setPendingDeleteId(null)}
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

      {confirmReset ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-stock-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="reset-stock-title" className="text-lg font-semibold text-slate-900">
              Reset all stock?
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Every product with stock is set to zero, and one adjustment records it. Deleting that adjustment later puts the quantities back if nothing else has changed them.
            </p>
            {actionError ? <p className="mt-3 text-sm text-rose-600">{actionError}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void runReset()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {resetting ? "Resetting..." : "Reset stock"}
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
      <div>
        <p className="text-sm text-slate-500">{label}</p>
        <p className="text-xl font-semibold text-slate-900">{value}</p>
      </div>
    </div>
  );
}
