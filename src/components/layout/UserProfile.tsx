"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/useAuthStore";
import { ROLE_LABELS } from "@/lib/rbac";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { ChangePasswordModal, type PasswordChangeApi } from "./ChangePasswordModal";
import { ChevronDownIcon, initialsFor } from "./headerIcons";

/** `passwordChange`: the change-password calls; without them the menu has no "Change password". */
export function UserProfile({ passwordChange }: { passwordChange?: PasswordChangeApi }) {
  const router = useRouter();
  const { user, role, profile, logout } = useAuthStore();
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirmingLogout, setIsConfirmingLogout] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const name = user?.name ?? "Tadesse Alemu";
  const roleLabel = profile?.roleLabel ?? ROLE_LABELS[role];
  const initials = initialsFor(name, user?.email);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Logout is only performed after the user confirms in the dialog
  const handleLogout = () => {
    setIsConfirmingLogout(false);
    logout();
    router.push("/login");
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Styled as the Grievance portal's profile chip and menu: initials in a green circle, name and role beside it */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="User menu"
        aria-haspopup="true"
        aria-expanded={isOpen}
        className="group flex items-center gap-3 rounded-full border border-gray-200 bg-white p-1 transition-all duration-300 hover:-translate-y-0.5 hover:border-gray-300 hover:bg-gray-50 hover:shadow-md focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-green active:scale-95 sm:ml-2 lg:py-1.5 lg:pl-1.5 lg:pr-4"
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-green text-[13px] font-bold text-white shadow-sm transition-all duration-300 group-hover:rotate-3 group-hover:scale-110">
          {initials}
        </div>
        <div className="sr-only lg:not-sr-only lg:-mt-0.5 lg:flex lg:flex-col lg:items-start lg:text-left">
          <span title={name} className="max-w-[160px] truncate text-[14px] font-bold leading-tight text-ink">{name}</span>
          <span title={roleLabel} className="mt-0.5 max-w-[160px] truncate text-[13px] font-medium leading-tight text-ink-soft">{roleLabel}</span>
        </div>
        <ChevronDownIcon className={`ml-1 hidden h-4 w-4 text-slate-700 transition-transform duration-200 lg:block ${isOpen ? "rotate-180" : ""}`} strokeWidth={2.5} />
      </button>

      <div
        inert={!isOpen}
        className={`absolute right-0 z-50 mt-3 w-56 origin-top-right rounded-xl border border-gray-100 bg-white shadow-lg transition-all duration-200 ${isOpen ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none -translate-y-2 scale-95 opacity-0"}`}
      >
        <div className="border-b border-gray-100 px-5 py-4">
          <p className="break-all text-base font-bold text-ink">{name}</p>
          {user?.email && user.email !== name && <p className="mt-0.5 break-all text-xs text-gray-500">{user.email}</p>}
          <span className="mt-1.5 inline-block rounded-full border border-brand-green-dark/25 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-brand-green-dark">{roleLabel}</span>
        </div>

        <div className="py-2">
          <Link
            href="/profile"
            onClick={() => setIsOpen(false)}
            className="flex w-full items-center gap-3 px-5 py-3 text-[15px] font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <svg className="h-5 w-5 text-slate-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            My profile
          </Link>

          {passwordChange && (
            <button
              type="button"
              onClick={() => { setIsOpen(false); setIsChangingPassword(true); }}
              className="flex w-full items-center gap-3 px-5 py-3 text-left text-[15px] font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <svg className="h-5 w-5 text-slate-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              Change password
            </button>
          )}
        </div>

        <div className="border-t border-gray-100 py-2">
          <button
            type="button"
            onClick={() => { setIsOpen(false); setIsConfirmingLogout(true); }}
            className="flex w-full items-center gap-3 px-5 py-3 text-left text-[15px] font-medium text-danger-ink transition-colors hover:bg-red-50"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m16 17 5-5-5-5" />
              <path d="M21 12H9" />
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            </svg>
            Logout
          </button>
        </div>
      </div>

      {passwordChange && (
        <ChangePasswordModal
          api={passwordChange}
          isOpen={isChangingPassword}
          onClose={() => setIsChangingPassword(false)}
          onSignInAgain={() => { setIsChangingPassword(false); handleLogout(); }}
        />
      )}

      <Modal
        isOpen={isConfirmingLogout}
        onClose={() => setIsConfirmingLogout(false)}
        title="Log Out?"
        icon={
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-danger-tint text-danger">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </span>
        }
        footer={
          <>
            <Button type="button" variant="outline" className="h-10 rounded-lg px-5 font-semibold" onClick={() => setIsConfirmingLogout(false)}>
              Cancel
            </Button>
            <Button type="button" className="h-10 rounded-lg bg-danger px-5 font-semibold text-white hover:bg-red-700" onClick={handleLogout} autoFocus>
              Yes, log out
            </Button>
          </>
        }
      >
        <p className="text-[14px] leading-relaxed text-ink-soft">
          Are you sure you want to log out of the Ethiopia Agent Portal? Any unsynced offline changes stay on this device
          and will sync the next time you sign in. Unsubmitted form drafts are cleared.
        </p>
      </Modal>
    </div>
  );
}
