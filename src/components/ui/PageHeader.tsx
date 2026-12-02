import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card } from "./Card";
import { PageTabs, type PageTab } from "./PageTabs";

interface PageHeaderProps {
  /** Leave it out for a header that only carries actions (then give `hiddenTitle`). */
  title?: string;
  /** The page's <h1> for screen readers when no visible title is shown, so every page keeps a heading. */
  hiddenTitle?: string;
  description?: ReactNode;
  /** Right-aligned actions (buttons / links). */
  actions?: ReactNode;
  /** Link tabs across sibling routes, rendered at the top of the card. */
  tabs?: PageTab[];
  activeHref?: string;
  /** In-page state tabs (a SegmentTabs), rendered at the top of the card — use instead of `tabs`. */
  tabBar?: ReactNode;
  /** Inline element after the title, e.g. a status pill. */
  titleAddon?: ReactNode;
  /** Show the description under the title (it is hidden on the other pages for now). */
  showDescription?: boolean;
  className?: string;
}

// Title card shared by every portal page: tab strip on top, then title + description with actions on the right.
// Banners, stats and the page's sections follow as separate cards below it.
export function PageHeader({ title, hiddenTitle, description, actions, tabs, activeHref, tabBar, titleAddon, showDescription, className }: PageHeaderProps) {
  return (
    <Card className={cn("relative p-0", className)}>
      {tabs && activeHref && <PageTabs tabs={tabs} activeHref={activeHref} />}
      {tabBar}
      <div className="flex flex-col gap-3 px-4 py-3 sm:px-5 sm:py-4 sm:flex-row sm:items-center sm:justify-between min-w-0">
        <div className="min-w-0">
          {!title && hiddenTitle && <h1 className="sr-only">{hiddenTitle}</h1>}
          {(title || titleAddon) && (
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              {title && <h1 className="text-[19px] sm:text-[22px] font-bold tracking-tight text-ink sm:text-2xl">{title}</h1>}
              {titleAddon}
            </div>
          )}
          {/* Description is still passed and rendered, just hidden on every page for now; drop `hidden` to show it again. */}
          {description && <div className={cn("mt-1 text-[13px] sm:text-[14px] text-ink-soft", !showDescription && "hidden")}>{description}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">{actions}</div>}
      </div>
    </Card>
  );
}
