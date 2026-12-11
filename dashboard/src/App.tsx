import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { pages } from "./nav";
import { DashboardPage } from "./pages/DashboardPage";
import { PartiesPage } from "./pages/PartiesPage";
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
