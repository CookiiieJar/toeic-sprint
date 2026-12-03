/**
 * PLANNING ADAPTATIF — généré à partir du profil de chaque utilisateur.
 *
 * Entrées : date du prochain examen (facultative), score déclaré et objectif (facultatifs),
 * temps disponible (semaine / week-end), sessions réellement faites, parties faibles observées
 * (moteur de maîtrise) et priorité déclarée (Listening / Reading).
 *
 * Deux modes :
 * - « examen » : de aujourd'hui au jour J, en phases proportionnelles à l'horizon
 *   (fondations → simulation → consolidation → veille → jour J). Les examens blancs sont répartis
 *   dans la phase de simulation selon le temps disponible : complet (≥ 110 min), une section
 *   (≥ 45 min), sinon mini-examen.
 * - « libre » : pas de date (ou date passée) → programme glissant de 7 jours, même logique sans échéance.
 *
 * Le planning recommande ; il ne promet aucun score. Les sessions libres restent toujours possibles.
 */
import type { DayLog, Part, Profile, Session } from './types';
import { addDays, dayKey, diffDays, isWeekend } from './dates';
import { studied } from './stats';
import { scoreGap, upcomingExamDate } from './profile';
import { LISTENING_PARTS, READING_PARTS } from './labels';

export type TaskKind = 'diagnostic' | 'daily' | 'intensive' | 'errors' | 'flashcards' | 'grammar' | 'exam-full' | 'exam-section' | 'mini-exam' | 'checklist';

export interface PlanTask {
  id: string;
  kind: TaskKind;
  label: string;
  detail?: string;
  minutes: number;
  parts?: Part[];
  scope?: 'listening' | 'reading' | 'mixed' | 'weak';
  hard?: boolean;
  size?: number;
  timed?: boolean;
  done: boolean;
}

export type PhaseKey = 'fondations' | 'simulation' | 'consolidation' | 'veille' | 'jour-j' | 'libre';

export interface PlanDay {
  day: string;
  /** jours avant l'examen (null en mode libre) */
  j: number | null;
  phaseKey: PhaseKey;
  phase: string;
  focus: string;
  tasks: PlanTask[];
  isToday: boolean;
  isPast: boolean;
  studied: boolean;
  budget: number;
  note?: string;
}

export const PHASE_INFO: Record<PhaseKey, { name: string; focus: string }> = {
  fondations: { name: 'Fondations', focus: 'Travail régulier sur tes points faibles, grammaire, vocabulaire et erreurs à revoir.' },
  simulation: { name: 'Vitesse & examens blancs', focus: "Conditions réelles, gestion du temps en Reading, analyse systématique des erreurs." },
  consolidation: { name: 'Consolidation', focus: 'Difficultés persistantes et dernières vérifications, sans nouvelle notion lourde.' },
  veille: { name: 'Veille de l’examen', focus: 'Révisions légères : flashcards, erreurs récurrentes, exercices courts.' },
  'jour-j': { name: 'Jour J', focus: 'Checklist, gestion du temps, confiance. Aucun entraînement épuisant.' },
  libre: { name: 'Programme de la semaine', focus: 'Sans date d’examen : un rythme régulier qui cible tes points faibles. Ajoute une date pour un planning jusqu’au jour J.' },
};

/** Ordre d'affichage des phases */
export const PHASE_ORDER: PhaseKey[] = ['libre', 'fondations', 'simulation', 'consolidation', 'veille', 'jour-j'];

export interface PlanInput {
  profile: Profile;
  sessions: Session[];
  logs: DayLog[];
  weakParts: Part[];
  /** nombre d'examens blancs complets disponibles dans la banque */
  examCount?: number;
  today?: string;
  /** nombre maximal de jours générés (affichage) */
  maxDays?: number;
}

type T = Omit<PlanTask, 'id' | 'done'>;
const t = (kind: TaskKind, minutes: number, label: string, extra: Partial<T> = {}): T => ({ kind, minutes, label, ...extra });

const sessionDay = (s: Session) => dayKey(s.finishedAt ?? s.updatedAt);

