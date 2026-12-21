import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { useAuth } from "../../lib/auth";
import { PackagePlus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, lineAmount, millisToInput, todayInput } from "../sales/format";
import { PayDuesPanel } from "./PayDuesPanel";
import { ProductPicker } from "../../components/ProductPicker";
import { AddProductModal } from "../products/AddProductModal";
import { paymentLabel, paymentMethods, splitPayment, splitPaymentLabel, type PaymentMethod } from "../sales/options";
import { SplitAmounts } from "../../components/SplitAmounts";
import { emptySplit, splitBank, splitError, type SplitDraft } from "../../components/splitPayment";
import { BankSelect } from "../../components/BankSelect";
import { useBankChoice } from "../../components/bankChoice";
import { Select } from "../../components/Select";

type OrderStatus = "pending" | "received";

type LineDraft = {
  key: string;
  productId: string;
  description: string;
  qty: string;
  cost: string;
};

type FormState = {
  key: string;
  vendorId: string;
  billingAddress: string;
  date: string;
  number: string;
  numberSeeded: boolean;
  orderStatus: OrderStatus;
  supplierMessage: string;
  memo: string;
  paidNow: string;
  payMethod: PaymentMethod | typeof splitPayment;
  // Split (cash + bank): the part paid by bank.
  payBank: SplitDraft;
  lines: LineDraft[];
  next: number;
};

function blankLine(key: string): LineDraft {
  return { key, productId: "", description: "", qty: "1", cost: "" };
}

function emptyForm(): FormState {
  return {
    key: "new",
    vendorId: "",
    billingAddress: "",
    date: todayInput(),
    number: "",
    numberSeeded: false,
    orderStatus: "pending",
    supplierMessage: "",
    memo: "",
    paidNow: "",
    payMethod: "cash",
    payBank: emptySplit,
    lines: [blankLine("line-1")],
    next: 2,
  };
}

type Tab = "order" | "dues";

