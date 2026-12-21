import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { CalendarRange, Pencil, Search, Trash2, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { formatMoney } from "../../lib/money";
import { errorMessage } from "../sales/format";
import { ExpenseFormModal, type ExpenseDraft } from "./ExpenseFormModal";
import { Select } from "../../components/Select";

function formatDate(value: number) {
  return new Date(value).toLocaleDateString("en-GB");
}

function dayKey(value: number) {
  const date = new Date(value);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function monthKey(value: number) {
  const date = new Date(value);
  return date.getFullYear() * 100 + date.getMonth();
}

function inputDayKey(value: string) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return year * 10000 + month * 100 + day;
}

export function ExpensesPage() {
  const expenses = useQuery(api.expenses.list);
  const categories = useQuery(api.expenseCategories.list);
  const removeExpense = useMutation(api.expenses.remove);
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ExpenseDraft | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ExpenseDraft | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const needle = query.trim().toLowerCase();
  const fromKey = inputDayKey(from);
  const toKey = inputDayKey(to);
  const rows = (expenses ?? []).filter((expense) => {
    if (categoryId !== "all" && expense.categoryId !== categoryId) return false;
    const key = dayKey(expense.date);
    if (fromKey !== null && key < fromKey) return false;
    if (toKey !== null && key > toKey) return false;
    if (!needle) return true;
    return [expense.reference ?? "", expense.description ?? "", expense.payee ?? ""].some((value) =>
      value.toLowerCase().includes(needle),
    );
  });
  const [now] = useState(() => Date.now());
  const today = dayKey(now);
  const month = monthKey(now);
  const todayTotal = (expenses ?? [])
    .filter((expense) => dayKey(expense.date) === today)
    .reduce((sum, expense) => sum + expense.amount, 0);
  const monthTotal = (expenses ?? [])
    .filter((expense) => monthKey(expense.date) === month)
    .reduce((sum, expense) => sum + expense.amount, 0);
  const loading = expenses === undefined || categories === undefined;
  const categoryOptions = [...(categories ?? [])].sort((a, b) => a.name.localeCompare(b.name));

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await removeExpense({ id: pendingDelete._id });
      setPendingDelete(null);
    } catch (caught) {
      setDeleteError(errorMessage(caught, "Could not delete this expense."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">All Expenses</h1>
          <p className="mt-1 text-sm text-slate-500">Money spent that is not a stock purchase.</p>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Add expense
        </button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Summary
          label="Today's expenses"
          value={loading ? "—" : formatMoney(todayTotal)}
          card="bg-blue-50"
          iconClass="bg-blue-100 text-blue-600"
          icon={<Wallet className="size-5" />}
        />
        <Summary
          label="This month"
          value={loading ? "—" : formatMoney(monthTotal)}
          card="bg-emerald-50"
          iconClass="bg-emerald-100 text-emerald-600"
          icon={<CalendarRange className="size-5" />}
        />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Search expenses</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search ref #, description, or payee"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
          />
        </label>
        <Select
          aria-label="Filter by category"
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All categories</option>
          {categoryOptions.map((category) => (
            <option key={category._id} value={category._id}>
              {category.name}
            </option>
          ))}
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

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Payee</th>
                <th className="px-4 py-3 font-medium">Description</th>
                <th className="px-4 py-3 font-medium">Ref #</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Loading expenses...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    {expenses.length === 0 ? "No expenses yet." : "No expenses match these filters."}
                  </td>
                </tr>
              ) : (
                rows.map((expense) => (
                  <tr key={expense._id} className="border-t border-slate-100">
                    <td className="px-4 py-3 text-slate-600">{formatDate(expense.date)}</td>
                    <td className="px-4 py-3 text-slate-700">{expense.categoryName}</td>
                    <td className="px-4 py-3 text-slate-600">{expense.payee || "—"}</td>
                    <td className="max-w-xs px-4 py-3 text-slate-600">
                      <span className="line-clamp-2">{expense.description || "—"}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{expense.reference || "—"}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">
                      {formatMoney(expense.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          aria-label={`Edit expense ${expense.reference || expense.categoryName}`}
                          onClick={() =>
                            setEditing({
                              _id: expense._id,
                              date: expense.date,
                              categoryId: expense.categoryId,
                              amount: expense.amount,
                              paymentMethod: expense.paymentMethod,
                              bankName: expense.bankName,
                              bankAmount: expense.bankAmount,
                              payee: expense.payee,
                              reference: expense.reference,
                              description: expense.description,
                            })
                          }
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                        >
                          <Pencil className="size-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete expense ${expense.reference || expense.categoryName}`}
                          onClick={() => {
                            setDeleteError("");
                            setPendingDelete({
                              _id: expense._id,
                              date: expense.date,
                              categoryId: expense.categoryId,
                              amount: expense.amount,
                              paymentMethod: expense.paymentMethod,
                              bankName: expense.bankName,
                              bankAmount: expense.bankAmount,
                              payee: expense.payee,
                              reference: expense.reference,
                              description: expense.description,
                            });
                          }}
                          className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </SlideTable>
      </div>

      {adding && categories ? (
        <ExpenseFormModal
          categories={categories}
          expense={null}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {editing && categories ? (
        <ExpenseFormModal
          key={editing._id}
          categories={categories}
          expense={editing}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {pendingDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-expense-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="delete-expense-title" className="text-lg font-semibold text-slate-900">
              Delete this expense?
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              {formatMoney(pendingDelete.amount)} will be removed from the list.
            </p>
            {deleteError ? <p className="mt-3 text-sm text-rose-600">{deleteError}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Delete"}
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
