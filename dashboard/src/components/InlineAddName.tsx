import { useState } from "react";
import { errorMessage } from "../pages/sales/format";

// A small "Add X" link that opens a name field in place, so a new
// category or brand can be created without leaving the current form.
export function InlineAddName({
  label,
  placeholder,
  onCreate,
}: {
  label: string;
  placeholder: string;
  onCreate: (name: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function close() {
    setOpen(false);
    setName("");
    setError("");
  }

  async function onAdd() {
    if (!name.trim()) {
      setError("Enter a name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onCreate(name.trim());
      close();
    } catch (caught) {
      setError(errorMessage(caught, "Could not add this."));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1 text-xs font-medium text-blue-600 hover:text-blue-700"
      >
        {label}
      </button>
    );
  }

  return (
    <span className="mt-2 block">
      <span className="flex gap-2">
        <input
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void onAdd();
            }
            if (event.key === "Escape") {
              event.stopPropagation();
              close();
            }
          }}
          placeholder={placeholder}
          className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400"
        />
        <button
          type="button"
          disabled={saving}
          onClick={() => void onAdd()}
          className="rounded-lg bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {saving ? "Adding..." : "Add"}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={close}
          className="rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          Cancel
        </button>
      </span>
      {error ? <span className="mt-1 block text-xs font-normal text-rose-600">{error}</span> : null}
    </span>
  );
}
