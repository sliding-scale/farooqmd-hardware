import { SlideTable } from "../components/SlideTable";
import { api, useQuery } from "../lib/localApi";
import { useAuth } from "../lib/auth";
import {
  Box,
  FileText,
  Package,
  ShoppingCart,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatMoney } from "../lib/money";
import { formatQty } from "./sales/format";

type InvoiceStatus = "paid" | "partial" | "unpaid" | "draft";

const statusLabel: Record<InvoiceStatus, string> = {
  paid: "Paid",
  partial: "Partial",
  unpaid: "Unpaid",
  draft: "Draft",
};

const statusClass: Record<InvoiceStatus, string> = {
  paid: "bg-emerald-50 text-emerald-600",
  partial: "bg-amber-50 text-amber-600",
  unpaid: "bg-rose-50 text-rose-500",
  draft: "bg-slate-100 text-slate-500",
};

function dayRange(now = new Date()) {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  const previousMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
  return { todayStart, todayEnd, monthStart, monthEnd, previousMonthStart };
}

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function profitDetail(current: number, previous: number) {
  if (previous === 0) {
    return current === 0 ? "No sales or expenses yet" : "No profit last month to compare";
  }
  const change = Math.round(((current - previous) / Math.abs(previous)) * 100);
  if (change === 0) return "Same as last month";
  return `${change > 0 ? "Up" : "Down"} ${Math.abs(change)}% from last month`;
}

