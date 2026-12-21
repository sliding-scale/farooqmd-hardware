import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import {
  arrowDirection,
  focusFirstField,
  focusNext,
  focusPageSoon,
  focusSidebar,
  focusToward,
  keyboardRoot,
  markKeyboardNavigation,
  takeKeyboardNavigation,
} from "../../lib/keyboardNav";
import { shortcutsForRole } from "../../nav";

// Input types whose own arrow keys matter (radios pick, sliders slide); Enter still moves on.
// Dates are typed with the number keys, so the arrows move between fields there too.
const nativeArrowInputs = new Set(["radio", "range", "color", "file"]);

// Whether the cursor sits at the end of the box it is moving toward. Number and date boxes
// do not report the cursor, so there the arrows leave only an empty box.
function caretAtEdge(input: HTMLInputElement, direction: "left" | "right" | "up" | "down") {
  let start: number | null = null;
  let end: number | null = null;
  try {
    start = input.selectionStart;
    end = input.selectionEnd;
  } catch {
    start = null;
  }
  if (start === null || end === null) return input.value === "";
  if (start !== end) return false;
  return direction === "left" ? start === 0 : start === input.value.length;
}

// Arrow keys, Enter, Esc and the page shortcut keys for the whole app. Esc shows the menu.
export function useKeyboardControls(openMenu: () => void) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const openMenuRef = useRef(openMenu);
  const pathRef = useRef(pathname);

  useEffect(() => {
    openMenuRef.current = openMenu;
    pathRef.current = pathname;
  });

  // A page opened from the keyboard starts with the cursor in its first field.
  useEffect(() => {
    if (takeKeyboardNavigation()) focusPageSoon();
  }, [pathname]);

  useEffect(() => {
    const keys = shortcutsForRole(user.role);
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      const target = event.target instanceof HTMLElement ? event.target : document.body;

      const shortcut = keys.find((item) => item.key === event.key);
      if (shortcut) {
        event.preventDefault();
        if (document.querySelector("[role='dialog']")) return;
        if (pathRef.current === shortcut.to) {
          focusFirstField(document.querySelector<HTMLElement>("[data-keyboard-root]"));
        } else {
          markKeyboardNavigation();
          navigate(shortcut.to);
        }
        return;
      }

      const sidebar = document.querySelector("[data-sidebar-nav]");
      const root = keyboardRoot();
      const onPage = target === document.body || Boolean(root?.contains(target));

      if (event.key === "Escape") {
        // Pop-ups close themselves on Esc.
        if (document.querySelector("[role='dialog']")) return;
        if (sidebar?.contains(target)) {
          event.preventDefault();
          focusFirstField(document.querySelector<HTMLElement>("[data-keyboard-root]"));
          return;
        }
        if (!onPage) return;
        event.preventDefault();
        openMenuRef.current();
        // Let an opened menu draw before moving into it.
        requestAnimationFrame(() => requestAnimationFrame(() => focusSidebar()));
        return;
      }

      const direction = arrowDirection(event.key);
      if (!direction && event.key !== "Enter") return;
      // A pop-up opened with the mouse leaves the cursor behind it: the first arrow moves it in.
      if (direction && root?.getAttribute("role") === "dialog" && !root.contains(target)) {
        event.preventDefault();
        focusFirstField(root);
        return;
      }
      if (!onPage || !root || sidebar?.contains(target)) return;
      // A page that moves through its own rows with the arrows keeps them.
      const ownArrows = root.querySelector("[data-own-arrows]");
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
      if (ownArrows && !typing) return;

      if (target === document.body) {
        if (direction) {
          event.preventDefault();
          focusFirstField(root);
        }
        return;
      }
      if (target instanceof HTMLTextAreaElement) {
        // Notes boxes keep their own arrows, except to leave from the first or last line.
        const atStart = target.selectionStart === 0 && target.selectionEnd === 0;
        const atEnd = target.selectionStart === target.value.length && target.selectionEnd === target.value.length;
        const firstLine = !target.value.slice(0, target.selectionStart).includes("\n");
        const lastLine = !target.value.slice(target.selectionEnd).includes("\n");
        if ((direction === "up" && (atStart || firstLine)) || (direction === "down" && (atEnd || lastLine))) {
          event.preventDefault();
          focusToward(target, direction, root);
        }
        return;
      }
      if (target instanceof HTMLInputElement) {
        if (event.key === "Enter") {
          // Inside a form, Enter keeps saving it.
          if (target.form) return;
          event.preventDefault();
          focusNext(target, root);
          return;
        }
        if (nativeArrowInputs.has(target.type)) return;
        if (direction === "up" || direction === "down") {
          event.preventDefault();
          focusToward(target, direction, root);
          return;
        }
        // Left and right move the cursor inside the box, and leave it from either end.
        if (direction && caretAtEdge(target, direction)) {
          event.preventDefault();
          focusToward(target, direction, root);
        }
        return;
      }
      if (target instanceof HTMLSelectElement) {
        if (event.key === "Enter") {
          event.preventDefault();
          focusNext(target, root);
        }
        return;
      }
      // Buttons, links and cards: Enter presses them; the arrows move between them.
      if (direction) {
        event.preventDefault();
        focusToward(target, direction, root);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navigate, user.role]);
}
