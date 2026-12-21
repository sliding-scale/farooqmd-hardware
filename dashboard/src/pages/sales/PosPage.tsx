import { api, useQuery, useMutation } from "../../lib/localApi";
import { SearchSelect, partyOptionsOf } from "../../components/SearchSelect";
import { Banknote, Minus, Plus, Printer, Save, Search, ShoppingCart, Trash2, UserRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, formatQty, todayInput } from "./format";
import {
  bankOptionLabel,
  paymentLabel,
  paymentMethods,
  priceListLabel,
  splitPayment,
  splitPaymentLabel,
  unassignedBankLabel,
  type BankOption,
  type PaymentMethod,
} from "./options";
import { Select } from "../../components/Select";

type PriceList = "retail" | "wholesale";

type CartLine = {
  productId: string;
  name: string;
  qty: number;
  price: string;
};

type Receipt = {
  number: string;
  printedAt: number;
  priceList: PriceList;
  customerName: string;
  billingAddress: string;
  paymentLabel: string;
  cashReceived: string;
  // Split payment only: the bank part and the account it went into.
  bankPaid?: number;
  bankLabel?: string;
  lines: CartLine[];
  otherCharges: string;
  discount: string;
  notes: string;
};

const accountPrefix = "acct:";

// Sizes the printed page to the receipt so roll printers don't feed a full sheet.
function fitPrintPageToReceipt() {
  const sheet = document.querySelector<HTMLElement>(".receipt-sheet");
  const heightMm = sheet ? Math.ceil((sheet.scrollHeight * 25.4) / 96) + 6 : 200;
  let style = document.getElementById("receipt-page-size");
  if (!style) {
    style = document.createElement("style");
    style.id = "receipt-page-size";
    document.head.appendChild(style);
  }
  style.textContent = `@page receipt { size: 80mm ${heightMm}mm; margin: 0; }`;
}

function printReceiptNow() {
  fitPrintPageToReceipt();
  window.print();
}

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

function lineRate(line: CartLine) {
  const rate = amountOf(line.price);
  return Number.isFinite(rate) ? rate : 0;
}

function lineAmount(line: CartLine) {
  return Math.round(line.qty * lineRate(line) * 100) / 100;
}

