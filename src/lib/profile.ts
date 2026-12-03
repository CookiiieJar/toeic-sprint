/**
 * CONFIGURATION UTILISATEUR — profil local, vierge par défaut, migré et validé.
 *
 * - Un profil par navigateur (IndexedDB est propre à chaque origine × navigateur × appareil) :
 *   aucune donnée n'est partagée entre deux personnes qui ouvrent le même lien.
 * - Aucune valeur personnelle n'est diffusée : un nouveau profil n'a ni score, ni objectif, ni date.
 * - `profileVersion` versionne le format. La migration est appliquée à la lecture, à l'import
 *   d'une sauvegarde et réécrite une fois au démarrage (`persistProfileMigration`).
 *   Le schéma Dexie n'est pas modifié (aucun index ne change) : pas de `version(2)` IndexedDB,
 *   ce qui évite qu'un ancien service worker en cache se heurte à une base plus récente.
 */
import type { OfficialResult, Profile, StudyFocus } from './types';
import { dayKey, diffDays } from './dates';

export const PROFILE_VERSION = 2;

/** Valeurs par défaut d'un nouveau profil : rien de personnel, rien d'inventé. */
export function blankProfile(now = Date.now()): Profile {
  return {
    id: 'me',
    profileVersion: PROFILE_VERSION,
    dailyMinutes: 20,
    weekendMinutes: 20,
    dailyGoalQuestions: 20,
    onboarded: false,
    rate: 1,
    createdAt: now,
  };
}

export const TARGET_SUGGESTIONS = [550, 650, 750, 785, 800, 850, 900, 950];
export const DAILY_SUGGESTIONS = [10, 20, 30, 45, 60];

// ───────────── Validation ─────────────
export const SCORE_MIN = 10;
export const SCORE_MAX = 990;
export const SECTION_MIN = 5;
export const SECTION_MAX = 495;

/** Score total TOEIC L&R valide (10–990, par pas de 5), sinon undefined */
export function validScore(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.trim().replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || (typeof v === 'string' && !v.trim())) return undefined;
  if (n < SCORE_MIN || n > SCORE_MAX) return undefined;
  return Math.round(n / 5) * 5;
}

export function validSection(v: unknown): number | undefined {
  const n = typeof v === 'string' ? (v.trim() ? Number(v) : NaN) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < SECTION_MIN || n > SECTION_MAX) return undefined;
  return Math.round(n / 5) * 5;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function validDate(v: unknown): string | undefined {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return undefined;
  const [y, m, d] = v.split('-').map(Number);
  const x = new Date(y, m - 1, d);
  return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d && y >= 2000 && y <= 2100 ? v : undefined;
}

export function validMinutes(v: unknown, fallback: number): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(5, Math.min(600, Math.round(n)));
}

const validFocus = (v: unknown): StudyFocus | undefined => (v === 'listening' || v === 'reading' || v === 'both' ? v : undefined);

const cleanName = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : undefined);

function validResults(v: unknown): OfficialResult[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .map((r) => {
      if (!r || typeof r !== 'object') return null;
      const o = r as Record<string, unknown>;
      const date = validDate(o.date);
      const total = validScore(o.total);
      if (!date || total === undefined) return null;
      return { date, total, listening: validSection(o.listening), reading: validSection(o.reading), recordedAt: typeof o.recordedAt === 'number' ? o.recordedAt : 0 } as OfficialResult;
    })
    .filter((r): r is OfficialResult => !!r);
  return out.length ? out : undefined;
}

/** Valeurs par défaut de la v1 (application mono-utilisateur) : jamais saisies par la personne si le profil n'a pas été configuré */
const V1_DEFAULTS = { baseScore: 680, targetMin: 800, targetIdeal: 850, examDate: '2026-11-28' };

/**
 * Normalise n'importe quel profil stocké ou importé vers le format courant.
 * v1 → v2 : les valeurs d'un profil configuré (onboarded) sont conservées telles quelles ;
 * celles d'un profil jamais configuré qui égalent les anciennes valeurs par défaut sont retirées
 * (elles n'appartiennent à personne). Les champs invalides sont ignorés, jamais inventés.
 */
