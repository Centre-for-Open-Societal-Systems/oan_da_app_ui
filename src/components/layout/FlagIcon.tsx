import { cn } from "@/lib/utils";
import type { LanguageFlag } from "@/lib/language";

// Inline flags for the language selector. Emoji flags are not drawn on Windows (they show as "US" / "ET"),
// so each flag is a small SVG that looks the same on every system.
export function FlagIcon({ flag, className }: { flag: LanguageFlag; className?: string }) {
  return (
    <svg viewBox="0 0 30 20" aria-hidden="true" className={cn("h-[14px] w-[21px] shrink-0 overflow-hidden rounded-xs", className)}>
      {flag === "us" ? <UnitedStates /> : <Ethiopia />}
    </svg>
  );
}

function UnitedStates() {
  const stripe = 20 / 13;
  return (
    <>
      <rect width="30" height="20" fill="#ffffff" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} y={i * 2 * stripe} width="30" height={stripe} fill="#b22234" />
      ))}
      <rect width="12" height={stripe * 7} fill="#3c3b6e" />
      {Array.from({ length: 4 }, (_, row) =>
        Array.from({ length: row % 2 ? 4 : 5 }, (_, col) => (
          <circle key={`${row}-${col}`} cx={(row % 2 ? 2.4 : 1.2) + col * 2.4} cy={1.4 + row * 2.4} r="0.45" fill="#ffffff" />
        )),
      )}
    </>
  );
}

function Ethiopia() {
  return (
    <>
      <rect width="30" height="20" fill="#da121a" />
      <rect width="30" height="13.34" fill="#fcdd09" />
      <rect width="30" height="6.67" fill="#078930" />
      <circle cx="15" cy="10" r="4.6" fill="#0f47af" />
      <path
        d="M15 6.6 15.8 9.0H18.3L16.3 10.5 17.1 12.9 15 11.4 12.9 12.9 13.7 10.5 11.7 9.0H14.2Z"
        fill="none"
        stroke="#fcdd09"
        strokeWidth="0.45"
        strokeLinejoin="round"
      />
    </>
  );
}
