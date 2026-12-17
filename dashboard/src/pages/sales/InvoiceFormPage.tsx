import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { useAuth } from "../../lib/auth";
import { PackagePlus, Plus, Printer, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { PartyFormModal } from "../parties/PartyFormModal";
import { AddProductModal } from "../products/AddProductModal";
import { dateInputToMillis, errorMessage, formatDate, formatQty, lineAmount, millisToInput, todayInput } from "./format";
import {
  bankOptionLabel,
  paymentLabel,
  paymentMethods,
  splitPayment,
  splitPaymentLabel,
  unassignedBankLabel,
  type BankOption,
  type PaymentMethod,
} from "./options";

type PriceList = "retail" | "wholesale";
type PaymentChoice = PaymentMethod | typeof splitPayment;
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
  paymentMethod: PaymentChoice;
  // Split payment only: the bank account and the amount paid into it. "paid" is then the cash part.
  bankAccount: string;
  bankPaid: string;
  priceList: PriceList;
  otherCharges: string;
  discount: string;
  discountMode: DiscountMode;
  invoiceMessage: string;
  statement: string;
  paid: string;
  lines: LineDraft[];
  next: number;
};

function blankLine(key: string): LineDraft {
  return { key, productId: "", description: "", qty: "1", rate: "", discount: "" };
}