function billOf(lines: CartLine[], otherCharges: string, discount: string) {
  const subtotal = Math.round(lines.reduce((sum, line) => sum + lineAmount(line), 0) * 100) / 100;
  const charges = amountOf(otherCharges);
  const safeCharges = Number.isFinite(charges) ? charges : 0;
  const off = amountOf(discount);
  const safeDiscount = Number.isFinite(off) && off > 0 ? off : 0;
  const total = Math.max(0, Math.round((subtotal + safeCharges - safeDiscount) * 100) / 100);
  const quantity = lines.reduce((sum, line) => sum + line.qty, 0);
  return { subtotal, charges: safeCharges, discount: safeDiscount, total, quantity };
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

// The cart quantity: typed straight in. A valid number is applied as you type; a blank,
// zero or rejected entry falls back to the cart's quantity when the field loses focus.
function QtyInput({ label, qty, onCommit }: { label: string; qty: number; onCommit: (qty: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={draft ?? formatQty(qty)}
      onFocus={(event) => {
        setDraft(String(qty));
        event.target.select();
      }}
      onChange={(event) => {
        const text = event.target.value.replace(/[^0-9.]/g, "");
        setDraft(text);
        const next = Number(text);
        if (text.trim() !== "" && Number.isFinite(next) && next > 0) onCommit(next);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
      className="h-6 w-12 rounded-md border border-slate-200 bg-white text-center text-sm text-slate-800 outline-none focus:border-[#1e4bb8]"
    />
  );
}

// partyId lets another screen (the customer ledger) open the POS with that customer chosen.
export function PosPage({ partyId }: { partyId?: string } = {}) {
  const products = useQuery(api.products.list);
  const categories = useQuery(api.categories.list);
  const parties = useQuery(api.parties.list);
  const suggested = useQuery(api.invoices.suggestNumber);
  const bankAccounts = useQuery(api.invoices.bankOptions);
  const createInvoice = useMutation(api.invoices.create);
  const [now, setNow] = useState(() => new Date());
  const [query, setQuery] = useState("");
  const [priceList, setPriceList] = useState<PriceList>("retail");
  const [categoryId, setCategoryId] = useState("all");
  const [walkIn, setWalkIn] = useState(true);
  const [customerId, setCustomerId] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [paymentChoice, setPaymentChoice] = useState("cash");
  const [cashReceived, setCashReceived] = useState("");
  const [splitAccount, setSplitAccount] = useState("");
  const [bankAmount, setBankAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [otherCharges, setOtherCharges] = useState("");
  const [discount, setDiscount] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [seededParty, setSeededParty] = useState(false);

  if (partyId && !seededParty && parties) {
    const party = parties.find((item) => item._id === partyId);
    setSeededParty(true);
    if (party) {
      setWalkIn(false);
      setCustomerId(party._id);
      setBillingAddress(party.address ?? "");
    }
  }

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
  const bill = billOf(lines, otherCharges, discount);
  const split = paymentChoice === splitPayment;
  const splitBank = split ? amountOf(bankAmount) : 0;
  const bankPart = Number.isFinite(splitBank) ? splitBank : 0;
  // Cash only has to cover what the bank amount leaves.
  const cashDue = Math.max(0, Math.round((bill.total - bankPart) * 100) / 100);
  const received = amountOf(cashReceived);
  const change =
    cashReceived.trim() === "" || !Number.isFinite(received) ? 0 : Math.round((received - cashDue) * 100) / 100;
  const customerName = walkIn
    ? "Walk-in customer"
    : (customers.find((party) => party._id === customerId)?.name ?? "Customer");
  const clock = clockLabel(now);
  const splitKey = splitAccount || (bankAccounts ?? [])[0]?.key || "";
  const splitOption = (bankAccounts ?? []).find((option: BankOption) => option.key === splitKey);
  const chosenKey = split
    ? splitKey || undefined
    : paymentChoice.startsWith(accountPrefix)
      ? paymentChoice.slice(accountPrefix.length)
      : undefined;
  const chosenAccount = chosenKey ? (bankAccounts ?? []).find((option: BankOption) => option.key === chosenKey) : undefined;
  const paymentMethod: PaymentMethod = split ? "cash" : chosenKey ? "bank" : (paymentChoice as PaymentMethod);
  const chosenPaymentLabel = split
    ? splitPaymentLabel
    : chosenAccount
      ? bankOptionLabel(chosenAccount)
      : paymentLabel(paymentMethod);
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
        return { ...line, price: String(next === "wholesale" ? product.costPrice : product.salePrice) };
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
        return [...current, { productId: product._id, name: product.name, qty: 1, price: String(rate) }];
      }
      return current.map((line) => (line.productId === product._id ? { ...line, qty: line.qty + 1 } : line));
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
    setDiscount("");
    setCashReceived("");
    setBankAmount("");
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
      printedAt: Date.now(),
      priceList,
      customerName,
      billingAddress,
      paymentLabel: chosenPaymentLabel,
      cashReceived,
      bankPaid: split ? bankPart : undefined,
      bankLabel: split && splitOption ? bankOptionLabel(splitOption) : undefined,
      lines,
      otherCharges,
      discount,
      notes,
    };
  }

  function printReceipt(next: Receipt) {
    setReceipt(next);
    window.setTimeout(printReceiptNow, 80);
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
    const off = amountOf(discount);
    if (!Number.isFinite(off) || off < 0) {
      setError("Discount must be zero or more.");
      return;
    }
    if (off - (bill.subtotal + bill.charges) > 0.001) {
      setError("Discount is larger than the bill.");
      return;
    }
    for (const line of lines) {
      const rate = amountOf(line.price);
      if (!Number.isFinite(rate) || rate < 0) {
        setError(`${line.name} price must be zero or more.`);
        return;
      }
    }
    const cash = cashReceived.trim() === "" ? undefined : Number(cashReceived);
    if (cash !== undefined && (!Number.isFinite(cash) || cash < 0)) {
      setError("Cash received must be zero or more.");
      return;
    }
    if (split) {
      if (!Number.isFinite(splitBank) || splitBank <= 0) {
        setError("Enter the amount paid by bank.");
        return;
      }
      if (splitBank - bill.total > 0.001) {
        setError("Bank amount is more than this bill.");
        return;
      }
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
        bankAccount: chosenKey,
        priceList,
        otherCharges: other,
        discount: off,
        discountMode: "pkr",
        source: "pos",
        cashReceived: cash,
        bankPaid: split ? splitBank : undefined,
        notes,
        lines: lines.map((line) => ({
          productId: line.productId as Id<"products">,
          qty: line.qty,
          rate: lineRate(line),
          description: "",
          discount: 0,
        })),
      });
      const savedNumber = suggested;
      const owed = cash === undefined ? 0 : Math.round((cashDue - cash) * 100) / 100;
      clearCart();
      setNotice(owed > 0 ? `Saved ${savedNumber} as unpaid (${formatMoney(owed)} due)` : `Saved ${savedNumber}`);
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
            placeholder="Search Products"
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
              <SearchSelect
                ariaLabel="Customer"
                value={walkIn ? "walk-in" : customerId}
                options={[{ _id: "walk-in", name: "Walk-in customer" }, ...partyOptionsOf(customers)]}
                searchPlaceholder="Search customers by name, phone or code..."
                emptyText="No customers match."
                onChange={(value) => {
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
                className="h-10 w-full min-w-0 pr-2 pl-8"
              />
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
              <Select
                aria-label="Payment method"
                value={paymentChoice}
                onChange={(event) => setPaymentChoice(event.target.value)}
                className="h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white pr-2 pl-8 text-sm text-slate-700"
              >
                {paymentMethods.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
                <option value={splitPayment}>{splitPaymentLabel}</option>
                {(bankAccounts ?? []).map((option: BankOption) => (
                  <option key={option.key} value={`${accountPrefix}${option.key}`}>
                    {bankOptionLabel(option)}
                  </option>
                ))}
              </Select>
            </label>
            <input
              aria-label="Cash received"
              inputMode="decimal"
              value={cashReceived}
              onChange={(event) => setCashReceived(event.target.value)}
              placeholder={split ? `Cash received (${formatMoney(cashDue)} left)` : "Cash received"}
              className="h-10 w-full min-w-0 rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
            />
            {split ? (
              <>
                <Select
                  aria-label="Bank account for the bank amount"
                  value={splitKey}
                  onChange={(event) => setSplitAccount(event.target.value)}
                  className="h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                >
                  {!splitKey ? <option value="">{unassignedBankLabel}</option> : null}
                  {(bankAccounts ?? []).map((option: BankOption) => (
                    <option key={option.key} value={option.key}>
                      {bankOptionLabel(option)}
                    </option>
                  ))}
                </Select>
                <input
                  aria-label="Bank amount"
                  inputMode="decimal"
                  value={bankAmount}
                  onChange={(event) => setBankAmount(event.target.value)}
                  placeholder="Bank amount"
                  className="h-10 w-full min-w-0 rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                />
              </>
            ) : null}
          </div>

          <div className="flex items-center justify-between px-3 pt-3 text-sm">
            <span className="text-slate-500">{change < 0 ? "Balance due (unpaid)" : "Change due"}</span>
            <span className={`font-semibold ${change < 0 ? "text-rose-600" : "text-[#1e4bb8]"}`}>
              {formatMoney(Math.abs(change))}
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
                        <QtyInput
                          label={`Quantity for ${line.name}`}
                          qty={line.qty}
                          onCommit={(qty) => changeQty(line.productId, qty)}
                        />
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
                      <label className="flex h-7 w-[5.5rem] items-center rounded-md border border-slate-200 bg-white px-1.5">
                        <span className="shrink-0 text-xs font-semibold text-slate-800">Rs.</span>
                        <input
                          aria-label={`Price for ${line.name}`}
                          inputMode="decimal"
                          value={line.price}
                          onChange={(event) => {
                            const price = event.target.value;
                            setLines((current) =>
                              current.map((item) => (item.productId === line.productId ? { ...item, price } : item)),
                            );
                          }}
                          className="w-full bg-transparent text-right text-sm font-semibold text-slate-800 outline-none"
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={`Remove ${line.name}`}
                        onClick={() => setLines((current) => current.filter((item) => item.productId !== line.productId))}
                        className="inline-flex size-6 items-center justify-center rounded-md text-slate-400 hover:bg-white hover:text-rose-600"
                      >
                        <X className="size-3.5" />
                      </button>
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
            <span className="shrink-0 text-slate-500">Discount (Rs.)</span>
            <input
              aria-label="Discount in rupees"
              inputMode="decimal"
              value={discount}
              onChange={(event) => setDiscount(event.target.value)}
              placeholder="0"
              className="h-9 min-w-16 flex-1 rounded-lg border border-slate-200 px-2 text-right text-sm placeholder:text-slate-400"
            />
          </div>

          <div className="border-b-2 border-[#1e4bb8] pb-1 text-sm">
            <div className="flex items-center justify-between text-slate-600">
              <span>Subtotal ({formatQty(bill.quantity)})</span>
              <span>{formatMoney(bill.subtotal)}</span>
            </div>
            {bill.discount > 0 ? (
              <div className="flex items-center justify-between text-slate-600">
                <span>Discount</span>
                <span>-{formatMoney(bill.discount)}</span>
              </div>
            ) : null}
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

      {receipt
        ? createPortal(
            <div className="receipt-print-root fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-900/40 p-4">
              <div className="w-[80mm] max-w-full">
                <div className="receipt-actions mb-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReceipt(null)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={printReceiptNow}
                    className="rounded-lg bg-[#1e4bb8] px-3 py-1.5 text-sm font-medium text-white"
                  >
                    Print
                  </button>
                </div>
                <ReceiptSheet receipt={receipt} />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function ReceiptSheet({ receipt }: { receipt: Receipt }) {
  const bill = billOf(receipt.lines, receipt.otherCharges, receipt.discount);
  const bank = receipt.bankPaid ?? 0;
  const cashDue = Math.max(0, Math.round((bill.total - bank) * 100) / 100);
  const received = amountOf(receipt.cashReceived);
  const cashGiven = receipt.cashReceived.trim() === "" || !Number.isFinite(received) ? null : received;
  const change = cashGiven === null ? null : Math.round((cashGiven - cashDue) * 100) / 100;
  // Cash kept for the bill: all that was due when the box was left empty, otherwise what was handed over up to that.
  const cashTaken = cashGiven === null ? cashDue : Math.min(cashDue, cashGiven);
  const printed = new Date(receipt.printedAt);
  const rule = <div className="my-2 border-t border-dashed border-slate-400" />;
  return (
    <article className="receipt-sheet mx-auto w-[72mm] bg-white px-3 py-4 font-mono text-[11px] leading-snug text-black shadow-xl">
      <div className="text-center">
        <p className="text-sm font-bold uppercase tracking-wide">FarooqMD Hardware</p>
        <p>Sales Receipt</p>
      </div>
      {rule}
      <div className="space-y-0.5">
        <Row label="Receipt" value={receipt.number} />
        <Row
          label="Date"
          value={`${printed.toLocaleDateString("en-GB")} ${printed.toLocaleTimeString("en-US", {
            hour: "2-digit",
            minute: "2-digit",
          })}`}
        />
        <Row label="Customer" value={receipt.customerName} />
        {receipt.billingAddress ? <p className="break-words">{receipt.billingAddress}</p> : null}
        <Row label="Sale type" value={priceListLabel(receipt.priceList)} />
        <Row label="Payment" value={receipt.paymentLabel} />
      </div>
      {rule}
      <div className="space-y-1.5">
        {receipt.lines.map((line) => (
          <div key={line.productId}>
            <p className="break-words">{line.name}</p>
            <div className="flex justify-between gap-2">
              <span>
                {formatQty(line.qty)} x {formatMoney(lineRate(line))}
              </span>
              <span>{formatMoney(lineAmount(line))}</span>
            </div>
          </div>
        ))}
      </div>
      {rule}
      <div className="space-y-0.5">
        <Row label={`Subtotal (${formatQty(bill.quantity)})`} value={formatMoney(bill.subtotal)} />
        {bill.charges !== 0 ? <Row label="Other charges" value={formatMoney(bill.charges)} /> : null}
        {bill.discount > 0 ? <Row label="Discount" value={`-${formatMoney(bill.discount)}`} /> : null}
        <div className="flex justify-between gap-2 pt-1 text-[13px] font-bold">
          <span>TOTAL</span>
          <span>{formatMoney(bill.total)}</span>
        </div>
        {receipt.bankPaid !== undefined ? (
          <>
            <Row label="Paid by bank" value={formatMoney(bank)} />
            <Row label="Cash" value={formatMoney(cashTaken)} />
            {cashGiven !== null && cashGiven !== cashTaken ? (
              <Row label="Cash received" value={formatMoney(cashGiven)} />
            ) : null}
          </>
        ) : null}
        {change !== null ? (
          <>
            <Row label="Paid" value={formatMoney(receipt.bankPaid !== undefined ? bank + (cashGiven ?? 0) : received)} />
            {change < 0 ? (
              <div className="flex justify-between gap-2 font-bold">
                <span>Balance due</span>
                <span>{formatMoney(-change)}</span>
              </div>
            ) : (
              <Row label="Change" value={formatMoney(change)} />
            )}
          </>
        ) : null}
      </div>
      {receipt.notes.trim() ? (
        <>
          {rule}
          <p className="break-words">{receipt.notes.trim()}</p>
        </>
      ) : null}
      {rule}
      <p className="text-center">Thank you for your purchase!</p>
      <p className="text-center">Please keep this receipt.</p>
    </article>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="shrink-0">{label}</span>
      <span className="min-w-0 break-words text-right">{value}</span>
    </div>
  );
}
