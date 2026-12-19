import { SlideTable } from "../../components/SlideTable";
import { useMutation } from "../../lib/localApi";
import { ArrowDownLeft, ArrowUpRight, Landmark, Plus, SlidersHorizontal, Wallet } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { RowMenu } from "../sales/RowMenu";
import { dateInputToMillis, errorMessage, formatDate, inputDayKey, millisToInput, todayInput } from "../sales/format";
import { bankNames } from "./banks";
import { financeApi, type BankAccount, type FinanceOverview } from "./financeApi";
import { fieldClass, formatRs } from "./format";
import { LedgerTable, Pager } from "./LedgerBits";
import { Modal } from "./Modal";
import { Select } from "../../components/Select";
import { SearchSelect } from "../../components/SearchSelect";

const pageSize = 8;

const emptyUnassigned: BankAccount = {
  id: "unassigned",
  bankName: "Unassigned bank deposits",
  accountTitle: "",
  accountNumber: "",
  openingBalance: 0,
  asOfDate: 0,
  currentBalance: 0,
  transactions: [],
};

export function BankAccountsTab({ overview }: { overview: FinanceOverview | undefined }) {
  const removeBank = useMutation(financeApi.removeBank);
  const [dialog, setDialog] = useState<
    | { kind: "add" }
    | { kind: "delete"; account: BankAccount }
    | { kind: "transactions"; account: BankAccount }
    | { kind: "bank_to_cash" }
    | { kind: "cash_to_bank" }
    | { kind: "bank_to_bank" }
    | { kind: "adjust" }
    | { kind: "assign" }
    | null
  >(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [page, setPage] = useState(1);

  const banks = overview?.banks ?? [];
  const unassigned = overview?.unassignedBank ?? null;
  // Transfers can use unassigned bank money; with no accounts at all it is the only place cash can go.
  const movable: BankAccount[] = [
    ...banks,
    ...(unassigned ? [unassigned] : banks.length === 0 ? [emptyUnassigned] : []),
  ];
  const pageCount = Math.max(1, Math.ceil(banks.length / pageSize));
  const visible = banks.slice((page - 1) * pageSize, page * pageSize);
  const loading = overview === undefined;

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  async function confirmDelete() {
    if (dialog?.kind !== "delete") return;
    setDeleting(true);
    setDeleteError("");
    try {
      await removeBank({ id: dialog.account.id });
      setDialog(null);
    } catch (caught) {
      setDeleteError(errorMessage(caught, "Could not delete this bank account."));
    } finally {
      setDeleting(false);
    }
  }

  const liveAccount =
    dialog?.kind === "transactions"
      ? ([...banks, ...(unassigned ? [unassigned] : [])].find((bank) => bank.id === dialog.account.id) ?? dialog.account)
      : null;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Bank Accounts</h1>
          <p className="mt-1 text-sm text-slate-500">Manage your bank accounts and transfers.</p>
        </div>
        <button
          type="button"
          onClick={() => setDialog({ kind: "add" })}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          <Plus className="size-4" />
          Add Bank
        </button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Stat
          label="Total in Banks"
          value={loading ? "—" : formatRs(overview.totalInBanks)}
          icon={<Landmark className="size-5" />}
          iconClass="bg-blue-50 text-blue-600"
        />
        <Stat
          label="Cash in Hand"
          value={loading ? "—" : formatRs(overview.cash.currentBalance)}
          icon={<Wallet className="size-5" />}
          iconClass="bg-amber-50 text-amber-600"
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <OutlineButton icon={<ArrowDownLeft className="size-4" />} onClick={() => setDialog({ kind: "bank_to_cash" })}>
          Bank to Cash
        </OutlineButton>
        <OutlineButton icon={<ArrowUpRight className="size-4" />} onClick={() => setDialog({ kind: "cash_to_bank" })}>
          Cash to Bank
        </OutlineButton>
        <OutlineButton icon={<Landmark className="size-4" />} onClick={() => setDialog({ kind: "bank_to_bank" })}>
          Bank to Bank
        </OutlineButton>
        <OutlineButton icon={<SlidersHorizontal className="size-4" />} onClick={() => setDialog({ kind: "adjust" })}>
          Adjust Balance
        </OutlineButton>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Bank</th>
                <th className="px-4 py-3 font-medium">Account Title</th>
                <th className="px-4 py-3 font-medium">Account No.</th>
                <th className="px-4 py-3 font-medium">Opening Balance</th>
                <th className="px-4 py-3 font-medium">Current Balance</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Loading bank accounts...
                  </td>
                </tr>
              ) : banks.length === 0 && !unassigned ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No bank accounts yet.
                  </td>
                </tr>
              ) : (
                [...visible, ...(unassigned && page === pageCount ? [unassigned] : [])].map((account) =>
                  account.id === "unassigned" ? (
                    <tr key={account.id} className="border-t border-slate-100 bg-amber-50/40">
                      <td className="px-4 py-3 font-medium text-slate-800">{account.bankName}</td>
                      <td className="px-4 py-3 text-slate-600">—</td>
                      <td className="px-4 py-3 text-slate-600">—</td>
                      <td className="px-4 py-3 text-slate-700">{formatRs(account.openingBalance)}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{formatRs(account.currentBalance)}</td>
                      <td className="px-4 py-3">
                        <RowMenu
                          label="Actions for unassigned bank deposits"
                          items={[
                            { label: "Transactions", onClick: () => setDialog({ kind: "transactions", account }) },
                            { label: "Assign to a bank", onClick: () => setDialog({ kind: "assign" }) },
                          ]}
                        />
                      </td>
                    </tr>
                  ) : (
                  <tr key={account.id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-medium text-slate-800">{account.bankName}</td>
                    <td className="px-4 py-3 text-slate-600">{account.accountTitle || "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{account.accountNumber || "—"}</td>
                    <td className="px-4 py-3 text-slate-700">{formatRs(account.openingBalance)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{formatRs(account.currentBalance)}</td>
                    <td className="px-4 py-3">
                      <RowMenu
                        label={`Actions for ${account.bankName}`}
                        items={[
                          { label: "Transactions", onClick: () => setDialog({ kind: "transactions", account }) },
                          {
                            label: "Delete",
                            danger: true,
                            onClick: () => {
                              setDeleteError("");
                              setDialog({ kind: "delete", account });
                            },
                          },
                        ]}
                      />
                    </td>
                  </tr>
                  ),
                )
              )}
            </tbody>
          </table>
        </SlideTable>
        {!loading && banks.length > pageSize ? (
          <Pager page={page} pageCount={pageCount} total={banks.length} pageSize={pageSize} onPage={setPage} />
        ) : null}
      </div>

      {dialog?.kind === "add" ? <AddBankModal onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "delete" ? (
        <Modal title="Delete this bank account?" onClose={() => !deleting && setDialog(null)} saving={deleting}>
          <p className="mt-3 text-sm text-slate-500">
            {dialog.account.bankName}
            {dialog.account.accountTitle ? ` · ${dialog.account.accountTitle}` : ""} will be removed, including its
            transfers and balance adjustments.
          </p>
          {deleteError ? <p className="mt-3 text-sm text-rose-600">{deleteError}</p> : null}
          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDialog(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void confirmDelete()}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {deleting ? "Deleting..." : "Delete"}
            </button>
          </div>
        </Modal>
      ) : null}
      {liveAccount ? (
        <TransactionsModal account={liveAccount} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "bank_to_cash" || dialog?.kind === "cash_to_bank" || dialog?.kind === "bank_to_bank" ? (
        <TransferModal kind={dialog.kind} banks={movable} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "adjust" ? <AdjustBankModal banks={movable} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "assign" ? (
        <AssignToBankModal
          amount={unassigned?.currentBalance ?? 0}
          banks={banks}
          onAddBank={() => setDialog({ kind: "add" })}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  icon,
  iconClass,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  iconClass: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-4">
      <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>{icon}</span>
      <div>
        <p className="text-sm text-slate-500">{label}</p>
        <p className="text-xl font-semibold text-slate-900">{value}</p>
      </div>
    </div>
  );
}

function OutlineButton({
  icon,
  onClick,
  children,
}: {
  icon: ReactNode;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
    >
      {icon}
      {children}
    </button>
  );
}

function AddBankModal({ onClose }: { onClose: () => void }) {
  const createBank = useMutation(financeApi.createBank);
  const [bank, setBank] = useState("");
  const [other, setOther] = useState("");
  const [title, setTitle] = useState("");
  const [number, setNumber] = useState("");
  const [opening, setOpening] = useState("0.00");
  const [asOf, setAsOf] = useState(todayInput());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function onSave() {
    const bankName = bank === "Other" ? other.trim() : bank;
    if (!bankName) {
      setError(bank === "Other" ? "Enter the bank name." : "Select a bank.");
      return;
    }
    const openingBalance = Number(opening);
    if (!Number.isFinite(openingBalance)) {
      setError("Enter an opening balance.");
      return;
    }
    if (!asOf) {
      setError("Choose a date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await createBank({
        bankName,
        accountTitle: title.trim() || undefined,
        accountNumber: number.trim() || undefined,
        openingBalance,
        asOfDate: dateInputToMillis(asOf),
      });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not add this bank account."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Add Bank Account" subtitle="Add a new bank account to track." onClose={onClose} saving={saving}>
      <div className="mt-5 space-y-4">
        <label className="block text-sm font-medium text-slate-800">
          Bank<span className="text-rose-500">*</span>
          <Select value={bank} onChange={(event) => setBank(event.target.value)} className={fieldClass}>
            <option value="">Select bank...</option>
            {bankNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </label>
        {bank === "Other" ? (
          <label className="block text-sm font-medium text-slate-800">
            Bank name<span className="text-rose-500">*</span>
            <input value={other} onChange={(event) => setOther(event.target.value)} className={fieldClass} />
          </label>
        ) : null}
        <label className="block text-sm font-medium text-slate-800">
          Account Title
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Business Current Account"
            className={fieldClass}
          />
        </label>
        <label className="block text-sm font-medium text-slate-800">
          Account Number
          <input
            value={number}
            onChange={(event) => setNumber(event.target.value)}
            placeholder="e.g. 01234567890123"
            className={fieldClass}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-slate-800">
            Opening Balance<span className="text-rose-500">*</span>
            <input
              type="number"
              step="0.01"
              value={opening}
              onChange={(event) => setOpening(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            As of Date<span className="text-rose-500">*</span>
            <input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} className={fieldClass} />
          </label>
        </div>
      </div>
      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void onSave()}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {saving ? "Saving..." : "Add Account"}
        </button>
      </div>
    </Modal>
  );
}

function TransactionsModal({ account, onClose }: { account: BankAccount; onClose: () => void }) {
  const [from, setFrom] = useState(millisToInput(account.asOfDate));
  const [to, setTo] = useState(todayInput());
  const fromKey = inputDayKey(from);
  const toKey = inputDayKey(to);
  const rows = account.transactions.filter((row) => {
    const local = localDayKey(row.date);
    if (fromKey !== null && local < fromKey) return false;
    if (toKey !== null && local > toKey) return false;
    return true;
  });

  return (
    <Modal title={`${account.bankName} — Transactions`} onClose={onClose} wide>
      <p className="mt-1 text-sm text-slate-500">Current Balance: {formatRs(account.currentBalance)}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-500">
            From
            <input
              aria-label="From date"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="h-10 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-500">
            To
            <input
              aria-label="To date"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="h-10 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
            />
          </label>
        </div>
        <p className="text-sm text-slate-500">
          {rows.length} transaction{rows.length === 1 ? "" : "s"}
        </p>
      </div>
      <div className="mt-4">
        <LedgerTable rows={rows} empty="No transactions for this date range." />
      </div>
      {account.id === "unassigned" ? null : (
        <p className="mt-3 text-xs text-slate-400">Opening balance {formatRs(account.openingBalance)} as of {formatDate(account.asOfDate)}</p>
      )}
    </Modal>
  );
}

function localDayKey(value: number) {
  const date = new Date(value);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function TransferModal({
  kind,
  banks,
  onClose,
}: {
  kind: "bank_to_cash" | "cash_to_bank" | "bank_to_bank";
  banks: BankAccount[];
  onClose: () => void;
}) {
  const transfer = useMutation(financeApi.transfer);
  const [accountId, setAccountId] = useState(banks[0]?.id ?? "");
  const [counterAccountId, setCounterAccountId] = useState(banks[1]?.id ?? banks[0]?.id ?? "");
  const [amount, setAmount] = useState("0.00");
  const [date, setDate] = useState(todayInput());
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const title = kind === "bank_to_cash" ? "Bank to Cash" : kind === "cash_to_bank" ? "Cash to Bank" : "Bank to Bank";

  async function onSave() {
    if (banks.length === 0) {
      setError("Add a bank account first.");
      return;
    }
    if (!accountId || (kind === "bank_to_bank" && !counterAccountId)) {
      setError("Select a bank account.");
      return;
    }
    if (kind === "bank_to_bank" && accountId === counterAccountId) {
      setError("Choose two different bank accounts.");
      return;
    }
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Amount must be more than zero.");
      return;
    }
    if (!date) {
      setError("Choose a date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await transfer({
        kind,
        accountId,
        counterAccountId: kind === "bank_to_bank" ? counterAccountId : undefined,
        amount: value,
        date: dateInputToMillis(date),
        description: description.trim() || undefined,
      });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this transfer."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose} saving={saving}>
      {banks.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">Add a bank account first.</p>
      ) : (
        <div className="mt-5 space-y-4">
          <label className="block text-sm font-medium text-slate-800">
            {kind === "cash_to_bank" ? "To bank" : "From bank"}
            <span className="text-rose-500">*</span>
            <Select value={accountId} onChange={(event) => setAccountId(event.target.value)} className={fieldClass}>
              {banks.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bank.bankName}
                  {bank.accountTitle ? ` · ${bank.accountTitle}` : ""}
                </option>
              ))}
            </Select>
          </label>
          {kind === "bank_to_bank" ? (
            <label className="block text-sm font-medium text-slate-800">
              To bank<span className="text-rose-500">*</span>
              <Select
                value={counterAccountId}
                onChange={(event) => setCounterAccountId(event.target.value)}
                className={fieldClass}
              >
                {banks.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.bankName}
                    {bank.accountTitle ? ` · ${bank.accountTitle}` : ""}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium text-slate-800">
              Amount<span className="text-rose-500">*</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="block text-sm font-medium text-slate-800">
              Date<span className="text-rose-500">*</span>
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={fieldClass} />
            </label>
          </div>
          <label className="block text-sm font-medium text-slate-800">
            Description
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional note..."
              className={fieldClass}
            />
          </label>
        </div>
      )}
      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving || banks.length === 0}
          onClick={() => void onSave()}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </Modal>
  );
}

function AdjustBankModal({ banks, onClose }: { banks: BankAccount[]; onClose: () => void }) {
  const adjustBank = useMutation(financeApi.adjustBank);
  const [accountId, setAccountId] = useState(banks[0]?.id ?? "");
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState("0.00");
  const [date, setDate] = useState(todayInput());
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const selected = banks.find((bank) => bank.id === accountId);

  async function onSave() {
    if (!accountId) {
      setError("Add a bank account first.");
      return;
    }
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Amount must be more than zero.");
      return;
    }
    if (!date) {
      setError("Choose a date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await adjustBank({
        accountId,
        direction,
        amount: value,
        date: dateInputToMillis(date),
        description: description.trim() || undefined,
      });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not adjust this balance."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Adjust Balance" onClose={onClose} saving={saving}>
      {selected ? (
        <p className="mt-1 text-sm text-slate-500">Current balance: {formatRs(selected.currentBalance)}</p>
      ) : (
        <p className="mt-3 text-sm text-slate-500">Add a bank account first.</p>
      )}
      {banks.length > 0 ? (
        <div className="mt-5 space-y-4">
          <label className="block text-sm font-medium text-slate-800">
            Bank<span className="text-rose-500">*</span>
            <Select value={accountId} onChange={(event) => setAccountId(event.target.value)} className={fieldClass}>
              {banks.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bank.bankName}
                  {bank.accountTitle ? ` · ${bank.accountTitle}` : ""}
                </option>
              ))}
            </Select>
          </label>
          <fieldset>
            <legend className="text-sm font-medium text-slate-800">
              Type<span className="text-rose-500">*</span>
            </legend>
            <div className="mt-2 flex gap-4 text-sm text-slate-700">
              <label className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  name="bank-adjust"
                  checked={direction === "in"}
                  onChange={() => setDirection("in")}
                />
                Add
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  name="bank-adjust"
                  checked={direction === "out"}
                  onChange={() => setDirection("out")}
                />
                Reduce
              </label>
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium text-slate-800">
              Amount<span className="text-rose-500">*</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="block text-sm font-medium text-slate-800">
              Date<span className="text-rose-500">*</span>
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={fieldClass} />
            </label>
          </div>
          <label className="block text-sm font-medium text-slate-800">
            Description
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional note..."
              className={fieldClass}
            />
          </label>
        </div>
      ) : null}
      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving || banks.length === 0}
          onClick={() => void onSave()}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </Modal>
  );
}

