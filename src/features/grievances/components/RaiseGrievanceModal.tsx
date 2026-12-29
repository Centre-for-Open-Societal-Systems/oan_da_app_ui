"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Dropdown, withPicked, type DropdownOption } from "@/components/ui/Dropdown";
import { LAZY_OPTIONS_LIMIT, useLazyOptions } from "@/components/ui/useLazyOptions";
import { Textarea } from "@/components/ui/Textarea";
import { Checkbox } from "@/components/ui/Checkbox";
import { Banner } from "@/components/ui/Banner";
import { cn, EMAIL_PATTERN } from "@/lib/utils";
import { logFailedRequest } from "@/lib/devLog";
import { useAuthStore } from "@/store/useAuthStore";
import {
  fetchGrievanceOptions,
  grievanceDescription,
  grievanceClassification,
  grievanceTypesOf,
  isVoiceNote,
  newClientOpId,
  otherCategoryOf,
  selfSubmitter,
  submitGrievance,
  toEthiopianMobile,
  type GrievanceOptions,
  type SubmitGrievanceResult,
} from "../api";
import { AreaPicker, type AreaSelection } from "@/features/geo";
import { useMyProfile, type DaProfile } from "@/features/profile";
import { apiFarmerToFarmer, describeFarmerError, listFarmers, type ApiFarmer } from "@/features/farmers";
import { GrievanceAttachments } from "./GrievanceAttachments";
import { VoiceNoteRecorder } from "./VoiceNoteRecorder";
import { MAX_EVIDENCE_FILES } from "../evidence";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Pre-selects "for a farmer" (when launched from a farmer profile). */
  farmerId?: string;
  /** The farmer's name when the caller already has it (the farmer profile); otherwise it is looked up by Farmer ID. */
  farmerName?: string;
  /** Called after the Grievance Service accepted (or queued) the grievance, e.g. to reload a list. */
  onSubmitted?: (result: SubmitGrievanceResult) => void;
}

/** The rule of a minimum-length field as its visible note; red once what is typed falls short. */
const minLengthNote = (value: string, min: number, prefix = "") => {
  const length = value.trim().length;
  return { hint: `${prefix}At least ${min} characters.`, hintTone: length > 0 && length < min ? ("error" as const) : ("muted" as const) };
};

type Result = { kind: "draft" } | { kind: "sent"; result: SubmitGrievanceResult };

const DA_SUBMITTER_TYPE = "Development Agent";
/** An email address as the form accepts it: something@domain.tld, no spaces. */
const EMAIL = EMAIL_PATTERN;
const SUBMITTER_TYPES_FALLBACK = ["Individual Farmer", "Cooperative", DA_SUBMITTER_TYPE, "FPO", "NGO", "Woreda/Kebele Body"];
/** The Grievance Service's min_description_length. */
const MIN_DESCRIPTION = 20;
/** A typed Farmer ID is looked up once it has this many characters, after typing pauses for the delay. */
const MIN_FARMER_ID_LOOKUP = 4;
const FARMER_LOOKUP_DEBOUNCE_MS = 400;
/** Rows asked for when looking up a Farmer ID: the exact match is picked from them. */
const FARMER_LOOKUP_PAGE_SIZE = 5;

/** A farmer of the caller's area as a Farmer ID option: the name, then the Farmer-ID and Kebele. */
const farmerOption = (f: ApiFarmer): DropdownOption => ({
  value: f.functional_record_id ?? "",
  label: f.record_name || f.functional_record_id || "",
  description: [f.functional_record_id, f.kebele_name].filter(Boolean).join(" · "),
});

