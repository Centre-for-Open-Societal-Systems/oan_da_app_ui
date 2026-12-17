// The geo name lookup lives in @/features/masterData (no React, so plain modules and Server Components can use it);
// re-exported here for the geo screens.
export { AREA_NOT_FOUND, areaName, isGeoCode, loadAreaNames, resetAreaNames } from "@/features/masterData";
