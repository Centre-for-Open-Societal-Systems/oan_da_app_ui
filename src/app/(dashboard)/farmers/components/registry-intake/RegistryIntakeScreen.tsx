"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BackLink } from "@/components/ui/BackLink";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dropdown, withPicked, type DropdownOption } from "@/components/ui/Dropdown";
import { Input } from "@/components/ui/Input";
import { SegmentTabs } from "@/components/ui/SegmentTabs";
import { useLazyOptions } from "@/components/ui/useLazyOptions";
import { ApiError } from "@/lib/api";
import { readDraft, removeDraft, writeDraft } from "@/lib/drafts";
import { cn } from "@/lib/utils";
import {
  buildSectionRecords,
  changeField,
  clusterPlanPatch,
  clusterPlansOf,
  dateOrderErrors,
  heldClusterPlan,
  overlookedPlan,
  planPatch,
  refusesPlan,
  yesValue,
  planQuestion,
  deriveValues,
  describeIntakeSubmitError,
  describeRegistryIntakeError,
  emptyValues,
  fieldId,
  fillKnownValues,
  knownFieldNames,
  formHasLandPicker,
  isFieldVisible,
  loadPlans,
  newRowValues,
  planKey,
  planLockedColumns,
  planQuery,
  pickerChoices,
  seasonDatesPatch,
  sectionLists,
  sectionOfError,
  submitIntake,
  useIntakeCatalogs,
  useIntakeForm,
  useIntakeFormOptions,
  validateIntake,
  wantsPlan,
  withoutSections,
  type ApiIntakeFormOption,
  type EarlierStageRegisters,
  type IntakeErrors,
  type IntakeField,
  type IntakeForm,
  type IntakeLand,
  type IntakeProgress,
  type IntakeRow,
  type IntakeSection,
  type IntakeValues,
} from "@/features/registryIntake";
import { SectionCard } from "../../[id]/components/SectionCard";
import {
  IntakeClusterPlanChoice,
  IntakeFieldInput,
  IntakeGeoPicker,
  IntakeLandPicker,
  IntakeOverlookedPlan,
  IntakePlanPicker,
  IntakePointPicker,
  IntakeSowingPicker,
  plansOf,
  type IntakeLandsState,
  type IntakePlansState,
} from "./IntakeFields";

/** One subject of the pick list: their id, their name and a line about them (phone, place). */
export interface IntakeSubjectOption {
  id: string;
  name: string;
  detail?: string;
  /** What the subject's registry holds for fields of the live form, by field name (their Fayda ID): see IntakeSubjectKnown. */
  values?: IntakeSubjectKnown["values"];
}

/**
 * Who the subject is, as their registry has them. `values` are put into those fields of the form's one-row sections
 * when the form starts, as the subject's id is: shown read-only when the value fits the field's pattern, still editable
 * when it does not (the user can put it right) or when the registry holds nothing.
 */
export interface IntakeSubjectKnown {
  name?: string;
  values?: Record<string, string | null | undefined>;
}

/** Who a form is about, when it starts by picking them: which field of the live form names them, and where they are found. */
export interface IntakeSubject {
  /** "Farmer": the word for the subject on the screen. */
  label: string;
  /**
   * "Farmer ID": the subject's id as the find step names it. That step is shown before the live form is read, so it
   * cannot take the label from the form.
   */
  idLabel: string;
  /** The form field that holds the subject's id. Its label, placeholder and pattern come from the live form. */
  field: string;
  /**
   * The subject where they are registered, when that is another registry than the form's (a farmer in the Farmer
   * Registry): null when they are not there, and the form is not started. Leave out to start a form for any id.
   */
  find?: (id: string) => Promise<IntakeSubjectKnown | null>;
  /**
   * The subjects the signed-in user may start the form for, narrowed by the text typed (name, id or phone). When
   * given, the subject is picked from a searchable dropdown of these instead of typing their id.
   */
  list?: (search: string) => Promise<IntakeSubjectOption[]>;
  /**
   * The subject's plots (the Holdings and Plots of a farmer), for a form with a land picker (oan-land-picker): read
   * once the form is open, and offered by the picker. Leave out and the picker only takes a typed Land ID.
   */
  lands?: (subjectId: string) => Promise<IntakeLand[]>;
}

export interface RegistryIntakeScreenProps {
  /** The form_name of GET /registry_intake_form (livestock, cropsown). */
  formName: string;
  title: string;
  intro: string;
  /** Leave out for a form that is not about one subject: it then opens straight away. */
  subject?: IntakeSubject;
  /**
   * What the screen already knows, by field name of the live form (the signed-in user's name and mobile for the
   * surveyor's fields): put into those fields, which are shown read-only, also when the value is blank (the field is
   * then empty). A field the form does not have is ignored.
   */
  known?: Record<string, string | null | undefined>;
  /**
   * The registers of the survey's earlier stages, by the stage names its forms use (oan-earlier-stages: planning): a
   * cultivation row that answers "Is there an approved plan?" with Yes is filled from the farmer's plan read from them.
   */
  earlierStages?: EarlierStageRegisters;
  /**
   * Sections of the registry form this survey does not ask, by section title or id: they are not shown as steps and
   * nothing of them is sent (see withoutSections).
   */
  hiddenSections?: readonly string[];
}

/**
 * How a draft's registry progress is kept. A draft written by an earlier way of submitting may hold a parent row the
 * registry no longer accepts: its values are still good, its progress is not, so the form is sent as a new submission.
 */
const DRAFT_VERSION = 3;

/**
 * The progress of a draft that can still be used. A draft of the current way is used as it is. One written when each
 * part of the form's own register row was saved alone holds a row with only its last part in it: those parts are sent
 * again (with the whole row, onto the same row), and what already links to that row stays saved. An older one starts
 * a new submission.
 */
function usableProgress(form: IntakeForm, draft: Draft): IntakeProgress | null {
  if (!draft.progress || draft.version === DRAFT_VERSION) return draft.progress;
  if (draft.version !== 2) return null;
  const parts = new Set(form.sections.filter((s) => !s.isList && s.registerId === form.registerId).map((s) => s.id));
  return { ...draft.progress, saved: draft.progress.saved.filter((id) => !parts.has(id)) };
}

