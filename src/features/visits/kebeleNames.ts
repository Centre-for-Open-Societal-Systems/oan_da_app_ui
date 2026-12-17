import { areaName, loadAreaNames } from "@/features/masterData";

// Visits carry the Kebele as a code ("10607101003"); people read its name. The names come from the shared geo name
// lookup (@/features/masterData: the user's area tree read from /me, with the Kebeles of their own Woreda).

/**
 * The Kebele's name; "Data Not Found" for a code the user's area tree does not hold once it is read; else the value
 * as given (before the tree is read, or a name the backend already sent). null stays null.
 */
export const kebeleName = (kebele: string | null | undefined): string | null => (kebele ? areaName(kebele) : null);

/** Waits for the user's area tree (pass a Woreda code too to read its Kebeles). Never throws. */
export const loadKebeleNames = (kebeles: (string | null | undefined)[]): Promise<void> => loadAreaNames(kebeles);