function emptyForm(): FormState {
  return {
    key: "new",
    walkIn: true,
    customerId: "",
    number: "",
    numberSeeded: false,
    date: todayInput(),
    billingAddress: "",
    paymentMethod: "cash",
    bankAccount: "",
    bankPaid: "",
    priceList: "retail",
    otherCharges: "",
    discount: "",
    discountMode: "pkr",
    invoiceMessage: "Thank you for your business!",
    statement: "",
    paid: "",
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
  const bankAccounts = useQuery(api.invoices.bankOptions);
  const createInvoice = useMutation(api.invoices.create);
  const updateInvoice = useMutation(api.invoices.update);
  const navigate = useNavigate();
  const { user } = useAuth();
  const afterSave = user.role === "worker" ? "/sales/pos" : "/sales/invoices";
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<FormState | null>(null);
  const [addingParty, setAddingParty] = useState(false);
  const [addingProduct, setAddingProduct] = useState(false);
  // A product just created here; it is put on a line once the product list includes it.
  const [newProductId, setNewProductId] = useState("");

  if (invoice && form.key !== invoice._id) {
    const savedBank = invoice.bankPaid ?? 0;
    const savedSplit = savedBank > 0;
    const savedCash = Math.round((invoice.amountPaid - savedBank) * 100) / 100;
    setForm({
      key: invoice._id,
      walkIn: invoice.customerIsWalkIn,
      customerId: invoice.customerIsWalkIn ? "" : invoice.customerId,
      number: invoice.number,
      numberSeeded: true,
      date: millisToInput(invoice.date),
      billingAddress: invoice.billingAddress ?? "",
      paymentMethod: savedSplit ? splitPayment : (invoice.paymentMethod ?? "cash"),
      bankAccount: invoice.bankAccount ?? "",
      bankPaid: savedSplit ? String(savedBank) : "",
      priceList: invoice.priceList ?? "retail",
      otherCharges: invoice.otherCharges ? String(invoice.otherCharges) : "",
      discount: invoice.discount ? String(invoice.discount) : "",
      discountMode: invoice.discountMode ?? "pkr",
      invoiceMessage: invoice.invoiceMessage ?? "",
      statement: invoice.notes ?? "",
      paid: savedSplit ? (savedCash > 0 ? String(savedCash) : "") : invoice.amountPaid ? String(invoice.amountPaid) : "",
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
  const dueCustomerId = !form.walkIn && form.customerId ? (form.customerId as Id<"parties">) : undefined;
  const previousDue = useQuery(
    api.invoices.balance,
    user.role === "admin" && dueCustomerId ? { customerId: dueCustomerId, exceptInvoiceId: invoiceId } : "skip",
  );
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
  const paidNow = moneyInput(active.paid);
  const split = active.paymentMethod === splitPayment;
  const bankNow = split ? moneyInput(active.bankPaid) : 0;
  const paidCash = Number.isFinite(paidNow) ? paidNow : 0;
  const paidBank = Number.isFinite(bankNow) ? bankNow : 0;
  const paidTotal = Math.round((paidCash + paidBank) * 100) / 100;
  const splitKey = active.bankAccount || (bankAccounts ?? [])[0]?.key || "";
  const splitOption = (bankAccounts ?? []).find((option: BankOption) => option.key === splitKey);
  const dueBefore = user.role === "admin" && !active.walkIn ? (previousDue ?? 0) : 0;
  const remaining = Math.round((dueBefore + bill - paidTotal) * 100) / 100;
  const itemCount = active.lines.filter((line) => line.productId).length;
  const customerName = active.walkIn
    ? "Walk-in customer"
    : (customers.find((party) => party._id === active.customerId)?.name ?? "Customer");

  function rateFor(productId: string, list: PriceList) {
    const product = productOptions.find((item) => item._id === productId);
    if (!product) return "";
    return String(list === "wholesale" ? product.costPrice : product.salePrice);
  }

  if (newProductId && productOptions.some((item) => item._id === newProductId)) {
    const productId = newProductId;
    setNewProductId("");
    setForm((current) => {
      if (current.lines.some((line) => line.productId === productId)) return current;
      const rate = rateFor(productId, current.priceList);
      const empty = current.lines.find((line) => !line.productId);
      if (empty) {
        return {
          ...current,
          lines: current.lines.map((line) => (line.key === empty.key ? { ...line, productId, rate } : line)),
        };
      }
      return {
        ...current,
        next: current.next + 1,
        lines: [...current.lines, { ...blankLine(`line-${current.next}`), productId, rate }],
      };
    });
  }

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setForm((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    }));
  }

  async function generate(printAfter: boolean) {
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
    const paid = moneyInput(form.paid);
    if (!Number.isFinite(paid) || paid < 0) {
      setError("Paid amount must be zero or more.");
      return;
    }
    const bank = split ? moneyInput(form.bankPaid) : 0;
    if (split) {
      if (!Number.isFinite(bank) || bank <= 0) {
        setError("Enter the amount paid by bank.");
        return;
      }
    }
    if (paid + bank - bill > 0.001) {
      setError("Paid amount is more than this bill.");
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
      paymentMethod: split ? ("cash" as const) : (form.paymentMethod as PaymentMethod),
      bankAccount: split ? splitKey || undefined : undefined,
      priceList: form.priceList,
      otherCharges: other,
      discount,
      discountMode: form.discountMode,
      notes: form.statement,
      invoiceMessage: form.invoiceMessage,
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
      else
        await createInvoice({
          ...payload,
          amountPaid: Math.round((paid + bank) * 100) / 100,
          bankPaid: split ? bank : undefined,
        });
      if (printAfter) {
        setSheet({ ...form, bankAccount: split ? splitKey : form.bankAccount });
        window.setTimeout(() => window.print(), 80);
      } else {
        navigate(afterSave);
      }
      setSaving(false);
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the invoice."));
      setSaving(false);
    }
  }

  if (sheet) {
    return (
      <div>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Invoice {sheet.number}</h1>
            <p className="mt-1 text-sm text-slate-500">Saved. Print this bill or go back to the list.</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate(afterSave)}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {user.role === "worker" ? "Back to POS" : "Back to invoices"}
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
              <p className="text-lg font-semibold">FarooqMD Hardware</p>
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
          {sheet.invoiceMessage ? <p className="mt-4 text-sm">{sheet.invoiceMessage}</p> : null}
          {sheet.statement ? <p className="mt-1 text-sm text-slate-500">{sheet.statement}</p> : null}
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
            {split ? (
              <>
                <div className="flex justify-between gap-3">
                  <dt>Paid by bank</dt>
                  <dd>{formatMoney(paidBank)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Paid in cash</dt>
                  <dd>{formatMoney(paidCash)}</dd>
                </div>
                {bill - paidTotal > 0.001 ? (
                  <div className="flex justify-between font-semibold">
                    <dt>Balance due</dt>
                    <dd>{formatMoney(Math.round((bill - paidTotal) * 100) / 100)}</dd>
                  </div>
                ) : null}
              </>
            ) : null}
          </dl>
        </article>
      </div>
    );
  }

  return (
    <div>
      {loading ? (
        <p className="text-sm text-slate-500">Loading invoice...</p>
      ) : invoiceId && invoice === null ? (
        <p className="text-sm text-slate-500">That invoice is no longer on the list.</p>
      ) : (
        <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-4">
            <div className="flex justify-end">
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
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
                    className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${
                      form.priceList === list ? "bg-[#1e4bb8] text-white" : "text-slate-500"
                    }`}
                  >
                    {list}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_9rem_9rem_8rem]">
                <div>
                  <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Customer</span>
                  <div className="mt-1.5 flex gap-2">
                    <select
                      aria-label="Customer"
                      value={form.walkIn ? "walk-in" : form.customerId}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === "walk-in") {
                          setForm((current) => ({ ...current, walkIn: true, customerId: "", billingAddress: "" }));
                          return;
                        }
                        const party = customers.find((item) => item._id === value);
                        setForm((current) => ({
                          ...current,
                          walkIn: false,
                          customerId: value,
                          billingAddress: party?.address ?? "",
                        }));
                      }}
                      className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
                    >
                      <option value="walk-in">Walk-in customer</option>
                      {customers.map((party) => (
                        <option key={party._id} value={party._id}>
                          {party.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="Add customer"
                      onClick={() => setAddingParty(true)}
                      className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#1e4bb8] text-white hover:bg-[#183f9a]"
                    >
                      <Plus className="size-4" />
                    </button>
                  </div>
                </div>
                <label className="block">
                  <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Billing address</span>
                  <input
                    aria-label="Billing address"
                    value={form.billingAddress}
                    onChange={(event) => setForm((current) => ({ ...current, billingAddress: event.target.value }))}
                    placeholder="Billing address"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Invoice date</span>
                  <input
                    aria-label="Invoice date"
                    type="date"
                    value={form.date}
                    onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))}
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-2 text-sm text-slate-700"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Payment</span>
                  <select
                    aria-label="Payment method"
                    value={form.paymentMethod}
                    disabled={Boolean(invoiceId) && form.paymentMethod === splitPayment}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, paymentMethod: event.target.value as PaymentChoice }))
                    }
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                  >
                    {paymentMethods.map((method) => (
                      <option key={method.value} value={method.value}>
                        {method.label}
                      </option>
                    ))}
                    {form.paymentMethod === splitPayment || !invoiceId ? (
                      <option value={splitPayment}>{splitPaymentLabel}</option>
                    ) : null}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Invoice #</span>
                  <input
                    aria-label="Invoice number"
                    value={form.number}
                    onChange={(event) => setForm((current) => ({ ...current, number: event.target.value }))}
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-[#1e4bb8]"
                  />
                </label>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="space-y-3 p-3 md:hidden">
                {form.lines.map((line, index) => {
                  const taken = new Set(
                    form.lines.filter((other) => other.key !== line.key && other.productId).map((other) => other.productId),
                  );
                  return (
                    <div key={line.key} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-slate-400">Line {index + 1}</p>
                        <button
                          type="button"
                          aria-label={`Delete line ${index + 1}`}
                          onClick={() =>
                            setForm((current) => ({
                              ...current,
                              lines:
                                current.lines.length === 1
                                  ? [blankLine(current.lines[0]?.key ?? "line-1")]
                                  : current.lines.filter((item) => item.key !== line.key),
                            }))
                          }
                          className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                      <label className="mt-2 block text-xs text-slate-500">
                        Product
                        <select
                          aria-label="Product"
                          value={line.productId}
                          onChange={(event) =>
                            updateLine(line.key, {
                              productId: event.target.value,
                              rate: rateFor(event.target.value, form.priceList),
                            })
                          }
                          className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                        >
                          <option value="">Select product...</option>
                          {productOptions
                            .filter((product) => product._id === line.productId || !taken.has(product._id))
                            .map((product) => (
                              <option key={product._id} value={product._id}>
                                {product.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="mt-2 block text-xs text-slate-500">
                        Description
                        <input
                          aria-label="Description"
                          value={line.description}
                          placeholder="Description"
                          onChange={(event) => updateLine(line.key, { description: event.target.value })}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                        />
                      </label>
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        <label className="block text-xs text-slate-500">
                          Qty
                          <input
                            aria-label="Quantity"
                            inputMode="decimal"
                            value={line.qty}
                            onChange={(event) => updateLine(line.key, { qty: event.target.value })}
                            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                          />
                        </label>
                        <label className="block text-xs text-slate-500">
                          Rate
                          <input
                            aria-label="Rate"
                            inputMode="decimal"
                            value={line.rate}
                            onChange={(event) => updateLine(line.key, { rate: event.target.value })}
                            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                          />
                        </label>
                        <label className="block text-xs text-slate-500">
                          Disc
                          <input
                            aria-label="Line discount"
                            inputMode="decimal"
                            value={line.discount}
                            onChange={(event) => updateLine(line.key, { discount: event.target.value })}
                            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                          />
                        </label>
                      </div>
                      <p className="mt-2 text-right text-sm font-medium text-slate-800">
                        {formatMoney(line.productId ? netLine(line) : 0)}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="hidden md:block">
              <SlideTable>
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-slate-50 text-left text-xs text-slate-500">
                    <tr>
                      <th className="w-10 px-3 py-3 font-medium">#</th>
                      <th className="px-3 py-3 font-medium">Product</th>
                      <th className="px-3 py-3 font-medium">Description</th>
                      <th className="w-20 px-3 py-3 font-medium">Qty</th>
                      <th className="w-24 px-3 py-3 font-medium">Rate</th>
                      <th className="w-20 px-3 py-3 font-medium">Disc</th>
                      <th className="w-28 px-3 py-3 text-right font-medium">Amount</th>
                      <th className="w-12 px-2 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {form.lines.map((line, index) => {
                      const taken = new Set(
                        form.lines.filter((other) => other.key !== line.key && other.productId).map((other) => other.productId),
                      );
                      return (
                        <tr key={line.key} className="border-t border-slate-100">
                          <td className="px-3 py-2 text-slate-400">{index + 1}</td>
                          <td className="px-3 py-2">
                            <select
                              aria-label="Product"
                              value={line.productId}
                              onChange={(event) =>
                                updateLine(line.key, {
                                  productId: event.target.value,
                                  rate: rateFor(event.target.value, form.priceList),
                                })
                              }
                              className="h-9 w-full min-w-36 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                            >
                              <option value="">Select product...</option>
                              {productOptions
                                .filter((product) => product._id === line.productId || !taken.has(product._id))
                                .map((product) => (
                                  <option key={product._id} value={product._id}>
                                    {product.name}
                                  </option>
                                ))}
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              aria-label="Description"
                              value={line.description}
                              placeholder="Description"
                              onChange={(event) => updateLine(line.key, { description: event.target.value })}
                              className="h-9 w-full min-w-28 rounded-lg border border-slate-200 px-2 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              aria-label="Quantity"
                              inputMode="decimal"
                              value={line.qty}
                              onChange={(event) => updateLine(line.key, { qty: event.target.value })}
                              className="h-9 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              aria-label="Rate"
                              inputMode="decimal"
                              value={line.rate}
                              onChange={(event) => updateLine(line.key, { rate: event.target.value })}
                              className="h-9 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              aria-label="Line discount"
                              inputMode="decimal"
                              value={line.discount}
                              onChange={(event) => updateLine(line.key, { discount: event.target.value })}
                              className="h-9 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-medium text-slate-800">
                            {formatMoney(line.productId ? netLine(line) : 0)}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <button
                              type="button"
                              aria-label={`Delete line ${index + 1}`}
                              onClick={() =>
                                setForm((current) => ({
                                  ...current,
                                  lines:
                                    current.lines.length === 1
                                      ? [blankLine(current.lines[0]?.key ?? "line-1")]
                                      : current.lines.filter((item) => item.key !== line.key),
                                }))
                              }
                              className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </SlideTable>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3">
                <button
                  type="button"
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      next: current.next + 1,
                      lines: [...current.lines, blankLine(`line-${current.next}`)],
                    }))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e4bb8] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#183f9a]"
                >
                  <Plus className="size-4" />
                  Add line
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm((current) => ({ ...current, next: current.next + 1, lines: [blankLine(`line-${current.next}`)] }))
                  }
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  onClick={() => setAddingProduct(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1e4bb8] px-3 py-1.5 text-sm font-medium text-[#1e4bb8] hover:bg-blue-50"
                >
                  <PackagePlus className="size-4" />
                  Add product
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block rounded-2xl border border-slate-200 bg-white p-4">
                <span className="text-sm font-medium text-slate-700">Invoice message</span>
                <textarea
                  aria-label="Invoice message"
                  value={form.invoiceMessage}
                  rows={3}
                  onChange={(event) => setForm((current) => ({ ...current, invoiceMessage: event.target.value }))}
                  placeholder="Thank you for your business!"
                  className="mt-2 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                />
              </label>
              <label className="block rounded-2xl border border-slate-200 bg-white p-4">
                <span className="text-sm font-medium text-slate-700">Statement message</span>
                <textarea
                  aria-label="Statement message"
                  value={form.statement}
                  rows={3}
                  onChange={(event) => setForm((current) => ({ ...current, statement: event.target.value }))}
                  placeholder="Additional notes..."
                  className="mt-2 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                />
              </label>
            </div>
          </div>

          <aside className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 xl:sticky xl:top-4">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-slate-800">Order summary</p>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">{itemCount} items</span>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Total qty</dt>
                <dd className="font-medium text-slate-800">{formatQty(totalQty)}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Subtotal</dt>
                <dd className="font-medium text-slate-800">{formatMoney(subtotal)}</dd>
              </div>
              <label className="flex items-center justify-between gap-3">
                <span className="text-slate-500">Other charges</span>
                <input
                  aria-label="Other charges"
                  inputMode="decimal"
                  value={form.otherCharges}
                  onChange={(event) => setForm((current) => ({ ...current, otherCharges: event.target.value }))}
                  className="h-9 w-24 rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-500">Discount</span>
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setForm((current) => ({ ...current, discountMode: "pkr" }))}
                      className={`rounded-md px-2 py-1 text-xs font-medium ${
                        form.discountMode === "pkr" ? "bg-[#1e4bb8] text-white" : "text-slate-500"
                      }`}
                    >
                      Rs
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((current) => ({ ...current, discountMode: "percent" }))}
                      className={`rounded-md px-2 py-1 text-xs font-medium ${
                        form.discountMode === "percent" ? "bg-[#1e4bb8] text-white" : "text-slate-500"
                      }`}
                    >
                      %
                    </button>
                  </div>
                  <input
                    aria-label="Order discount"
                    inputMode="decimal"
                    value={form.discount}
                    onChange={(event) => setForm((current) => ({ ...current, discount: event.target.value }))}
                    className="h-9 w-16 rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                  />
                </div>
              </div>
              {user.role === "admin" ? (
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Previous due</dt>
                  <dd className="font-medium text-slate-800">{formatMoney(dueBefore)}</dd>
                </div>
              ) : null}
            </dl>
            <div className="mt-4 border-t border-slate-100 pt-3">
              <p className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">This bill</p>
              <p className="text-3xl font-bold text-[#1e4bb8]">{formatMoney(bill)}</p>
              <p className="text-xs text-slate-400">Pakistani rupee (PKR)</p>
            </div>
            {split ? (
              <div className="mt-4 space-y-2 text-sm">
                <select
                  aria-label="Bank account for the bank amount"
                  value={splitKey}
                  disabled={Boolean(invoiceId)}
                  onChange={(event) => setForm((current) => ({ ...current, bankAccount: event.target.value }))}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700 disabled:bg-slate-50"
                >
                  {!splitKey ? <option value="">{unassignedBankLabel}</option> : null}
                  {splitKey && !splitOption ? <option value={splitKey}>Bank account</option> : null}
                  {(bankAccounts ?? []).map((option: BankOption) => (
                    <option key={option.key} value={option.key}>
                      {bankOptionLabel(option)}
                    </option>
                  ))}
                </select>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Paid · Bank</span>
                  <input
                    aria-label="Amount paid by bank"
                    inputMode="decimal"
                    value={form.bankPaid}
                    disabled={Boolean(invoiceId)}
                    onChange={(event) => setForm((current) => ({ ...current, bankPaid: event.target.value }))}
                    className="h-9 w-24 rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8] disabled:bg-slate-50"
                  />
                </label>
              </div>
            ) : null}
            <label className={`${split ? "mt-2" : "mt-4"} flex items-center justify-between gap-3 text-sm`}>
              <span className="text-slate-500">Paid · {split ? "Cash" : paymentLabel(form.paymentMethod)}</span>
              <input
                aria-label="Amount paid"
                inputMode="decimal"
                value={form.paid}
                disabled={Boolean(invoiceId)}
                onChange={(event) => setForm((current) => ({ ...current, paid: event.target.value }))}
                className="h-9 w-24 rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8] disabled:bg-slate-50"
              />
            </label>
            <div className="mt-4 rounded-xl bg-blue-50 px-3 py-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[#1e4bb8]">Remaining balance</span>
                <span className="text-lg font-bold text-[#1e4bb8]">{formatMoney(Math.max(0, remaining))}</span>
              </div>
              <p className="mt-0.5 text-xs text-[#1e4bb8]/70">{remaining <= 0.001 ? "Account settled" : "Still due"}</p>
            </div>
            {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
            <button
              type="button"
              disabled={saving}
              onClick={() => void generate(true)}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1e4bb8] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#183f9a] disabled:opacity-60"
            >
              <Printer className="size-4" />
              {saving ? "Saving..." : "Save & Print"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void generate(false)}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#1e4bb8] px-3 py-2.5 text-sm font-medium text-[#1e4bb8] hover:bg-blue-50 disabled:opacity-60"
            >
              <Save className="size-4" />
              Save
            </button>
          </aside>
        </div>
      )}
      {addingParty ? <PartyFormModal party={null} onClose={() => setAddingParty(false)} /> : null}
      {addingProduct ? (
        <AddProductModal onClose={() => setAddingProduct(false)} onCreated={(productId) => setNewProductId(productId)} />
      ) : null}
    </div>
  );
}

function netLine(line: LineDraft) {
  const gross = lineAmount(line.qty, line.rate);
  const discount = moneyInput(line.discount);
  if (!Number.isFinite(discount) || discount < 0) return gross;
  return Math.max(0, Math.round((gross - discount) * 100) / 100);
}
