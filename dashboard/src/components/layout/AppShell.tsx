import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { convexClient } from "../../lib/convex";
import { Breadcrumbs } from "./Breadcrumbs";
import { Sidebar } from "./Sidebar";

export function AppShell() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const pos = useLocation().pathname === "/sales/pos";

  return (
    <div className="flex h-full bg-[#1e4bb8] text-slate-900">
      <Sidebar collapsed={!sidebarOpen} />
      <div className="flex min-w-0 flex-1 flex-col py-2.5">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] bg-white">
          <Breadcrumbs
            collapsed={!sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((open) => !open)}
          />
          <div className={pos ? "min-h-0 flex-1 overflow-hidden" : "min-h-0 flex-1 overflow-auto p-6"}>
            {convexClient ? null : (
              <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Convex is not linked yet. In the backend folder run{" "}
                <code className="font-mono text-xs">npm run dev</code>, then set{" "}
                <code className="font-mono text-xs">VITE_CONVEX_URL</code> in{" "}
                <code className="font-mono text-xs">dashboard/.env.local</code> and
                restart the dashboard.
              </p>
            )}
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  );
}
