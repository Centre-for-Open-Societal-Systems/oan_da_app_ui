// The decisions behind RowMenu, kept apart from the component so they can be tested without a browser.

export type RowMenuEntryLike = { divider: true } | { label: string };

export type OpenedBy = "hover" | "click" | "keyboard";

export const isDivider = (e: RowMenuEntryLike): e is { divider: true } => "divider" in e;

/** The entries to show: falsy ones (a condition that did not hold) dropped, and no divider at either end or twice in a row. */
export function visibleEntries<T extends RowMenuEntryLike>(raw: readonly (T | false | null | undefined)[]): T[] {
  const out: T[] = [];
  for (const entry of raw) {
    if (!entry) continue;
    if (isDivider(entry) && (out.length === 0 || isDivider(out[out.length - 1]))) continue;
    out.push(entry);
  }
  while (out.length > 0 && isDivider(out[out.length - 1])) out.pop();
  return out;
}

/** Each entry's position among the actions, for keyboard focus; -1 for a divider. */
export function actionIndexes(entries: readonly RowMenuEntryLike[]): number[] {
  let next = 0;
  return entries.map((e) => (isDivider(e) ? -1 : next++));
}

/** Hover opens the menu only for a mouse: on touch the "hover" comes right before the tap, which would then close it. */
export const opensOnHover = (openOnHover: boolean, pointerType: string) => openOnHover && pointerType === "mouse";

/**
 * What a click on the dots does: a menu the mouse opened is pinned (kept open, focus moves into it); an open menu
 * closes; a closed one opens.
 */
export function triggerClick(openedBy: OpenedBy | null): "pin" | "close" | "open" {
  if (openedBy === "hover") return "pin";
  return openedBy ? "close" : "open";
}

/**
 * The item a key moves focus to inside the open menu (↑ / ↓ wrap around, Home / End), given the focused item `at`
 * (-1 when none) and the number of items; "close" for Tab; null for any other key.
 */
export function focusAfterKey(key: string, at: number, count: number): number | "close" | null {
  if (count === 0) return key === "Tab" ? "close" : null;
  switch (key) {
    case "ArrowDown":
      return (at + 1) % count;
    case "ArrowUp":
      return at <= 0 ? count - 1 : at - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "Tab":
      return "close";
    default:
      return null;
  }
}

/** The item focused when the dots open the menu from the keyboard: ↑ starts at the last item, ↓ at the first. */
export function focusOnOpenFromKey(key: string): "first" | "last" | null {
  if (key === "ArrowDown") return "first";
  if (key === "ArrowUp") return "last";
  return null;
}
