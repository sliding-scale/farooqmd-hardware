import { useMutation, useQuery } from "convex/react";
import { Plus, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, formatDate, formatQty, lineAmount, millisToInput, todayInput } from "./format";
import { paymentLabel, paymentMethods, type PaymentMethod } from "./options";

type PriceList = "retail" | "wholesale";
type DiscountMode = "pkr" | "percent";
type LineDraft = {
  key: string;
  productId: string;
  description: string;
  qty: string;
  rate: string;
  discount: string;
};

type FormState = {
  key: string;
  walkIn: boolean;
  customerId: string;
  number: string;
  numberSeeded: boolean;
  date: string;
  billingAddress: string;
  paymentMethod: PaymentMethod;
  priceList: PriceList;
  otherCharges: string;
  discount: string;
  discountMode: DiscountMode;
  lines: LineDraft[];
  next: number;
};

function blankLine(key: string): LineDraft {
  return { key, productId: "", description: "", qty: "1", rate: "", discount: "" };
}

function emptyForm(): FormState {
  return {
    key: "new",
    walkIn: false,
    customerId: "",
    number: "",
    numberSeeded: false,
    date: todayInput(),
    billingAddress: "",
    paymentMethod: "cash",
    priceList: "retail",
    otherCharges: "",
    discount: "",
    discountMode: "pkr",
    lines: [blankLine("line-1")],
    next: 2,
  };
}

function moneyInput(value: string) {
  if (value.trim() === "") return 0;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : Number.NaN;
}

