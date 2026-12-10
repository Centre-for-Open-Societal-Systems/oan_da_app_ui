"use client";

import { useEffect, useState } from "react";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { MultiSelectDropdown } from "@/components/ui/MultiSelectDropdown";
import { listKbGeo, type KbAudienceScope, type KbGeo, type KbGeoLevel } from "@/features/communication";
import { areaCodesOf, useUserAreaPreset, type AreaPreset } from "@/features/geo";

/**
 * The audience picked in the form. Region and Zone are one area each (empty = everything under the level above);
 * `woredas` is one or more Woredas of the Zone; `kebeles` is one or more Kebeles of the one Woreda they sit in.
 * `woreda` is the Woreda /me gives (locked), never picked.
 */
export interface AudienceDraft {
  region: string;
  zone: string;
  woreda: string;
  woredas: string[];
  kebeles: string[];
}

const codes = (saved: KbAudienceScope[] | undefined, key: "woreda" | "kebele") => Array.from(new Set((saved ?? []).map((s) => s[key]).filter((c): c is string => !!c)));

/**
 * The starting audience. A level GET /me gives (the preset, see useUserAreaPreset) is the user's own and fixed; a level
 * /me does not give is picked. An edited item starts from its saved scopes, except the levels /me fixes.
 */
export function initialAudience(preset: AreaPreset, saved?: KbAudienceScope[]): AudienceDraft {
  const first = saved?.[0];
  return {
    region: preset.region?.code ?? first?.region ?? "",
    zone: preset.zone?.code ?? first?.zone ?? "",
    woreda: preset.woreda?.code ?? "",
    woredas: preset.woreda ? [] : codes(saved, "woreda"),
    kebeles: preset.kebele ? [preset.kebele.code] : codes(saved, "kebele"),
  };
}

/**
 * The draft as audience_scopes: one row per Kebele of the one Woreda, else one row per Woreda, else the Region or Zone
 * picked, else [] (everyone).
 */
export function audienceScopes(d: AudienceDraft): KbAudienceScope[] {
  const base: KbAudienceScope = {};
  if (d.region) base.region = d.region;
  if (d.zone) base.zone = d.zone;
  const oneWoreda = d.woreda || (d.woredas.length === 1 ? d.woredas[0] : "");
  if (oneWoreda && d.kebeles.length) return d.kebeles.map((kebele) => ({ ...base, woreda: oneWoreda, kebele }));
  if (d.woreda) return [{ ...base, woreda: d.woreda }];
  if (d.woredas.length) return d.woredas.map((woreda) => ({ ...base, woreda }));
  return d.region ? [base] : [];
}

/** Areas of one level under `parent`; undefined while loading, [] when there is no parent or the call fails. */
function useGeo(level: KbGeoLevel, parent: string | undefined): KbGeo[] | undefined {
  const [loaded, setLoaded] = useState<{ key: string; items: KbGeo[] } | null>(null);
  const key = `${level}:${parent ?? ""}`;
  useEffect(() => {
    if (!parent) return;
    let live = true;
    listKbGeo(level, parent).then((items) => live && setLoaded({ key, items }), () => live && setLoaded({ key, items: [] }));
    return () => {
      live = false;
    };
  }, [level, parent, key]);
  if (!parent) return [];
  return loaded?.key === key ? loaded.items : undefined;
}

const nameOf = (list: KbGeo[] | undefined, code: string) => list?.find((a) => a.code === code)?.name ?? code;
const loadingHint = (list: KbGeo[] | undefined, empty: string) => (list === undefined ? "Loading…" : list.length === 0 ? empty : undefined);
const LOCKED = "cursor-not-allowed bg-surface text-ink-soft";

function Multi({ id, label, items, selected, onChange, hint, placeholder }: { id: string; label: string; items: KbGeo[] | undefined; selected: string[]; onChange: (codes: string[]) => void; hint: string; placeholder: string }) {
  return (
    <FormField label={label} htmlFor={id} hint={hint}>
      <MultiSelectDropdown id={id} placeholder={placeholder} options={(items ?? []).map((a) => a.name)} selected={selected.map((c) => nameOf(items, c))}
        onChange={(names) => onChange(names.map((n) => items?.find((a) => a.name === n)?.code ?? n))} disabled={!items?.length} />
    </FormField>
  );
}

/**
 * The audience of a Knowledge item. Every level GET /me gives is shown as the user's own and read-only; every other
 * level is picked, each list under the level above (the codes of a locked level stand in for the picks above it).
 */
