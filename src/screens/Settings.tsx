import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useProfile } from '../lib/hooks';
import { saveProfile } from '../lib/sessions';
import { speech, type VoiceInfo } from '../lib/audio';
import { exportData, importData, inspectBackup, localSummary, downloadText, resetAll, resetProgress, type BackupSummary } from '../lib/backup';
import { examStatus, upcomingExamDate } from '../lib/profile';
import { DateField, FocusField, MinutesField, ScoreField, SectionScores, TargetField } from '../components/ProfileForms';
import { buildReminderIcs } from '../lib/ics';
import { notificationsSupported, requestNotifications, scheduleReminder } from '../lib/notify';
import { importPack, removePack, getBank } from '../lib/bank';
import { db } from '../lib/db';
import { addDays, dayKey, formatDayFr } from '../lib/dates';
import { navigate } from '../lib/router';
import type { Speaker } from '../lib/types';
import { Button, Card, Chip, Header, Notice, Page, SectionTitle, Sheet, Toggle } from '../components/ui';

export function applyTheme(t: 'system' | 'light' | 'dark') {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  try {
    if (t === 'system') localStorage.removeItem('theme');
    else localStorage.setItem('theme', t);
  } catch { /* stockage indisponible */ }
}

const SPEAKERS: [Speaker, string][] = [['W', 'Femme'], ['M', 'Homme'], ['W2', 'Femme 2'], ['M2', 'Homme 2'], ['N', 'Narrateur']];

