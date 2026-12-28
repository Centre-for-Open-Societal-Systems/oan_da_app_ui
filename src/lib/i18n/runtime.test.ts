import { afterEach, describe, expect, it } from "vitest";
import { Fragment } from "react";
import { setTranslator, translateProps } from "./runtime";
import { createTranslator } from "./translate";

const amharic = createTranslator({ Save: "አስቀምጥ", Active: "ንቁ", Search: "ፈልግ" });

afterEach(() => setTranslator(null));

describe("translateProps", () => {
  it("passes every element through untouched in English", () => {
    const props = { children: "Save", placeholder: "Search" };
    expect(translateProps("button", props, false)).toBe(props);
  });

  it("translates the texts and text attributes of an HTML element", () => {
    setTranslator(amharic);
    expect(translateProps("button", { children: "Save", type: "button" }, false)).toEqual({ children: "አስቀምጥ", type: "button" });
    expect(translateProps("span", { children: ["Active", 3, ["Save"]] }, true)).toEqual({ children: ["ንቁ", 3, ["አስቀምጥ"]] });
    expect(translateProps("input", { placeholder: "Search", value: "Save" }, false)).toEqual({ placeholder: "ፈልግ", value: "Save" });
    expect(translateProps(Fragment, { children: "Save" }, false)).toEqual({ children: "አስቀምጥ" });
  });

  it("keeps the same props when nothing on the element is in the sheet", () => {
    setTranslator(amharic);
    const props = { children: ["Alex Carter", 3] };
    expect(translateProps("p", props, true)).toBe(props);
  });

  it("leaves the props of our own components alone, so they can compare them", () => {
    setTranslator(amharic);
    const props = { children: "Active", status: "Active" };
    expect(translateProps(function StatusPill() {}, props, false)).toBe(props);
  });

  it("keeps what a field holds: a textarea's text, an option's submitted value", () => {
    setTranslator(amharic);
    expect(translateProps("textarea", { children: "Save", placeholder: "Search" }, false)).toEqual({ children: "Save", placeholder: "ፈልግ" });
    expect(translateProps("option", { children: "Active" }, false)).toEqual({ children: "ንቁ", value: "Active" });
    expect(translateProps("option", { children: "Active", value: "A" }, false)).toEqual({ children: "ንቁ", value: "A" });
  });

  it('leaves an element marked translate="no" alone', () => {
    setTranslator(amharic);
    const props = { children: "Save", translate: "no" };
    expect(translateProps("span", props, false)).toBe(props);
  });
});
