import { useCallback, useEffect, useState } from "react";
import type { Farmer } from "../types";
import { useAuthStore } from "@/store/useAuthStore";
import { agentEmail, type ApiAgent } from "@/features/agents";
import type { BatchVisitItem } from "../visitsApi";
import { apiFarmerToFarmer, describeFarmerError, listEveryFarmer } from "../farmersApi";
import {
  ADVISORY_VISIT,
  durationMinutes,
  EMPTY_LOCATION,
  farmerMobile,
  mobileProblem,
  visitMobile,
  type TypedMobiles,
  formatWhen,
  parseLocation,
  type PlotLocation,
  joinNames,
  isPastTimeToday,
  matchFarmers,
  mergeBatchRows,
  type BatchRow,
  MAX_BATCH_FARMERS,
  planFarmers,
  readVisitDetails,
  readWhen,
  registryCode,
  splitPriority,
  PRIORITY_BY_LEVEL,
  toggleFarmer,
  VISIT_TYPES,
  type AdvisoryQa,
  type PlanVisitResult,
  type PriorityLevel,
  type VisitPreset,
  EMPTY_PLAN_AREA,
  farmerDetailsProblem,
  newFarmerVisitDetails,
  type FarmerVisitDetails,
  visitGeoCodes,
  type PlanArea,
} from "./planVisit";

type Owner = { user: string; daId?: string };

// randomUUID needs a secure context (https or localhost); a plain-http deployment falls back to time + random.
const newOpId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

