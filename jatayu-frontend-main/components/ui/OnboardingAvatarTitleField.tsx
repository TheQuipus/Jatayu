"use client";

import { useState, type ChangeEvent, type KeyboardEvent, type RefObject } from "react";
import Image from "next/image";
import { Plus } from "lucide-react";
import TextField from "@mui/material/TextField";
import styles from "./OnboardingAvatarTitleField.module.css";

type OnboardingAvatarTitleFieldProps = {
  inputId: string;
  fileInputRef: RefObject<HTMLInputElement | null>;
  profilePhotoSrc: string;
  photoAlt: string;
  isRemoteOrUploadedPhoto: boolean;
  onPhotoChange: (event: ChangeEvent<HTMLInputElement>) => void;
  photoError?: string;
  professionalTitle: string;
  onProfessionalTitleChange: (value: string) => void;
  titleInputId?: string;
  maxLength?: number;
};

const TITLE_TEXTFIELD_SX = {
  "& .MuiInputLabel-root": {
    color: "rgba(255, 255, 255, 0.65)",
    fontFamily: "var(--font-body)",
    fontSize: "13px",
    fontWeight: 600,
    letterSpacing: "0.04em",
  },
  "& .MuiInputLabel-root.MuiInputLabel-shrink": {
    fontSize: "12px",
    transform: "translate(0, -1.5px) scale(1)",
  },
  "& .MuiInputLabel-root.Mui-focused": {
    color: "#E53B17",
  },
  "& .MuiInput-root": {
    color: "#FFFFFF",
    fontFamily: "var(--font-body)",
    fontSize: "15px",
    lineHeight: 1.45,
  },
  "& .MuiInput-underline::before": {
    borderBottomColor: "rgba(255, 255, 255, 0.25)",
  },
  "& .MuiInput-underline:hover:not(.Mui-disabled, .Mui-error)::before": {
    borderBottomColor: "rgba(255, 255, 255, 0.5)",
  },
  "& .MuiInput-underline::after": {
    borderBottomColor: "#E53B17",
  },
  "& .MuiInputBase-input, & .MuiInputBase-input:hover, & .MuiInputBase-input:focus, & .MuiInputBase-input:focus-visible": {
    color: "#FFFFFF",
    paddingRight: "52px",
    paddingBottom: "6px",
    border: "none !important",
    outline: "none !important",
    boxShadow: "none !important",
  },
  "& .MuiInputBase-input::placeholder": {
    color: "rgba(255, 255, 255, 0.4)",
    opacity: 1,
  },
} as const;

export default function OnboardingAvatarTitleField({
  inputId,
  fileInputRef,
  profilePhotoSrc,
  photoAlt,
  isRemoteOrUploadedPhoto,
  onPhotoChange,
  photoError,
  professionalTitle,
  onProfessionalTitleChange,
  titleInputId = "professional-title-input",
  maxLength = 160,
}: OnboardingAvatarTitleFieldProps) {
  const [isTitleFocused, setIsTitleFocused] = useState(false);
  const safeTitle = professionalTitle ?? "";
  const hasCustomPhoto =
    isRemoteOrUploadedPhoto ||
    (Boolean(profilePhotoSrc) && profilePhotoSrc !== "/assets/img/manportrait.png");
  const actionLabel = hasCustomPhoto ? "Replace" : "Upload";

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const cleaned = event.target.value.replace(/\r?\n/g, " ").slice(0, maxLength);
    onProfessionalTitleChange(cleaned);
  };

  return (
    <div className={styles.wrapper}>
      <div className={styles.row}>
        <label
          htmlFor={inputId}
          className={styles.photoAvatarWrap}
          aria-label={hasCustomPhoto ? "Replace profile photo" : "Upload profile photo"}
        >
          <span className={styles.photoAvatarInner}>
            {isRemoteOrUploadedPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profilePhotoSrc}
                alt={photoAlt}
                className={styles.photoAvatar}
              />
            ) : (
              <Image
                src={profilePhotoSrc}
                alt={photoAlt}
                width={80}
                height={80}
                className={styles.photoAvatar}
              />
            )}
            <span className={styles.uploadOverlayTrigger}>
              <span className={styles.labelText}>
                <span className={styles.labelTrack}>
                  <span className={styles.labelUp}>{actionLabel}</span>
                  <span className={styles.labelUp} aria-hidden="true">
                    {actionLabel}
                  </span>
                </span>
              </span>
            </span>
          </span>
          <span className={styles.photoPlusBtn} aria-hidden="true">
            <Plus size={14} />
          </span>
        </label>

        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className={styles.hiddenFileInput}
          onChange={onPhotoChange}
        />

        <div className={styles.titleWrap}>
          <TextField
            id={titleInputId}
            variant="standard"
            label="Professional Title"
            placeholder="E.g. Software Engineer"
            multiline
            maxRows={3}
            fullWidth
            value={safeTitle}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onFocus={() => setIsTitleFocused(true)}
            onBlur={() => setIsTitleFocused(false)}
            slotProps={{ htmlInput: { maxLength } }}
            sx={TITLE_TEXTFIELD_SX}
          />
          <span
            className={`${styles.charCounter} ${isTitleFocused ? styles.charCounterVisible : ""}`.trim()}
            aria-hidden={!isTitleFocused}
          >
            {`${safeTitle.length}/${maxLength}`}
          </span>
        </div>
      </div>

      {photoError ? (
        <p className={styles.photoErrorText} role="alert">
          {photoError}
        </p>
      ) : null}
    </div>
  );
}
