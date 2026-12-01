"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { ApiError } from "@/lib/api";

/** The change-password calls; the layout passes them in (components never import features). */
export interface PasswordChangeApi {
  /** Checks the old password and sends the OTP; resolves to the masked mobile number. */
  requestOtp: (oldPassword: string, newPassword: string) => Promise<string>;
  /** Checks the OTP and sets the new password in Keycloak. */
  verify: (otp: string, newPassword: string) => Promise<void>;
}

interface ChangePasswordModalProps {
  api: PasswordChangeApi;
  isOpen: boolean;
  onClose: () => void;
  /** Called from the success step: the password changed, so the user signs in again. */
  onSignInAgain: () => void;
}

type Step = "form" | "otp" | "done";

const RESEND_SECONDS = 60;
const LABEL = "text-sm font-bold text-zinc-700";

const SUBTITLES: Record<Step, string> = {
  form: "Enter your current password and choose a new one.",
  otp: "Enter the 6-digit code we sent to your phone.",
  done: "Your password has been changed.",
};

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
}

function PasswordField({ id, name, label, autoComplete }: { id: string; name: string; label: string; autoComplete: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className={LABEL} htmlFor={id}>
        {label}
        <span className="ml-1 text-danger">*</span>
      </label>
      <Input id={id} name={name} type="password" autoComplete={autoComplete} placeholder="••••••••" required />
    </div>
  );
}

export function ChangePasswordModal({ api, isOpen, onClose, onSignInAgain }: ChangePasswordModalProps) {
  const [step, setStep] = useState<Step>("form");
  // Kept only while the modal is open: the resend asks the backend to check the old password again.
  const [passwords, setPasswords] = useState<{ old: string; next: string } | null>(null);
  const [destination, setDestination] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const close = () => {
    setStep("form");
    setPasswords(null);
    setDestination("");
    setError(null);
    setResendIn(0);
    onClose();
  };

  const sendOtp = async (old: string, next: string) => {
    setError(null);
    setBusy(true);
    try {
      setDestination(await api.requestOtp(old, next));
      setPasswords({ old, next });
      setStep("otp");
      setResendIn(RESEND_SECONDS);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const onSubmitPasswords = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const old = String(form.get("old_password") ?? "");
    const next = String(form.get("new_password") ?? "");
    const confirm = String(form.get("confirm_password") ?? "");
    if (!old) return setError("Enter your current password.");
    if (next.length < 8) return setError("New password must be at least 8 characters.");
    if (next !== confirm) return setError("New passwords do not match.");
    if (next === old) return setError("New password must be different from the current one.");
    void sendOtp(old, next);
  };

  const onSubmitOtp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const otp = String(new FormData(e.currentTarget).get("otp") ?? "").trim();
    if (!/^\d{6}$/.test(otp)) return setError("Enter the 6-digit code.");
    if (!passwords) return setStep("form");
    setError(null);
    setBusy(true);
    try {
      await api.verify(otp, passwords.next);
      setPasswords(null);
      setStep("done");
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={step === "done" ? onSignInAgain : close} title="Change password" subtitle={SUBTITLES[step]} size="md">
      {error && <ErrorAlert message={error} className="mb-5" />}

      {step === "form" && (
        <form className="flex flex-col gap-5" onSubmit={onSubmitPasswords}>
          <PasswordField id="change-old-password" name="old_password" label="Current password" autoComplete="current-password" />
          <PasswordField id="change-new-password" name="new_password" label="New password" autoComplete="new-password" />
          <PasswordField id="change-confirm-password" name="confirm_password" label="Confirm new password" autoComplete="new-password" />
          <Button type="submit" variant="brand" size="lg" disabled={busy} className="h-11 w-full rounded-lg">
            <span className="text-[15px] font-semibold">{busy ? "Checking…" : "Send code"}</span>
          </Button>
        </form>
      )}

      {step === "otp" && (
        <form className="flex flex-col gap-5" onSubmit={onSubmitOtp}>
          <p className="text-[14px] text-zinc-600">
            A code valid for 5 minutes has been sent to <span className="font-semibold">{destination}</span>, your registered phone number.
          </p>
          <div className="flex flex-col gap-1.5">
            <label className={LABEL} htmlFor="change-otp">
              One-time code<span className="ml-1 text-danger">*</span>
            </label>
            <Input id="change-otp" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" required />
          </div>
          <Button type="submit" variant="brand" size="lg" disabled={busy} className="h-11 w-full rounded-lg">
            <span className="text-[15px] font-semibold">{busy ? "Updating…" : "Change password"}</span>
          </Button>
          <button
            type="button"
            disabled={busy || resendIn > 0 || !passwords}
            onClick={() => passwords && void sendOtp(passwords.old, passwords.next)}
            className="self-center text-sm font-semibold text-brand-green transition-colors hover:text-brand-green-dark disabled:cursor-not-allowed disabled:text-zinc-400"
          >
            {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
          </button>
        </form>
      )}

      {step === "done" && (
        <div className="flex flex-col gap-4 rounded-lg border border-brand-border bg-brand-mint px-5 py-4 text-[14px] text-emerald-800" role="status">
          <p className="font-semibold">Password changed</p>
          <p className="leading-relaxed">For your security you will be signed out. Sign in again with your new password.</p>
          <Button type="button" variant="brand" size="lg" onClick={onSignInAgain} className="h-11 w-full rounded-lg">
            <span className="text-[15px] font-semibold">Sign in again</span>
          </Button>
        </div>
      )}
    </Modal>
  );
}
