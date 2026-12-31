"use client";

import { useMemo } from "react";
import { Card } from "@/components/ui/Card";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { isOwnVisit, plannerVisitsByDate } from "@/features/visits";
import { isoOf } from "./calendar";
import { CalendarToolbar } from "./CalendarToolbar";
import { MonthView } from "./MonthView";
import { CompleteGatheringButton, type GatheringActions } from "./CompleteGatheringButton";
import { usePlannerGatherings } from "./usePlannerGatherings";
import { usePlannerVisits } from "./usePlannerVisits";
import { useWeekCalendar } from "./useWeekCalendar";
import { NoVisits, VisitCard } from "./VisitCard";
import { WeekView } from "./WeekView";

/**
 * `startDate`: the day the calendar opens on (the opened visit's), else today. `onlyUsers`: show only the visits of this
 * user, by any of their login ids (a DA's own; GET /visits filters by DA-ID only, so they are picked out here by the
 * visit's user, without case; a visit with no user stays). Gatherings are picked out the same way by their user.
 */
export function WeekCalendar({ daId, onlyUsers, reload, gatherings, startDate }: { daId?: string; onlyUsers?: readonly string[]; reload: number; gatherings: GatheringActions; startDate?: string }) {
  const c = useWeekCalendar(startDate);
  const query = { from: c.from, to: c.to, da_id: daId };
  const { items: read, error } = usePlannerVisits(query, reload);
  const items = useMemo(() => (onlyUsers ? read.filter((v) => isOwnVisit(v.user, onlyUsers)) : read), [read, onlyUsers]);
  // Gatherings sit in the same day columns; a failed gatherings call leaves the visits in place.
  const { items: gatheringRead, error: gatheringsError } = usePlannerGatherings(query, reload);
  const gatheringRows = useMemo(() => (onlyUsers ? gatheringRead.filter((g) => isOwnVisit(g.user, onlyUsers)) : gatheringRead), [gatheringRead, onlyUsers]);
  const byDate = useMemo(() => plannerVisitsByDate(items, gatheringRows), [items, gatheringRows]);
  const visitsOn = (day: number) => byDate[isoOf(day)] ?? [];
  const dayVisits = visitsOn(c.cursor);

  return (
    <Card className="overflow-hidden p-0 shadow-card">
      <CalendarToolbar label={c.label} unit={c.unit} onCurrent={c.onCurrent} onStep={c.step} onToday={c.goToday} view={c.view} onViewChange={c.changeView} />

      {error && <div className="px-5 pt-4"><ErrorAlert message={error} /></div>}
      {gatheringsError && <div className="px-5 pt-4"><ErrorAlert message={gatheringsError} /></div>}

      {c.view === "Week" && (
        <WeekView visitsOn={visitsOn} weekStart={c.weekStart} selectedDay={c.selectedDay} selectedVisit={c.selectedVisit} onSelectDay={c.selectDay} onClearSelection={c.clearSelection} gatherings={gatherings} />
      )}

      {c.view === "Day" && (
        <div className="flex flex-col gap-2.5 p-4 sm:p-6">
          {dayVisits.length === 0 ? (
            <NoVisits />
          ) : (
            dayVisits.map((v) => (
              <div key={v.id} className="flex flex-col gap-1.5">
                <VisitCard
                  visit={v}
                  active={c.selectedVisit === v.id}
                  onClick={() => {
                    c.setSelectedVisit(v.id);
                    if (v.gathering) gatherings.onOpen(v.id);
                  }}
                />
                {v.gathering && v.completable && gatherings.canComplete && (
                  <CompleteGatheringButton busy={gatherings.completingId === v.id} onClick={() => gatherings.onComplete(v)} className="self-end" />
                )}
              </div>
            ))
          )}
        </div>
      )}

      {c.view === "Month" && (
        <MonthView
          visitsOn={visitsOn}
          cursor={c.cursor}
          selectedDay={c.selectedDay}
          onPickDay={(day) => {
            c.selectDay(day);
            c.setView("Week");
          }}
        />
      )}
    </Card>
  );
}
