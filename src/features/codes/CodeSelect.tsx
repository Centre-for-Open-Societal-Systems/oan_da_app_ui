"use client";

import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { codeOptions, codePlaceholder, type CodeAttribute } from "./codeLists";
import { useCodeList } from "./useCodeLists";

interface Props {
  /** The Master Data attribute whose values are offered. */
  attribute: CodeAttribute;
  /** The field's label, for the placeholder ("Select education level"). */
  label: string;
  id?: string;
  /** The form field name: the chosen code is what FormData reads. */
  name?: string;
  /** The chosen code, when the parent holds it. */
  value?: string;
  /** The code the field starts on, when the parent does not hold the value. */
  defaultValue?: string;
  onChange?: (code: string) => void;
  required?: boolean;
  className?: string;
}

/**
 * A dropdown of one Master Data code list; the value is the code. The choice is kept in state, so it survives the
 * list arriving. The code the field starts on stays offered when the list does not hold it. A list that cannot be
 * read says so under the field with a Retry, instead of an empty dropdown.
 */
export function CodeSelect({ attribute, label, id, name, value, defaultValue, onChange, required, className }: Props) {
  const { values, status, retry } = useCodeList(attribute);
  const [picked, setPicked] = useState(defaultValue ?? "");
  const current = value ?? picked;
  // A field that starts with a value cannot be emptied, so it gets no placeholder row.
  const placeholder = !defaultValue;

  return (
    <>
      <Select
        id={id}
        name={name}
        value={current}
        required={required}
        className={className}
        onChange={(e) => {
          setPicked(e.target.value);
          onChange?.(e.target.value);
        }}
      >
        {placeholder && <option value="">{status === "loading" ? "Loading…" : codePlaceholder(label)}</option>}
        {codeOptions(values, current || defaultValue).map((v) => (
          <option key={v.code} value={v.code}>{v.name}</option>
        ))}
      </Select>
      {status === "error" && (
        <p role="alert" className="mt-1.5 text-[12.5px] text-red-600">
          The list could not be loaded.{" "}
          <button type="button" onClick={retry} className="font-semibold underline underline-offset-2 hover:text-red-700">
            Retry
          </button>
        </p>
      )}
    </>
  );
}
