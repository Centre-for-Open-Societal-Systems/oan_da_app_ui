"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { FileDropInput } from "@/components/ui/FileDropInput";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { Pill } from "@/components/ui/Pill";
import { Spinner } from "@/components/ui/Spinner";
import { Switch } from "@/components/ui/Switch";
import { Textarea } from "@/components/ui/Textarea";
import {
  CRITERIA_DOCUMENT_HINT,
  CriteriaDocumentLink,
  SEGMENT_TEXT_MAX,
  createBeneficiarySegment,
  describeSegmentError,
  hasEligibility,
  listBeneficiarySegments,
  segmentIsActive,
  setBeneficiarySegmentActive,
  updateBeneficiarySegment,
  validateSegment,
  type ApiSegment,
} from "@/features/beneficiaries";
import { useAuthStore } from "@/store/useAuthStore";

type Notice = { tone: "success" | "error"; text: string };
/** How a package gives its eligibility criteria: written in the form, or as one document. */
type CriteriaMode = "text" | "document";
type FormValues = { title: string; is_active: boolean; short_desc: string; long_desc: string; eligibility_criteria: string; criteria_mode: CriteriaMode };

// A new package starts active; it is switched off later from the list below.
const EMPTY_FORM: FormValues = { title: "", is_active: true, short_desc: "", long_desc: "", eligibility_criteria: "", criteria_mode: "text" };
const CRITERIA_MODES = [
  { value: "text", label: "Written criteria" },
  { value: "document", label: "Document" },
];