export function Settings() {
  const profile = useProfile();
  const packs = useLiveQuery(() => db.packs.toArray(), []) ?? [];
  const [theme, setTheme] = useState<'system' | 'light' | 'dark'>(() => { try { return (localStorage.getItem('theme') as 'light' | 'dark') ?? 'system'; } catch { return 'system'; } });
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [packErrors, setPackErrors] = useState<string[]>([]);
  const backupRef = useRef<HTMLInputElement>(null);
  const packRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<{ text: string; summary: BackupSummary; local: Awaited<ReturnType<typeof localSummary>> } | null>(null);
  const [danger, setDanger] = useState<'progress' | 'all' | null>(null);

  useEffect(() => { speech.init().then(() => setVoices(speech.info())); }, []);
  if (!profile) return null;
  const input = 'w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-[15px]';
  const offline = voices.some((v) => v.local);

  const readFile = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(f); });

  return (
    <>
      <Header title="Réglages" onBack={() => navigate('/')} />
      <Page>
        {msg && <Notice tone={msg.tone} className="mb-3">{msg.text}</Notice>}
        <SectionTitle>Apparence</SectionTitle>
        <div className="flex gap-2">{(['system', 'light', 'dark'] as const).map((t) => <Chip key={t} active={theme === t} onClick={() => { setTheme(t); applyTheme(t); }}>{{ system: 'Automatique', light: 'Clair', dark: 'Sombre' }[t]}</Chip>)}</div>

        <SectionTitle>Mon profil</SectionTitle>
        <Card className="space-y-5" key={profile.createdAt}>
          <label className="block text-sm font-medium">Prénom ou pseudo
            <input className={`${input} mt-1`} maxLength={40} placeholder="facultatif" defaultValue={profile.name ?? ''} onBlur={(e) => saveProfile({ name: e.target.value.trim() || null })} />
          </label>
          <div>
            <ScoreField label="Dernier score TOEIC officiel" value={profile.baseScore} onChange={(v) => saveProfile({ baseScore: v ?? null, ...(v === undefined ? { listeningPrev: null, readingPrev: null } : {}) })} />
            {profile.baseScore !== undefined && <div className="mt-3"><SectionScores listening={profile.listeningPrev} reading={profile.readingPrev} onChange={(l, r) => saveProfile({ listeningPrev: l ?? null, readingPrev: r ?? null })} /></div>}
          </div>
          <div>
            <p className="m-0 mb-2 font-medium">Score objectif</p>
            <TargetField value={profile.targetMin} base={profile.baseScore} onChange={(v) => saveProfile({ targetMin: v ?? null })} />
          </div>
          <div>
            <DateField value={upcomingExamDate(profile)} onChange={(v) => saveProfile({ examDate: v ?? null })} />
            {examStatus(profile).kind === 'past' && <p className="mb-0 mt-2 text-sm text-muted">Ton examen du {formatDayFr(profile.examDate!)} est passé : indique ton résultat depuis l'accueil ou choisis une nouvelle date.</p>}
          </div>
          <div>
            <p className="m-0 mb-2 font-medium">Temps de révision par jour (semaine)</p>
            <MinutesField value={profile.dailyMinutes} onChange={(v) => saveProfile({ dailyMinutes: v })} />
            <p className="mb-0 mt-1 text-xs text-muted">Le temps du week-end se règle dans le planning ({profile.weekendMinutes} min actuellement).</p>
          </div>
          <div>
            <p className="m-0 mb-2 font-medium">Priorité</p>
            <FocusField value={profile.focus} onChange={(v) => saveProfile({ focus: v ?? null })} />
          </div>
          <label className="block text-sm font-medium">Objectif de questions par jour<input type="number" min={5} max={300} className={`${input} mt-1`} value={profile.dailyGoalQuestions} onChange={(e) => saveProfile({ dailyGoalQuestions: Number(e.target.value) || 20 })} /></label>
          {profile.results?.length ? (
            <div>
              <p className="m-0 mb-1 font-medium">Mes résultats officiels déclarés</p>
              <ul className="m-0 list-none space-y-1 p-0 text-sm">{[...profile.results].reverse().map((r) => <li key={r.date}>{formatDayFr(r.date, false)} {r.date.slice(0, 4)} : <b>{r.total}</b>{r.listening !== undefined && r.reading !== undefined ? ` (L ${r.listening} · R ${r.reading})` : ''}</li>)}</ul>
            </div>
          ) : null}
        </Card>

        <SectionTitle>Audio</SectionTitle>
        <Card className="space-y-3">
          {!speech.supported && <Notice tone="bad">Ce navigateur ne propose pas la synthèse vocale. Utilise Chrome (Android) ou Safari (iPhone).</Notice>}
          {speech.supported && (
            <>
              <p className="m-0 text-sm">{voices.length} voix anglaise(s) détectée(s){voices.length ? ` · ${voices.filter((v) => v.local).length} utilisable(s) hors ligne` : ''}.</p>
              {!voices.length && <Notice tone="warn">Aucune voix anglaise trouvée. Sur Android : Paramètres › Synthèse vocale › installer les données « English ». Sur iPhone : Réglages › Accessibilité › Contenu énoncé › Voix › English.</Notice>}
              {voices.length > 0 && !offline && <Notice tone="warn">Tes voix anglaises semblent nécessiter Internet : le Listening ne fonctionnera pas hors ligne. Installe une voix anglaise hors ligne dans les réglages de synthèse vocale du téléphone.</Notice>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="soft" onClick={() => speech.speakLines([{ s: 'W', t: 'Hello! This is the first voice.' }, { s: 'M', t: 'And this is the second voice.' }, { s: 'W2', t: 'This is a third speaker.' }, { s: 'M2', t: 'And a fourth one. Good luck with your exam.' }]).then((r) => setMsg(r === 'done' ? { tone: 'ok', text: 'Test terminé : tu dois avoir entendu 4 phrases.' + (speech.bad.size ? ` ${speech.bad.size} voix défaillante(s) ont été remplacées automatiquement.` : '') } : r === 'error' ? { tone: 'bad', text: "La lecture a échoué. Active « Une seule voix » ci-dessous, ou installe une voix anglaise hors ligne." } : null))}>Tester les voix</Button>
                <Button size="sm" variant="ghost" onClick={() => speech.cancel()}>Stop</Button>
              </div>
              <Toggle checked={!!profile.singleVoice} onChange={(v) => { saveProfile({ singleVoice: v }); speech.singleVoice = v; speech.bad.clear(); }} label="Une seule voix pour tous les personnages" desc="À activer si tu n'entends que le premier personnage : plus fiable, les personnages sont distingués par la hauteur de voix." />
              <div>
                <p className="m-0 mb-1.5 text-sm font-medium">Vitesse par défaut à l'entraînement</p>
                <div className="flex gap-2">{[1, 0.8].map((r) => <Chip key={r} active={profile.rate === r} onClick={() => saveProfile({ rate: r })}>{r === 1 ? 'Normale (1×)' : 'Ralentie (0,8×)'}</Chip>)}</div>
                <p className="mb-0 mt-1 text-xs text-muted">En mode examen, la vitesse est toujours normale.</p>
              </div>
              {voices.length > 1 && (
                <details>
                  <summary className="cursor-pointer text-sm font-semibold">Choisir les voix par interlocuteur</summary>
                  <div className="mt-2 space-y-2">
                    {SPEAKERS.map(([s, l]) => (
                      <label key={s} className="flex items-center justify-between gap-2 text-sm">
                        {l}
                        <select className="max-w-[65%] rounded-lg border border-line bg-surface-2 px-2 py-1.5" value={profile.voicePrefs?.[s] ?? ''} onChange={(e) => { const vp = { ...(profile.voicePrefs ?? {}), [s]: e.target.value || undefined }; saveProfile({ voicePrefs: vp }); speech.prefs = vp; }}>
                          <option value="">Automatique</option>
                          {voices.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.lang}{v.local ? ', hors ligne' : ''})</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                </details>
              )}
              <p className="m-0 text-xs text-muted">Aucun enregistrement audio n'est fourni : l'audio est généré par la synthèse vocale de ton appareil. Des fichiers audio locaux peuvent être ajoutés (champ « audioFile » des questions, voir README).</p>
            </>
          )}
        </Card>

        <SectionTitle>Rappel quotidien</SectionTitle>
        <Card className="space-y-3">
          <label className="block text-sm font-medium">Heure du rappel<input type="time" className={input} value={profile.reminderTime ?? '19:00'} onChange={(e) => { saveProfile({ reminderTime: e.target.value }); scheduleReminder(e.target.value); }} /></label>
          <Button block variant="soft" onClick={() => { const exam = upcomingExamDate(profile); downloadText('toeic-rappels.ics', buildReminderIcs({ startDay: dayKey(), endDay: exam ? addDays(exam, -1) : addDays(dayKey(), 60), time: profile.reminderTime ?? '19:00', examDay: exam }), 'text/calendar'); }}>Ajouter les rappels à mon agenda (.ics)</Button>
          <p className="m-0 text-xs text-muted">Méthode la plus fiable : ouvre le fichier téléchargé, ton agenda crée un rappel chaque jour {upcomingExamDate(profile) ? "jusqu'à la veille de l'examen" : 'pendant 60 jours'}.</p>
          {notificationsSupported() ? (
            <Button block variant="ghost" onClick={async () => { const p = await requestNotifications(); if (p === 'granted') { scheduleReminder(profile.reminderTime ?? '19:00'); setMsg({ tone: 'ok', text: 'Notifications activées.' }); } else setMsg({ tone: 'bad', text: 'Notifications refusées par le navigateur.' }); }}>Activer aussi les notifications</Button>
          ) : <p className="m-0 text-xs text-muted">Notifications non disponibles ici (sur iPhone, il faut d'abord installer l'app sur l'écran d'accueil).</p>}
          <p className="m-0 text-xs text-muted">Sans serveur, une notification ne peut partir que si l'application est ouverte ou en arrière-plan récent : utilise le fichier .ics pour un rappel garanti.</p>
        </Card>

        <SectionTitle>Mes données</SectionTitle>
        <Card className="space-y-2">
          <p className="m-0 text-sm text-muted">Ta progression est enregistrée uniquement sur cet appareil, dans ce navigateur : personne d'autre n'y a accès, et elle n'est pas synchronisée entre appareils. Exporte-la régulièrement (ou pour changer de téléphone).</p>
          <Button block onClick={async () => downloadText(`toeic-sauvegarde-${dayKey()}.json`, await exportData())}>Exporter mes données (JSON)</Button>
          <Button block variant="soft" onClick={() => backupRef.current?.click()}>Importer une sauvegarde</Button>
          <input ref={backupRef} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            const text = await readFile(f);
            const r = inspectBackup(text);
            if (!r.ok) return setMsg({ tone: 'bad', text: r.message });
            setPendingImport({ text, summary: r.summary, local: await localSummary() });
          }} />
        </Card>

        <SectionTitle>Banque de questions</SectionTitle>
        <Card className="space-y-2">
          <p className="m-0 text-sm">{getBank().questions.size} questions chargées.</p>
          <Button block variant="soft" onClick={() => packRef.current?.click()}>Importer un pack de questions (JSON)</Button>
          <input ref={packRef} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            let raw: unknown;
            try { raw = JSON.parse(await readFile(f)); } catch { setPackErrors(['JSON invalide.']); return; }
            const r = await importPack(f.name, raw);
            setPackErrors(r.errors);
            if (r.ok) setMsg({ tone: 'ok', text: `${r.count} question(s) ajoutée(s) à la réserve d'entraînement.` });
          }} />
          {packErrors.length > 0 && <Notice tone="bad"><p className="m-0 font-semibold">Pack refusé :</p><ul className="m-0 list-disc pl-4">{packErrors.map((e) => <li key={e}>{e}</li>)}</ul></Notice>}
          {packs.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate">{p.name} ({p.count} q.)</span>
              <Button size="sm" variant="danger" onClick={() => confirm(`Retirer le pack « ${p.name} » ?`) && removePack(p.id)}>Retirer</Button>
            </div>
          ))}
          <p className="m-0 text-xs text-muted">Format décrit dans le README. Chaque pack est validé (réponses, identifiants, groupes, explications) avant import.</p>
        </Card>

        <SectionTitle>Zone sensible</SectionTitle>
        <Card className="space-y-2">
          <Button block variant="danger" onClick={() => setDanger('progress')}>Réinitialiser ma progression</Button>
          <p className="m-0 text-xs text-muted">Efface réponses, sessions, erreurs, statistiques et progression des flashcards. Garde ton profil, tes réglages et tes flashcards personnelles.</p>
          <Button block variant="danger" onClick={() => setDanger('all')}>Réinitialiser entièrement mon profil</Button>
          <p className="m-0 text-xs text-muted">Efface toutes les données de cet appareil et relance la configuration initiale.</p>
        </Card>

        <SectionTitle>À propos</SectionTitle>
        <Card className="space-y-2 text-sm text-muted">
          <p className="m-0">TOEIC Sprint — outil d'entraînement indépendant, gratuit, sans compte, fonctionnant hors ligne. Questions, dialogues, documents et illustrations sont originaux ; aucun contenu officiel n'est reproduit.</p>
          <p className="m-0">TOEIC est une marque déposée d'ETS. Cette application n'est ni affiliée à ETS, ni approuvée par ETS. Les estimations de score sont indicatives et ne remplacent pas un score officiel.</p>
          <p className="m-0">Confidentialité : aucune donnée n'est envoyée à un serveur. Tout reste dans le stockage local de ton navigateur.</p>
        </Card>
      </Page>

      <Sheet open={!!pendingImport} onClose={() => setPendingImport(null)} title="Importer cette sauvegarde ?">
        {pendingImport && <ImportConfirm p={pendingImport} onCancel={() => setPendingImport(null)} onDone={(text) => { setPendingImport(null); setMsg({ tone: 'ok', text }); }} />}
      </Sheet>
      <Sheet open={!!danger} onClose={() => setDanger(null)} title={danger === 'all' ? 'Réinitialiser entièrement le profil ?' : 'Réinitialiser la progression ?'}>
        {danger && <DangerConfirm kind={danger} onCancel={() => setDanger(null)} />}
      </Sheet>
    </>
  );
}

