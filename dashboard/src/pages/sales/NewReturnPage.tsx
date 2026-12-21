import { SlideTable } from "../../components/SlideTable";
import { api, useQuery, useMutation } from "../../lib/localApi";
import { SearchSelect, partyOptionsOf } from "../../components/SearchSelect";
import { useAuth } from "../../lib/auth";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, formatQty, lineAmount, todayInput } from "./format";
import { refundMethods, returnReasons, splitPayment, splitPaymentLabel, type RefundMethod } from "./options";
import { SplitAmounts } from "../../components/SplitAmounts";
import { emptySplit, splitBank, splitError, type SplitDraft } from "../../components/splitPayment";
import { BankSelect } from "../../components/BankSelect";
import { useBankChoice } from "../../components/bankChoice";
import { Select } from "../../components/Select";

type LineDraft = { key: string; productId: string; qty: string; rate: string; reason: string };

function blankLine(key: string): LineDraft {
  return { key, productId: "", qty: "1", rate: "", reason: "" };
}

type ProductOption = {
  productId: Id<"products">;
  name: string;
  sku: string;
  available: number;
  rate: number;
};

// partyId and onDone let another screen (the customer ledger) open this form for one customer.
export function NewReturnPage({ partyId, onDone }: { partyId?: string; onDone?: () => void } = {}) {
  const { user } = useAuth();
  const showBalance = user.role === "admin";
  const parties = useQuery(api.parties.list);
  const createReturn = useMutation(api.salesReturns.create);
  const navigate = useNavigate();
  const [mode, setMode] = useState<"customer" | "bill">("customer");
  const [customerId, setCustomerId] = useState(partyId ?? "");
  const finish = () => (onDone ? onDone() : navigate("/sales/returns"));
  const [bill, setBill] = useState("");
  const [date, setDate] = useState(() => todayInput());
  const [refundMethod, setRefundMethod] = useState<RefundMethod | typeof splitPayment>("cash");
  // Split refund (cash + bank): the part refunded from the bank.
  const [refundBank, setRefundBank] = useState<SplitDraft>(emptySplit);
  const bankChoice = useBankChoice();
  const [notes, setNotes] = useState("");
  const [lineState, setLineState] = useState({ key: "", next: 2, lines: [blankLine("line-1")] });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const billQuery = bill.trim();
  const context = useQuery(
    api.salesReturns.context,
    mode === "bill"
      ? billQuery
        ? { invoiceNumber: billQuery }
        : "skip"
      : customerId
        ? { customerId: customerId as Id<"parties"> }
        : "skip",
  );
  const sourceKey = mode === "bill" ? billQuery.toLowerCase() : customerId;
  if (lineState.key !== sourceKey) {
    setLineState({ key: sourceKey, next: 2, lines: [blankLine("line-1")] });
  }

  const customers = [...(parties ?? [])]
    .filter((party) => party.type !== "vendor")
    .sort((a, b) => a.name.localeCompare(b.name));
  const products = context?.products ?? [];
  const lines = lineState.key === sourceKey ? lineState.lines : [blankLine("line-1")];
  const returnAmount = lines.reduce(
    (sum, line) => sum + (line.productId ? lineAmount(line.qty, line.rate) : 0),
    0,
  );
  const balance = context?.customer?.balance;
  // A cash or transfer refund pays the customer back, so only store credit lowers what they owe.
  const credited = refundMethod === "credit" ? returnAmount : 0;
  const after = balance === undefined ? null : Math.round((balance - credited) * 100) / 100;

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLineState((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    }));
  }

  async function save() {
    const customer = context?.customer;
    if (!customer) {
      setError(mode === "bill" ? "Find a bill first." : "Choose a customer.");
      return;
    }
    const when = dateInputToMillis(date);
    if (!Number.isFinite(when)) {
      setError("Choose a return date.");
      return;
    }
    const filled = lines.filter((line) => line.productId);
    if (filled.length === 0) {
      setError("Add at least one product.");
      return;
    }
    if (filled.some((line) => !Number.isFinite(Number(line.qty)) || Number(line.qty) <= 0)) {
      setError("Quantity must be more than zero.");
      return;
    }
    if (filled.some((line) => line.rate.trim() === "" || Number(line.rate) < 0 || !Number.isFinite(Number(line.rate)))) {
      setError("Enter a rate for each product.");
      return;
    }
    if (filled.some((line) => !line.reason)) {
      setError("Choose a reason for each product.");
      return;
    }
    for (const line of filled) {
      const product = products.find((item) => item.productId === line.productId);
      if (product && Number(line.qty) - product.available > 0.0005) {
        setError(`${product.name} only has ${formatQty(product.available)} that can be returned.`);
        return;
      }
    }
    const split = refundMethod === splitPayment;
    if (split) {
      const message = splitError(refundBank, Math.round(returnAmount * 100) / 100);
      if (message) {
        setError(message);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      await createReturn({
        customerId: customer.id,
        invoiceId: context?.invoice?.id,
        date: when,
        refundMethod: split ? "cash" : refundMethod,
        bankName: refundMethod === "transfer" || split ? bankChoice.bankName || undefined : undefined,
        bankAmount: split ? splitBank(refundBank, Math.round(returnAmount * 100) / 100) : undefined,
        notes,
        lines: filled.map((line) => ({
          productId: line.productId as Id<"products">,
          qty: Number(line.qty),
          rate: Number(line.rate),
          reason: line.reason,
        })),
      });
      finish();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the return."));
      setSaving(false);
    }
  }

  const productHint =
    mode === "customer"
      ? customerId
        ? "Search products this customer bought"
        : "Select a customer first"
      : context?.invoice
        ? "Search products on this bill"
        : "Find a bill first";

  return (
    <div>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New return</h1>
        <p className="mt-1 text-sm text-slate-500">
          Record products a customer brought back. Stock goes up when you save.
        </p>
      </div>

      <div className="mt-5 inline-flex rounded-lg bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => {
            setMode("customer");
            setBill("");
            setError("");
          }}
          className={`rounded-md px-3 py-1.5 text-sm ${
            mode === "customer" ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-500"
          }`}
        >
          By customer
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("bill");
            setCustomerId("");
            setError("");
          }}
          className={`rounded-md px-3 py-1.5 text-sm ${
            mode === "bill" ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-500"
          }`}
        >
          By bill no
        </button>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {mode === "customer" ? (
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-slate-700">Customer</span>
            <SearchSelect
              ariaLabel="Customer"
              value={customerId}
              options={partyOptionsOf(customers)}
              placeholder="Select customer"
              searchPlaceholder="Search customers by name, phone or code..."
              emptyText="No customers match."
              onChange={setCustomerId}
              className="h-10 w-full px-3"
            />
          </label>
        ) : (
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-slate-700">Bill no</span>
            <input
              aria-label="Bill number"
              value={bill}
              onChange={(event) => setBill(event.target.value)}
              placeholder="e.g. INV-0001"
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-400"
            />
            {billQuery && context === undefined ? (
              <span className="mt-1 block text-xs text-slate-400">Looking up the bill...</span>
            ) : null}
            {context?.missing ? (
              <span className="mt-1 block text-xs text-rose-600">No invoice with that number.</span>
            ) : null}
            {context?.customer ? (
              <span className="mt-1 block text-xs text-slate-500">Customer: {context.customer.name}</span>
            ) : null}
          </label>
        )}
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-slate-700">Return date</span>
          <input
            aria-label="Return date"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-slate-700">Refund method</span>
          <Select
            aria-label="Refund method"
            value={refundMethod}
            onChange={(event) => setRefundMethod(event.target.value as RefundMethod | typeof splitPayment)}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            {refundMethods.map((method) => (
              <option key={method.value} value={method.value}>
                {method.label}
              </option>
            ))}
            <option value={splitPayment}>{splitPaymentLabel}</option>
          </Select>
        </label>
        {refundMethod === "transfer" || refundMethod === splitPayment ? (
          <BankSelect
            choice={bankChoice}
            label="Refunded from bank"
            className="block text-sm"
            labelClassName="mb-1.5 block font-medium text-slate-700"
            selectClassName="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
            allowUnassigned={refundMethod === splitPayment}
          />
        ) : null}
        {refundMethod === splitPayment ? (
          <SplitAmounts
            value={refundBank}
            onChange={setRefundBank}
            total={Math.round(returnAmount * 100) / 100}
            cashLabel="Refunded in cash (Rs.)"
            bankLabel="Refunded by bank (Rs.)"
            className="contents"
            labelClassName="mb-1.5 block text-sm font-medium text-slate-700"
            inputClassName="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
          />
        ) : null}
        <label className="block text-sm sm:col-span-2">
          <span className="mb-1.5 block font-medium text-slate-700">Additional notes</span>
          <textarea
            aria-label="Additional notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-blue-400"
          />
        </label>
      </div>

      {context && context.products.length === 0 && context.customer ? (
        <p className="mt-4 text-sm text-slate-500">
          {mode === "bill" ? "This bill has no products left to return." : "This customer has no products to return."}
        </p>
      ) : null}

      <div className="mt-6 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-800">Return items</h2>
        <button
          type="button"
          onClick={() =>
            setLineState((current) => ({
              ...current,
              next: current.next + 1,
              lines: [...current.lines, blankLine(`line-${current.next}`)],
            }))
          }
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Plus className="size-4" />
          Add item
        </button>
      </div>

      <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">Qty</th>
                <th className="px-4 py-3 font-medium">Rate</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Reason</th>
                <th className="px-4 py-3 text-right font-medium"> </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const taken = new Set(
                  lines.filter((other) => other.key !== line.key && other.productId).map((other) => other.productId),
                );
                const choices = products.filter(
                  (product) => product.productId === line.productId || !taken.has(product.productId),
                );
                return (
                  <tr key={line.key} className="border-t border-slate-100">
                    <td className="px-4 py-3">
                      <ProductField
                        key={`${sourceKey}-${line.key}`}
                        products={choices}
                        value={line.productId}
                        placeholder={productHint}
                        disabled={products.length === 0}
                        onChange={(product) =>
                          updateLine(line.key, {
                            productId: product.productId,
                            rate: String(product.rate),
                            qty: "1",
                          })
                        }
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        aria-label="Quantity"
                        inputMode="decimal"
                        value={line.qty}
                        onChange={(event) => updateLine(line.key, { qty: event.target.value })}
                        className="h-10 w-24 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        aria-label="Rate"
                        inputMode="decimal"
                        value={line.rate}
                        onChange={(event) => updateLine(line.key, { rate: event.target.value })}
                        className="h-10 w-28 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
                      />
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">
                      {line.productId ? formatMoney(lineAmount(line.qty, line.rate)) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Select
                        aria-label="Reason"
                        value={line.reason}
                        onChange={(event) => updateLine(line.key, { reason: event.target.value })}
                        className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
                      >
                        <option value="">Reason</option>
                        {returnReasons.map((reason) => (
                          <option key={reason} value={reason}>
                            {reason}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        aria-label="Remove item"
                        onClick={() =>
                          setLineState((current) => ({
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
        </SlideTable>
      </div>

      <div className="mt-5 flex justify-end">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-medium text-slate-700">Balance</p>
          <dl className="mt-3 space-y-2 text-sm">
            {showBalance ? (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-500">Current balance</dt>
                <dd className="font-medium text-slate-800">{balance === undefined ? "—" : formatMoney(balance)}</dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Return amount</dt>
              <dd className="font-medium text-rose-600">{formatMoney(returnAmount)}</dd>
            </div>
            {showBalance && refundMethod !== "credit" && returnAmount > 0 ? (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-500">Refund paid</dt>
                <dd className="font-medium text-emerald-600">+{formatMoney(returnAmount)}</dd>
              </div>
            ) : null}
            {showBalance ? (
              <div className="flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                <dt className="font-medium text-slate-700">After return</dt>
                <dd className="font-semibold text-slate-900">{after === null ? "—" : formatMoney(after)}</dd>
              </div>
            ) : null}
          </dl>
          {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={finish}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void save()}
              className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save return"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductField({
  products,
  value,
  placeholder,
  disabled,
  onChange,
}: {
  products: ProductOption[];
  value: string;
  placeholder: string;
  disabled: boolean;
  onChange: (product: ProductOption) => void;
}) {
  const selected = products.find((product) => product.productId === value);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? products.filter((product) => `${product.name} ${product.sku}`.toLowerCase().includes(needle))
    : products;

  useEffect(() => {
    if (!open) return;
    function close() {
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  function showList() {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    setBox({ top: rect.bottom + 4, left: rect.left, width: Math.max(rect.width, 240) });
    setOpen(true);
    setQuery("");
  }

  return (
    <div onMouseDown={(event) => event.stopPropagation()}>
      <input
        ref={inputRef}
        aria-label="Search product"
        disabled={disabled}
        value={open ? query : selected ? `${selected.name} · ${selected.sku}` : ""}
        placeholder={placeholder}
        onFocus={showList}
        onChange={(event) => {
          setQuery(event.target.value);
          if (!open) showList();
        }}
        className="h-10 w-full min-w-52 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-400 disabled:bg-slate-50 disabled:text-slate-400"
      />
      {open && box ? (
        <div
          className="fixed z-50 max-h-52 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
          style={{ top: box.top, left: box.left, width: box.width }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {shown.length === 0 ? (
            <p className="px-3 py-2 text-sm text-slate-500">No matching products</p>
          ) : (
            shown.map((product) => (
              <button
                key={product.productId}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  onChange(product);
                  setOpen(false);
                  setQuery("");
                }}
                className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
              >
                <span className="font-medium">{product.name}</span>
                <span className="text-slate-400"> · {product.sku}</span>
                <span className="block text-xs text-slate-400">{formatQty(product.available)} returnable</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