// Farmer search / selection (up to MAX_BATCH_FARMERS farmers), visit type and outcome state for the plan-visit form.
export function usePlanVisit(initial: Farmer[], preset: VisitPreset | undefined, kebele: string | null = null, area: PlanArea = EMPTY_PLAN_AREA) {
  const [selected, setSelected] = useState<Farmer[]>(() => initial.slice(0, MAX_BATCH_FARMERS));
  // Priority and its reason are asked on the form; a Priority-list preset fills them in, others start at Medium.
  const [priority, setPriority] = useState<PriorityLevel>(preset ? splitPriority(PRIORITY_BY_LEVEL[preset.level]).level : "Medium");
  const [priorityReason, setPriorityReason] = useState(preset?.reason ?? "");
  // Sent as notify_farmer_sms; ticked by default, the DA can untick it.
  const [notifySms, setNotifySms] = useState(true);
  const [visitType, setVisitType] = useState(preset && VISIT_TYPES.includes(preset.visitType) ? preset.visitType : VISIT_TYPES[0]);
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState(false);
  const [result, setResult] = useState<PlanVisitResult | null>(null);
  const [advisoryQa, setAdvisoryQa] = useState<AdvisoryQa[]>([{ id: 1, question: "", answer: "" }]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Every farmer's outcome of a batch plan, kept across retries; "batch" shows it in place of the form.
  const [batch, setBatch] = useState<BatchRow[] | null>(null);
  const [view, setView] = useState<"form" | "batch">("form");
  // Batch: each farmer's own date, time, duration and purpose (by farmer id), filled in on their card. Only the visit
  // type (with the priority and the SMS choice) is common to the batch. A farmer not yet touched starts from the
  // values the form opened with.
  const [ownDetails, setOwnDetails] = useState<Record<string, FarmerVisitDetails>>({});
  const [startDetails] = useState(newFarmerVisitDetails);
  const detailsOf = useCallback((farmer: Farmer) => ownDetails[farmer.id] ?? startDetails, [ownDetails, startDetails]);
  const setDetails = useCallback(
    (farmer: Farmer, patch: Partial<FarmerVisitDetails>) => setOwnDetails((prev) => ({ ...prev, [farmer.id]: { ...(prev[farmer.id] ?? startDetails), ...patch } })),
    [startDetails],
  );
  // Each farmer's plot reference and latitude / longitude (by farmer id), sent as plot_ref and location.
  const [locations, setLocations] = useState<Record<string, PlotLocation>>({});
  const setLocation = useCallback(
    (farmer: Farmer, patch: Partial<PlotLocation>) => setLocations((prev) => ({ ...prev, [farmer.id]: { ...(prev[farmer.id] ?? EMPTY_LOCATION), ...patch } })),
    [],
  );
  // A mobile number typed for a farmer the list has none for (by farmer id). Optional: without one the visit is still
  // planned and that farmer gets no SMS, as on a gathering.
  const [mobiles, setMobiles] = useState<TypedMobiles>({});
  const setMobile = useCallback((farmer: Farmer, value: string) => setMobiles((prev) => ({ ...prev, [farmer.id]: value })), []);
  // Farmers of the last plan who got no SMS because they have no number.
  const [noSms, setNoSms] = useState<string[]>([]);
  // Whose plan the batch went to, reused when a failed farmer is resubmitted from the result.
  const [owner, setOwner] = useState<Owner | null>(null);
  // One id per open form, suffixed per farmer: a retry after a timeout returns the visits already created instead of duplicates.
  const [clientOpId] = useState(newOpId);

  // A DA plans for themself (their Frappe User); an officer picks the DA whose plan the visit goes to.
  const user = useAuthStore((s) => s.user?.id);
  const isOfficer = useAuthStore((s) => s.role) !== "DA";
  const [assignee, setAssignee] = useState<ApiAgent | null>(null);
  // The DA list is read by DaPicker itself, only when its field is opened.

  // The farmers in the visit's Kebele, from GET /farmers (exact code, on the server; the caller's own farmers only, as
  // GET /farmers scopes them). The Kebele is the area's (the DA's own, or the one the officer picked), else the Kebele
  // of the DA the officer picked. An officer with neither is offered nothing, so nothing is read. Kept with the Kebele
  // it was read for, so a farmer list of another Kebele is never shown. The list is read page by page and fills in as
  // the pages arrive.
  const poolKebele = kebele ?? (isOfficer ? assignee?.kebele?.trim() || null : null);
  const nothingToRead = isOfficer && !poolKebele;
  const [farmerPool, setFarmerPool] = useState<{ kebele: string | null; farmers: Farmer[] } | null>(null);
  const [farmersError, setFarmersError] = useState<string | null>(null);
  useEffect(() => {
    if (nothingToRead) return;
    let current = true;
    listEveryFarmer({ filterBy: poolKebele ? { kebele_code: { eq: poolKebele } } : undefined }, (soFar) => {
      if (current) setFarmerPool({ kebele: poolKebele, farmers: soFar.map(apiFarmerToFarmer) });
      return current;
    }).catch((err: unknown) => current && setFarmersError(describeFarmerError(err)));
    return () => {
      current = false;
    };
  }, [poolKebele, nothingToRead]);
  const apiFarmers = farmerPool?.kebele === poolKebele ? farmerPool.farmers : null;

  const isFull = selected.length >= MAX_BATCH_FARMERS;

  const toggle = (farmer: Farmer) => setSelected((prev) => toggleFarmer(prev, farmer));
  const remove = (farmer: Farmer) => setSelected((prev) => prev.filter((f) => f.id !== farmer.id));

  // Search button / Enter: show the results list; a single hit is added straight away.
  const runSearch = () => {
    setSearched(true);
    if (term && matches.length === 1 && !selected.some((f) => f.id === matches[0].id)) toggle(matches[0]);
  };

  const changeQuery = (value: string) => {
    setQuery(value);
    setSearched(false);
  };

  // The farmers to pick from: null while loading. An officer who has chosen neither a Kebele nor a DA with a Kebele is
  // offered none.
  const pool: Farmer[] | null = nothingToRead ? [] : apiFarmers;
  const term = query.trim().toLowerCase();
  const matches = matchFarmers(term, pool ?? []);
  const emptyText =
    farmersError ??
    (nothingToRead
      ? assignee
        ? "This development agent has no Kebele. Choose a Kebele to list its farmers"
        : "Choose a Kebele or a development agent first"
      : pool
        ? "No farmer assigned"
        : "Loading farmers…");

  // Sends these farmers' own bodies (one batch call, or a single one for one farmer) and folds the outcome into the
  // batch result. An Advisory visit's questions go with it to the backend, which the farmer's Advisory tab reads.
  const send = async (rows: { farmer: Farmer; request: BatchVisitItem }[], by: Owner) => {
    const byId = new Map(rows.map((r) => [r.farmer.id, r.request]));
    const bodyOf = (f: Farmer) => byId.get(f.id)!;
    setSubmitting(true);
    const { planned, failed } = await planFarmers(
      rows.map((r) => r.farmer),
      by,
      bodyOf,
    );
    setSubmitting(false);
    setBatch((prev) =>
      mergeBatchRows(
        prev ?? [],
        planned.map((p) => ({ farmer: p.farmer, visitId: p.visit.name, when: formatWhen(bodyOf(p.farmer).date, bodyOf(p.farmer).time) })),
        failed.map((f) => ({ farmer: f.farmer, reason: f.reason, request: bodyOf(f.farmer) })),
      ),
    );
    setSelected(failed.map((f) => f.farmer));
    setView("batch");
  };

  // Plan / Schedule goes to POST /visits (one call; a batch for several farmers) and only succeeds once the backend has
  // every visit. Farmers whose visit failed stay selected so Plan can be pressed again.
  const finish = async () => {
    if (submitting) return;
    const when = readWhen();
    // Advisory Q&A is sent with the visit; rows without a question are dropped.
    const items = advisoryQa.filter((qa) => qa.question.trim()).map((qa) => ({ question: qa.question.trim(), answer: qa.answer.trim() }));
    const isAdvisory = visitType === ADVISORY_VISIT && items.length > 0;

    if (selected.length === 0) {
      setError("Select a farmer first.");
      return;
    }
    // The visit's `user` must be the owning DA's Frappe User: their login email for an officer's pick.
    let owner: Owner;
    if (isOfficer) {
      if (!assignee) {
        setError("Select the development agent this visit is for.");
        return;
      }
      // The DA's portal User from the DA list (or their registry email / own record).
      let email: string | null;
      setSubmitting(true);
      try {
        email = await agentEmail(assignee);
      } catch (err) {
        setError(`${assignee.full_name || assignee.da_id}'s registry record could not be read: ${describeFarmerError(err)}`);
        return;
      } finally {
        setSubmitting(false);
      }
      if (!email) {
        setError(`${assignee.full_name || assignee.da_id} has no portal user or email in the DA registry, so the visit cannot be assigned to them.`);
        return;
      }
      owner = { user: email, daId: assignee.da_id };
    } else if (user) {
      owner = { user };
    } else {
      setError("Your account could not be read. Sign in again and retry.");
      return;
    }
    // Every farmer needs a registered plot picked (a farmer with none cannot be visited), and the plot's latitude /
    // longitude must be in range before anything is sent.
    for (const f of selected) {
      if (!(locations[f.id] ?? EMPTY_LOCATION).plotRef) {
        const noPlot = "Pick the plot to visit. A farmer with no registered plot cannot be visited.";
        setError(selected.length > 1 ? `${f.name}: ${noPlot}` : noPlot);
        return;
      }
      const { error: bad } = parseLocation(locations[f.id] ?? EMPTY_LOCATION);
      if (bad) {
        setError(selected.length > 1 ? `${f.name}: ${bad}` : bad);
        return;
      }
    }
    // The SMS goes to the farmer's phone number (farmer_mobile): their own, else the one typed here. A farmer with
    // neither is still planned and gets no SMS, as on a gathering. A typed number must be a valid one.
    for (const f of selected) {
      const bad = farmerMobile(f) ? null : mobileProblem(mobiles[f.id] ?? "");
      if (bad) {
        setError(selected.length > 1 ? `${f.name}: ${bad}` : bad);
        return;
      }
    }
    // The visit's Region / Zone / Woreda / Kebele: the form's area, else the picked DA's own. The backend needs all four.
    const geo = visitGeoCodes(area, isOfficer ? assignee : null);
    if (!geo) {
      setError("Choose the Region, Zone, Woreda and Kebele of the visit.");
      return;
    }
    // One farmer: the form's own date, time, duration and purpose. A batch: each farmer's, from their card.
    const isBatch = selected.length > 1;
    if (isBatch) {
      for (const f of selected) {
        const bad = farmerDetailsProblem(detailsOf(f));
        if (bad) {
          setError(`${f.name}: ${bad}`);
          return;
        }
      }
    }
    const details = readVisitDetails();
    if (!isBatch && isPastTimeToday(details.date, details.time)) {
      setError("For today, pick the current time or later.");
      return;
    }
    const reason = priorityReason.trim();
    const requests = selected.map((f) => {
      const loc = locations[f.id] ?? EMPTY_LOCATION;
      const { location } = parseLocation(loc);
      const code = registryCode(f);
      const mobile = visitMobile(f, mobiles);
      const own = isBatch ? detailsOf(f) : null;
      const request: BatchVisitItem = {
        // A farmer from the farmers API sends its registry id; a sample farmer its mock registry code.
        farmer_id: code,
        farmer_name: f.name.trim(),
        date: own?.date ?? details.date,
        time: own?.time ?? details.time,
        visit_type: visitType,
        purpose: own ? own.purpose.trim() : details.purpose,
        duration_min: own?.duration_min ?? durationMinutes(details.duration),
        priority,
        ...(reason && { priority_reason: reason }),
        plot_ref: loc.plotRef,
        ...(loc.plotName && { plot_name: loc.plotName }),
        ...geo,
        ...(location && { location }),
        // The backend needs farmer_mobile with an SMS, so a farmer without a number is planned without one.
        notify_farmer_sms: notifySms && !!mobile,
        ...(mobile && { farmer_mobile: mobile }),
        ...(isAdvisory && { advisory_qa: items }),
        client_op_id: selected.length === 1 ? clientOpId : `${clientOpId}-${code}`,
      };
      return { farmer: f, request };
    });
    setError(null);
    setNoSms(notifySms ? selected.filter((f) => !visitMobile(f, mobiles)).map((f) => f.name) : []);

    // A batch shows every farmer's outcome; a failed farmer can be edited and resubmitted from there.
    if (selected.length > 1) {
      setOwner(owner);
      await send(requests, owner);
      return;
    }

    setSubmitting(true);
    const { planned, failed } = await planFarmers(selected, owner, () => requests[0].request);
    setSubmitting(false);
    if (failed.length > 0) {
      setError(`${failed[0].farmer.name}: ${failed[0].reason} Change the details and press Plan again.`);
      return;
    }
    const farmers = planned.map((p) => p.farmer);
    const visitIds = planned.map((p) => p.visit.name).filter(Boolean);
    setResult({ farmer: farmers.length > 0 ? joinNames(farmers.map((f) => f.name)) : undefined, when, visitId: visitIds.join(", ") || undefined, count: farmers.length });
  };

  // Batch result actions: drop a failed farmer, go back to the form to change the failed farmers' details, or resend.
  // Nothing left after discarding (every farmer had failed): back to an empty form.
  const keepRows = (keep: (r: BatchRow) => boolean) => setBatch((prev) => (prev && prev.some(keep) ? prev.filter(keep) : null));
  const discard = (farmer: Farmer) => {
    keepRows((r) => r.farmer.id !== farmer.id || !r.reason);
    setSelected((prev) => prev.filter((f) => f.id !== farmer.id));
  };
  const discardFailed = () => {
    keepRows((r) => !r.reason);
    setSelected([]);
  };
  const failedRows = (only?: Farmer) =>
    (batch ?? []).filter((r) => r.reason && r.request && (!only || r.farmer.id === only.id)).map((r) => ({ farmer: r.farmer, request: r.request! }));
  /** Sends one failed farmer again with the details edited on the result. */
  const resubmit = async (farmer: Farmer, request: BatchVisitItem) => {
    if (submitting || !owner) return;
    await send([{ farmer, request }], owner);
  };
  /** Sends every failed farmer again with their own (possibly edited) details. */
  const retryFailed = async () => {
    const rows = failedRows();
    if (submitting || !owner || rows.length === 0) return;
    await send(rows, owner);
  };

  return { priority, setPriority, priorityReason, setPriorityReason, notifySms, setNotifySms, mobiles, setMobile, noSms, locations, setLocation, detailsOf, setDetails, view, batch, discard, discardFailed, resubmit, retryFailed, isOfficer, assignee, setAssignee, selected, toggle, remove, isFull, visitType, setVisitType, advisoryQa, setAdvisoryQa, query, changeQuery, searched, term, matches, emptyText, runSearch, result, finish, submitting, error };
}