// FR-12 / FR-12a: native raise form → POST /grievances → external case ID. When the Grievance Service is down
// DA Services queues the grievance and returns no ticket yet; it is forwarded once the service is back.
export function RaiseGrievanceModal({ isOpen, onClose, farmerId, farmerName, onSubmitted }: Props) {
  const role = useAuthStore((s) => s.role);
  const accountName = useAuthStore((s) => s.user?.name);
  const accountMobile = useAuthStore((s) => s.user?.mobile?.trim() || "");
  const agent = useAuthStore((s) => s.profile?.agent);
  // The signed-in user's own mobile comes from GET /me (user.mobile_number). Only an older backend without it, which
  // sends no DA record either, makes the form read GET /profile/my_profile for the name and mobile.
  const myProfile = useMyProfile(isOpen && !agent && !accountMobile);
  const myRecord: DaProfile | null = myProfile?.profile ?? null;
  const self = useMemo(() => {
    const fromRecord = selfSubmitter(agent ?? myRecord, accountName);
    return { name: fromRecord.name, mobile: accountMobile || fromRecord.mobile };
  }, [agent, myRecord, accountName, accountMobile]);

  const [forWhom, setForWhom] = useState<"farmer" | "me">(farmerId ? "farmer" : "me");
  // Fixed when launched from a farmer profile, otherwise typed in.
  const [farmerRef, setFarmerRef] = useState(farmerId ?? "");
  // The farmer's name from the Farmer Registry (GET /farmers?search_text=<Farmer ID>), for the typed-in Farmer ID.
  // Shown only: POST /grievances takes no farmer name.
  const [lookup, setLookup] = useState<{ ref: string; name: string | null } | null>(null);
  const typedRef = farmerRef.trim();
  const givenName = farmerName?.trim() && typedRef === (farmerId ?? "").trim() ? farmerName.trim() : "";
  // The Farmer ID is picked from the farmers of the caller's own area (GET /farmers is scoped by the backend): the
  // first page when the menu opens, typing searches the rest. Only farmers with a Farmer-ID (FR-…) can be picked.
  const farmerPick = useLazyOptions(
    "grievance-farmers",
    async (search) => (await listFarmers({ searchText: search, pageSize: LAZY_OPTIONS_LIMIT })).items.filter((f) => f.functional_record_id),
    describeFarmerError,
  );
  const [pickedFarmer, setPickedFarmer] = useState<ApiFarmer | null>(null);
  const pickFarmer = (ref: string) => {
    const row = farmerPick.items.find((f) => f.functional_record_id === ref) ?? null;
    setPickedFarmer(row);
    setFarmerRef(ref);
    setLookup({ ref, name: row ? apiFarmerToFarmer(row).name || null : null });
  };
  useEffect(() => {
    if (!isOpen || forWhom !== "farmer" || givenName || typedRef.length < MIN_FARMER_ID_LOOKUP || lookup?.ref === typedRef) return;
    let current = true;
    const timer = setTimeout(() => {
      listFarmers({ searchText: typedRef, pageSize: FARMER_LOOKUP_PAGE_SIZE }).then(
        ({ items }) => {
          if (!current) return;
          const row = items.find((f) => f.functional_record_id?.toLowerCase() === typedRef.toLowerCase());
          setLookup({ ref: typedRef, name: row ? apiFarmerToFarmer(row).name || null : null });
        },
        (err: unknown) => {
          logFailedRequest("Farmer ID lookup", err);
          if (current) setLookup({ ref: typedRef, name: null });
        },
      );
    }, FARMER_LOOKUP_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [isOpen, forWhom, givenName, typedRef, lookup]);
  const lookedUp = lookup?.ref === typedRef ? lookup : null;
  const resolvedFarmerName = givenName || lookedUp?.name || "";
  const farmerNameHint = givenName
    ? "From the farmer's profile."
    : typedRef.length < MIN_FARMER_ID_LOOKUP
      ? "Filled in from the Farmer ID."
      : !lookedUp
        ? "Looking up the Farmer ID…"
        : lookedUp.name
          ? "From the Farmer Registry."
          : "No farmer with this ID in your scope.";
  const [options, setOptions] = useState<GrievanceOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  // Submitter
  const [submitterType, setSubmitterType] = useState(SUBMITTER_TYPES_FALLBACK[0]);
  const [submitterName, setSubmitterName] = useState("");
  const [contactMobile, setContactMobile] = useState("");
  // Optional: sent as contact_email when filled.
  const [contactEmail, setContactEmail] = useState("");

  // Classification
  const [serviceCategory, setServiceCategory] = useState("");
  const [grievanceType, setGrievanceType] = useState("");
  // The category starts on the first one in the list; this tells a category the user picked from that default.
  const [categoryChosen, setCategoryChosen] = useState(false);

  // Administrative area: the Kebele from the Master Data picker (AreaPicker). The levels /me gives are locked; the rest are picked.
  const [kebeleCode, setKebeleCode] = useState("");
  const [kebeleName, setKebeleName] = useState("");
  const pickKebele = useCallback((area: AreaSelection | null) => {
    setKebeleCode(area?.kebele?.code ?? "");
    setKebeleName(area?.kebele?.name ?? "");
  }, []);
  // Bumped to start the picker afresh (its preset filled in again) when the form is cleared.
  const [pickerKey, setPickerKey] = useState(0);
  const clearArea = () => {
    pickKebele(null);
    setPickerKey((k) => k + 1);
  };

  // Content
  const [description, setDescription] = useState("");
  const [desiredOutcome, setDesiredOutcome] = useState("");
  const [consent, setConsent] = useState(true);
  const [anonymous, setAnonymous] = useState(false);
  /** Photos, voice notes (MP3) and documents sent with the grievance. */
  const [attachments, setAttachments] = useState<File[]>([]);
  /** The voice recording made on the form (MP3); sent as one of the grievance's files. */
  const [voiceNote, setVoiceNote] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [clientOpId, setClientOpId] = useState(newClientOpId);

  // Dropdown values + top geo level, loaded once the modal opens.
  useEffect(() => {
    if (!isOpen) return;
    let current = true;
    fetchGrievanceOptions()
      .then((o) => {
        if (!current) return;
        setOptions(o);
        setServiceCategory((c) => c || o.categories[0]?.value || "");
      })
      .catch((err: unknown) => current && setOptionsError(err instanceof Error ? err.message : "Could not load the grievance categories."));
    return () => {
      current = false;
    };
  }, [isOpen]);

  const minDescription = options?.minDescriptionLength ?? MIN_DESCRIPTION;
  // A voice note can stand in for the typed description.
  const hasVoiceNote = !!voiceNote || attachments.some(isVoiceNote);
  // A voice grievance the user has not classified goes under the service's "Other" category, and the form shows it.
  const otherCategory = otherCategoryOf(options);
  const autoOther = hasVoiceNote && !categoryChosen && !!otherCategory;
  const shownCategory = autoOther ? otherCategory : serviceCategory;
  const grievanceTypes = useMemo(() => grievanceTypesOf(options, shownCategory), [options, shownCategory]);
  // A type picked under another category is not carried over.
  const shownType = grievanceTypes.some((t) => t.value === grievanceType) ? grievanceType : "";
  const classification = grievanceClassification(options, shownCategory, shownType, hasVoiceNote);
  // With a voice note the type may stay empty when the category has an "Other" type to send in its place.
  const typeOptional = hasVoiceNote && !!grievanceClassification(options, shownCategory, "", true).type;

  const submitterTypes = options?.submitterTypes?.length ? options.submitterTypes : SUBMITTER_TYPES_FALLBACK;

  // A DA raising for themselves is the submitter: the type is fixed, and name and mobile come from their DA record.
  // A value the record does not hold stays editable, so the form can still be completed.
  const selfAsDa = forWhom === "me" && role === "DA";
  const daType = submitterTypes.find((t) => /development agent/i.test(t)) ?? DA_SUBMITTER_TYPE;
  const nameLocked = selfAsDa && !!self.name;
  // A record mobile the Grievance Service would refuse stays editable.
  const mobileLocked = selfAsDa && !!toEthiopianMobile(self.mobile);
  // On behalf of a farmer the submitter is you: Submitter name is your own name only (never joined with the farmer's;
  // the farmer goes as farmer_id), from your record and locked when it is known; the mobile is yours, from your record.
  const forFarmer = forWhom === "farmer";
  const onBehalf = forFarmer ? self.name : "";
  const onBehalfMobile = forFarmer && !!toEthiopianMobile(self.mobile);
  const effectiveType = selfAsDa ? daType : submitterType;
  const effectiveName = forFarmer ? onBehalf || submitterName : nameLocked ? self.name : submitterName;
  const effectiveMobile = mobileLocked || onBehalfMobile ? self.mobile : contactMobile;
  /** What is sent: +251 and the 9 digits; null until it is a valid Ethiopian mobile. */
  const mobileToSend = toEthiopianMobile(effectiveMobile);
  const mobileNote = mobileLocked || onBehalfMobile
    ? { hint: "From your DA record." }
    : { hint: "Ethiopian mobile, e.g. 0911234567.", hintTone: contactMobile.trim() && !mobileToSend ? ("error" as const) : ("muted" as const) };
  /** The email is optional; a filled one must read as an address. */
  const emailToSend = contactEmail.trim();
  const emailValid = !emailToSend || EMAIL.test(emailToSend);
  const emailNote = emailValid ? { hint: "Optional." } : { hint: "Enter a valid email address, e.g. name@example.org.", hintTone: "error" as const };

  const chooseFor = (whom: "farmer" | "me") => {
    setForWhom(whom);
    clearArea();
  };

  const reset = () => {
    setDescription(""); setDesiredOutcome("");
    setSubmitterName(""); setContactMobile(""); setContactEmail(""); setFarmerRef(farmerId ?? ""); setPickedFarmer(null); setLookup(null);
    setGrievanceType(""); setCategoryChosen(false); clearArea();
    setConsent(true); setAnonymous(false); setAttachments([]); setVoiceNote(null);
    setError(null); setResult(null);
    setClientOpId(newClientOpId());
  };

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const sent = await submitGrievance({
        // The form has no Subject (DA-619), as on the Grievance Service's own form, but POST /grievances still asks for
        // one: the grievance type's name is sent, which is what the lists show as a grievance's title.
        subject: classification.typeLabel,
        description: grievanceDescription(description, hasVoiceNote, minDescription),
        raised_for: forWhom === "farmer" ? "Farmer" : "Self",
        farmer_id: forWhom === "farmer" ? farmerRef.trim() : undefined,

        submitter_type: effectiveType,
        submitter_name: effectiveName.trim(),
        contact_mobile: mobileToSend ?? "",
        ...(emailToSend ? { contact_email: emailToSend } : {}),
        administrative_area: kebeleCode.trim(),
        administrative_unit: kebeleName.trim(),
        service_category: classification.category,
        grievance_type: classification.type,
        desired_outcome: desiredOutcome.trim(),
        consent_given: consent ? 1 : 0,
        is_anonymous: anonymous ? 1 : 0,

        client_op_id: clientOpId,
      }, voiceNote ? [...attachments, voiceNote] : attachments);
      setResult({ kind: "sent", result: sent });
      onSubmitted?.(sent);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit the grievance. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const close = () => {
    reset();
    onClose();
  };

  const canSubmit =
    (forWhom !== "farmer" || !!farmerRef.trim()) &&
    (hasVoiceNote || description.trim().length >= minDescription) &&
    // The service's lists must have loaded: the category and type sent are always ones it offers.
    !!options &&
    !!classification.category &&
    !!classification.type &&
    effectiveName.trim().length >= 2 &&
    !!mobileToSend &&
    emailValid &&
    !!kebeleCode &&
    !!kebeleName &&
    !submitting;
  const reference = result?.kind === "sent" ? result.result.ticket_number ?? result.result.ticket_id : null;
  const queued = result?.kind === "sent" && result.result.sync_state === "pending";
  /** The status PIN, for a grievance the service filed as sensitive only. */
  const statusPin = result?.kind === "sent" && result.result.is_sensitive ? result.result.status_pin : null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Raise a Grievance"
      subtitle="Submitted to the external OAN Grievance Service — triage, response and closure happen there."
      size="xl"
      bodyClassName="p-4 sm:p-6"
      icon={
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-green/20 bg-emerald-50 text-brand-green shadow-xs">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <line x1="9" y1="10" x2="15" y2="10" />
            <line x1="12" y1="7" x2="12" y2="13" />
          </svg>
        </div>
      }
      footer={result ? <Button variant="brand" onClick={close}>Done</Button> : (
        <>
          <Button variant="outline" onClick={close} disabled={submitting}>Cancel</Button>
          <Button variant="brandOutline" onClick={() => setResult({ kind: "draft" })} disabled={submitting}>Save draft</Button>
          <Button variant="brand" disabled={!canSubmit} onClick={submit} className="gap-2">
            {submitting ? "Submitting…" : "Submit"}
          </Button>
        </>
      )}
    >
      {result ? (
        <div className="flex flex-col gap-3">
          {result.kind === "draft" ? (
            <Banner tone="info" title="Draft kept on this device">Open Raise grievance again to finish and submit it.</Banner>
          ) : queued ? (
            <Banner tone="warning" title="Queued for the Grievance Service">
              {result.result.message ?? "The Grievance Service is temporarily unavailable."} It is forwarded automatically; the external case ID is assigned then.
            </Banner>
          ) : (
            <Banner tone="success" title="Submitted to the Grievance Service">
              External case ID {reference}. Status is sourced from the Grievance Service; the submitter is notified on every change.
            </Banner>
          )}
          {/* A sensitive grievance (the service's is_sensitive, e.g. a staff conduct category) is opened only through
              the link the service sends its submitter, with this PIN. Shown once, here; it is not kept after Done. */}
          {statusPin && (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-5 text-center">
              <p className="flex items-center gap-2 text-[12.5px] font-bold uppercase tracking-[0.12em] text-rose-700">
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="7.5" cy="15.5" r="5.5" />
                  <path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3" />
                </svg>
                Your status PIN
              </p>
              <p className="font-mono text-[30px] font-bold tracking-[0.3em] text-ink" aria-label={`Status PIN ${statusPin.split("").join(" ")}`}>
                {statusPin}
              </p>
              <p className="max-w-md text-[13px] leading-relaxed text-rose-800">
                Keep this PIN private. You&rsquo;ll get a link by SMS or email; open it and enter this PIN to view your grievance.
              </p>
            </div>
          )}
          {result.kind === "sent" && (
            <p className="text-[13px] text-ink-soft">
              Reference: <span className="font-mono font-medium text-ink">{reference ?? result.result.queue_ref ?? "queued"}</span>
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {error && <Banner tone="error" title="Grievance not submitted">{error}</Banner>}
          {optionsError && <Banner tone="warning" title="Categories unavailable">{optionsError}</Banner>}

          {/* Segmented Tab Switcher */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1.5 shadow-2xs">
            <button
              type="button"
              onClick={() => chooseFor("farmer")}
              className={cn(
                "flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all cursor-pointer",
                forWhom === "farmer"
                  ? "bg-white text-brand-green shadow-xs border border-gray-200/60"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/50",
              )}
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span className="truncate">
                <span className="hidden min-[420px]:inline">On behalf of a </span>Farmer
              </span>
            </button>
            <button
              type="button"
              onClick={() => chooseFor("me")}
              className={cn(
                "flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all cursor-pointer",
                forWhom === "me"
                  ? "bg-white text-brand-green shadow-xs border border-gray-200/60"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/50",
              )}
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span className="truncate">For myself</span>
            </button>
          </div>

          {/* Submitter details section */}
          {forWhom === "farmer" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Farmer ID" htmlFor="grv-farmer-id" required hint={farmerId ? "From the farmer's profile." : farmerPick.error ?? "A farmer of your area."} hintTone={!farmerId && farmerPick.error ? "error" : "muted"}>
                {farmerId ? (
                  <Input id="grv-farmer-id" value={farmerRef} disabled placeholder="FR-…" />
                ) : (
                  <Dropdown
                    id="grv-farmer-id"
                    searchable
                    className="w-full"
                    value={farmerRef}
                    disabled={submitting}
                    onChange={pickFarmer}
                    options={withPicked(farmerPick.items.map(farmerOption), pickedFarmer && farmerOption(pickedFarmer))}
                    onSearch={farmerPick.onSearch}
                    placeholder="Select farmer…"
                    searchPlaceholder="Search name, Farmer-ID or phone…"
                    noResultsText={farmerPick.loading ? "Loading farmers…" : (farmerPick.error ?? "No farmer found in your area")}
                  />
                )}
              </FormField>
              {/* Read-only: the farmer's name for the typed Farmer ID, from the farmer profile or the Farmer Registry. */}
              <FormField label="Farmer name" htmlFor="grv-farmer-name" hint={farmerNameHint} hintTone={lookedUp && !lookedUp.name && !givenName ? "error" : "muted"}>
                <Input id="grv-farmer-name" value={resolvedFarmerName} disabled readOnly placeholder="—" />
              </FormField>
              <FormField label="Submitter type" htmlFor="grv-subtype" required>
                <Select id="grv-subtype" value={effectiveType} disabled={selfAsDa} onChange={(e) => setSubmitterType(e.target.value)}>
                  {(selfAsDa ? [daType] : submitterTypes).map((t) => <option key={t}>{t}</option>)}
                </Select>
              </FormField>
              <FormField
                label="Submitter name"
                htmlFor="grv-subname"
                required
                {...(onBehalf ? { hint: "Your name, from your DA record." } : minLengthNote(submitterName, 2))}
              >
                <Input id="grv-subname" value={effectiveName} disabled={!!onBehalf} onChange={(e) => setSubmitterName(e.target.value)} placeholder="Your full name" />
              </FormField>
              <FormField label="Contact mobile" htmlFor="grv-mobile" required {...mobileNote}>
                <Input id="grv-mobile" value={effectiveMobile} disabled={onBehalfMobile} onChange={(e) => setContactMobile(e.target.value)} placeholder="09xxxxxxxx" inputMode="tel" />
              </FormField>
              <FormField label="Email" htmlFor="grv-email" {...emailNote}>
                <Input id="grv-email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="name@example.org" inputMode="email" autoComplete="email" />
              </FormField>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {selfAsDa && (
                <div className="flex items-center gap-2.5 rounded-lg border border-brand-green/20 bg-emerald-50/60 px-3.5 py-2 text-xs text-brand-green">
                  <svg className="h-4 w-4 shrink-0 text-brand-green" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                  <span>Raising grievance as logged-in Development Agent. Submitter details are sourced from your DA record.</span>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField label="Submitter type" htmlFor="grv-subtype" required>
                  <Select id="grv-subtype" value={effectiveType} disabled={selfAsDa} onChange={(e) => setSubmitterType(e.target.value)}>
                    {(selfAsDa ? [daType] : submitterTypes).map((t) => <option key={t}>{t}</option>)}
                  </Select>
                </FormField>
                <FormField label="Submitter name" htmlFor="grv-subname" required {...(nameLocked ? { hint: "From your DA record." } : minLengthNote(submitterName, 2))}>
                  <Input id="grv-subname" value={effectiveName} disabled={nameLocked} onChange={(e) => setSubmitterName(e.target.value)} placeholder="Full name" />
                </FormField>
                <FormField label="Contact mobile" htmlFor="grv-mobile" required {...mobileNote}>
                  <Input id="grv-mobile" value={effectiveMobile} disabled={mobileLocked} onChange={(e) => setContactMobile(e.target.value)} placeholder="09xxxxxxxx" inputMode="tel" />
                </FormField>
                <FormField label="Email" htmlFor="grv-email" {...emailNote}>
                  <Input id="grv-email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="name@example.org" inputMode="email" autoComplete="email" />
                </FormField>
              </div>
            </div>
          )}

          {/* Classification */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Service category" htmlFor="grv-cat" required {...(autoOther ? { hint: "Set to Other for a voice recording. Choose another category if you know it." } : {})}>
              <Select id="grv-cat" value={shownCategory} disabled={!options} onChange={(e) => { setServiceCategory(e.target.value); setCategoryChosen(true); setGrievanceType(""); }}>
                {!options && <option value="">Loading…</option>}
                {options?.categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </Select>
            </FormField>
            <FormField label="Grievance type" htmlFor="grv-type" required={!typeOptional} {...(typeOptional && !shownType ? { hint: "Optional with a voice recording: left empty, it is sent as Other." } : {})}>
              <Select id="grv-type" value={shownType} disabled={grievanceTypes.length === 0} onChange={(e) => setGrievanceType(e.target.value)}>
                <option value="">{grievanceTypes.length === 0 ? "—" : "Select…"}</option>
                {grievanceTypes.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
            </FormField>
          </div>

          <AreaPicker key={pickerKey} depth="kebele" required hideLocked idPrefix="grv" onChange={pickKebele} />

          <VoiceNoteRecorder value={voiceNote} onChange={setVoiceNote} disabled={submitting} full={attachments.length >= MAX_EVIDENCE_FILES} />
          <FormField label="Describe your grievance" htmlFor="grv-desc" required={!hasVoiceNote} {...(hasVoiceNote ? { hint: "Optional: a voice recording is attached." } : minLengthNote(description, minDescription, "Or record a voice note above. "))}>
            <Textarea id="grv-desc" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What happened, where, and when" />
          </FormField>
          <GrievanceAttachments files={attachments} onChange={setAttachments} disabled={submitting} limit={MAX_EVIDENCE_FILES - (voiceNote ? 1 : 0)} />
          <FormField label="What would you like us to do?" htmlFor="grv-outcome">
            <Textarea id="grv-outcome" rows={2} value={desiredOutcome} onChange={(e) => setDesiredOutcome(e.target.value)} placeholder="What resolution the submitter is seeking" />
          </FormField>

          <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface/60 p-3.5 sm:p-4">
            <label htmlFor="grievance-consent" className="flex items-start gap-2.5 text-[13.5px] text-ink cursor-pointer select-none">
              <span className="mt-0.5 shrink-0"><Checkbox id="grievance-consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} /></span>
              <span>The submitter consents to sharing this grievance with the Grievance Service.</span>
            </label>
            <label htmlFor="grievance-anonymous" className="flex items-start gap-2.5 text-[13.5px] text-ink cursor-pointer select-none">
              <span className="mt-0.5 shrink-0"><Checkbox id="grievance-anonymous" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} /></span>
              <span>Submit anonymously (hide the submitter&rsquo;s identity in reports).</span>
            </label>
          </div>

          {!canSubmit && !submitting && <p className="text-[12.5px] text-muted">Complete every field marked * to enable Submit.</p>}
        </div>
      )}
    </Modal>
  );
}