function isDone(task: T, day: string, done: Session[], log: DayLog | undefined): boolean {
  const ofDay = done.filter((s) => sessionDay(s) === day);
  switch (task.kind) {
    case 'diagnostic':
      return ofDay.some((s) => s.type === 'diagnostic');
    case 'daily':
      return ofDay.some((s) => s.type === 'daily' || s.type === 'part');
    case 'intensive': {
      const sec = ofDay.filter((s) => s.type === 'intensive').reduce((a, s) => a + s.elapsedSec, 0);
      return sec >= task.minutes * 60 * 0.6;
    }
    case 'errors':
      return ofDay.some((s) => s.type === 'errors');
    case 'grammar':
      return ofDay.some((s) => s.type === 'grammar');
    case 'flashcards':
      return (log?.cards ?? 0) >= Math.max(10, task.minutes * 1.5);
    case 'exam-full':
      return ofDay.some((s) => s.type === 'exam' && s.examKind === 'full');
    case 'exam-section':
      return ofDay.some((s) => s.type === 'exam' && (s.examKind === task.scope || s.examKind === 'full'));
    case 'mini-exam':
      return ofDay.some((s) => s.type === 'exam' && s.examKind === 'mini');
    case 'checklist':
      return false;
  }
}

/** Phase d'un jour selon le nombre de jours restants et l'horizon total */
export function phaseFor(j: number, horizon: number): PhaseKey {
  if (j <= 0) return 'jour-j';
  if (j === 1) return 'veille';
  if (j <= Math.min(4, Math.max(2, Math.floor(horizon / 3)))) return 'consolidation';
  // la simulation occupe ~35 % de l'horizon, entre 5 et 28 jours
  const simLen = Math.max(5, Math.min(28, Math.round(horizon * 0.35)));
  if (j <= 4 + simLen || horizon <= 10) return 'simulation';
  return 'fondations';
}

/** Parties à travailler en priorité : faiblesses observées, sinon la priorité déclarée */
function targetParts(weakParts: Part[], focus: Profile['focus']): { parts?: Part[]; scope: 'listening' | 'reading' | 'mixed' } {
  if (weakParts.length) return { parts: weakParts, scope: 'mixed' };
  if (focus === 'listening') return { parts: LISTENING_PARTS, scope: 'listening' };
  if (focus === 'reading') return { parts: READING_PARTS, scope: 'reading' };
  return { scope: 'mixed' };
}

/**
 * Tâches d'une journée ordinaire pour un budget donné (minutes).
 * Erreurs dues et flashcards toujours présentes quand le temps le permet ; le reste va à la séance principale.
 */
function regularDay(budget: number, phase: PhaseKey, k: number, ctx: { weakParts: Part[]; focus: Profile['focus']; grammarHeavy: boolean }): T[] {
  const out: T[] = [];
  const { parts, scope } = targetParts(ctx.weakParts, ctx.focus);
  const label = ctx.weakParts.length ? 'tes parties faibles' : scope === 'listening' ? 'Listening' : scope === 'reading' ? 'Reading' : 'mixte';
  const errors = budget >= 15 ? Math.min(15, Math.max(5, Math.round((budget * 0.2) / 5) * 5)) : 0;
  // la séance principale garde toujours au moins la moitié du temps
  const cards = budget >= 30 ? (phase === 'fondations' || phase === 'libre' ? 10 : 5) : budget >= 20 || k % 2 === 0 ? 5 : 0;
  const grammarDay = (phase === 'fondations' || phase === 'libre') && budget >= 25 && (ctx.grammarHeavy ? k % 3 === 1 : k % 7 === 2);
  const grammar = grammarDay ? (budget >= 45 ? 15 : 10) : 0;
  let main = Math.max(5, budget - errors - cards - grammar);
  if (errors) out.push(t('errors', errors, 'Erreurs à revoir (répétition espacée)'));
  if (grammar) out.push(t('grammar', grammar, 'Fiche de grammaire + mini-quiz'));
  if (phase === 'simulation' && budget >= 30 && k % 2 === 1 && (scope !== 'listening')) {
    out.push(t('intensive', Math.max(30, main), 'Reading chronométré (Parts 5 et 7)', { parts: [5, 7], timed: true }));
    main = 0;
  } else if (main >= 30) {
    const hard = phase === 'consolidation';
    out.push(t('intensive', main, hard ? 'Session difficile sur les points faibles' : `Session ciblée — ${label}`, { scope: 'weak', parts, hard }));
  } else {
    out.push(t('daily', main, `Révision du jour — ${label}`, { scope: 'weak', parts }));
  }
  if (cards) out.push(t('flashcards', cards, 'Flashcards'));
  return out;
}

/**
 * Examen blanc adapté au temps disponible ce jour-là : complet (≥ 110 min), une section
 * (Listening ≈ 45 min dès 45 min ; Reading 75 min dès 60 min), sinon mini-examen.
 * Les sections alternent, en commençant par la priorité déclarée.
 */
