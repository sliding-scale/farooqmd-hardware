import { useState } from "react";
import { ChevronDown, Store } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { nav, type NavLink as NavLinkItem } from "../../nav";
import type { LucideIcon } from "lucide-react";

function itemClass(isActive: boolean) {
  return [
    "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm",
    isActive
      ? "bg-[#3b6ee8] font-medium text-white"
      : "text-blue-100/90 hover:bg-white/10 hover:text-white",
  ].join(" ");
}

function childClass(isActive: boolean) {
  return [
    "block rounded-lg py-1.5 pr-3 pl-9 text-sm",
    isActive
      ? "bg-white/15 font-medium text-white"
      : "text-blue-100/80 hover:bg-white/10 hover:text-white",
  ].join(" ");
}

function isInSection(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

function NavGroup({
  label,
  icon: Icon,
  links,
}: {
  label: string;
  icon: LucideIcon;
  links: NavLinkItem[];
}) {
  const { pathname } = useLocation();
  const sectionActive = links.some((link) => isInSection(pathname, link.to));
  const [open, setOpen] = useState(sectionActive);

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-blue-100/90 hover:bg-white/10 hover:text-white"
      >
        <Icon className="size-4 shrink-0" />
        <span className="flex-1 text-left">{label}</span>
        <ChevronDown
          className={`size-4 shrink-0 transition ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open ? (
        <div className="mt-0.5 space-y-0.5">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end
              className={({ isActive }) => childClass(isActive)}
            >
              {link.label}
            </NavLink>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Sidebar() {
  return (
    <aside className="flex h-full w-56 shrink-0 flex-col bg-[#1e4bb8] text-white">
      <div className="flex items-center gap-2.5 px-4 py-5">
        <span className="flex size-8 items-center justify-center rounded-lg bg-[#f5a524] text-white">
          <Store className="size-4" />
        </span>
        <p className="text-sm font-semibold tracking-tight">Hardware Shop</p>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-6">
        {nav.map((item) =>
          item.kind === "link" ? (
            <NavLink
              key={item.to}
              to={item.to}
              end
              className={({ isActive }) => itemClass(isActive)}
            >
              {({ isActive }) => (
                <>
                  {isActive ? (
                    <span className="absolute top-1/2 left-0 h-4 w-1 -translate-y-1/2 rounded-full bg-[#f5a524]" />
                  ) : null}
                  <item.icon className="size-4 shrink-0" />
                  {item.label}
                </>
              )}
            </NavLink>
          ) : (
            <NavGroup
              key={item.label}
              label={item.label}
              icon={item.icon}
              links={item.children}
            />
          ),
        )}
      </nav>
    </aside>
  );
}
