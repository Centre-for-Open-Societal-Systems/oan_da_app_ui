import { areaName, loadAreaNames } from "@/features/masterData";

/** The places of a farmer as the lists show them. */
interface FarmerPlaces {
  kebele: string;
  woreda: string;
  region: string;
}

/**
 * The farmers with their Kebele, Woreda and Region as names. The Farmer Registry sends names (kebele_name, …); a value
 * that is a geo code is named from the geo Master Data ("Data Not Found" when it does not hold it). Names are left as
 * they are, and need no call.
 */
export async function nameFarmerAreas<T extends FarmerPlaces>(farmers: T[]): Promise<T[]> {
  await loadAreaNames(farmers.flatMap((f) => [f.kebele, f.woreda, f.region]));
  return farmers.map((f) => ({ ...f, kebele: areaName(f.kebele) || f.kebele, woreda: areaName(f.woreda), region: areaName(f.region) }));
}
