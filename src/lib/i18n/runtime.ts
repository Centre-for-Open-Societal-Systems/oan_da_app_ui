import * as React from "react";
import Link from "next/link";
import { jsx as reactJsx } from "react/jsx-runtime";
import { ClientText } from "./ClientText";
import type { Translate } from "./translate";

/** Null while the portal is in English: then every element is passed through untouched. */
let translate: Translate | null = null;

export function setTranslator(next: Translate | null): void {
  translate = next;
}

export function translateText(text: string): string {
  return translate ? translate(text) : text;
}

type Props = Record<string, unknown>;

/** True where Server Components render: React's server build has no state hooks. */
const SERVER_COMPONENTS = typeof window === "undefined" && !("useState" in React);

/** Elements whose content is code or the value of a field, not a label. */
const SKIP_CHILDREN = new Set(["script", "style", "textarea", "code", "pre", "title"]);
/** Attributes of an HTML element that hold a text the user reads. */
const TEXT_ATTRIBUTES = ["placeholder", "title", "aria-label", "alt"];
const LETTERS = /\p{L}/u;

/**
 * The props of an element, with the texts it shows translated. Only HTML elements, fragments and next/link are touched:
 * a text handed to one of our own components reaches an HTML element in the end, and is translated there, so a
 * component that compares its props never sees a translated value.
 *
 * `staticChildren` is true for an element whose children were written out in JSX (jsxs): only there may a
 * text be replaced by an element without a key.
 */
export function translateProps(type: unknown, props: Props, staticChildren: boolean): Props {
  if (props === null || typeof props !== "object") return props;
  const html = typeof type === "string";
  // A fragment has no element of its own: its texts land in whatever element it is put into.
  if (!html && type !== Link && type !== React.Fragment) return props;
  if (SERVER_COMPONENTS) return (html && (SKIP_CHILDREN.has(type) || type === "option")) || props.translate === "no" ? props : deferTexts(props, staticChildren);
  // translate="no" (the HTML attribute): a text that reads the same in every language, such as a language's own name.
  if (!translate || props.translate === "no") return props;

  let next: Props | null = null;
  const children = props.children;
  if (html && SKIP_CHILDREN.has(type)) {
    // No text of its own to translate; its attributes still are.
  } else if (typeof children === "string") {
    const text = translate(children);
    if (text !== children) {
      next = { ...props, children: text };
      // An <option> without a value submits its text: keep submitting the English one.
      if (type === "option" && props.value === undefined) next.value = children;
    }
  } else if (Array.isArray(children)) {
    const items = translateList(children, translate);
    if (items !== children) next = { ...props, children: items };
  }

  if (html) {
    for (const name of TEXT_ATTRIBUTES) {
      const value = props[name];
      if (typeof value !== "string") continue;
      const text = translate(value);
      if (text !== value) (next ??= { ...props })[name] = text;
    }
  }
  return next ?? props;
}

/** `list` with its texts translated, also inside nested lists (`{icon}{children}`); the same list when none changed. */
function translateList(list: unknown[], translate: Translate): unknown[] {
  let changed = false;
  const items = list.map((item) => {
    const next = typeof item === "string" ? translate(item) : Array.isArray(item) ? translateList(item, translate) : item;
    if (next !== item) changed = true;
    return next;
  });
  return changed ? items : list;
}

/** In a Server Component: each text becomes a ClientText, translated in the browser. */
function deferTexts(props: Props, staticChildren: boolean): Props {
  const children = props.children;
  const defer = (text: string) => reactJsx(ClientText, { text });
  if (typeof children === "string") return LETTERS.test(children) ? { ...props, children: defer(children) } : props;
  if (!staticChildren || !Array.isArray(children) || !children.some((c) => typeof c === "string" && LETTERS.test(c))) return props;
  return { ...props, children: children.map((c) => (typeof c === "string" && LETTERS.test(c) ? defer(c) : c)) };
}
