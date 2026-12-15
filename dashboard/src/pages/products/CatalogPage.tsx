import { SlideTable } from "../../components/SlideTable";
import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { errorMessage } from "../sales/format";

type CatalogItem = {
  _id: string;
  name: string;
  description?: string;
};

export function CatalogPage({
  title,
  intro,
  noun,
  items,
  onSave,
  onDelete,
}: {
  title: string;
  intro: string;
  noun: string;
  items: CatalogItem[] | undefined;
  onSave: (item: { id?: string; name: string; description: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const openNew = Boolean((location.state as { add?: boolean } | null)?.add);
  const [form, setForm] = useState<CatalogItem | "new" | null>(openNew ? "new" : null);

  useEffect(() => {
    if (!openNew) return;
    setForm("new");
  }, [openNew]);
  const [pendingDelete, setPendingDelete] = useState<CatalogItem | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const rows = [...(items ?? [])].sort((a, b) => a.name.localeCompare(b.name));

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await onDelete(pendingDelete._id);
      setPendingDelete(null);
    } catch (caught) {
      setDeleteError(errorMessage(caught, "Could not delete this."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{intro}</p>
        </div>
        <button
          type="button"
          onClick={() => setForm("new")}
          className="shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Add {noun}
        </button>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
        <table className="w-full min-w-[520px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Description</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items === undefined ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center text-slate-500">
                  Loading {title.toLowerCase()}...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center text-slate-500">
                  No {title.toLowerCase()} yet.
                </td>
              </tr>
            ) : (
              rows.map((item) => (
                <tr key={item._id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-medium text-slate-800">{item.name}</td>
                  <td className="max-w-md px-4 py-3 text-slate-600">
                    <span className="line-clamp-2">{item.description || "—"}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={`Edit ${item.name}`}
                        onClick={() => setForm(item)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${item.name}`}
                        onClick={() => {
                          setDeleteError("");
                          setPendingDelete(item);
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

      {form ? (
        <CatalogForm
          key={form === "new" ? "new" : form._id}
          noun={noun}
          item={form === "new" ? null : form}
          onClose={() => {
            setForm(null);
            if (openNew) navigate(location.pathname, { replace: true, state: null });
          }}
          onSave={onSave}
        />
      ) : null}

      {pendingDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-catalog-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="delete-catalog-title" className="text-lg font-semibold text-slate-900">
              Delete {pendingDelete.name}?
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Products that used this {noun} will keep their other details.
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

function CatalogForm({
  noun,
  item,
  onClose,
  onSave,
}: {
  noun: string;
  item: CatalogItem | null;
  onClose: () => void;
  onSave: (item: { id?: string; name: string; description: string }) => Promise<void>;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Enter a name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave({
        id: item?._id,
        name,
        description,
      });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="catalog-form-title"
        onSubmit={(event) => void onSubmit(event)}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2 id="catalog-form-title" className="text-lg font-semibold text-slate-900">
          {item ? `Edit ${noun}` : `Add ${noun}`}
        </h2>
        <label className="mt-5 block text-sm font-medium text-slate-700">
          {noun[0].toUpperCase() + noun.slice(1)} name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-400"
          />
        </label>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Description
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            className="mt-1 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal outline-none focus:border-blue-400"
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
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
