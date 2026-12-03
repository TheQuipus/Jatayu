"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Mail, Lock, Eye, EyeOff } from "lucide-react";
import ContinueButton from "@/components/ui/ContinueButton";
import ExpertSocialAuth from "@/components/expert/onboarding/ExpertSocialAuth";
import RegisterLeftPanel from "@/components/expert/onboarding/RegisterLeftPanel";
import register from "./register.shared.module.css";
import styles from "./RegisterStep.module.css";
import { login, OtpRequiredError, type AuthResponse } from "@/lib/api";
import { getEmailValidationError, normalizeEmail } from "@/lib/emailValidation";
import { savePendingOtpSession } from "@/lib/expertAuth";
import { useLoginOtpBlock } from "@/hooks/useLoginOtpBlock";
import { formatOtpLoginBlockParts } from "@/lib/otpResend";
import { EXPERT_SIGNUP_HREF } from "@/lib/joinAsExpertNav";

type LoginStepProps = {
  onContinue: (response: AuthResponse) => void;
  onRequiresOtp?: (data: { expertId: string; email: string; phone: string; fullName?: string }) => void;
  onSwitchToRegister?: () => void;
  registerHref?: string;
  initialEmail?: string;
};

type FieldKey = "email" | "password";

const emptyTouched: Record<FieldKey, boolean> = {
  email: false,
  password: false,
};

function getFieldError(
  field: FieldKey,
  values: { email: string; password: string },
): string | null {
  const { email, password } = values;

  switch (field) {
    case "email":
      return getEmailValidationError(email);
    case "password":
      if (!password) return "Required";
      return null;
    default:
      return null;
  }
}

function isFormComplete(email: string, password: string): boolean {
  return (
    !getFieldError("email", { email, password }) &&
    !getFieldError("password", { email, password })
  );
}

function renderAuthErrorMessage(text: string | null) {
  if (!text) return null;
  const match = text.match(/^(.*?\b)(Contact Us\??)(.*)$/i);
  if (match) {
    const [, before, linkText, after] = match;
    return (
      <span style={{ pointerEvents: "auto", position: "relative", zIndex: 20 }}>
        {before}
        <a
          href="/#contact"
          onClick={(e) => {
            e.preventDefault();
            if (typeof window !== "undefined") {
              if (window.location.pathname === "/") {
                const el = document.getElementById("contact");
                if (el) {
                  el.scrollIntoView({ behavior: "smooth" });
                  window.history.pushState(null, "", "/#contact");
                  return;
                }
              }
              window.location.href = "/#contact";
            }
          }}
          style={{
            color: "inherit",
            textDecoration: "underline",
            textUnderlineOffset: "3px",
            fontWeight: 600,
            cursor: "pointer",
            pointerEvents: "auto",
            position: "relative",
            zIndex: 30,
            display: "inline",
          }}
        >
          {linkText}
        </a>
        {after}
      </span>
    );
  }
  return text;
}

