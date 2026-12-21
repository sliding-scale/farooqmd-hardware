import { useState, type KeyboardEvent } from "react";
import { focusablesIn, markKeyboardNavigation } from "../../lib/keyboardNav";
import { createPortal } from "react-dom";
import { ChevronDown, Store } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { navForRole, type NavLink as NavLinkItem } from "../../nav";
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
    <div data-nav-group>
      <button
        type="button"
        aria-expanded={open}
        data-section-active={sectionActive ? "" : undefined}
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

// The menu from the keyboard: up and down move, right or Enter opens a section or page,
// left goes back up to the section.
function onMenuKey(event: KeyboardEvent<HTMLElement>) {
  const target = event.target as HTMLElement;
  const items = focusablesIn(event.currentTarget);
  const index = items.indexOf(target);
  if (index === -1) return;
  const isGroup = target.hasAttribute("aria-expanded");
  const group = target.closest("[data-nav-group]");
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const next = items[index + (event.key === "ArrowDown" ? 1 : -1)];
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    if (!isGroup) {
      markKeyboardNavigation();
      target.click();
      return;
    }
    if (target.getAttribute("aria-expanded") !== "true") target.click();
    // The section's pages appear after it opens.
    requestAnimationFrame(() => {
      const first = group ? focusablesIn(group).find((element) => element !== target) : undefined;
      first?.focus();
    });
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    const button = group?.querySelector<HTMLElement>("[aria-expanded]");
    if (!isGroup && button) button.focus();
    else if (isGroup && target.getAttribute("aria-expanded") === "true") target.click();
  } else if (event.key === "Enter" && !isGroup) {
    markKeyboardNavigation();
  }
}

export function Sidebar({ collapsed }: { collapsed: boolean }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [flyout, setFlyout] = useState<{
    label: string;
    top: number;
    left: number;
  } | null>(null);
  const [flyoutPath, setFlyoutPath] = useState(pathname);
  if (flyoutPath !== pathname) {
    setFlyoutPath(pathname);
    setFlyout(null);
  }
  const items = navForRole(user.role);
  const openGroup = items.find(
    (item) => item.kind === "group" && item.label === flyout?.label,
  );

  return (
    <aside
      className={`flex h-full shrink-0 flex-col bg-[#1e4bb8] text-white transition-[width] duration-200 ease-out ${
        collapsed ? "w-16" : "w-56"
      }`}
    >
      <div className={`flex items-center py-5 ${collapsed ? "justify-center px-2" : "gap-2.5 px-4"}`}>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#f5a524] text-white">
          <Store className="size-4" />
        </span>
        {collapsed ? null : (
          <p className="text-sm font-semibold tracking-tight">FarooqMD Hardware</p>
        )}
      </div>
      <nav
        data-sidebar-nav
        onKeyDown={onMenuKey}
        className={`sidebar-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-6 ${collapsed ? "px-2" : "px-3"}`}>
        {items.map((item) =>
          item.kind === "link" ? (
            <NavLink
              key={item.to}
              to={item.to}
              end
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                collapsed ? railClass(isActive) : itemClass(isActive)
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && !collapsed ? (
                    <span className="absolute top-1/2 left-0 h-4 w-1 -translate-y-1/2 rounded-full bg-[#f5a524]" />
                  ) : null}
                  <item.icon className="size-4 shrink-0" />
                  {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
                </>
              )}
            </NavLink>
          ) : collapsed ? (
            <button
              key={item.label}
              type="button"
              title={item.label}
              aria-label={item.label}
              aria-expanded={flyout?.label === item.label}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setFlyout((current) =>
                  current?.label === item.label
                    ? null
                    : { label: item.label, top: rect.top, left: rect.right + 8 },
                );
              }}
              className={railClass(
                item.children.some((link) => isInSection(pathname, link.to)),
              )}
            >
              <item.icon className="size-4 shrink-0" />
            </button>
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
      {collapsed && flyout && openGroup && openGroup.kind === "group"
        ? createPortal(
            <>
              <button
                type="button"
                aria-label="Close menu"
                className="fixed inset-0 z-[70] cursor-default"
                onClick={() => setFlyout(null)}
              />
              <div
                className="fixed z-[80] w-48 rounded-xl bg-white p-2 text-slate-800 shadow-xl"
                style={{ top: flyout.top, left: flyout.left }}
              >
                <p className="px-2 py-1 text-xs font-medium text-slate-400">{openGroup.label}</p>
                {openGroup.children.map((link) => (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    end
                    onClick={() => setFlyout(null)}
                    className={({ isActive }) =>
                      `block rounded-lg px-2 py-1.5 text-sm ${
                        isActive ? "bg-blue-50 font-medium text-blue-700" : "hover:bg-slate-50"
                      }`
                    }
                  >
                    {link.label}
                  </NavLink>
                ))}
              </div>
            </>,
            document.body,
          )
        : null}
    </aside>
  );
}

function railClass(isActive: boolean) {
  return [
    "flex w-full items-center justify-center rounded-xl px-2 py-2.5",
    isActive ? "bg-[#3b6ee8] text-white" : "text-blue-100/90 hover:bg-white/10 hover:text-white",
  ].join(" ");
}