// Moves the whole unassigned bank balance into one of the user's bank accounts. It is saved
// as a bank-to-bank transfer, so both accounts' transactions show where the money went.
function AssignToBankModal({
  amount,
  banks,
  onAddBank,
  onClose,
}: {
  amount: number;
  banks: BankAccount[];
  onAddBank: () => void;
  onClose: () => void;
}) {
  const transfer = useMutation(financeApi.transfer);
  const [accountId, setAccountId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const chosen = banks.find((bank) => bank.id === accountId);

  async function onSave() {
    if (!chosen) {
      setError("Choose a bank account.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await transfer({
        kind: "bank_to_bank",
        accountId: "unassigned",
        counterAccountId: chosen.id,
        amount,
        date: Date.now(),
        description: `Assigned to ${chosen.bankName}${chosen.accountTitle ? ` (${chosen.accountTitle})` : ""}`,
      });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not assign this money to the bank."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Assign to a bank" onClose={() => !saving && onClose()} saving={saving}>
      <div className="mt-4 flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2.5 text-sm">
        <span className="text-slate-600">Unassigned bank deposits</span>
        <span className="font-semibold text-slate-900">{formatRs(amount)}</span>
      </div>
      {amount <= 0 ? (
        <p className="mt-4 text-sm text-slate-500">There is no unassigned money to move.</p>
      ) : banks.length === 0 ? (
        <div className="mt-4 text-sm text-slate-500">
          You have not added a bank account yet.{" "}
          <button type="button" onClick={onAddBank} className="font-medium text-[#1e4bb8] hover:underline">
            Add a bank
          </button>
        </div>
      ) : (
        <label className="mt-4 block text-sm">
          <span className="mb-1.5 block font-medium text-slate-700">Bank account</span>
          <SearchSelect
            ariaLabel="Bank account"
            value={accountId}
            options={banks.map((bank) => ({
              _id: bank.id,
              name: bank.accountTitle ? `${bank.bankName} · ${bank.accountTitle}` : bank.bankName,
              hint: bank.accountNumber || undefined,
            }))}
            placeholder="Select a bank..."
            searchPlaceholder="Search by bank, title or account no..."
            emptyText="No banks match."
            onChange={(id) => {
              setAccountId(id);
              setError("");
            }}
            className="h-10 w-full px-3"
          />
          {chosen ? (
            <span className="mt-2 block text-xs text-slate-500">
              {formatRs(amount)} will move into {chosen.bankName}. New balance:{" "}
              {formatRs(chosen.currentBalance + amount)}.
            </span>
          ) : null}
        </label>
      )}
      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving || amount <= 0 || !chosen}
          onClick={() => void onSave()}
          className="rounded-lg bg-[#1e4bb8] px-4 py-2 text-sm font-medium text-white hover:bg-[#183f9a] disabled:opacity-60"
        >
          {saving ? "Assigning..." : "Assign"}
        </button>
      </div>
    </Modal>
  );
}
