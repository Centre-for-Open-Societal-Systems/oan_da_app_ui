import { useCallback, useEffect, useRef, useState } from "react";
import { getMasterData } from "@/features/masterData";
import { describeRegistryIntakeError, fetchRegistryIntakeForm } from "./api";
import { loadCatalogLists, type IntakeCatalogs } from "./catalogs";
import { readIntakeForm, sectionAttributes, type IntakeForm, type IntakeSection } from "./form";
import type { GeoLevel } from "./rules";

export type IntakeFormState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; form: IntakeForm };

interface LoadedIntakeForm {
  form: IntakeForm;
}

const loading = new Map<string, Promise<LoadedIntakeForm>>();

/**
 * The form, read once while a read is on its way: a screen that mounts twice (React does in development) shares the
 * one call. Nothing is kept once it answers, so the next visit reads the registry's form again. Its dropdown lists
 * are not read here: a step reads its own when it is shown (useIntakeCatalogs).
 */
export function loadIntakeForm(formName: string): Promise<LoadedIntakeForm> {
  let found = loading.get(formName);
  if (!found) {
    found = fetchRegistryIntakeForm(formName)
      .then((answer) => {
        const form = readIntakeForm(answer);
        if (!form.sections.length) throw new Error("The registry returned a form without sections.");
        return { form };
      })
      .finally(() => loading.delete(formName));
    loading.set(formName, found);
  }
  return found;
}

/**
 * The live form of a registry: GET /registry_intake_form. There is no built-in copy of the form: when it cannot be
 * read the screen says so and offers `reload`.
 */
export function useIntakeForm(formName: string): IntakeFormState & { reload: () => void } {
  const [state, setState] = useState<IntakeFormState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    loadIntakeForm(formName)
      .then(
        (ready) => live && setState({ status: "ready", ...ready }),
        (err: unknown) => live && setState({ status: "error", message: describeRegistryIntakeError(err) }),
      );
    return () => {
      live = false;
    };
  }, [formName, attempt]);

  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, reload };
}

/**
 * The dropdown lists of a form, read as its steps need them: one Master Data read per list, each list once.
 * `ensure(sections)` reads what those sections still lack and resolves with every list read so far; `isReady(section)`
 * says whether a section's lists have been asked for and answered (a list that could not be read counts: its dropdown
 * is then empty, and the next `ensure` asks for it again).
 */
export function useIntakeCatalogs(form: IntakeForm) {
  const [state, setState] = useState<{ catalogs: IntakeCatalogs; answered: string[] }>({ catalogs: {}, answered: [] });
  const held = useRef<{ catalogs: IntakeCatalogs; answered: Set<string> }>({ catalogs: {}, answered: new Set() });

  const ensure = useCallback(
    async (sections: IntakeSection[]): Promise<IntakeCatalogs> => {
      const asked = [...new Set(sections.flatMap((s) => sectionAttributes(form, s)))];
      const wanted = asked.filter((attribute) => !(attribute in held.current.catalogs));
      if (wanted.length) {
        const read = await loadCatalogLists(wanted);
        held.current = { catalogs: { ...held.current.catalogs, ...read }, answered: new Set([...held.current.answered, ...wanted]) };
        setState({ catalogs: held.current.catalogs, answered: [...held.current.answered] });
      }
      return held.current.catalogs;
    },
    [form],
  );

  const isReady = useCallback((section: IntakeSection) => sectionAttributes(form, section).every((attribute) => state.answered.includes(attribute)), [form, state.answered]);
  return { catalogs: state.catalogs, ensure, isReady };
}

export interface GeoOption {
  code: string;
  name: string;
}

/**
 * The places of one level under a parent's code, from the geo Master Data (GET /get_master_data?data_type=geo). A
 * region has no parent; a lower level without one has nothing to list.
 */
export function useGeoOptions(level: GeoLevel, parent: string | undefined): GeoOption[] {
  const [found, setFound] = useState<{ key: string; options: GeoOption[] }>({ key: "", options: [] });
  const key = level === "region" ? "region" : parent ? `${level}:${parent}` : "";

  useEffect(() => {
    if (!key) return;
    let live = true;
    getMasterData<{ code?: string | null; name?: string | null }>({ data_type: "geo", field_name: level, ...(level === "region" ? {} : { parent }) })
      .then((rows) => rows.flatMap((r) => (r.code ? [{ code: String(r.code), name: r.name || String(r.code) }] : [])).sort((a, b) => a.name.localeCompare(b.name)))
      .then(
        (options) => live && setFound({ key, options }),
        () => live && setFound({ key, options: [] }),
      );
    return () => {
      live = false;
    };
  }, [key, level, parent]);

  return found.key === key ? found.options : [];
}
