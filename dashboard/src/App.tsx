import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { pages } from "./nav";
import { DashboardPage } from "./pages/DashboardPage";
import { PartiesPage } from "./pages/PartiesPage";
import { ProductsPage } from "./pages/ProductsPage";
import { AdjustmentsPage } from "./pages/products/AdjustmentsPage";
import { BrandsPage } from "./pages/products/BrandsPage";
import { CategoriesPage } from "./pages/products/CategoriesPage";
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
              ) : (
                <SectionPage title={page.title} description={page.description} />
              )
            }
          />
        ))}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}
