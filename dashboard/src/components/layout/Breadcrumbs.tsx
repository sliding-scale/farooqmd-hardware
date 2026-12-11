import { useConvexConnectionState } from "convex/react";
import { PanelLeft, Search } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { convexClient } from "../../lib/convex";
import { breadcrumbsFor } from "../../nav";

function ConnectionStatus() {
  const { isWebSocketConnected, hasEverConnected } = useConvexConnectionState();
  const online = isWebSocketConnected;
  const label = online ? "Online" : hasEverConnected ? "Reconnecting" : "Connecting";

  return (
    <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
      <span
        className={`size-2 rounded-full ${online ? "bg-emerald-500" : "bg-amber-400"}`}
      />
      {label}
    </span>
  );
}

export function Breadcrumbs() {
  const { pathname } = useLocation();
  const crumbs = breadcrumbsFor(pathname);

  return (
    <div className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 px-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700">
        <PanelLeft className="size-4" strokeWidth={1.75} />
      </span>
      <span className="h-6 w-px shrink-0 bg-slate-200" aria-hidden />
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
        {crumbs.map((crumb, index) => {
          const current = index === crumbs.length - 1;
          return (
            <span key={`${crumb.label}-${index}`} className="flex items-center gap-2">
              {index > 0 ? <span className="text-slate-300">&gt;</span> : null}
              {current || !crumb.to ? (
                <span className={current ? "font-medium text-slate-800" : "text-slate-500"}>
                  {crumb.label}
                </span>
              ) : (
                <Link to={crumb.to} className="text-slate-500 hover:text-slate-800">
                  {crumb.label}
                </Link>
              )}
            </span>
          );
        })}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-3">
        <label className="relative block w-72">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            placeholder="Search products, invoices, parties"
            className="h-9 w-full rounded-full border border-slate-200 bg-slate-50 pr-4 pl-10 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-300 focus:bg-white"
          />
        </label>
        {convexClient ? (
          <ConnectionStatus />
        ) : (
          <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700">
            <span className="size-2 rounded-full bg-amber-400" />
            Not linked
          </span>
        )}
      </div>
    </div>
  );
}
