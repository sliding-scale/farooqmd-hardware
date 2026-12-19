# FarooqMD Hardware — Stock & Shop Management

A point-of-sale and back-office system for a hardware shop. It covers products and stock, sales invoices and a counter POS, purchases and vendor payments, returns, expenses, and cash and bank balances. It has two user roles: **admin** and **worker**.

The shop computer runs the app **offline-first**. Every action is saved at once to a local SQLite database, then synced in the background to a **Convex** cloud database. The same dashboard can also be hosted on the web (for example on Vercel), where it talks to Convex directly.

All amounts are in Pakistani Rupees (`Rs.`).

---

## Contents

- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Getting started (development)](#getting-started-development)
- [Environment variables](#environment-variables)
- [Building the Windows installer](#building-the-windows-installer)
- [Installing and running on a shop computer](#installing-and-running-on-a-shop-computer)
- [Users, roles and sign-in](#users-roles-and-sign-in)
- [Features](#features)
  - [App shell and navigation](#app-shell-and-navigation)
  - [Dashboard](#dashboard)
  - [Parties (customers and vendors)](#parties-customers-and-vendors)
  - [Products](#products)
  - [Sales](#sales)
  - [Purchases](#purchases)
  - [Expenses](#expenses)
  - [Ledgers (customer and vendor accounts)](#ledgers-customer-and-vendor-accounts)
  - [Finance (cash and banks)](#finance-cash-and-banks)
  - [Administration](#administration)
- [Business rules](#business-rules)
- [Offline sync](#offline-sync)
- [Data model](#data-model)
- [Local server API](#local-server-api)
- [Not built yet / known limitations](#not-built-yet--known-limitations)

---

## Architecture

```
┌──────────────────────────── Shop computer ────────────────────────────┐
│                                                                        │
│  Chrome (app window)  ──HTTP──►  Local server (Node, port 47180)       │
│  React dashboard                 ├─ serves the built dashboard         │
│                                  ├─ /query, /mutation → local engine   │
│                                  ├─ SQLite: data/shop.sqlite           │
│                                  └─ outbox ──sync every 4 s──┐         │
└──────────────────────────────────────────────────────────────┼─────────┘
                                                               ▼
                                                      Convex cloud backend
                                                               ▲
                     Hosted dashboard (e.g. Vercel) ───────────┘
```

| Part | Tech | Purpose |
|---|---|---|
| `dashboard/` | React 19, React Router 7, Vite 8, Tailwind CSS 4, lucide-react, PWA | The user interface |
| `local/` | Node 22+ (`node:sqlite`), bcryptjs, Convex HTTP client | Offline local server, SQLite store, sync worker, desktop launcher |
| `backend/` | Convex | Cloud database and functions; the source of truth shared by every computer |
| `scripts/` | Node, esbuild, postject, rcedit, IExpress | Packages everything into one Windows `.exe` and a setup program |
| `installer/` | Batch scripts / Inno Setup script | Install and uninstall on a shop computer |

The local engine (`local/engine/*.mjs`) mirrors the Convex functions (`backend/convex/*.ts`) one for one. The same query and mutation names (for example `invoices:create`) work offline against SQLite and online against Convex.

**Which mode the dashboard uses**
- On `localhost` / `127.0.0.1` (the shop computer and development), it uses the **local server**.
- On any other host, with `VITE_CONVEX_URL` set, it runs in **cloud mode** and calls Convex directly.

---

## Repository layout

```
backend/convex/        Convex schema and functions (one file per feature)
  schema.ts            All tables
  sync.ts              snapshot / revision / stamp used by the sync worker
  login.ts             Sign-in and user create/update actions (bcrypt)
dashboard/src/
  App.tsx              Routes and role guard
  nav.ts               Sidebar, page titles, breadcrumbs, worker-allowed pages
  components/          Shared controls (Select, SearchSelect, ProductPicker, BankSelect, …)
  components/layout/   AppShell, Sidebar, Breadcrumbs, GlobalSearch
  lib/                 auth, local/cloud API client, money formatting
  pages/               One folder per section (sales, purchases, products, expenses, finance, parties)
local/
  server.mjs           HTTP server, auth endpoints, app launcher, install-sync mode
  db.mjs               SQLite tables, outbox, local/Convex id mapping
  sync.mjs             Online check, push outbox, pull snapshot
  auth.mjs             Local sessions, password hashing, first admin
  desktop.mjs          Opens the Chrome app window, sets default zoom, popups
  paths.mjs            Where data lives (dev vs packaged, Windows vs Mac)
  engine/              Offline versions of every backend function
scripts/
  build-release.mjs    Builds the .exe and the Setup installer (and the Mac zip unless --windows)
  build-mac.mjs        Mac app bundle / zip
  make-icon.mjs        Generates app icons
  start-shop.ps1       Development-style launcher (vite preview + local server)
installer/             install.cmd, uninstall.cmd, hardware-shop.iss (Inno Setup)
```

---

## Getting started (development)

**Requirements:** Node.js 22 or newer (the local server uses the built-in `node:sqlite`), npm, and a Convex account.

```bash
# 1. Install dependencies
npm install
npm install --prefix backend
npm install --prefix dashboard
npm install --prefix local

# 2. Start Convex (first run creates/links a deployment and prints its URL)
npm run dev:backend

# 3. Put that URL in dashboard/.env.local (see below)

# 4. Run backend + dashboard together
npm run dev                 # Convex dev + Vite on http://localhost:5173

# 5. In another terminal, start the local shop server (port 4180 in dev)
node local/server.mjs
```

Open http://localhost:5173 and sign in (see [Users, roles and sign-in](#users-roles-and-sign-in)).

In development the SQLite file is `data/shop.sqlite` in the repo. `data/`, `release/` and `scripts/logs/` are git-ignored.

### npm scripts

| Where | Script | Does |
|---|---|---|
| root | `npm run dev` | Runs Convex dev and the Vite dashboard together |
| root | `npm run dev:backend` / `dev:dashboard` | Runs one of them |
| root | `npm run package-app` | `node scripts/build-release.mjs` (Windows + Mac) |
| backend | `npm run dev` / `codegen` | `convex dev` / `convex codegen` |
| dashboard | `npm run build` | Type-checks and builds to `dashboard/dist` |
| dashboard | `npm run lint` | `oxlint` |
| dashboard | `npm run preview` | Serves the built dashboard |

---

## Environment variables

`dashboard/.env.local` (copy from `dashboard/.env.example`):

| Variable | Used by | Meaning |
|---|---|---|
| `VITE_CONVEX_URL` | dashboard, sync worker, build script | Your Convex deployment URL. The hosted site uses it for cloud mode. The local sync worker and the release build read it from this file. |
| `VITE_LOCAL_API` | dashboard (dev only) | Local server address. Default `http://127.0.0.1:4180`. |

Local server overrides (optional):

| Variable | Meaning |
|---|---|
| `SHOP_CONVEX_URL` | Convex URL. The packaged `.exe` has it built in. |
| `SHOP_ROOT` | App folder (the `data/` folder goes inside it) |
| `SHOP_SQLITE` | Full path to the SQLite file |

For a hosted deployment (Vercel), set `VITE_CONVEX_URL` as an environment variable. `dashboard/vercel.json` already rewrites every path to `index.html` so routing works.

---

## Building the Windows installer

```bash
node scripts/build-release.mjs --windows
```

Steps:
1. Builds the dashboard (`npm run build`).
2. Bundles `local/server.mjs` with esbuild. The whole built dashboard and the Convex URL are embedded in the bundle.
3. Makes a Node **Single Executable Application**, sets the icon and version info (rcedit), and hides the console window.
4. **Self-test:** runs the new exe with `--install-sync` in a temp folder. It checks that the downloaded user, product and invoice counts match Convex. The build fails if they do not.
5. Packs `FarooqMD Hardware Setup.exe` with Windows IExpress.

Output is in `release/`: `FarooqMD Hardware.exe` and `FarooqMD Hardware Setup.exe`.

- With no flag, the script also builds `FarooqMD Hardware Mac.zip`.
- `--installer-only` repacks the Setup from an existing exe.
- `installer/hardware-shop.iss` is an Inno Setup alternative to the IExpress package.

---

## Installing and running on a shop computer

**Install** (`FarooqMD Hardware Setup.exe` → `installer/install.cmd`):
- Copies the app to `%LOCALAPPDATA%\FarooqMD Hardware\`.
- Creates Desktop and Start-menu shortcuts and an "Apps & features" uninstall entry. No admin rights are needed.
- Runs `FarooqMD Hardware.exe --install-sync`, which downloads all shop data from Convex into `data\shop.sqlite` and writes a `data\ready` marker.
- If the download fails, it shows a message to check the internet connection and run Setup again. Details are in `data\install-sync.log`.

**Run:** the shortcut starts the local server on `127.0.0.1:47180` and opens the shop in a **Google Chrome app window** with its own profile and 80% default zoom.
- Chrome is required; the app asks for it if it is missing.
- Closing the window stops the server.
- Opening the shortcut again while the app is running just opens another window.

**Uninstall:** removes the program, shortcuts and registry entry. **The shop data folder is kept.**

**Mac:** data lives in `~/Library/Application Support/FarooqMD Hardware`.

`scripts/start-shop.ps1` is another launcher for running from the source folder. It builds if needed, starts `vite preview` on 4173 and the local server on 4180, then opens the browser. Logs go to `scripts/logs/`.

---

## Users, roles and sign-in

- Sign in with **email and password**. Passwords are hashed with bcrypt and must be at least 8 characters.
- Local sessions last **30 days** and survive reloads.
- **First run:** if there is no admin, one is created automatically:
  - Email `admin@gmail.com`, password `@Admin123`.
  - **Change this password right after the first sign-in** (Administration → Edit user).
- The shop always has **exactly one admin**. Everyone else is a **worker**.

| | Admin | Worker |
|---|---|---|
| Lands on | Dashboard | POS |
| Dashboard | Full (sales, invoices, purchases, stock value, profit, recent invoices) | Today's purchases and low stock only |
| Parties, Products, Adjustments, Categories, Brands | ✔ | ✔ |
| Cost prices, stock value, customer balances / previous due | ✔ | hidden |
| Create Invoice, POS, Sales Returns | ✔ | ✔ |
| All Invoices list | ✔ | ✘ |
| Create Purchase Order, Pay dues, Make Payment, Purchase Returns | ✔ | ✔ |
| All Purchase Orders, Vendor Transactions | ✔ | ✘ |
| Expenses and expense categories | ✔ | ✔ |
| Customer and vendor ledgers | ✔ | ✔ |
| Finance | ✔ | ✘ (also blocked by the server) |
| Administration (users) | ✔ | ✘ (also blocked by the server) |
| Invoices in global search | ✔ | ✘ |

A worker who opens a page they are not allowed is sent to POS.

---

## Features

### App shell and navigation

- **Sidebar:**
  - Sections: Dashboard, Parties, Products, Sales, Purchases, Expenses, Ledgers, Finance, Administration.
  - Groups expand and collapse, and the current page is highlighted.
  - It collapses to an icon rail with flyout menus.
  - On phones it slides over the page; Esc or tapping outside closes it.
- **Top bar:** clickable breadcrumbs, the signed-in user, Log out, and an **Online / Offline** indicator. An amber banner appears if the local database cannot be reached.
- **Global search:**
  - Searches parties (name, code, phone), products (name, SKU, location) and invoices (number, customer; admins only).
  - Results are grouped, with "Show more".
- **Searchable dropdowns everywhere:**
  - Multi-word matching. ↑/↓ to move, Enter to pick, Esc to close.
  - Typing a letter on a closed dropdown opens it filtered.
- **Wide tables** have left/right scroll buttons and position dots.
- **Installable as a PWA** when hosted. Static files are cached.

### Dashboard

- **Admin cards:**
  - Today's sales (with invoice count).
  - Invoices today (with unpaid count).
  - Today's purchases (with bill count).
  - **Stock value** (qty × cost price) with low-stock count.
  - **This month's profit** with % change against last month.
- **Profit** = sales − cost of goods sold (average cost at the time of sale) − (returns − cost of returned goods) − expenses.
- **Recent invoices:** the last 5, with Paid / Partial / Unpaid badges.
- **Low stock panel:** products at or below their reorder level, with a level bar.
- **Shortcuts:** New purchase, POS, Create invoice.

### Parties (customers and vendors)

- A party is a **Customer**, **Vendor** or **Both**. It has a name, phone, billing address, opening balance and an active/inactive flag. A code is assigned automatically.
- Search by name, code or phone. Filter by type and status.
- View details, edit, delete (with confirmation).
- A built-in **Walk-in customer** is created automatically for counter sales and cannot be deleted.
- Parties can also be added on the spot from the invoice form ("+").
- **View ledger**: from the row ⋯ menu or the details dialog. A party that is both customer and vendor has two ledgers.

### Products

**All Products**
- Summary cards: total items, total stock, stock value (admin). They follow the active filters.
- Search by name, SKU or location. Filter by category, brand, or **Low stock**.
- Columns: name, SKU, location, category, brand, cost (admin), sale price, stock, with a **Low** badge.
- **Add product** (2 steps):
  - Basic info: name, product code (SKU auto-suggested as `P0001`, `P0002`, …), initial quantity, low-stock alert level, category, brand, unit (Piece / Box / Kg / Meter) and pack size.
  - Pricing: cost price and sale price.
  - Categories and brands can be added inline.
- **Edit product:** all fields, plus **Add stock** to increase quantity on hand. SKUs must be unique (case-insensitive).
- **Delete:** blocked if the product appears on a sale, purchase or stock adjustment.
- **Product images:** stored locally and uploaded to Convex storage when syncing. Shown on POS tiles.
- **CSV import:**
  - Download a template. Columns: `name, sku, location, category, brand, costPrice, salePrice, qty, reorderLevel`. Common alternative headers are accepted, and numbers may include `Rs` and commas.
  - A matching SKU **updates** that product; a new SKU **creates** one. Unknown categories and brands are created.
  - A preview shows rows ready and errors; the result shows added, updated and failed rows.
  - Up to 500 rows per import. Quantity changes are logged as stock movements.

**Stock Adjustments**
- Record stock **in** or **out** for a reason: Damage, Stock count, Expiry, Return, Loss, Found stock, Other.
  - Each adjustment has a date, an optional reference number and notes, and up to 100 products.
  - Each line shows current stock → new stock live. Stock cannot go below zero.
- Numbered `ADJ-0001`, …
- Cards: adjustments today, increased today, decreased today.
- Filters: product, in/out, reason, date range. 8 per page.
- **View** shows each line's quantity before and after.
- **Delete** reverses the stock change, unless that stock has since been used.
- **Reset all stock:** sets every product to zero as one adjustment. Deleting that adjustment restores the quantities.

**Categories and Brands:** add, edit and delete (name and description). Names are unique. A category in use cannot be deleted.

### Sales

**Create / Edit Invoice**
- **Price list:**
  - **Retail** uses the sale price.
  - **Wholesale** uses the cost price.
  - Switching re-prices every line.
- **Header:**
  - Customer (vendors are hidden; includes Walk-in), with "+" to add a party.
  - Billing address (fills in from the customer).
  - Date and invoice number: auto `INV-0001`, editable, must be unique.
- **Lines:**
  - Product, description, quantity, rate (filled in automatically), per-line discount (Rs), amount. Up to 100 lines; each product once.
  - Add line, Clear all, or create a new product inline.
  - Stock is checked: you cannot sell more than is on hand.
- **Totals:**
  - Other charges, and an order discount in **Rs or %**.
  - **Previous due** for named customers (admin).
  - Paid amount and remaining balance ("Account settled" / "Still due").
- **Payment methods:**
  - Cash, Bank Transfer, Account Transfer.
  - **Split** (cash + an amount into a chosen bank account).
- **Invoice message** (default "Thank you for your business!") and statement message.
- **Save & Print** prints an A4 invoice. **Save** returns to the list (or POS for workers).
- When editing, paid amounts are locked. An invoice cannot be cut below what has already been paid.

**POS (counter sale)**
- A live clock.
- **Product grid:**
  - Search by name or SKU, a Retail/Wholesale toggle, and category chips.
  - Only active, in-stock products are shown, as tiles with image, SKU, stock and price.
- **Cart:**
  - −/+ buttons or a typed quantity; editable price per line; remove item.
  - Remarks, other charges, subtotal and total.
- **Payment:**
  - Customer (Walk-in by default) and billing address.
  - Method: Cash, Bank Transfer, Account Transfer, Split, or a specific bank account.
  - **Cash received**, with live **Change due** or **Balance due**. A short payment is saved as unpaid / partial.
- **Save & Print** prints an **80 mm thermal receipt**, sized to the receipt so roll printers don't feed a full page. **Save** and **Clear cart** are also available.

**All Invoices** (admin)
- One list of invoices, customer payments and returns.
- Cards: invoices, sales, payments, returns, items sold.
- Search by number, customer or items. Filter by type, Paid/Unpaid, and date range.
- Badges: POS / Invoice, Retail / Wholesale, "Unpaid · amount due".
- **Row actions:**
  - **Mark as paid:** cash, bank or a specific account; records a payment `PMT-####`.
  - **View:** the lines.
  - **Edit:** invoices only.
  - **Delete:**
    - An invoice puts its stock back. It cannot be deleted if it has a sales return.
    - A payment makes the invoice unpaid again.
    - A return takes the returned items out of stock again.

**Sales Returns**
- **New return:**
  - Choose **by customer** or **by bill number**.
  - Date and refund method: **Cash refund**, **Account transfer** (pick the bank refunded from), or **Store credit**. Notes.
  - Only products that customer bought, or that are on that bill, can be returned, up to the quantity still returnable.
  - Each line needs a reason: Damaged, Wrong item, Changed mind, Other.
  - The rate is filled in automatically. Up to 100 lines.
  - A balance panel shows current balance → after return (admin).
- Saving puts the items back into stock. Numbered `SR-0001`, …
- **List:** date-range filter. View details; Delete (takes the items back out of stock, if there is enough).

### Purchases

**Create / Edit Purchase Order**
- **Header:**
  - Vendor (fills in the billing address) and purchase date.
  - Bill number: auto `PO-0001`, editable, unique.
- **Lines:** product (cost price filled in), description, quantity, cost. Add line, clear all, or create a product inline.
- Message to supplier and an internal memo.
- **Side panel:**
  - The vendor's current **payables**, the order total, and a Pending / Received toggle.
  - Payment method (Cash / Bank Transfer / Account Transfer, with "Paid from bank").
  - Amount paid now and remaining.
- **On save:**
  - The products are **added to stock** and each product's **weighted average cost** is updated.
  - Any payment is recorded as a cleared vendor payment `PMT-####`.
- **Editing** reverses the old stock receipt and applies the new one. This is blocked if that stock has already been sold.
- **Delete** removes the stock and the linked payments. It is blocked if a purchase return refers to the bill.

**Pay Dues** (tab on the purchase page)
- Choose a vendor; their **unpaid bills** are listed oldest first.
- Optionally **add more products to an existing bill**. They go into stock immediately.
- Enter an amount (or **Pay full amount**). It is applied to the **oldest bills first**.
- Date, method, bank, note.

**Make Payment** (`/purchases/payments`)
- Vendor, with balance before and after (opening balance + unpaid bills − returns).
- Date, method, reference number, amount, bank, memo.
- Status **Cleared / Not cleared**.
- A bill table with checkboxes and per-bill amounts. A typed total is spread across bills oldest first. You cannot pay more than a bill's open amount.

**All Purchase Orders** (admin)
- Search by bill number or vendor.
- Filter by order status (Pending / Received), payment status (Paid / Partial / Unpaid) and date range.
- View lines, edit, delete.

**Vendor Transactions** (admin)
- Cards: pending this month, due today, cleared this month.
- Search by vendor, reference, bill number or payment number.
- Filter by vendor, method, cleared status, and date range.
- **Mark cleared / not cleared**.
- **Delete** a payment; the bill becomes unpaid again for that amount.

**Purchase Returns**
- **New return:**
  - Vendor, date, refund method: **Credit to account**, Cash, Bank, Account transfer (pick the bank refunded into).
  - Lines: product, quantity, rate (cost price), and reason (Damaged, Wrong item, Defective, Other).
  - A per-line **Deduct from stock** checkbox.
- Shows the vendor's payable → after return. Numbered `PR-0001`, …
- **List:** search and date filter. **Delete** reverses the return and puts deducted stock back.

### Expenses

- **All Expenses:**
  - Cards: today, this month.
  - Search by reference, description or payee. Filter by category and date range.
- **Add / edit expense:**
  - Date, category (can be added inline), amount (> 0).
  - Paid by **Cash**, **Bank**, or a specific bank account.
  - Payee, reference number, description.
- **Expense categories** (e.g. rent, wages, electricity): add, rename, delete. The usage count is shown, and categories in use cannot be deleted.
- Expenses reduce cash or the chosen bank, and are subtracted in the monthly profit.

### Ledgers (customer and vendor accounts)

Open to admins and workers. **Customer Ledger** and **Vendor Ledger** show one party's account for a date range, laid out like a desktop accounting statement.

- **Pick** a party (searchable; each shows its balance) and a date range: From/To or This month, Last month, This year (1 July – 30 June), All. The party and range are kept in the URL.
- **Heading:** "Account : NAME [CODE]", the period, and "Opening Bal. = Rs X Receivable/Payable". Cards for opening balance, total debit, total credit and closing balance.
- **Columns:** Date · Type · Vch/Bill No · Account · Debit · Credit · Balance (running, Receivable/Payable). Narration (invoice remarks, bill memo, payment note and reference, return notes) shows under the row and can be hidden.
- **Row types:**

  | Customer ledger | Vendor ledger |
  |---|---|
  | `Sale` invoice — debit, account Sales | `Pur` bill — credit, account Purchases |
  | `Rcpt` money received — credit, account Cash in Hand or the bank | `Pymt` money paid — debit, account Cash in Hand or the bank |
  | `SlRt` sales return — credit | `PRt` purchase return — debit |
  | `Rfnd` cash/transfer refund to the customer — debit | `Rfnd` cash/bank refund from the vendor — credit |

  Money taken at a POS sale shows as `Rcpt` rows with the invoice number (cash and bank parts of a split separately).
- **Balance** is debit minus credit, shown in words: **Receivable** means the party owes the shop, **Payable** means the shop owes the party.
- **Opening balance** (button or O): enter what was owed before the party's first record in the app, and who owes whom (for example "Customer owes you" or "You owe the customer (advance)"). It counts before every transaction, so it flows into every balance: the ledger, the invoice form's previous due, payables, and Pay dues/Make Payment. A party that is both customer and vendor has a separate opening balance on each side.
- **Create from the ledger:** once a party is chosen, buttons open a form for that party inside the ledger page, with the party filled in. Customer side: **New invoice**, **POS sale**, **Receipt**, **Sales return**. Vendor side: **Purchase order**, **Payment**, **Purchase return**. Saving returns to the refreshed ledger; **Back to … ledger** leaves without saving. The POS stays open after each sale so several can be rung up. Keyboard shortcuts pause while a form is open.
- **Receipt:** money received from a customer against their unpaid invoices (oldest first). Type the total and it is spread across the invoices, or enter an amount per invoice. Each invoice part is saved as its own payment (`PMT-####`, cash, bank or transfer), so it appears in the ledger, Finance and the invoice's paid amount (`invoices:receivePayment`).
- **Voucher popup:** click a voucher, double-click a row, or press Enter. Invoices and bills show their lines.
- **Search** voucher, account or narration (F3). Filtered rows keep their true running balance.
- **Keys:** ↑/↓ select a row · Enter opens it · F3 search · O opening balance · R refresh · P print · E export.
- **Print:** an A4 statement with the header repeated on each page. Save as PDF from the print dialog.
- **Export:** a CSV that opens in Excel, with opening and closing rows.

The ledger is worked out from invoices, payments, purchases and returns every time it is opened, so it always matches the balances shown elsewhere. `node scripts/check-ledger.mjs <copy of shop.sqlite>` checks every party's ledger against those balances.

### Finance (cash and banks)

Admin only. Two tabs: **Bank Accounts** and **Cash in Hand**.

**Bank Accounts**
- Cards: **Total in banks** and **Cash in hand**.
- **Add bank:**
  - Pick from a preset list (Easy Paisa, JazzCash, HBL, UBL, MCB, Meezan, …) or "Other".
  - Account title, account number, opening balance, as-of date.
- **Bank → Cash**, **Cash → Bank** and **Bank → Bank** transfers.
- **Adjust balance** (add or reduce).
- Transfers and reductions are **refused if the money isn't there**.
- **Accounts table:** opening and current balance, 8 per page.
  - **Transactions** opens a date-filtered ledger (Sale / Payment In / Payment Out).
  - **Delete** removes the account and its transfers and adjustments.
- **Unassigned bank deposits:**
  - Holds bank money that can't be matched to exactly one account.
  - View its transactions, or **Assign to a bank** to move it all into a named account.

**Cash in Hand**
- Cards: current balance, total in, total out.
- **Edit opening** amount and as-of date.
- **Adjust cash** (add or reduce; a reduction cannot exceed the balance).
- A paginated cash ledger.

How balances are worked out is in [Business rules](#business-rules).

### Administration

Admin only.
- A users table: name, email, role (the admin is listed first).
- **Add / edit user:**
  - Name, email (validated, lower-cased, unique), password (≥ 8 characters; leave blank to keep the current one), role.
- **One admin rule:**
  - The first user must be the admin.
  - Making someone else admin turns the current admin into a worker (after a confirmation).
  - The admin cannot be removed.
- Change a role directly from the table, or remove a worker. Removing a user ends their sessions.

---

## Business rules

- **Numbering:** each series counts up from the highest existing number.

  | Record | Format |
  |---|---|
  | Invoice | `INV-0001` |
  | Purchase order | `PO-0001` |
  | Payment | `PMT-0001` |
  | Sales return | `SR-0001` |
  | Purchase return | `PR-0001` |
  | Stock adjustment | `ADJ-0001` |
  | Product SKU | `P0001` |

- **Stock:**
  - Every change writes a **stock movement**: purchase, sale, adjustment, sales return or purchase return.
  - Sales, adjustments and reversals cannot take stock below zero.
  - Deleting or editing a document reverses its stock effect first.
- **Costing:**
  - Purchases update a product's **weighted average cost**.
  - Each sale line stores the average cost at the time of sale, which is used for profit.
  - Purchase returns take stock out at the return rate.
- **Payment status:**
  - Invoices and purchase bills are `unpaid`, `partial` or `paid`, worked out from total vs amount paid.
  - A purchase order shows **Received** only when fully paid, otherwise **Pending**. Stock is added on save either way.
- **Vendor payable** = opening balance + unpaid amounts on bills − purchase returns on credit.
- **Customer balance / previous due** = opening balance + unpaid amounts on invoices − sales returns on store credit.
- **Returns refunded in cash or to a bank don't change the party's balance:** the return and the refund cancel out. Only a return on store credit (customer) or credit to account (vendor) reduces it.
- **Cash in hand** = opening amount + money in − money out, counting only entries on or after the as-of date.
  - Money in:
    - Cash sales and the cash part of split payments (capped at the cash actually received).
    - Cash invoice payments.
    - Cash refunds from vendors.
    - Bank → cash transfers.
    - Cash added by adjustment.
  - Money out:
    - Cash vendor payments.
    - Cash expenses.
    - Cash refunds to customers.
    - Cash → bank transfers.
    - Cash reduced by adjustment.
- **Bank balances:** opening balance + bank, transfer and split sales, non-cash payments, expenses, refunds, transfers and adjustments, counting only entries from the account's as-of date. An entry belongs to an account when its bank name matches that account's bank name or title. If it matches none, or more than one, it counts as **Unassigned**.
- **Only finance transfers and adjustments check that the money is available.** Vendor payments and expenses do not, so they can take a balance below zero.

---

## Offline sync

1. Every mutation on the shop computer runs in a SQLite transaction against the local engine. It is also added to an **outbox**.
   - New records get a temporary `loc_…` id.
   - Uploaded images get a `file_…` id.
2. Every **2 s** the server checks whether Convex is reachable. Every **4 s** it **pushes** pending outbox entries in order:
   - Local ids are translated to Convex ids, and images are uploaded to Convex storage.
   - Each record gets an `updatedAt` stamp.
   - **Conflicts:** if the cloud copy was changed more recently than the local change, the local change is dropped (last write wins).
   - Products touched by a pending change are held, so a cloud refresh does not overwrite them.
3. After pushing, it **pulls** a full snapshot of every table from Convex and merges it into SQLite. This is how changes made on other computers, or on the hosted site, arrive.
4. The Online / Offline pill in the top bar shows the status. `GET /status` returns `{ online, pending, error }`.

The shop keeps working with no internet. Changes upload when the connection returns.

---

## Data model

Defined in `backend/convex/schema.ts` and mirrored in SQLite (one JSON-body table per Convex table, plus `outbox`, `sessions` and file storage). Every record carries an `updatedAt` stamp for sync.

| Table | Holds |
|---|---|
| `shopSettings` | Shop name, currency |
| `parties` | Customers and vendors: type, phone, address, opening balance, walk-in flag, active flag |
| `categories`, `brands`, `units` | Product grouping; units are Piece / Box / Kg / Meter |
| `products` | SKU, name, location, category, brand, unit, pack size, image, sale / cost / average cost, reorder level, qty on hand |
| `invoices`, `invoiceLines` | Sales: source (invoice / POS), status, total, paid, method, bank, split bank amount, price list, charges, discount, messages |
| `purchases`, `purchaseLines` | Vendor bills: status, order status, stock received, totals, messages |
| `payments` | Money in (customers) or out (vendors): method, bank, reference, cheque date, cleared status, linked bill |
| `salesReturns`, `salesReturnLines` | Customer returns with refund method and reasons |
| `purchaseReturns`, `purchaseReturnLines` | Vendor returns with refund method, reasons and a deduct-stock flag |
| `stockMovements` | Every quantity change with reason and source |
| `stockAdjustments`, `stockAdjustmentLines` | Manual adjustments with before-quantities |
| `expenseCategories`, `expenses` | Expenses with category, method, bank, payee |
| `users` | Name, email, bcrypt hash, role |
| `bankAccounts`, `financeMoves`, `cashBooks` | Bank accounts, transfers and adjustments, cash opening balance |
| `accounts` | Legacy cash/bank accounts table (kept in the schema) |

---

## Local server API

Served on `127.0.0.1:4180` in development and `127.0.0.1:47180` when packaged.

| Method | Path | Notes |
|---|---|---|
| `POST` | `/login` | `{ email, password }` → `{ token, user }` |
| `POST` | `/logout` | Bearer token |
| `GET` | `/me` | Current user |
| `GET` | `/status` | Sync status |
| `POST` | `/query` | `{ name: "products:list", args }`. Needs a bearer token. |
| `POST` | `/mutation` | Same shape; runs in a transaction and is queued for sync |
| `POST` | `/upload` | Raw image bytes → `{ storageId }` |
| `GET` | `/files/:id` | Stored image |
| `GET` | `/*` | The embedded dashboard (packaged build only) |

`users:*` and `finance:*` calls are refused for non-admins.

---

## Not built yet / known limitations

- **Placeholder pages:** these routes exist but only show a title and description. They have no sidebar link.
  - Reports: `/reports/sales`, `/reports/purchases`, `/reports/stock`, `/reports/financial`.
  - `/cash` (Cash & Bank).
  - `/branches`.
- **Make Payment** (`/purchases/payments`) works but has no sidebar link.
- **No CSV export or PDF export.** Printing exists only for invoices (A4) and POS receipts (80 mm).
- The print header is fixed to "FarooqMD Hardware". The `shopSettings` table is not yet editable in the UI.
- **Cleared / Not cleared** on vendor payments is a label only. It does not delay or change cash or bank balances.
- **Purchase orders:** the Pending / Received toggle effectively means "pay in full now" or "pay part now". Order status follows the payment.
- **Bills have no due dates.** The "Due date" column on Make Payment shows the bill date.
- **Purchase returns** can't be viewed or edited, only deleted.
- **Drafts:** the invoice status filter has only Paid / Unpaid, and no screen creates draft invoices.
- **Lists:** no column sorting. Pagination only on Stock Adjustments and Finance.
- The packaged app needs **Google Chrome** installed.
