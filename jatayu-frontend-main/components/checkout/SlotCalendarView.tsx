"use client";

import { useMemo, useState, useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, ChevronDown } from "lucide-react";
import {
  getOffsetFromDate,
  getSlotDateById,
  parseSlotDateOffset,
  type TimeSlot,
} from "@/lib/booking";
import styles from "./SlotCalendarView.module.css";

import type { ExpertAvailability } from "@/lib/experts";
import { buildScheduledStartAt } from "@/lib/seekerBookingApi";

type CalendarViewMode = "week" | "month";

type SlotCalendarViewProps = {
  availabilities?: ExpertAvailability[];
  selectedDate: string;
  selectedSlot: string;
  onSelectDate: (dateId: string) => void;
  onSelectSlot: (slotId: string) => void;
  onSelectSlotTime: (time: string) => void;
  occupiedSlots?: { startAt: string; endAt: string }[];
  timezone?: string;
  slotDurationMinutes?: number;
  minimumLeadTimeMinutes?: number;
  advanceBookingWindowDays?: number;
};

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

type DayColumn = {
  date: Date;
  offset: number;
  dateId: string;
  selectable: boolean;
  isToday: boolean;
  slots: TimeSlot[];
};

type MonthCell = {
  date: Date;
  offset: number;
  dateId: string;
  inMonth: boolean;
  selectable: boolean;
  isToday: boolean;
  availableCount: number;
};

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dateFromOffset(offset: number): Date {
  const date = startOfDay(new Date());
  date.setDate(date.getDate() + offset);
  return date;
}

function clampWeekStartOffset(startOffset: number, maximumDays: number): number {
  const maxStart = Math.max(0, maximumDays - 7);
  return Math.min(Math.max(0, startOffset), maxStart);
}

function getRollingWeekStartOffset(offset: number, maximumDays: number): number {
  const clamped = Math.max(0, Math.min(offset, maximumDays - 1));
  return clampWeekStartOffset(Math.floor(clamped / 7) * 7, maximumDays);
}

function isDayMatchingAvailabilities(date: Date, availabilities?: ExpertAvailability[]): boolean {
  if (!availabilities || availabilities.length === 0) return true;
  const validRules = availabilities.filter(
    (rule) => rule.days && rule.days.length > 0 && Boolean(rule.fromTime) && Boolean(rule.toTime)
  );
  if (validRules.length === 0) return true;
  const dayName = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()];
  return validRules.some((rule) =>
    rule.days.some((d) => {
      const cleanD = d.trim().toLowerCase();
      return cleanD.startsWith(dayName.toLowerCase()) || dayName.toLowerCase().startsWith(cleanD.slice(0, 3));
    })
  );
}

