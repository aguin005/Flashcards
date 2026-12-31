import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StudySession } from '../../src/types';
import { computeStreak, msUntilMidnight, nextMilestone, projectedDate } from '../../src/lib/streak';
import { addDays, dayKey, startOfDay } from '../../src/lib/utils';

const NOW = new Date(2026, 11, 10, 15, 0).getTime();
const GOAL = 10;
const day = (offset: number, now = NOW) => addDays(startOfDay(now), offset);

function session(dayOffset: number, total: number): StudySession {
  const t = day(dayOffset) + 10 * 3600_000;
  return {
    id: `ss${dayOffset}-${total}`,
    setIds: ['s1'],
    mode: 'quiz',
    isReview: false,
    startedAt: t,
    endedAt: t + 60_000,
    total,
    correct: total,
    incorrect: 0,
    cardsStudied: total,
  };
}

/** One session of `total` answers on every day from `from` to `to` (offsets from today, inclusive). */
function studied(from: number, to: number, total = GOAL): StudySession[] {
  const out: StudySession[] = [];
  for (let d = from; d <= to; d++) out.push(session(d, total));
  return out;
}

const statusOf = (s: ReturnType<typeof computeStreak>, offset: number) => s.days.get(dayKey(day(offset)));

describe('computeStreak', () => {
  it('counts consecutive study days and keeps yesterday’s streak alive until midnight', () => {
    const s = computeStreak([...studied(-2, 0), ...studied(-6, -5)], GOAL, NOW);
    expect(s).toMatchObject({ current: 3, longest: 3, studiedToday: true });
    expect(s.startedOn).toBe(day(-2));

    expect(computeStreak(studied(-2, -1), GOAL, NOW)).toMatchObject({ current: 2, studiedToday: false });
    expect(computeStreak(studied(-2, -2), GOAL, NOW).current).toBe(0);
    expect(computeStreak([session(0, 0)], GOAL, NOW).current).toBe(0);
  });

  it('earns a freeze every 7 days and holds at most 2', () => {
    const seven = computeStreak(studied(-7, -1), GOAL, NOW);
    expect(seven).toMatchObject({ current: 7, freezes: 1, nextFreezeAt: 14, freezeEarnedToday: false });

    const fourteen = computeStreak(studied(-13, 0), GOAL, NOW);
    expect(fourteen).toMatchObject({ current: 14, freezes: 2, nextFreezeAt: null, freezeEarnedToday: true });

    const twentyOne = computeStreak(studied(-20, 0), GOAL, NOW);
    expect(twentyOne).toMatchObject({ current: 21, freezes: 2, freezeEarnedToday: false });
  });

  it('reports freezes used since the last study day', () => {
    const one = computeStreak(studied(-8, -2), GOAL, NOW);
    expect(one).toMatchObject({ current: 7, freezes: 0, recentFreezes: [day(-1)], ended: null });

    const two = computeStreak(studied(-16, -3), GOAL, NOW);
    expect(two).toMatchObject({ current: 14, freezes: 0, recentFreezes: [day(-2), day(-1)] });
  });

  it('ends the streak on a missed day with no freeze and offers to win it back', () => {
    const s = computeStreak(studied(-17, -4), GOAL, NOW);
    expect(statusOf(s, -3)).toBe('frozen');
    expect(statusOf(s, -2)).toBe('frozen');
    expect(statusOf(s, -1)).toBe('missed');
    expect(s).toMatchObject({ current: 0, longest: 14, ended: { length: 14, brokenOn: day(-1) } });
    expect(s.winBack).toMatchObject({ lostLength: 14, brokenOn: day(-1), goal: GOAL });
    expect(s.winBack!.days.map((d) => d.date)).toEqual([day(0), day(1)]);
  });

  it('keeps the win-back offer open while each day so far meets the goal', () => {
    const base = studied(-6, -2);
    const partial = computeStreak([...base, session(0, 4)], GOAL, NOW);
    expect(partial.current).toBe(1);
    expect(partial.winBack!.days[0]).toMatchObject({ answers: 4, met: false });

    const metToday = computeStreak([...base, session(0, GOAL)], GOAL, NOW);
    expect(metToday.winBack!.days.map((d) => d.met)).toEqual([true, false]);
    expect(metToday.ended).toEqual({ length: 5, brokenOn: day(-1) });

    // The next day, meeting the goal again restores the missed day and the whole streak.
    const tomorrow = addDays(NOW, 1);
    const won = computeStreak([...base, session(0, GOAL), session(1, GOAL)], GOAL, tomorrow);
    expect(won).toMatchObject({ current: 7, winBack: null, ended: null, studiedToday: true });
    expect(won.days.get(dayKey(day(-1)))).toBe('restored');
    expect(won.startedOn).toBe(day(-6));
  });

  it('restores a streak that was won back in the past', () => {
    const s = computeStreak([...studied(-8, -4), ...studied(-2, -1)], GOAL, NOW);
    expect(statusOf(s, -3)).toBe('restored');
    expect(s).toMatchObject({ current: 7, freezes: 1, winBack: null, ended: null });
  });

  it('closes the offer when a win-back day misses the goal', () => {
    const s = computeStreak([...studied(-7, -3), session(-1, 3)], GOAL, NOW);
    expect(statusOf(s, -2)).toBe('missed');
    expect(s).toMatchObject({ current: 1, winBack: null, ended: null });
  });

  it('stops mentioning an ended streak after a week', () => {
    expect(computeStreak(studied(-6, -3), GOAL, NOW).ended).toEqual({ length: 4, brokenOn: day(-2) });
    expect(computeStreak(studied(-20, -15), GOAL, NOW).ended).toBeNull();
  });

  it('records when each milestone was first reached', () => {
    const s = computeStreak(studied(-13, 0), GOAL, NOW);
    expect(s.milestones.find((m) => m.days === 7)!.reachedAt).toBe(day(-7));
    expect(s.milestones.find((m) => m.days === 14)!.reachedAt).toBe(day(0));
    expect(s.milestones.find((m) => m.days === 30)!.reachedAt).toBeNull();
  });
});

