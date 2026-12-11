import { useMutation } from "convex/react";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { partyTypeLabel, partyTypes, type PartyType } from "./partyTypes";

export type PartyDraft = {
  _id: Id<"parties">;
  code: string;
  name: string;
  type: PartyType;
  phone?: string;
  address?: string;
  isActive: boolean;
};

export function PartyFormModal({
  party,
  onClose,
}: {
  party: PartyDraft | null;
  onClose: () => void;
}) {
  const createParty = useMutation(api.parties.create);
  const updateParty = useMutation(api.parties.update);
  const [name, setName] = useState(party?.name ?? "");
  const [type, setType] = useState<PartyType>(party?.type ?? "customer");
  const [phone, setPhone] = useState(party?.phone ?? "");
  const [address, setAddress] = useState(party?.address ?? "");
  const [inactive, setInactive] = useState(party ? !party.isActive : false);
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
      const fields = {
        name,
        type,
        phone,
        address,
        isActive: !inactive,
      };
      if (party) {
        await updateParty({ id: party._id, ...fields });
      } else {
        await createParty(fields);
      }
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save this party.");
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="party-form-title"
        onSubmit={onSubmit}
        className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2 id="party-form-title" className="text-lg font-semibold text-slate-900">
          {party ? "Edit party" : "Add party"}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {party
            ? `Code ${party.code}`
            : "A unique code is assigned when you save."}
        </p>

        <fieldset className="mt-5">
          <legend className="text-sm font-medium text-slate-700">Type</legend>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {partyTypes.map((option) => {
              const selected = type === option;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setType(option)}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                    selected
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {partyTypeLabel[option]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="mt-4 block text-sm font-medium text-slate-700">
          Name
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal text-slate-900 outline-none focus:border-blue-400"
          />
        </label>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Phone number
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal text-slate-900 outline-none focus:border-blue-400"
          />
        </label>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Billing address
          <textarea
            value={address}
            rows={3}
            onChange={(event) => setAddress(event.target.value)}
            className="mt-1 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-blue-400"
          />
        </label>
        <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={inactive}
            onChange={(event) => setInactive(event.target.checked)}
            className="size-4 rounded border-slate-300"
          />
          Mark as inactive
        </label>

        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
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
