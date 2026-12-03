"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";

interface AvatarProps {
  name: string;
  /** Photo URL; the initials show without one, or when it fails to load. */
  avatar?: string;
  size?: "sm" | "lg";
  className?: string;
}

const isRemote = (src: string) => /^https?:\/\//.test(src);

/** Up to two initials of a name, e.g. "Mohammednur Yusuf" → "MY". */
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

// A person's photo, or their initials in a round badge.
export function Avatar({ name, avatar, size = "sm", className }: AvatarProps) {
  const sizeClasses = size === "lg" ? "h-20 w-20 text-[28px]" : "h-8 w-8 text-[12px]";
  // A registry photo link expires after about an hour, so a failed load falls back to the initials.
  const [failed, setFailed] = useState<string | null>(null);

  if (avatar && failed !== avatar) {
    // Registry photos come from the storage host with a signed link, so they bypass the image optimizer.
    return isRemote(avatar) ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={avatar} alt={name} width={80} height={80} onError={() => setFailed(avatar)} className={cn("shrink-0 rounded-full object-cover", sizeClasses, className)} />
    ) : (
      <Image src={avatar} alt={name} width={80} height={80} className={cn("shrink-0 rounded-full object-cover", sizeClasses, className)} />
    );
  }

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold",
        size === "lg" ? "bg-brand-green text-white" : "bg-brand-tint text-brand-green",
        sizeClasses,
        className,
      )}
      aria-hidden="true"
    >
      {initialsOf(name)}
    </div>
  );
}
