"use client";

import { useState, type FormEvent } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { CODE_ATTRIBUTES, CodeSelect, codeName, useCodeLists, type CodeAttribute } from "@/features/codes";
import { ProfilePhotoUpload, getInitials } from "@/features/farmers";
import { describeChangeRequestError, PROFILE_EDIT_FIELDS, PROFILE_UPLOAD_MAX_BYTES, uploadProfileDocumentOnce, type ChangeRequestInput, type DaProfile, type ProfileChange, type ProfileEditField, type ProfileSection } from "@/features/profile";
import { ETHIOPIAN_MONTHS } from "@/lib/ethiopian";
import { cn } from "@/lib/utils";
import { LOCKED, READ, ReadOnlyField } from "./DemographicsSection";

const EMPTY = "—";

/** Section fields in display order. Editable ones map to a change-request field; the rest are locked. */
type FieldKey =
  | "salutation" | "name" | "fatherName" | "grandfatherName" | "fan" | "gender" | "maritalStatus" | "dateOfBirth"
  | "mobile" | "telegram" | "alternate" | "email" | "homeAddress"
  | "position" | "specialisation" | "education" | "joinedAt" | "reportsTo"
  | "region" | "zone" | "woreda" | "kebele";

const VERIFIED = "Verified via Fayda; changes need re-verification";
const ASSIGNED = "Set by your Woreda office";
const REGISTRY = "Not editable from the portal";

/** The groups of the DA Registry's own form (da_details_tab), in its order and with its titles. */
const GROUPS = ["Personal details", "Contact details and home address", "Position and reporting", "Work location"] as const;
type Group = (typeof GROUPS)[number];

const FIELDS: { key: FieldKey; label: string; hint: string; group: Group; change?: ProfileEditField }[] = [
  { key: "salutation", label: "Salutation", hint: VERIFIED, group: "Personal details" },
  { key: "name", label: "Name", hint: VERIFIED, group: "Personal details" },
  { key: "fatherName", label: "Father's name", hint: VERIFIED, group: "Personal details" },
  { key: "grandfatherName", label: "Grandfather's name", hint: VERIFIED, group: "Personal details" },
  { key: "fan", label: "Fayda ID (FAN)", hint: VERIFIED, group: "Personal details" },
  { key: "gender", label: "Gender", hint: VERIFIED, group: "Personal details" },
  { key: "maritalStatus", label: "Marital status", hint: "", group: "Personal details", change: "marital_status" },
  { key: "dateOfBirth", label: "Date of birth", hint: VERIFIED, group: "Personal details" },
  { key: "mobile", label: "Phone number", hint: "", group: "Contact details and home address", change: "mobile" },
  { key: "telegram", label: "Telegram number", hint: "", group: "Contact details and home address", change: "telegram" },
  { key: "alternate", label: "Other phone number", hint: REGISTRY, group: "Contact details and home address" },
  { key: "email", label: "Email", hint: "", group: "Contact details and home address", change: "email" },
  { key: "homeAddress", label: "Home address", hint: ASSIGNED, group: "Contact details and home address" },
  { key: "position", label: "Position", hint: ASSIGNED, group: "Position and reporting" },
  { key: "specialisation", label: "Specialisation", hint: "", group: "Position and reporting", change: "specialisation" },
  { key: "education", label: "Education level", hint: "From your main education record", group: "Position and reporting" },
  { key: "joinedAt", label: "Joining date", hint: ASSIGNED, group: "Position and reporting" },
  { key: "reportsTo", label: "Reports to (ID)", hint: ASSIGNED, group: "Position and reporting" },
  { key: "region", label: "Region", hint: ASSIGNED, group: "Work location" },
  { key: "zone", label: "Zone", hint: ASSIGNED, group: "Work location" },
  { key: "woreda", label: "Woreda", hint: ASSIGNED, group: "Work location" },
  { key: "kebele", label: "Kebele", hint: ASSIGNED, group: "Work location" },
];

/** The fields the registry holds as Master Data codes, with the attribute whose list names them. */
const CODED: Partial<Record<FieldKey, CodeAttribute>> = {
  salutation: CODE_ATTRIBUTES.salutation,
  gender: CODE_ATTRIBUTES.gender,
  maritalStatus: CODE_ATTRIBUTES.maritalStatus,
  position: CODE_ATTRIBUTES.position,
  specialisation: CODE_ATTRIBUTES.specialisation,
  education: CODE_ATTRIBUTES.educationLevel,
};
const CODED_ATTRIBUTES = Object.values(CODED);

/** How the edit form names each section of a change request (the backend takes one section per request). */
const SECTION_LABEL: Partial<Record<ProfileSection, string>> = { Contact: "contact details", Qualifications: "specialisation", Identity: "marital status", Photo: "profile photo" };
const PHONE_CHANGES: ProfileEditField[] = ["mobile", "telegram"];
const PHONE = /^(\+?251|0)\s?9\d(\s?\d){7}$/;

