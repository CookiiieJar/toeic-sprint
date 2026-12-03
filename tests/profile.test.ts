import { beforeEach, describe, expect, it } from 'vitest';
import { AppDB, probeStorage, useTestDb } from '../src/lib/db';
import { createSession, finishSession, getProfile, persistProfileMigration, recordAttempt, saveProfile, saveSession, DEFAULT_PROFILE } from '../src/lib/sessions';
import { exportData, importData, inspectBackup, resetAll, resetProgress } from '../src/lib/backup';
import { blankProfile, examStatus, migrateProfile, officialResultPatch, profileFromOnboarding, scoreGap, upcomingExamDate, validDate, validScore, PROFILE_VERSION } from '../src/lib/profile';
import { buildPlan, planOverview } from '../src/lib/plan';
import { getBank } from '../src/lib/bank';
import { byPool } from '../src/lib/bankCore';
import { encouragement } from '../src/lib/badges';

let db: ReturnType<typeof useTestDb>;
let n = 0;
beforeEach(() => { db = useTestDb(`profile-${n++}`); });
const bank = getBank();
const TODAY = '2026-12-03';

/** Profil tel que l'application v1 (mono-utilisateur) l'enregistrait */
const V1_OWNER = { id: 'me', baseScore: 680, listeningPrev: 360, readingPrev: 320, targetMin: 800, targetIdeal: 850, examDate: '2026-11-28', dailyMinutes: 60, weekendMinutes: 120, dailyGoalQuestions: 40, onboarded: true, diagnosticSessionId: 'diag-1', rate: 0.8, reminderTime: '19:30', singleVoice: true, voicePrefs: { W: 'Samantha' }, createdAt: 1_762_800_000_000 };

describe('profil vierge', () => {
  it("un nouvel utilisateur ne reçoit aucune donnée personnelle", async () => {
    for (const p of [blankProfile(), DEFAULT_PROFILE, await getProfile()]) {
      expect(p.onboarded).toBe(false);
      expect(p.baseScore).toBeUndefined();
      expect(p.targetMin).toBeUndefined();
      expect(p.targetIdeal).toBeUndefined();
      expect(p.examDate).toBeUndefined();
      expect(p.name).toBeUndefined();
      expect(p.diagnosticSessionId).toBeUndefined();
    }
    expect(JSON.stringify(blankProfile(0))).not.toMatch(/680|800|850|2026-11-28/);
    expect(await db.profile.count()).toBe(0); // lire le profil ne crée rien
  });

  it('un autre navigateur (autre base locale) ne voit rien des données du premier', async () => {
    await saveProfile({ name: 'Alex', baseScore: 600, targetMin: 850, onboarded: true });
    const ids = byPool(bank, 'practice').slice(0, 2).map((q) => q.id);
    const s = await createSession({ type: 'daily', title: 'x', mode: 'practice', qids: ids });
    s.answers[ids[0]] = { choice: 'A', timeMs: 1000, at: Date.now() };
    await finishSession(s);
    useTestDb(`other-browser-${n}`);
    const p = await getProfile();
    expect(p.name).toBeUndefined();
    expect(p.onboarded).toBe(false);
    const { db: other } = await import('../src/lib/db');
    expect(await other.attempts.count()).toBe(0);
    expect(await other.sessions.count()).toBe(0);
  });
});

