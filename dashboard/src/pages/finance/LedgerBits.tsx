import { SlideTable } from "../../components/SlideTable";
import { formatDate } from "../sales/format";
import { formatSignedRs } from "./format";
import type { LedgerRow, LedgerType } from "./financeApi";

export function TypeBadge({ type }: { type: LedgerType }) {
  const outgoing = type === "Payment Out";
  return (
    <span
      className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${
        outgoing ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"
      }`}
    >
      {type}
    </span>
  );
}

export function AmountCell({ amount }: { amount: number }) {
  return (
    <span className={`font-medium ${amount < 0 ? "text-rose-600" : "text-emerald-600"}`}>{formatSignedRs(amount)}</span>
  );
}

export function LedgerTable({
  rows,
  empty,
  bare = false,
}: {
  rows: LedgerRow[];
  empty: string;
  bare?: boolean;
}) {
  return (
    <div className={bare ? "" : "overflow-hidden rounded-xl border border-slate-200"}>
      <SlideTable>
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-500">
          <tr>
            <th className="px-4 py-3 font-medium">Date</th>
            <th className="px-4 py-3 font-medium">Type</th>
            <th className="px-4 py-3 font-medium">Description</th>
            <th className="px-4 py-3 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="px-4 py-3 text-slate-600">{formatDate(row.date)}</td>
                <td className="px-4 py-3">
                  <TypeBadge type={row.type} />
                </td>
                <td className={`px-4 py-3 ${row.type === "Sale" ? "text-blue-600" : "text-slate-700"}`}>
                  {row.description}
                </td>
                <td className="px-4 py-3 text-right">
                  <AmountCell amount={row.amount} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      </SlideTable>
    </div>
  );
}

export function Pager({
  page,
  pageCount,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}) {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3">
      <div className="flex flex-1 justify-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-50 disabled:opacity-40"
        >
          ‹ Previous
        </button>
        <span className="flex size-8 items-center justify-center rounded-lg border border-slate-200 text-sm text-slate-700">
          {page}
        </span>
        <button
          type="button"
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
          className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-50 disabled:opacity-40"
        >
          Next ›
        </button>
      </div>
      <p className="text-xs text-slate-400">
        Showing {start}-{end} of {total} records
      </p>
    </div>
  );
}