export function AudienceFields({ value, onChange }: { value: AudienceDraft; onChange: (d: AudienceDraft) => void }) {
  const preset = useUserAreaPreset();
  const set = (patch: Partial<AudienceDraft>) => onChange({ ...value, ...patch });

  // The parent of each list: a locked level's own code (its parents are in it), else the pick above.
  const regionParent = preset.region?.code || value.region || areaCodesOf(preset.zone?.code ?? preset.woreda?.code ?? preset.kebele?.code).region || "";
  const zoneParent = preset.zone?.code || value.zone || areaCodesOf(preset.woreda?.code ?? preset.kebele?.code).zone || "";
  const woredaParent = preset.woreda?.code || (value.woredas.length === 1 ? value.woredas[0] : "") || areaCodesOf(preset.kebele?.code).woreda || "";

  const regions = useGeo("region", "ET");
  const zones = useGeo("zone", regionParent || undefined);
  const woredas = useGeo("woreda", zoneParent || undefined);
  const kebeles = useGeo("kebele", woredaParent || undefined);

  const lockedName = (level: "region" | "zone" | "woreda" | "kebele", list: KbGeo[] | undefined) => {
    const area = preset[level];
    return area ? area.name || nameOf(list, area.code) : "—";
  };
  const kebeleHint = !woredaParent ? "Pick a Woreda first." : loadingHint(kebeles, "No kebeles found.") ?? (value.kebeles.length ? `${value.kebeles.length} selected` : "None selected = whole Woreda.");

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {preset.region ? (
        <FormField label="Region" htmlFor="kb-region" hint="Your assigned Region.">
          <Input id="kb-region" value={lockedName("region", regions)} readOnly aria-readonly="true" tabIndex={-1} className={LOCKED} />
        </FormField>
      ) : (
        <FormField label="Region" htmlFor="kb-region" hint={loadingHint(regions, "No regions found.") ?? (value.region ? undefined : "None selected = all regions.")}>
          <Select id="kb-region" value={value.region} disabled={!regions?.length} onChange={(e) => set({ region: e.target.value, zone: "", woreda: "", woredas: [], kebeles: [] })}>
            <option value="">All regions</option>
            {(regions ?? []).map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
          </Select>
        </FormField>
      )}

      {preset.zone ? (
        <FormField label="Zone" htmlFor="kb-zone" hint="Your assigned Zone.">
          <Input id="kb-zone" value={lockedName("zone", zones)} readOnly aria-readonly="true" tabIndex={-1} className={LOCKED} />
        </FormField>
      ) : (
        <FormField label="Zone" htmlFor="kb-zone" hint={!regionParent ? "Pick a Region first." : loadingHint(zones, "No zones found.") ?? (value.zone ? undefined : "None selected = whole Region.")}>
          <Select id="kb-zone" value={value.zone} disabled={!zones?.length} onChange={(e) => set({ zone: e.target.value, woredas: [], kebeles: [] })}>
            <option value="">All zones</option>
            {(zones ?? []).map((z) => <option key={z.code} value={z.code}>{z.name}</option>)}
          </Select>
        </FormField>
      )}

      {preset.woreda ? (
        <FormField label="Woreda" htmlFor="kb-woreda" hint="Your assigned Woreda.">
          <Input id="kb-woreda" value={lockedName("woreda", woredas)} readOnly aria-readonly="true" tabIndex={-1} className={LOCKED} />
        </FormField>
      ) : (
        <Multi id="kb-woredas" label="Woreda" placeholder="All woredas" items={woredas} selected={value.woredas} onChange={(woredas) => set({ woredas, kebeles: [] })}
          hint={!zoneParent ? "Pick a Zone first." : loadingHint(woredas, "No woredas found.") ?? (value.woredas.length ? `${value.woredas.length} selected` : "None selected = whole Zone.")} />
      )}

      {preset.kebele ? (
        <FormField label="Kebele" htmlFor="kb-kebele" hint="Your assigned Kebele.">
          <Input id="kb-kebele" value={lockedName("kebele", kebeles)} readOnly aria-readonly="true" tabIndex={-1} className={LOCKED} />
        </FormField>
      ) : (
        <Multi id="kb-kebele" label="Kebele" placeholder="All kebeles" items={kebeles} selected={value.kebeles} onChange={(kebeles) => set({ kebeles })} hint={kebeleHint} />
      )}
    </div>
  );
}
