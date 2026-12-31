import { describe, expect, it } from "vitest";
import { actionIndexes, focusAfterKey, focusOnOpenFromKey, opensOnHover, triggerClick, visibleEntries } from "./rowMenuLogic";

const view = { label: "View" };
const edit = { label: "Edit" };
const cancel = { label: "Cancel" };
const divider = { divider: true as const };

describe("visibleEntries", () => {
  it("drops entries whose condition did not hold", () => {
    expect(visibleEntries([view, false, null, undefined, cancel])).toEqual([view, cancel]);
  });

  it("drops a divider at either end or right after another one", () => {
    expect(visibleEntries([divider, view, divider, divider, cancel, divider])).toEqual([view, divider, cancel]);
    // Reschedule not allowed: no divider is left in front of Cancel.
    expect(visibleEntries([false, false && divider, cancel])).toEqual([cancel]);
  });
});

describe("actionIndexes", () => {
  it("numbers the actions and skips dividers", () => {
    expect(actionIndexes([view, divider, edit, cancel])).toEqual([0, -1, 1, 2]);
  });
});

describe("opensOnHover", () => {
  it("opens on hover only for a mouse, and only when asked", () => {
    expect(opensOnHover(true, "mouse")).toBe(true);
    expect(opensOnHover(true, "touch")).toBe(false);
    expect(opensOnHover(true, "pen")).toBe(false);
    expect(opensOnHover(false, "mouse")).toBe(false);
  });
});

describe("triggerClick", () => {
  it("pins a hover-opened menu instead of closing it, closes an open one and opens a closed one", () => {
    expect(triggerClick("hover")).toBe("pin");
    expect(triggerClick("click")).toBe("close");
    expect(triggerClick("keyboard")).toBe("close");
    expect(triggerClick(null)).toBe("open");
  });
});

describe("keyboard", () => {
  it("opens from the dots at the first item with ↓ and the last with ↑", () => {
    expect(focusOnOpenFromKey("ArrowDown")).toBe("first");
    expect(focusOnOpenFromKey("ArrowUp")).toBe("last");
    expect(focusOnOpenFromKey("a")).toBeNull();
  });

  it("moves with ↑ / ↓ (wrapping), Home and End, and closes on Tab", () => {
    expect(focusAfterKey("ArrowDown", 0, 3)).toBe(1);
    expect(focusAfterKey("ArrowDown", 2, 3)).toBe(0);
    expect(focusAfterKey("ArrowUp", 0, 3)).toBe(2);
    expect(focusAfterKey("ArrowUp", -1, 3)).toBe(2);
    expect(focusAfterKey("Home", 2, 3)).toBe(0);
    expect(focusAfterKey("End", 0, 3)).toBe(2);
    expect(focusAfterKey("Tab", 1, 3)).toBe("close");
    expect(focusAfterKey("Enter", 1, 3)).toBeNull();
  });
});
