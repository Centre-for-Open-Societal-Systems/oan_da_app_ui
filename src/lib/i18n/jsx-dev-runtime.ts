// The development build of ./jsx-runtime.ts.
import type { ElementType, Key, ReactElement } from "react";
import { Fragment, jsxDEV as reactJsxDEV } from "react/jsx-dev-runtime";
import { translateProps } from "./runtime";

export { Fragment };
export type { JSX } from "react/jsx-runtime";

type Props = Record<string, unknown>;

export function jsxDEV(type: ElementType, props: Props, key: Key | undefined, isStatic: boolean, source?: unknown, self?: unknown): ReactElement {
  return (reactJsxDEV as (...args: unknown[]) => ReactElement)(type, translateProps(type, props, isStatic), key, isStatic, source, self);
}
