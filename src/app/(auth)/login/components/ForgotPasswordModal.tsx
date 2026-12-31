"use client";

import { Button } from "@/components/ui/Button";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { Input } from "@/components/ui/Input";
import { useCountdown } from "@/components/ui/useCountdown";
import { requestPasswordOtp, verifyOtpAndResetPassword } from "@/features/auth";
import { ApiError } from "@/lib/api";
import { MIN_PASSWORD_LENGTH, OTP_PATTERN, OTP_RESEND_SECONDS, requestErrorMessage } from "@/lib/password";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AUTH_INPUT, AUTH_LABEL, PasswordInput } from "../../components/AuthCard";

interface ForgotPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Step = "request" | "verify" | "done";

const SUBTITLES: Record<Step, string> = {
  request: "Enter your username and we'll send you a one-time code.",
  verify: "Enter the 6-digit code we sent and choose a new password.",
  done: "Your password has been changed.",
};

// The form answers every username the same way, so it does not tell which accounts exist: an
// unknown username or one with no mobile number moves on to the code step like a known one, and
// its code is then refused like a wrong one.
const ACCOUNT_CODES = new Set(["USER_NOT_FOUND", "NO_MOBILE"]);
const INVALID_CODE = "Invalid or expired OTP";

function isAccountError(err: unknown): boolean {
  return err instanceof ApiError && err.code !== undefined && ACCOUNT_CODES.has(err.code);
}

/** The first problem with the code step's fields, or null when they can be sent. */
function resetProblem(otp: string, password: string, confirm: string): string | null {
  if (!OTP_PATTERN.test(otp.trim())) return "Enter the 6-digit code.";
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password !== confirm) return "Passwords do not match.";
  return null;
}

export function ForgotPasswordModal({ isOpen, onClose }: ForgotPasswordModalProps) {
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState<Step>("request");
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A new key remounts the OTP input, which clears it.
  const [otpKey, setOtpKey] = useState(0);
  const resend = useCountdown();
  // Request counter: close() bumps it, so a request that finishes after the modal closed is ignored.
  const run = useRef(0);

  const close = () => {
    run.current += 1;
    setStep("request");
    setUsername("");
    setError(null);
    setBusy(false);
    resend.reset();
    onClose();
  };

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(t);
  }, []);

  const sendOtp = async (name: string) => {
    const id = ++run.current;
    setError(null);
    setBusy(true);
    try {
      try {
        await requestPasswordOtp(name);
      } catch (err) {
        if (!isAccountError(err)) throw err;
      }
      if (id !== run.current) return;
      setUsername(name);
      setStep("verify");
      setOtpKey((k) => k + 1);
      resend.start(OTP_RESEND_SECONDS);
    } catch (err) {
      if (id === run.current) setError(requestErrorMessage(err));
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  const onRequest = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The API layer trims the username.
    const name = String(new FormData(e.currentTarget).get("username") ?? "");
    if (name) void sendOtp(name);
  };

  const onVerify = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const otp = String(form.get("otp") ?? "");
    const password = String(form.get("new_password") ?? "");
    const confirm = String(form.get("confirm_password") ?? "");
    const problem = resetProblem(otp, password, confirm);
    if (problem) {
      setError(problem);
      return;
    }

    const id = ++run.current;
    setError(null);
    setBusy(true);
    try {
      await verifyOtpAndResetPassword(username, otp, password);
      if (id === run.current) setStep("done");
    } catch (err) {
      if (id === run.current) setError(isAccountError(err) ? INVALID_CODE : requestErrorMessage(err));
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[600px] rounded-xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-zinc-200 px-7 py-6">
          <div className="pr-4">
            <h2 className="text-2xl font-bold tracking-tight text-zinc-900">Forgot password?</h2>
            <p className="mt-1 text-[15px] text-zinc-500">{SUBTITLES[step]}</p>
          </div>
          <button
            type="button"
            onClick={close}
            className="group mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-100 text-slate-500 transition-all duration-200 hover:scale-105 hover:border-red-400 hover:bg-red-50 hover:text-red-600 active:scale-95 cursor-pointer shadow-2xs hover:shadow-xs"
            aria-label="Close"
          >
            <svg className="h-3.5 w-3.5 transition-transform duration-300 ease-in-out group-hover:rotate-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="px-6 pt-8 pb-10 sm:px-12">
          {error && <ErrorAlert message={error} className="mb-6" />}

          {step === "request" && (
            <form className="flex flex-col gap-6" onSubmit={onRequest}>
              <div className="flex flex-col gap-1.5">
                <label className={AUTH_LABEL} htmlFor="reset-username">Username<span className="ml-1 text-danger">*</span></label>
                <Input id="reset-username" name="username" autoComplete="username" placeholder="Enter your username" required defaultValue={username} className={AUTH_INPUT} />
              </div>
              <Button type="submit" variant="brand" size="lg" disabled={busy} className="h-11 w-full rounded-lg">
                <span className="font-semibold text-[15px]">{busy ? "Sending…" : "Send code"}</span>
              </Button>
            </form>
          )}

          {step === "verify" && (
            <form className="flex flex-col gap-5" onSubmit={onVerify}>
              <p className="text-[14px] text-zinc-600">
                If an account exists for <span className="font-semibold">{username}</span>, a code has been sent to its registered phone number.
              </p>
              <div className="flex flex-col gap-1.5">
                <label className={AUTH_LABEL} htmlFor="reset-otp">One-time code<span className="ml-1 text-danger">*</span></label>
                <Input key={otpKey} id="reset-otp" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" required className={AUTH_INPUT} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className={AUTH_LABEL} htmlFor="reset-new-password">New password<span className="ml-1 text-danger">*</span></label>
                <PasswordInput id="reset-new-password" name="new_password" autoComplete="new-password" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className={AUTH_LABEL} htmlFor="reset-confirm-password">Confirm new password<span className="ml-1 text-danger">*</span></label>
                <PasswordInput id="reset-confirm-password" name="confirm_password" autoComplete="new-password" />
              </div>
              <Button type="submit" variant="brand" size="lg" disabled={busy} className="h-11 w-full rounded-lg">
                <span className="font-semibold text-[15px]">{busy ? "Updating…" : "Reset password"}</span>
              </Button>
              <button
                type="button"
                disabled={busy || resend.left > 0}
                onClick={() => void sendOtp(username)}
                className="self-center text-sm font-semibold text-brand-green transition-colors hover:text-brand-green-dark disabled:cursor-not-allowed disabled:text-zinc-400"
              >
                {resend.left > 0 ? `Resend code in ${resend.left}s` : "Resend code"}
              </button>
            </form>
          )}

          {step === "done" && (
            <div className="flex flex-col gap-4 rounded-lg border border-brand-border bg-brand-mint px-5 py-4 text-[14px] text-emerald-800" role="status">
              <p className="font-semibold">Password updated</p>
              <p className="leading-relaxed">Sign in with your new password.</p>
              <Button type="button" variant="brand" size="lg" onClick={close} className="h-11 w-full rounded-lg">
                <span className="font-semibold text-[15px]">Back to sign in</span>
              </Button>
            </div>
          )}

          {/* Footer */}
          <div className="mt-8 flex flex-col items-center gap-3 text-sm">
            <p className="text-zinc-600">
              Remember your password?{" "}
              <button type="button" onClick={close} className="font-semibold text-brand-green transition-colors hover:text-brand-green-dark">
                Back to sign in
              </button>
            </p>
            <p className="text-xs text-slate-400">
              Ministry of Agriculture — Ethiopia
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
