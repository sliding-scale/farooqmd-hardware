import { useMutation } from "convex/react";
import { Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { adjustmentReasons, type AdjustmentReason } from "./adjustmentReasons";

type AdjustmentProduct = {
  _id: Id<"products">;
  name: string;
  sku: string;
  qtyOnHand: number;
};

type Direction = "in" | "out";

type LineDraft = {
  key: string;
  productId: string;
  qty: string;
  direction: Direction;
};

const fieldClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400";

function formatQty(value: number) {
  return new Intl.NumberFormat("en-PK", { maximumFractionDigits: 3 }).format(value);
}

function todayInput() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function dateInputToMillis(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0).getTime();
}

function blankLine(): LineDraft {
  return {
    key: Math.random().toString(36).slice(2),
    productId: "",
    qty: "",
    direction: "in",
  };
}

function errorMessage(caught: unknown, fallback: string) {
  if (!(caught instanceof Error)) return fallback;
  const line =
    caught.message.split("\n").find((part) => part.includes("Uncaught Error:")) ?? caught.message;
  return line.replace(/^Uncaught Error:\s*/, "").trim() || fallback;
}

export function AdjustmentFormModal({
  products,
  onClose,
}: {
  products: AdjustmentProduct[];
  onClose: () => void;
}) {
  const create = useMutation(api.adjustments.create);
  const [date, setDate] = useState(todayInput);
  const [reason, setReason] = useState<AdjustmentReason | "">("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([blankLine()]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  const drafted = lines.map((line) => {
    const product = products.find((item) => item._id === line.productId);
    const qty = Number(line.qty);
    const amount = Number.isFinite(qty) ? qty : 0;
    const next =
      product === undefined ? null : line.direction === "in" ? product.qtyOnHand + amount : product.qtyOnHand - amount;
    return { line, product, amount, next };
  });
  const inTotal = drafted.reduce(
    (sum, row) => sum + (row.product && row.line.direction === "in" ? row.amount : 0),
    0,
  );
  const outTotal = drafted.reduce(
    (sum, row) => sum + (row.product && row.line.direction === "out" ? row.amount : 0),
    0,
  );
  const itemCount = drafted.filter((row) => row.product).length;

  async function onSave() {
    if (!date) {
      setError("Choose a date.");
      return;
    }
    if (!reason) {
      setError("Choose a reason.");
      return;
    }
    const filled = drafted.filter((row) => row.line.productId || row.line.qty.trim());
    if (filled.length === 0) {
      setError("Add at least one product.");
      return;
    }
    const ready: { productId: Id<"products">; direction: Direction; qty: number }[] = [];
    for (const row of filled) {
      if (!row.product) {
        setError("Choose a product.");
        return;
      }
      if (!(row.amount > 0)) {
        setError(`Enter a quantity for ${row.product.name}.`);
        return;
      }
      if (row.next !== null && row.next < 0) {
        setError(`${row.product.name} only has ${formatQty(row.product.qtyOnHand)} in stock.`);
        return;
      }
      ready.push({ productId: row.product._id, direction: row.line.direction, qty: row.amount });
    }
    setSaving(true);
    setError("");
    try {
      await create({
        date: dateInputToMillis(date),
        reason,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
        lines: ready,
      });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this adjustment."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="adjustment-form-title"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 bg-blue-600 px-6 py-4 text-white">
          <div>
            <h2 id="adjustment-form-title" className="text-lg font-semibold">
              New stock adjustment
            </h2>
            <p className="mt-0.5 text-sm text-blue-100">
              Add stock back for a return, or take it off for damage, a count, or expiry.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-1 text-blue-100 hover:bg-white/10 hover:text-white"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block text-xs font-medium tracking-wide text-slate-500 uppercase">
              Date
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className={`${fieldClass} mt-1`}
              />
            </label>
            <label className="block text-xs font-medium tracking-wide text-slate-500 uppercase">
              Reason
              <select
                aria-label="Reason"
                value={reason}
                onChange={(event) => setReason(event.target.value as AdjustmentReason | "")}
                className={`${fieldClass} mt-1`}
              >
                <option value="">Select reason...</option>
                {adjustmentReasons.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium tracking-wide text-slate-500 uppercase">
              Reference # <span className="font-normal tracking-normal text-slate-400 normal-case">(optional)</span>
              <input
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="e.g. Count sheet 12"
                className={`${fieldClass} mt-1`}
              />
            </label>
          </div>

          <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
            <div className="flex items-center justify-between px-4 py-2 text-xs font-medium tracking-wide text-slate-500 uppercase">
              <span>Products</span>
              <span className="font-normal tracking-normal normal-case">Current stock is on hand now</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="w-10 px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">Product</th>
                    <th className="px-3 py-2 font-medium">Current</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    <th className="w-24 px-3 py-2 font-medium">Qty</th>
                    <th className="px-3 py-2 font-medium">New stock</th>
                    <th className="w-10 px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {drafted.map(({ line, product, next }, index) => {
                    const chosen = new Set(
                      lines.filter((row) => row.key !== line.key && row.productId).map((row) => row.productId),
                    );
                    const choices = products
                      .filter((item) => item._id === line.productId || !chosen.has(item._id))
                      .sort((a, b) => a.name.localeCompare(b.name));
                    const over = next !== null && next < 0;
                    return (
                      <tr key={line.key} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-3 text-slate-400">{index + 1}</td>
                        <td className="px-3 py-2">
                          <select
                            aria-label={`Product ${index + 1}`}
                            value={line.productId}
                            onChange={(event) => updateLine(line.key, { productId: event.target.value })}
                            className={fieldClass}
                          >
                            <option value="">Select product</option>
                            {choices.map((item) => (
                              <option key={item._id} value={item._id}>
                                {item.name} · {item.sku}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-3">
                          {product ? (
                            <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-sm font-medium text-amber-700">
                              {formatQty(product.qtyOnHand)}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                            <button
                              type="button"
                              onClick={() => updateLine(line.key, { direction: "in" })}
                              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${
                                line.direction === "in"
                                  ? "bg-emerald-600 text-white"
                                  : "text-emerald-700 hover:bg-white"
                              }`}
                            >
                              + In
                            </button>
                            <button
                              type="button"
                              onClick={() => updateLine(line.key, { direction: "out" })}
                              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${
                                line.direction === "out"
                                  ? "bg-rose-600 text-white"
                                  : "text-rose-700 hover:bg-white"
                              }`}
                            >
                              − Out
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            aria-label={`Quantity ${index + 1}`}
                            type="number"
                            min="0"
                            step="any"
                            value={line.qty}
                            onChange={(event) => updateLine(line.key, { qty: event.target.value })}
                            className={fieldClass}
                          />
                        </td>
                        <td className="px-3 py-3">
                          <span className={over ? "font-medium text-rose-600" : "text-slate-700"}>
                            {next === null || line.qty.trim() === "" ? "—" : formatQty(next)}
                          </span>
                          {over ? <p className="text-xs text-rose-600">Not enough stock</p> : null}
                        </td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            aria-label={`Remove line ${index + 1}`}
                            onClick={() =>
                              setLines((current) =>
                                current.length === 1 ? [blankLine()] : current.filter((row) => row.key !== line.key),
                              )
                            }
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-2 text-sm">
              <button
                type="button"
                onClick={() => setLines((current) => [...current, blankLine()])}
                className="font-medium text-blue-600 hover:text-blue-700"
              >
                Add another product
              </button>
              <p className="text-slate-500">
                {itemCount} {itemCount === 1 ? "item" : "items"}
                <span className="ml-4 font-medium text-emerald-600">In: +{formatQty(inTotal)}</span>
                <span className="ml-3 font-medium text-rose-600">Out: −{formatQty(outTotal)}</span>
              </p>
            </div>
          </div>

          <label className="mt-5 block text-xs font-medium tracking-wide text-slate-500 uppercase">
            Notes <span className="font-normal tracking-normal text-slate-400 normal-case">(optional)</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              placeholder="Any details about this adjustment"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal tracking-normal text-slate-800 normal-case outline-none placeholder:text-slate-400 focus:border-blue-400"
            />
          </label>
          {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save adjustment"}
          </button>
        </div>
      </div>
    </div>
  );
}
