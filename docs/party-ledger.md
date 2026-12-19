# Party Ledger (Customer & Vendor Account Ledger) — Implementation Guide

FarooqMD Hardware · Convex + local SQLite engine

The goal is a classic **Account Ledger** screen in the style of Busy, shown in the mockup in [§6](#6-screen-design). For one party and one date range it shows:
- the opening balance,
- each transaction with its voucher number, type and counter-account,
- debit and credit amounts,
- a running Dr/Cr balance,
- narration,
- reconciliation tick and remark,
- the closing balance.

**Status: built.** Notes marked *As built* below record where the build differs from the plan.

> **Changed after build:** reconciliation (the Reco. column, remarks and the `ledgerMarks` table in §4) was removed at the owner's request, and balances read **Receivable / Payable** instead of Dr / Cr.

This guide replaces the earlier "party ledger implementation" draft. The key difference: **the ledger is calculated from records the app already keeps, not stored as a new table.** [§1](#1-approach-calculated-not-stored) explains why.

---

## 0. Decisions to confirm

Defaults were chosen so work can start. Change them here before coding.

| # | Decision | Default in this guide | Why it matters |
|---|---|---|---|
| D1 | A return refunded in **cash or bank** | Two rows: the return (reduces the balance) **plus** a refund row (adds it back), so the net balance change is zero. Only **store credit** reduces the balance. | Today every return reduces the party balance, even when cash was handed back. Finance also counts that cash as paid out, so the money is counted twice. [§3.3](#33-fix-the-existing-balance-calculations) fixes the existing balance calculations so they match the ledger. |
| D2 | Who can open ledgers | **Admin only** (like Finance). | Workers are already kept away from customer balances. |
| D3 | History of corrections | **Not kept.** Editing or deleting an invoice changes the statement, just as it already changes balances today. | Keeping history needs a stored, append-only ledger. That is a large change to sync and to every delete and edit mutation. |
| D4 | Walk-in customer | **Left out** of the customer list. | Every counter sale goes to that one party, so its ledger is noise. |

---

## 1. Approach: calculated, not stored

Everything a party ledger needs already exists, with dates, numbers and amounts:

| Record | Table | Party link |
|---|---|---|
| Sale | `invoices` | `customerId` |
| Money received from a customer | `payments` with `direction: "in"` | `partyId`, `invoiceId` |
| Sales return | `salesReturns` | `customerId` |
| Purchase bill | `purchases` | `vendorId` |
| Money paid to a vendor | `payments` with `direction: "out"` | `partyId`, `purchaseId` |
| Purchase return | `purchaseReturns` | `vendorId` |

The app already works balances out this way when it needs them: `invoices:balance`, `purchases:payables`, `vendorPayments:openBills`. A ledger is the same calculation, laid out row by row.

**Why not a `partyLedgerEntries` table**

1. **Sync would duplicate rows.** The outbox resends the *business mutation* (for example `invoices:create`) to Convex, and Convex runs it again.
   - Ledger rows created locally would never be linked to the ones Convex creates, so after the next snapshot every entry would appear twice.
   - Avoiding that needs special cleanup in `applySnapshot`, like the one already needed for `stockMovements` (`local/db.mjs`).
2. **Every delete and edit would have to change.** Today invoices, bills, payments and returns are hard-deleted or rewritten. A stored ledger would need reversal entries for each of them, written twice (Convex and local engine).
3. **Nothing to migrate.** `parties.openingBalance` is always `0`: it is set on create and no screen edits it.
4. **Calculated rows cannot drift.** They always agree with invoices, bills and balances.

The only new *stored* data is the **reconciliation tick and remark** ([§4](#4-reconciliation-storage)), because the user types them in.

---

## 2. Posting rules

There is **one sign convention for both sides**:

```
balance = Σ debit − Σ credit
balance > 0 → "Dr"    balance < 0 → "Cr"    balance = 0 → "0.00"
```

- A customer who owes the shop shows **Dr**.
- A vendor the shop owes shows **Cr**.
- Advances show naturally on the opposite side. Never clamp them to zero.

### 2.1 Customer ledger (party type `customer` or `both`)

| Source | Type | Vch/Bill No | Account | Debit | Credit | Narration |
|---|---|---|---|---|---|---|
| Opening balance (if ≠ 0) | `Opening` | — | Opening Balance | amount if > 0 | amount if < 0 | — |
| `invoices` (customer) | `Sale` | `invoice.number` | Sales | `invoice.total` | | `invoice.notes` |
| `payments` (`direction: "in"`, `partyId` = customer) | `Rcpt` | `payment.number` | [§2.3](#23-account-column) | | `payment.amount` | `payment.note`, without auto notes |
| `salesReturns` | `SlRt` | `return.number` | Sales | | `return.total` | `return.notes` |
| `salesReturns` with `refundMethod` `cash` or `transfer` (D1) | `Rfnd` | `return.number` | Cash in Hand / bank | `return.total` | | "Refund" |

### 2.2 Vendor ledger (party type `vendor` or `both`)

| Source | Type | Vch/Bill No | Account | Debit | Credit | Narration |
|---|---|---|---|---|---|---|
| Opening balance (if ≠ 0) | `Opening` | — | Opening Balance | amount if < 0 | amount if > 0 | — |
| `purchases` (vendor) | `Pur` | `purchase.number` | Purchases | | `purchase.total` | `purchase.memo` |
| `payments` (`direction: "out"`, `partyId` = vendor) | `Pymt` | `payment.number` | [§2.3](#23-account-column) | `payment.amount` | | `payment.note` (auto notes removed) plus `Ref: payment.reference` |
| `purchaseReturns` | `PRt` | `return.number` | Purchases | `return.total` | | `return.notes` |
| `purchaseReturns` with `refundMethod` `cash`, `bank` or `transfer` (D1) | `Rfnd` | `return.number` | Cash in Hand / bank | | `return.total` | "Refund received" |

**Notes**
- **Full bill, payment separate.** An invoice always posts its **full total**, and money received posts as its own rows.
  - *As built:* POS sales do **not** create `payments` rows; the money taken is kept on the invoice (`amountPaid`, `bankPaid`). Old POS rows with note `"POS sale"` are ignored, as Finance ignores them.
  - So for each invoice, `amountPaid − Σ linked payments` is posted as `Rcpt` row(s) with the invoice number ("Paid at sale"): the bank part of a split (`part: "paid-bank"`) and the cash or single-method part (`part: "paid"`). Bills get the same treatment (`Pymt`, "Paid with bill").
  - Payments on an invoice or bill follow that document's party, even if it was moved to another party after the payment.
  - "Mark as paid" is dated the day it is pressed, so that receipt appears on that date.
- **Party type `both`:** the customer and vendor ledgers are separate. Payment direction (`in` / `out`) keeps them apart, so the two sides are never netted.
- **Opening balance:** for a `both` party, use it on the customer side only. It is 0 everywhere today; the row exists for when opening balances become editable.
- **Vendor payments across several bills:** `vendorPayments:record` saves **one `payments` row per bill**, each with its own `PMT-` number. Show one ledger row per `payments` row. That is accurate, and the voucher shows which bill each part paid.
- **Auto notes** to hide from narration: `"POS sale"`, `"Invoice payment"`, `"Invoice payment (cash)"`, `"Invoice payment (bank)"`, `"Paid with purchase order"`, `"Dues payment"`. Keep one shared list of these.
- **Old returns with no refund method** (`refundMethod` undefined): treat them as `credit`, so their effect on balances does not change.

### 2.3 Account column

The counter-account for payments and refunds:

| Method | Account label |
|---|---|
| `cash` | `Cash in Hand` |
| `bank` / `transfer` | The bank account it matches, chosen with **the same name-matching Finance uses**: `bankName` equals one account's `bankName` or `accountTitle`. Show it as `bankName – accountTitle`. |
| `bank` / `transfer`, no single match | `Bank (unassigned)` |

Reuse the matching helper from `backend/convex/finance.ts` and `local/engine/finance.mjs`. If it is private, export it rather than copying it. That way the ledger and Finance always name the same account.

There is **no "Cheques in Hand"**. The app has no cheque method, and Cleared / Not cleared is only a label. Don't invent one.

### 2.4 Ordering (deterministic)

Sort ascending by:
1. `date`
2. `_creationTime`
3. type rank: `Opening` → `Sale`/`Pur` → `Rcpt`/`Pymt` → `SlRt`/`PRt` → `Rfnd`
4. id

Rule 2 keeps an invoice before the payment saved with it. Rules 3 and 4 make running balances identical on every computer and in the cloud. A return and its refund row share a creation time, so the type rank keeps `SlRt` before `Rfnd`.

### 2.5 Date range

The client sends `from` = start of the From day and `to` = start of the day **after** To, both in local time. This is the same way the Dashboard builds `todayStart` and `todayEnd`.
- Rows with `date < from` are summed into the **opening balance**.
- Rows with `from ≤ date < to` are listed.
- Rows after the range are ignored.

---

## 3. Backend

### 3.1 Query: `partyLedger:statement`

**Convex:** `backend/convex/partyLedger.ts`
**Local engine:** `local/engine/partyLedger.mjs`, registered in `local/engine.mjs`'s `features` list.

```ts
args: {
  partyId: v.id("parties"),
  side: v.union(v.literal("customer"), v.literal("vendor")),
  from: v.number(),   // inclusive
  to: v.number(),     // exclusive
}

returns: {
  party: { id, name, code, type, address },
  side,
  from, to,
  openingBalance: number,            // signed, Dr positive
  rows: Array<{
    key: string,                     // `${sourceType}:${sourceId}` or `${sourceType}:${sourceId}:refund`
    date: number,
    type: "Opening" | "Sale" | "Rcpt" | "SlRt" | "Pur" | "Pymt" | "PRt" | "Rfnd",
    voucher: string,
    sourceType: "invoice" | "payment" | "salesReturn" | "purchase" | "purchaseReturn" | "opening",
    sourceId: string,
    account: string,
    debit: number,
    credit: number,
    balance: number,                 // signed running balance after this row
    narration: string,
    reconciled: boolean,
    remark: string,
  }>,
  totals: { debit: number, credit: number },   // rows in range only
  closingBalance: number,
}
```

**Steps**
1. Load the party. Refuse a missing party, a party whose type does not fit `side`, or the walk-in customer (D4).
2. Load that party's records using the existing indexes:
   - `invoices.by_customer`, `payments.by_party`, `salesReturns.by_customer`,
   - `purchases.by_vendor`, `purchaseReturns.by_vendor`.
   - Filter payments by `direction` for the side.
3. Build the rows with the rules in [§2](#2-posting-rules), then sort them ([§2.4](#24-ordering-deterministic)).
4. Walk the sorted rows:
   - before `from`, add each one into `openingBalance`;
   - inside the range, add it to `rows` with its running `balance`;
   - after the range, stop.
5. Attach the reconciliation tick and remark from `ledgerMarks` by `key` ([§4](#4-reconciliation-storage)).
6. Round every money value to 2 decimals, the same way the rest of the app does. Amounts are rupees, not paisa.

Put steps 3–4 in a **pure function** that takes plain arrays, for example `buildStatement({ party, invoices, payments, ... }, args)`. Then the Convex and local versions differ only in how they load data, and the check script ([§8](#8-verification)) can call the same logic.

### 3.2 Query: `partyLedger:parties`

This feeds the party picker. It returns `{ id, name, code, type, balance }` for active and inactive parties on the requested side, without the walk-in customer.
- `balance` is the full-history closing balance.
- The picker shows it as a hint, for example `Rs 138,303.00 Dr`.

### 3.3 Fix the existing balance calculations

The existing balances use `openingBalance + Σ(total − amountPaid) − Σ returns.total`. With D1, the returns part becomes:

```
− Σ returns.total  +  Σ returns.total where refundMethod ∈ refunded-methods
```

That is, **only store-credit returns reduce the balance.** Move this into one shared helper per side, and use it in:

| Convex | Local engine |
|---|---|
| `invoices.ts` → `balance` | `local/engine/invoices.mjs` |
| `salesReturns.ts` → `customerBalance` | `local/engine/salesReturns.mjs` |
| `purchases.ts` → `payables` | `local/engine/purchases.mjs` |
| `vendorPayments.ts` → `openBills` balance | `local/engine/vendorPayments.mjs` |

After this change, a party's ledger **closing balance for all dates** must equal these balances exactly. [§8](#8-verification) checks it.

> If D1 is overturned, meaning every return keeps reducing the balance, drop the `Rfnd` rows and skip this section. The ledger will still match the existing balances.

---

## 4. Reconciliation storage

The ledger is calculated, so the Reco. tick and remark need a small table of their own. Keeping them apart from the source records means they can never change an amount.

### 4.1 Schema (`backend/convex/schema.ts`)

```ts
ledgerMarks: doc({
  partyId: v.id("parties"),
  side: v.union(v.literal("customer"), v.literal("vendor")),
  sourceType: v.string(),      // "invoice" | "payment" | "salesReturn" | "purchase" | "purchaseReturn"
  sourceId: v.string(),        // id of the source record
  part: v.string(), // *As built:* "" for the document, "paid"/"paid-bank" for money taken with it, "refund" for a return's Rfnd row
  reconciled: v.boolean(),
  remark: v.optional(v.string()),
}).index("by_party", ["partyId"]).index("by_source", ["sourceType", "sourceId"]),
```

### 4.2 Mutation: `partyLedger:setMark`

- **Args:** `{ partyId, side, sourceType, sourceId, part, reconciled, remark }`.
- **Upsert:** find the mark by `by_source` plus `part` and `side`, then patch it or insert it. Return the mark id.
- **Remark:** trim it and cap it at 200 characters.
- **Local engine:**
  - Do the same upsert with `insert` / `patch` from `db.mjs`.
  - Then `enqueue("partyLedger:setMark", args, markLocalId)`, following the pattern in `local/engine/parties.mjs`.
  - If the source record is still a `loc_` id, the outbox already waits until it has synced. `translate` maps it, and rows that still contain `loc_` are skipped until then.

### 4.3 Register the table for sync

Add `ledgerMarks` to:
- `backend/convex/schema.ts`,
- the `tables` array **and** the `tableName` union in `backend/convex/sync.ts`,
- the `tables` array in `local/db.mjs`,
- the foreign-key map in `local/db.mjs` (next to `stockMovements: ["productId", "sourceId"]`) as `ledgerMarks: ["partyId", "sourceId"]`, so snapshot ids are mapped back to local ids.

Conflicts use the existing last-write-wins rule (`sync:revision` / `sync:stamp`). That is fine for a tick and a remark.

Orphaned marks, left behind when a source record is deleted, are harmless because the query ignores them. Optionally, delete them in the source's `remove` mutation.

---

## 5. Permissions (D2)

| Layer | Change |
|---|---|
| `dashboard/src/nav.ts` | Add a **Ledgers** group (admin only) with **Customer Ledger** `/ledgers/customers` and **Vendor Ledger** `/ledgers/vendors`. Add both to `pages`. Do **not** add them to `workerPaths`. |
| `dashboard/src/App.tsx` | Route both paths to one `PartyLedgerPage` with a `side` prop. |
| `local/server.mjs` | Extend the admin-only check to `partyLedger:`, next to `users:` and `finance:`. |
| Convex (cloud mode) | Convex functions have **no role check today**, and Finance doesn't either. Leave this as it is and list it as a known gap. It is not a ledger-specific fix. |

Also add a **View ledger** item to the row ⋯ menu and to the details dialog on the **Parties** page, admin only. It opens `/ledgers/customers?party=<id>` or `/ledgers/vendors?party=<id>`. For a `both` party, show both.

---

## 6. Screen design

Reference: Busy 21 "Account Ledger". Use the app's existing Tailwind look (cards, `SlideTable`, `SearchSelect`) rather than copying Busy's colours. Keep Busy's **layout and density**.

```
┌─ Customer Ledger ─────────────────────────────────────────────────────────────────────┐
│ Party [ M D H-W (Liaqtabad) ▾ ]   From [01-12-2025]  To [26-09-2026]                  │
│ [Search vch  F3]   [This month][Last month][This FY][All]     [Refresh R][Print P][Export E] │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ Account: M D H-W [LIAQTABAD]                              From 1-12-2025 to 26-9-2026 │
│                                                        Opening Bal. = Rs 183,735.00 Dr │
├──────────┬──────┬────────────┬──────────────────┬──────────┬──────────┬──────────────┬─────┬──────────────┤
│ Date     │ Type │ Vch/Bill No│ Account          │ Debit    │ Credit   │ Balance      │Reco.│ Reco. Remark │
├──────────┼──────┼────────────┼──────────────────┼──────────┼──────────┼──────────────┼─────┼──────────────┤
│07-09-2026│ Sale │ INV-0456   │ Sales            │ 86,300.00│          │123,860.00 Dr │ No  │              │
│07-09-2026│ Rcpt │ PMT-0211   │ Cash in Hand     │          │ 40,000.00│ 83,860.00 Dr │ No  │              │
│08-09-2026│ Sale │ INV-0461   │ Sales            │  1,460.00│          │ 85,320.00 Dr │ No  │              │
│          │      │            │  Balance kia     │          │          │              │     │              │
│21-09-2026│ SlRt │ SR-0031    │ Sales            │          │  1,800.00│261,303.00 Dr │ No  │              │
├──────────┴──────┴────────────┴──────────────────┼──────────┼──────────┼──────────────┼─────┴──────────────┤
│ Totals                                          │xxx,xxx.xx│xxx,xxx.xx│ Closing      │                    │
│                                                 │          │          │138,303.00 Dr │                    │
└─────────────────────────────────────────────────┴──────────┴──────────┴──────────────┴────────────────────┘
 Cards above the table: Opening balance · Total debit · Total credit · Closing balance
```

**Header and controls**
- **Party:** a `SearchSelect` that searches name, code and phone, and shows the balance as a hint. It is pre-filled from `?party=`.
- **Dates:** From and To default to the **first day of the current month** through **today**.
  - Quick ranges: This month, Last month, This financial year (1 July – 30 June), All.
  - Store the party and dates in the URL query string, so refresh and Back keep them.
- **Statement heading:** "Account: NAME [CODE / address]" and "From … to …" on the left and right, then "Opening Bal. = Rs X Dr/Cr", as in Busy.
- **Summary cards:** Opening balance, Total debit, Total credit, Closing balance (Dr/Cr).

**Table**
- **Columns:** exactly Busy's — Date · Type · Vch/Bill No · Account · Debit (Rs.) · Credit (Rs.) · Balance (Rs.) · Reco. · Reconciliation Remark.
- **Formatting:**
  - Money columns are right-aligned with tabular figures and two decimals: `86,300.00`.
  - Use `formatMoney` without the `Rs.` prefix inside cells; the header carries `(Rs.)`.
  - Leave a cell empty instead of showing `0.00`.
  - Balance shows `123,860.00 Dr` or `… Cr`. Zero shows `0.00` with no suffix.
- **Narration:** shown as extra indented line(s) under the row, in the Account column, in a muted colour.
  - Multi-line notes wrap, like "G 1 = gld clear 30 pcs…" in the reference.
  - A **Show narration** toggle (on by default) hides them for a compact view.
- **Highlights:**
  - Dates and voucher numbers in the brand blue.
  - The selected row has a solid highlight bar.
  - `Sale`/`Pur` rows are normal weight; `Rcpt`/`Pymt` amounts may use a subtle green or red tint. Keep it subtle.
- **Long vouchers:** truncate with an ellipsis, with the full text in a `title` tooltip.
- **Sticky parts:** the table header stays fixed while scrolling; a totals footer stays at the bottom.
- **Empty states:**
  - No party: "Choose a customer to see their ledger."
  - No rows: "No transactions in this period", with the opening and closing balances still shown.

**Interaction**
- **Keyboard:** ↑/↓ moves the selected row; **Enter** opens its voucher.
- **Shortcuts:** `F3` focuses voucher search, `R` refreshes, `P` prints, `E` exports. They are ignored while typing in an input.
- **Voucher search:** filters the *visible* rows by voucher or narration. The running balance still comes from the full statement, so filtered rows keep their true balances.
- **Clicking a voucher** opens a read-only detail popup:
  - invoices and bills show their lines (from `invoices:get` and `purchases:get`);
  - payments show method, bank, reference and bill;
  - returns show their lines from the return's row in the existing list data.
- **Reco. cell:** a Yes/No toggle that calls `setMark`.
- **Remark cell:** edited inline. Enter saves and Esc cancels. Show a small saving or error state.
- **Phones:** the table becomes cards: date and type, voucher, account, the amount as `+`/`−` Dr/Cr, then the balance.

---

## 7. Print and export

- **Print:** an A4 statement in the same print layout as the A4 invoice:
  - shop name;
  - "Account Ledger";
  - party name, code and address;
  - side and period;
  - opening balance, the table with narration, totals, closing balance;
  - "Printed on <date time>".
  - Repeat the table header on every page (`thead { display: table-header-group }`).
  - **Save as PDF** comes from the browser's print dialog, so no PDF library is needed.
- **Export:** a CSV file that opens in Excel.
  - Write it with a UTF-8 BOM and the same columns, plus an Opening row and a Closing row.
  - Name the file `ledger-<party code>-<from>-<to>.csv`.
  - There is no Excel library in the project and none is needed.
- Print and export **must use the rows returned by `partyLedger:statement`**. Never recalculate balances in the page.

---

## 8. Verification

There is no test framework in the repo. Add `scripts/check-ledger.mjs`. It sets `SHOP_SQLITE` to a **copy** of a real `shop.sqlite`, imports the local engine, and for every party and side:
1. builds the statement over **All dates** and checks that `opening + Σdebit − Σcredit = closing`;
2. checks that `closing` equals the balance from the [§3.3](#33-fix-the-existing-balance-calculations) helpers;
3. checks that the statement for a split range (A–B, then B–C) gives the same closing balance as A–C, and that the second range's opening equals the first range's closing;
4. checks that Σ `payments` for each invoice equals `invoice.amountPaid`, and reports any invoice that doesn't. A mismatch would mean old data has payments with no row.

Run it before and after every change to posting or balance logic. Also check by hand:

- **Invoices:**
  - unpaid invoice;
  - fully paid;
  - partly paid;
  - split cash and bank;
  - Mark as paid later.
- **POS:** walk-in sale (not in the ledger) and named-customer sale.
- **Sales returns:**
  - store credit: the balance goes down;
  - cash refund: two rows, net zero;
  - transfer refund: two rows, and the account shows the bank.
- **Purchases:**
  - purchase with payment at order;
  - Pay Dues across three bills, giving three `Pymt` rows;
  - Make Payment;
  - purchase return with and without stock deduction, and with credit or a cash refund.
- **Party type `both`:** separate customer and vendor ledgers.
- **Edits and deletes:** editing or deleting an invoice or payment changes the statement immediately, offline and online.
- **Date boundaries:** rows exactly on From and To, several rows on one day, an empty range, a range that starts after all activity.
- **Reconciliation:**
  - tick and remark offline, restart the app, then go online;
  - the mark syncs and shows in cloud mode;
  - balances are unchanged.
- **Access:** a worker cannot open `/ledgers/*`, and `partyLedger:*` returns 403 from the local server.
- **Print and CSV:** the totals match the screen exactly.

---

## 9. Build order

1. **Calculation:** the pure `buildStatement`, Convex `partyLedger:statement` and `partyLedger:parties`, and the local-engine mirror. Write `scripts/check-ledger.mjs` and make it pass.
2. **Balance fix (D1):** the shared balance helpers in all four Convex files and their local mirrors. Rerun the check.
3. **Screen:** nav, route, `PartyLedgerPage`, party picker, dates, table, narration, totals, keyboard, and View ledger from Parties.
4. **Reconciliation:** the `ledgerMarks` schema, sync registration, `setMark` (Convex and local), and the Reco. and remark cells.
5. **Output:** print layout and CSV export.
6. **Release:** back up `data/shop.sqlite`, deploy Convex, run the check script on a copy of the shop data, then build the installer.

Steps 1–3 deliver a working ledger with no schema change. Step 4 is the only one that touches sync.

---

## 10. Files touched

| Area | Files |
|---|---|
| New | `backend/convex/partyLedger.ts`, `local/engine/partyLedger.mjs`, `dashboard/src/pages/ledgers/PartyLedgerPage.tsx` (plus small pieces such as `LedgerTable`, `LedgerPrint`, `ledgerCsv.ts`), `scripts/check-ledger.mjs` |
| Changed | `backend/convex/schema.ts`, `backend/convex/sync.ts`, `local/db.mjs`, `local/engine.mjs`, `local/server.mjs`, `dashboard/src/nav.ts`, `dashboard/src/App.tsx`, `dashboard/src/pages/PartiesPage.tsx` |
| Balance fix (D1) | `backend/convex/{invoices,salesReturns,purchases,vendorPayments}.ts` and `local/engine/{invoices,salesReturns,purchases,vendorPayments}.mjs` |
| Shared helper | Export the bank-name matching from `backend/convex/finance.ts` and `local/engine/finance.mjs` |
| Docs | Add a "Party Ledger" section to `README.md` and remove the matching item from its known-limitations list |