function getSlotsForDateAndAvailabilities(
  date: Date,
  dateId: string,
  availabilities?: ExpertAvailability[],
  occupiedSlots: { startAt: string; endAt: string }[] = [],
  timezone = "Asia/Kolkata",
  slotDurationMinutes = 30,
  minimumLeadTimeMinutes = 30,
  nowMs = Date.now(),
): TimeSlot[] {
  if (!availabilities || availabilities.length === 0) {
    return [];
  }

  const validAvailabilities = availabilities.filter(
    (rule) => rule.days && rule.days.length > 0 && Boolean(rule.fromTime) && Boolean(rule.toTime)
  );
  if (validAvailabilities.length === 0) {
    return [];
  }

  const dayName = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()];
  const matchingRules = validAvailabilities.filter((rule) =>
    rule.days.some((d) => {
      const cleanD = d.trim().toLowerCase();
      return cleanD.startsWith(dayName.toLowerCase()) || dayName.toLowerCase().startsWith(cleanD.slice(0, 3));
    })
  );

  const parseMinutes = (value: string) => {
    if (!value) return null;
    const ampmMatch = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
    if (ampmMatch) {
      let hour = Number(ampmMatch[1]);
      if (ampmMatch[3].toUpperCase() === "PM" && hour !== 12) hour += 12;
      if (ampmMatch[3].toUpperCase() === "AM" && hour === 12) hour = 0;
      return hour * 60 + Number(ampmMatch[2]);
    }
    const h24Match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (h24Match) {
      return Number(h24Match[1]) * 60 + Number(h24Match[2]);
    }
    return null;
  };

  const formatMinutes = (minutes: number) => {
    const hour24 = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const period = hour24 >= 12 ? "PM" : "AM";
    const hour12 = hour24 % 12 || 12;
    return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`;
  };

  const occupied = occupiedSlots.flatMap((slot) => {
    const startMs = new Date(slot.startAt).getTime();
    const endMs = new Date(slot.endAt).getTime();
    return Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? [{ startMs, endMs }]
      : [];
  });

  const bufferAdvance = nowMs + Math.max(0, minimumLeadTimeMinutes) * 60 * 1000;
  const slots: TimeSlot[] = [];

  matchingRules.forEach((rule) => {
    const from = parseMinutes(rule.fromTime);
    const to = parseMinutes(rule.toTime);
    if (from === null || to === null || from >= to) return;
    const duration = slotDurationMinutes || 30;
    for (let minute = from; minute < to; minute += duration) {
      const time = formatMinutes(minute);
      let instant = 0;
      try {
        instant = new Date(buildScheduledStartAt(date, time, timezone)).getTime();
      } catch {
        const slotDateObj = new Date(date);
        slotDateObj.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
        instant = slotDateObj.getTime();
      }
      const isPastOrTooSoon = instant < bufferAdvance;
      const slotEnd = instant + duration * 60 * 1000;
      const overlapsOccupiedSlot = occupied.some(
        ({ startMs, endMs }) => instant < endMs && slotEnd > startMs,
      );
      slots.push({
        id: `${dateId}-slot-${minute}`,
        time,
        status: (overlapsOccupiedSlot || isPastOrTooSoon) ? "booked" : "available",
      });
    }
  });

  return slots;
}

function getMatchingAvailableDays(
  today: Date,
  availabilities?: ExpertAvailability[],
  occupiedSlots?: { startAt: string; endAt: string }[],
  timezone?: string,
  slotDurationMinutes?: number,
  minimumLeadTimeMinutes?: number,
  maxOffset = 60,
  nowMs = Date.now(),
): DayColumn[] {
  const result: DayColumn[] = [];
  const validRules = availabilities?.filter(
    (rule) => rule.days && rule.days.length > 0 && Boolean(rule.fromTime) && Boolean(rule.toTime)
  );
  const isRuleBased = Boolean(validRules && validRules.length > 0);

  for (let offset = 0; offset < maxOffset; offset++) {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    const dateId = `date-${offset}`;
    const dayMatches = isDayMatchingAvailabilities(date, availabilities);

    if (isRuleBased && !dayMatches) continue;

    const slots = getSlotsForDateAndAvailabilities(
      date, dateId, availabilities, occupiedSlots, timezone, slotDurationMinutes, minimumLeadTimeMinutes, nowMs,
    );

    const hasAvailableSlots = slots.some((s) => s.status === "available");
    if (isRuleBased && !hasAvailableSlots) continue;

    result.push({
      date,
      offset,
      dateId,
      selectable: hasAvailableSlots,
      isToday: isSameDay(date, today),
      slots,
    });
  }

  if (result.length === 0) {
    return Array.from({ length: 7 }, (_, index) => {
      const offset = index;
      const date = new Date(today);
      date.setDate(today.getDate() + offset);
      const dateId = `date-${offset}`;
      return {
        date,
        offset,
        dateId,
        selectable: true,
        isToday: isSameDay(date, today),
        slots: [],
      };
    });
  }

  return result;
}

function buildWeekDays(
  weekStartOffset: number,
  today: Date,
  availabilities?: ExpertAvailability[],
  occupiedSlots?: { startAt: string; endAt: string }[],
  timezone?: string,
  slotDurationMinutes?: number,
  minimumLeadTimeMinutes?: number,
  maximumDays = 28,
  nowMs = Date.now(),
): { weekDays: DayColumn[]; startIndex: number; totalMatching: number; allDays: DayColumn[] } {
  const allDays = getMatchingAvailableDays(
    today,
    availabilities,
    occupiedSlots,
    timezone,
    slotDurationMinutes,
    minimumLeadTimeMinutes,
    maximumDays,
    nowMs,
  );
  let startIndex = allDays.findIndex((d) => d.offset >= weekStartOffset);
  if (startIndex === -1) startIndex = 0;

  const weekDays = allDays.slice(startIndex, startIndex + 7);
  return { weekDays, startIndex, totalMatching: allDays.length, allDays };
}

function buildMonthCells(
  viewMonth: Date,
  today: Date,
  availabilities?: ExpertAvailability[],
  occupiedSlots?: { startAt: string; endAt: string }[],
  timezone?: string,
  slotDurationMinutes?: number,
  minimumLeadTimeMinutes?: number,
  maximumDays = 28,
  nowMs = Date.now(),
): MonthCell[] {
  const firstOfMonth = startOfMonth(viewMonth);
  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(gridStart.getDate() - gridStart.getDay());

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const offset = getOffsetFromDate(date);
    const dateId = `date-${offset}`;
    const dayMatches = isDayMatchingAvailabilities(date, availabilities);
    const selectable = offset >= 0 && offset < maximumDays && dayMatches;
    const availableCount = selectable
      ? getSlotsForDateAndAvailabilities(
          date, dateId, availabilities, occupiedSlots, timezone, slotDurationMinutes, minimumLeadTimeMinutes, nowMs,
        ).filter(
          (slot) => slot.status === "available"
        ).length
      : 0;

    return {
      date,
      offset,
      dateId,
      inMonth: date.getMonth() === viewMonth.getMonth(),
      selectable,
      isToday: isSameDay(date, today),
      availableCount,
    };
  });
}

function formatWeekRangeLabel(days: DayColumn[]): string {
  if (days.length === 0) return "";
  const first = days[0].date;
  const last = days[days.length - 1].date;

  const startLabel = first.toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
  });
  const endLabel = last.toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return `${startLabel} – ${endLabel}`;
}

export default function SlotCalendarView({
  availabilities,
  selectedDate,
  selectedSlot,
  onSelectDate,
  onSelectSlot,
  onSelectSlotTime,
  occupiedSlots,
  timezone,
  slotDurationMinutes,
  minimumLeadTimeMinutes,
  advanceBookingWindowDays = 28,
}: SlotCalendarViewProps) {
  const maximumDays = Math.max(1, Math.min(365, advanceBookingWindowDays));
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const updateTick = () => setNowTick(Date.now());
    const interval = window.setInterval(updateTick, 15000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") updateTick();
    };
    window.addEventListener("focus", updateTick);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", updateTick);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const todaySnapshot = startOfDay(new Date(nowTick));
  const todayKey = `${todaySnapshot.getFullYear()}-${todaySnapshot.getMonth()}-${todaySnapshot.getDate()}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const today = useMemo(() => startOfDay(new Date(nowTick)), [todayKey]);
  const selectedOffset = parseSlotDateOffset(selectedDate);

  const [viewMode, setViewMode] = useState<CalendarViewMode>("week");
  const [weekStartOffset, setWeekStartOffset] = useState(() =>
    getRollingWeekStartOffset(selectedOffset, maximumDays),
  );
  const [viewMonth, setViewMonth] = useState(() =>
    startOfMonth(dateFromOffset(selectedOffset)),
  );
  const [isMonthSelectOpen, setIsMonthSelectOpen] = useState(false);
  const monthSelectRef = useRef<HTMLDivElement>(null);



  useEffect(() => {
    if (!isMonthSelectOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (monthSelectRef.current && !monthSelectRef.current.contains(event.target as Node)) {
        setIsMonthSelectOpen(false);
      }
    };
    document.addEventListener("click", handleOutsideClick);
    return () => document.removeEventListener("click", handleOutsideClick);
  }, [isMonthSelectOpen]);

  const { weekDays, startIndex, totalMatching, allDays } = useMemo(
    () => buildWeekDays(
      weekStartOffset, today, availabilities, occupiedSlots, timezone, slotDurationMinutes, minimumLeadTimeMinutes,
      maximumDays, nowTick,
    ),
    [weekStartOffset, today, availabilities, occupiedSlots, timezone, slotDurationMinutes, minimumLeadTimeMinutes, maximumDays, nowTick],
  );
  const monthCells = useMemo(
    () => buildMonthCells(
      viewMonth, today, availabilities, occupiedSlots, timezone, slotDurationMinutes, minimumLeadTimeMinutes,
      maximumDays, nowTick,
    ),
    [viewMonth, today, availabilities, occupiedSlots, timezone, slotDurationMinutes, minimumLeadTimeMinutes, maximumDays, nowTick],
  );

  const availableMonths = useMemo(() => {
    const result: { label: string; date: Date }[] = [];
    const start = startOfMonth(today);
    const finalDate = dateFromOffset(maximumDays - 1);
    const monthCount = (finalDate.getFullYear() - start.getFullYear()) * 12
      + finalDate.getMonth() - start.getMonth() + 1;
    for (let i = 0; i < monthCount; i++) {
      const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
      const label = d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
      result.push({ label, date: d });
    }
    return result;
  }, [maximumDays, today]);

  const selectedMonthObj = availableMonths.find(
    (m) =>
      m.date.getFullYear() === viewMonth.getFullYear() &&
      m.date.getMonth() === viewMonth.getMonth()
  );
  const selectedMonthLabel =
    selectedMonthObj?.label ||
    viewMonth.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  const periodLabel =
    viewMode === "week"
      ? formatWeekRangeLabel(weekDays)
      : viewMonth.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  const canGoPrev =
    viewMode === "week"
      ? startIndex > 0
      : startOfMonth(viewMonth).getTime() > startOfMonth(today).getTime();

  const canGoNext =
    viewMode === "week"
      ? startIndex + 7 < totalMatching
      : startOfMonth(viewMonth).getTime() <
        startOfMonth(dateFromOffset(maximumDays - 1)).getTime();

  const handlePrev = () => {
    if (!canGoPrev) return;
    if (viewMode === "week") {
      const prevTarget = allDays[Math.max(0, startIndex - 7)];
      if (prevTarget) setWeekStartOffset(prevTarget.offset);
      return;
    }
    setViewMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1));
  };

  const handleNext = () => {
    if (!canGoNext) return;
    if (viewMode === "week") {
      const nextTarget = allDays[Math.min(totalMatching - 1, startIndex + 7)];
      if (nextTarget) setWeekStartOffset(nextTarget.offset);
      return;
    }
    setViewMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1));
  };

  const handleViewModeChange = (mode: CalendarViewMode) => {
    setViewMode(mode);
    if (mode === "week") {
      setWeekStartOffset(getRollingWeekStartOffset(selectedOffset, maximumDays));
    } else {
      setViewMonth(startOfMonth(dateFromOffset(selectedOffset)));
    }
  };

  const handleMonthDaySelect = (cell: MonthCell) => {
    if (!cell.selectable) return;
    onSelectDate(cell.dateId);
    setWeekStartOffset(getRollingWeekStartOffset(cell.offset, maximumDays));
  };

  const handleSlotClick = (dateId: string, slot: TimeSlot) => {
    if (slot.status === "booked") return;
    onSelectDate(dateId);
    onSelectSlot(slot.id);
    onSelectSlotTime(slot.time);
  };

  const selectedDateMeta = getSlotDateById(selectedDate);
  const selectedDaySlots = useMemo(
    () =>
      getSlotsForDateAndAvailabilities(
        dateFromOffset(selectedOffset),
        selectedDate,
        availabilities,
        occupiedSlots,
        timezone,
        slotDurationMinutes,
        minimumLeadTimeMinutes,
        nowTick,
      ),
    [selectedOffset, selectedDate, availabilities, occupiedSlots, timezone, slotDurationMinutes, minimumLeadTimeMinutes, nowTick],
  );

  useEffect(() => {
    if (!selectedSlot) return;
    const allRenderedSlots = [
      ...weekDays.flatMap((day) => day.slots),
      ...selectedDaySlots,
    ];
    const matching = allRenderedSlots.find((slot) => slot.id === selectedSlot);
    if (matching && matching.status === "booked") {
      onSelectSlot("");
      onSelectSlotTime("");
    }
  }, [selectedSlot, weekDays, selectedDaySlots, onSelectSlot, onSelectSlotTime]);



  const handleMonthDropdownChange = (newMonthDate: Date) => {
    setViewMonth(newMonthDate);
    const monthStart = startOfMonth(newMonthDate);
    const diffTime = monthStart.getTime() - startOfMonth(today).getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 3600 * 24));
    const targetOffset = Math.max(0, diffDays);

    setWeekStartOffset(clampWeekStartOffset(getRollingWeekStartOffset(targetOffset, maximumDays), maximumDays));
    onSelectDate(`date-${targetOffset}`);
  };

  return (
    <div className={styles.calendar}>
      <div className={styles.toolbar}>
        <div className={styles.navGroup}>
          <button
            type="button"
            className={styles.navBtn}
            aria-label={viewMode === "week" ? "Previous week" : "Previous month"}
            disabled={!canGoPrev}
            onClick={handlePrev}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.navBtn}
            aria-label={viewMode === "week" ? "Next week" : "Next month"}
            disabled={!canGoNext}
            onClick={handleNext}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <h2 className={styles.periodLabel}>{periodLabel}</h2>

        <div className={styles.customSelectContainer} ref={monthSelectRef}>
          <button
            type="button"
            className={styles.customSelectTrigger}
            onClick={() => setIsMonthSelectOpen(!isMonthSelectOpen)}
            aria-haspopup="listbox"
            aria-expanded={isMonthSelectOpen}
          >
            <span>{selectedMonthLabel}</span>
            <ChevronDown
              size={14}
              strokeWidth={2}
              className={styles.customSelectChevron}
              aria-hidden="true"
            />
          </button>
          {isMonthSelectOpen && (
            <ul className={styles.customSelectList} role="listbox">
              {availableMonths.map((m) => {
                const isSelected =
                  m.date.getFullYear() === viewMonth.getFullYear() &&
                  m.date.getMonth() === viewMonth.getMonth();
                return (
                  <li key={m.date.toISOString()} role="presentation">
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`${styles.customSelectItem} ${
                        isSelected ? styles.customSelectItemActive : ""
                      }`}
                      onClick={() => {
                        handleMonthDropdownChange(m.date);
                        setIsMonthSelectOpen(false);
                      }}
                    >
                      {m.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {viewMode === "week" ? (
        <div className={styles.weekView}>
          <div className={styles.weekHeader}>
            {weekDays.map((day) => (
              <div
                key={day.dateId}
                className={`${styles.weekDayHead} ${
                  day.isToday ? styles.weekDayHeadToday : ""
                }`}
              >
                <span className={styles.weekDayName}>
                  {day.isToday ? "Today" : `${DAY_LABELS[day.date.getDay()]} ${day.date.getDate()}`}
                </span>
              </div>
            ))}
          </div>

          <div className={styles.weekBody}>
            {weekDays.map((day) => {
              return (
                <div
                  key={day.dateId}
                  className={styles.weekDayColumn}
                >
                  {day.slots.length === 0 ? (
                    <span className={styles.emptyDayNote}>No slots</span>
                  ) : (
                    <div className={styles.weekSlotList}>
                      {day.slots.map((slot) => {
                        const isBooked = slot.status === "booked";
                        const isSelected = selectedSlot === slot.id;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            disabled={isBooked}
                            className={`${styles.weekSlot} ${
                              isBooked
                                ? styles.weekSlotBooked
                                : isSelected
                                  ? styles.weekSlotSelected
                                  : styles.weekSlotAvailable
                            }`}
                            onClick={() => handleSlotClick(day.dateId, slot)}
                          >
                            {slot.time}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={styles.monthView}>
          <div className={styles.monthWeekdays} aria-hidden="true">
            {DAY_LABELS.map((label) => (
              <span key={label} className={styles.monthWeekday}>
                {label}
              </span>
            ))}
          </div>

          <div className={styles.monthGrid}>
            {monthCells.map((cell) => {
              const isSelected = cell.dateId === selectedDate;
              const hasAvailableSlots = cell.selectable && cell.availableCount > 0;
              return (
                <button
                  key={cell.date.toISOString()}
                  type="button"
                  disabled={!cell.selectable}
                  className={`${styles.monthCell} ${
                    !cell.inMonth ? styles.monthCellOutside : ""
                  } ${isSelected ? styles.monthCellSelected : ""}`}
                  onClick={() => handleMonthDaySelect(cell)}
                >
                  <span className={styles.monthDayNum}>{cell.date.getDate()}</span>
                  {hasAvailableSlots ? <span className={styles.orangeDot} aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>

          <div className={styles.monthTimes}>
            <p className={styles.monthTimesHeading}>
              Available times
              {selectedDateMeta ? ` — ${selectedDateMeta.sublabel}` : ""}
            </p>
            <div className={styles.monthTimeGrid}>
              {selectedDaySlots.map((slot) => {
                const isBooked = slot.status === "booked";
                const isSelected = selectedSlot === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    disabled={isBooked}
                    className={`${styles.weekSlot} ${
                      isBooked
                        ? styles.weekSlotBooked
                        : isSelected
                          ? styles.weekSlotSelected
                          : styles.weekSlotAvailable
                    }`}
                    onClick={() => handleSlotClick(selectedDate, slot)}
                  >
                    {slot.time}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