interface Draft {
  version?: number;
  formId: string;
  /** The subject the draft is for; a draft of another subject is not picked up. */
  subject?: string;
  values: IntakeValues;
  progress: IntakeProgress | null;
  savedAt: string;
}

interface Found {
  id: string;
  name: string;
  /** Fields filled from the subject's registry and shown read-only, as the id is. */
  locked: string[];
}

/** Whether a value fits the field's pattern (a pattern this browser cannot read lets it through). */
function fitsPattern(field: IntakeField, value: string): boolean {
  try {
    return !field.pattern || new RegExp(field.pattern).test(value);
  } catch {
    return true;
  }
}

type Notice = { tone: "success" | "info" | "error"; title: string; body?: string };

const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const initials = (name: string) => name.split(" ").filter(Boolean).map((n) => n[0]).slice(0, 2).join("").toUpperCase() || "—";

/** Why a picker has nothing to offer: its rows are the entries of another step, named by one of that step's fields. */
function emptyPickerHint(form: IntakeForm, field: IntakeField): string | undefined {
  const source = form.sections.find((s) => s.id === field.autofill?.sourceSectionId);
  if (!source) return undefined;
  const named = source.fields.find((f) => f.name === field.autofill?.matchField)?.label;
  return `Nothing to choose yet. Add an entry under "${source.title}"${named ? ` and fill its ${named}` : ""}: it then shows here.`;
}

function RowCard({ title, index, onRemove, children }: { title: string; index: number; onRemove?: () => void; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-2xs transition-all duration-200 hover:border-slate-300 hover:shadow-xs">
      <div
        role="presentation"
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn("flex cursor-pointer select-none items-center justify-between px-4 py-2.5 transition-colors sm:px-5", isOpen ? "border-b border-line bg-slate-50/80 hover:bg-slate-100/70" : "bg-white hover:bg-slate-50")}
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-6 min-w-6 items-center justify-center rounded-md border border-emerald-200/80 bg-emerald-50 px-1.5 text-[11px] font-bold text-brand-green shadow-2xs">#{index + 1}</span>
          <h4 className="text-[14px] font-bold tracking-tight text-ink">{title}</h4>
        </div>
        <div className="flex items-center gap-2" role="presentation" onClick={(e) => e.stopPropagation()}>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200/60 bg-rose-50 px-2.5 py-1 text-[12px] font-semibold text-rose-600 shadow-2xs transition-all hover:bg-rose-100 hover:text-rose-700 active:scale-95"
            >
              Remove
            </button>
          )}
          <button
            type="button"
            aria-label={isOpen ? `Collapse ${title}` : `Expand ${title}`}
            aria-expanded={isOpen}
            onClick={() => setIsOpen((prev) => !prev)}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-2xs transition-all hover:border-brand-green/60 hover:text-brand-green active:scale-90"
          >
            <svg className={cn("h-4 w-4 transition-transform duration-250 ease-in-out", isOpen ? "rotate-180 text-brand-green" : "rotate-0 text-slate-400")} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        </div>
      </div>
      {isOpen && <div className="bg-white p-4 sm:p-5">{children}</div>}
    </div>
  );
}