describe('parcours complet d’un nouvel utilisateur', () => {
  it('onboarding 600 → 850 avec date, tableau de bord, session, persistance, modifications, export/import', async () => {
    // 1–4. onboarding
    const p0 = profileFromOnboarding({ name: '  Sam ', score: 600, target: 850, examDate: '2027-02-01', dailyMinutes: 30, focus: 'reading' }, await getProfile());
    await db.profile.put(p0);
    let p = await getProfile();
    expect(p).toMatchObject({ name: 'Sam', baseScore: 600, targetMin: 850, examDate: '2027-02-01', dailyMinutes: 30, weekendMinutes: 30, focus: 'reading', onboarded: true, profileVersion: PROFILE_VERSION });
    // 5. tableau de bord et planning adaptés
    expect(scoreGap(p)).toBe(250);
    expect(examStatus(p, TODAY)).toEqual({ kind: 'upcoming', days: 60, date: '2027-02-01' });
    const plan = buildPlan({ profile: p, sessions: [], logs: [], weakParts: [], today: TODAY, examCount: 5 });
    expect(plan.at(-1)!.day).toBe('2027-02-01');
    expect(plan[0].tasks[0].kind).toBe('diagnostic');
    expect(planOverview(p, TODAY).gap).toBe(250);
    expect(encouragement(0.9, 50, p.targetMin)).toMatch(/850/);

    // 6. une session de révision
    const qs = byPool(bank, 'practice').filter((q) => q.part === 5).slice(0, 3);
    const s = await createSession({ type: 'daily', title: 'Révision', mode: 'practice', qids: qs.map((q) => q.id) });
    s.answers[qs[0].id] = { choice: qs[0].answer, timeMs: 9000, at: Date.now() };
    await recordAttempt(s, qs[0].id);
    await saveSession(s); // comme le lecteur de session après chaque réponse

    // 7. quitter puis revenir : nouvelle connexion à la même base
    const name = db.name;
    db.close();
    db = useTestDb(name);
    expect(await db.attempts.count()).toBe(1);
    expect((await db.sessions.get(s.id))!.answers[qs[0].id].choice).toBe(qs[0].answer);
    expect((await getProfile()).name).toBe('Sam');

    // 8. objectif modifié, 9. date retirée
    await saveProfile({ targetMin: 900 });
    await saveProfile({ examDate: null });
    p = await getProfile();
    expect(p.targetMin).toBe(900);
    expect(p.examDate).toBeUndefined();
    expect(examStatus(p)).toEqual({ kind: 'none' });
    expect(buildPlan({ profile: p, sessions: [], logs: [], weakParts: [], today: TODAY }).every((d) => d.phaseKey === 'libre')).toBe(true);

    // 10. export puis import
    const json = await exportData();
    expect(inspectBackup(json)).toMatchObject({ ok: true, summary: { profileName: 'Sam', attempts: 1, sessions: 1 } });
    await resetAll();
    expect((await getProfile()).onboarded).toBe(false);
    expect((await importData(json)).ok).toBe(true);
    expect(await getProfile()).toMatchObject({ name: 'Sam', targetMin: 900, baseScore: 600 });
    expect(await db.attempts.count()).toBe(1);
  });
});

describe('migration du profil existant (v1 → v2)', () => {
  it("conserve intégralement l'ancien profil configuré et toute la progression", async () => {
    await db.profile.put(V1_OWNER as never);
    const q = byPool(bank, 'practice')[0];
    await db.attempts.add({ qid: q.id, part: q.part, category: q.category, level: q.level, correct: true, choice: q.answer, timeMs: 5000, at: 1, day: '2026-11-20', sessionId: 's1', sessionType: 'daily', mode: 'practice' });
    await db.qstate.put({ qid: q.id, seen: 3, correct: 2, wrong: 1, lastSeen: 1 });
    await db.daylog.put({ day: '2026-11-20', seconds: 3600, questions: 40, correct: 30, cards: 12 });

    expect(await persistProfileMigration()).toBe(true);
    expect(await persistProfileMigration()).toBe(false); // idempotente
    const stored = await db.profile.get('me');
    const { id, ...rest } = V1_OWNER;
    expect(stored).toMatchObject({ id, ...rest, profileVersion: 2 });
    expect(await db.attempts.count()).toBe(1);
    expect((await db.qstate.get(q.id))!.seen).toBe(3);
    expect((await db.daylog.get('2026-11-20'))!.seconds).toBe(3600);
    // examen passé : plus de compte à rebours, la date est gardée pour saisir le résultat
    expect(examStatus(stored!, TODAY).kind).toBe('past');
    expect(upcomingExamDate(stored!, TODAY)).toBeUndefined();
  });

  it("retire les anciennes valeurs par défaut d'un profil v1 jamais configuré", () => {
    const p = migrateProfile({ id: 'me', baseScore: 680, targetMin: 800, targetIdeal: 850, examDate: '2026-11-28', dailyMinutes: 60, weekendMinutes: 120, dailyGoalQuestions: 40, onboarded: false, diagnosticSessionId: 'd', rate: 1, createdAt: 5 });
    expect(p.baseScore).toBeUndefined();
    expect(p.targetMin).toBeUndefined();
    expect(p.examDate).toBeUndefined();
    expect(p.diagnosticSessionId).toBe('d'); // la progression réelle reste liée
  });

  it('importe une sauvegarde v1 en migrant son profil', async () => {
    const v1 = JSON.stringify({ format: 'toeic-sprint-backup', version: 1, data: { profile: [V1_OWNER], attempts: [], sessions: [] } });
    expect((await importData(v1)).ok).toBe(true);
    expect(await getProfile()).toMatchObject({ baseScore: 680, targetMin: 800, examDate: '2026-11-28', profileVersion: 2 });
  });
});

