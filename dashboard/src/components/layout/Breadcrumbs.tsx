import { PanelLeft } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useLocalStatus } from "../../lib/localApi";
import { breadcrumbsFor } from "../../nav";
import { GlobalSearch } from "./GlobalSearch";

function ConnectionStatus() {
  const { reachable, online } = useLocalStatus();
  const label = reachable && online ? "Online" : "Offline";

  return (
    <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
      <span
        className={`size-2 rounded-full ${reachable && online ? "bg-emerald-500" : "bg-amber-400"}`}
      />
      {label}
    </span>
  );
}

export function Breadcrumbs({
  open,
  onToggleSidebar,
}: {
  open: boolean;
  onToggleSidebar: () => void;
}) {
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const crumbs = breadcrumbsFor(pathname, user.role);
  const [signingOut, setSigningOut] = useState(false);

  return (
    <div className="relative z-20 flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:h-14 sm:flex-nowrap sm:gap-3 sm:px-4 sm:py-0">
      <button
        type="button"
        aria-label={open ? "Hide sidebar" : "Show sidebar"}
        aria-expanded={open}
        onClick={onToggleSidebar}
        className="order-1 flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
      >
        <PanelLeft className="size-4" strokeWidth={1.75} />
      </button>
      <span className="order-2 hidden h-6 w-px shrink-0 bg-slate-200 sm:block" aria-hidden />
      <nav
        aria-label="Breadcrumb"
        className="order-3 flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-sm"
      >
        {crumbs.map((crumb, index) => {
          const current = index === crumbs.length - 1;
          return (
            <span
              key={`${crumb.label}-${index}`}
              className={`flex min-w-0 items-center gap-2 ${current ? "" : "hidden sm:flex"}`}
            >
              {index > 0 ? <span className="text-slate-300">&gt;</span> : null}
              {current || !crumb.to ? (
                <span
                  className={`truncate ${current ? "font-medium text-slate-800" : "text-slate-500"}`}
                >
                  {crumb.label}
                </span>
              ) : (
                <Link to={crumb.to} className="truncate text-slate-500 hover:text-slate-800">
                  {crumb.label}
                </Link>
              )}
            </span>
          );
        })}
      </nav>
      <div className="order-4 flex shrink-0 items-center gap-2 sm:order-5">
        <span className="hidden max-w-36 truncate text-xs text-slate-500 md:inline" title={user.email}>
          {user.name}
        </span>
        <button
          type="button"
          disabled={signingOut}
          onClick={() => {
            setSigningOut(true);
            void logout();
          }}
          className="inline-flex shrink-0 items-center rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
        >
          Log out
        </button>
        <ConnectionStatus />
      </div>
      <div className="order-5 w-full min-w-0 shrink-0 basis-full sm:order-4 sm:w-72 sm:basis-auto">
        <GlobalSearch />
      </div>
    </div>
  );
}
