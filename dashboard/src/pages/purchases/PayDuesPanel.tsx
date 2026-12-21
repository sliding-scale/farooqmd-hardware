import { api, useQuery, useMutation } from "../../lib/localApi";
import { ProductPicker } from "../../components/ProductPicker";
import { useAuth } from "../../lib/auth";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { dateInputToMillis, errorMessage, formatDate, lineAmount, todayInput } from "../sales/format";
import { paymentMethods, splitPayment, splitPaymentLabel, type PaymentMethod } from "../sales/options";
import { SplitAmounts } from "../../components/SplitAmounts";
import { emptySplit, splitBank, splitError, type SplitDraft } from "../../components/splitPayment";
import { BankSelect } from "../../components/BankSelect";
import { useBankChoice } from "../../components/bankChoice";
import { Select } from "../../components/Select";

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

type NewLine = { key: string; productId: string; qty: string; cost: string };

let lineSeq = 0;
function blankLine(): NewLine {
  lineSeq += 1;
  return { key: `new-${lineSeq}`, productId: "", qty: "1", cost: "" };
}

// partyId and onDone let another screen (the vendor ledger) open this panel for one vendor.
export function PayDuesPanel({ partyId, onDone }: { partyId?: string; onDone?: () => void } = {}) {
  const parties = useQuery(api.parties.list);
  const record = useMutation(api.vendorPayments.record);
  const updatePurchase = useMutation(api.purchases.update);
  const products = useQuery(api.products.list);
  const navigate = useNavigate();
  const { user } = useAuth();
  const [vendorId, setVendorId] = useState(partyId ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInput());
  const [method, setMethod] = useState<PaymentMethod | typeof splitPayment>("cash");
  // Split (cash + bank): the part paid by bank.
  const [bankAmount, setBankAmount] = useState<SplitDraft>(emptySplit);
  const bankChoice = useBankChoice();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [chosenBillId, setChosenBillId] = useState("");
  const [lines, setLines] = useState<NewLine[]>([]);
  // Pay towards all dues (oldest bills first) or towards one chosen bill.
  const [payMode, setPayMode] = useState<"all" | "bill">("all");
  const [payBillId, setPayBillId] = useState("");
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
  const totalDue = roundMoney(bills.reduce((sum, bill) => sum + bill.open, 0) + added);
  const payBill = payMode === "bill" ? bills.find((bill) => bill.id === payBillId) : undefined;
  // What can be paid now: everything owed, or what is left on the chosen bill (with products being added to it).
  const due =
    payMode === "all" ? totalDue : payBill ? roundMoney(payBill.open + (payBill.id === targetBill?.id ? added : 0)) : 0;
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
    if (payMode === "bill" && !payBill && entered > 0) {
      setError("Choose the bill to pay.");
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
    // Apply the payment to the chosen bill, or to the oldest bills first, counting products added to a bill.
    let left = roundMoney(entered);
    const paymentLines: { purchaseId: Id<"purchases">; amount: number }[] = [];
    if (payBill && left > 0.001) {
      paymentLines.push({ purchaseId: payBill.id as Id<"purchases">, amount: left });
      left = 0;
    }
    for (const bill of bills) {
      if (left <= 0.001) break;
      const billOpen = bill.id === targetBill?.id ? roundMoney(bill.open + added) : bill.open;
      const take = roundMoney(Math.min(billOpen, left));
      paymentLines.push({ purchaseId: bill.id as Id<"purchases">, amount: take });
      left = roundMoney(left - take);
    }
    const split = method === splitPayment && paymentLines.length > 0;
    if (split) {
      const message = splitError(bankAmount, roundMoney(entered));
      if (message) {
        setError(message);
        return;
      }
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
        method: method === splitPayment ? "cash" : method,
        reference: "",
        bankName: method === "cash" ? "" : bankChoice.bankName,
        bankAmount: split ? splitBank(bankAmount, roundMoney(entered)) : undefined,
        status: "cleared",
        note: note.trim() || "Dues payment",
        lines: paymentLines,
      });
      if (onDone) onDone();
      else navigate(user.role === "worker" ? "/dashboard" : "/purchases/transactions");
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
              <Select
                aria-label="Vendor"
                value={vendorId}
                onChange={(event) => {
                  setVendorId(event.target.value);
                  setAmount("");
                  setError("");
                  setNotice("");
                  setChosenBillId("");
                  setPayBillId("");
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
              </Select>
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
              <Select
                aria-label="Payment method"
                value={method}
                onChange={(event) => setMethod(event.target.value as PaymentMethod | typeof splitPayment)}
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
            {method !== "cash" ? (
              <BankSelect choice={bankChoice} label="Paid from bank" allowUnassigned={method === splitPayment} />
            ) : null}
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wide text-slate-500">Unpaid bills</p>
            <div role="radiogroup" aria-label="Pay towards" className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-sm">
              <span className="px-1.5 text-xs text-slate-500">Pay towards</span>
              {(
                [
                  ["all", "All dues"],
                  ["bill", "One bill"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={payMode === value}
                  onClick={() => {
                    setPayMode(value);
                    setAmount("");
                    setError("");
                  }}
                  className={`rounded-md px-3 py-1 font-medium ${
                    payMode === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {!vendorId ? (
            <p className="mt-3 text-sm text-slate-400">Select a vendor to see what is still owed.</p>
          ) : open === undefined ? (
            <p className="mt-3 text-sm text-slate-500">Loading...</p>
          ) : bills.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">This vendor has no remaining dues.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {payMode === "bill" && !payBill ? (
                <li className="py-2 text-xs text-slate-500">Choose the bill to pay.</li>
              ) : null}
              {bills.map((bill) => (
                <li key={bill.id} className="flex items-center justify-between py-2">
                  <span className="flex items-center">
                    {payMode === "bill" ? (
                      <input
                        type="radio"
                        name="pay-bill"
                        aria-label={`Pay ${bill.number}`}
                        checked={payBillId === bill.id}
                        onChange={() => {
                          setPayBillId(bill.id);
                          setAmount("");
                          setError("");
                        }}
                        className="mr-2 size-4 accent-[#1e4bb8]"
                      />
                    ) : null}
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
                <Select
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
                </Select>
              </label>
            </div>
            {lines.length > 0 ? (
              <div className="mt-3 space-y-2">
                {lines.map((line) => (
                  <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_5rem_6rem_6rem_2rem] items-center gap-2">
                    <ProductPicker
                      value={line.productId}
                      options={productOptions}
                      placeholder="Select product..."
                      onChange={(productId) => {
                        const product = productOptions.find((item) => item._id === productId);
                        patchLine(line.key, {
                          productId,
                          cost: product ? String(product.costPrice) : "",
                        });
                      }}
                      className="h-9 w-full min-w-0 px-2"
                    />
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
          <span className="text-sm text-slate-600">{payBill ? `Due on ${payBill.number}` : "Remaining dues"}</span>
          <span className="text-2xl font-bold text-rose-600">
            {vendorId && open !== undefined && (payMode === "all" || payBill) ? formatMoney(due) : "—"}
          </span>
        </div>
        {payBill ? (
          <p className="mt-2 text-xs text-slate-500">All dues for this vendor: {formatMoney(totalDue)}</p>
        ) : null}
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
        {method === splitPayment ? (
          <SplitAmounts
            className="mt-3 grid grid-cols-2 gap-3"
            value={bankAmount}
            onChange={(value) => {
              setBankAmount(value);
              setError("");
            }}
            total={Number.isFinite(entered) && entered > 0 ? roundMoney(entered) : 0}
          />
        ) : null}
        <button
          type="button"
          disabled={!vendorId || due <= 0}
          onClick={() => setAmount(String(due))}
          className="mt-2 text-xs font-medium text-[#1e4bb8] hover:text-[#183f9a] disabled:text-slate-300"
        >
          {payMode === "bill" ? "Pay full bill" : "Pay full amount"}
        </button>
        <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <span className="text-slate-600">{payBill ? `Left on ${payBill.number}` : "Remaining after payment"}</span>
          <span className={`font-semibold ${after > 0 ? "text-rose-600" : "text-emerald-700"}`}>
            {vendorId && open !== undefined && (payMode === "all" || payBill) ? formatMoney(after) : "—"}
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
