import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { BadgeCheck, CalendarClock, Search, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dayKey, errorMessage, formatDate, inputDayKey } from "../sales/format";
import { paymentLabel, paymentMethods, type PaymentMethod } from "../sales/options";
import { RowMenu } from "../sales/RowMenu";
import { Select } from "../../components/Select";

type MethodFilter = "all" | PaymentMethod;
type StatusFilter = "all" | "cleared" | "not_cleared";

function sameMonth(value: number, now: Date) {
  const date = new Date(value);
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

function sameDay(value: number, now: Date) {
  const date = new Date(value);
  return sameMonth(value, now) && date.getDate() === now.getDate();
}

export function TransactionsPage() {
  const data = useQuery(api.vendorPayments.transactions);
  const removePayment = useMutation(api.vendorPayments.remove);
  const setPaymentStatus = useMutation(api.vendorPayments.setStatus);
  const [now] = useState(() => new Date());
  const [query, setQuery] = useState("");
  const [vendorId, setVendorId] = useState("all");
  const [method, setMethod] = useState<MethodFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pendingId, setPendingId] = useState<Id<"payments"> | null>(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");

  // A payment on a bill that still has money due is not cleared, whatever was saved for it.
  const rows = (data?.rows ?? []).map((row) => {
    const partial = typeof row.billOpen === "number" && row.billOpen > 0.001;
    return { ...row, partial, status: partial ? ("not_cleared" as const) : row.status };
  });
  const fromKey = inputDayKey(from);
  const toKey = inputDayKey(to);
  const needle = query.trim().toLowerCase();
  const visible = rows.filter((row) => {
    if (vendorId !== "all" && row.vendorId !== vendorId) return false;
    if (method !== "all" && row.method !== method) return false;
    if (status !== "all" && row.status !== status) return false;
    const key = dayKey(row.date);
    if (fromKey !== null && key < fromKey) return false;
    if (toKey !== null && key > toKey) return false;
    if (!needle) return true;
    return `${row.vendorName} ${row.billNumber} ${row.reference} ${row.number}`.toLowerCase().includes(needle);
  });
  const openBills = data?.openBills ?? [];
  const pendingMonth = openBills.filter((bill) => sameMonth(bill.date, now)).reduce((sum, bill) => sum + bill.open, 0);
  const pendingToday = openBills.filter((bill) => sameDay(bill.date, now)).reduce((sum, bill) => sum + bill.open, 0);
  const clearedMonth = rows
    .filter((row) => row.status === "cleared" && sameMonth(row.date, now))
    .reduce((sum, row) => sum + row.amount, 0);
  const monthCount = openBills.filter((bill) => sameMonth(bill.date, now)).length;
  const todayCount = openBills.filter((bill) => sameDay(bill.date, now)).length;
  const clearedCount = rows.filter((row) => row.status === "cleared" && sameMonth(row.date, now)).length;
  const pending = rows.find((row) => row.id === pendingId) ?? null;
  const loading = data === undefined;

  async function confirmDelete() {
    if (!pending) return;
    setActing(true);
    setActionError("");
    try {
      await removePayment({ id: pending.id });
      setPendingId(null);
    } catch (caught) {
      setActionError(errorMessage(caught, "Could not delete that payment."));
    } finally {
      setActing(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Vendor transactions</h1>
          <p className="mt-1 text-sm text-slate-500">Payments made to vendors.</p>
        </div>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-3">
        <Stat
          label="Pending this month"
          value={loading ? "—" : formatMoney(pendingMonth)}
          hint={loading ? "" : `${monthCount} bill${monthCount === 1 ? "" : "s"}`}
          card="bg-amber-50"
          iconClass="bg-amber-100 text-amber-600"
          icon={<Wallet className="size-5" />}
        />
        <Stat
          label="Due today"
          value={loading ? "—" : formatMoney(pendingToday)}
          hint={loading ? "" : `${todayCount} bill${todayCount === 1 ? "" : "s"}`}
          card="bg-blue-50"
          iconClass="bg-blue-100 text-blue-600"
          icon={<CalendarClock className="size-5" />}
        />
        <Stat
          label="Cleared this month"
          value={loading ? "—" : formatMoney(clearedMonth)}
          hint={loading ? "" : `${clearedCount} payment${clearedCount === 1 ? "" : "s"}`}
          card="bg-emerald-50"
          iconClass="bg-emerald-100 text-emerald-600"
          icon={<BadgeCheck className="size-5" />}
        />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Search transactions</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search vendor, ref, bill #"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
          />
        </label>
        <Select
          aria-label="Filter by vendor"
          value={vendorId}
          onChange={(event) => setVendorId(event.target.value)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All vendors</option>
          {(data?.vendors ?? []).map((vendor) => (
            <option key={vendor.id} value={vendor.id}>
              {vendor.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Filter by type"
          value={method}
          onChange={(event) => setMethod(event.target.value as MethodFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All types</option>
          {paymentMethods.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Filter by status"
          value={status}
          onChange={(event) => setStatus(event.target.value as StatusFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All statuses</option>
          <option value="not_cleared">Not cleared</option>
          <option value="cleared">Cleared</option>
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

      {actionError ? <p className="mt-4 text-sm text-rose-600">{actionError}</p> : null}

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
          <table className="w-full min-w-[1120px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Vendor</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Ref #</th>
                <th className="px-4 py-3 font-medium">Bank</th>
                <th className="px-4 py-3 font-medium">Payment date</th>
                <th className="px-4 py-3 font-medium">Payment status</th>
                <th className="px-4 py-3 font-medium">Bill status</th>
                <th className="px-4 py-3 text-right font-medium">Amount paid</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-16 text-center text-slate-500">
                    Loading transactions...
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-16 text-center text-slate-500">
                    {rows.length === 0 ? "No vendor payments yet." : "Nothing matches these filters."}
                  </td>
                </tr>
              ) : (
                visible.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="px-4 py-3 text-slate-600">{formatDate(row.date)}</td>
                    <td className="px-4 py-3 text-slate-800">
                      {row.vendorName}
                      {row.billNumber ? <span className="text-slate-400"> ({row.billNumber})</span> : null}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                        {paymentLabel(row.method)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.reference || "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{row.bankName || "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(row.date)}</td>
                    <td className="px-4 py-3">
                      {row.status === "cleared" ? (
                        <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                          Cleared
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                          Not cleared
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {row.billOpen === null || row.billOpen === undefined ? (
                        <span className="text-slate-400">—</span>
                      ) : row.billOpen > 0.001 ? (
                        <span className="inline-flex rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-rose-700">
                          Partial · {formatMoney(row.billOpen)} due
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-emerald-700">
                          Paid in full
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="font-medium text-slate-800">{formatMoney(row.amount)}</span>
                      {row.billTotal !== null && row.billTotal !== undefined && row.billTotal - row.amount > 0.001 ? (
                        <span className="block text-xs text-slate-400">of {formatMoney(row.billTotal)}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <RowMenu
                        label={`Actions for ${row.number || row.vendorName}`}
                        items={[
                          ...(row.partial
                            ? []
                            : [
                          {
                            label: row.status === "cleared" ? "Mark not cleared" : "Mark cleared",
                            onClick: () => {
                              setActionError("");
                              void setPaymentStatus({
                                id: row.id,
                                status: row.status === "cleared" ? "not_cleared" : "cleared",
                              }).catch((caught: unknown) => {
                                setActionError(errorMessage(caught, "Could not update that payment."));
                              });
                            },
                          },
                              ]),
                          {
                            label: "Delete",
                            danger: true,
                            onClick: () => {
                              setActionError("");
                              setPendingId(row.id);
                            },
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </SlideTable>
      </div>

      {pending ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onMouseDown={() => setPendingId(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-slate-900">Delete this payment?</h2>
            <p className="mt-2 text-sm text-slate-500">
              {pending.billNumber
                ? `${formatMoney(pending.amount)} comes off ${pending.vendorName}, and ${pending.billNumber} is unpaid again for that amount.`
                : `${formatMoney(pending.amount)} comes off ${pending.vendorName}.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingId(null)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={acting}
                onClick={() => void confirmDelete()}
                className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {acting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  card,
  iconClass,
  icon,
}: {
  label: string;
  value: string;
  hint: string;
  card: string;
  iconClass: string;
  icon: ReactNode;
}) {
  return (
    <div className={`rounded-2xl p-4 ${card}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">{label}</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
          {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
        </div>
        <span className={`inline-flex size-10 items-center justify-center rounded-xl ${iconClass}`}>{icon}</span>
      </div>
    </div>
  );
}
