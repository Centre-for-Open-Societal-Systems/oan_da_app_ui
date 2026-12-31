"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { INPUT_LABEL } from "@/components/ui/Input";
import { PasswordInput as BasePasswordInput, type PasswordInputProps } from "@/components/ui/PasswordInput";

/** Input styling shared by the sign-in and register forms. */
export const AUTH_INPUT = "short:h-10 bg-white transition-shadow duration-300 hover:border-emerald-400 focus:shadow-[0_0_0_3px_rgba(0,130,64,0.12)]";
export const AUTH_LABEL = INPUT_LABEL;

interface AuthCardProps {
  /** Gold tab above the card, e.g. "Agent Sign-In". */
  tab: string;
  title: string;
  subtitle: string;
  /** Wider card for longer forms. */
  wide?: boolean;
  children: ReactNode;
}

// The floating card used by /login and /register: gold tab, Ethiopian ARTI logo, title and the form below.
export function AuthCard({ tab, title, subtitle, wide, children }: AuthCardProps) {
  // The entrance animation sits on its own wrapper: an animated transform would otherwise override the hover lift.
  return (
    <div className={`w-full animate-card-in ${wide ? "max-w-[560px]" : "max-w-[480px]"}`}>
    <div className="group relative w-full transition-transform duration-500 ease-out hover:-translate-y-2">
      <div className="absolute -top-[32px] left-4 md:left-6 z-0 rounded-t-lg bg-brand-gold px-4 sm:px-5 md:px-6 pt-2 pb-5 text-[12px] sm:text-[13px] font-bold uppercase tracking-wider text-emerald-950 cursor-default">
        {tab}
      </div>

      <div className="relative z-10 flex flex-col gap-5 md:gap-6 rounded-[20px] bg-white p-5 sm:p-6 md:p-8 md:short:p-6 tiny:p-4 md:tiny:p-5 short:gap-4 md:short:gap-4 tiny:gap-3 md:tiny:gap-3 shadow-2xl transition-shadow duration-500 ease-out group-hover:shadow-[0_40px_80px_-20px_rgba(0,0,0,0.3)]">
        <div className="flex flex-col items-center gap-3 md:gap-4 short:gap-2 md:short:gap-2 text-center">
          <Image src="/images/ethiopian-arti-logo.png" alt="Ethiopian ARTI" width={720} height={142} preload className="h-auto w-[230px] short:w-[190px]" />
          <div>
            <h2 className="text-[20px] sm:text-[22px] short:text-[19px] sm:short:text-[19px] font-bold tracking-tight text-zinc-900">{title}</h2>
            <p className="mt-1 text-sm text-zinc-500 tiny:hidden">{subtitle}</p>
          </div>
        </div>

        {children}
      </div>
    </div>
    </div>
  );
}

/** The shared password field (show/hide eye toggle) with the sign-in form styling. */
export function PasswordInput(props: Omit<PasswordInputProps, "className">) {
  return <BasePasswordInput {...props} className={AUTH_INPUT} />;
}