export default function LoginStep({
  onContinue,
  onRequiresOtp,
  onSwitchToRegister,
  registerHref = EXPERT_SIGNUP_HREF,
  initialEmail = "",
}: LoginStepProps) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState(emptyTouched);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const { blockedSeconds, blockMessage, handleLoginBlockError, clearBlock } = useLoginOtpBlock();
  const blockParts = blockMessage ? formatOtpLoginBlockParts(blockedSeconds) : null;

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("blocked") === "1") {
        const reason = params.get("reason");
        setSubmitError(reason || "Your profile is Marked as Blacklisted");
      } else {
        const reason = params.get("reason");
        if (reason === "idle_timeout") {
          setSubmitError("Your session expired due to inactivity. Please sign in again to continue.");
        } else if (reason === "session_revoked" || reason === "session_expired") {
          setSubmitError("Your session has ended. Please sign in again.");
        }
      }
    }
  }, []);

  const values = { email, password };
  const canSubmit = isFormComplete(email, password);

  const markTouched = (field: FieldKey) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const fieldError = (field: FieldKey) => {
    if (!touched[field] && !submitAttempted) return null;
    return getFieldError(field, values);
  };

  const inputWrapClass = (field: FieldKey, extraClass?: string) =>
    [
      register.inputWithIconWrap,
      fieldError(field) ? register.inputWithIconWrapError : "",
      extraClass,
    ]
      .filter(Boolean)
      .join(" ");

  const submitLogin = async () => {
    setSubmitAttempted(true);
    setSubmitError(null);
    clearBlock();
    if (!canSubmit || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const response = await login({
        email: normalizeEmail(email),
        password,
      });
      onContinue(response);
    } catch (error) {
      if (handleLoginBlockError(error)) {
        return;
      }
      if (error instanceof OtpRequiredError) {
        savePendingOtpSession({
          expertId: error.expertId,
          email: error.email,
          phone: error.phone,
          flow: "login",
        });
        onRequiresOtp?.({
          expertId: error.expertId,
          email: error.email,
          phone: error.phone,
        });
        return;
      }
      setSubmitError(error instanceof Error ? error.message : "Login failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitLogin();
  };

  return (
    <section className={register.registerCard}>
      <RegisterLeftPanel variant="login" />

      <div className={register.registerRight}>

        <form className={styles.registerForm} onSubmit={handleSubmit} noValidate>
          <div className={register.fieldGroup}>
            <label className={register.registerFieldLabel} htmlFor="loginEmail">
              Email Address
            </label>
            <div className={register.inputFieldWrap}>
              <div className={inputWrapClass("email")}>
                <Mail className={register.inputInnerIcon} size={16} />
                <input
                  id="loginEmail"
                  type="email"
                  className={register.textFieldWithIcon}
                  placeholder="Aryan23@gmail.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearBlock();
                  }}
                  onBlur={() => markTouched("email")}
                  autoComplete="email"
                  aria-invalid={Boolean(fieldError("email"))}
                />
              </div>
              {fieldError("email") && (
                <span className={register.fieldErrorBelow}>{fieldError("email")}</span>
              )}
            </div>
          </div>

          <div className={register.fieldGroup}>
            <label className={register.registerFieldLabel} htmlFor="loginPassword">
              Password
            </label>
            <div className={register.inputFieldWrap}>
              <div className={inputWrapClass("password")}>
                <Lock className={register.inputInnerIcon} size={16} />
                <input
                  id="loginPassword"
                  type={showPassword ? "text" : "password"}
                  className={`${register.textFieldWithIcon} ${styles.textFieldWithToggle}`}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearBlock();
                  }}
                  onBlur={() => markTouched("password")}
                  autoComplete="current-password"
                  aria-invalid={Boolean(fieldError("password"))}
                />
                <button
                  type="button"
                  className={styles.passwordToggle}
                  onClick={(e) => {
                    e.preventDefault();
                    setShowPassword((prev) => !prev);
                  }}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              
              {/* Error message placed in the exact same container location as Email */}
              {fieldError("password") ? (
                <span
                  className={register.fieldErrorBelow}
                  role="alert"
                  style={{ pointerEvents: "auto", zIndex: 10 }}
                >
                  {renderAuthErrorMessage(fieldError("password"))}
                </span>
              ) : submitError ? (
                <span
                  className={styles.passwordSubmitError}
                  role="alert"
                  style={{ pointerEvents: "auto", zIndex: 10 }}
                >
                  {renderAuthErrorMessage(submitError)}
                </span>
              ) : null}
            </div>

            <div className={styles.forgotPasswordRow}>
              <Link href="/forgot-password?role=expert" className={styles.forgotPasswordLink}>
                <span className={styles.forgotPasswordText}>
                  <span className={styles.forgotPasswordTrack}>
                    <span className={styles.forgotPasswordUp}>Forgot Password?</span>
                    <span className={styles.forgotPasswordUp} aria-hidden="true">
                      Forgot Password?
                    </span>
                  </span>
                </span>
              </Link>
            </div>
          </div>

          <ContinueButton
            type="submit"
            label={isSubmitting ? "Logging in..." : "Login"}
            disabled={!canSubmit || isSubmitting}
            className={`${styles.registerSubmitBtn} ${canSubmit && !isSubmitting ? "" : styles.registerSubmitBtnInactive}`}
            arrowSize={16}
          />

          {blockParts ? (
            <p className={styles.loginBlockError} role="alert" aria-live="polite">
              {blockParts.prefix}
              <span className={styles.loginBlockCountdown}>{blockParts.countdown}</span>
              {blockParts.suffix}
            </p>
          ) : null}

          <ExpertSocialAuth
            onSuccess={onContinue}
            onError={setSubmitError}
            disabled={isSubmitting}
          />

          <p className={register.authToggle}>
            Don&apos;t have an account?{" "}
            {onSwitchToRegister ? (
              <button
                type="button"
                className={register.authToggleBtn}
                onClick={onSwitchToRegister}
              >
                <span className={register.authToggleLabelText}>
                  <span className={register.authToggleLabelTrack}>
                    <span className={register.authToggleLabelUp}>Create one</span>
                    <span className={register.authToggleLabelUp} aria-hidden="true">Create one</span>
                  </span>
                </span>
              </button>
            ) : (
              <Link href={registerHref} className={register.authToggleBtn}>
                <span className={register.authToggleLabelText}>
                  <span className={register.authToggleLabelTrack}>
                    <span className={register.authToggleLabelUp}>Create one</span>
                    <span className={register.authToggleLabelUp} aria-hidden="true">Create one</span>
                  </span>
                </span>
              </Link>
            )}
          </p>
        </form>
      </div>
    </section>
  );
}
