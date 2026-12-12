import { useMutation, useQuery } from "convex/react";
import { Pencil, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";

function errorMessage(caught: unknown, fallback: string) {
  if (!(caught instanceof Error)) return fallback;
  const line =
    caught.message.split("\n").find((part) => part.includes("Uncaught Error:")) ?? caught.message;
  return line.replace(/^Uncaught Error:\s*/, "").trim() || fallback;
}

export function ExpenseCategoriesPage() {
  const categories = useQuery(api.expenseCategories.list);
  const expenses = useQuery(api.expenses.list);
  const create = useMutation(api.expenseCategories.create);
  const update = useMutation(api.expenseCategories.update);
  const remove = useMutation(api.expenseCategories.remove);
  const [form, setForm] = useState<{ id?: Id<"expenseCategories">; name: string } | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: Id<"expenseCategories">; name: string } | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!form) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) setForm(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [form, saving]);

  const counts = new Map<string, number>();
  for (const expense of expenses ?? []) {
    counts.set(expense.categoryId, (counts.get(expense.categoryId) ?? 0) + 1);
  }
  const rows = [...(categories ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const loading = categories === undefined || expenses === undefined;

  function openForm(next: { id?: Id<"expenseCategories">; name: string } | null) {
    setError("");
    setName(next?.name ?? "");
    setForm(next);
  }

  async function onSave() {
    if (!form) return;
    if (!name.trim()) {
      setError("Enter a name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (form.id) await update({ id: form.id, name });
      else await create({ name });
      setForm(null);
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this category."));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await remove({ id: pendingDelete.id });
      setPendingDelete(null);
    } catch (caught) {
      setDeleteError(errorMessage(caught, "Could not delete this category."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Categories</h1>
          <p className="mt-1 text-sm text-slate-500">Groups for expenses, such as rent, wages, or electricity.</p>
        </div>
        <button
          type="button"
          onClick={() => openForm({ name: "" })}
          className="shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Add category
        </button>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 text-right font-medium">Expenses</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center text-slate-500">
                  Loading categories...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center text-slate-500">
                  No categories yet.
                </td>
              </tr>
            ) : (
              rows.map((category) => (
                <tr key={category._id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-medium text-slate-800">{category.name}</td>
                  <td className="px-4 py-3 text-right text-slate-600">{counts.get(category._id) ?? 0}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={`Edit ${category.name}`}
                        onClick={() => openForm({ id: category._id, name: category.name })}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${category.name}`}
                        onClick={() => {
                          setDeleteError("");
                          setPendingDelete({ id: category._id, name: category.name });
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
      </div>

      {form ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="expense-category-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="expense-category-title" className="text-lg font-semibold text-slate-900">
                {form.id ? "Edit category" : "Add category"}
              </h2>
              <button
                type="button"
                aria-label="Close"
                disabled={saving}
                onClick={() => setForm(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="size-5" />
              </button>
            </div>
            <label className="mt-4 block text-sm font-medium text-slate-800">
              Name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Category name"
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
              />
            </label>
            {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setForm(null)}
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
      ) : null}

      {pendingDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-expense-category-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="delete-expense-category-title" className="text-lg font-semibold text-slate-900">
              Delete {pendingDelete.name}?
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              A category that is already used on an expense stays on the list.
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
