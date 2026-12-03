import { db, TABLES } from './db';
import { migrateProfile } from './profile';
import { seedCards } from './cards';

export const BACKUP_FORMAT = 'toeic-sprint-backup';
/** v2 : profil au format multi-utilisateur (les sauvegardes v1 restent importables, leur profil est migré) */
export const BACKUP_VERSION = 2;

export async function exportData(): Promise<string> {
  const data: Record<string, unknown[]> = {};
  for (const t of TABLES) data[t] = await db.table(t).toArray();
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), data }, null, 1);
}

export function downloadText(filename: string, text: string, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Clé primaire attendue par table : chaque ligne importée doit l'avoir avec le bon type */
const KEYS: Record<(typeof TABLES)[number], [string, 'string' | 'number' | 'auto']> = {
  profile: ['id', 'string'],
  sessions: ['id', 'string'],
  attempts: ['id', 'auto'],
  qstate: ['qid', 'string'],
  cards: ['id', 'string'],
  daylog: ['day', 'string'],
  concepts: ['key', 'string'],
  packs: ['id', 'string'],
  meta: ['key', 'string'],
};

export interface BackupSummary {
  version: number;
  exportedAt?: string;
  profileName?: string;
  examDate?: string;
  attempts: number;
  sessions: number;
  errors: number;
}

export type Inspection = { ok: true; summary: BackupSummary; data: Record<string, unknown[]> } | { ok: false; message: string };

/** Lit et valide une sauvegarde sans rien modifier. */
export function inspectBackup(text: string): Inspection {
  let parsed: { format?: unknown; version?: unknown; exportedAt?: unknown; data?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, message: "Fichier illisible : ce n'est pas un JSON valide." };
  }
  if (!parsed || typeof parsed !== 'object' || parsed.format !== BACKUP_FORMAT || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data))
    return { ok: false, message: "Ce fichier n'est pas une sauvegarde de cette application." };
  const version = typeof parsed.version === 'number' ? parsed.version : 1;
  if (version > BACKUP_VERSION) return { ok: false, message: 'Sauvegarde créée par une version plus récente de l’application : mets la page à jour puis réessaie.' };
  const raw = parsed.data as Record<string, unknown>;
  const data: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    const rows = raw[t];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) return { ok: false, message: `Données « ${t} » invalides.` };
    const [key, type] = KEYS[t];
    for (const r of rows) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, message: `Une ligne de « ${t} » est invalide.` };
      const v = (r as Record<string, unknown>)[key];
      if (type === 'auto' ? v !== undefined && typeof v !== 'number' : typeof v !== type) return { ok: false, message: `Une ligne de « ${t} » n'a pas d'identifiant valide.` };
    }
    data[t] = rows;
  }
  const profiles = data.profile ?? [];
  if (profiles.length > 1 || (profiles[0] && (profiles[0] as { id?: unknown }).id !== 'me')) return { ok: false, message: 'Profil invalide dans la sauvegarde.' };
  if (profiles[0]) data.profile = [migrateProfile(profiles[0])];
  const p = data.profile?.[0] as { name?: string; examDate?: string } | undefined;
  const errors = (data.qstate ?? []).filter((q) => (q as { err?: unknown }).err).length;
  return {
    ok: true,
    data,
    summary: { version, exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined, profileName: p?.name, examDate: p?.examDate, attempts: data.attempts?.length ?? 0, sessions: data.sessions?.length ?? 0, errors },
  };
}

/** Données présentes sur cet appareil (pour avertir avant un remplacement) */
export async function localSummary(): Promise<{ attempts: number; sessions: number; onboarded: boolean }> {
  const [attempts, sessions, p] = await Promise.all([db.attempts.count(), db.sessions.count(), db.profile.get('me')]);
  return { attempts, sessions, onboarded: !!p?.onboarded };
}

/** Remplace toutes les données par celles d'une sauvegarde valide (transaction unique : tout ou rien). */
export async function importData(text: string): Promise<{ ok: boolean; message: string }> {
  const r = inspectBackup(text);
  if (!r.ok) return r;
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear();
      const rows = r.data[t];
      if (rows?.length) await db.table(t).bulkPut(rows);
    }
  });
  await seedCards();
  return { ok: true, message: `Sauvegarde restaurée (${r.summary.attempts} réponses enregistrées).` };
}

/**
 * Réinitialise la progression (réponses, sessions, erreurs, journal, cartes) en gardant le profil,
 * les réglages et les packs de questions. Les flashcards personnelles sont conservées mais remises à zéro.
 */
export async function resetProgress() {
  await db.transaction('rw', [db.attempts, db.sessions, db.qstate, db.daylog, db.concepts, db.cards, db.profile], async () => {
    await Promise.all([db.attempts.clear(), db.sessions.clear(), db.qstate.clear(), db.daylog.clear(), db.concepts.clear()]);
    const cards = await db.cards.toArray();
    const now = Date.now();
    const own = cards.filter((c) => c.id.startsWith('m-') || c.id.startsWith('w-') || c.id.startsWith('r-'));
    await db.cards.clear();
    await db.cards.bulkPut(own.map((c) => ({ ...c, srs: { ease: 2.5, interval: 0, reps: 0, due: now, lapses: 0 }, createdAt: now })));
    const p = await db.profile.get('me');
    if (p) {
      const rest = { ...p };
      delete rest.diagnosticSessionId;
      await db.profile.put(rest);
    }
  });
  await seedCards();
  clearLocalPrefs(false);
}

/** Efface tout (profil compris) : l'application repart sur l'onboarding. */
export async function resetAll() {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) await db.table(t).clear();
  });
  clearLocalPrefs(true);
}

function clearLocalPrefs(all: boolean) {
  try {
    localStorage.removeItem('examday');
    if (all) localStorage.removeItem('theme');
  } catch { /* stockage indisponible */ }
}
