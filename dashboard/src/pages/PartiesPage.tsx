import { SlideTable } from "../components/SlideTable";
import { api, useQuery, useMutation } from "../lib/localApi";
import { MoreHorizontal, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Id } from "../../../backend/convex/_generated/dataModel";
import { useAuth } from "../lib/auth";
import { errorMessage } from "./sales/format";
import { PartyFormModal, type PartyDraft } from "./parties/PartyFormModal";
import {
  partyTypeClass,
  partyTypeLabel,
  partyTypes,
  type PartyType,
} from "./parties/partyTypes";
import { Select } from "../components/Select";

type TypeFilter = "all" | PartyType;
type StatusFilter = "all" | "active" | "inactive";

// Which ledgers a party has: a party that is both customer and vendor has two.
function ledgerLinks(party: PartyDraft & { isWalkIn?: boolean }) {
  const links: { label: string; to: string }[] = [];
  if (party.isWalkIn) return links;
  const both = party.type === "both";
  if (party.type !== "vendor") {
    links.push({ label: both ? "Customer ledger" : "View ledger", to: `/ledgers/customers?party=${party._id}` });
  }
  if (party.type !== "customer") {
    links.push({ label: both ? "Vendor ledger" : "View ledger", to: `/ledgers/vendors?party=${party._id}` });
  }
  return links;
}

type MenuState = {
  id: Id<"parties">;
  top: number;
  left: number;
};

function matchesQuery(party: PartyDraft, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [party.name, party.code, party.phone ?? ""].some((value) =>
    value.toLowerCase().includes(needle),
  );
}

export function PartiesPage() {
  const parties = useQuery(api.parties.list);
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user.role === "admin";
  const removeParty = useMutation(api.parties.remove);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [form, setForm] = useState<PartyDraft | "new" | null>(null);
  const [details, setDetails] = useState<PartyDraft | null>(null);
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PartyDraft | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const incomingId = (location.state as { partyId?: Id<"parties"> } | null)?.partyId;
  const incoming = incomingId
    ? parties?.find((item) => item._id === incomingId)
    : undefined;
  if (incoming && location.key !== openedKey) {
    setOpenedKey(location.key);
    setDetails(incoming);
  }

  useEffect(() => {
    if (!menu) return;
    function close() {
      setMenu(null);
    }
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  const rows = (parties ?? [])
    .filter((party) => {
      if (typeFilter !== "all" && party.type !== typeFilter) return false;
      if (statusFilter === "active" && !party.isActive) return false;
      if (statusFilter === "inactive" && party.isActive) return false;
      return matchesQuery(party, query);
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  function openMenu(partyId: Id<"parties">, button: HTMLButtonElement) {
    if (menu?.id === partyId) {
      setMenu(null);
      return;
    }
    const rect = button.getBoundingClientRect();
    const party = parties?.find((item) => item._id === partyId);
    const extra = isAdmin && party ? ledgerLinks(party).length : 0;
    const menuHeight = 132 + extra * 36;
    const top =
      rect.bottom + menuHeight > window.innerHeight
        ? rect.top - menuHeight
        : rect.bottom + 4;
    setMenu({ id: partyId, top, left: Math.max(8, rect.right - 176) });
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await removeParty({ id: pendingDelete._id });
      setPendingDelete(null);
    } catch (caught) {
      setDeleteError(errorMessage(caught, "Could not delete this party."));
    } finally {
      setDeleting(false);
    }
  }

  const menuParty = rows.find((party) => party._id === menu?.id) ?? null;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Parties</h1>
          <p className="mt-1 text-sm text-slate-500">
            Customers and vendors you buy from and sell to.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setForm("new")}
          className="shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Add Party
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className="relative block min-w-56 flex-1">
          <span className="sr-only">Search parties</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name, code, or phone"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
          />
        </label>
        <Select
          aria-label="Filter by type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value as TypeFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All types</option>
          {partyTypes.map((type) => (
            <option key={type} value={type}>
              {partyTypeLabel[type]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </Select>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Phone</th>
              <th className="px-4 py-3 font-medium">Billing address</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {parties === undefined ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  Loading parties...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  {parties.length === 0
                    ? "No parties yet. Add a customer or vendor."
                    : "No parties match this search."}
                </td>
              </tr>
            ) : (
              rows.map((party) => (
                <tr key={party._id} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-800">{party.name}</p>
                    <p className="text-xs text-slate-400">{party.code}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${partyTypeClass[party.type]}`}
                    >
                      {partyTypeLabel[party.type]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{party.phone || "—"}</td>
                  <td className="max-w-64 px-4 py-3 text-slate-600">
                    <span className="line-clamp-2">{party.address || "—"}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        party.isActive
                          ? "bg-emerald-50 text-emerald-600"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {party.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      aria-label={`Actions for ${party.name}`}
                      aria-haspopup="menu"
                      aria-expanded={menu?.id === party._id}
                      onClick={(event) => openMenu(party._id, event.currentTarget)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </SlideTable>
      </div>

      {menu && menuParty ? (
        <>
          <button
            type="button"
            aria-label="Close actions"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setMenu(null)}
          />
          <div
            role="menu"
            className="fixed z-50 w-44 rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
            style={{ top: menu.top, left: menu.left }}
          >
            <button
              type="button"
              role="menuitem"
              className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
              onClick={() => {
                setDetails(menuParty);
                setMenu(null);
              }}
            >
              View details
            </button>
            {isAdmin
              ? ledgerLinks(menuParty).map((link) => (
                  <button
                    key={link.to}
                    type="button"
                    role="menuitem"
                    className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                    onClick={() => {
                      setMenu(null);
                      navigate(link.to);
                    }}
                  >
                    {link.label}
                  </button>
                ))
              : null}
            <button
              type="button"
              role="menuitem"
              className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
              onClick={() => {
                setForm(menuParty);
                setMenu(null);
              }}
            >
              Edit
            </button>
            <button
              type="button"
              role="menuitem"
              className="block w-full px-3 py-2 text-left text-sm text-rose-600 hover:bg-rose-50"
              onClick={() => {
                setDeleteError("");
                setPendingDelete(menuParty);
                setMenu(null);
              }}
            >
              Delete
            </button>
          </div>
        </>
      ) : null}

      {form ? (
        <PartyFormModal
          key={form === "new" ? "new" : form._id}
          party={form === "new" ? null : form}
          onClose={() => setForm(null)}
        />
      ) : null}

      {details ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="party-details-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="party-details-title" className="text-lg font-semibold text-slate-900">
              {details.name}
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Code</dt>
                <dd className="font-medium text-slate-800">{details.code}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Type</dt>
                <dd>
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${partyTypeClass[details.type]}`}
                  >
                    {partyTypeLabel[details.type]}
                  </span>
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Phone</dt>
                <dd className="text-slate-800">{details.phone || "—"}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Billing address</dt>
                <dd className="mt-1 text-slate-800">{details.address || "—"}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Status</dt>
                <dd className="text-slate-800">{details.isActive ? "Active" : "Inactive"}</dd>
              </div>
            </dl>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDetails(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              {isAdmin
                ? ledgerLinks(details).map((link) => (
                    <button
                      key={link.to}
                      type="button"
                      onClick={() => navigate(link.to)}
                      className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {link.label}
                    </button>
                  ))
                : null}
              <button
                type="button"
                onClick={() => {
                  setForm(details);
                  setDetails(null);
                }}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                Edit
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
            aria-labelledby="delete-party-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="delete-party-title" className="text-lg font-semibold text-slate-900">
              Delete {pendingDelete.name}?
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              {pendingDelete.code} will be removed from the list.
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