function Modal({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return createPortal(
    <div className="fixed inset-0 z-[100] flex animate-fade-in items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className={cn("w-full animate-scale-in overflow-hidden rounded-2xl border border-line bg-white shadow-2xl", wide ? "max-w-2xl" : "max-w-sm")}>{children}</div>
    </div>,
    document.body,
  );
}

function SubjectBadge({ found }: { found: Found }) {
  return (
    <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-green to-emerald-700 text-[16px] font-bold text-white shadow-xs">{initials(found.name)}</div>
      <div className="min-w-0">
        <h3 className="truncate text-[17px] font-bold text-ink sm:text-[18px]">{found.name}</h3>
        <p className="mt-0.5 truncate text-[13px] text-muted sm:text-[13.5px]">{found.id}</p>
      </div>
    </div>
  );
}

/** The subject picked on the find step: their id and what their registry holds (`known`), when it was looked up. */
interface SubjectPick {
  id: string;
  name: string;
  known?: IntakeSubjectKnown | null;
}

/**
 * Why the farmer's lands could not be read. A farmer the Farmer Registry does not hold (404) is said as such; anything
 * else as the registry call's own message.
 */
function describeLandsError(err: unknown): string {
  if (err instanceof ApiError && err.status === 404) return "The Farmer Registry shows you no active farmer with this Farmer ID; check the Farmer ID, or ask your supervisor.";
  return describeRegistryIntakeError(err);
}

/** What a picked intake form is called on the screen: its description, else its mnemonic, else its id. */
const formLabelOf = (f: ApiIntakeFormOption) => f.form_description?.trim() || f.form_mnemonic?.trim() || f.form_id;

/**
 * A registry intake form drawn from the registry's own definition. The screen opens on its start step and reads only
 * the survey's intake forms (GET /get_all_intake_forms?form_name=). A form about one subject finds them first; beside
 * them, "Continue" opens the survey's one form, or a dropdown of its forms (by description) opens the one picked. Only
 * then is that form read (GET /registry_intake_form?form_id=&form_name=, again on every opening): its sections, fields
 * and rules, with Master Data for the dropdown and place lists, each section one step. The subject's id goes into the
 * form field that names them. Submit saves the sections to the registry one by one (POST /registry_intake_form) and
 * finalizes the draft. "Save draft" keeps the form in this browser; nothing reaches the registry until Submit.
 */
export function RegistryIntakeScreen(props: RegistryIntakeScreenProps) {
  const { title, intro, subject } = props;
  const forms = useIntakeFormOptions(props.formName);
  const formList = useMemo(() => (forms.status === "ready" ? forms.forms : []), [forms]);
  const [chosenFormId, setChosenFormId] = useState<string | null>(null);
  // The form to open: the only one there is, else the one picked from the dropdown.
  const chosenForm = formList.length === 1 ? formList[0] : (formList.find((f) => f.form_id === chosenFormId) ?? null);
  const formId = chosenForm?.form_id ?? null;

  const [pick, setPick] = useState<SubjectPick | null>(null);
  // How many times the form was opened: each "Continue" reads the registry form again.
  const [opened, setOpened] = useState(0);
  const [open, setOpen] = useState(false);
  const loaded = useIntakeForm(props.formName, formId, open ? opened : null);
  const loadedForm = loaded.status === "ready" ? loaded.form : null;
  const form = useMemo(() => loadedForm && withoutSections(loadedForm, props.hiddenSections), [loadedForm, props.hiddenSections]);

  // Opens the form `id`: "Continue" for a survey with one form, picking it in the dropdown for one with several. Each
  // opening reads the registry form again.
  const openForm = (id: string) => {
    setChosenFormId(id);
    setOpened((n) => n + 1);
    setOpen(true);
  };
  // Back to the start step: with the subject still picked ("Back"), or with nothing picked ("Change", "Start over").
  // The form dropdown is emptied, so picking the same form again opens it again.
  const backToFind = (keepPick: boolean) => {
    setOpen(false);
    setChosenFormId(null);
    if (!keepPick) setPick(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!open || !chosenForm) {
    return (
      <SubjectStep
        title={title}
        intro={intro}
        subject={subject}
        formName={props.formName}
        forms={forms}
        pick={pick}
        onPick={setPick}
        onOpen={openForm}
      />
    );
  }
  if (loaded.status === "idle" || loaded.status === "loading") {
    return <Card className="px-5 py-8 text-center text-[14px] text-muted shadow-card">Loading the {title} form from the registry…</Card>;
  }
  if (loaded.status === "error") {
    return (
      <div className="flex flex-col gap-4">
        <BackLink onClick={() => backToFind(true)} />
        <Banner tone="error" title={`${title} form not available`}>
          {loaded.message}
        </Banner>
        <div>
          <Button type="button" variant="brand" onClick={loaded.reload} className="px-6 font-semibold">
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (!form) return null;
  return <LoadedForm key={`${chosenForm.form_id}:${opened}`} {...props} form={form} formId={chosenForm.form_id} formLabel={formLabelOf(chosenForm)} pick={pick} onBack={backToFind} />;
}

interface SubjectStepProps {
  title: string;
  intro: string;
  subject?: IntakeSubject;
  formName: string;
  /** The survey's intake forms (GET /get_all_intake_forms). */
  forms: ReturnType<typeof useIntakeFormOptions>;
  pick: SubjectPick | null;
  onPick: (pick: SubjectPick | null) => void;
  /** Opens the intake form with this form_id. */
  onOpen: (formId: string) => void;
}

/**
 * The start step: for a form about one subject, finding them (pick from the list, or type their id). Once they are
 * found, the survey's intake forms are offered beside them: "Continue" when there is one form, a dropdown by
 * description when there are several, and picking one opens it. Nothing of the registry form itself is read here.
 */
function SubjectStep({ title, intro, subject, formName, forms, pick, onPick, onOpen }: SubjectStepProps) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // The pick list is read when the dropdown opens and searched on the server as the user types.
  const listSubjects = subject?.list;
  const subjectList = useLazyOptions<IntakeSubjectOption>(`intake-subject:${formName}`, (text) => (listSubjects ? listSubjects(text) : Promise.resolve([])), describeRegistryIntakeError);
  const picked: DropdownOption | null = pick ? { value: pick.id, label: pick.name } : null;
  const subjectOptions = withPicked(
    subjectList.items.map((o) => ({ value: o.id, label: o.name, description: [o.id, o.detail].filter(Boolean).join(" · ") })),
    picked,
  );

  // A typed id: looked up where the subject is registered (when the subject says where); the form's own pattern for the
  // id is checked once the form is read.
  const search = async () => {
    if (!subject || searching) return;
    const id = query.trim();
    setSearchError(null);
    onPick(null);
    if (!id) {
      setSearchError(`Enter the ${subject.idLabel}.`);
      return;
    }
    setSearching(true);
    try {
      const known = subject.find ? await subject.find(id) : undefined;
      if (known === null) {
        setSearchError(`No ${subject.label.toLowerCase()} found with ID "${id}".`);
        return;
      }
      onPick({ id, name: known?.name || subject.label, known });
    } catch (err) {
      setSearchError(err instanceof ApiError && err.status === 404 ? `No ${subject.label.toLowerCase()} found with ID "${id}".` : describeRegistryIntakeError(err));
    } finally {
      setSearching(false);
    }
  };

  const formList = forms.status === "ready" ? forms.forms : [];
  // What opens the form, beside the subject found: "Continue" for the survey's one form, a dropdown of its forms (by
  // description, value form_id) when there are several. Picking a form opens it.
  const opener =
    forms.status === "loading" ? (
      <p className="text-[13px] text-muted">Loading the forms…</p>
    ) : forms.status !== "ready" || formList.length === 0 ? null : formList.length === 1 ? (
      <Button type="button" variant="brand" className="w-full justify-center px-6 py-2.5 text-[14px] font-semibold sm:w-auto" onClick={() => onOpen(formList[0].form_id)}>
        Continue →
      </Button>
    ) : (
      <div className="w-full sm:w-72">
        <Dropdown
          id="intake-form"
          value=""
          options={formList.map((f) => ({ value: f.form_id, label: formLabelOf(f) }))}
          placement="below"
          placeholder="Select form"
          onChange={(id) => id && onOpen(id)}
        />
      </div>
    );
  // Why no form can be opened: the forms could not be read, or the survey has none.
  const formProblem =
    forms.status === "error" ? (
      <Banner tone="error" title={`${title} forms not available`}>
        <span>{forms.message} </span>
        <button type="button" onClick={forms.reload} className="font-semibold underline">
          Try again
        </button>
      </Banner>
    ) : forms.status === "ready" && formList.length === 0 ? (
      <Banner tone="error" title={`${title} form not available`}>
        No {title} form is set up in the registry. Contact your administrator.
      </Banner>
    ) : null;

  return (
    <div className="flex w-full flex-col gap-4">
      <BackLink href="/dashboard" />
      <Card className="px-5 py-5 shadow-card">
        <h1 className="text-[20px] font-bold tracking-tight text-ink sm:text-[22px]">{title}</h1>
        <p className="mt-1 text-[13.5px] text-ink-soft">{intro}</p>
      </Card>

      {subject && (
        <SectionCard
          title={`Find ${subject.label}`}
          description={subject.list ? `Pick the ${subject.label.toLowerCase()} from your list, or type a name or ${subject.idLabel} in the box to search.` : `Enter the ${subject.idLabel} to start the form.`}
        >
          <div className="flex flex-col gap-3">
            {subject.list ? (
              <div className="flex flex-col gap-2">
                <label htmlFor="intake-subject" className="text-[14px] font-medium text-ink">
                  {subject.label} <span className="text-danger">*</span>
                </label>
                <Dropdown
                  id="intake-subject"
                  value={picked?.value ?? ""}
                  options={subjectOptions}
                  searchable
                  placement="below"
                  onSearch={subjectList.onSearch}
                  placeholder={`Select ${subject.label.toLowerCase()}`}
                  searchPlaceholder={`Search name or ${subject.idLabel}…`}
                  noResultsText={subjectList.loading ? "Loading…" : `No ${subject.label.toLowerCase()} found`}
                  onChange={(id) => {
                    const option = subjectOptions.find((o) => o.value === id);
                    if (!option) return;
                    setQuery("");
                    setSearchError(null);
                    // Picked from the list: who they are is known already, so they are not looked up again.
                    const item = subjectList.items.find((o) => o.id === id);
                    onPick({ id: option.value, name: option.label, known: { name: option.label, values: item?.values } });
                  }}
                />
                {subjectList.error && <p className="text-[13px] text-danger">{subjectList.error}</p>}
              </div>
            ) : (
              <form
                className="flex flex-col gap-2.5 sm:flex-row sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  void search();
                }}
              >
                <div className="flex flex-1 flex-col gap-2">
                  <label htmlFor="intake-subject" className="text-[14px] font-medium text-ink">
                    {subject.idLabel} <span className="text-danger">*</span>
                  </label>
                  <Input id="intake-subject" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
                </div>
                <Button type="submit" variant="brand" disabled={searching} className="h-11 px-6 font-semibold">
                  {searching ? "Searching…" : "Search"}
                </Button>
              </form>
            )}
            {searchError && (
              <Banner tone="error" title={`${subject.label} not available`}>
                {searchError}
              </Banner>
            )}
          </div>
        </SectionCard>
      )}

      {(pick || !subject) && (
        <Card className="flex flex-col gap-4 rounded-2xl border-line p-4 shadow-card sm:flex-row sm:items-center sm:justify-between sm:p-5">
          {pick ? <SubjectBadge found={{ id: pick.id, name: pick.name, locked: [] }} /> : <p className="text-[14px] text-ink-soft">{formList.length > 1 ? "Pick the form to fill in." : title}</p>}
          {opener && <div className="flex w-full shrink-0 justify-end sm:w-auto">{opener}</div>}
        </Card>
      )}

      {(pick || !subject) && formProblem}
    </div>
  );
}

/**
 * The form's starting values for the subject picked: this browser's draft for them when there is one (every form is a
 * new record otherwise), their id in the field that names them, and what their registry holds over what a draft holds.
 */
function startFor(form: IntakeForm, subject: IntakeSubject, subjectField: { section: IntakeSection; field: IntakeField }, pick: SubjectPick, draftKey: string) {
  const { field } = subjectField;
  // An id typed in lower case is taken in upper case when only that fits the form's pattern.
  const id = fitsPattern(field, pick.id) ? pick.id : pick.id.toUpperCase();
  const draft = readDraft<Draft>(draftKey);
  const restored = draft && draft.formId === form.formId && draft.subject === id ? draft : null;
  const values: IntakeValues = restored ? { ...emptyValues(form), ...restored.values } : emptyValues(form);
  // The subject's id is the one picked, whatever the draft holds.
  values[subjectField.section.id] = [{ ...(values[subjectField.section.id]?.[0] ?? {}), [field.name]: id }];
  const locked: string[] = [];
  for (const s of form.sections) {
    if (s.isList) continue;
    for (const f of s.fields) {
      const value = pick.known?.values?.[f.name]?.trim();
      if (!value || f.name === field.name) continue;
      values[s.id] = [{ ...(values[s.id]?.[0] ?? {}), [f.name]: value }];
      if (fitsPattern(f, value)) locked.push(f.name);
    }
  }
  return {
    // An id the form's pattern refuses is not started: the find step says so.
    idError: fitsPattern(field, id) ? null : `Enter the ${field.label}${field.placeholder ? `: ${field.placeholder}` : ""}.`,
    found: { id, name: pick.known?.name || pick.name || subject.label, locked } satisfies Found,
    values,
    progress: restored ? usableProgress(form, restored) : null,
    notice: restored ? ({ tone: "info", title: "Draft restored", body: `Saved at ${restored.savedAt}.` } satisfies Notice) : null,
  };
}

function LoadedForm({ formName, title, intro, subject, known: knownValues, earlierStages, form, formId, formLabel, pick, onBack }: RegistryIntakeScreenProps & { form: IntakeForm; formId: string; formLabel: string; pick: SubjectPick | null; onBack: (keepPick: boolean) => void }) {
  // The dropdown lists are read step by step: nothing is asked of Master Data until a step that has dropdowns is shown.
  const { catalogs, ensure, isReady } = useIntakeCatalogs(form);
  // One draft per intake form of the survey (a crop survey has several).
  const draftKey = `registry-intake:${formName}:${formId}`;
  // The form field that names the subject: its label, placeholder and pattern come from the live form.
  const subjectField = useMemo(() => (subject ? form.sections.flatMap((s) => s.fields.map((field) => ({ section: s, field }))).find((f) => f.field.name === subject.field) : undefined), [form, subject]);
  // The form opens on the subject picked on the find step (read once: the screen mounts a new form for each opening).
  const [initial] = useState(() => (subject && subjectField && pick ? startFor(form, subject, subjectField, pick, draftKey) : null));
  const withKnown = (start: IntakeValues) => (knownValues ? fillKnownValues(form, start, knownValues) : start);
  // The fields filled from what the screen knows (who is filling the form in): shown, never typed.
  const knownFields = useMemo(() => knownFieldNames(form, knownValues), [form, knownValues]);

  const found: Found | null = initial?.found ?? null;
  const [values, setValues] = useState<IntakeValues>(() => withKnown(initial?.values ?? emptyValues(form)));
  const [progress, setProgress] = useState<IntakeProgress | null>(initial?.progress ?? null);
  const [step, setStep] = useState(form.sections[0].id);
  const [notice, setNotice] = useState<Notice | null>(initial?.notice ?? null);
  const [errors, setErrors] = useState<IntakeErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [checking, setChecking] = useState(false);
  const [reference, setReference] = useState<string | null | undefined>(undefined);

  // The subject's plots, read once when the form has a land picker. Without a way to read them the picker takes a typed id.
  const wantsLands = formHasLandPicker(form);
  const loadLands = subject?.lands;
  const subjectId = found?.id;
  // "Try again" under the land picker reads them again.
  const [landsAttempt, setLandsAttempt] = useState(0);
  const [landsAnswer, setLandsAnswer] = useState<{ attempt: number; state: IntakeLandsState } | null>(null);
  useEffect(() => {
    if (!wantsLands || !loadLands || !subjectId) return;
    let live = true;
    loadLands(subjectId).then(
      (lands) => live && setLandsAnswer({ attempt: landsAttempt, state: { status: "ready", lands } }),
      (err: unknown) => live && setLandsAnswer({ attempt: landsAttempt, state: { status: "error", message: describeLandsError(err) } }),
    );
    return () => {
      live = false;
    };
  }, [wantsLands, loadLands, subjectId, landsAttempt]);
  // The farmer's earlier records (the plans of the season), for the rows of this step that start from one: read once per
  // farmer, crop year, season and stage; "Try again" reads one again.
  const [plans, setPlans] = useState<Record<string, IntakePlansState>>({});
  // The reads on their way: a key without an answer yet shows as loading.
  const askedPlans = useRef(new Set<string>());
  const stageRegisters = useMemo(() => earlierStages ?? {}, [earlierStages]);
  const planQueries = useMemo(() => {
    const found = new Map<string, NonNullable<ReturnType<typeof planQuery>>>();
    const section = form.sections.find((s) => s.id === step);
    for (const picker of section?.fields ?? []) {
      if (!picker.earlier || !section) continue;
      for (const row of values[section.id] ?? []) {
        // A row that answered the question either way (No: to tell when its land has a record all the same), and every
        // row of a cluster-plan table.
        if (!picker.earlier.clusterPlan && !wantsPlan(section, picker, row) && !refusesPlan(section, picker, row)) continue;
        const query = planQuery(form, values, section, picker, stageRegisters);
        if (query) found.set(planKey(query), query);
      }
    }
    return found;
  }, [form, values, step, stageRegisters]);
  const wantedPlans = [...planQueries.keys()].filter((key) => !plans[key]).join("\n");
  useEffect(() => {
    for (const key of wantedPlans ? wantedPlans.split("\n") : []) {
      const query = planQueries.get(key);
      if (!query || askedPlans.current.has(key)) continue;
      askedPlans.current.add(key);
      loadPlans(formName, form.registerId, query).then(
        (rows) => {
          askedPlans.current.delete(key);
          setPlans((prev) => ({ ...prev, [key]: { status: "ready", rows } }));
        },
        (err: unknown) => {
          askedPlans.current.delete(key);
          setPlans((prev) => ({ ...prev, [key]: { status: "error", message: describeRegistryIntakeError(err) } }));
        },
      );
    }
    // planQueries holds the queries of exactly these keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedPlans, formName, form.registerId]);
  const plansFor = (section: IntakeSection, picker: IntakeField): { state: IntakePlansState; retry?: () => void } => {
    const query = planQuery(form, values, section, picker, stageRegisters);
    if (!query) {
      const stages = picker.earlier?.stages ?? [];
      return {
        state: {
          status: "waiting",
          message: stages.some((stage) => stageRegisters[stage]) ? "Enter the farmer, the crop year and the production season first." : "Earlier records of this survey cannot be read here. Answer No to go on.",
        },
      };
    }
    const key = planKey(query);
    return {
      state: plans[key] ?? { status: "loading" },
      retry: () =>
        setPlans((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        }),
    };
  };

  const lands: IntakeLandsState = !loadLands || !subjectId ? { status: "ready", lands: [] } : landsAnswer?.attempt === landsAttempt ? landsAnswer.state : { status: "loading" };

  // A form that is not about one subject picks its draft up once, after mount: storage is not there on the server.
  useEffect(() => {
    if (subject) return;
    const t = setTimeout(() => {
      const draft = readDraft<Draft>(draftKey);
      if (!draft || draft.formId !== form.formId) return;
      setValues({ ...emptyValues(form), ...draft.values });
      setProgress(usableProgress(form, draft));
      setNotice({ tone: "info", title: "Draft restored", body: `Saved at ${draft.savedAt}.` });
    }, 0);
    return () => clearTimeout(t);
  }, [draftKey, form, subject]);

  const derived = useMemo(() => deriveValues(form, values, catalogs), [form, values, catalogs]);
  const index = Math.max(0, form.sections.findIndex((s) => s.id === step));
  const section = form.sections[index];
  const stepReady = isReady(section);

  // The step's lists, and those under a value its rows hold (the zones of the region picked) as soon as it is picked.
  // Asked again only when the lists it needs change, not on every key typed.
  const sectionRows = values[section.id];
  const neededLists = useMemo(() => sectionLists(form, section, sectionRows).map((l) => l.key).join("|"), [form, section, sectionRows]);
  const readLists = useEffectEvent(() => void ensure([section], { [section.id]: sectionRows ?? [] }));
  useEffect(() => readLists(), [section, neededLists]);
  const isLast = index === form.sections.length - 1;
  const locked = !!progress?.saved.includes(section.id);

  const goTo = (i: number) => {
    setStep(form.sections[i].id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const patchRow = (sectionId: string, row: number, patch: IntakeRow) => {
    setValues((prev) => ({ ...prev, [sectionId]: (prev[sectionId] ?? []).map((r, i) => (i === row ? { ...r, ...patch } : r)) }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== sectionId && !Object.keys(patch).some((name) => id === fieldId(sectionId, row, name)))));
  };

  // A new entry starts with what its columns' oan-fill says: the form's season, the row above's dates, the season's dates.
  const addRow = (sectionId: string) => {
    const target = form.sections.find((s) => s.id === sectionId);
    setValues((prev) => ({ ...prev, [sectionId]: [...(prev[sectionId] ?? []), target ? newRowValues(form, prev, target, catalogs) : {}] }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== sectionId)));
  };

  const removeRow = (sectionId: string, row: number) => {
    setValues((prev) => ({ ...prev, [sectionId]: (prev[sectionId] ?? []).filter((_, i) => i !== row) }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !id.startsWith(`${sectionId}.`))));
  };

  const showErrors = (wrong: IntakeErrors) => {
    setErrors(wrong);
    const ids = Object.keys(wrong);
    setNotice({ tone: "error", title: `${plural(ids.length, "field")} need attention`, body: wrong[ids[0]] });
    const on = sectionOfError(form, ids[0]);
    if (on) setStep(on);
    window.setTimeout(() => document.getElementById(ids[0])?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  };

  const saveDraft = (next: IntakeProgress | null = progress): boolean => {
    const at = now();
    try {
      writeDraft<Draft>(draftKey, { version: DRAFT_VERSION, formId: form.formId, subject: found?.id, values, progress: next, savedAt: at });
      return true;
    } catch {
      setNotice({ tone: "error", title: "Draft not saved", body: "This browser is blocking storage. Keep this page open, or submit the form." });
      return false;
    }
  };

  const saveAndNext = () => {
    const wrong = validateIntake(form, derived, section.id, { catalogs });
    if (Object.keys(wrong).length) return showErrors(wrong);
    setErrors({});
    setNotice(null);
    if (saveDraft()) goTo(index + 1);
  };

  const openConfirm = async (e?: FormEvent) => {
    e?.preventDefault();
    if (checking) return;
    setChecking(true);
    try {
      // Every step that holds something is checked with its lists, also one not opened in this visit (a restored draft).
      const lists = await ensure(form.sections.filter((s) => (values[s.id] ?? []).length > 0), values);
      const wrong = validateIntake(form, deriveValues(form, values, lists), undefined, { catalogs: lists });
      if (Object.keys(wrong).length) return showErrors(wrong);
      setConfirming(true);
    } finally {
      setChecking(false);
    }
  };

  const confirmSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      // Every list a step with something in it needs, so each dropdown goes to the registry as its get_master_data code.
      const lists = await ensure(form.sections.filter((s) => (values[s.id] ?? []).length > 0), values);
      const done = await submitIntake(
        formName,
        formId,
        form,
        deriveValues(form, values, lists),
        progress,
        (next) => {
          setProgress(next);
          saveDraft(next);
        },
        lists,
      );
      removeDraft(draftKey);
      setProgress(done);
      setReference(done.reference ?? null);
    } catch (err) {
      setNotice({ tone: "error", title: `${title} not submitted`, body: describeIntakeSubmitError(err) });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setConfirming(false);
      setSubmitting(false);
    }
  };

  /**
   * Back to an empty form. A form about a subject goes back to its find step with nothing picked: "Change" keeps this
   * browser's draft, so picking the same subject again picks it up; "Start over" throws it away. A form that is not about
   * one subject starts again at its first step.
   */
  const startOver = (keepDraft = false) => {
    if (!keepDraft) removeDraft(draftKey);
    if (subject) return onBack(false);
    setValues(withKnown(emptyValues(form)));
    setProgress(null);
    setErrors({});
    setNotice(null);
    setReference(undefined);
    setStep(form.sections[0].id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const renderFields = (s: IntakeSection, row: IntakeRow, rowIndex: number) => {
    // What an approved plan picked filled in: read-only while the row holds that plan.
    const fromPlan = planLockedColumns(s, row);
    return s.fields
      .filter((f) => isFieldVisible(f, row))
      .map((field) => {
        const id = fieldId(s.id, rowIndex, field.name);
        if (field.kind === "geo") return <IntakeGeoPicker key={id} id={id} field={field} row={row} onPatch={(patch) => patchRow(s.id, rowIndex, patch)} error={errors[id]} />;
        if (field.kind === "point") return <IntakePointPicker key={id} id={id} field={field} row={row} onPatch={(patch) => patchRow(s.id, rowIndex, patch)} error={errors[id]} />;
        if (field.sowing === "land" && !field.readOnly) {
          return <IntakeSowingPicker key={id} id={id} form={form} section={s} field={field} row={row} values={derived} catalogs={catalogs} onPatch={(patch) => patchRow(s.id, rowIndex, patch)} error={errors[id]} />;
        }
        if (field.earlier && !field.readOnly && wantsPlan(s, field, row)) {
          const { state, retry } = plansFor(s, field);
          return <IntakePlanPicker key={id} id={id} section={s} field={field} row={row} plans={state} catalogs={catalogs} onRetry={retry} onPatch={(patch) => patchRow(s.id, rowIndex, patch)} error={errors[id]} />;
        }
        if (field.landPicker && !field.readOnly) {
          const earlier = field.earlier && (field.earlier.clusterPlan || refusesPlan(s, field, row)) ? plansFor(s, field) : undefined;
          const records = earlier ? plansOf(earlier.state, field) : [];
          // The ids the land picked goes by: its Land ID, and its registry record id.
          const idsOf = (landId: string | undefined, land?: IntakeLand | null) => [landId ?? "", ...((land ?? (lands.status === "ready" ? lands.lands.find((l) => l.id === landId) : undefined))?.aliases ?? [])].filter(Boolean);
          const clusterPlan = (rec: Parameters<typeof clusterPlanPatch>[1], next: IntakeRow) => clusterPlanPatch(field, rec, next, heldClusterPlan(records, field, row));
          const overlooked = earlier && !field.earlier?.clusterPlan ? overlookedPlan(records, field, row) : undefined;
          const question = planQuestion(s, field);
          return (
            <IntakeLandPicker
              key={id}
              id={id}
              section={s}
              field={field}
              row={row}
              lands={lands}
              onRetry={() => setLandsAttempt((n) => n + 1)}
              onPatch={(patch, land) => {
                // A land of a cluster-plan table with one approved cluster plan is filled from it at once.
                const mine = field.earlier?.clusterPlan ? clusterPlansOf(records, idsOf(land?.id, land)) : [];
                patchRow(s.id, rowIndex, mine.length === 1 ? { ...patch, ...clusterPlan(mine[0], { ...row, ...patch }) } : patch);
              }}
              error={errors[id]}
            >
              {earlier && field.earlier?.clusterPlan && <IntakeClusterPlanChoice field={field} row={row} landIds={idsOf(row[field.name])} plans={earlier.state} onRetry={earlier.retry} onPick={(rec) => patchRow(s.id, rowIndex, clusterPlan(rec, row))} />}
              {overlooked && question && (
                <IntakeOverlookedPlan onUse={() => patchRow(s.id, rowIndex, { ...changeField(s, row, question.name, yesValue(question), catalogs), ...planPatch(field, overlooked) })} />
              )}
            </IntakeLandPicker>
          );
        }
        // The row itself is passed: a picker filter with `when` reads it (females only for a BIRTH event).
        const animals = field.kind === "animal" ? pickerChoices(form, s, field, derived, catalogs, row) : [];
        return (
          <IntakeFieldInput
            key={id}
            id={id}
            section={s}
            field={field}
            // The subject's id comes from the search: shown, never typed again. The field keeps what the form says of
            // it (widget-required), so it is still marked mandatory.
            locked={fromPlan.has(field.name) || knownFields.has(field.name) || (!!found && (field.name === subject?.field || found.locked.includes(field.name)))}
            row={row}
            // A dropdown filtered by this field is emptied when it no longer offers what it holds (changeField).
            onChange={(value) => {
              const changed = changeField(s, row, field.name, value, catalogs);
              // A season picked (oan-season-dates) puts its start and end dates into the row.
              const patch = field.seasonDates ? { ...changed, ...seasonDatesPatch(form, values, field, { ...row, ...changed }, catalogs) } : changed;
              patchRow(s.id, rowIndex, patch);
              // An end date before its start date is said at once, under the end date, not only on Save & Next.
              const order = Object.entries(dateOrderErrors(s, { ...row, ...patch }, Object.keys(patch)));
              if (order.length) {
                setErrors((prev) => {
                  const next = { ...prev };
                  for (const [name, message] of order) {
                    if (message) next[fieldId(s.id, rowIndex, name)] = message;
                    else delete next[fieldId(s.id, rowIndex, name)];
                  }
                  return next;
                });
              }
            }}
            error={errors[id]}
            catalogs={catalogs}
            animals={animals}
            hint={field.kind === "animal" && !animals.length ? emptyPickerHint(form, field) : undefined}
          />
        );
      });
  };

  const rows = derived[section.id] ?? [];
  const summary = form.sections.map((s) => ({ id: s.id, title: s.title, count: buildSectionRecords(form, s, derived[s.id] ?? []).length }));

  if (subject && (!subjectField || !found || initial?.idError)) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink onClick={() => onBack(true)} />
        <Banner tone="error" title={!subjectField ? `${title} form not available` : `${subject.label} not available`}>
          {!subjectField ? `The registry form has no ${subject.field} field to hold the ${subject.label.toLowerCase()}.` : (initial?.idError ?? `Pick the ${subject.label.toLowerCase()} first.`)}
        </Banner>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <BackLink {...(subject ? { onClick: () => onBack(true) } : { href: "/dashboard" })} />

      {found && subject ? (
        <SectionCard title={subject.label} description={formLabel} className="rounded-2xl border-line shadow-card">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <SubjectBadge found={found} />
            <div className="flex w-full shrink-0 gap-2 sm:w-auto">
              <Button type="button" variant="outline" className="flex-1 border-line px-5 py-2 text-[14px] font-medium text-ink hover:bg-slate-50 sm:flex-initial" onClick={() => startOver(true)}>
                Change
              </Button>
              <Button type="button" variant="outline" className="flex-1 border-line px-5 py-2 text-[14px] font-medium text-ink hover:bg-slate-50 sm:flex-initial" onClick={() => startOver()} title="Throw this browser's draft away and begin a new form">
                Start over
              </Button>
            </div>
          </div>
        </SectionCard>
      ) : (
        <Card className="flex flex-col gap-3 px-5 py-5 shadow-card sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-[20px] font-bold tracking-tight text-ink sm:text-[22px]">{title}</h1>
            <p className="mt-1 text-[13.5px] text-ink-soft">{intro}</p>
            <p className="mt-1 text-[13px] font-medium text-ink">{formLabel}</p>
          </div>
          <Button type="button" variant="outline" onClick={() => startOver()} className="shrink-0 border-line px-5 py-2 text-[14px] font-medium text-ink hover:bg-slate-50">
            Start over
          </Button>
        </Card>
      )}

      {notice && (
        <Banner tone={notice.tone} title={notice.title} onDismiss={() => setNotice(null)}>
          {notice.body}
        </Banner>
      )}

      <form onSubmit={(e) => void openConfirm(e)} className="flex flex-col gap-4">
        <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-card">
          <div className="border-b border-line">
            <SegmentTabs
              label={`${title} steps`}
              className="rounded-none border-0 shadow-none"
              tabs={form.sections.map((s) => ({ key: s.id, label: s.title, ...(s.isList ? { count: (values[s.id] ?? []).length } : {}) }))}
              active={section.id}
              onChange={setStep}
              // Steps move only by Save & Next (which checks the step first) and Previous Step: a tab is not a shortcut
              // past a step's required fields. An error found on Submit still opens its step.
              readOnly
            />
          </div>

          <div key={section.id} className="flex animate-fade-in flex-col gap-5 p-5">
            <SectionCard
              title={`${index + 1}. ${section.title}`}
              description={locked ? "Already saved on the draft: it cannot change now. Use Start over to begin again." : undefined}
              className="rounded-xl border border-line shadow-xs"
            >
              <fieldset disabled={locked} className="flex flex-col gap-5 disabled:opacity-80">
                {!stepReady ? (
                  <p className="py-6 text-center text-[13.5px] text-muted">Loading the lists of this step…</p>
                ) : section.isList ? (
                  <div id={section.id} className="flex flex-col gap-4 sm:gap-5">
                    {rows.length === 0 && (
                      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center">
                        <p className="text-[14px] font-semibold text-slate-700">Nothing added yet</p>
                        <p className="mt-0.5 max-w-sm text-[12.5px] text-muted">Use the button below to add the first entry.</p>
                      </div>
                    )}
                    {rows.map((row, i) => (
                      <RowCard key={i} title={`${section.title} ${i + 1}`} index={i} onRemove={locked ? undefined : () => removeRow(section.id, i)}>
                        <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">{renderFields(section, row, i)}</div>
                      </RowCard>
                    ))}
                    {errors[section.id] && <p className="text-[12px] text-danger">{errors[section.id]}</p>}
                    <div className="pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => addRow(section.id)}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border-emerald-300 bg-emerald-50/40 px-5 py-2.5 text-[13.5px] font-semibold text-emerald-800 shadow-2xs transition-all hover:border-brand-green hover:bg-emerald-50 active:scale-98"
                      >
                        <svg className="h-4 w-4 text-brand-green" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                          <path d="M12 5v14M5 12h14" />
                        </svg>
                        <span>{section.addTitle ?? `Add ${section.title.toLowerCase()}`}</span>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">{renderFields(section, rows[0] ?? {}, 0)}</div>
                )}
              </fieldset>
            </SectionCard>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-end">
          <div className="flex w-full items-center justify-end gap-3 sm:w-auto">
            <Button type="button" variant="outline" onClick={() => goTo(index - 1)} disabled={index === 0} className="flex flex-1 items-center justify-center gap-1.5 px-4 py-2.5 font-semibold text-ink sm:flex-initial sm:px-5">
              ← Previous Step
            </Button>
            {isLast ? (
              <Button type="submit" variant="brand" disabled={!stepReady || checking} className="flex flex-1 items-center justify-center px-5 py-2.5 font-semibold sm:flex-initial sm:px-6">
                {checking ? "Checking…" : `Submit ${title} →`}
              </Button>
            ) : (
              <Button type="button" variant="brand" onClick={saveAndNext} disabled={!stepReady} className="flex flex-1 items-center justify-center px-5 py-2.5 font-semibold sm:flex-initial sm:px-6">
                Save &amp; Next →
              </Button>
            )}
          </div>
        </div>
      </form>

      {confirming && (
        <Modal wide>
          <div className="border-b border-line px-6 py-5">
            <h3 className="text-[17px] font-bold text-ink sm:text-[18px]">
              Submit {title}
              {found ? ` for ${found.name}` : ""}?
            </h3>
            <p className="mt-0.5 text-[13px] text-muted">It goes for approval and can no longer be changed here.</p>
          </div>
          <div className="p-6">
            <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white text-[13.5px]">
              {found && subject && (
                <div className="flex flex-col sm:flex-row">
                  <div className="w-full shrink-0 bg-slate-50/40 px-4 py-3 text-muted sm:w-64">{subject.label}</div>
                  <div className="px-4 py-3 font-semibold text-ink">
                    {found.name} — {found.id}
                  </div>
                </div>
              )}
              {summary.map((s) => (
                <div key={s.id} className="flex flex-col sm:flex-row">
                  <div className="w-full shrink-0 bg-slate-50/40 px-4 py-3 text-muted sm:w-64">{s.title}</div>
                  <div className="px-4 py-3 font-semibold text-ink">{s.count ? plural(s.count, "record") : "Nothing to send"}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 border-t border-line bg-slate-50/70 px-6 py-4">
            <Button type="button" variant="outline" disabled={submitting} onClick={() => setConfirming(false)} className="px-5 py-2 font-semibold text-ink">
              Cancel
            </Button>
            <Button type="button" variant="brand" disabled={submitting} onClick={() => void confirmSubmit()} className="px-6 py-2 font-semibold">
              {submitting ? "Submitting…" : "Confirm & submit →"}
            </Button>
          </div>
        </Modal>
      )}

      {reference !== undefined && (
        <Modal>
          <div className="p-6 text-center">
            <h3 className="text-[20px] font-bold text-ink">{title} submitted</h3>
            <p className="mt-2 px-2 text-[13.5px] leading-relaxed text-muted">
              The form{found ? ` for ${found.name} (${found.id})` : ""} has been sent for approval.{reference ? ` Reference: ${reference}.` : ""}
            </p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50/80 px-4 py-1.5 text-[12.5px] font-semibold text-amber-800">
              <span className="h-2 w-2 rounded-full bg-amber-600" />
              Pending approval
            </div>
            <div className="mt-6 border-t border-line pt-5">
              <Button type="button" variant="brand" onClick={() => startOver()} className="w-full py-3 text-[14.5px] font-semibold shadow-xs">
                Done
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
