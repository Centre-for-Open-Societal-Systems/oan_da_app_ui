import { useCallback, useEffect, useRef, useState } from "react";
import { getMasterData } from "@/features/masterData";
import { describeRegistryIntakeError, fetchRegistryIntakeForm, listIntakeForms, type ApiIntakeFormOption } from "./api";
import { loadCatalogLists, type IntakeCatalogs } from "./catalogs";
import { readIntakeForm, sectionAttributes, sectionLists, type IntakeForm, type IntakeSection } from "./form";
import type { GeoLevel, IntakeValues } from "./rules";

export type IntakeFormState =
  | { status: "idle" }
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
export function loadIntakeForm(formName: string, formId: string): Promise<LoadedIntakeForm> {
  const key = `${formName}:${formId}`;
  let found = loading.get(key);
  if (!found) {
    found = fetchRegistryIntakeForm(formName, formId)
      .then((answer) => {
        const form = readIntakeForm(answer);
        if (!form.sections.length) throw new Error("The registry returned a form without sections.");
        return { form };
      })
      .finally(() => loading.delete(key));
    loading.set(key, found);
  }
  return found;
}

export type IntakeFormOptionsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; forms: ApiIntakeFormOption[] };

/**
 * The intake forms of a survey (GET /get_all_intake_forms?form_name=), read when the screen opens: one form is used as it
 * is, several are offered to pick from. `reload` asks again after a failure.
 */
export function useIntakeFormOptions(formName: string): IntakeFormOptionsState & { reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = `${formName}#${attempt}`;
  const [answer, setAnswer] = useState<{ key: string; state: IntakeFormOptionsState } | null>(null);

  useEffect(() => {
    let live = true;
    listIntakeForms(formName).then(
      (forms) => live && setAnswer({ key, state: { status: "ready", forms } }),
      (err: unknown) => live && setAnswer({ key, state: { status: "error", message: describeRegistryIntakeError(err) } }),
    );
    return () => {
      live = false;
    };
  }, [formName, key]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const state: IntakeFormOptionsState = answer?.key === key ? answer.state : { status: "loading" };
  return { ...state, reload };
}

/**
 * The live form of a registry: GET /registry_intake_form?form_id=&form_name=. There is no built-in copy of the form: when it cannot
 * be read the screen says so and offers `reload`.
 *
 * `request` says when to read it: null (or no `formId`) reads nothing (status "idle"), and each new value reads the form
 * again (a screen that opens the form on a button passes a count of the clicks).
 */
export function useIntakeForm(formName: string, formId: string | null, request: number | null = 0): IntakeFormState & { reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = request === null || !formId ? null : `${formName}:${formId}#${request}#${attempt}`;
  // The answer of the read for `key`; an answer for an older key counts as still loading.
  const [answer, setAnswer] = useState<{ key: string; state: IntakeFormState } | null>(null);

  useEffect(() => {
    if (key === null || !formId) return;
    let live = true;
    loadIntakeForm(formName, formId).then(
      (ready) => live && setAnswer({ key, state: { status: "ready", ...ready } }),
      (err: unknown) => live && setAnswer({ key, state: { status: "error", message: describeRegistryIntakeError(err) } }),
    );
    return () => {
      live = false;
    };
  }, [formName, formId, key]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const state: IntakeFormState = key === null ? { status: "idle" } : answer?.key === key ? answer.state : { status: "loading" };
  return { ...state, reload };
}

/**
 * The dropdown lists of a form, read as its steps need them: one Master Data read per list, each list once.
 * `ensure(sections, values)` reads what those sections still lack, the lists under a picked value (zones of the region
 * a row holds) included, and resolves with every list read so far; `isReady(section)` says whether a section's own lists
 * have been asked for and answered (a list that could not be read counts: its dropdown is then empty, and the next
 * `ensure` asks for it again). A list under a picked value does not hold the step back: its dropdown fills when read.
 */
export function useIntakeCatalogs(form: IntakeForm) {
  const [state, setState] = useState<{ catalogs: IntakeCatalogs; answered: string[] }>({ catalogs: {}, answered: [] });
  const held = useRef<{ catalogs: IntakeCatalogs; answered: Set<string> }>({ catalogs: {}, answered: new Set() });

  const ensure = useCallback(
    async (sections: IntakeSection[], values: IntakeValues = {}): Promise<IntakeCatalogs> => {
      const wanted = sections.flatMap((s) => sectionLists(form, s, values[s.id])).filter((list) => !(list.key in held.current.catalogs));
      if (wanted.length) {
        const read = await loadCatalogLists(wanted);
        held.current = { catalogs: { ...held.current.catalogs, ...read }, answered: new Set([...held.current.answered, ...wanted.map((l) => l.key)]) };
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
