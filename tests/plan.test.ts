import { describe, expect, it } from 'vitest';
import { buildPlan, planOverview, phaseFor } from '../src/lib/plan';
import { applyPatch, blankProfile, type ProfilePatch } from '../src/lib/profile';
import type { Session } from '../src/lib/types';

const TODAY = '2026-12-03';
const mk = (p: ProfilePatch) => applyPatch(blankProfile(0), { onboarded: true, diagnosticSessionId: 'diag', ...p });
const sess = (p: Partial<Session>): Session => ({ id: Math.random().toString(), type: 'daily', title: '', mode: 'practice', units: [], answers: {}, cursor: 0, createdAt: 0, updatedAt: 0, status: 'done', elapsedSec: 0, immediateFeedback: true, showTimer: true, ...p });
const plan = (p: ReturnType<typeof mk>, extra: Partial<Parameters<typeof buildPlan>[0]> = {}) => buildPlan({ profile: p, sessions: [], logs: [], weakParts: [], examCount: 5, today: TODAY, ...extra });
const minutesOf = (d: ReturnType<typeof plan>[number]) => d.tasks.reduce((s, t) => s + t.minutes, 0);

// Les trois profils types de la demande
const A = mk({ baseScore: 550, targetMin: 785, examDate: '2027-03-03', dailyMinutes: 20, weekendMinutes: 20 });
const B = mk({ baseScore: 730, targetMin: 850, examDate: '2026-12-17', dailyMinutes: 60, weekendMinutes: 60 });
const C = mk({ targetMin: 900, dailyMinutes: 30, weekendMinutes: 30 });