// Admin screen for the Model Farmer packages (the Beneficiary Segment DocType): the form on top (it creates a package,
// or edits the one picked with Edit), every package below it with its on / off switch. Only active packages show on
// Model Farmers and in Add Model Farmer.
export function PackagesWorkspace() {
  const router = useRouter();
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const isAdmin = useAuthStore((s) => s.role) === "Admin";

  const [form, setForm] = useState<FormValues>(EMPTY_FORM);
  // The criteria document picked in the form (one file).
  const [docFile, setDocFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<ReturnType<typeof validateSegment>>({});
  const [saving, setSaving] = useState(false);
  // Id of the package the form is editing; null while it creates a new one.
  const [editing, setEditing] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [packages, setPackages] = useState<ApiSegment[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // Packages whose switch is waiting for the server.
  const [switching, setSwitching] = useState<Set<string>>(() => new Set());

  // Packages are an administrator's to manage; anyone else goes back to Model Farmers.
  useEffect(() => {
    if (hasHydrated && !isAdmin) router.replace("/model-farmers");
  }, [hasHydrated, isAdmin, router]);

  useEffect(() => {
    if (!hasHydrated || !isAdmin) return;
    let current = true;
    listBeneficiarySegments({ includeInactive: true })
      .then((rows) => {
        if (!current) return;
        setPackages(rows);
        setLoadError(null);
      })
      .catch((err: unknown) => current && setLoadError(describeSegmentError(err, "Could not load the packages.")));
    return () => {
      current = false;
    };
  }, [hasHydrated, isAdmin, reload]);

  if (!hasHydrated || !isAdmin) return null;

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (key in errors) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const clear = () => {
    setForm(EMPTY_FORM);
    setDocFile(null);
    setErrors({});
    setEditing(null);
  };

  // Edit puts the package into the form above (no popup) and brings the form into view.
  const startEdit = (pkg: ApiSegment) => {
    setEditing(pkg.name);
    setForm({ title: pkg.title ?? "", is_active: segmentIsActive(pkg), short_desc: pkg.short_desc ?? "", long_desc: pkg.long_desc ?? "", eligibility_criteria: pkg.eligibility_criteria ?? "", criteria_mode: pkg.criteria_document_name && !pkg.eligibility_criteria ? "document" : "text" });
    setDocFile(null);
    setErrors({});
    setNotice(null);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    formRef.current?.querySelector<HTMLInputElement>("#package-title")?.focus({ preventScroll: true });
  };

  const byDocument = form.criteria_mode === "document";
  // The document the edited package has now, until a new one is picked.
  const editedPackage = editing ? (packages ?? []).find((p) => p.name === editing) : undefined;
  const currentDocument = byDocument && editedPackage?.criteria_document_name && !docFile ? editedPackage : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const found = validateSegment(byDocument ? { ...form, document: Boolean(docFile || currentDocument) } : form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    setNotice(null);
    try {
      if (editing) {
        // A package has written criteria or a document: the other one is cleared with the save.
        const criteria = byDocument ? "" : form.eligibility_criteria.trim();
        const saved = await updateBeneficiarySegment(editing, { ...form, eligibility_criteria: criteria, document: byDocument ? docFile : null, removeDocument: !byDocument && Boolean(editedPackage?.criteria_document_name) });
        const changed = {
          title: form.title.trim(),
          short_desc: form.short_desc.trim() || null,
          long_desc: form.long_desc.trim() || null,
          eligibility_criteria: criteria || null,
          criteria_document_name: byDocument ? (docFile?.name ?? editedPackage?.criteria_document_name ?? null) : null,
        };
        // The server's row when it sends one; the typed values otherwise. Count and on / off state stay as they were.
        setPackages((list) => (list ?? []).map((p) => (p.name === editing ? { ...p, ...changed, ...(saved ?? {}), is_active: saved?.is_active ?? p.is_active, farmer_beneficiary_count: saved?.farmer_beneficiary_count ?? p.farmer_beneficiary_count } : p)));
        setNotice({ tone: "success", text: `${changed.title} (${editing}) updated.` });
        clear();
        return;
      }
      const created = await createBeneficiarySegment({ ...form, document: byDocument ? docFile : null });
      // The new package goes on top straight away; the reload then brings the server's own row and counts.
      setPackages((list) => [{ ...created, is_active: created.is_active ?? form.is_active }, ...(list ?? []).filter((p) => p.name !== created.name)]);
      setNotice({ tone: "success", text: `${created.title || form.title.trim()} (${created.name}) created.` });
      clear();
      setReload((n) => n + 1);
    } catch (err) {
      setNotice({ tone: "error", text: describeSegmentError(err, editing ? "Could not update the package." : "Could not create the package.") });
    } finally {
      setSaving(false);
    }
  }

  async function toggle(pkg: ApiSegment, active: boolean) {
    if (switching.has(pkg.name)) return;
    const mark = (value: boolean) => setPackages((list) => (list ?? []).map((p) => (p.name === pkg.name ? { ...p, is_active: value } : p)));
    setSwitching((s) => new Set(s).add(pkg.name));
    setNotice(null);
    mark(active);
    try {
      await setBeneficiarySegmentActive(pkg.name, active);
      setNotice({ tone: "success", text: `${pkg.title || pkg.name} is now ${active ? "active" : "inactive"}.` });
    } catch (err) {
      mark(!active);
      setNotice({ tone: "error", text: describeSegmentError(err, "Could not change the package.") });
    } finally {
      setSwitching((s) => {
        const next = new Set(s);
        next.delete(pkg.name);
        return next;
      });
    }
  }

  const rows = packages ?? [];
  const activeCount = rows.filter(segmentIsActive).length;

  const columns: Column<ApiSegment>[] = [
    { key: "sno", header: "S.No.", cell: (_p, i) => <span className="tabular-nums text-ink-soft">{i + 1}</span>, className: "w-16" },
    { key: "id", header: "Package ID", cell: (p) => <span className="whitespace-nowrap font-mono text-[12.5px] text-ink-soft">{p.name}</span> },
    { key: "title", header: "Title", cell: (p) => (
      <span className="font-semibold text-ink">
        {p.title || p.name}
        {!hasEligibility(p) && <span className="block text-[12px] font-normal text-danger">No eligibility criteria: farmers cannot be added</span>}
        <CriteriaDocumentLink segment={p} className="font-normal" />
      </span>
    ) },
    { key: "short", header: "Short description", cell: (p) => <span className="text-ink-soft">{p.short_desc || "—"}</span> },
    { key: "farmers", header: "Farmers", align: "right", cell: (p) => <span className="tabular-nums">{p.farmer_beneficiary_count ?? "—"}</span> },
    {
      key: "status",
      header: "Status",
      cell: (p) => {
        const active = segmentIsActive(p);
        return (
          <span className="flex items-center gap-2.5">
            <Switch checked={active} disabled={switching.has(p.name)} onChange={(next) => toggle(p, next)} label={`${active ? "Deactivate" : "Activate"} ${p.title || p.name}`} />
            <Pill tone={active ? "green" : "slate"}>{active ? "Active" : "Inactive"}</Pill>
          </span>
        );
      },
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      cell: (p) => (
        <Button type="button" variant={editing === p.name ? "brandOutline" : "outline"} size="sm" disabled={saving} onClick={() => startEdit(p)} aria-label={`Edit ${p.title || p.name}`}>
          {editing === p.name ? "Editing" : "Edit"}
        </Button>
      ),
    },
  ];

  return (
    <>
      <BackLink href="/model-farmers" label="Back to Model Farmers" />
      <PageHeader title="Packages" description="Create Model Farmer packages and switch them on or off. Only active packages can be given to farmers." showDescription />

      {notice && (
        <Banner tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Banner>
      )}

      <Card>
        <form ref={formRef} onSubmit={submit} noValidate className="flex scroll-mt-24 flex-col gap-4">
          <h2 className="text-[16px] font-semibold text-ink">
            {editing ? "Edit package" : "Create package"}
            {editing && <span className="ml-2 font-mono text-[12.5px] font-normal text-ink-soft">{editing}</span>}
          </h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <FormField label="Title" htmlFor="package-title" required hint={errors.title} hintTone="error">
              <Input id="package-title" value={form.title} maxLength={SEGMENT_TEXT_MAX} disabled={saving} autoComplete="off" aria-invalid={Boolean(errors.title)} onChange={(e) => set("title", e.target.value)} />
            </FormField>
            <FormField label="Short description" htmlFor="package-short" hint={errors.short_desc} hintTone="error">
              <Input id="package-short" value={form.short_desc} maxLength={SEGMENT_TEXT_MAX} disabled={saving} autoComplete="off" aria-invalid={Boolean(errors.short_desc)} onChange={(e) => set("short_desc", e.target.value)} />
            </FormField>
          </div>
          <FormField label="Long description" htmlFor="package-long">
            <Textarea id="package-long" rows={4} value={form.long_desc} disabled={saving} onChange={(e) => set("long_desc", e.target.value)} />
          </FormField>
          <FormField label="Eligibility criteria" htmlFor="package-criteria-mode" required hint="Give the criteria one way: write them here, or attach one document that holds them.">
            <RadioGroup
              id="package-criteria-mode"
              label="Eligibility criteria given as"
              value={form.criteria_mode}
              options={CRITERIA_MODES}
              disabled={saving}
              onChange={(mode) => {
                setForm((f) => ({ ...f, criteria_mode: mode as CriteriaMode }));
                setErrors((e) => ({ ...e, eligibility_criteria: undefined, document: undefined }));
              }}
            />
          </FormField>
          {!byDocument ? (
            <FormField label="Written criteria" htmlFor="package-criteria" required hint={errors.eligibility_criteria ?? "One criterion per line. Each one is confirmed for a farmer before the farmer is added to this package."} hintTone={errors.eligibility_criteria ? "error" : "muted"}>
              <Textarea id="package-criteria" rows={4} value={form.eligibility_criteria} disabled={saving} placeholder={"Attended the training\nFollows the practice on their own field"} aria-invalid={Boolean(errors.eligibility_criteria)} onChange={(e) => set("eligibility_criteria", e.target.value)} />
            </FormField>
          ) : (
            <div className={saving ? "pointer-events-none opacity-60" : undefined}>
              <FileDropInput
                label="Criteria document"
                required
                actionLabel={currentDocument ? "Replace the document" : "Add the document"}
                hint={CRITERIA_DOCUMENT_HINT}
                files={docFile ? [docFile] : []}
                onChange={(files) => {
                  setDocFile(files.at(-1) ?? null);
                  setErrors((e) => ({ ...e, document: undefined }));
                }}
              />
              {currentDocument && (
                <div className="mt-2 rounded-lg border border-line bg-white px-3 py-2.5">
                  <CriteriaDocumentLink segment={currentDocument} />
                </div>
              )}
              {errors.document && <p className="mt-1.5 text-[12.5px] text-danger">{errors.document}</p>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button type="submit" variant="brand" className="gap-2 px-5" disabled={saving}>
              {saving && <Spinner />}
              <span>{editing ? (saving ? "Saving…" : "Save changes") : saving ? "Creating…" : "Create package"}</span>
            </Button>
            <Button type="button" variant="outline" onClick={clear} disabled={saving}>
              {editing ? "Cancel" : "Clear"}
            </Button>
          </div>
        </form>
      </Card>

      {loadError && (
        <Banner tone="error" title="Packages could not be loaded">
          {loadError}
        </Banner>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3.5 sm:px-5">
          <h2 className="text-[16px] font-semibold text-ink">All packages</h2>
          {packages && (
            <p className="text-[13px] text-ink-soft">
              {rows.length} {rows.length === 1 ? "package" : "packages"} · {activeCount} active · {rows.length - activeCount} inactive
            </p>
          )}
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(p) => p.name}
          state={packages ? "ready" : loadError ? "error" : "loading"}
          onRetry={() => {
            setLoadError(null);
            setReload((n) => n + 1);
          }}
          emptyTitle="No packages yet"
          emptyHint="Create the first one with the form above."
          itemLabel="packages"
          minWidth="860px"
          selectedKey={editing}
          rowClassName={(p) => (segmentIsActive(p) ? undefined : "opacity-70")}
        />
      </Card>
    </>
  );
}
