import { getMasterData } from "@/features/masterData";

// The DA Registry holds coded fields as Master Data codes (education level DIPLOMA, specialisation CROP_PRODUCTION),
// and the DA Services APIs send them as they are. People read names, so a screen reads the code list of the field
// once (GET /get_master_data?data_type=attribute&field_name=<attribute id>) and shows the name of each code.

/** The Master Data attribute ids of the coded DA fields. */
export const CODE_ATTRIBUTES = {
  salutation: "PREFIX",
  gender: "GENDER",
  maritalStatus: "DA_MARITAL_STATUS",
  educationLevel: "DA_EDUCATION_LEVEL",
  specialisation: "DA_SPECIALISATION",
  position: "DA_POSITION",
  relationship: "DA_RELATIONSHIP",
} as const;

export type CodeAttribute = (typeof CODE_ATTRIBUTES)[keyof typeof CODE_ATTRIBUTES];

/** One value of a code list: the code the APIs carry and the name people read. */
export interface CodeValue {
  code: string;
  name: string;
}

const NONE: CodeValue[] = [];
const lists = new Map<CodeAttribute, CodeValue[]>();
const pending = new Map<CodeAttribute, Promise<CodeValue[]>>();

/** GET /get_master_data: the values of one attribute, in Master Data's own order. Rejects when it cannot be read. */
export async function listCodeValues(attribute: CodeAttribute): Promise<CodeValue[]> {
  const rows = await getMasterData({ data_type: "attribute", field_name: attribute });
  return rows.filter((r) => r.code).map((r) => ({ code: String(r.code), name: r.name || String(r.code) }));
}

/** The list as read so far; empty until loadCodeList has read it. */
export const codeList = (attribute: CodeAttribute): CodeValue[] => lists.get(attribute) ?? NONE;

/** Whether the list has been read (an attribute without values is read, and empty). */
export const isCodeListRead = (attribute: CodeAttribute): boolean => lists.has(attribute);

/**
 * Reads the code list of an attribute, once per page load. Never throws: a list that cannot be read stays unread
 * (isCodeListRead is false) and is asked for again by the next call, so a screen can show the code or offer a retry.
 */
export function loadCodeList(attribute: CodeAttribute): Promise<CodeValue[]> {
  const known = lists.get(attribute);
  if (known) return Promise.resolve(known);
  let call = pending.get(attribute);
  if (!call) {
    call = listCodeValues(attribute)
      .then(
        (rows) => {
          lists.set(attribute, rows);
          return rows;
        },
        () => NONE,
      )
      .finally(() => pending.delete(attribute));
    pending.set(attribute, call);
  }
  return call;
}

/** The name of a code in a list, else the value as given; empty stays empty. */
export function codeName(list: CodeValue[], code: string | null | undefined): string {
  if (!code) return "";
  return list.find((v) => v.code === code)?.name ?? code;
}

/** The list for a dropdown: the current value first when the list does not hold it, so it is never lost. */
export function codeOptions(list: CodeValue[], current: string | null | undefined): CodeValue[] {
  return current && !list.some((v) => v.code === current) ? [{ code: current, name: current }, ...list] : list;
}

/** What an empty code dropdown reads, e.g. "Select education level". */
export const codePlaceholder = (label: string): string => `Select ${label.toLowerCase()}`;

/** For tests: forget every list read so far (the Master Data cache is reset with resetMasterData). */
export function resetCodeLists(): void {
  lists.clear();
  pending.clear();
}
