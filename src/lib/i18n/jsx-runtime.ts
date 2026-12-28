// The JSX runtime of this app (tsconfig "jsxImportSource"): React's own, with the texts of each element
// translated when the portal is not in English. See ./runtime.ts.
import type { ElementType, Key, ReactElement } from "react";
import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from "react/jsx-runtime";
import { translateProps } from "./runtime";

export { Fragment };
export type { JSX } from "react/jsx-runtime";

type Props = Record<string, unknown>;

export function jsx(type: ElementType, props: Props, key?: Key): ReactElement {
  return reactJsx(type, translateProps(type, props, false), key);
}

export function jsxs(type: ElementType, props: Props, key?: Key): ReactElement {
  return reactJsxs(type, translateProps(type, props, true), key);
}