// partyId and onDone let another screen (the vendor ledger) open both tabs for one vendor.
// There the tab is kept here instead of in the address, so the ledger's own address is left alone.
export function PurchaseFormPage({ partyId, onDone }: { partyId?: string; onDone?: () => void } = {}) {
  const [params, setParams] = useSearchParams();
  const [embeddedTab, setEmbeddedTab] = useState<Tab>("order");
  const embedded = onDone !== undefined;
  if (!embedded && params.get("id")) return <PurchaseOrderForm />;
  const tab: Tab = embedded ? embeddedTab : params.get("tab") === "dues" ? "dues" : "order";
  return (
    <div>
      <div role="tablist" aria-label="Purchase actions" className="mb-5 inline-flex rounded-xl bg-slate-100 p-1">
        {(
          [
            ["order", "Create order"],
            ["dues", "Pay dues"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() =>
              embedded ? setEmbeddedTab(value) : setParams(value === "dues" ? { tab: "dues" } : {}, { replace: true })
            }
            className={`rounded-lg px-4 py-1.5 text-sm font-medium ${
              tab === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "dues" ? (
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Pay dues</h1>
          <p className="mt-1 text-sm text-slate-500">Pay off what is still owed to a vendor.</p>
          <PayDuesPanel partyId={partyId} onDone={onDone} />
        </div>
      ) : (
        <PurchaseOrderForm partyId={partyId} onDone={onDone} />
      )}
    </div>
  );
}

// partyId and onDone let another screen (the vendor ledger) open this form for one vendor
// and get control back after saving.
export function PurchaseOrderForm({ partyId, onDone }: { partyId?: string; onDone?: () => void } = {}) {
  const [params] = useSearchParams();
  const rawId = params.get("id");
  const purchaseId = rawId ? (rawId as Id<"purchases">) : undefined;
  const purchase = useQuery(api.purchases.get, purchaseId ? { id: purchaseId } : "skip");
  const suggested = useQuery(api.purchases.suggestNumber);
  const parties = useQuery(api.parties.list);
  const products = useQuery(api.products.list);
  const bankChoice = useBankChoice();
  const createPurchase = useMutation(api.purchases.create);
  const updatePurchase = useMutation(api.purchases.update);
  const navigate = useNavigate();
  const { user } = useAuth();
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [addingProduct, setAddingProduct] = useState(false);
  // A product just created here; it is put on a line once the product list includes it.
  const [newProductId, setNewProductId] = useState("");

  const [seededParty, setSeededParty] = useState(false);
  if (partyId && !purchaseId && !seededParty && parties) {
    const party = parties.find((item) => item._id === partyId);
    setSeededParty(true);
    if (party) setForm((current) => ({ ...current, vendorId: party._id, billingAddress: party.address ?? "" }));
  }

  if (purchase && form.key !== purchase._id) {
    setForm({
      key: purchase._id,
      vendorId: purchase.vendorId,
      billingAddress: purchase.billingAddress ?? "",
      date: millisToInput(purchase.date),
      number: purchase.number,
      numberSeeded: true,
      orderStatus: purchase.orderStatus,
      supplierMessage: purchase.supplierMessage ?? "",
      memo: purchase.memo ?? "",
      paidNow: "",
      payMethod: "cash",
      payBank: emptySplit,
      lines: purchase.lines.length
        ? purchase.lines.map((line, index) => ({
            key: `${purchase._id}-${index}`,
            productId: line.productId,
            description: line.description,
            qty: String(line.qty),
            cost: String(line.cost),
          }))
        : [blankLine("line-1")],
      next: purchase.lines.length + 1,
    });
  }
  if (!purchaseId && suggested && !form.numberSeeded) {
    setForm((current) => ({ ...current, number: suggested, numberSeeded: true }));
  }

  const vendorId = form.vendorId ? (form.vendorId as Id<"parties">) : undefined;
  const payables = useQuery(api.purchases.payables, vendorId ? { vendorId } : "skip");
  const loading =
    parties === undefined || products === undefined || (purchaseId !== undefined && purchase === undefined);
  const vendors = [...(parties ?? [])]
    .filter((party) => !party.isWalkIn && party.type !== "customer" && (party.isActive || party._id === form.vendorId))
    .sort((a, b) => a.name.localeCompare(b.name));
  const productOptions = [...(products ?? [])]
    .filter((product) => product.isActive || form.lines.some((line) => line.productId === product._id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const total = form.lines.reduce((sum, line) => sum + lineAmount(line.qty, line.cost), 0);
  const alreadyPaid = purchase?.amountPaid ?? 0;
  const openAmount = Math.max(0, Math.round((total - alreadyPaid) * 100) / 100);
  const enteredPaid = Number(form.paidNow || 0);
  const payNow = form.orderStatus === "received" ? openAmount : enteredPaid;
  const remaining = Number.isFinite(payNow) ? Math.max(0, Math.round((openAmount - payNow) * 100) / 100) : openAmount;

  if (newProductId && productOptions.some((item) => item._id === newProductId)) {
    const productId = newProductId;
    const cost = String(productOptions.find((item) => item._id === productId)?.costPrice ?? "");
    setNewProductId("");
    setForm((current) => {
      const empty = current.lines.find((line) => !line.productId);
      if (empty) {
        return {
          ...current,
          lines: current.lines.map((line) => (line.key === empty.key ? { ...line, productId, cost } : line)),
        };
      }
      return {
        ...current,
        next: current.next + 1,
        lines: [...current.lines, { ...blankLine(`line-${current.next}`), productId, cost }],
      };
    });
  }

  function patchLine(key: string, patch: Partial<LineDraft>) {
    setForm((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    }));
  }

  function chooseProduct(key: string, productId: string) {
    const product = productOptions.find((item) => item._id === productId);
    patchLine(key, { productId, cost: product ? String(product.costPrice) : "" });
  }

  async function save() {
    if (!form.vendorId) {
      setError("Choose a vendor.");
      return;
    }
    if (!form.number.trim()) {
      setError("Enter a bill number.");
      return;
    }
    const date = dateInputToMillis(form.date);
    if (!Number.isFinite(date)) {
      setError("Choose a purchase date.");
      return;
    }
    const lines = form.lines.filter((line) => line.productId);
    if (lines.length === 0) {
      setError("Add a product.");
      return;
    }
    for (const line of lines) {
      const qty = Number(line.qty);
      const cost = Number(line.cost);
      if (!Number.isFinite(qty) || qty <= 0) {
        setError("Quantity must be more than zero.");
        return;
      }
      if (!Number.isFinite(cost) || cost < 0) {
        setError("Cost must be zero or more.");
        return;
      }
    }
    if (!Number.isFinite(payNow) || payNow < 0) {
      setError("Amount paid must be zero or more.");
      return;
    }
    if (payNow - openAmount > 0.001) {
      setError(`Amount paid cannot be more than ${formatMoney(openAmount)}.`);
      return;
    }
    const split = form.payMethod === splitPayment && payNow > 0;
    if (split) {
      const message = splitError(form.payBank, payNow);
      if (message) {
        setError(message);
        return;
      }
    }
    setSaving(true);
    setError("");
    const payload = {
      vendorId: form.vendorId as Id<"parties">,
      number: form.number,
      date,
      billingAddress: form.billingAddress,
      orderStatus: form.orderStatus,
      supplierMessage: form.supplierMessage,
      memo: form.memo,
      payNow: Math.round(payNow * 100) / 100,
      payMethod: form.payMethod === splitPayment ? ("cash" as const) : form.payMethod,
      payBankName: form.payMethod !== "cash" ? bankChoice.bankName || undefined : undefined,
      payBankAmount: split ? splitBank(form.payBank, payNow) : undefined,
      lines: lines.map((line) => ({
        productId: line.productId as Id<"products">,
        description: line.description,
        qty: Number(line.qty),
        cost: Number(line.cost),
      })),
    };
    try {
      if (purchaseId) await updatePurchase({ id: purchaseId, ...payload });
      else await createPurchase(payload);
      if (onDone) onDone();
      else navigate(user.role === "worker" ? "/dashboard" : "/purchases");
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this purchase order."));
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-500">Loading purchase order...</p>;
  }

  return (
    <div>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {purchaseId ? "Edit purchase order" : "Create purchase order"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">Stock is added to inventory as soon as the order is saved.</p>
      </div>

      <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-medium tracking-wide text-slate-500">Vendor</span>
                  <Select
                    aria-label="Vendor"
                    value={form.vendorId}
                    onChange={(event) => {
                      const value = event.target.value;
                      const party = vendors.find((item) => item._id === value);
                      setForm((current) => ({
                        ...current,
                        vendorId: value,
                        billingAddress: party?.address ?? "",
                      }));
                    }}
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
                  >
                    <option value="">Select vendor...</option>
                    {vendors.map((party) => (
                      <option key={party._id} value={party._id}>
                        {party.name}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="block">
                  <span className="text-xs font-medium tracking-wide text-slate-500">Billing address</span>
                  <input
                    aria-label="Billing address"
                    value={form.billingAddress}
                    onChange={(event) => setForm((current) => ({ ...current, billingAddress: event.target.value }))}
                    placeholder="Billing address"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                  />
                </label>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <label className="block">
                <span className="text-xs font-medium tracking-wide text-slate-500">Purchase date</span>
                <input
                  aria-label="Purchase date"
                  type="date"
                  value={form.date}
                  onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
                />
              </label>
              <label className="mt-3 block">
                <span className="text-xs font-medium tracking-wide text-slate-500">Bill #</span>
                <input
                  aria-label="Bill number"
                  value={form.number}
                  onChange={(event) => setForm((current) => ({ ...current, number: event.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-[#1e4bb8]"
                />
              </label>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <SlideTable>
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium">Description</th>
                    <th className="w-24 px-4 py-3 font-medium">Qty</th>
                    <th className="w-28 px-4 py-3 font-medium">Cost</th>
                    <th className="w-28 px-4 py-3 text-right font-medium">Amount</th>
                    <th className="w-12 px-3 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {form.lines.map((line) => (
                    <tr key={line.key} className="border-t border-slate-100">
                      <td className="px-4 py-2">
                        <ProductPicker
                          value={line.productId}
                          options={productOptions}
                          onChange={(productId) => chooseProduct(line.key, productId)}
                        />
                      </td>
                      <td className="px-4 py-2">
                        <input
                          aria-label="Description"
                          value={line.description}
                          onChange={(event) => patchLine(line.key, { description: event.target.value })}
                          className="h-9 w-full rounded-lg border border-slate-200 px-2 text-sm outline-none focus:border-[#1e4bb8]"
                        />
                      </td>
                      <td className="px-4 py-2">
                        <input
                          aria-label="Quantity"
                          inputMode="decimal"
                          value={line.qty}
                          onChange={(event) => patchLine(line.key, { qty: event.target.value })}
                          className="h-9 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                        />
                      </td>
                      <td className="px-4 py-2">
                        <input
                          aria-label="Cost"
                          inputMode="decimal"
                          value={line.cost}
                          onChange={(event) => patchLine(line.key, { cost: event.target.value })}
                          className="h-9 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                        />
                      </td>
                      <td className="px-4 py-2 text-right font-medium text-slate-800">
                        {formatMoney(lineAmount(line.qty, line.cost))}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          aria-label="Delete line"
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
                  ))}
                </tbody>
              </table>
            </SlideTable>
            <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    lines: [...current.lines, blankLine(`line-${current.next}`)],
                    next: current.next + 1,
                  }))
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e4bb8] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#183f9a]"
              >
                <Plus className="size-4" />
                Add line
              </button>
              <button
                type="button"
                onClick={() => setForm((current) => ({ ...current, lines: [blankLine("line-1")], next: 2 }))}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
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
              <span className="text-xs font-medium tracking-wide text-slate-500">Message to supplier</span>
              <input
                aria-label="Message to supplier"
                value={form.supplierMessage}
                onChange={(event) => setForm((current) => ({ ...current, supplierMessage: event.target.value }))}
                placeholder="Optional message for the supplier"
                className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
              />
            </label>
            <label className="block rounded-2xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium tracking-wide text-slate-500">Memo</span>
              <input
                aria-label="Internal memo"
                value={form.memo}
                onChange={(event) => setForm((current) => ({ ...current, memo: event.target.value }))}
                placeholder="Internal notes"
                className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
              />
            </label>
          </div>
        </div>

        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium tracking-wide text-slate-500">Vendor</p>
            {form.vendorId ? (
              <div className="mt-3">
                <p className="font-medium text-slate-800">
                  {payables?.name ?? vendors.find((party) => party._id === form.vendorId)?.name}
                </p>
                <div className="mt-3 flex items-center justify-between text-sm">
                  <span className="text-slate-500">Payables</span>
                  <span className="font-semibold text-[#1e4bb8]">
                    {payables ? formatMoney(payables.balance) : "—"}
                  </span>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-400">No vendor selected</p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium tracking-wide text-slate-500">Order summary</p>
            <div className="mt-3 flex items-end justify-between border-b border-slate-100 pb-3">
              <span className="text-sm text-slate-600">This order</span>
              <span className="text-2xl font-bold text-[#1e4bb8]">{formatMoney(total)}</span>
            </div>
            <div className="mt-3">
              <p className="text-xs font-medium tracking-wide text-slate-500">Order status</p>
              <div className="mt-2 grid grid-cols-2 rounded-lg bg-slate-100 p-0.5">
                {(["pending", "received"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setForm((current) => ({ ...current, orderStatus: status }))}
                    className={`rounded-md px-2 py-1.5 text-sm font-medium capitalize ${
                      form.orderStatus === status ? "bg-[#1e4bb8] text-white" : "text-slate-500"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 space-y-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm">
              <label className="block">
                <span className="text-xs font-medium tracking-wide text-slate-500">Payment method</span>
                <Select
                  aria-label="Payment method"
                  value={form.payMethod}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, payMethod: event.target.value as FormState["payMethod"] }))
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
                >
                  {paymentMethods.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                  <option value={splitPayment}>{splitPaymentLabel}</option>
                </Select>
              </label>
              {form.payMethod !== "cash" ? (
                <BankSelect choice={bankChoice} label="Paid from bank" allowUnassigned={form.payMethod === splitPayment} />
              ) : null}
              {form.payMethod === splitPayment ? (
                <SplitAmounts
                  value={form.payBank}
                  onChange={(payBank) => setForm((current) => ({ ...current, payBank }))}
                  total={Number.isFinite(payNow) ? payNow : 0}
                />
              ) : null}
              {alreadyPaid > 0 ? (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Already paid</span>
                  <span className="font-medium text-slate-700">{formatMoney(alreadyPaid)}</span>
                </div>
              ) : null}
              {form.orderStatus === "received" ? (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Paid now (full)</span>
                  <span className="font-semibold text-emerald-700">{formatMoney(openAmount)}</span>
                </div>
              ) : (
                <label className="block">
                  <span className="text-xs font-medium tracking-wide text-slate-500">Amount paid now (Rs.)</span>
                  <input
                    aria-label="Amount paid now"
                    inputMode="decimal"
                    value={form.paidNow}
                    onChange={(event) => setForm((current) => ({ ...current, paidNow: event.target.value }))}
                    placeholder="0"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                  />
                </label>
              )}
              <div className="flex items-center justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-600">Remaining to vendor</span>
                <span className={`font-semibold ${remaining > 0 ? "text-rose-600" : "text-slate-700"}`}>
                  {formatMoney(remaining)}
                </span>
              </div>
            </div>
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {form.orderStatus === "received"
                ? `Stock is added and the full bill is recorded as paid by ${paymentLabel(form.payMethod).toLowerCase()}.`
                : `Stock is added. Any amount paid is recorded as a ${paymentLabel(form.payMethod).toLowerCase()} payment to the vendor; the rest stays as dues.`}
            </p>
            {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
            <button
              type="button"
              disabled={saving}
              onClick={() => void save()}
              className="mt-4 w-full rounded-xl bg-[#1e4bb8] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#183f9a] disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save purchase"}
            </button>
          </section>
        </div>
      </div>
      {addingProduct ? (
        <AddProductModal onClose={() => setAddingProduct(false)} onCreated={(productId) => setNewProductId(productId)} />
      ) : null}
    </div>
  );
}