function ImportConfirm({ p, onCancel, onDone }: { p: { text: string; summary: BackupSummary; local: { attempts: number; sessions: number; onboarded: boolean } }; onCancel: () => void; onDone: (msg: string) => void }) {
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasLocal = p.local.attempts > 0 || p.local.sessions > 0;
  const s = p.summary;
  return (
    <div className="space-y-3 text-sm">
      <Card className="!p-3">
        <p className="m-0 font-semibold">Sauvegarde{s.profileName ? ` de ${s.profileName}` : ''}</p>
        <p className="m-0 text-muted">{s.exportedAt ? `Exportée le ${new Date(s.exportedAt).toLocaleDateString('fr-FR')} · ` : ''}{s.attempts} réponses · {s.sessions} sessions · {s.errors} erreurs suivies</p>
      </Card>
      {hasLocal
        ? <Notice tone="warn">Cet appareil contient déjà {p.local.attempts} réponses et {p.local.sessions} sessions. Elles seront <b>remplacées</b>. Une copie de sécurité de tes données actuelles sera téléchargée juste avant.</Notice>
        : <Notice>Aucune progression sur cet appareil : rien ne sera perdu.</Notice>}
      {hasLocal && (
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5 h-5 w-5" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>Je comprends que mes données actuelles seront remplacées.</span>
        </label>
      )}
      <Button block disabled={busy || (hasLocal && !ack)} onClick={async () => {
        setBusy(true);
        if (hasLocal) downloadText(`toeic-copie-avant-import-${dayKey()}.json`, await exportData());
        const r = await importData(p.text);
        setBusy(false);
        onDone(r.message);
      }}>Importer</Button>
      <Button block variant="ghost" onClick={onCancel}>Annuler</Button>
    </div>
  );
}