const text = (v: unknown) => (v == null || v === "" ? "" : String(v));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2023-11-11" -> "11 Nov 2023"; anything else as sent. */
function formatDate(v: unknown): string {
  const s = text(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : s;
}

/** The registry profile as the section holds it: area names over codes, dates in words, coded fields as codes. */
function valuesOf(p: DaProfile): Record<FieldKey, string> {
  const month = p.birth_month_name || (p.birth_month_ec ? ETHIOPIAN_MONTHS[p.birth_month_ec - 1] : "");
  // The registry form keeps the Gregorian date of birth; my_profile sends only the Ethiopian month and year so far.
  const ecBirth = [month, text(p.birth_year_ec)].filter(Boolean).join(" ");
  return {
    salutation: text(p.salutation),
    name: text(p.first_name) || text(p.full_name),
    fatherName: text(p.father_name),
    grandfatherName: text(p.grandfather_name),
    fan: text(p.fayda_id),
    gender: text(p.gender),
    maritalStatus: text(p.marital_status),
    dateOfBirth: formatDate(p.birth_date) || (ecBirth ? `${ecBirth} (Ethiopian calendar)` : ""),
    mobile: text(p.mobile),
    telegram: text(p.telegram_number),
    alternate: text(p.alternate_number),
    email: text(p.email),
    homeAddress: text(p.home_address),
    position: text(p.position),
    specialisation: text(p.specialisation),
    education: text(p.education_tier),
    joinedAt: formatDate(p.joined_at),
    reportsTo: text(p.reports_to),
    region: text(p.region_name) || text(p.region),
    zone: text(p.zone_name) || text(p.zone),
    woreda: text(p.woreda_name) || text(p.woreda),
    kebele: text(p.kebele_name) || text(p.kebele),
  };
}

interface Props {
  editing: boolean;
  profile: DaProfile;
  onEdit?: () => void;
  onCancel: () => void;
  /** The changes of one section as a change request, plus their labels for the confirmation. Rejects with the backend's message. */
  onSubmit: (request: Pick<ChangeRequestInput, "section" | "action" | "changes">, labels: string[]) => Promise<void> | void;
}

// Demographics & personal details as the DA Registry holds them: identity (Fayda, locked), contact, education,
// posting and location. Edits open in a popup and are sent as a change request that waits for approval.
// The editable fields are the fixed list in FIELDS (those with a `change`, see PROFILE_EDIT_FIELDS): phone, Telegram,
// email, specialisation and marital status. POST /profile/change-requests refuses any other field with 400.
// The photo is its own request (section Photo): a picked file is uploaded first (POST /profile/uploads) and the
// request carries its document_id; removing the photo is the same section with action "delete".
export function DaDemographicsSection({ editing, profile, onEdit, onCancel, onSubmit }: Props) {
  // The photo picked in the open form (a File), null once the current photo is removed, undefined while untouched.
  const [photo, setPhoto] = useState<File | null | undefined>(undefined);
  const p = valuesOf(profile);
  const lists = useCodeLists(CODED_ATTRIBUTES);
  /** What a field shows: the name of a coded field's code, anything else as it is. */
  const shownValue = (key: FieldKey): string => {
    const attribute = CODED[key];
    return attribute ? codeName(lists[attribute], p[key]) : p[key];
  };
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canChange = (change: ProfileEditField | undefined): change is ProfileEditField => !!change;
  // The backend sends what the user's own registry record holds, so a field that is empty for this person (e.g. no
  // location for an administrator) is left out. Editable fields always show, so an empty one can be filled in.
  const shown = FIELDS.filter((f) => canChange(f.change) || p[f.key] !== "");

  const fullName = profile.full_name || profile.da_id || "DA";
  const initials = getInitials(fullName) || "DA";

  /** Closes the form without sending: a photo picked in it is forgotten. */
  const close = () => {
    setError(null);
    setPhoto(undefined);
    onCancel();
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    const data = new FormData(e.currentTarget);
    // Each changed field with the value it has now (old) and the value typed (new); a coded field carries its code.
    const changes: ProfileChange[] = [];
    const labels: string[] = [];
    for (const f of FIELDS) {
      if (!canChange(f.change)) continue;
      const value = String(data.get(f.key) ?? "").trim();
      if (value === p[f.key]) continue;
      // The backend refuses an empty value: a field can be changed here, not cleared.
      if (!value) return setError(`${f.label} cannot be empty.`);
      if (PHONE_CHANGES.includes(f.change) && !PHONE.test(value)) return setError("Use an Ethiopian mobile number, e.g. +251 91 234 5678 or 0912345678.");
      if (f.change === "email" && !/^\S+@\S+\.\S+$/.test(value)) return setError("Enter a valid email address.");
      changes.push({ property: f.change, old: p[f.key] || null, new: value });
      labels.push(f.label);
    }
    // A new photo is set; a removed one is deleted only when the profile has a photo to remove.
    const photoAction = photo instanceof File ? "set" : photo === null && profile.photo ? "delete" : null;
    if (changes.length === 0 && !photoAction) return setError("Change at least one field or the photo before submitting.");
    const sections: ProfileSection[] = [...new Set(changes.map((c) => PROFILE_EDIT_FIELDS[c.property as ProfileEditField])), ...(photoAction ? (["Photo"] as const) : [])];
    if (sections.length > 1) {
      return setError(`Send ${sections.map((s) => SECTION_LABEL[s] ?? s).join(" and ")} as separate requests: change one group, save, then the next.`);
    }

    // The photo the record holds now, as the request's `old`. The profile gives only a short-lived link to it (never
    // its document_id, and the link is not kept on a request), so `old` says that there is one: the approver sees a
    // photo being replaced or removed, not "—".
    const currentPhoto = profile.photo ? { name: "Current photo" } : null;
    setError(null);
    setSaving(true);
    try {
      if (photoAction === "set" && photo) {
        // The file goes to the registry's document store first; the request then names it by its document_id.
        // Sent again after a failed request, the photo already stored is used (no second upload).
        const uploaded = await uploadProfileDocumentOnce(photo);
        await onSubmit({ section: "Photo", action: "set", changes: [{ property: "photo", old: currentPhoto, new: { document_id: uploaded.document_id, name: uploaded.file_name } }] }, ["Profile photo"]);
      } else if (photoAction === "delete") {
        await onSubmit({ section: "Photo", action: "delete", changes: [{ property: "photo", old: currentPhoto, new: null }] }, ["Profile photo"]);
      } else {
        await onSubmit({ section: sections[0], action: "update", changes }, labels);
      }
      setPhoto(undefined);
    } catch (err) {
      setError(describeChangeRequestError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* Read-Only Card on the main page */}
      <Card className="overflow-hidden p-0 shadow-card">
        <div className="flex flex-col gap-3 border-b border-line bg-surface/40 px-5 py-4 sm:px-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-ink">Demographics &amp; personal details</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-soft">
              Your identity details, as the DA Registry holds them
            </p>
          </div>
          {onEdit && (
            <Button
              type="button"
              variant="brand"
              size="md"
              className="w-fit gap-1.5 shadow-xs"
              onClick={onEdit}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
              <span>Edit profile</span>
            </Button>
          )}
        </div>

        <div className="grid animate-fade-in grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[220px_1fr] lg:gap-8">
          {/* Profile Photo Tile */}
          <div className="flex flex-col gap-2.5">
            <span className="text-[11.5px] font-semibold uppercase tracking-wider text-muted">Profile Photo</span>
            {/* The photo fills the whole tile; a short-lived signed link, used straight from the response, never stored. */}
            <div className="flex aspect-square w-full max-w-[220px] items-center justify-center overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-brand-green to-emerald-700 text-[48px] font-bold text-white shadow-xs">
              {profile.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profile.photo} alt={fullName} className="h-full w-full object-cover" />
              ) : (
                initials
              )}
            </div>
          </div>

          {/* Details, grouped as in the DA Registry form; a group with nothing to show is left out */}
          <div className="flex flex-col gap-6">
          {GROUPS.map((group) => {
            const fields = shown.filter((f) => f.group === group);
            if (fields.length === 0) return null;
            return (
          <section key={group} className="flex flex-col gap-3">
          <h3 className="text-[12px] font-semibold uppercase tracking-wider text-muted">{group}</h3>
          <dl className="grid grid-cols-1 content-start gap-x-5 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
            {fields.map((f) => {
              const isLocked = !canChange(f.change);
              const val = shownValue(f.key);
              return (
                <ReadOnlyField key={f.key} label={f.label}>
                  <div className={cn(READ, "justify-between")}>
                    <span className={cn("truncate", !val && "text-subtle font-normal")}>{val || EMPTY}</span>
                    {isLocked ? (
                      <span className="shrink-0 text-muted/60" title={f.hint || "Verified via Fayda / Assigned by office"}>
                        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                      </span>
                    ) : (
                      <span className="shrink-0 text-brand-green/70" title="Editable via Edit profile">
                        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                        </svg>
                      </span>
                    )}
                  </div>
                </ReadOnlyField>
              );
            })}
          </dl>
          </section>
            );
          })}
          </div>
        </div>
      </Card>

      {/* Edit Profile Popup / Modal */}
      <Modal
        isOpen={editing}
        onClose={close}
        title="Edit Demographics & Personal Details"
        icon={
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-tint border border-brand-border text-brand-green shadow-xs">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
          </div>
        }
        size="xl"
        className="max-w-4xl lg:max-w-5xl"
        bodyClassName="p-4 sm:p-6"
        footer={
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between w-full">
            <p className="text-[12.5px] text-muted">
              <span className="font-semibold text-slate-700">Note:</span> Locked fields are verified by Fayda or set by Woreda office.
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={close}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="da-edit-profile-form"
                variant="brand"
                disabled={saving}
                className="gap-2"
              >
                {saving ? (
                  <>
                    <svg className="h-4 w-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    <span>Sending…</span>
                  </>
                ) : (
                  "Save Changes"
                )}
              </Button>
            </div>
          </div>
        }
      >
        <form
          id="da-edit-profile-form"
          className="flex flex-col gap-5 sm:gap-6"
          onSubmit={submit}
          onChange={() => setError(null)}
        >
          {error && <Banner tone="error">{error}</Banner>}

          <div className="flex items-start gap-2.5 rounded-xl border border-brand-border/60 bg-brand-tint/30 p-3 sm:p-3.5 text-[12.5px] text-brand-green leading-relaxed">
            <svg className="h-4 w-4 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
            <span>
              You can edit your profile photo, your contact details (phone, Telegram, email), your specialisation and your marital status. Send each of these four groups as its own request: change one, save, then the next. The other details are verified by Fayda or managed by the DA Registry.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr] lg:gap-8">
            <div className="flex flex-col gap-2">
              {/* Remounted each time the form opens, so a photo picked and then cancelled is not kept. */}
              <ProfilePhotoUpload
                key={String(editing)}
                showActions={true}
                allowRemove={true}
                maxBytes={PROFILE_UPLOAD_MAX_BYTES}
                onChange={(file) => {
                  setPhoto(file);
                  setError(null);
                }}
                initialPreview={profile.photo ?? null}
                fallback={
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-green to-emerald-700 text-[24px] font-bold text-white">
                    {initials}
                  </div>
                }
              />
            </div>

            <div className="grid grid-cols-1 content-start gap-x-5 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((f) => {
                const id = `da-edit-${f.key}`;
                if (!canChange(f.change)) {
                  return (
                    <FormField
                      key={f.key}
                      label={
                        <span className="min-h-[38px] flex items-end pb-1 text-[13px] font-medium text-ink leading-tight">
                          {f.label}
                        </span>
                      }
                      htmlFor={id}
                    >
                      <div className="relative">
                        <Input
                          id={id}
                          value={shownValue(f.key) || EMPTY}
                          readOnly
                          disabled
                          title={f.hint || "Not editable from the portal"}
                          className={cn(LOCKED, "pr-8 text-slate-600 bg-slate-50 border-slate-200/90 cursor-not-allowed")}
                        />
                        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400">
                          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                          </svg>
                        </div>
                      </div>
                    </FormField>
                  );
                }
                return (
                  <FormField
                    key={f.key}
                    label={
                      <span className="min-h-[38px] flex flex-wrap items-end pb-1 gap-1.5 text-[13px] font-semibold text-slate-800 leading-tight">
                        <span>{f.label}</span>
                        <span className="inline-flex items-center rounded-[12px] border border-emerald-300 bg-emerald-50 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 shadow-2xs">
                          Editable
                        </span>
                        {f.key === "mobile" && (
                          <span title="Ethiopian mobile number, e.g. +251 91 234 5678" className="cursor-help text-muted hover:text-ink transition-colors">
                            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                              <circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" />
                            </svg>
                          </span>
                        )}
                        {f.key === "email" && (
                          <span title="Valid email address, e.g. name@example.org" className="cursor-help text-muted hover:text-ink transition-colors">
                            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                              <circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" />
                            </svg>
                          </span>
                        )}
                      </span>
                    }
                    htmlFor={id}
                  >
                    {CODED[f.key] ? (
                      // The value sent is the code.
                      <CodeSelect
                        attribute={CODED[f.key]!}
                        label={f.label}
                        id={id}
                        name={f.key}
                        defaultValue={p[f.key]}
                        className="h-11 border-slate-300 focus:border-brand-green focus:ring-brand-green/20"
                      />
                    ) : (
                      <Input
                        id={id}
                        name={f.key}
                        type={f.change && PHONE_CHANGES.includes(f.change) ? "tel" : f.key === "email" ? "email" : "text"}
                        defaultValue={p[f.key]}
                        placeholder={f.change && PHONE_CHANGES.includes(f.change) ? "+251 91 234 5678" : f.key === "email" ? "name@example.org" : undefined}
                        className="h-11 border-slate-300 focus:border-brand-green focus:ring-brand-green/20"
                      />
                    )}
                  </FormField>
                );
              })}
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
