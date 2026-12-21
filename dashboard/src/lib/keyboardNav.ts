// Moving around the app with the arrow keys, Enter and Esc.
// The page area is marked data-keyboard-root, the sidebar menu data-sidebar-nav.

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";
// Searchable dropdowns are buttons, but count as form fields.
const FIELD = "input, select, textarea, [data-field]";

function isFocusable(element: HTMLElement) {
  if (element.matches(":disabled")) return false;
  if (element.getAttribute("tabindex") === "-1") return false;
  if (element instanceof HTMLInputElement && element.type === "hidden") return false;
  if (element.closest("[inert]")) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  return getComputedStyle(element).visibility !== "hidden";
}

export function focusablesIn(root: ParentNode) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isFocusable);
}

function focusOn(element: HTMLElement) {
  element.focus();
  element.scrollIntoView({ block: "nearest", inline: "nearest" });
}

// Where the keys work: the open pop-up if there is one, otherwise the page.
export function keyboardRoot(): HTMLElement | null {
  const active = document.activeElement;
  const dialog = active instanceof HTMLElement ? active.closest<HTMLElement>("[role='dialog']") : null;
  if (dialog) return dialog;
  const dialogs = document.querySelectorAll<HTMLElement>("[role='dialog']");
  if (dialogs.length > 0) return dialogs[dialogs.length - 1];
  return document.querySelector<HTMLElement>("[data-keyboard-root]");
}

export function focusFirstField(root: HTMLElement | null = keyboardRoot(), fieldsOnly = false) {
  if (!root) return false;
  const all = focusablesIn(root);
  const target = all.find((element) => element.matches(FIELD)) ?? (fieldsOnly ? undefined : all[0]);
  if (!target) return false;
  focusOn(target);
  return true;
}

// Enter on a field: the next field or button in page order, like Tab.
export function focusNext(from: HTMLElement, root: HTMLElement | null = keyboardRoot()) {
  if (!root) return false;
  const all = focusablesIn(root);
  const index = all.indexOf(from);
  const next = index === -1 ? all[0] : all[index + 1];
  if (!next) return false;
  focusOn(next);
  return true;
}

export type Direction = "up" | "down" | "left" | "right";

export function arrowDirection(key: string): Direction | null {
  if (key === "ArrowUp") return "up";
  if (key === "ArrowDown") return "down";
  if (key === "ArrowLeft") return "left";
  if (key === "ArrowRight") return "right";
  return null;
}

// Arrow keys: the nearest field or button in that direction on screen, so a form laid out in
// columns, a grid of products or a table moves the way it looks.
export function focusToward(from: HTMLElement, direction: Direction, root: HTMLElement | null = keyboardRoot()) {
  if (!root) return false;
  const start = from.getBoundingClientRect();
  const startX = start.left + start.width / 2;
  const startY = start.top + start.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const element of focusablesIn(root)) {
    if (element === from || element.contains(from) || from.contains(element)) continue;
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let ahead: number;
    let aside: number;
    if (direction === "down" || direction === "up") {
      ahead = direction === "down" ? y - startY : startY - y;
      if (ahead <= 1) continue;
      const gap = direction === "down" ? rect.top - start.bottom : start.top - rect.bottom;
      ahead = Math.max(0, gap);
      aside = Math.max(0, rect.left - start.right, start.left - rect.right);
    } else {
      ahead = direction === "right" ? x - startX : startX - x;
      if (ahead <= 1) continue;
      const gap = direction === "right" ? rect.left - start.right : start.left - rect.right;
      ahead = Math.max(0, gap);
      aside = Math.max(0, rect.top - start.bottom, start.top - rect.bottom);
    }
    // Stay in the same row or column where possible.
    const score = ahead + aside * 3 + (direction === "down" || direction === "up" ? Math.abs(x - startX) : Math.abs(y - startY)) * 0.1;
    if (score < bestScore) {
      bestScore = score;
      best = element;
    }
  }
  if (!best) return false;
  focusOn(best);
  return true;
}

// A page opened from the keyboard (menu or shortcut key) puts the cursor in its first field.
let keyboardOpenedAt = 0;

export function markKeyboardNavigation() {
  keyboardOpenedAt = Date.now();
}

export function takeKeyboardNavigation() {
  const recent = Date.now() - keyboardOpenedAt < 2000;
  keyboardOpenedAt = 0;
  return recent;
}

// Pages load their data after they open, so keep trying for a moment.
export function focusPageSoon() {
  let tries = 0;
  const attempt = () => {
    tries += 1;
    const root = document.querySelector<HTMLElement>("[data-keyboard-root]");
    if (root && root.contains(document.activeElement) && document.activeElement !== root) return;
    // Wait for a field to appear; settle for a button only near the end.
    if (focusFirstField(root, tries < 12) || tries >= 20) return;
    window.setTimeout(attempt, 75);
  };
  window.setTimeout(attempt, 50);
}

export function focusSidebar() {
  const nav = document.querySelector<HTMLElement>("[data-sidebar-nav]");
  if (!nav) return false;
  const items = focusablesIn(nav);
  // The open page, or its section when that section is closed.
  const current = items.find((element) => element.getAttribute("aria-current") === "page");
  const section = items.find((element) => element.hasAttribute("data-section-active"));
  const target = current ?? section ?? items[0];
  if (!target) return false;
  focusOn(target);
  return true;
}
