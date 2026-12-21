import {
  ArrowLeft,
  Banknote,
  Download,
  FilePlus2,
  Printer,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShoppingCart,
  Truck,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { SearchSelect, type SearchOption } from "../../components/SearchSelect";
import { api, useMutation, useQuery } from "../../lib/localApi";
import { errorMessage } from "../sales/format";
import { InvoiceFormPage } from "../sales/InvoiceFormPage";
import { NewReturnPage } from "../sales/NewReturnPage";
import { PosPage } from "../sales/PosPage";
import { ReceiptForm } from "../sales/ReceiptForm";
import { MakePaymentPage } from "../purchases/MakePaymentPage";
import { NewPurchaseReturnPage } from "../purchases/NewPurchaseReturnPage";
import { PurchaseFormPage } from "../purchases/PurchaseFormPage";
import {
  downloadText,
  formatAmount,
  formatBalance,
  formatLedgerDate,
  formatRsBalance,
  inputLabel,
  ledgerCsv,
  quickRange,
  quickRanges,
  rangeEnd,
  rangeStart,
  type LedgerSide,
  type QuickRange,
} from "./ledgerFormat";

// Forms that can be opened from the ledger for the chosen party, without leaving the page.
type LedgerAction = "invoice" | "pos" | "receipt" | "salesReturn" | "purchase" | "payment" | "purchaseReturn";

const ledgerActions: Record<LedgerSide, { value: LedgerAction; label: string; icon: ReactNode }[]> = {
  customer: [
    { value: "invoice", label: "New invoice", icon: <FilePlus2 className="size-4" /> },
    { value: "pos", label: "POS sale", icon: <ShoppingCart className="size-4" /> },
    { value: "receipt", label: "Receipt", icon: <Banknote className="size-4" /> },
    { value: "salesReturn", label: "Sales return", icon: <RotateCcw className="size-4" /> },
  ],
  vendor: [
    { value: "purchase", label: "Purchase order", icon: <Truck className="size-4" /> },
    { value: "payment", label: "Payment", icon: <Banknote className="size-4" /> },
    { value: "purchaseReturn", label: "Purchase return", icon: <RotateCcw className="size-4" /> },
  ],
};

type Statement = FunctionReturnType<typeof api.partyLedger.statement>;
type LedgerRow = Statement["rows"][number];

const sideText: Record<LedgerSide, { title: string; party: string; parties: string; description: string }> = {
  customer: {
    title: "Customer Ledger",
    party: "customer",
    parties: "customers",
    description: "Sales, receipts and returns for one customer, with the running balance.",
  },
  vendor: {
    title: "Vendor Ledger",
    party: "vendor",
    parties: "vendors",
    description: "Purchases, payments and returns for one vendor, with the running balance.",
  },
};

const typeClass: Record<string, string> = {
  Sale: "text-blue-700",
  Pur: "text-blue-700",
  Rcpt: "text-emerald-700",
  Pymt: "text-emerald-700",
  SlRt: "text-amber-700",
  PRt: "text-amber-700",
  Rfnd: "text-rose-700",
};

function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function PartyLedgerPage({ side }: { side: LedgerSide }) {
  const text = sideText[side];
  const [params, setParams] = useSearchParams();
  const defaults = useMemo(() => quickRange("month"), []);
  const partyId = params.get("party") ?? "";
  const from = params.has("from") ? (params.get("from") ?? "") : defaults.from;
  const to = params.has("to") ? (params.get("to") ?? "") : defaults.to;
  const start = rangeStart(from);
  const end = rangeEnd(to);
  const badRange = start >= end;

  const parties = useQuery(api.partyLedger.parties, { side });
  const known = parties?.some((party) => party.id === partyId) ?? false;
  const data = useQuery(
    api.partyLedger.statement,
    known && !badRange ? { partyId: partyId as Id<"parties">, side, from: start, to: end } : "skip",
  );
  // useQuery keeps the last answer while a new one loads; only show the one that was asked for.
  const statement = data && data.party.id === partyId && data.from === start && data.to === end ? data : undefined;

  const [search, setSearch] = useState("");
  const [showNarration, setShowNarration] = useState(true);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<LedgerRow | null>(null);
  const [editingOpening, setEditingOpening] = useState(false);
  const [action, setAction] = useState<LedgerAction | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const tableBox = useRef<HTMLDivElement>(null);

  const needle = search.trim().toLowerCase();
  const rows = statement?.rows ?? [];
  const visible = needle
    ? rows.filter((row) => `${row.voucher} ${row.account} ${row.narration}`.toLowerCase().includes(needle))
    : rows;
  const period = from ? `From ${inputLabel(from)} to ${inputLabel(to) || "today"}` : `Up to ${inputLabel(to) || "today"}`;

  function update(next: Record<string, string>) {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) merged.set(key, value);
    if (!merged.has("from")) merged.set("from", from);
    if (!merged.has("to")) merged.set("to", to);
    setParams(merged, { replace: true });
    setSelectedKey(null);
  }

  function refresh() {
    window.dispatchEvent(new Event("shop-refresh"));
  }

  function exportCsv() {
    if (!statement) return;
    const name = `ledger-${statement.party.code || "party"}-${from || "start"}-${to || "today"}.csv`;
    downloadText(name, ledgerCsv({ ...statement, rows }, period));
  }

  function printStatement() {
    if (!statement) return;
    window.print();
  }

  // Keys as in desktop accounting software: F3 search, R refresh, P print, E export, arrows and Enter.
  const keyState = useRef({ visible, selectedKey, statement, action });
  useEffect(() => {
    keyState.current = { visible, selectedKey, statement, action };
  });
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // A form opened from the ledger has the screen; its keys are its own.
      if (keyState.current.action) return;
      if (event.key === "F3") {
        event.preventDefault();
        searchBox.current?.focus();
        searchBox.current?.select();
        return;
      }
      if (event.defaultPrevented || isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector("[role='dialog']")) return;
      const { visible: list, selectedKey: selected, statement: current } = keyState.current;
      const key = event.key.toLowerCase();
      if (key === "r") {
        event.preventDefault();
        refresh();
      } else if (key === "o" && current) {
        event.preventDefault();
        setEditingOpening(true);
      } else if (key === "p" && current) {
        event.preventDefault();
        window.print();
      } else if (key === "e" && current) {
        event.preventDefault();
        document.getElementById("ledger-export")?.click();
      } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && list.length > 0) {
        event.preventDefault();
        const index = list.findIndex((row) => row.key === selected);
        const next =
          index === -1
            ? event.key === "ArrowDown"
              ? 0
              : list.length - 1
            : Math.min(list.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)));
        setSelectedKey(list[next]?.key ?? null);
      } else if (event.key === "Enter" && selected) {
        const row = list.find((item) => item.key === selected);
        if (row) {
          event.preventDefault();
          setDetail(row);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!selectedKey) return;
    tableBox.current?.querySelector(`[data-row="${CSS.escape(selectedKey)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedKey]);

  const partyOptions: SearchOption[] = (parties ?? []).map((party) => ({
    _id: party.id,
    name: party.isActive ? party.name : `${party.name} (inactive)`,
    hint: formatBalance(party.balance),
    keywords: `${party.code} ${party.phone}`,
  }));

  const loading = known && !badRange && !statement;

  function finishAction() {
    setAction(null);
    refresh();
  }

  if (action && known) {
    const name = statement?.party.name ?? parties?.find((party) => party.id === partyId)?.name ?? text.party;
    return (
      <div>
        <button
          type="button"
          onClick={() => setAction(null)}
          className="mb-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="size-4" />
          Back to {name} ledger
        </button>
        {action === "invoice" ? <InvoiceFormPage partyId={partyId} onDone={finishAction} /> : null}
        {action === "pos" ? <PosPage partyId={partyId} /> : null}
        {action === "receipt" ? <ReceiptForm customerId={partyId} onDone={finishAction} /> : null}
        {action === "salesReturn" ? <NewReturnPage partyId={partyId} onDone={finishAction} /> : null}
        {action === "purchase" ? <PurchaseFormPage partyId={partyId} onDone={finishAction} /> : null}
        {action === "payment" ? <MakePaymentPage partyId={partyId} onDone={finishAction} /> : null}
        {action === "purchaseReturn" ? <NewPurchaseReturnPage partyId={partyId} onDone={finishAction} /> : null}
      </div>
    );
  }

  return (
    // This page moves through its own rows with the arrow keys.
    <div data-own-arrows>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{text.title}</h1>
          <p className="mt-1 text-sm text-slate-500">{text.description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ToolButton
            onClick={() => setEditingOpening(true)}
            disabled={!statement}
            icon={<Scale className="size-4" />}
            label="Opening balance"
            shortcut="O"
          />
          <ToolButton onClick={refresh} icon={<RefreshCw className="size-4" />} label="Refresh" shortcut="R" />
          <ToolButton
            onClick={printStatement}
            disabled={!statement}
            icon={<Printer className="size-4" />}
            label="Print"
            shortcut="P"
          />
          <ToolButton
            id="ledger-export"
            onClick={exportCsv}
            disabled={!statement}
            icon={<Download className="size-4" />}
            label="Export"
            shortcut="E"
          />
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-3">
        <label className="block w-full sm:w-80">
          <span className="text-xs font-medium text-slate-500 capitalize">{text.party}</span>
          <SearchSelect
            value={known ? partyId : ""}
            options={partyOptions}
            onChange={(id) => update({ party: id })}
            placeholder={parties === undefined ? "Loading..." : `Choose a ${text.party}`}
            searchPlaceholder="Search name, code or phone"
            emptyText={`No ${text.parties} match.`}
            ariaLabel={`Choose a ${text.party}`}
            className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">From</span>
          <input
            type="date"
            aria-label="From date"
            value={from}
            onChange={(event) => update({ from: event.target.value })}
            className="mt-1 block h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">To</span>
          <input
            type="date"
            aria-label="To date"
            value={to}
            onChange={(event) => update({ to: event.target.value })}
            className="mt-1 block h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {quickRanges.map((range) => {
            const value = quickRange(range.value as QuickRange);
            const active = value.from === from && value.to === to;
            return (
              <button
                key={range.value}
                type="button"
                onClick={() => update(value)}
                className={`h-10 rounded-lg border px-3 text-sm font-medium ${
                  active
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {range.label}
              </button>
            );
          })}
        </div>
      </div>

      {known ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Create for this {text.party}:</span>
          {ledgerActions[side].map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setAction(item.value)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1e4bb8] px-3 py-2 text-sm font-medium text-white hover:bg-[#183f9a]"
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {badRange ? <p className="mt-3 text-sm text-rose-600">The From date must be on or before the To date.</p> : null}

      {!known ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 px-4 py-16 text-center text-sm text-slate-500">
          {parties === undefined
            ? `Loading ${text.parties}...`
            : partyId
              ? `That party has no ${text.party} ledger. Choose a ${text.party} above.`
              : parties.length === 0
                ? `No ${text.parties} yet. Add one on the Parties page.`
                : `Choose a ${text.party} to see their ledger.`}
        </div>
      ) : (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Opening balance" value={statement ? formatRsBalance(statement.openingBalance) : "—"} />
            <Stat label="Total debit" value={statement ? `Rs. ${formatAmount(statement.totals.debit) || "0.00"}` : "—"} />
            <Stat label="Total credit" value={statement ? `Rs. ${formatAmount(statement.totals.credit) || "0.00"}` : "—"} />
            <Stat
              label="Closing balance"
              value={statement ? formatRsBalance(statement.closingBalance) : "—"}
              strong
            />
          </div>

          <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm">
              <div>
                <p className="font-semibold text-slate-800">
                  Account : {statement?.party.name ?? "…"}{" "}
                  {statement ? <span className="font-normal text-slate-500">[{statement.party.code}]</span> : null}
                </p>
                {statement?.party.address ? <p className="text-slate-500">{statement.party.address}</p> : null}
              </div>
              <div className="text-right">
                <p className="text-slate-600">{period}</p>
                <p className="font-semibold text-slate-800">
                  Opening Bal. = {statement ? formatRsBalance(statement.openingBalance) : "—"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
              <label className="relative block w-full sm:w-72">
                <span className="sr-only">Search vouchers</span>
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchBox}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setSearch("");
                      event.currentTarget.blur();
                    }
                  }}
                  placeholder="Search voucher, account, narration (F3)"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={showNarration}
                  onChange={(event) => setShowNarration(event.target.checked)}
                  className="size-4 rounded border-slate-300"
                />
                Show narration
              </label>
              {needle && statement ? (
                <span className="text-xs text-slate-500">
                  {visible.length} of {rows.length} rows · balances stay those of the full statement
                </span>
              ) : null}
            </div>

            <div ref={tableBox} className="hidden max-h-[65vh] overflow-auto md:block">
              <table className="w-full min-w-[880px] text-sm tabular-nums">
                <thead className="sticky top-0 z-10 bg-slate-100 text-left text-xs text-slate-600 shadow-[0_1px_0_#e2e8f0]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 font-semibold">Type</th>
                    <th className="px-3 py-2.5 font-semibold">Vch/Bill No</th>
                    <th className="px-3 py-2.5 font-semibold">Account</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Debit (Rs.)</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Credit (Rs.)</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Balance (Rs.)</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-16 text-center text-slate-500">
                        Loading ledger...
                      </td>
                    </tr>
                  ) : visible.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-16 text-center text-slate-500">
                        {rows.length === 0 ? "No transactions in this period." : "No rows match this search."}
                      </td>
                    </tr>
                  ) : (
                    visible.map((row) => {
                      const selected = row.key === selectedKey;
                      return (
                        <LedgerTableRow
                          key={row.key}
                          row={row}
                          selected={selected}
                          showNarration={showNarration}
                          onSelect={() => setSelectedKey(row.key)}
                          onOpen={() => setDetail(row)}
                        />
                      );
                    })
                  )}
                </tbody>
                {statement && visible.length > 0 ? (
                  <tfoot className="sticky bottom-0 bg-slate-100 text-sm font-semibold text-slate-800 shadow-[0_-1px_0_#e2e8f0]">
                    <tr>
                      <td colSpan={4} className="px-3 py-2.5">
                        Totals and closing balance{needle ? " (whole period)" : ""}
                      </td>
                      <td className="px-3 py-2.5 text-right">{formatAmount(statement.totals.debit) || "0.00"}</td>
                      <td className="px-3 py-2.5 text-right">{formatAmount(statement.totals.credit) || "0.00"}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatBalance(statement.closingBalance)}</td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>

            <div className="divide-y divide-slate-100 md:hidden">
              {loading ? (
                <p className="px-4 py-12 text-center text-sm text-slate-500">Loading ledger...</p>
              ) : visible.length === 0 ? (
                <p className="px-4 py-12 text-center text-sm text-slate-500">
                  {rows.length === 0 ? "No transactions in this period." : "No rows match this search."}
                </p>
              ) : (
                visible.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => setDetail(row)}
                    className="block w-full px-4 py-3 text-left"
                  >
                    <div className="flex items-start justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <p className="text-slate-500">
                          {formatLedgerDate(row.date)} · <span className={`font-semibold ${typeClass[row.type] ?? ""}`}>{row.type}</span>
                        </p>
                        <p className="truncate font-medium text-slate-800">{row.voucher || "—"}</p>
                        <p className="truncate text-slate-500">{row.account}</p>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p className={row.debit > 0 ? "font-semibold text-slate-800" : "font-semibold text-emerald-700"}>
                          {row.debit > 0 ? `Debit ${formatAmount(row.debit)}` : `Credit ${formatAmount(row.credit)}`}
                        </p>
                        <p className="text-xs text-slate-500">Bal {formatBalance(row.balance)}</p>
                      </div>
                    </div>
                    {showNarration && row.narration ? (
                      <p className="mt-1 text-xs whitespace-pre-line text-amber-800">{row.narration}</p>
                    ) : null}
                  </button>
                ))
              )}
              {statement && visible.length > 0 ? (
                <div className="flex justify-between bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800">
                  <span>Closing balance</span>
                  <span>{formatRsBalance(statement.closingBalance)}</span>
                </div>
              ) : null}
            </div>
          </div>
          <p className="mt-2 hidden text-xs text-slate-400 md:block">
            ↑ ↓ move · Enter opens the voucher · F3 search · O opening balance · R refresh · P print · E export
          </p>
        </>
      )}

      {editingOpening && statement ? (
        <OpeningBalanceForm
          key={statement.party.id}
          partyId={statement.party.id}
          partyName={statement.party.name}
          side={side}
          current={statement.party.opening}
          onClose={() => setEditingOpening(false)}
        />
      ) : null}

      {detail && statement ? <VoucherDetail row={detail} side={side} onClose={() => setDetail(null)} /> : null}

      {statement
        ? createPortal(
            <div className="ledger-print-root">
              <LedgerPrint statement={statement} rows={rows} side={side} period={period} showNarration={showNarration} />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function LedgerTableRow({
  row,
  selected,
  showNarration,
  onSelect,
  onOpen,
}: {
  row: LedgerRow;
  selected: boolean;
  showNarration: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const base = selected ? "bg-blue-600 text-white" : "hover:bg-slate-50";
  const muted = selected ? "text-blue-100" : "text-slate-500";
  return (
    <>
      <tr
        data-row={row.key}
        onClick={onSelect}
        onDoubleClick={onOpen}
        className={`cursor-default border-t border-slate-100 ${base}`}
      >
        <td className={`px-3 py-1.5 whitespace-nowrap ${selected ? "" : "text-blue-800"}`}>{formatLedgerDate(row.date)}</td>
        <td className={`px-3 py-1.5 font-semibold ${selected ? "" : (typeClass[row.type] ?? "")}`}>{row.type}</td>
        <td className="max-w-36 px-3 py-1.5">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onSelect();
              onOpen();
            }}
            title={`Open ${row.voucher}`}
            className={`block max-w-full truncate font-medium hover:underline ${selected ? "text-white" : "text-blue-800"}`}
          >
            {row.voucher || "—"}
          </button>
        </td>
        <td className="max-w-64 px-3 py-1.5">
          <span className="block truncate font-medium" title={row.account}>
            {row.account}
          </span>
        </td>
        <td className="px-3 py-1.5 text-right">{formatAmount(row.debit)}</td>
        <td className="px-3 py-1.5 text-right">{formatAmount(row.credit)}</td>
        <td className="px-3 py-1.5 text-right font-medium whitespace-nowrap">{formatBalance(row.balance)}</td>
      </tr>
      {showNarration && row.narration ? (
        <tr onClick={onSelect} className={selected ? "bg-blue-600" : ""}>
          <td colSpan={3} />
          <td colSpan={4} className={`px-3 pb-1.5 text-xs whitespace-pre-line ${selected ? muted : "text-amber-800"}`}>
            {row.narration}
          </td>
        </tr>
      ) : null}
    </>
  );
}

const openingChoices: Record<LedgerSide, { value: "receivable" | "payable"; label: string }[]> = {
  customer: [
    { value: "receivable", label: "Customer owes you" },
    { value: "payable", label: "You owe the customer (advance)" },
  ],
  vendor: [
    { value: "payable", label: "You owe the vendor" },
    { value: "receivable", label: "Vendor owes you (advance)" },
  ],
};

// The amount owed before the party's first record in this app. It counts before every transaction.
function OpeningBalanceForm({
  partyId,
  partyName,
  side,
  current,
  onClose,
}: {
  partyId: Id<"parties">;
  partyName: string;
  side: LedgerSide;
  current: number;
  onClose: () => void;
}) {
  const save = useMutation(api.partyLedger.setOpeningBalance);
  const normal = side === "customer" ? "receivable" : "payable";
  const [amount, setAmount] = useState(() => (Math.abs(current) < 0.005 ? "" : String(Math.abs(current))));
  const [direction, setDirection] = useState<"receivable" | "payable">(() =>
    Math.abs(current) < 0.005 ? normal : current > 0 ? "receivable" : "payable",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit() {
    const value = amount.trim() === "" ? 0 : Number(amount.replace(/,/g, ""));
    if (!Number.isFinite(value) || value < 0) {
      setError("Enter an amount of zero or more.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await save({ partyId, side, amount: value, direction });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the opening balance."));
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="opening-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h2 id="opening-title" className="text-lg font-semibold text-slate-900">
          Opening balance
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          What was owed with {partyName} before their first record in this app. It is counted before every
          transaction in the {side} ledger.
        </p>
        <label className="mt-4 block">
          <span className="text-xs font-medium text-slate-500">Amount (Rs.)</span>
          <input
            autoFocus
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
            className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-800 tabular-nums outline-none focus:border-blue-400"
          />
        </label>
        <fieldset className="mt-4">
          <legend className="text-xs font-medium text-slate-500">Who owes whom</legend>
          <div className="mt-1 space-y-2">
            {openingChoices[side].map((choice) => (
              <label key={choice.value} className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  name="opening-direction"
                  checked={direction === choice.value}
                  onChange={() => setDirection(choice.value)}
                  className="size-4"
                />
                {choice.label}
              </label>
            ))}
          </div>
        </fieldset>
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ToolButton({
  id,
  onClick,
  disabled = false,
  icon,
  label,
  shortcut,
}: {
  id?: string;
  onClick: () => void;
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  shortcut: string;
}) {
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={`${label} (${shortcut})`}
      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
    >
      {icon}
      {label}
      <kbd className="rounded border border-slate-200 bg-slate-50 px-1 text-[10px] font-semibold text-slate-500">{shortcut}</kbd>
    </button>
  );
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${strong ? "border-blue-200 bg-blue-50" : "border-slate-200 bg-white"}`}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${strong ? "text-blue-800" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}

const sourceLabel: Record<string, string> = {
  invoice: "Invoice",
  payment: "Payment",
  salesReturn: "Sales return",
  purchase: "Purchase bill",
  purchaseReturn: "Purchase return",
};

function VoucherDetail({ row, side, onClose }: { row: LedgerRow; side: LedgerSide; onClose: () => void }) {
  const invoice = useQuery(api.invoices.get, row.sourceType === "invoice" ? { id: row.sourceId as Id<"invoices"> } : "skip");
  const purchase = useQuery(api.purchases.get, row.sourceType === "purchase" ? { id: row.sourceId as Id<"purchases"> } : "skip");
  const lines =
    row.sourceType === "invoice"
      ? invoice?.lines.map((line) => ({ name: line.name, qty: line.qty, rate: line.rate, amount: line.lineTotal }))
      : row.sourceType === "purchase"
        ? purchase?.lines.map((line) => ({ name: line.name, qty: line.qty, rate: line.cost, amount: line.lineTotal }))
        : null;
  const voucher = row.sourceType === "invoice" ? invoice : row.sourceType === "purchase" ? purchase : null;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="voucher-title"
        className="max-h-[85vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-6 shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500">{sourceLabel[row.sourceType] ?? "Voucher"}</p>
            <h2 id="voucher-title" className="text-lg font-semibold text-slate-900">
              {row.voucher || "—"}
            </h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="size-4" />
          </button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">Date</dt>
          <dd className="text-slate-800">{formatLedgerDate(row.date)}</dd>
          <dt className="text-slate-500">Type</dt>
          <dd className="text-slate-800">{row.type}</dd>
          <dt className="text-slate-500">Account</dt>
          <dd className="text-slate-800">{row.account}</dd>
          <dt className="text-slate-500">{row.debit > 0 ? "Debit" : "Credit"}</dt>
          <dd className="font-semibold text-slate-900">Rs. {formatAmount(row.debit > 0 ? row.debit : row.credit)}</dd>
          <dt className="text-slate-500">Balance after</dt>
          <dd className="text-slate-800">{formatRsBalance(row.balance)}</dd>
          {voucher ? (
            <>
              <dt className="text-slate-500">{side === "customer" ? "Invoice total" : "Bill total"}</dt>
              <dd className="text-slate-800">Rs. {formatAmount(voucher.total) || "0.00"}</dd>
              <dt className="text-slate-500">Paid on it</dt>
              <dd className="text-slate-800">Rs. {formatAmount(voucher.amountPaid) || "0.00"}</dd>
            </>
          ) : null}
        </dl>
        {row.narration ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm whitespace-pre-line text-amber-900">{row.narration}</p> : null}
        {lines === undefined ? (
          <p className="mt-4 text-sm text-slate-500">Loading lines...</p>
        ) : lines === null ? null : lines.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">This voucher is no longer on the list.</p>
        ) : (
          <table className="mt-4 w-full text-sm tabular-nums">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-1.5 font-medium">Product</th>
                <th className="py-1.5 text-right font-medium">Qty</th>
                <th className="py-1.5 text-right font-medium">Rate</th>
                <th className="py-1.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => (
                <tr key={index} className="border-t border-slate-100">
                  <td className="py-1.5 text-slate-800">{line.name}</td>
                  <td className="py-1.5 text-right">{line.qty}</td>
                  <td className="py-1.5 text-right">{formatAmount(line.rate) || "0.00"}</td>
                  <td className="py-1.5 text-right font-medium">{formatAmount(line.amount) || "0.00"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function LedgerPrint({
  statement,
  rows,
  side,
  period,
  showNarration,
}: {
  statement: Statement;
  rows: LedgerRow[];
  side: LedgerSide;
  period: string;
  showNarration: boolean;
}) {
  // Stamped when the print dialog opens, so the sheet shows the real print time.
  const [printed, setPrinted] = useState(() => new Date());
  useEffect(() => {
    function stamp() {
      setPrinted(new Date());
    }
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);
  return (
    <article className="ledger-sheet text-[11px] text-black">
      <header className="flex items-start justify-between border-b border-black pb-2">
        <div>
          <p className="text-base font-bold">FarooqMD Hardware</p>
          <p className="text-sm font-semibold">Account Ledger · {side === "customer" ? "Customer" : "Vendor"}</p>
        </div>
        <div className="text-right">
          <p>{period}</p>
          <p>
            Printed {formatLedgerDate(printed.getTime())} {printed.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
      </header>
      <div className="mt-2 flex items-start justify-between">
        <div>
          <p className="font-semibold">
            Account : {statement.party.name} [{statement.party.code}]
          </p>
          {statement.party.address ? <p>{statement.party.address}</p> : null}
          {statement.party.phone ? <p>{statement.party.phone}</p> : null}
        </div>
        <p className="font-semibold">Opening Bal. = {formatRsBalance(statement.openingBalance)}</p>
      </div>
      <table className="mt-2 w-full border-collapse tabular-nums">
        <thead>
          <tr className="border-y border-black text-left">
            <th className="py-1 pr-2">Date</th>
            <th className="py-1 pr-2">Type</th>
            <th className="py-1 pr-2">Vch/Bill No</th>
            <th className="py-1 pr-2">Account</th>
            <th className="py-1 pr-2 text-right">Debit (Rs.)</th>
            <th className="py-1 pr-2 text-right">Credit (Rs.)</th>
            <th className="py-1 text-right">Balance (Rs.)</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="py-3 text-center">
                No transactions in this period.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.key} className="break-inside-avoid align-top">
                <td className="py-0.5 pr-2 whitespace-nowrap">{formatLedgerDate(row.date)}</td>
                <td className="py-0.5 pr-2">{row.type}</td>
                <td className="py-0.5 pr-2">{row.voucher}</td>
                <td className="py-0.5 pr-2">
                  {row.account}
                  {showNarration && row.narration ? <span className="block whitespace-pre-line italic">{row.narration}</span> : null}
                </td>
                <td className="py-0.5 pr-2 text-right">{formatAmount(row.debit)}</td>
                <td className="py-0.5 pr-2 text-right">{formatAmount(row.credit)}</td>
                <td className="py-0.5 text-right whitespace-nowrap">{formatBalance(row.balance)}</td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot>
          <tr className="border-t border-black font-semibold">
            <td colSpan={4} className="py-1">
              Totals
            </td>
            <td className="py-1 pr-2 text-right">{formatAmount(statement.totals.debit) || "0.00"}</td>
            <td className="py-1 pr-2 text-right">{formatAmount(statement.totals.credit) || "0.00"}</td>
            <td />
          </tr>
          <tr className="border-b border-black font-bold">
            <td colSpan={6} className="py-1">
              Closing balance
            </td>
            <td className="py-1 text-right whitespace-nowrap">{formatBalance(statement.closingBalance)}</td>
          </tr>
        </tfoot>
      </table>
    </article>
  );
}
