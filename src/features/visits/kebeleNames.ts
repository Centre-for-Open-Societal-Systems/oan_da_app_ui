import { areaName, loadAreaNames } from "@/features/masterData";

// Visits carry the Kebele as a P-code ("ET140108101008"); people read its name. The names come from the shared geo
// name lookup (@/features/geo: the Kebeles under the code's Woreda, cached for every screen).

/**
 * The Kebele's name once loaded; "Data Not Found" for a code its Woreda's list does not hold; else the value as given
 * (a code not read yet, or a name the backend already sent). null stays null.
 */
export const kebeleName = (kebele: string | null | undefined): string | null => (kebele ? areaName(kebele) : null);

/** Reads the names of these Kebeles' codes (one call per Woreda). Never throws: an unread name shows as its code. */
export const loadKebeleNames = (kebeles: (string | null | undefined)[]): Promise<void> => loadAreaNames(kebeles);