const CONFIRM_WORD = 'EFFACER';

function DangerConfirm({ kind, onCancel }: { kind: 'progress' | 'all'; onCancel: () => void }) {
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-3 text-sm">
      <Notice tone="bad">{kind === 'all' ? 'Toutes les données de cet appareil (profil, progression, réglages, packs) seront supprimées définitivement.' : 'Réponses, sessions, erreurs, statistiques et progression des flashcards seront supprimées définitivement. Ton profil et tes réglages sont conservés.'}</Notice>
      <Button block variant="soft" onClick={async () => downloadText(`toeic-sauvegarde-${dayKey()}.json`, await exportData())}>Exporter d'abord une sauvegarde</Button>
      <label className="block font-medium">Pour confirmer, écris {CONFIRM_WORD}
        <input className="mt-1 w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-[15px]" autoCapitalize="characters" value={word} onChange={(e) => setWord(e.target.value)} />
      </label>
      <Button block variant="danger" disabled={busy || word.trim().toUpperCase() !== CONFIRM_WORD} onClick={async () => {
        setBusy(true);
        if (kind === 'all') await resetAll(); else await resetProgress();
        location.hash = '/';
        location.reload();
      }}>{kind === 'all' ? 'Tout effacer' : 'Effacer ma progression'}</Button>
      <Button block variant="ghost" onClick={onCancel}>Annuler</Button>
    </div>
  );
}