export function InvoiceFormPage() {
  const [params] = useSearchParams();
  const rawId = params.get("id");
  const invoiceId = rawId ? (rawId as Id<"invoices">) : undefined;
  const invoice = useQuery(api.invoices.get, invoiceId ? { id: invoiceId } : "skip");
  const suggested = useQuery(api.invoices.suggestNumber);
  const parties = useQuery(api.parties.list);
  const products = useQuery(api.products.list);
  const createInvoice = useMutation(api.invoices.create);
  const updateInvoice = useMutation(api.invoices.update);
  const navigate = useNavigate();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<FormState | null>(null);

  if (invoice && form.key !== invoice._id) {
    setForm({
      key: invoice._id,
      walkIn: invoice.customerIsWalkIn,
      customerId: invoice.customerIsWalkIn ? "" : invoice.customerId,
      number: invoice.number,
      numberSeeded: true,
      date: millisToInput(invoice.date),
      billingAddress: invoice.billingAddress ?? "",
      paymentMethod: invoice.paymentMethod ?? "cash",
      priceList: invoice.priceList ?? "retail",
      otherCharges: invoice.otherCharges ? String(invoice.otherCharges) : "",
      discount: invoice.discount ? String(invoice.discount) : "",
      discountMode: invoice.discountMode ?? "pkr",
      lines: invoice.lines.length
        ? invoice.lines.map((line, index) => ({
            key: `${invoice._id}-${index}`,
            productId: line.productId,
            description: line.description,
            qty: String(line.qty),
            rate: String(line.rate),
            discount: line.discount ? String(line.discount) : "",
          }))
        : [blankLine("line-1")],
      next: invoice.lines.length + 1,
    });
  }
  if (!invoiceId && suggested && !form.numberSeeded) {
    setForm((current) => ({ ...current, number: suggested, numberSeeded: true }));
  }

  const loading = parties === undefined || products === undefined || (invoiceId !== undefined && invoice === undefined);
  const customers = [...(parties ?? [])]
    .filter((party) => !party.isWalkIn && (party.type !== "vendor" || party._id === form.customerId))
    .sort((a, b) => a.name.localeCompare(b.name));
  const productOptions = [...(products ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const active = sheet ?? form;
  const subtotal = active.lines.reduce((sum, line) => sum + (line.productId ? netLine(line) : 0), 0);
  const totalQty = active.lines.reduce((sum, line) => {
    if (!line.productId) return sum;
    const qty = Number(line.qty);
    return sum + (Number.isFinite(qty) ? qty : 0);
  }, 0);
  const charges = moneyInput(active.otherCharges);
  const discountValue = moneyInput(active.discount);
  const discountAmount =
    active.discountMode === "percent"
      ? Math.round(subtotal * ((Number.isFinite(discountValue) ? discountValue : 0) / 100) * 100) / 100
      : Number.isFinite(discountValue)
        ? discountValue
        : 0;
  const bill = Math.max(0, Math.round((subtotal + (Number.isFinite(charges) ? charges : 0) - discountAmount) * 100) / 100);
  const customerName = active.walkIn
    ? "Walk-in customer"
    : (customers.find((party) => party._id === active.customerId)?.name ?? "Customer");

  function rateFor(productId: string, list: PriceList) {
    const product = productOptions.find((item) => item._id === productId);
    if (!product) return "";
    return String(list === "wholesale" ? product.costPrice : product.salePrice);
  }

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setForm((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    }));
  }

  async function generate() {
    if (!form.walkIn && !form.customerId) {
      setError("Choose a customer.");
      return;
    }
    if (!form.number.trim()) {
      setError("Enter an invoice number.");
      return;
    }
    const date = dateInputToMillis(form.date);
    if (!Number.isFinite(date)) {
      setError("Choose a date.");
      return;
    }
    const lines = form.lines.filter((line) => line.productId);
    if (lines.length === 0) {
      setError("Add at least one product.");
      return;
    }
    if (lines.some((line) => !Number.isFinite(Number(line.qty)) || Number(line.qty) <= 0)) {
      setError("Quantity must be more than zero.");
      return;
    }
    if (lines.some((line) => line.rate.trim() === "" || !Number.isFinite(Number(line.rate)) || Number(line.rate) < 0)) {
      setError("Enter a rate for each product.");
      return;
    }
    if (lines.some((line) => line.discount.trim() !== "" && (!Number.isFinite(Number(line.discount)) || Number(line.discount) < 0))) {
      setError("Line discount must be zero or more.");
      return;
    }
    const other = moneyInput(form.otherCharges);
    const discount = moneyInput(form.discount);
    if (!Number.isFinite(other) || other < 0) {
      setError("Other charges must be zero or more.");
      return;
    }
    if (!Number.isFinite(discount) || discount < 0) {
      setError("Discount must be zero or more.");
      return;
    }
    if (form.discountMode === "percent" && discount > 100) {
      setError("Percent discount must be between 0 and 100.");
      return;
    }
    setSaving(true);
    setError("");
    const payload = {
      walkIn: form.walkIn,
      customerId: form.walkIn ? undefined : (form.customerId as Id<"parties">),
      number: form.number.trim(),
      date,
      billingAddress: form.billingAddress,
      paymentMethod: form.paymentMethod,
      priceList: form.priceList,
      otherCharges: other,
      discount,
      discountMode: form.discountMode,
      lines: lines.map((line) => ({
        productId: line.productId as Id<"products">,
        qty: Number(line.qty),
        rate: Number(line.rate),
        description: line.description,
        discount: line.discount.trim() === "" ? 0 : Number(line.discount),
      })),
    };
    try {
      if (invoiceId) await updateInvoice({ id: invoiceId, ...payload });
      else await createInvoice(payload);
      setSheet(form);
      setSaving(false);
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the invoice."));
      setSaving(false);
    }
  }

  if (sheet) {
    return (
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Invoice {sheet.number}</h1>
            <p className="mt-1 text-sm text-slate-500">Saved. Print this bill or go back to the list.</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate("/sales/invoices")}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back to invoices
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Printer className="size-4" />
              Print
            </button>
          </div>
        </div>
        <article className="invoice-sheet rounded-2xl border border-slate-200 bg-white p-6 text-slate-800">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <p className="text-lg font-semibold">Hardware Shop</p>
              <p className="text-sm capitalize text-slate-500">{sheet.priceList} invoice</p>
            </div>
            <div className="text-right text-sm">
              <p className="font-semibold">{sheet.number}</p>
              <p>{formatDate(dateInputToMillis(sheet.date))}</p>
              <p>{paymentLabel(sheet.paymentMethod)}</p>
            </div>
          </div>
          <div className="mt-4 text-sm">
            <p className="font-medium">{customerName}</p>
            <p className="text-slate-500">{sheet.billingAddress || "No billing address"}</p>
          </div>
          <table className="mt-5 w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-2 font-medium">#</th>
                <th className="py-2 font-medium">Product</th>
                <th className="py-2 font-medium">Description</th>
                <th className="py-2 text-right font-medium">Qty</th>
                <th className="py-2 text-right font-medium">Rate</th>
                <th className="py-2 text-right font-medium">Discount</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {sheet.lines.filter((line) => line.productId).map((line, index) => {
                const product = productOptions.find((item) => item._id === line.productId);
                return (
                  <tr key={line.key} className="border-t border-slate-100">
                    <td className="py-2">{index + 1}</td>
                    <td className="py-2">{product?.name ?? "Product"}</td>
                    <td className="py-2 text-slate-600">{line.description || "—"}</td>
                    <td className="py-2 text-right">{formatQty(Number(line.qty))}</td>
                    <td className="py-2 text-right">{formatMoney(Number(line.rate))}</td>
                    <td className="py-2 text-right">{formatMoney(moneyInput(line.discount))}</td>
                    <td className="py-2 text-right font-medium">{formatMoney(netLine(line))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <dl className="mt-4 ml-auto w-full max-w-xs space-y-1 text-sm">
            <div className="flex justify-between"><dt>Total quantity</dt><dd>{formatQty(totalQty)}</dd></div>
            <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatMoney(subtotal)}</dd></div>
            <div className="flex justify-between"><dt>Other charges</dt><dd>{formatMoney(Number.isFinite(charges) ? charges : 0)}</dd></div>
            <div className="flex justify-between">
              <dt>Discount</dt>
              <dd>
                {sheet.discountMode === "percent" ? `${discountValue || 0}%` : formatMoney(discountAmount)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd>{formatMoney(bill)}</dd>
            </div>
          </dl>
        </article>
      </div>
    );
  }

  return (
    <div>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {invoiceId ? "Edit invoice" : "Create Invoice"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">Saving takes these items out of stock.</p>
      </div>

      {loading ? (
        <p className="mt-8 text-sm text-slate-500">Loading invoice...</p>
      ) : invoiceId && invoice === null ? (
        <p className="mt-8 text-sm text-slate-500">That invoice is no longer on the list.</p>
      ) : (
        <>
          <div className="mt-5 inline-flex rounded-lg bg-slate-100 p-1">
            {(["retail", "wholesale"] as const).map((list) => (
              <button
                key={list}
                type="button"
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    priceList: list,
                    lines: current.lines.map((line) =>
                      line.productId ? { ...line, rate: rateFor(line.productId, list) } : line,
                    ),
                  }))
                }
                className={`rounded-md px-3 py-1.5 text-sm capitalize ${
                  form.priceList === list ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-500"
                }`}
              >
                {list}
              </button>
            ))}
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="text-sm sm:col-span-2">
              <span className="mb-1.5 block font-medium text-slate-700">Customer</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setForm((current) => ({ ...current, walkIn: false }))}
                  className={`rounded-md px-3 py-1.5 text-sm ${
                    form.walkIn ? "text-slate-500" : "bg-white font-medium text-slate-900 shadow-sm"
                  }`}
                >
                  Customers
                </button>
                <button
                  type="button"
                  onClick={() => setForm((current) => ({ ...current, walkIn: true, customerId: "" }))}
                  className={`rounded-md px-3 py-1.5 text-sm ${
                    form.walkIn ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-500"
                  }`}
                >
                  Walk-in customer
                </button>
              </div>
              {form.walkIn ? (
                <p className="mt-2 text-xs text-slate-500">
                  A walk-in sale keeps the invoice number. You can change the generated number before saving.
                </p>
              ) : (
                <select
                  aria-label="Customer"
                  value={form.customerId}
                  onChange={(event) => {
                    const party = customers.find((item) => item._id === event.target.value);
                    setForm((current) => ({
                      ...current,
                      customerId: event.target.value,
                      billingAddress: party?.address ?? "",
                    }));
                  }}
                  className="mt-2 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
                >
                  <option value="">Select customer</option>
                  {customers.map((party) => (
                    <option key={party._id} value={party._id}>
                      {party.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <label className="block text-sm sm:col-span-2">
              <span className="mb-1.5 block font-medium text-slate-700">Billing address</span>
              <textarea
                aria-label="Billing address"
                value={form.billingAddress}
                onChange={(event) => setForm((current) => ({ ...current, billingAddress: event.target.value }))}
                rows={2}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-blue-400"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium text-slate-700">Invoice date</span>
              <input
                aria-label="Invoice date"
                type="date"
                value={form.date}
                onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium text-slate-700">Payment method</span>
              <select
                aria-label="Payment method"
                value={form.paymentMethod}
                onChange={(event) =>
                  setForm((current) => ({ ...current, paymentMethod: event.target.value as PaymentMethod }))
                }
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
              >
                {paymentMethods.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="mb-1.5 block font-medium text-slate-700">Invoice number</span>
              <input
                aria-label="Invoice number"
                value={form.number}
                onChange={(event) => setForm((current) => ({ ...current, number: event.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-400"
              />
              {form.walkIn ? (
                <span className="mt-1 block text-xs text-slate-500">Generated for this walk-in sale. You can change it.</span>
              ) : null}
            </label>
          </div>

          <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-3 font-medium">#</th>
                    <th className="px-3 py-3 font-medium">Product name</th>
                    <th className="px-3 py-3 font-medium">Description</th>
                    <th className="px-3 py-3 font-medium">Qty</th>
                    <th className="px-3 py-3 font-medium">Rate</th>
                    <th className="px-3 py-3 font-medium">Discount</th>
                    <th className="px-3 py-3 text-right font-medium"> </th>
                  </tr>
                </thead>
                <tbody>
                  {form.lines.map((line, index) => {
                    const taken = new Set(
                      form.lines.filter((other) => other.key !== line.key && other.productId).map((other) => other.productId),
                    );
                    return (
                      <tr key={line.key} className="border-t border-slate-100">
                        <td className="px-3 py-3 text-slate-500">{index + 1}</td>
                        <td className="px-3 py-3">
                          <select
                            aria-label="Product name"
                            value={line.productId}
                            onChange={(event) =>
                              updateLine(line.key, {
                                productId: event.target.value,
                                rate: rateFor(event.target.value, form.priceList),
                              })
                            }
                            className="h-10 w-full min-w-40 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
                          >
                            <option value="">Select product</option>
                            {productOptions
                              .filter((product) => product._id === line.productId || !taken.has(product._id))
                              .map((product) => (
                                <option key={product._id} value={product._id}>
                                  {product.name}
                                </option>
                              ))}
                          </select>
                        </td>
                        <td className="px-3 py-3">
                          <input
                            aria-label="Description"
                            value={line.description}
                            onChange={(event) => updateLine(line.key, { description: event.target.value })}
                            className="h-10 w-full min-w-36 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <input
                            aria-label="Quantity"
                            inputMode="decimal"
                            value={line.qty}
                            onChange={(event) => updateLine(line.key, { qty: event.target.value })}
                            className="h-10 w-20 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <input
                            aria-label="Rate"
                            inputMode="decimal"
                            value={line.rate}
                            onChange={(event) => updateLine(line.key, { rate: event.target.value })}
                            className="h-10 w-24 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <input
                            aria-label="Discount"
                            inputMode="decimal"
                            value={line.discount}
                            onChange={(event) => updateLine(line.key, { discount: event.target.value })}
                            className="h-10 w-24 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
                          />
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            aria-label={`Delete line ${index + 1}`}
                            onClick={() =>
                              setForm((current) => ({
                                ...current,
                                lines: current.lines.filter((item) => item.key !== line.key),
                              }))
                            }
                            className="inline-flex size-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setForm((current) => ({
                  ...current,
                  next: current.next + 1,
                  lines: [...current.lines, blankLine(`line-${current.next}`)],
                }))
              }
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="size-4" />
              Add line
            </button>
            <button
              type="button"
              onClick={() => setForm((current) => ({ ...current, next: current.next + 1, lines: [blankLine(`line-${current.next}`)] }))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear all
            </button>
          </div>

          <div className="mt-5 flex justify-end">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-medium text-slate-700">Order summary</p>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Total quantity</dt>
                  <dd className="font-medium text-slate-800">{formatQty(totalQty)}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Subtotal</dt>
                  <dd className="font-medium text-slate-800">{formatMoney(subtotal)}</dd>
                </div>
                <label className="flex items-center justify-between gap-4">
                  <span className="text-slate-500">Other charges</span>
                  <input
                    aria-label="Other charges"
                    inputMode="decimal"
                    value={form.otherCharges}
                    onChange={(event) => setForm((current) => ({ ...current, otherCharges: event.target.value }))}
                    className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-3 text-right text-sm text-slate-700"
                  />
                </label>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-500">Discount</span>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-lg bg-slate-200 p-0.5">
                      {(["pkr", "percent"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setForm((current) => ({ ...current, discountMode: mode }))}
                          className={`rounded-md px-2 py-1 text-xs font-medium ${
                            form.discountMode === mode ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                          }`}
                        >
                          {mode === "pkr" ? "PKR" : "%"}
                        </button>
                      ))}
                    </div>
                    <input
                      aria-label="Order discount"
                      inputMode="decimal"
                      value={form.discount}
                      onChange={(event) => setForm((current) => ({ ...current, discount: event.target.value }))}
                      className="h-9 w-20 rounded-lg border border-slate-200 bg-white px-3 text-right text-sm text-slate-700"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                  <dt className="font-medium text-slate-700">Total</dt>
                  <dd className="text-lg font-semibold text-slate-900">{formatMoney(bill)}</dd>
                </div>
              </dl>
              {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => navigate("/sales/invoices")}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void generate()}
                  className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {saving ? "Saving..." : "Generate invoice"}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function netLine(line: LineDraft) {
  const gross = lineAmount(line.qty, line.rate);
  const discount = moneyInput(line.discount);
  if (!Number.isFinite(discount) || discount < 0) return gross;
  return Math.max(0, Math.round((gross - discount) * 100) / 100);
}