function mockFor(budget: number, n: number, focus: Profile['focus'], examsLeft: number): T {
  if (examsLeft >= 1 && budget >= 110) return t('exam-full', 120, 'Examen blanc complet (conditions réelles)');
  if (examsLeft > 0 && budget >= 45) {
    const order: ('listening' | 'reading')[] = focus === 'reading' ? ['reading', 'listening'] : ['listening', 'reading'];
    let sec = order[n % 2];
    if (sec === 'reading' && budget < 60) sec = 'listening';
    return sec === 'reading'
      ? t('exam-section', 75, 'Examen blanc — section Reading (75 min)', { scope: 'reading' })
      : t('exam-section', 45, 'Examen blanc — section Listening (~45 min)', { scope: 'listening' });
  }
  const size = budget >= 40 ? 50 : budget >= 25 ? 30 : 15;
  return t('mini-exam', Math.max(10, Math.round(size * 0.75)), `Mini-examen ${size} questions`, { size });
}

export function buildPlan({ profile, sessions, logs, weakParts, examCount = 1, today = dayKey(), maxDays = 120 }: PlanInput): PlanDay[] {
  const exam = upcomingExamDate(profile, today);
  const done = sessions.filter((s) => s.status === 'done');
  const diagDone = !!profile.diagnosticSessionId || done.some((s) => s.type === 'diagnostic');
  const fullDone = done.filter((s) => s.type === 'exam' && s.examKind === 'full').length;
  const sectionDone = done.filter((s) => s.type === 'exam' && (s.examKind === 'listening' || s.examKind === 'reading')).length;
  let examsLeft = Math.max(0, examCount - fullDone - Math.floor(sectionDone / 2));
  const logMap = new Map(logs.map((l) => [l.day, l]));
  const horizon = exam ? diffDays(today, exam) : 6;
  const length = Math.min(horizon, maxDays - 1);
  const gap = scoreGap(profile);
  const ctx = {
    weakParts,
    focus: profile.focus,
    // niveau encore fragile ou gros écart : plus de grammaire de base
    grammarHeavy: (profile.baseScore !== undefined && profile.baseScore < 650) || (gap !== undefined && gap >= 150) || profile.focus === 'reading',
  };

  // Jours d'examen blanc (mode examen) : répartis dans la phase de simulation, le dernier à J-2 au plus tard
  const mockDays = new Set<number>();
  if (exam) {
    const simDays: number[] = [];
    for (let j = Math.min(horizon, length); j >= 2; j--) if (phaseFor(j, horizon) === 'simulation') simDays.push(j);
    if (simDays.length) {
      const spacing = horizon <= 10 ? 3 : horizon <= 30 ? 4 : 5;
      const first = simDays[0];
      // le dernier examen blanc peut empiéter sur la consolidation, jamais après J-3 (J-2 en horizon très court)
      const last = horizon >= 6 ? 3 : 2;
      // le premier jour de la phase sert de transition quand la phase est assez longue
      for (let j = simDays.length > spacing ? first - 1 : first; j >= last; j -= spacing) mockDays.add(j);
    }
    // phase de fondations : un mini-examen par semaine pour mesurer la progression
    for (let j = horizon; j >= 2; j--) if (phaseFor(j, horizon) === 'fondations' && (horizon - j) % 7 === 5) mockDays.add(j);
  } else {
    mockDays.add(5); // mode libre : un examen (ou mini-examen) par semaine
  }

  const days: PlanDay[] = [];
  let mockN = 0;
  for (let i = 0; i <= length; i++) {
    const day = addDays(today, i);
    const j = exam ? diffDays(day, exam) : null;
    const phaseKey: PhaseKey = j === null ? 'libre' : phaseFor(j, horizon);
    const budget = isWeekend(day) ? profile.weekendMinutes : profile.dailyMinutes;
    const isToday = i === 0;
    let note: string | undefined;
    let tpl: T[];

    if (phaseKey === 'jour-j') tpl = [t('checklist', 5, 'Checklist du jour J')];
    else if (phaseKey === 'veille') {
      const light = Math.min(10, Math.max(5, Math.round(budget / 3 / 5) * 5));
      tpl = [t('flashcards', light, 'Flashcards (léger)'), t('errors', light, 'Erreurs récurrentes'), t('daily', light, 'Quelques exercices courts')];
    } else {
      const key = j ?? i;
      tpl = regularDay(budget, phaseKey, i, ctx);
      if (mockDays.has(key)) {
        const mock = phaseKey === 'fondations' ? mockFor(Math.min(budget, 40), mockN, profile.focus, 0) : mockFor(budget, mockN++, profile.focus, examsLeft);
        if (mock.kind === 'exam-full') examsLeft--;
        if (mock.kind === 'exam-section') examsLeft -= 0.5;
        // l'examen blanc remplace la séance principale, l'analyse des erreurs suit
        tpl = [mock, t('errors', budget >= mock.minutes + 15 ? 15 : 10, "Analyse des erreurs de l'examen")];
      }
    }

    // Diagnostic aujourd'hui s'il n'a pas été fait (il peut être interrompu et repris)
    if (isToday && !diagDone && phaseKey !== 'jour-j' && phaseKey !== 'veille') {
      tpl = [t('diagnostic', 40, 'Test diagnostic (50 questions)'), ...tpl.filter((x) => x.kind === 'flashcards')];
      note = budget < 40 ? 'Le diagnostic prend ~40 min : tu peux le faire en plusieurs fois, la session reprend où tu l’as laissée.' : 'Commence par le diagnostic : il identifie tes points faibles et adapte la suite du programme.';
    }

    if (isToday && !note) {
      const y = addDays(day, -1);
      if (logs.some((l) => l.day < today) && !studied(logMap.get(y)))
        note = "Hier n'a pas été travaillé : pas de rattrapage épuisant, le programme du jour reste prioritaire et les erreurs dues sont reprises automatiquement.";
    }

    const info = PHASE_INFO[phaseKey];
    const tasks: PlanTask[] = tpl.map((x, k) => ({ ...x, id: `${day}-${k}`, done: isDone(x, day, done, logMap.get(day)) }));
    days.push({ day, j, phaseKey, phase: info.name, focus: info.focus, tasks, isToday, isPast: false, studied: studied(logMap.get(day)), budget, note });
  }
  return days;
}

