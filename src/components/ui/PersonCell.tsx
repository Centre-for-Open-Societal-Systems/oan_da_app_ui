import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";

interface PersonCellProps {
  name: string;
  avatar?: string;
  /** The line under the name, e.g. a Farmer ID or DA-ID: "—" when null or empty, no line when left out. */
  subtitle?: ReactNode;
  /** Wraps the name, e.g. in a link; defaults to the plain name. */
  renderName?: (name: string) => ReactNode;
  /** Shown after the name, e.g. a "You" pill. */
  badge?: ReactNode;
  /** Truncate the name and subtitle to the column width instead of keeping them on one full line. */
  truncate?: boolean;
  /** Leave out the avatar circle (e.g. a list with no photos, where it would only repeat the first letter). */
  hideAvatar?: boolean;
  className?: string;
}

// A table's person column: avatar, the name, and an ID underneath (as on My Farmers).
export function PersonCell({ name, avatar, subtitle, renderName, badge, truncate = false, hideAvatar = false, className }: PersonCellProps) {
  const text = truncate ? "truncate" : "whitespace-nowrap";
  return (
    <div className={cn("flex items-center gap-2.5", truncate && "min-w-0", className)}>
      {!hideAvatar && <Avatar name={name} avatar={avatar} />}
      <div className={cn("leading-tight", truncate && "min-w-0")}>
        <span className={cn("flex items-center gap-2 text-[13.5px] sm:text-[14px] font-semibold text-ink", text)}>
          <span className={cn(truncate && "truncate")} title={truncate ? name : undefined}>
            {renderName ? renderName(name) : name}
          </span>
          {badge}
        </span>
        {subtitle !== undefined && (
          <p className={cn("mt-0.5 text-[12px] sm:text-[12.5px] text-muted", text)} title={truncate && typeof subtitle === "string" ? subtitle : undefined}>
            {subtitle || "—"}
          </p>
        )}
      </div>
    </div>
  );
}
