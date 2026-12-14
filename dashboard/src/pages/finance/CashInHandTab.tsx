import { useMutation } from "../../lib/localApi";
import { Minus, Plus, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { dateInputToMillis, errorMessage, formatDate, millisToInput, todayInput } from "../sales/format";
import { financeApi, type FinanceOverview } from "./financeApi";
import { fieldClass, formatRs } from "./format";
import { LedgerTable, Pager } from "./LedgerBits";
import { Modal } from "./Modal";

const pageSize = 8;

export function CashInHandTab({ overview }: { overview: FinanceOverview | undefined }) {
  const [opening, setOpening] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [page, setPage] = useState(1);
  const cash = overview?.cash;
  const rows = cash?.transactions ?? [];
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const visible = rows.slice((page - 1) * pageSize, page * pageSize);
  const loading = overview === undefined;

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Cash in Hand</h1>
          <p className="mt-1 text-sm text-slate-500">Track your physical cash balance.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => setOpening(true)}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Edit Opening
          </button>
          <button
            type="button"
            onClick={() => setAdjusting(true)}
            className="rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            + Adjust Cash
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-3">
        <div className="flex items-center gap-3 rounded-2xl border border-amber-100 bg-amber-50 px-4 py-4">
          <span className="flex size-11 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
            <Wallet className="size-5" />
          </span>
          <div>
            <p className="text-sm text-slate-500">Current Balance</p>
            <p className="text-xl font-semibold text-slate-900">{loading || !cash ? "—" : formatRs(cash.currentBalance)}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-4">
          <span className="flex size-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
            <Plus className="size-5" />
          </span>
          <div>
            <p className="text-sm text-slate-500">Total In</p>
            <p className="text-xl font-semibold text-emerald-600">{loading || !cash ? "—" : formatRs(cash.totalIn)}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-rose-100 bg-rose-50 px-4 py-4">
          <span className="flex size-11 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
            <Minus className="size-5" />
          </span>
          <div>
            <p className="text-sm text-slate-500">Total Out</p>
            <p className="text-xl font-semibold text-rose-600">{loading || !cash ? "—" : formatRs(cash.totalOut)}</p>
          </div>
        </div>
      </div>

      {cash ? (
        <p className="mt-4 text-sm text-slate-400">
          Opening balance {formatRs(cash.openingAmount)} as of {formatDate(cash.asOfDate)}
        </p>
      ) : null}

      <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200">
        {loading ? (
          <p className="px-4 py-10 text-center text-sm text-slate-500">Loading cash...</p>
        ) : (
          <LedgerTable bare rows={visible} empty="No cash transactions yet." />
        )}
        {!loading && rows.length > 0 ? (
          <Pager page={page} pageCount={pageCount} total={rows.length} pageSize={pageSize} onPage={setPage} />
        ) : null}
      </div>

      {opening && cash ? (
        <OpeningModal
          amount={cash.openingAmount}
          asOf={cash.asOfDate}
          onClose={() => setOpening(false)}
        />
      ) : null}
      {adjusting && cash ? (
        <AdjustCashModal balance={cash.currentBalance} onClose={() => setAdjusting(false)} />
      ) : null}
    </div>
  );
}

function OpeningModal({
  amount,
  asOf,
  onClose,
}: {
  amount: number;
  asOf: number;
  onClose: () => void;
}) {
  const setCashOpening = useMutation(financeApi.setCashOpening);
  const [opening, setOpening] = useState(amount.toFixed(2));
  const [date, setDate] = useState(millisToInput(asOf));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function onSave() {
    const value = Number(opening);
    if (!Number.isFinite(value)) {
      setError("Enter an opening amount.");
      return;
    }
    if (!date) {
      setError("Choose a date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await setCashOpening({ openingAmount: value, asOfDate: dateInputToMillis(date) });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the opening balance."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="Set Opening Balance"
      subtitle="This is the cash amount you have on hand as of the given date."
      onClose={onClose}
      saving={saving}
    >
      <div className="mt-5 space-y-4">
        <label className="block text-sm font-medium text-slate-800">
          Opening Amount<span className="text-rose-500">*</span>
          <input
            type="number"
            step="0.01"
            value={opening}
            onChange={(event) => setOpening(event.target.value)}
            className={fieldClass}
          />
        </label>
        <label className="block text-sm font-medium text-slate-800">
          As of Date<span className="text-rose-500">*</span>
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={fieldClass} />
        </label>
      </div>
      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void onSave()}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </Modal>
  );
}

function AdjustCashModal({ balance, onClose }: { balance: number; onClose: () => void }) {
  const adjustCash = useMutation(financeApi.adjustCash);
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState("0.00");
  const [date, setDate] = useState(todayInput());
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function onSave() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Amount must be more than zero.");
      return;
    }
    if (!date) {
      setError("Choose a date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await adjustCash({
        direction,
        amount: value,
        date: dateInputToMillis(date),
        description: description.trim() || undefined,
      });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not adjust cash."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Adjust Cash" onClose={onClose} saving={saving}>
      <p className="mt-1 text-sm text-slate-500">Current balance: {formatRs(balance)}</p>
      <div className="mt-5 space-y-4">
        <fieldset>
          <legend className="text-sm font-medium text-slate-800">
            Type<span className="text-rose-500">*</span>
          </legend>
          <div className="mt-2 flex gap-4 text-sm text-slate-700">
            <label className="inline-flex items-center gap-2">
              <input type="radio" name="cash-adjust" checked={direction === "in"} onChange={() => setDirection("in")} />
              Add Cash
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="radio" name="cash-adjust" checked={direction === "out"} onChange={() => setDirection("out")} />
              Reduce Cash
            </label>
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-slate-800">
            Amount<span className="text-rose-500">*</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            Date<span className="text-rose-500">*</span>
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={fieldClass} />
          </label>
        </div>
        <label className="block text-sm font-medium text-slate-800">
          Description
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Optional note..."
            className={fieldClass}
          />
        </label>
      </div>
      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void onSave()}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </Modal>
  );
}
