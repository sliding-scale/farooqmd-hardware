import { api, useQuery, useMutation } from "../../lib/localApi";
import { Banknote, Minus, Plus, Printer, Save, Search, ShoppingCart, Trash2, UserRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, formatQty, todayInput } from "./format";
import { paymentLabel, paymentMethods, type PaymentMethod } from "./options";

type PriceList = "retail" | "wholesale";
type DiscountMode = "pkr" | "percent";

type CartLine = {
  productId: string;
  name: string;
  qty: number;
  rate: number;
  discount: string;
  discountMode: DiscountMode;
};

type Receipt = {
  number: string;
  priceList: PriceList;
  customerName: string;
  billingAddress: string;
  paymentMethod: PaymentMethod;
  cashReceived: string;
  lines: CartLine[];
  otherCharges: string;
};

const categoryColors = [
  "bg-blue-100 text-blue-800",
  "bg-sky-100 text-sky-800",
  "bg-amber-100 text-amber-800",
  "bg-indigo-100 text-indigo-800",
  "bg-cyan-100 text-cyan-800",
  "bg-violet-100 text-violet-800",
];

function amountOf(value: string) {
  if (value.trim() === "") return 0;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : Number.NaN;
}

function lineGross(line: CartLine) {
  return Math.round(line.qty * line.rate * 100) / 100;
}

function lineDiscountAmount(line: CartLine) {
  const entered = amountOf(line.discount);
  if (!Number.isFinite(entered) || entered <= 0) return 0;
  const gross = lineGross(line);
  if (line.discountMode === "percent") return Math.round(gross * (entered / 100) * 100) / 100;
  return entered;
}

function lineNet(line: CartLine) {
  return Math.max(0, Math.round((lineGross(line) - lineDiscountAmount(line)) * 100) / 100);
}

function billOf(lines: CartLine[], otherCharges: string) {
  const gross = Math.round(lines.reduce((sum, line) => sum + lineGross(line), 0) * 100) / 100;
  const discountAmount = Math.round(lines.reduce((sum, line) => sum + lineDiscountAmount(line), 0) * 100) / 100;
  const subtotal = Math.max(0, Math.round((gross - discountAmount) * 100) / 100);
  const charges = amountOf(otherCharges);
  const safeCharges = Number.isFinite(charges) ? charges : 0;
  const total = Math.max(0, Math.round((subtotal + safeCharges) * 100) / 100);
  const quantity = lines.reduce((sum, line) => sum + line.qty, 0);
  return { gross, subtotal, charges: safeCharges, discountAmount, total, quantity };
}

function clockLabel(date: Date) {
  const day = date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const time = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return { day, time };
}