function formatWhen(value: number) {
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  iconClass,
}: {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  iconClass: string;
}) {
  return (
    <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-slate-500">{label}</p>
        <span
          className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${iconClass}`}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-3 text-2xl leading-none font-semibold tracking-tight break-words text-slate-900 sm:text-[1.65rem]">
        {value}
      </p>
      <p className="mt-2 text-xs text-slate-400">{detail}</p>
    </article>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const worker = user.role === "worker";
  const [range] = useState(dayRange);
  const data = useQuery(api.dashboard.summary, range);
  const loading = data === undefined;

  const invoiceCount = data?.todayInvoiceCount ?? 0;
  const unpaidCount = data?.todayUnpaidCount ?? 0;
  const purchaseCount = data?.todayPurchaseCount ?? 0;
  const lowCount = data?.lowStockCount ?? 0;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {worker
              ? "Create invoices, take a counter sale, and record purchases."
              : "Today's sales, invoices, purchases, stock and this month's profit at a glance."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 sm:shrink-0">
          <Link
            to="/purchases/new"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            New purchase
          </Link>
          {worker ? (
            <Link
              to="/sales/invoices/new"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Create invoice
            </Link>
          ) : null}
          <Link
            to="/sales/pos"
            className="rounded-lg bg-blue-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-blue-700"
          >
            {worker ? "POS" : "New sale"}
          </Link>
        </div>
      </div>

      {worker ? (
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          label="Today's purchases"
          value={loading ? "—" : formatMoney(data.todayPurchases)}
          detail={loading ? "Loading bills" : countLabel(purchaseCount, "supplier bill")}
          icon={Box}
          iconClass="bg-sky-50 text-sky-500"
        />
        <StatCard
          label="Low stock"
          value={loading ? "—" : String(lowCount)}
          detail={loading ? "Loading stock" : countLabel(lowCount, "item") + " below reorder level"}
          icon={Package}
          iconClass="bg-amber-50 text-amber-500"
        />
      </section>
      ) : (
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Today's sales"
          value={loading ? "—" : formatMoney(data.todaySales)}
          detail={loading ? "Loading invoices" : `${countLabel(invoiceCount, "invoice")} issued`}
          icon={ShoppingCart}
          iconClass="bg-blue-50 text-blue-500"
        />
        <StatCard
          label="Invoices"
          value={loading ? "—" : String(invoiceCount)}
          detail={loading ? "Loading invoices" : `${unpaidCount} still unpaid`}
          icon={FileText}
          iconClass="bg-indigo-50 text-indigo-500"
        />
        <StatCard
          label="Today's purchases"
          value={loading ? "—" : formatMoney(data.todayPurchases)}
          detail={loading ? "Loading bills" : countLabel(purchaseCount, "supplier bill")}
          icon={Box}
          iconClass="bg-sky-50 text-sky-500"
        />
        <StatCard
          label="Stock value"
          value={loading ? "—" : formatMoney(data.stockValue)}
          detail={
            loading
              ? "Loading stock"
              : `${countLabel(lowCount, "item")} below reorder level`
          }
          icon={Package}
          iconClass="bg-amber-50 text-amber-500"
        />
        <StatCard
          label="This month's profit"
          value={loading ? "—" : formatMoney(data.monthProfit)}
          detail={loading ? "Loading profit" : profitDetail(data.monthProfit, data.previousMonthProfit)}
          icon={TrendingUp}
          iconClass="bg-blue-50 text-blue-500"
        />
      </section>
      )}

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,0.85fr)]">
        {worker ? null : (
        <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              Recent invoices
            </h2>
            <Link to="/sales/invoices" className="shrink-0 text-sm font-medium text-blue-600">
              View all
            </Link>
          </div>
          {loading ? (
            <p className="py-6 text-center text-sm text-slate-400">Loading invoices</p>
          ) : data.recentInvoices.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">No invoices yet</p>
          ) : (
            <>
              <ul className="divide-y divide-slate-100 md:hidden">
                {data.recentInvoices.map((invoice) => (
                  <li key={invoice.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800">{invoice.number}</p>
                      <p className="truncate text-sm text-slate-600">{invoice.customer}</p>
                      <p className="text-xs text-slate-400">{formatWhen(invoice.date)}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-medium text-slate-800">{formatMoney(invoice.amount)}</p>
                      <span
                        className={`mt-1 inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${statusClass[invoice.status]}`}
                      >
                        {statusLabel[invoice.status]}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block">
                <SlideTable>
                <table className="w-full min-w-[32rem] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-400">
                      <th className="pb-3 font-medium">Invoice</th>
                      <th className="pb-3 font-medium">Customer</th>
                      <th className="pb-3 text-right font-medium">Amount</th>
                      <th className="pb-3 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentInvoices.map((invoice) => (
                      <tr key={invoice.id} className="border-t border-slate-100">
                        <td className="py-3 pr-3">
                          <p className="font-medium text-slate-800">{invoice.number}</p>
                          <p className="text-xs text-slate-400">{formatWhen(invoice.date)}</p>
                        </td>
                        <td className="py-3 pr-3 text-slate-600">{invoice.customer}</td>
                        <td className="py-3 pr-3 text-right font-medium text-slate-800">
                          {formatMoney(invoice.amount)}
                        </td>
                        <td className="py-3 text-right">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${statusClass[invoice.status]}`}
                          >
                            {statusLabel[invoice.status]}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </SlideTable>
              </div>
            </>
          )}
        </article>
        )}

        <article className="flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">Low stock</h2>
            <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-600">
              {loading ? "—" : countLabel(lowCount, "item")}
            </span>
          </div>
          {loading ? (
            <p className="py-6 text-center text-sm text-slate-400">Loading stock</p>
          ) : data.lowStock.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">
              Every item is above its reorder level.
            </p>
          ) : (
            <ul className="space-y-4">
              {data.lowStock.map((item) => (
                <li key={item.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{item.name}</p>
                      <p className="truncate text-xs text-slate-400">{item.sku}</p>
                    </div>
                    <p className="shrink-0 text-sm text-slate-600">
                      {item.unit ? `${formatQty(item.qty)} ${item.unit.toLowerCase()}` : formatQty(item.qty)}
                    </p>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{ width: `${item.level}%` }}
                    />
                  </div>
                  <p className="mt-1 text-right text-[11px] text-slate-400">
                    Reorder at {formatQty(item.reorderLevel)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <Link
            to="/products"
            className="mt-4 block rounded-lg border border-slate-200 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-50 md:mt-auto"
          >
            Review stock levels
          </Link>
        </article>
      </section>
    </div>
  );
}
