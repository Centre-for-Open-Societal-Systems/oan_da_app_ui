// The one rule for an area input on any screen, read from GET /me alone (no role check). The rule itself lives in
// areaPreset.ts (ownAreaScope), next to the level codes it needs; this module is its public name for the screens.
// A level /me gives is locked (the user's own); a level it does not give is derived from the code below it, and only
// a level no code can fill is an input. The hook around it is useOwnArea.

export { ownAreaScope, type OwnAreaLocation, type OwnAreaScope } from "./areaPreset";
