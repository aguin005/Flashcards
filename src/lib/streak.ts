import type { StudySession } from '../types';
import { addDays, dayKey, startOfDay } from './utils';

/**
 * Study streaks, worked out by replaying saved sessions day by day. Nothing
 * extra is stored, so streaks survive export and import with the sessions.
 *
 * - A day counts once at least one card is answered.
 * - Every 7 days in a row earns a streak freeze; at most 2 are held.
 * - A missed day uses a freeze automatically. It keeps the streak alive but
 *   does not add a day.
 * - A missed day with no freeze ends the streak. Meeting the daily goal on
 *   each of the next 2 days wins it back: the missed day is restored and the
 *   streak carries on as if it never broke.
 */

export const FREEZE_EVERY = 7;
export const MAX_FREEZES = 2;
export const WIN_BACK_DAYS = 2;
export const MILESTONES = [7, 14, 30, 50, 100, 200, 365] as const;
/** How long the dashboard keeps mentioning a streak that ended. */
const ENDED_NOTICE_DAYS = 7;

export type DayStatus = 'studied' | 'frozen' | 'restored' | 'missed';

export interface WinBackDay {
  date: number;
  answers: number;
  met: boolean;
}

export interface WinBack {
  /** Length of the streak that ended. */
  lostLength: number;
  /** The missed day that ended it. */
  brokenOn: number;
  goal: number;
  /** The days on which the daily goal must be met, in order. */
  days: WinBackDay[];
}

export interface Milestone {
  days: number;
  /** When a streak first reached this length, or null if none has yet. */
  reachedAt: number | null;
}

export interface StreakState {
  /** Days in the current streak. Frozen and restored days hold it without adding to it. */
  current: number;
  longest: number;
  studiedToday: boolean;
  /** Freezes ready to use. */
  freezes: number;
  /** Status of every day that matters to a streak, keyed by dayKey. Days with no entry had no streak activity. */
  days: Map<string, DayStatus>;
  /** Frozen days between the last study day and today, oldest first. */
  recentFreezes: number[];
  /** True when a freeze was earned by studying today. */
  freezeEarnedToday: boolean;
  /** The most recent streak that ended and was not won back, if it ended in the last week. */
  ended: { length: number; brokenOn: number } | null;
  /** An open offer to win back a streak that ended. */
  winBack: WinBack | null;
  milestones: Milestone[];
  /** Streak length that earns the next freeze, or null when already holding the maximum. */
  nextFreezeAt: number | null;
  /** First day of the current streak. */
  startedOn: number | null;
}

export function answersByDay(sessions: readonly StudySession[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessions) {
    if (s.total <= 0) continue;
    const key = dayKey(s.startedAt);
    out.set(key, (out.get(key) ?? 0) + s.total);
  }
  return out;
}

/** Midnight some days later. Where the clocks change at midnight, a day can start at 1:00. */
const dayAfter = (date: number, days = 1): number => startOfDay(addDays(date, days));

export function computeStreak(sessions: readonly StudySession[], dailyGoal: number, now = Date.now()): StreakState {
  const answers = answersByDay(sessions);
  const today = startOfDay(now);
  const todayKey = dayKey(today);
  const goal = Math.max(1, dailyGoal);
  const answersOn = (date: number) => answers.get(dayKey(date)) ?? 0;

  const days = new Map<string, DayStatus>();
  const milestones: Milestone[] = MILESTONES.map((d) => ({ days: d, reachedAt: null }));
  let run = 0;
  let longest = 0;
  let freezes = 0;
  let startedOn: number | null = null;
  let freezeEarnedOn: number | null = null;
  let lastBreak: { length: number; brokenOn: number } | null = null;

  let first = Infinity;
  for (const key of answers.keys()) {
    const [y, m, d] = key.split('-').map(Number);
    first = Math.min(first, new Date(y, m - 1, d).getTime());
  }

  for (let date = first; Number.isFinite(date) && date <= today; date = dayAfter(date)) {
    const key = dayKey(date);
    if (answersOn(date) > 0) {
      if (run === 0) startedOn = date;
      run += 1;
      days.set(key, 'studied');
      longest = Math.max(longest, run);
      for (const m of milestones) if (m.reachedAt === null && run >= m.days) m.reachedAt = date;
      if (run % FREEZE_EVERY === 0 && freezes < MAX_FREEZES) {
        freezes += 1;
        freezeEarnedOn = date;
      }
      continue;
    }
    // Today is still open, and a missed day with no streak to protect changes nothing.
    if (key === todayKey || run === 0) continue;
    if (freezes > 0) {
      freezes -= 1;
      days.set(key, 'frozen');
      continue;
    }
    const after = Array.from({ length: WIN_BACK_DAYS }, (_, i) => dayAfter(date, i + 1));
    if (after.every((d) => d <= today && answersOn(d) >= goal)) {
      days.set(key, 'restored');
      continue;
    }
    days.set(key, 'missed');
    lastBreak = { length: run, brokenOn: date };
    run = 0;
    startedOn = null;
  }

  // An offer stays open while every day of it so far has met the goal (today may still be in progress).
  let winBack: WinBack | null = null;
  if (lastBreak) {
    const offer = Array.from({ length: WIN_BACK_DAYS }, (_, i) => {
      const date = dayAfter(lastBreak!.brokenOn, i + 1);
      const n = answersOn(date);
      return { date, answers: n, met: n >= goal };
    });
    const open = offer.every((d) => d.date >= today || d.met);
    if (open && offer.some((d) => d.date >= today)) {
      winBack = { lostLength: lastBreak.length, brokenOn: lastBreak.brokenOn, goal, days: offer };
    }
  }

  const recentFreezes: number[] = [];
  for (let date = addDays(today, -1); days.get(dayKey(date)) === 'frozen'; date = addDays(date, -1)) {
    recentFreezes.unshift(date);
  }

  const studiedToday = days.get(todayKey) === 'studied';
  const ended =
    lastBreak && run === 0 && lastBreak.brokenOn >= addDays(today, -ENDED_NOTICE_DAYS) ? lastBreak : winBack ? lastBreak : null;

  return {
    current: run,
    longest,
    studiedToday,
    freezes,
    days,
    recentFreezes,
    freezeEarnedToday: studiedToday && freezeEarnedOn === today,
    ended,
    winBack,
    milestones,
    nextFreezeAt: freezes >= MAX_FREEZES ? null : (Math.floor(run / FREEZE_EVERY) + 1) * FREEZE_EVERY,
    startedOn,
  };
}

/**
 * The day a streak would reach `length` if you study every day from now on.
 * Today counts as the next day until you have studied.
 */
export function projectedDate(state: Pick<StreakState, 'current' | 'studiedToday'>, length: number, now = Date.now()): number {
  const base = state.studiedToday ? startOfDay(now) : addDays(startOfDay(now), -1);
  return addDays(base, Math.max(0, length - state.current));
}

/** The next milestone above the current streak, or null past the last one. */
export function nextMilestone(current: number): number | null {
  return MILESTONES.find((m) => m > current) ?? null;
}

/** Milliseconds until local midnight, when an unextended streak would need a freeze. */
export function msUntilMidnight(now = Date.now()): number {
  return dayAfter(startOfDay(now)) - now;
}
