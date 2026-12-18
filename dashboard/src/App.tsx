import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { useAuth } from "./lib/auth";
import { pages, workerCanVisit } from "./nav";
import { DashboardPage } from "./pages/DashboardPage";
import { PartiesPage } from "./pages/PartiesPage";
import { ProductsPage } from "./pages/ProductsPage";
import { ExpenseCategoriesPage } from "./pages/expenses/ExpenseCategoriesPage";
import { ExpensesPage } from "./pages/expenses/ExpensesPage";
import { FinancePage } from "./pages/finance/FinancePage";
import { PartyLedgerPage } from "./pages/ledgers/PartyLedgerPage";
import { AdjustmentsPage } from "./pages/products/AdjustmentsPage";
import { BrandsPage } from "./pages/products/BrandsPage";
import { CategoriesPage } from "./pages/products/CategoriesPage";
import { MakePaymentPage } from "./pages/purchases/MakePaymentPage";
import { NewPurchaseReturnPage } from "./pages/purchases/NewPurchaseReturnPage";
import { PurchaseReturnsPage } from "./pages/purchases/PurchaseReturnsPage";
import { PurchaseFormPage } from "./pages/purchases/PurchaseFormPage";
import { PurchasesPage } from "./pages/purchases/PurchasesPage";
import { TransactionsPage } from "./pages/purchases/TransactionsPage";
import { InvoiceFormPage } from "./pages/sales/InvoiceFormPage";
import { InvoicesPage } from "./pages/sales/InvoicesPage";
import { NewReturnPage } from "./pages/sales/NewReturnPage";
import { PosPage } from "./pages/sales/PosPage";
import { ReturnsPage } from "./pages/sales/ReturnsPage";
import { AdministrationPage } from "./pages/AdministrationPage";
import { SectionPage } from "./pages/SectionPage";

function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={user.role === "worker" ? "/sales/pos" : "/dashboard"} replace />;
}

function RoleRoute({ path, children }: { path: string; children: ReactNode }) {
  const { user } = useAuth();
  if (user.role === "worker" && !workerCanVisit(path)) return <Navigate to="/sales/pos" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomeRedirect />} />
        {pages.map((page) => (
          <Route
            key={page.path}
            path={page.path.slice(1)}
            element={
              <RoleRoute path={page.path}>
              {page.path === "/dashboard" ? (
                <DashboardPage />
              ) : page.path === "/parties" ? (
                <PartiesPage />
              ) : page.path === "/products" ? (
                <ProductsPage />
              ) : page.path === "/products/adjustments" ? (
                <AdjustmentsPage />
              ) : page.path === "/products/categories" ? (
                <CategoriesPage />
              ) : page.path === "/products/brands" ? (
                <BrandsPage />
              ) : page.path === "/expenses" ? (
                <ExpensesPage />
              ) : page.path === "/expenses/categories" ? (
                <ExpenseCategoriesPage />
              ) : page.path === "/ledgers/customers" ? (
                <PartyLedgerPage key="customer" side="customer" />
              ) : page.path === "/ledgers/vendors" ? (
                <PartyLedgerPage key="vendor" side="vendor" />
              ) : page.path === "/finance" ? (
                <FinancePage />
              ) : page.path === "/purchases" ? (
                <PurchasesPage />
              ) : page.path === "/purchases/new" ? (
                <PurchaseFormPage />
              ) : page.path === "/purchases/payments" ? (
                <MakePaymentPage />
              ) : page.path === "/purchases/transactions" ? (
                <TransactionsPage />
              ) : page.path === "/purchases/returns" ? (
                <PurchaseReturnsPage />
              ) : page.path === "/sales/invoices" ? (
                <InvoicesPage />
              ) : page.path === "/sales/invoices/new" ? (
                <InvoiceFormPage />
              ) : page.path === "/sales/pos" ? (
                <PosPage />
              ) : page.path === "/sales/returns" ? (
                <ReturnsPage />
              ) : page.path === "/administration" ? (
                <AdministrationPage />
              ) : (
                <SectionPage title={page.title} description={page.description} />
              )}
              </RoleRoute>
            }
          />
        ))}
        <Route path="sales/returns/new" element={<RoleRoute path="/sales/returns/new"><NewReturnPage /></RoleRoute>} />
        <Route
          path="purchases/returns/new"
          element={<RoleRoute path="/purchases/returns/new"><NewPurchaseReturnPage /></RoleRoute>}
        />
        <Route path="*" element={<HomeRedirect />} />
      </Route>
    </Routes>
  );
}