describe('cas particuliers', () => {
  it('valide les saisies sans jamais inventer de valeur', () => {
    expect(validScore('600')).toBe(600);
    expect(validScore(603)).toBe(605);
    expect(validScore('')).toBeUndefined();
    expect(validScore(5)).toBeUndefined();
    expect(validScore(1200)).toBeUndefined();
    expect(validScore('abc')).toBeUndefined();
    expect(validDate('2027-02-30')).toBeUndefined();
    expect(validDate('2027-02-28')).toBe('2027-02-28');
    const p = migrateProfile({ id: 'me', onboarded: true, baseScore: 'x', targetMin: 99999, examDate: 'demain', dailyMinutes: -3, focus: 'maths' });
    expect(p.baseScore).toBeUndefined();
    expect(p.targetMin).toBeUndefined();
    expect(p.examDate).toBeUndefined();
    expect(p.focus).toBeUndefined();
    expect(p.dailyMinutes).toBe(5);
  });

  it('absence de score, de date et d’historique : aucun écart, mode libre, pas de chiffre inventé', () => {
    const p = profileFromOnboarding({ dailyMinutes: 10 });
    expect(p.baseScore).toBeUndefined();
    expect(p.targetMin).toBeUndefined();
    expect(scoreGap(p)).toBeUndefined();
    expect(examStatus(p)).toEqual({ kind: 'none' });
    expect(encouragement(null, 0, p.targetMin)).not.toMatch(/\d{3}/);
    expect(encouragement(0.9, 40, undefined)).not.toMatch(/\d{3}/);
  });

  it("après l'examen, le résultat officiel devient la nouvelle référence", async () => {
    await db.profile.put(migrateProfile(V1_OWNER));
    const p = await getProfile();
    await saveProfile(officialResultPatch(p, { date: '2026-11-28', total: 805, listening: 430, reading: 375 }, 7));
    const after = await getProfile();
    expect(after).toMatchObject({ baseScore: 805, listeningPrev: 430, readingPrev: 375 });
    expect(after.examDate).toBeUndefined();
    expect(after.results).toEqual([{ date: '2026-11-28', total: 805, listening: 430, reading: 375, recordedAt: 7 }]);
  });

  it('refuse les sauvegardes invalides sans toucher aux données', async () => {
    await saveProfile({ name: 'Moi', onboarded: true });
    for (const bad of ['pas du json', '{"foo":1}', JSON.stringify({ format: 'toeic-sprint-backup', data: { attempts: 'x' } }), JSON.stringify({ format: 'toeic-sprint-backup', data: { sessions: [{ title: 'sans id' }] } }), JSON.stringify({ format: 'toeic-sprint-backup', data: { profile: [{ id: 'autre' }] } }), JSON.stringify({ format: 'toeic-sprint-backup', version: 99, data: {} })]) {
      expect((await importData(bad)).ok).toBe(false);
    }
    expect((await getProfile()).name).toBe('Moi');
  });

  it('réinitialiser la progression garde le profil ; réinitialiser le profil efface tout', async () => {
    await saveProfile({ name: 'Moi', targetMin: 850, onboarded: true, diagnosticSessionId: 'd' });
    const ids = byPool(bank, 'practice').slice(0, 1).map((q) => q.id);
    const s = await createSession({ type: 'daily', title: 'x', mode: 'practice', qids: ids });
    s.answers[ids[0]] = { choice: 'A', timeMs: 1, at: 1 };
    await finishSession(s);
    await db.cards.put({ id: 'm-1', deck: 'mine', front: 'f', back: 'b', srs: { ease: 2, interval: 5, reps: 3, due: 9, lapses: 0 }, createdAt: 1 });
    await resetProgress();
    expect(await db.attempts.count()).toBe(0);
    expect(await db.sessions.count()).toBe(0);
    expect((await db.cards.get('m-1'))!.srs.reps).toBe(0);
    const p = await getProfile();
    expect(p).toMatchObject({ name: 'Moi', targetMin: 850, onboarded: true });
    expect(p.diagnosticSessionId).toBeUndefined();
    await resetAll();
    expect(await db.profile.count()).toBe(0);
    expect((await getProfile()).onboarded).toBe(false);
  });

  it('signale un stockage local indisponible', async () => {
    const broken = new AppDB('broken');
    broken.open = () => Promise.reject(new Error('QuotaExceededError')) as never;
    expect(await probeStorage(broken)).toMatch(/Quota/);
    expect(await probeStorage(new AppDB('ok-db'))).toBeNull();
  });
});