describe('where the clocks change at midnight', () => {
  const zone = process.env.TZ;
  beforeAll(() => void (process.env.TZ = 'America/Santiago')); // Sunday, September 6, 2026 starts at 1:00
  afterAll(() => void (zone === undefined ? delete process.env.TZ : (process.env.TZ = zone)));

  it('still counts today after a day that starts at 1:00', () => {
    const now = new Date(2026, 8, 8, 15, 0).getTime();
    const sessions = [4, 5, 6, 7, 8].map((date) => ({ ...session(0, GOAL), id: `ss${date}`, startedAt: new Date(2026, 8, date, 12).getTime() }));
    expect(new Date(startOfDay(sessions[2].startedAt)).getHours()).toBe(1);
    expect(computeStreak(sessions, GOAL, now)).toMatchObject({ current: 5, studiedToday: true });
    expect(msUntilMidnight(new Date(2026, 8, 6, 23, 0).getTime())).toBe(3600_000);
  });
});

describe('streak helpers', () => {
  it('projects the day a streak length is reached', () => {
    expect(projectedDate({ current: 13, studiedToday: true }, 14, NOW)).toBe(day(1));
    expect(projectedDate({ current: 12, studiedToday: false }, 13, NOW)).toBe(day(0));
    expect(projectedDate({ current: 0, studiedToday: false }, 7, NOW)).toBe(day(6));
  });

  it('finds the next milestone', () => {
    expect(nextMilestone(0)).toBe(7);
    expect(nextMilestone(13)).toBe(14);
    expect(nextMilestone(14)).toBe(30);
    expect(nextMilestone(365)).toBeNull();
  });

  it('measures the time left until midnight', () => {
    expect(msUntilMidnight(NOW)).toBe(9 * 3600_000);
  });
});
