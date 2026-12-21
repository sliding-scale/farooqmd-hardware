import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useLocalStatus } from "../../lib/localApi";
import { Breadcrumbs } from "./Breadcrumbs";
import { KeyboardHints } from "./KeyboardHints";
import { Sidebar } from "./Sidebar";
import { useKeyboardControls } from "./useKeyboardControls";

function useNarrowScreen() {
  const [narrow, setNarrow] = useState(
    () => window.matchMedia("(max-width: 767px)").matches,
  );

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const onChange = () => setNarrow(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return narrow;
}

export function AppShell() {
  const location = useLocation();
  const narrow = useNarrowScreen();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { reachable } = useLocalStatus();
  const pos = location.pathname === "/sales/pos";
  const menuOpen = narrow ? mobileOpen : !collapsed;

  // Esc brings up the menu: the full sidebar on a wide screen, the drawer on a narrow one.
  useKeyboardControls(() => {
    if (narrow) setMobileOpen(true);
    else setCollapsed(false);
  });

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!narrow) setMobileOpen(false);
  }, [narrow]);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  function toggleSidebar() {
    if (window.matchMedia("(max-width: 767px)").matches) {
      setMobileOpen((open) => !open);
      return;
    }
    setCollapsed((value) => !value);
  }

  return (
    <div className="flex h-full bg-[#1e4bb8] text-slate-900">
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-40 bg-slate-900/50 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}
      <div
        className={`fixed inset-y-0 left-0 z-50 h-full w-56 shrink-0 shadow-xl transition-transform duration-200 ease-out md:static md:z-auto md:w-auto md:shadow-none md:transition-none ${
          mobileOpen ? "translate-x-0" : "max-md:-translate-x-full"
        } ${mobileOpen ? "" : "max-md:pointer-events-none"}`}
        inert={narrow && !mobileOpen ? true : undefined}
      >
        <Sidebar collapsed={narrow ? false : collapsed} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col md:py-2.5">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white md:rounded-[20px]">
          <Breadcrumbs open={menuOpen} onToggleSidebar={toggleSidebar} />
          <div
            data-keyboard-root
            className={
              pos
                ? "min-h-0 flex-1 overflow-auto lg:overflow-hidden"
                : "min-h-0 flex-1 overflow-auto p-4 sm:p-6"
            }
          >
            {reachable ? null : (
              <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                The shop database is not running on this computer.
              </p>
            )}
            <Outlet />
          </div>
          <KeyboardHints />
        </div>
      </div>
    </div>
  );
}
