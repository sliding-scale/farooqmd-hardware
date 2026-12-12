import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { pages } from "./nav";
import { DashboardPage } from "./pages/DashboardPage";
import { PartiesPage } from "./pages/PartiesPage";
import { ProductsPage } from "./pages/ProductsPage";
import { ExpenseCategoriesPage } from "./pages/expenses/ExpenseCategoriesPage";
import { ExpensesPage } from "./pages/expenses/ExpensesPage";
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
import { SectionPage } from "./pages/SectionPage";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        {pages.map((page) => (
          <Route
            key={page.path}
            path={page.path.slice(1)}
            element={
              page.path === "/dashboard" ? (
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
              ) : (
                <SectionPage title={page.title} description={page.description} />
              )
            }
          />
        ))}
        <Route path="sales/returns/new" element={<NewReturnPage />} />
        <Route path="purchases/returns/new" element={<NewPurchaseReturnPage />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}
