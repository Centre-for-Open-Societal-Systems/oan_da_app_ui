import type { IntakeForm, IntakeSection } from "./form";
import { cropKey } from "./plans";
import { isBlank, multiValues, type IntakeRow, type IntakeValues } from "./rules";

// A table about the lands of the form's own Sowing table (oan-sowing-register: the infestation incidents of a sowing).
// Its oan-sowing "land" column picks one of the lands the Sowing rows hold (independent, or a cluster's), and its other
// oan-sowing columns take that land's cluster status, cluster name and crop. A land whose Sowing row says Pest / Disease
// Occurrence Yes needs at least one row here.

/** One land of the Sowing rows, as the picker offers it. */
export interface SowingLand {
  key: string;
  land: string;
  /** What the cluster status column takes: the Sowing row's own spelling of it when it has one. */
  status: string;
  clustered: boolean;
  clusterName: string;
  commodity: string;
  /** A Sowing row of this land says Pest / Disease Occurrence Yes. */
  pest: boolean;
}

const textOf = (value: unknown): string => (isBlank(value) ? "" : String(value).trim());
const loose = (value: unknown) => textOf(value).replace(/\s+/g, " ").toLowerCase();

/** What a cluster status says: independent, clustered, or both (NON_CLUSTERED is independent). */
function statusOf(value: unknown): { independent: boolean; clustered: boolean } {
  const said = textOf(value).toUpperCase().replaceAll("CLUSTER_STATUS_", "").replace(/NON[_ -]?CLUSTER(ED)?/g, "INDEPENDENT");
  return { independent: said.includes("INDEPENDENT"), clustered: said.includes("CLUSTER") };
}

/** A Yes of a Yes / No column, however it is stored (true, "yes", YES_NO_YES). */
export const isYes = (value: unknown): boolean => ["true", "yes", "y", "1"].includes(loose(value)) || /(^|_)YES$/i.test(textOf(value));

/** The Sowing section a table's lands come from: the one of its oan-sowing-register. */
export const sowingSource = (form: IntakeForm, section: IntakeSection): IntakeSection | undefined =>
  section.sowingRegister ? form.sections.find((s) => s.registerId === section.sowingRegister && s.id !== section.id) : undefined;

/** The column of the table that takes `role` of the Sowing land (oan-sowing). */
const roleColumn = (section: IntakeSection, role: string) => section.fields.find((f) => f.sowing === role)?.name;

/**
 * The lands the Sowing rows hold, once each per land, status, cluster and crop. A row with no cluster status is
 * independent when it has a land_id and clustered when it has a cluster_land_id.
 */
export function sowingLands(form: IntakeForm, values: IntakeValues, section: IntakeSection): SowingLand[] {
  const source = sowingSource(form, section);
  const found = new Map<string, SowingLand>();
  const add = (land: unknown, clustered: boolean, status: string, clusterName: unknown, commodity: unknown, pest: unknown) => {
    if (isBlank(land)) return;
    const key = [textOf(land).toUpperCase(), clustered ? "CLUSTERED" : "INDEPENDENT", loose(clusterName), cropKey(commodity)].join("|");
    const held = found.get(key);
    if (held) held.pest ||= isYes(pest);
    else found.set(key, { key, land: textOf(land), status, clustered, clusterName: textOf(clusterName), commodity: textOf(commodity), pest: isYes(pest) });
  };
  for (const row of source ? (values[source.id] ?? []) : []) {
    const said = textOf(row.cluster_status);
    const { independent, clustered } = said ? statusOf(said) : { independent: !isBlank(row.land_id), clustered: !isBlank(row.cluster_land_id) };
    // The status column takes the Sowing row's own value for the part (its multi-select holds one of each).
    const spelled = (want: "independent" | "clustered", fallback: string) => (said.startsWith("[") ? multiValues(said) : [said]).find((v) => statusOf(v)[want]) ?? fallback;
    if (independent) add(row.land_id, false, spelled("independent", "INDEPENDENT"), "", row.commodity, row.has_pest_disease);
    if (clustered) add(row.cluster_land_id || (independent ? "" : row.land_id), true, spelled("clustered", "CLUSTERED"), row.cluster_name, independent ? "" : row.commodity, row.cluster_has_pest_disease);
  }
  return [...found.values()];
}

/** What picking a Sowing land writes into the row: its land, cluster status, cluster name and crop; emptied for none. */
export function sowingPatch(section: IntakeSection, land: SowingLand | null): IntakeRow {
  const patch: IntakeRow = {};
  const put = (role: string, value: string) => {
    const column = roleColumn(section, role);
    if (column) patch[column] = land ? value : "";
  };
  put("land", land?.land ?? "");
  put("cluster_status", land?.status ?? "");
  put("cluster_name", land?.clusterName ?? "");
  put("commodity", land?.commodity ?? "");
  return patch;
}

/** The Sowing land a row holds: the one with its land, cluster status, cluster name and crop. */
export function heldSowingLand(lands: SowingLand[], section: IntakeSection, row: IntakeRow): SowingLand | undefined {
  const at = (role: string) => {
    const column = roleColumn(section, role);
    return column ? (row[column] ?? "") : undefined;
  };
  return lands.find((l) => {
    const status = at("cluster_status");
    const name = at("cluster_name");
    const crop = at("commodity");
    return (
      textOf(at("land")).toUpperCase() === l.land.toUpperCase() &&
      (status === undefined || statusOf(status).clustered === l.clustered) &&
      (name === undefined || loose(name) === loose(l.clusterName)) &&
      (crop === undefined || cropKey(crop) === cropKey(l.commodity))
    );
  });
}

/**
 * Whether a row's land no longer agrees with the Sowing rows: it names a land, but no Sowing land has that land with
 * its cluster status, its cluster (for a clustered one) and its crop (blank parts of the row agree with anything).
 */
export function staleSowingLand(lands: SowingLand[], section: IntakeSection, row: IntakeRow): boolean {
  const column = (role: string) => roleColumn(section, role);
  const land = row[column("land") ?? ""];
  if (isBlank(land)) return false;
  return !lands.some((l) => {
    const status = row[column("cluster_status") ?? ""];
    const name = row[column("cluster_name") ?? ""];
    const crop = row[column("commodity") ?? ""];
    if (textOf(land).toUpperCase() !== l.land.toUpperCase()) return false;
    if (!isBlank(status) && (l.clustered ? !statusOf(status).clustered : !statusOf(status).independent)) return false;
    if (!isBlank(crop) && !(l.clustered && !l.commodity) && cropKey(crop) !== cropKey(l.commodity)) return false;
    return !l.clustered || isBlank(name) || loose(name) === loose(l.clusterName);
  });
}

/** The lands whose Sowing row says Pest / Disease Occurrence Yes and that no row of the table names, each once. */
export function lacksIncidents(lands: SowingLand[], section: IntakeSection, rows: IntakeRow[]): string[] {
  const column = roleColumn(section, "land") ?? "land_id";
  const named = new Set(rows.map((r) => textOf(r[column]).toUpperCase()));
  return [...new Set(lands.filter((l) => l.pest && !named.has(l.land.toUpperCase())).map((l) => l.land))];
}
