import { getMasterData, type MasterDataRequest } from "@/features/masterData";
import { catalogLists, type IntakeForm, type ListRequest } from "./form";

// The dropdown lists of an intake form: each select widget names a Master Data list, read once with
// GET /get_master_data and the params of its widget-data-source (data_type, field_name, parent, page_size).

/** One value of a list. `id`, `code` and `name` are Master Data's value_id, value_code and value_display. */
export interface CatalogValue {
  id: string;
  code: string;
  name: string;
  /** The value this one belongs under (parent_value_id), when the list is nested. */
  parent?: string;
  /** Anything else the row carries: what the form's filter and copy rules read (species, requires_ear_tag, ...). */
  attributes: Record<string, unknown>;
}

/** List key (an attribute id, geo:region, geo:zone@ET04: see listKey) → its values. A list that could not be read is absent. */
export type IntakeCatalogs = Record<string, CatalogValue[]>;

interface CatalogRow {
  id?: string | null;
  code?: string | null;
  name?: string | null;
  parent?: string | null;
  attributes?: unknown;
  [key: string]: unknown;
}

/** The row keys the route always sends; the rest of a row is the value's own attributes. */
const ROW_KEYS = new Set(["id", "code", "name", "parent", "field_name", "sort_order", "attributes"]);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A value's attributes as the form's rules read them: by name, whatever Master Data nests them under. An attribute held
 * inside an object of the row (a JSON column) is also offered by its own name, unless the row has that name itself.
 */
function flatAttributes(attributes: Record<string, unknown>): Record<string, unknown> {
  const flat = { ...attributes };
  for (const nested of Object.values(attributes)) {
    if (!isObject(nested)) continue;
    for (const [name, value] of Object.entries(nested)) if (!(name in flat)) flat[name] = value;
  }
  return flat;
}

/** An attribute as text, the way a rule compares it: true and false in lower case whatever their spelling. */
export const attributeText = (value: unknown): string => (typeof value === "string" && /^(true|false)$/i.test(value.trim()) ? value.trim().toLowerCase() : String(value));

export function readCatalogRows(rows: CatalogRow[]): CatalogValue[] {
  return rows.flatMap((row) => {
    const id = row.id ?? row.code;
    if (!id) return [];
    const extra = Object.fromEntries(Object.entries(row).filter(([key]) => !ROW_KEYS.has(key)));
    return [
      {
        id: String(id),
        code: String(row.code ?? id),
        name: row.name || String(id),
        ...(row.parent ? { parent: String(row.parent) } : {}),
        attributes: flatAttributes({ ...extra, ...(isObject(row.attributes) ? row.attributes : {}) }),
      },
    ];
  });
}

/** Every list the form needs whatever its rows hold: see loadCatalogLists. A screen reads only the lists of the step it shows (sectionLists). */
export const loadIntakeCatalogs = (form: IntakeForm): Promise<IntakeCatalogs> => loadCatalogLists(catalogLists(form));

/** The lists asked for, read side by side, each once. A list that fails is left out: its dropdown then has no values. */
export async function loadCatalogLists(asked: ListRequest[]): Promise<IntakeCatalogs> {
  const lists = [...new Map(asked.map((l) => [l.key, l])).values()];
  const read = await Promise.all(lists.map(({ params }) => getMasterData<CatalogRow>(params as unknown as MasterDataRequest).then(readCatalogRows, () => null)));
  return Object.fromEntries(lists.flatMap(({ key }, i) => (read[i] ? [[key, read[i]]] : [])));
}

/** The value of a list a stored value names: by id or by code, whichever the field stores. */
export const catalogValue = (values: CatalogValue[] | undefined, stored: string | undefined): CatalogValue | undefined =>
  stored ? values?.find((v) => v.id === stored || v.code === stored) : undefined;
