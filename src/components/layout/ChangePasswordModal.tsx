"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, INPUT_LABEL } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { useCountdown } from "@/components/ui/useCountdown";
import { MIN_PASSWORD_LENGTH, OTP_PATTERN, OTP_RESEND_SECONDS, requestErrorMessage } from "@/lib/password";

/** The change-password calls; the layout passes them in (components never import features). */
export interface PasswordChangeApi {
  /** Checks the old password and sends the OTP; resolves to the masked mobile number. */
  requestOtp: (oldPassword: string, newPassword: string) => Promise<string>;
  /** Checks the OTP and sets, in Keycloak, the new password given to requestOtp. */
  verify: (otp: string) => Promise<void>;
}

interface ChangePasswordModalProps {
  api: PasswordChangeApi;
  isOpen: boolean;
  onClose: () => void;
  /**
   * Called from the success step, also when it is dismissed (Escape or backdrop): the backend has
   * ended every session of the user, so they must sign in again.
   */
  onSignInAgain: () => void;
}

type Step = "form" | "otp" | "done";

const SUBTITLES: Record<Step, string> = {
  form: "Enter your current password and choose a new one.",
  otp: "Enter the 6-digit code we sent to your phone.",
  done: "Your password has been changed.",
};

function PasswordField({ id, name, label, autoComplete }: { id: string; name: string; label: string; autoComplete: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className={INPUT_LABEL} htmlFor={id}>
        {label}
        <span className="ml-1 text-danger">*</span>
      </label>
      <PasswordInput id={id} name={name} autoComplete={autoComplete} />
    </div>
  );
}

/** The first problem with the form's passwords, or null when they can be sent. */
function passwordProblem(old: string, next: string, confirm: string): string | null {
  if (!old) return "Enter your current password.";
  if (next.length < MIN_PASSWORD_LENGTH) return `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (next !== confirm) return "New passwords do not match.";
  if (next === old) return "New password must be different from the current one.";
  return null;
}

export function ChangePasswordModal({ api, isOpen, onClose, onSignInAgain }: ChangePasswordModalProps) {
  const [step, setStep] = useState<Step>("form");
  const [destination, setDestination] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A new key remounts the OTP input, which clears it.
  const [otpKey, setOtpKey] = useState(0);
  const resend = useCountdown();
  // The passwords from the form, kept out of render state and only for "Resend code" (the backend
  // checks the old password again). Cleared on success, on close and on unmount.
  const passwords = useRef<{ old: string; next: string } | null>(null);
  // Request counter: reset() bumps it, so a request that finishes after the modal closed is ignored.
  const run = useRef(0);

  useEffect(() => {
    const kept = passwords;
    return () => {
      kept.current = null;
    };
  }, []);

  const reset = () => {
    run.current += 1;
    passwords.current = null;
    setStep("form");
    setDestination("");
    setError(null);
    setBusy(false);
    resend.reset();
  };

  const close = () => {
    reset();
    onClose();
  };

  const signInAgain = () => {
    reset();
    onSignInAgain();
  };

  const sendOtp = async (old: string, next: string) => {
    const id = ++run.current;
    setError(null);
    setBusy(true);
    try {
      const to = await api.requestOtp(old, next);
      if (id !== run.current) return;
      passwords.current = { old, next };
      setDestination(to);
      setStep("otp");
      setOtpKey((k) => k + 1);
      resend.start(OTP_RESEND_SECONDS);
    } catch (err) {
      if (id === run.current) setError(requestErrorMessage(err));
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  const onSubmitPasswords = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const old = String(form.get("old_password") ?? "");
    const next = String(form.get("new_password") ?? "");
    const problem = passwordProblem(old, next, String(form.get("confirm_password") ?? ""));
    if (problem) {
      setError(problem);
      return;
    }
    void sendOtp(old, next);
  };

  const onResend = () => {
    const kept = passwords.current;
    if (!kept) {
      setError("Enter your passwords again to get a new code.");
      setStep("form");
      return;
    }
    void sendOtp(kept.old, kept.next);
  };

  const onSubmitOtp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const otp = String(new FormData(e.currentTarget).get("otp") ?? "");
    if (!OTP_PATTERN.test(otp.trim())) {
      setError("Enter the 6-digit code.");
      return;
    }
    const id = ++run.current;
    setError(null);
    setBusy(true);
    try {
      await api.verify(otp);
      if (id !== run.current) return;
      passwords.current = null;
      setStep("done");
    } catch (err) {
      if (id === run.current) setError(requestErrorMessage(err));
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={step === "done" ? signInAgain : close} title="Change password" subtitle={SUBTITLES[step]} size="md">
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
            A code has been sent to <span className="font-semibold">{destination}</span>, your registered phone number.
          </p>
          <div className="flex flex-col gap-1.5">
            <label className={INPUT_LABEL} htmlFor="change-otp">
              One-time code<span className="ml-1 text-danger">*</span>
            </label>
            <Input key={otpKey} id="change-otp" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" required />
          </div>
          <Button type="submit" variant="brand" size="lg" disabled={busy} className="h-11 w-full rounded-lg">
            <span className="text-[15px] font-semibold">{busy ? "Updating…" : "Change password"}</span>
          </Button>
          <button
            type="button"
            disabled={busy || resend.left > 0}
            onClick={onResend}
            className="self-center text-sm font-semibold text-brand-green transition-colors hover:text-brand-green-dark disabled:cursor-not-allowed disabled:text-zinc-400"
          >
            {resend.left > 0 ? `Resend code in ${resend.left}s` : "Resend code"}
          </button>
        </form>
      )}

      {step === "done" && (
        <div className="flex flex-col gap-4 rounded-lg border border-brand-border bg-brand-mint px-5 py-4 text-[14px] text-emerald-800" role="status">
          <p className="font-semibold">Password changed</p>
          <p className="leading-relaxed">For your security you will be signed out. Sign in again with your new password.</p>
          <Button type="button" variant="brand" size="lg" onClick={signInAgain} className="h-11 w-full rounded-lg">
            <span className="text-[15px] font-semibold">Sign in again</span>
          </Button>
        </div>
      )}
    </Modal>
  );
}
