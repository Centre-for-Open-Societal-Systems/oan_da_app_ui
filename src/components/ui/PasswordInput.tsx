"use client";

import { useState } from "react";
import { Input } from "./Input";

export interface PasswordInputProps {
  id: string;
  name: string;
  placeholder?: string;
  autoComplete?: string;
  className?: string;
}

/** Password field with the show/hide eye toggle. */
export function PasswordInput({ id, name, placeholder = "••••••••", autoComplete, className }: PasswordInputProps) {
  const [show, setShow] = useState(false);
  return (
    <Input
      id={id}
      name={name}
      type={show ? "text" : "password"}
      placeholder={placeholder}
      autoComplete={autoComplete}
      required
      className={className}
      startAdornment={
        <svg className="h-4 w-4 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 118 0v4" />
        </svg>
      }
      endAdornment={
        <button
          type="button"
          onClick={() => setShow((prev) => !prev)}
          aria-label={show ? "Hide password" : "Show password"}
          className="text-zinc-400 transition-colors duration-300 hover:text-emerald-600 hover:scale-110 active:scale-95"
        >
          {show ? (
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.5 5.2A9.8 9.8 0 0112 5c5 0 9 4 10 7a12 12 0 01-3.1 4.2M6.6 6.6C4.3 8 2.8 10 2 12c1 3 5 7 10 7 1.3 0 2.5-.2 3.6-.6" />
            </svg>
          ) : (
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z" />
              <circle cx="12" cy="12" r="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      }
    />
  );
}
