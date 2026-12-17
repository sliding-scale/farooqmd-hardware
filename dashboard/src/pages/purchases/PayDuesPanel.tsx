import { api, useQuery, useMutation } from "../../lib/localApi";
import { useAuth } from "../../lib/auth";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, formatDate, lineAmount, todayInput } from "../sales/format";
import { paymentMethods, type PaymentMethod } from "../sales/options";
import { BankSelect } from "../../components/BankSelect";
import { useBankChoice } from "../../components/bankChoice";

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

type NewLine = { key: string; productId: string; qty: string; cost: string };

let lineSeq = 0;
function blankLine(): NewLine {
  lineSeq += 1;
  return { key: `new-${lineSeq}`, productId: "", qty: "1", cost: "" };
}

export function PayDuesPanel() {
  const parties = useQuery(api.parties.list);
  const record = useMutation(api.vendorPayments.record);
  const updatePurchase = useMutation(api.purchases.update);
  const products = useQuery(api.products.list);
  const navigate = useNavigate();
  const { user } = useAuth();
  const [vendorId, setVendorId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInput());
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const bankChoice = useBankChoice();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [chosenBillId, setChosenBillId] = useState("");
  const [lines, setLines] = useState<NewLine[]>([]);
  const open = useQuery(
    api.vendorPayments.openBills,
    vendorId ? { vendorId: vendorId as Id<"parties"> } : "skip",
  );

  const vendors = [...(parties ?? [])]
    .filter((party) => !party.isWalkIn && party.type !== "customer" && party.isActive)
    .sort((a, b) => a.name.localeCompare(b.name));
  const bills = [...(open?.bills ?? [])].sort(
    (a, b) => a.date - b.date || a.number.localeCompare(b.number),
  );
  const targetBill = bills.find((bill) => bill.id === chosenBillId) ?? bills[bills.length - 1];
  const target = useQuery(
    api.purchases.get,
    targetBill ? { id: targetBill.id as Id<"purchases"> } : "skip",
  );
  const productOptions = [...(products ?? [])]
    .filter((product) => product.isActive)
    .sort((a, b) => a.name.localeCompare(b.name));
  const filledLines = lines.filter((line) => line.productId);
  const added = roundMoney(filledLines.reduce((sum, line) => sum + lineAmount(line.qty, line.cost), 0));
  const due = roundMoney(bills.reduce((sum, bill) => sum + bill.open, 0) + added);
  const entered = amount.trim() === "" ? 0 : Number(amount);
  const after = Number.isFinite(entered) ? Math.max(0, roundMoney(due - entered)) : due;

  function patchLine(key: string, patch: Partial<NewLine>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  async function addProductsToBill() {
    if (!target) throw new Error("The bill is still loading. Try again.");
    for (const line of filledLines) {
      const qty = Number(line.qty);
      const cost = Number(line.cost);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error("Quantity must be more than zero.");
      if (!Number.isFinite(cost) || cost < 0) throw new Error("Cost must be zero or more.");
    }
    await updatePurchase({
      id: target._id,
      vendorId: target.vendorId,
      number: target.number,
      date: target.date,
      billingAddress: target.billingAddress ?? "",
      orderStatus: target.orderStatus,
      supplierMessage: target.supplierMessage ?? "",
      memo: target.memo ?? "",
      lines: [
        ...target.lines.map((line) => ({
          productId: line.productId,
          description: line.description,
          qty: line.qty,
          cost: line.cost,
        })),
        ...filledLines.map((line) => ({
          productId: line.productId as Id<"products">,
          description: "",
          qty: Number(line.qty),
          cost: Number(line.cost),
        })),
      ],
    });
  }

  async function save() {
    if (!vendorId) {
      setError("Choose a vendor.");
      return;
    }
    if (filledLines.length === 0 && (!Number.isFinite(entered) || entered <= 0)) {
      setError("Enter the amount paid.");
      return;
    }
    if (!Number.isFinite(entered) || entered < 0) {
      setError("Amount paid must be zero or more.");
      return;
    }
    if (entered - due > 0.001) {
      setError(`Amount cannot be more than the remaining ${formatMoney(due)}.`);
      return;
    }
    const millis = dateInputToMillis(date);
    if (!Number.isFinite(millis)) {
      setError("Choose a payment date.");
      return;
    }
    // Apply the payment to the oldest bills first, counting products added to the chosen bill.
    let left = roundMoney(entered);
    const paymentLines: { purchaseId: Id<"purchases">; amount: number }[] = [];
    for (const bill of bills) {
      if (left <= 0.001) break;
      const billOpen = bill.id === targetBill?.id ? roundMoney(bill.open + added) : bill.open;
      const take = roundMoney(Math.min(billOpen, left));
      paymentLines.push({ purchaseId: bill.id as Id<"purchases">, amount: take });
      left = roundMoney(left - take);
    }
    setSaving(true);
    setError("");
    try {
      if (filledLines.length > 0) {
        await addProductsToBill();
        // Products are saved; clear them so a retry does not add them twice.
        setLines([]);
      }
      if (paymentLines.length === 0) {
        setNotice(`Products added to ${targetBill?.number ?? "the bill"}.`);
        setSaving(false);
        return;
      }
      await record({
        vendorId: vendorId as Id<"parties">,
        date: millis,
        method,
        reference: "",
        bankName: method === "cash" ? "" : bankChoice.bankName,
        status: "cleared",
        note: note.trim() || "Dues payment",
        lines: paymentLines,
      });
      navigate(user.role === "worker" ? "/dashboard" : "/purchases/transactions");
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this payment."));
      setSaving(false);
    }
  }

  return (
    <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block sm:col-span-3">
              <span className="text-xs font-medium tracking-wide text-slate-500">Vendor</span>
              <select
                aria-label="Vendor"
                value={vendorId}
                onChange={(event) => {
                  setVendorId(event.target.value);
                  setAmount("");
                  setError("");
                  setNotice("");
                  setChosenBillId("");
                  setLines([]);
                }}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
              >
                <option value="">Select vendor...</option>
                {vendors.map((party) => (
                  <option key={party._id} value={party._id}>
                    {party.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium tracking-wide text-slate-500">Payment date</span>
              <input
                aria-label="Payment date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium tracking-wide text-slate-500">Method</span>
              <select
                aria-label="Payment method"
                value={method}
                onChange={(event) => setMethod(event.target.value as PaymentMethod)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
              >
                {paymentMethods.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            {method !== "cash" ? <BankSelect choice={bankChoice} label="Paid from bank" /> : null}
            <label className="block">
              <span className="text-xs font-medium tracking-wide text-slate-500">Note</span>
              <input
                aria-label="Note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Optional"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
              />
            </label>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium tracking-wide text-slate-500">Unpaid bills</p>
          {!vendorId ? (
            <p className="mt-3 text-sm text-slate-400">Select a vendor to see what is still owed.</p>
          ) : open === undefined ? (
            <p className="mt-3 text-sm text-slate-500">Loading...</p>
          ) : bills.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">This vendor has no remaining dues.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {bills.map((bill) => (
                <li key={bill.id} className="flex items-center justify-between py-2">
                  <span>
                    <span className="font-medium text-slate-800">{bill.number}</span>
                    <span className="ml-2 text-xs text-slate-400">{formatDate(bill.date)}</span>
                  </span>
                  <span className="font-medium text-rose-600">{formatMoney(bill.open)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {vendorId && bills.length > 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-medium tracking-wide text-slate-500">Add products to a bill</p>
                <p className="mt-1 text-xs text-slate-400">Added products go into stock straight away.</p>
              </div>
              <label className="block">
                <span className="sr-only">Bill</span>
                <select
                  aria-label="Bill to add products to"
                  value={targetBill?.id ?? ""}
                  onChange={(event) => setChosenBillId(event.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                >
                  {bills.map((bill) => (
                    <option key={bill.id} value={bill.id}>
                      {bill.number} · {formatDate(bill.date)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {lines.length > 0 ? (
              <div className="mt-3 space-y-2">
                {lines.map((line) => (
                  <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_5rem_6rem_6rem_2rem] items-center gap-2">
                    <select
                      aria-label="Product"
                      value={line.productId}
                      onChange={(event) => {
                        const product = productOptions.find((item) => item._id === event.target.value);
                        patchLine(line.key, {
                          productId: event.target.value,
                          cost: product ? String(product.costPrice) : "",
                        });
                      }}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                    >
                      <option value="">Select product...</option>
                      {productOptions.map((product) => (
                        <option key={product._id} value={product._id}>
                          {product.name}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="Quantity"
                      inputMode="decimal"
                      value={line.qty}
                      onChange={(event) => patchLine(line.key, { qty: event.target.value })}
                      className="h-9 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                    />
                    <input
                      aria-label="Cost"
                      inputMode="decimal"
                      value={line.cost}
                      placeholder="Cost"
                      onChange={(event) => patchLine(line.key, { cost: event.target.value })}
                      className="h-9 w-full rounded-lg border border-slate-200 px-2 text-right text-sm outline-none focus:border-[#1e4bb8]"
                    />
                    <span className="text-right text-sm font-medium text-slate-800">
                      {formatMoney(lineAmount(line.qty, line.cost))}
                    </span>
                    <button
                      type="button"
                      aria-label="Remove product"
                      onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}
                      className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="mt-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setLines((current) => [...current, blankLine()])}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e4bb8] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#183f9a]"
              >
                <Plus className="size-4" />
                Add product
              </button>
              {added > 0 ? (
                <span className="text-sm text-slate-600">
                  New products: <span className="font-semibold text-slate-900">{formatMoney(added)}</span>
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-xs font-medium tracking-wide text-slate-500">Payment summary</p>
        <div className="mt-3 flex items-end justify-between border-b border-slate-100 pb-3">
          <span className="text-sm text-slate-600">Remaining dues</span>
          <span className="text-2xl font-bold text-rose-600">
            {vendorId && open !== undefined ? formatMoney(due) : "—"}
          </span>
        </div>
        <label className="mt-3 block">
          <span className="text-xs font-medium tracking-wide text-slate-500">Amount paid (Rs.)</span>
          <input
            aria-label="Amount paid"
            inputMode="decimal"
            value={amount}
            disabled={!vendorId || due <= 0}
            onChange={(event) => {
              setAmount(event.target.value);
              setError("");
            }}
            placeholder="0"
            className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-right text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8] disabled:bg-slate-50"
          />
        </label>
        <button
          type="button"
          disabled={!vendorId || due <= 0}
          onClick={() => setAmount(String(due))}
          className="mt-2 text-xs font-medium text-[#1e4bb8] hover:text-[#183f9a] disabled:text-slate-300"
        >
          Pay full amount
        </button>
        <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <span className="text-slate-600">Remaining after payment</span>
          <span className={`font-semibold ${after > 0 ? "text-rose-600" : "text-emerald-700"}`}>
            {vendorId && open !== undefined ? formatMoney(after) : "—"}
          </span>
        </div>
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        {notice ? <p className="mt-3 text-sm text-emerald-700">{notice}</p> : null}
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="mt-4 w-full rounded-xl bg-[#1e4bb8] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#183f9a] disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save payment"}
        </button>
      </section>
    </div>
  );
}