export function PosPage() {
  const products = useQuery(api.products.list);
  const categories = useQuery(api.categories.list);
  const parties = useQuery(api.parties.list);
  const suggested = useQuery(api.invoices.suggestNumber);
  const createInvoice = useMutation(api.invoices.create);
  const [now, setNow] = useState(() => new Date());
  const [query, setQuery] = useState("");
  const [priceList, setPriceList] = useState<PriceList>("retail");
  const [categoryId, setCategoryId] = useState("all");
  const [walkIn, setWalkIn] = useState(true);
  const [customerId, setCustomerId] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [cashReceived, setCashReceived] = useState("");
  const [notes, setNotes] = useState("");
  const [otherCharges, setOtherCharges] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const customers = [...(parties ?? [])]
    .filter((party) => !party.isWalkIn && party.type !== "vendor")
    .sort((a, b) => a.name.localeCompare(b.name));
  const categoryOptions = [...(categories ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const categoryName = new Map(categoryOptions.map((category) => [category._id, category.name]));
  const needle = query.trim().toLowerCase();
  const catalog = (products ?? [])
    .filter((product) => product.isActive && product.qtyOnHand > 0)
    .filter((product) => categoryId === "all" || product.categoryId === categoryId)
    .filter((product) => !needle || `${product.name} ${product.sku}`.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name));
  const bill = billOf(lines, otherCharges);
  const received = amountOf(cashReceived);
  const change =
    cashReceived.trim() === "" || !Number.isFinite(received) ? 0 : Math.round((received - bill.total) * 100) / 100;
  const customerName = walkIn
    ? "Walk-in customer"
    : (customers.find((party) => party._id === customerId)?.name ?? "Customer");
  const clock = clockLabel(now);
  const loading = products === undefined || categories === undefined;

  function priceOf(product: { salePrice: number; costPrice: number }) {
    return priceList === "wholesale" ? product.costPrice : product.salePrice;
  }

  function chooseList(next: PriceList) {
    setPriceList(next);
    setLines((current) =>
      current.map((line) => {
        const product = (products ?? []).find((item) => item._id === line.productId);
        if (!product) return line;
        return { ...line, rate: next === "wholesale" ? product.costPrice : product.salePrice };
      }),
    );
  }

  function addProduct(product: { _id: string; name: string; qtyOnHand: number; salePrice: number; costPrice: number }) {
    const existing = lines.find((line) => line.productId === product._id);
    const nextQty = (existing?.qty ?? 0) + 1;
    if (nextQty - product.qtyOnHand > 0.0005) {
      setError(`${product.name} only has ${formatQty(product.qtyOnHand)} in stock.`);
      return;
    }
    setError("");
    setNotice("");
    const rate = priceOf(product);
    setLines((current) => {
      const found = current.find((line) => line.productId === product._id);
      if (!found) {
        return [...current, { productId: product._id, name: product.name, qty: 1, rate, discount: "", discountMode: "pkr" }];
      }
      return current.map((line) => (line.productId === product._id ? { ...line, qty: line.qty + 1, rate } : line));
    });
  }

  function changeQty(productId: string, qty: number) {
    const product = (products ?? []).find((item) => item._id === productId);
    if (qty <= 0) {
      setLines((current) => current.filter((line) => line.productId !== productId));
      return;
    }
    if (product && qty - product.qtyOnHand > 0.0005) {
      setError(`${product.name} only has ${formatQty(product.qtyOnHand)} in stock.`);
      return;
    }
    setError("");
    setLines((current) => current.map((line) => (line.productId === productId ? { ...line, qty } : line)));
  }

  function clearCart() {
    setLines([]);
    setOtherCharges("");
    setCashReceived("");
    setNotes("");
    setError("");
    setNotice("");
  }

  function currentReceipt(): Receipt | null {
    if (lines.length === 0) {
      setError("Add a product first.");
      return null;
    }
    return {
      number: suggested ?? "Receipt",
      priceList,
      customerName,
      billingAddress,
      paymentMethod,
      cashReceived,
      lines,
      otherCharges,
    };
  }

  function printReceipt(next: Receipt) {
    setReceipt(next);
    window.setTimeout(() => window.print(), 80);
  }

  async function saveSale(printAfter: boolean) {
    const snapshot = currentReceipt();
    if (!snapshot) return;
    if (!walkIn && !customerId) {
      setError("Choose a customer.");
      return;
    }
    if (!suggested) {
      setError("The invoice number is still loading.");
      return;
    }
    const other = amountOf(otherCharges);
    if (!Number.isFinite(other) || other < 0) {
      setError("Other charges must be zero or more.");
      return;
    }
    for (const line of lines) {
      const entered = amountOf(line.discount);
      if (!Number.isFinite(entered) || entered < 0) {
        setError(`${line.name} discount must be zero or more.`);
        return;
      }
      if (line.discountMode === "percent" && entered > 100) {
        setError(`${line.name} percent discount must be between 0 and 100.`);
        return;
      }
      if (lineDiscountAmount(line) - lineGross(line) > 0.001) {
        setError(`${line.name} discount is larger than the line.`);
        return;
      }
    }
    const cash = cashReceived.trim() === "" ? undefined : Number(cashReceived);
    if (cash !== undefined && (!Number.isFinite(cash) || cash < 0)) {
      setError("Cash received must be zero or more.");
      return;
    }
    if (paymentMethod === "cash" && cash !== undefined && cash + 0.001 < bill.total) {
      setError("Cash received is less than the total.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await createInvoice({
        walkIn,
        customerId: walkIn ? undefined : (customerId as Id<"parties">),
        number: suggested,
        date: dateInputToMillis(todayInput()),
        billingAddress,
        paymentMethod,
        priceList,
        otherCharges: other,
        discount: 0,
        discountMode: "pkr",
        source: "pos",
        cashReceived: cash,
        notes,
        lines: lines.map((line) => ({
          productId: line.productId as Id<"products">,
          qty: line.qty,
          rate: line.rate,
          description: "",
          discount: lineDiscountAmount(line),
        })),
      });
      const savedNumber = suggested;
      clearCart();
      setNotice(`Saved ${savedNumber}`);
      if (printAfter) printReceipt({ ...snapshot, number: savedNumber });
      setSaving(false);
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this sale."));
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-full flex-col gap-4 bg-slate-100 p-3 lg:h-full lg:min-h-0 lg:flex-row lg:overflow-hidden lg:gap-5 lg:py-5 lg:pr-8 lg:pl-5">
      <section className="flex min-h-[18rem] min-w-0 flex-1 flex-col lg:min-h-0">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white py-1 pr-1 pl-3">
          <Search className="size-4 shrink-0 text-slate-400" />
          <input
            aria-label="Search products"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search or scan barcode..."
            className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
          <div className="flex shrink-0 rounded-lg bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => chooseList("retail")}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                priceList === "retail" ? "bg-[#1e4bb8] text-white" : "text-slate-500"
              }`}
            >
              Retail
            </button>
            <button
              type="button"
              onClick={() => chooseList("wholesale")}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                priceList === "wholesale" ? "bg-[#1e4bb8] text-white" : "text-slate-500"
              }`}
            >
              Wholesale
            </button>
          </div>
        </div>

        <div className="mt-4 flex shrink-0 gap-2 overflow-x-auto pt-2 pb-1">
          <button
            type="button"
            onClick={() => setCategoryId("all")}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${
              categoryId === "all" ? "bg-[#1e4bb8] text-white" : "bg-white text-slate-600"
            }`}
          >
            All
          </button>
          {categoryOptions.map((category, index) => (
            <button
              key={category._id}
              type="button"
              onClick={() => setCategoryId(category._id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${categoryColors[index % categoryColors.length]} ${
                categoryId === category._id ? "ring-2 ring-[#1e4bb8]" : ""
              }`}
            >
              {category.name}
            </button>
          ))}
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-auto">
          {loading ? (
            <p className="py-10 text-sm text-slate-500">Loading products...</p>
          ) : catalog.length === 0 ? (
            <p className="py-10 text-sm text-slate-500">No products match this search.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-4">
              {catalog.map((product) => {
                const index = categoryOptions.findIndex((category) => category._id === product.categoryId);
                const chip = categoryColors[(index < 0 ? 0 : index) % categoryColors.length];
                return (
                  <button
                    key={product._id}
                    type="button"
                    onClick={() => addProduct(product)}
                    className="rounded-2xl border border-slate-200 bg-white p-3 text-left hover:border-[#1e4bb8]"
                  >
                    {product.imageUrl ? (
                      <img src={product.imageUrl} alt="" className="h-20 w-full rounded-xl object-cover" />
                    ) : (
                      <span className="flex h-20 items-center justify-center rounded-xl bg-slate-50 text-slate-300">
                        <ShoppingCart className="size-6" />
                      </span>
                    )}
                    {product.categoryId ? (
                      <span className={`mt-2 inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium ${chip}`}>
                        {categoryName.get(product.categoryId)}
                      </span>
                    ) : null}
                    <p className="mt-1 line-clamp-2 text-sm font-semibold text-slate-800">{product.name}</p>
                    <p className="text-xs text-slate-400">{product.sku}</p>
                    <div className="mt-2 flex items-center justify-between text-sm font-semibold text-[#1e4bb8]">
                      <span>{formatQty(product.qtyOnHand)}</span>
                      <span>{formatMoney(priceOf(product))}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm lg:h-full lg:w-[32rem]">
        <div className="flex items-center justify-between bg-[#1e4bb8] px-4 py-2.5 text-sm text-white">
          <span>{clock.day}</span>
          <span>{clock.time}</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="grid grid-cols-1 gap-2 p-3 pb-0 sm:grid-cols-2">
            <label className="relative block">
              <UserRound className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
              <select
                aria-label="Customer"
                value={walkIn ? "walk-in" : customerId}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "walk-in") {
                    setWalkIn(true);
                    setCustomerId("");
                    return;
                  }
                  const party = customers.find((item) => item._id === value);
                  setWalkIn(false);
                  setCustomerId(value);
                  setBillingAddress(party?.address ?? "");
                }}
                className="h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white pr-2 pl-8 text-sm text-slate-700"
              >
                <option value="walk-in">Walk-in customer</option>
                {customers.map((party) => (
                  <option key={party._id} value={party._id}>
                    {party.name}
                  </option>
                ))}
              </select>
            </label>
            <input
              aria-label="Billing address"
              value={billingAddress}
              onChange={(event) => setBillingAddress(event.target.value)}
              placeholder="Billing address"
              className="h-10 w-full min-w-0 rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
            />
            <label className="relative block">
              <Banknote className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
              <select
                aria-label="Payment method"
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}
                className="h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white pr-2 pl-8 text-sm text-slate-700"
              >
                {paymentMethods.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
              </select>
            </label>
            <input
              aria-label="Cash received"
              inputMode="decimal"
              value={cashReceived}
              onChange={(event) => setCashReceived(event.target.value)}
              placeholder="Cash received"
              className="h-10 w-full min-w-0 rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
            />
          </div>

          <div className="flex items-center justify-between px-3 pt-3 text-sm">
            <span className="text-slate-500">Change due</span>
            <span className={`font-semibold ${change < 0 ? "text-rose-600" : "text-[#1e4bb8]"}`}>
              {formatMoney(change)}
            </span>
          </div>

          <div className="min-h-40 flex-1 overflow-auto px-3 py-3">
            {lines.length === 0 ? (
              <div className="flex min-h-40 flex-col items-center justify-center py-6 text-slate-300 lg:h-full lg:py-0">
                <ShoppingCart className="size-10" />
                <p className="mt-2 text-sm font-medium text-slate-400">Empty</p>
                <p className="text-xs text-slate-400">Click products to add</p>
              </div>
            ) : (
              <div className="space-y-2">
                {lines.map((line) => (
                  <div key={line.productId} className="rounded-xl bg-blue-50 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{line.name}</p>
                        <p className="text-xs text-[#1e4bb8]">{formatMoney(line.rate)}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Decrease ${line.name}`}
                          onClick={() => changeQty(line.productId, line.qty - 1)}
                          className="inline-flex size-6 items-center justify-center rounded-md bg-white text-slate-600"
                        >
                          <Minus className="size-3" />
                        </button>
                        <span className="w-6 text-center text-sm">{formatQty(line.qty)}</span>
                        <button
                          type="button"
                          aria-label={`Increase ${line.name}`}
                          onClick={() => {
                            const product = (products ?? []).find((item) => item._id === line.productId);
                            if (product) addProduct(product);
                          }}
                          className="inline-flex size-6 items-center justify-center rounded-md bg-white text-slate-600"
                        >
                          <Plus className="size-3" />
                        </button>
                      </div>
                      <p className="w-16 text-right text-sm font-semibold text-slate-800">{formatMoney(lineNet(line))}</p>
                      <button
                        type="button"
                        aria-label={`Remove ${line.name}`}
                        onClick={() => setLines((current) => current.filter((item) => item.productId !== line.productId))}
                        className="inline-flex size-6 items-center justify-center rounded-md text-slate-400 hover:bg-white hover:text-rose-600"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="shrink-0 text-xs text-slate-500">Disc</span>
                      <div className="inline-flex rounded-lg bg-white p-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            setLines((current) =>
                              current.map((item) =>
                                item.productId === line.productId ? { ...item, discountMode: "pkr" } : item,
                              ),
                            )
                          }
                          className={`rounded-md px-2 py-1 text-xs font-medium ${
                            line.discountMode === "pkr" ? "bg-[#1e4bb8] text-white" : "text-slate-500"
                          }`}
                        >
                          Rs
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setLines((current) =>
                              current.map((item) =>
                                item.productId === line.productId ? { ...item, discountMode: "percent" } : item,
                              ),
                            )
                          }
                          className={`rounded-md px-2 py-1 text-xs font-medium ${
                            line.discountMode === "percent" ? "bg-[#1e4bb8] text-white" : "text-slate-500"
                          }`}
                        >
                          %
                        </button>
                      </div>
                      <input
                        aria-label={`Discount for ${line.name}`}
                        inputMode="decimal"
                        value={line.discount}
                        onChange={(event) => {
                          const discount = event.target.value;
                          setLines((current) =>
                            current.map((item) => (item.productId === line.productId ? { ...item, discount } : item)),
                          );
                        }}
                        placeholder="0"
                        className="h-8 w-20 rounded-lg border border-slate-200 bg-white px-2 text-right text-sm"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-slate-100 p-3">
          <textarea
            aria-label="Remarks"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            placeholder="Remarks / Notes..."
            className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
          />

          <div className="flex items-center gap-2 text-sm">
            <span className="shrink-0 text-slate-500">Other</span>
            <input
              aria-label="Other charges"
              inputMode="decimal"
              value={otherCharges}
              onChange={(event) => setOtherCharges(event.target.value)}
              className="h-9 min-w-16 flex-1 rounded-lg border border-slate-200 px-2 text-right text-sm"
            />
          </div>

          <div className="border-b-2 border-[#1e4bb8] pb-1 text-sm">
            <div className="flex items-center justify-between text-slate-600">
              <span>Subtotal ({formatQty(bill.quantity)})</span>
              <span>{formatMoney(bill.subtotal)}</span>
            </div>
          </div>
          <div className="flex items-end justify-between">
            <span className="text-sm font-medium text-slate-600">Total</span>
            <span className="text-2xl font-bold text-[#1e4bb8]">{formatMoney(bill.total)}</span>
          </div>
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
          {notice ? <p className="text-sm text-[#1e4bb8]">{notice}</p> : null}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveSale(true)}
              className="inline-flex min-w-0 items-center justify-center gap-2 rounded-xl bg-[#1e4bb8] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#183f9a] disabled:opacity-60"
            >
              <Printer className="size-4 shrink-0" />
              {saving ? "Saving..." : "Save & Print"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveSale(false)}
              className="inline-flex min-w-0 items-center justify-center gap-2 rounded-xl bg-[#3b6ee8] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#2f5ed4] disabled:opacity-60"
            >
              <Save className="size-4 shrink-0" />
              Save
            </button>
            <button
              type="button"
              onClick={clearCart}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#f5a524] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#e09618] sm:col-span-2"
            >
              <Trash2 className="size-4" />
              Clear cart
            </button>
          </div>
          </div>
        </div>
      </aside>

      {receipt ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-900/40 p-4">
          <div className="w-full max-w-lg">
            <div className="mb-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-lg bg-[#1e4bb8] px-3 py-1.5 text-sm font-medium text-white"
              >
                Print
              </button>
            </div>
            <ReceiptSheet receipt={receipt} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ReceiptSheet({ receipt }: { receipt: Receipt }) {
  const bill = billOf(receipt.lines, receipt.otherCharges);
  const received = amountOf(receipt.cashReceived);
  const change =
    receipt.cashReceived.trim() === "" || !Number.isFinite(received)
      ? null
      : Math.round((received - bill.total) * 100) / 100;
  return (
    <article className="invoice-sheet rounded-2xl bg-white p-6 text-slate-800 shadow-xl">
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-lg font-semibold">FarooqMD Hardware</p>
          <p className="text-sm capitalize text-slate-500">{receipt.priceList} receipt</p>
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold">{receipt.number}</p>
          <p>{paymentLabel(receipt.paymentMethod)}</p>
        </div>
      </div>
      <div className="mt-4 text-sm">
        <p className="font-medium">{receipt.customerName}</p>
        <p className="text-slate-500">{receipt.billingAddress || "No billing address"}</p>
      </div>
      <table className="mt-4 w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th className="py-2 font-medium">Product</th>
            <th className="py-2 text-right font-medium">Qty</th>
            <th className="py-2 text-right font-medium">Rate</th>
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {receipt.lines.map((line) => (
            <tr key={line.productId} className="border-t border-slate-100">
              <td className="py-2">
                {line.name}
                {lineDiscountAmount(line) > 0 ? (
                  <span className="block text-xs text-slate-500">
                    {line.discountMode === "percent"
                      ? `${amountOf(line.discount)}% off`
                      : `${formatMoney(lineDiscountAmount(line))} off`}
                  </span>
                ) : null}
              </td>
              <td className="py-2 text-right">{formatQty(line.qty)}</td>
              <td className="py-2 text-right">{formatMoney(line.rate)}</td>
              <td className="py-2 text-right font-medium">{formatMoney(lineNet(line))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-4 space-y-1 text-sm">
        <div className="flex justify-between">
          <dt>Subtotal</dt>
          <dd>{formatMoney(bill.subtotal)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Other charges</dt>
          <dd>{formatMoney(bill.charges)}</dd>
        </div>
        <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-[#1e4bb8]">
          <dt>Total</dt>
          <dd>{formatMoney(bill.total)}</dd>
        </div>
        {change !== null ? (
          <div className="flex justify-between">
            <dt>Change</dt>
            <dd>{formatMoney(change)}</dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}