export function todayPlan(days: PlanDay[], today = dayKey()): PlanDay | undefined {
  return days.find((d) => d.day === today);
}

export interface PlanOverview {
  mode: 'exam' | 'free';
  daysLeft?: number;
  /** heures de révision prévues d'ici l'examen (mode examen) ou par semaine (mode libre) */
  hours: number;
  gap?: number;
  /** appréciation qualitative de l'objectif — jamais une prédiction */
  ambition?: 'atteint' | 'raisonnable' | 'ambitieux' | 'très ambitieux';
  messages: string[];
}

/**
 * Synthèse honnête du programme. L'appréciation de l'écart repose sur un repère interne
 * (points visés par heure de travail prévue) : un ordre de grandeur, pas une promesse.
 */
export function planOverview(profile: Profile, today = dayKey()): PlanOverview {
  const exam = upcomingExamDate(profile, today);
  const gap = scoreGap(profile);
  const messages: string[] = [];
  let hours: number;
  let daysLeft: number | undefined;
  if (exam) {
    daysLeft = diffDays(today, exam);
    let min = 0;
    for (let i = 0; i < daysLeft; i++) min += isWeekend(addDays(today, i)) ? profile.weekendMinutes : profile.dailyMinutes;
    hours = Math.round(min / 60);
  } else {
    hours = Math.round((profile.dailyMinutes * 5 + profile.weekendMinutes * 2) / 60);
  }
  let ambition: PlanOverview['ambition'];
  if (gap !== undefined) {
    if (gap <= 0) ambition = 'atteint';
    else if (exam) {
      const perHour = gap / Math.max(1, hours);
      ambition = perHour <= 2 ? 'raisonnable' : perHour <= 5 ? 'ambitieux' : 'très ambitieux';
    }
  }
  if (profile.baseScore === undefined) messages.push('Niveau de départ inconnu : le diagnostic (50 questions) sert de point de départ. Il ne donne pas de score officiel.');
  if (profile.targetMin === undefined) messages.push('Pas encore d’objectif : le programme vise une progression générale. Tu peux en définir un dans ton profil.');
  if (ambition === 'atteint') messages.push('Ton objectif est déjà atteint par ton dernier score officiel : le programme vise la régularité et une marge de sécurité.');
  if (ambition === 'très ambitieux') messages.push(`Écart de ${gap} points avec ≈ ${hours} h de travail prévues : c'est très ambitieux. Si possible, augmente le temps quotidien ou repousse la date ; sinon, concentre-toi sur les priorités affichées.`);
  else if (ambition === 'ambitieux') messages.push(`Écart de ${gap} points avec ≈ ${hours} h de travail prévues : ambitieux, la régularité compte plus que les longues sessions.`);
  else if (ambition === 'raisonnable') messages.push(`Écart de ${gap} points avec ≈ ${hours} h de travail prévues : un objectif cohérent avec ton temps disponible.`);
  if (exam && (daysLeft ?? 0) >= 10 && Math.max(profile.dailyMinutes, profile.weekendMinutes) < 45)
    messages.push('Avec moins de 45 min par jour, le planning propose des mini-examens. Si tu peux, garde 2 h un week-end pour un examen blanc complet (onglet Examens) : rien ne remplace les conditions réelles.');
  return { mode: exam ? 'exam' : 'free', daysLeft, hours, gap, ambition, messages };
}