export function migrateProfile(raw: unknown, now = Date.now()): Profile {
  const base = blankProfile(now);
  if (!raw || typeof raw !== 'object') return base;
  const o = { ...(raw as Record<string, unknown>) };
  const version = typeof o.profileVersion === 'number' ? o.profileVersion : 1;
  const onboarded = o.onboarded === true;
  if (version < 2 && !onboarded) {
    for (const [k, v] of Object.entries(V1_DEFAULTS)) if (o[k] === v) delete o[k];
  }
  const p: Profile = {
    ...base,
    // champs techniques conservés tels quels (préférences audio, rappel, diagnostic…)
    diagnosticSessionId: typeof o.diagnosticSessionId === 'string' ? o.diagnosticSessionId : undefined,
    reminderTime: typeof o.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(o.reminderTime) ? o.reminderTime : undefined,
    voicePrefs: o.voicePrefs && typeof o.voicePrefs === 'object' ? (o.voicePrefs as Profile['voicePrefs']) : undefined,
    singleVoice: typeof o.singleVoice === 'boolean' ? o.singleVoice : undefined,
    rate: o.rate === 0.8 || o.rate === 1 ? o.rate : 1,
    createdAt: typeof o.createdAt === 'number' ? o.createdAt : now,
    onboarded,
    profileVersion: PROFILE_VERSION,
    name: cleanName(o.name),
    baseScore: validScore(o.baseScore),
    listeningPrev: validSection(o.listeningPrev),
    readingPrev: validSection(o.readingPrev),
    targetMin: validScore(o.targetMin),
    targetIdeal: validScore(o.targetIdeal),
    examDate: validDate(o.examDate),
    // v1 : le temps de révision était toujours renseigné (60 / 120 par défaut) ; on le garde
    dailyMinutes: validMinutes(o.dailyMinutes, base.dailyMinutes),
    weekendMinutes: validMinutes(o.weekendMinutes, validMinutes(o.dailyMinutes, base.weekendMinutes)),
    dailyGoalQuestions: Math.max(5, Math.min(300, Math.round(Number(o.dailyGoalQuestions) || base.dailyGoalQuestions))),
    focus: validFocus(o.focus),
    results: validResults(o.results),
  };
  // retire les clés undefined (lisibilité de l'export)
  for (const k of Object.keys(p) as (keyof Profile)[]) if (p[k] === undefined) delete p[k];
  return p;
}

/** Un patch partiel (formulaire) : `null` efface un champ facultatif, `undefined` ne change rien. */
export type ProfilePatch = { [K in keyof Profile]?: Profile[K] | null };

export function applyPatch(p: Profile, patch: ProfilePatch): Profile {
  const merged: Record<string, unknown> = { ...p };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null) delete merged[k];
    else merged[k] = v;
  }
  merged.id = 'me';
  return migrateProfile(merged, p.createdAt);
}

// ───────────── Onboarding ─────────────
export interface OnboardingAnswers {
  name?: string;
  /** undefined = « je ne connais pas mon niveau » */
  score?: number;
  listening?: number;
  reading?: number;
  /** undefined = « je le définirai plus tard » */
  target?: number;
  /** undefined = « pas encore de date » */
  examDate?: string;
  dailyMinutes: number;
  focus?: StudyFocus;
}

/** Profil issu de l'onboarding (aucune valeur inventée pour les réponses laissées vides) */
export function profileFromOnboarding(a: OnboardingAnswers, prev: Profile = blankProfile()): Profile {
  const daily = validMinutes(a.dailyMinutes, 20);
  return applyPatch(prev, {
    name: cleanName(a.name) ?? null,
    baseScore: validScore(a.score) ?? null,
    listeningPrev: validSection(a.listening) ?? null,
    readingPrev: validSection(a.reading) ?? null,
    targetMin: validScore(a.target) ?? null,
    examDate: validDate(a.examDate) ?? null,
    dailyMinutes: daily,
    weekendMinutes: daily,
    dailyGoalQuestions: Math.max(10, Math.round(daily * 1.2)),
    focus: a.focus ?? null,
    onboarded: true,
  });
}

// ───────────── Situation ─────────────
export type ExamStatus =
  | { kind: 'none' }
  | { kind: 'upcoming'; days: number; date: string }
  | { kind: 'today'; date: string }
  | { kind: 'past'; days: number; date: string };

export function examStatus(p: Pick<Profile, 'examDate'>, today = dayKey()): ExamStatus {
  if (!p.examDate) return { kind: 'none' };
  const d = diffDays(today, p.examDate);
  if (d > 0) return { kind: 'upcoming', days: d, date: p.examDate };
  if (d === 0) return { kind: 'today', date: p.examDate };
  return { kind: 'past', days: -d, date: p.examDate };
}

/** Date d'examen encore à venir (ou aujourd'hui), sinon undefined : seule date utile au planning et à la répétition espacée */
export const upcomingExamDate = (p: Pick<Profile, 'examDate'>, today = dayKey()): string | undefined =>
  p.examDate && p.examDate >= today ? p.examDate : undefined;

/** Écart entre l'objectif et le dernier score officiel déclaré (undefined si l'un des deux manque) */
export function scoreGap(p: Pick<Profile, 'baseScore' | 'targetMin'>): number | undefined {
  return p.baseScore !== undefined && p.targetMin !== undefined ? p.targetMin - p.baseScore : undefined;
}

export const greeting = (p: Pick<Profile, 'name'>) => (p.name ? `Bonjour ${p.name}` : 'Bonjour');

export const FOCUS_FR: Record<StudyFocus, string> = { listening: 'Listening', reading: 'Reading', both: 'Listening et Reading' };

/**
 * Patch pour enregistrer le résultat officiel d'un examen passé : il est ajouté à l'historique,
 * devient le nouveau score de référence, et la date passée est retirée (prochaine date à définir).
 */
export function officialResultPatch(p: Profile, r: { date: string; total: number; listening?: number; reading?: number }, now = Date.now()): ProfilePatch {
  const entry: OfficialResult = { date: r.date, total: r.total, listening: r.listening, reading: r.reading, recordedAt: now };
  return {
    results: [...(p.results ?? []).filter((x) => x.date !== r.date), entry].sort((a, b) => a.date.localeCompare(b.date)),
    baseScore: r.total,
    listeningPrev: r.listening ?? null,
    readingPrev: r.reading ?? null,
    examDate: p.examDate === r.date ? null : undefined,
  };
}
