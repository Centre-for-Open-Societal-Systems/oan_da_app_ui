"use client";

import { useEffect, useMemo, useState } from "react";
import { BackLink } from "@/components/ui/BackLink";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";
import { completeGathering, PlanVisitButton } from "@/features/farmers";
import { canActOnVisit, canLogOutcome, fetchVisit, LogOutcomeModal, StartVisitModal, toVisitRecord, visitFarmerLabel, type ApiVisitDetail, type VisitRecord } from "@/features/visits";
import { useAuthStore } from "@/store/useAuthStore";
import { GatheringDetailModal } from "./GatheringDetailModal";
import { TodaysVisits } from "./TodaysVisits";
import { WeekCalendar } from "./WeekCalendar";

type ActiveModal = { type: "start" | "outcome"; visit: VisitRecord } | null;

// The planner of one DA: the signed-in DA's own visits, or for an officer those of the DA on the opened visit. The opened
// id picks that DA, the day the calendar opens on and the header action: dashboard links carry a sample id, which the API
// answers with a 404 (the calendar then opens on today).
export function VisitPlanner({ visitId }: { visitId: string }) {
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const isDA = useAuthStore((s) => s.role === "DA");
  // Write permission on a gathering: DA, Supervisor and Admin. The Executive only reads.
  const canCompleteGathering = useAuthStore((s) => s.role === "DA" || s.role === "Supervisor" || s.role === "Admin");
  // A DA's calendar shows only their own visits (the ones they planned and the ones planned for them), matched on the
  // visit's user against the signed-in user (/me user.id); the Visits table keeps every visit of their Kebele.
  const ownDaId = useAuthStore((s) => s.profile?.daId ?? null);
  const ownUser = useAuthStore((s) => s.user?.id ?? null);
  const ownEmail = useAuthStore((s) => s.user?.email ?? null);
  // undefined while loading, null when the API has no such visit for this user.
  const [detail, setDetail] = useState<ApiVisitDetail | null>();
  const [reload, setReload] = useState(0);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // The gathering whose "Mark completed" call is running.
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [openGatheringId, setOpenGatheringId] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    fetchVisit(visitId)
      .then((d) => current && setDetail(d))
      .catch(() => current && setDetail(null));
    return () => {
      current = false;
    };
  }, [visitId, reload]);

  const canAct = (v: VisitRecord) => canActOnVisit(v, isDA, { user: ownUser, daId: ownDaId });
  const opened = detail ? toVisitRecord(detail) : null;
  // An officer sees the DA of the opened visit (by DA-ID); a DA their own visits (by user).
  const daId = (isDA ? null : detail?.da_id) ?? undefined;
  const onlyUsers = useMemo(() => (isDA ? [ownUser, ownEmail].filter((v): v is string => !!v) : undefined), [isDA, ownUser, ownEmail]);

  const done = (message: string) => {
    setModal(null);
    setActionError(null);
    setNotice(message);
    setReload((r) => r + 1);
  };

  // POST /gatherings/{id}/complete, then the calendar and today's list are read again.
  const markGatheringCompleted = ({ id, farmerName }: { id: string; farmerName: string }) => {
    setCompletingId(id);
    setActionError(null);
    completeGathering(id)
      .then(
        () => done(`Gathering "${farmerName}" marked completed.`),
        (err: unknown) => setActionError(err instanceof Error ? err.message : "Could not mark the gathering completed."),
      )
      .finally(() => setCompletingId(null));
  };
  const gatherings = { canComplete: canCompleteGathering, onComplete: markGatheringCompleted, completingId, onOpen: setOpenGatheringId };

  return (
    <div className="flex w-full flex-col gap-4">
      <BackLink href="/visits" />

      <Card className="flex flex-row items-center justify-between gap-3 px-4 py-3.5 sm:px-5 sm:py-5 shadow-card">
        <h1 className="text-[18px] sm:text-[22px] font-semibold tracking-tight text-ink whitespace-nowrap">Visit Planner</h1>
        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
          {opened && canLogOutcome(opened) && canAct(opened) && (
            <Button type="button" variant="outline" onClick={() => setModal({ type: "outcome", visit: opened })} className="h-8.5 sm:h-9 px-2.5 sm:px-3.5 text-[12.5px] sm:text-[13.5px]">
              Log visit outcome &rarr;
            </Button>
          )}
          <PlanVisitButton className="h-8.5 sm:h-9 px-3 sm:px-3.5 text-[12.5px] sm:text-[13.5px]" />
        </div>
      </Card>

      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}
      {actionError && <Banner tone="error" onDismiss={() => setActionError(null)}>{actionError}</Banner>}

      {!hasHydrated || detail === undefined ? (
        <div className="flex justify-center py-10 text-brand-green"><Spinner className="h-6 w-6" /></div>
      ) : (
        <>
          <WeekCalendar daId={daId} onlyUsers={onlyUsers} reload={reload} gatherings={gatherings} startDate={detail?.scheduled_at ?? undefined} />
          <TodaysVisits
            daId={daId}
            onlyUsers={onlyUsers}
            reload={reload}
            canAct={canAct}
            canStart={isDA}
            onStart={(visit) => setModal({ type: "start", visit })}
            onLogOutcome={(visit) => setModal({ type: "outcome", visit })}
            gatherings={gatherings}
          />
        </>
      )}

      {openGatheringId && (
        <GatheringDetailModal key={openGatheringId} id={openGatheringId} reload={reload} gatherings={gatherings} onClose={() => setOpenGatheringId(null)} />
      )}
      {modal?.type === "start" && (
        <StartVisitModal
          visit={modal.visit}
          onClose={() => setModal(null)}
          onStarted={(started) => done(`Checked in for ${visitFarmerLabel(started)} (${started.name}). The visit is now in progress; log the outcome when you are done.`)}
        />
      )}
      {modal?.type === "outcome" && (
        <LogOutcomeModal
          visit={modal.visit}
          onClose={() => setModal(null)}
          onSubmitted={(closed) => done(`Outcome submitted for ${visitFarmerLabel(closed)} (${closed.name}). The visit is complete.`)}
        />
      )}
    </div>
  );
}