describe('planning adaptatif multi-profil', () => {
  it("A : 550 → 785 dans 3 mois à 20 min/jour — programme jusqu'au jour J, au rythme choisi", () => {
    const p = plan(A);
    expect(p[0].day).toBe(TODAY);
    expect(p.at(-1)!.day).toBe('2027-03-03');
    expect(p.at(-1)!.tasks[0].kind).toBe('checklist');
    // les journées ordinaires respectent le budget de 20 min et la séance principale garde la plus grosse part
    const regular = p.filter((d) => d.phaseKey === 'fondations' && !d.tasks.some((t) => t.kind === 'mini-exam'));
    for (const d of regular) expect(minutesOf(d)).toBeLessThanOrEqual(25);
    expect(regular[0].tasks.find((t) => t.kind === 'daily')!.minutes).toBeGreaterThanOrEqual(10);
    // 20 min ne permettent pas d'examen complet : mini-examens réguliers + conseil explicite
    expect(p.some((d) => d.tasks.some((t) => t.kind === 'exam-full'))).toBe(false);
    expect(p.filter((d) => d.tasks.some((t) => t.kind === 'mini-exam')).length).toBeGreaterThanOrEqual(8);
    const ov = planOverview(A, TODAY);
    expect(ov.gap).toBe(235);
    expect(ov.ambition).toBe('très ambitieux');
    expect(ov.messages.join(' ')).toMatch(/45 min/);
  });

  it('B : 730 → 850 dans 2 semaines à 1 h/jour — phases resserrées et examens blancs par section', () => {
    const p = plan(B);
    expect(p.length).toBe(15);
    expect(new Set(p.map((d) => d.phaseKey))).toEqual(new Set(['fondations', 'simulation', 'consolidation', 'veille', 'jour-j']));
    const sections = p.flatMap((d) => d.tasks.filter((t) => t.kind === 'exam-section').map((t) => ({ j: d.j!, scope: t.scope })));
    expect(sections.map((s) => s.scope).sort()).toEqual(['listening', 'reading']);
    expect(Math.min(...sections.map((s) => s.j))).toBeGreaterThanOrEqual(3);
    expect(p.find((d) => d.j === 1)!.tasks.every((t) => t.minutes <= 10)).toBe(true);
    expect(planOverview(B, TODAY).ambition).toBeDefined();
  });

  it('C : score inconnu, objectif 900, sans date — programme hebdomadaire libre, aucun compte à rebours', () => {
    const p = plan(C);
    expect(p.length).toBe(7);
    expect(p.every((d) => d.j === null && d.phaseKey === 'libre')).toBe(true);
    expect(p.some((d) => d.tasks.some((t) => t.kind === 'mini-exam' || t.kind === 'exam-full' || t.kind === 'exam-section'))).toBe(true);
    const ov = planOverview(C, TODAY);
    expect(ov.mode).toBe('free');
    expect(ov.gap).toBeUndefined();
    expect(ov.ambition).toBeUndefined();
    expect(ov.messages.join(' ')).toMatch(/diagnostic/);
  });

  it("une date passée est traitée comme l'absence de date (mode libre)", () => {
    const p = plan(mk({ examDate: '2026-11-28', baseScore: 680, targetMin: 800 }));
    expect(p.every((d) => d.phaseKey === 'libre')).toBe(true);
    expect(planOverview(mk({ examDate: '2026-11-28' }), TODAY).mode).toBe('free');
  });

  it("examen aujourd'hui : uniquement la checklist", () => {
    const p = plan(mk({ examDate: TODAY }));
    expect(p.length).toBe(1);
    expect(p[0].tasks.map((t) => t.kind)).toEqual(['checklist']);
  });

  it("propose le diagnostic en premier tant qu'il n'a pas été fait", () => {
    const p = plan(applyPatch(C, { diagnosticSessionId: null }));
    expect(p[0].tasks[0].kind).toBe('diagnostic');
    expect(p[1].tasks.some((t) => t.kind === 'diagnostic')).toBe(false);
  });

  it('utilise la priorité déclarée quand aucune faiblesse n’est encore mesurée, puis les faiblesses observées', () => {
    const reading = plan(mk({ focus: 'reading', dailyMinutes: 30, weekendMinutes: 30 }));
    expect(reading[0].tasks.find((t) => t.kind === 'daily')!.parts).toEqual([5, 6, 7]);
    const weak = plan(mk({ focus: 'reading', dailyMinutes: 30, weekendMinutes: 30 }), { weakParts: [3] });
    expect(weak[0].tasks.find((t) => t.kind === 'daily')!.parts).toEqual([3]);
  });

  it('adapte les durées au temps disponible et passe aux examens complets avec 2 h', () => {
    const small = plan(mk({ examDate: '2027-01-15', dailyMinutes: 20, weekendMinutes: 20 }));
    const big = plan(mk({ examDate: '2027-01-15', dailyMinutes: 120, weekendMinutes: 120 }));
    expect(minutesOf(small[0])).toBeLessThan(minutesOf(big[0]));
    expect(big.some((d) => d.tasks.some((t) => t.kind === 'exam-full'))).toBe(true);
  });

  it("ne programme pas plus d'examens complets que la banque n'en contient", () => {
    const p = buildPlan({ profile: mk({ examDate: '2027-02-15', dailyMinutes: 120, weekendMinutes: 120 }), sessions: [], logs: [], weakParts: [], examCount: 1, today: TODAY });
    expect(p.filter((d) => d.tasks.some((t) => t.kind === 'exam-full')).length).toBe(1);
  });

  it('coche les tâches réalisées dans la journée', () => {
    const done = sess({ type: 'daily', finishedAt: new Date(2026, 11, 3, 18).getTime() });
    const p = buildPlan({ profile: C, sessions: [done], logs: [], weakParts: [], today: TODAY });
    expect(p[0].tasks.find((t) => t.kind === 'daily')!.done).toBe(true);
  });

  it('les phases suivent l’horizon', () => {
    expect(phaseFor(0, 30)).toBe('jour-j');
    expect(phaseFor(1, 30)).toBe('veille');
    expect(phaseFor(3, 30)).toBe('consolidation');
    expect(phaseFor(10, 30)).toBe('simulation');
    expect(phaseFor(60, 90)).toBe('fondations');
  });
});
