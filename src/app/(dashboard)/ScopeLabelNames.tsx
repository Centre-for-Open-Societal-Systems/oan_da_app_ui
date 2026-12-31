"use client";

import { useEffect } from "react";
import { areaName, loadAreaNames } from "@/features/geo";
import { useAuthStore } from "@/store/useAuthStore";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * "Woreda · ET040101" → "Woreda · Bako Tibe": each of these area codes in a scope line swapped for its name, whatever
 * the code looks like (only whole codes: ET01 does not touch ET0101). Codes with no name are kept.
 */
export function nameAreaCodes(label: string, names: Record<string, string>): string {
  const codes = Object.keys(names).sort((a, b) => b.length - a.length);
  if (codes.length === 0) return label;
  return label.replace(new RegExp(`(?<![\\w])(?:${codes.map(escape).join("|")})(?![\\w])`, "g"), (code) => names[code] ?? code);
}

// /me's scope line (sidebar footer, header, profile) carries area codes; the backend has no names for it yet. This
// swaps the user's own area codes (their /me location and scope) for the names of their area tree, in the stored
// profile, once per new line. Best effort: codes stay on failure.
export function ScopeLabelNames() {
  const label = useAuthStore((s) => s.profile?.scopeLabel);

  useEffect(() => {
    const { profile } = useAuthStore.getState();
    const own = [
      ...Object.values(profile?.location ?? {}).map((at) => (at && typeof at === "object" && "id" in at ? at.id : null)),
      ...(profile?.scope?.regions ?? []),
      ...(profile?.scope?.zones ?? []),
      ...(profile?.scope?.woredas ?? []),
    ];
    const codes = [...new Set(own.filter((c): c is string => !!c && !!label?.includes(c)))];
    if (!label || codes.length === 0) return;
    let live = true;
    loadAreaNames(codes)
      .then(() => {
        if (!live) return;
        const names = Object.fromEntries(codes.filter((c) => areaName(c) !== c).map((c) => [c, areaName(c)]));
        const named = nameAreaCodes(label, names);
        const now = useAuthStore.getState().profile;
        if (named !== label && now?.scopeLabel === label) useAuthStore.setState({ profile: { ...now, scopeLabel: named } });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [label]);

  return null;
}
