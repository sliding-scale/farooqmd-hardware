import {
  Box,
  FileText,
  Package,
  ShoppingCart,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";

type InvoiceStatus = "Paid" | "Partial" | "Unpaid";

const invoices: {
  number: string;
  time: string;
  customer: string;
  amount: number;
  status: InvoiceStatus;
}[] = [
  {
    number: "INV-1048",
    time: "10:42 AM",
    customer: "Ahmed Builders",
    amount: 412.5,
    status: "Paid",
  },
  {
    number: "INV-1047",
    time: "10:15 AM",
    customer: "Walk-in customer",
    amount: 38.9,
    status: "Paid",
  },
  {
    number: "INV-1046",
    time: "09:58 AM",
    customer: "Riverside Contractors",
    amount: 1260,
    status: "Partial",
  },
  {
    number: "INV-1045",
    time: "09:20 AM",
    customer: "Lee Plumbing Co.",
    amount: 287.75,
    status: "Unpaid",
  },
  {
    number: "INV-1044",
    time: "08:47 AM",
    customer: "Walk-in customer",
    amount: 64,
    status: "Paid",
  },
];

const lowStock = [
  {
    name: "Galvanized screws 3 in (box)",
    sku: "HW-1032",
    qty: "4 box",
    reorder: "Reorder at 20",
    level: 78,
  },
  {
    name: "PVC pipe 1/2 in, 10 ft",
    sku: "HW-0817",
    qty: "3 pcs",
    reorder: "Reorder at 15",
    level: 42,
  },
  {
    name: "Cordless drill 18V kit",
    sku: "HW-2290",
    qty: "2 pcs",
    reorder: "Reorder at 5",
    level: 28,
  },
  {
    name: "Wood glue 750 ml",
    sku: "HW-0456",
    qty: "6 bottle",
    reorder: "Reorder at 12",
    level: 62,
  },
];

const statusClass: Record<InvoiceStatus, string> = {
  Paid: "bg-emerald-50 text-emerald-600",
  Partial: "bg-amber-50 text-amber-600",
  Unpaid: "bg-rose-50 text-rose-500",
};

function money(value: number) {
  const hasCents = Math.round(value * 100) % 100 !== 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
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
    <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-slate-500">{label}</p>
        <span
          className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${iconClass}`}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-3 text-[1.65rem] leading-none font-semibold tracking-tight text-slate-900">
        {value}
      </p>
      <p className="mt-2 text-xs text-slate-400">{detail}</p>
    </article>
  );
}

export function DashboardPage() {
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Today's sales, invoices, purchases, stock and this month's profit at
            a glance.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            to="/purchases/new"
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            New purchase
          </Link>
          <Link
            to="/sales/pos"
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            New sale
          </Link>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Today's sales"
          value={money(1841)}
          detail="23 invoices issued"
          icon={ShoppingCart}
          iconClass="bg-blue-50 text-blue-500"
        />
        <StatCard
          label="Invoices"
          value="23"
          detail="6 still unpaid"
          icon={FileText}
          iconClass="bg-indigo-50 text-indigo-500"
        />
        <StatCard
          label="Today's purchases"
          value={money(960)}
          detail="2 supplier bills"
          icon={Box}
          iconClass="bg-sky-50 text-sky-500"
        />
        <StatCard
          label="Stock value"
          value={money(48250)}
          detail="4 items below reorder level"
          icon={Package}
          iconClass="bg-amber-50 text-amber-500"
        />
        <StatCard
          label="This month's profit"
          value={money(6735)}
          detail="Up 12% from last month"
          icon={TrendingUp}
          iconClass="bg-blue-50 text-blue-500"
        />
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,0.85fr)]">
        <article className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Recent invoices
            </h2>
            <Link to="/sales/invoices" className="text-sm font-medium text-blue-600">
              View all
            </Link>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="pb-3 font-medium">Invoice</th>
                <th className="pb-3 font-medium">Customer</th>
                <th className="pb-3 text-right font-medium">Amount</th>
                <th className="pb-3 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.number} className="border-t border-slate-100">
                  <td className="py-3 pr-3">
                    <p className="font-medium text-slate-800">{invoice.number}</p>
                    <p className="text-xs text-slate-400">{invoice.time}</p>
                  </td>
                  <td className="py-3 pr-3 text-slate-600">{invoice.customer}</td>
                  <td className="py-3 pr-3 text-right font-medium text-slate-800">
                    {money(invoice.amount)}
                  </td>
                  <td className="py-3 text-right">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${statusClass[invoice.status]}`}
                    >
                      {invoice.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>

        <article className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Low stock</h2>
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-600">
              4 items
            </span>
          </div>
          <ul className="space-y-4">
            {lowStock.map((item) => (
              <li key={item.sku}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{item.name}</p>
                    <p className="text-xs text-slate-400">{item.sku}</p>
                  </div>
                  <p className="text-sm text-slate-600">{item.qty}</p>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-amber-500"
                    style={{ width: `${item.level}%` }}
                  />
                </div>
                <p className="mt-1 text-right text-[11px] text-slate-400">
                  {item.reorder}
                </p>
              </li>
            ))}
          </ul>
          <Link
            to="/products"
            className="mt-5 block rounded-lg border border-slate-200 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Review stock levels
          </Link>
        </article>
      </section>
    </div>
  );
}
