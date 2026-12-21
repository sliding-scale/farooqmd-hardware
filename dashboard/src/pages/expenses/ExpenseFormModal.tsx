import { api, useMutation } from "../../lib/localApi";
import { useBankChoice, usePaymentSource } from "../../components/bankChoice";
import { BankSelect } from "../../components/BankSelect";
import { SplitAmounts } from "../../components/SplitAmounts";
import { splitBank, splitError, splitFromBank, type SplitDraft } from "../../components/splitPayment";
import { PaymentSourceSelect } from "../../components/PaymentSourceSelect";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { errorMessage } from "../sales/format";
import { InlineAddName } from "../../components/InlineAddName";
import { type PaymentMethod } from "./paymentMethods";
import { Select } from "../../components/Select";

export type ExpenseDraft = {
  _id: Id<"expenses">;
  date: number;
  categoryId: Id<"expenseCategories">;
  amount: number;
  paymentMethod: PaymentMethod;
  bankName?: string;
  // Split (cash + bank): the part paid from bankName; the rest was cash.
  bankAmount?: number;
  payee?: string;
  reference?: string;
  description?: string;
};

type CategoryOption = {
  _id: Id<"expenseCategories">;
  name: string;
};

const fieldClass =
  "mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400";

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

function millisToInput(value: number) {
  const date = new Date(value);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function ExpenseFormModal({
  categories,
  expense,
  onClose,
}: {
  categories: CategoryOption[];
  expense: ExpenseDraft | null;
  onClose: () => void;
}) {
  const create = useMutation(api.expenses.create);
  const update = useMutation(api.expenses.update);
  const createCategory = useMutation(api.expenseCategories.create);
  const [date, setDate] = useState(expense ? millisToInput(expense.date) : todayInput());
  const [categoryId, setCategoryId] = useState(expense?.categoryId ?? "");
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const source = usePaymentSource(expense ?? undefined);
  const splitAccount = useBankChoice(expense?.bankName);
  const [bankAmount, setBankAmount] = useState<SplitDraft>(() => splitFromBank(expense?.bankAmount));
  const [payee, setPayee] = useState(expense?.payee ?? "");
  const [reference, setReference] = useState(expense?.reference ?? "");
  const [description, setDescription] = useState(expense?.description ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  async function onSave() {
    if (!date) {
      setError("Choose a date.");
      return;
    }
    if (!categoryId) {
      setError(categories.length === 0 ? "Add a category before recording an expense." : "Choose a category.");
      return;
    }
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Amount must be more than zero.");
      return;
    }
    if (source.split) {
      const message = splitError(bankAmount, Math.round(value * 100) / 100);
      if (message) {
        setError(message);
        return;
      }
    }
    setSaving(true);
    setError("");
    const payload = {
      date: dateInputToMillis(date),
      categoryId: categoryId as Id<"expenseCategories">,
      amount: value,
      paymentMethod: source.method,
      bankName: source.split ? splitAccount.bankName || undefined : source.bankName,
      bankAmount: source.split ? splitBank(bankAmount, Math.round(value * 100) / 100) : undefined,
      payee: payee.trim() || undefined,
      reference: reference.trim() || undefined,
      description: description.trim() || undefined,
    };
    try {
      if (expense) await update({ id: expense._id, ...payload });
      else await create(payload);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this expense."));
    } finally {
      setSaving(false);
    }
  }

  const sorted = [...categories].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-form-title"
        className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="expense-form-title" className="text-xl font-semibold text-slate-900">
              {expense ? "Edit expense" : "Add expense"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">Record money spent outside stock purchases.</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-800">
            Date
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={fieldClass} />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            Category
            <Select
              aria-label="Category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className={fieldClass}
            >
              <option value="">Select category</option>
              {sorted.map((category) => (
                <option key={category._id} value={category._id}>
                  {category.name}
                </option>
              ))}
            </Select>
            <InlineAddName
              label="Add Category"
              placeholder="Category name"
              onCreate={async (newName) => {
                const id = await createCategory({ name: newName });
                setCategoryId(id);
              }}
            />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            Amount
            <input
              type="number"
              min="0"
              step="any"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0"
              className={fieldClass}
            />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            Payment method
            <PaymentSourceSelect source={source} className={fieldClass} allowSplit />
          </label>
          {source.split ? (
            <div className="space-y-4">
              <BankSelect
                choice={splitAccount}
                label="Paid from bank"
                labelClassName="text-sm font-medium text-slate-800"
                selectClassName={fieldClass}
                allowUnassigned
              />
              <SplitAmounts
                className="grid grid-cols-2 gap-4"
                value={bankAmount}
                onChange={setBankAmount}
                total={Number.isFinite(Number(amount)) ? Number(amount) : 0}
                labelClassName="text-sm font-medium text-slate-800"
                inputClassName={fieldClass}
              />
            </div>
          ) : null}
          <label className="block text-sm font-medium text-slate-800">
            Payee
            <input
              value={payee}
              onChange={(event) => setPayee(event.target.value)}
              placeholder="Who was paid"
              className={fieldClass}
            />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            Reference #
            <input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="e.g. Bill 12"
              className={fieldClass}
            />
          </label>
        </div>
        <label className="mt-4 block text-sm font-medium text-slate-800">
          Description
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            placeholder="What this expense was for"
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400"
          />
        </label>
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        <div className="mt-6 flex justify-end gap-2">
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
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
