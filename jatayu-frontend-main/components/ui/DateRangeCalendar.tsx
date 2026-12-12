"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Typography from "@/components/ui/Typography";
import styles from "./DateRangeCalendar.module.css";

export interface DateRangeValue {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
}

interface DateRangeCalendarProps {
  value: DateRangeValue;
  defaultValue: DateRangeValue;
  onChange: (nextRange: DateRangeValue) => void;
  align?: "left" | "right";
  ariaLabel?: string;
  triggerPrefix?: string;
  className?: string;
}

const MONTH_NAMES_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

const MONTH_NAMES_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const YEAR_OPTIONS = Array.from({ length: 11 }, (_, idx) => 2020 + idx);

function parseIsoParts(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  }
  return { year: y, month: m - 1, day: d };
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

export function formatDateRangeLabel(range: DateRangeValue): string {
  const s = parseIsoParts(range.start);
  const e = parseIsoParts(range.end);
  const sDay = String(s.day).padStart(2, "0");
  const eDay = String(e.day).padStart(2, "0");
  const sMonth = MONTH_NAMES_SHORT[s.month];
  const eMonth = MONTH_NAMES_SHORT[e.month];

  if (range.start === range.end) {
    return `${sDay} ${sMonth} ${s.year}`;
  }
  if (s.year === e.year && s.month === e.month) {
    return `${sDay} – ${eDay} ${sMonth} ${s.year}`;
  }
  if (s.year === e.year) {
    return `${sDay} ${sMonth} – ${eDay} ${eMonth} ${s.year}`;
  }
  return `${sDay} ${sMonth} ${s.year} – ${eDay} ${eMonth} ${e.year}`;
}

export default function DateRangeCalendar({
  value,
  defaultValue,
  onChange,
  align = "left",
  ariaLabel = "Select date range",
  triggerPrefix,
  className,
}: DateRangeCalendarProps) {
  const popoverId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [draftStart, setDraftStart] = useState<string>(value.start);
  const [draftEnd, setDraftEnd] = useState<string | null>(value.end);

  const initialParts = parseIsoParts(value.start);
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);

  const todayIso = useMemo(() => {
    const now = new Date();
    return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const closePopover = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openPopover = () => {
    setDraftStart(value.start);
    setDraftEnd(value.end);
    const parts = parseIsoParts(value.start);
    setViewYear(parts.year);
    setViewMonth(parts.month);
    setIsOpen(true);
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePopover(true);
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        closePopover(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [isOpen, closePopover]);

  const calendarCells = useMemo(() => {
    const firstDayWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{ iso: string; day: number; outside: boolean }> = [];

    for (let i = firstDayWeekday - 1; i >= 0; i--) {
      const prevMonth = viewMonth === 0 ? 11 : viewMonth - 1;
      const prevYear = viewMonth === 0 ? viewYear - 1 : viewYear;
      const day = prevMonthDays - i;
      cells.push({ iso: toIsoDate(prevYear, prevMonth, day), day, outside: true });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toIsoDate(viewYear, viewMonth, d), day: d, outside: false });
    }

    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
      const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;
      cells.push({ iso: toIsoDate(nextYear, nextMonth, d), day: d, outside: true });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const handleDayClick = (iso: string) => {
    if (draftEnd !== null) {
      setDraftStart(iso);
      setDraftEnd(null);
      return;
    }
    if (iso < draftStart) {
      setDraftEnd(draftStart);
      setDraftStart(iso);
    } else {
      setDraftEnd(iso);
    }
  };

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleApply = () => {
    const resolvedEnd = draftEnd ?? draftStart;
    onChange({ start: draftStart, end: resolvedEnd });
    closePopover(true);
  };

  const handleReset = () => {
    setDraftStart(defaultValue.start);
    setDraftEnd(defaultValue.end);
    const parts = parseIsoParts(defaultValue.start);
    setViewYear(parts.year);
    setViewMonth(parts.month);
    onChange(defaultValue);
    closePopover(true);
  };

  const formattedTrigger = formatDateRangeLabel(value);
  const formattedDraft = formatDateRangeLabel({
    start: draftStart,
    end: draftEnd ?? draftStart,
  });

  return (
    <div ref={wrapperRef} className={`${styles.wrapper} ${className ?? ""}`.trim()}>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.trigger} type-button`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? popoverId : undefined}
        aria-label={`${ariaLabel}: ${formattedTrigger}`}
        onClick={() => (isOpen ? closePopover(false) : openPopover())}
      >
        <Calendar size={15} className={styles.triggerIcon} aria-hidden="true" />
        <span>{triggerPrefix ? `${triggerPrefix}: ${formattedTrigger}` : formattedTrigger}</span>
        <ChevronDown
          size={14}
          className={`${styles.triggerChevron} ${isOpen ? styles.triggerChevronOpen : ""}`.trim()}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          id={popoverId}
          role="dialog"
          aria-modal="false"
          aria-label={ariaLabel}
          className={`${styles.popover} ${align === "right" ? styles.popoverAlignRight : styles.popoverAlignLeft}`.trim()}
        >
          <div className={styles.navHeader}>
            <button
              type="button"
              className={styles.navBtn}
              onClick={goPrevMonth}
              aria-label="Previous month"
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>

            <div className={styles.monthYearSelects}>
              <select
                aria-label="Select month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className={`type-body-sm ${styles.selectControl}`}
              >
                {MONTH_NAMES_FULL.map((name, idx) => (
                  <option key={name} value={idx}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className={`type-mono ${styles.selectControl}`}
              >
                {YEAR_OPTIONS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className={styles.navBtn}
              onClick={goNextMonth}
              aria-label="Next month"
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.weekdays} aria-hidden="true">
            {WEEKDAYS.map((wd) => (
              <Typography key={wd} as="span" variant="caption">
                {wd}
              </Typography>
            ))}
          </div>

          <div className={styles.daysGrid} role="grid" aria-label={`${MONTH_NAMES_FULL[viewMonth]} ${viewYear}`}>
            {calendarCells.map((cell) => {
              const resolvedEnd = draftEnd ?? draftStart;
              const isStart = cell.iso === draftStart;
              const isEnd = cell.iso === resolvedEnd;
              const isEdge = isStart || isEnd;
              const isInRange = cell.iso > draftStart && cell.iso < resolvedEnd;
              const isToday = cell.iso === todayIso;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => handleDayClick(cell.iso)}
                  aria-label={cell.iso}
                  aria-pressed={isEdge || isInRange}
                  className={`${styles.dayCell} type-numeric ${
                    cell.outside ? styles.dayOutside : ""
                  } ${isToday ? styles.dayToday : ""} ${isInRange ? styles.dayInRange : ""} ${
                    isEdge ? styles.dayEdge : ""
                  }`.trim()}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className={styles.draftSummary}>
            <Typography as="span" variant="mono">
              {formattedDraft}
            </Typography>
          </div>

          <div className={styles.footerActions}>
            <button
              type="button"
              className={`${styles.btnReset} type-button`}
              onClick={handleReset}
            >
              Reset
            </button>
            <div className={styles.footerRight}>
              <button
                type="button"
                className={`${styles.btnCancel} type-button`}
                onClick={() => closePopover(true)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.btnApply} type-button`}
                onClick={handleApply}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
