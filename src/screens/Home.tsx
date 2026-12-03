import { examPools } from '../lib/bankCore';
import { useMemo, useState } from 'react';
import { useAttempts, useLogs, useProfile, useSessions, useStates, run } from '../lib/hooks';
import { accOf, dailySeries, masteredCount, recent, sections, streak } from '../lib/stats';
import { computeMastery, firstExposures, priorities, readingPace, targetsFor, weakParts } from '../lib/mastery';
import { buildPlan, planOverview, todayPlan, type PlanTask } from '../lib/plan';
import { dayKey, formatDayFr, formatDuration } from '../lib/dates';
import { examStatus, greeting, officialResultPatch, scoreGap } from '../lib/profile';
import { saveProfile } from '../lib/sessions';
import { OfficialResultForm } from '../components/ProfileForms';
import { getBank } from '../lib/bank';
import { estimateFromRates, requiredRates } from '../lib/scoring';
import { encouragement } from '../lib/badges';
import { navigate } from '../lib/router';
import { nextExamPool, startDaily, startDiagnostic, startErrors, startExam, startFocus, startIntensive, startMiniExam } from '../lib/start';
import type { Attempt, Part, Session } from '../lib/types';
import { Button, Card, Icon, Notice, Page, Pct, Progress, SectionTitle, Sheet, Stat, cx } from '../components/ui';
import { LineChart } from '../components/Charts';

export const DURATIONS = [
  { m: 5, label: 'Révision éclair' },
  { m: 10, label: 'Révision rapide' },
  { m: 20, label: 'Routine quotidienne' },
  { m: 30, label: 'Entraînement court' },
  { m: 45, label: 'Séance ciblée' },
];

export function weakPartsOf(attempts: Attempt[]): Part[] {
  return weakParts(computeMastery(getBank(), attempts));
}

export async function launchTask(t: PlanTask) {
  switch (t.kind) {
    case 'diagnostic': return startDiagnostic();
    case 'daily': return startDaily(t.minutes, t.parts);
    case 'intensive':
      return startIntensive({ minutes: t.minutes, scope: t.scope === 'listening' || t.scope === 'reading' ? t.scope : 'mixed', parts: t.parts ?? [], hard: !!t.hard, feedback: !t.timed, timer: true, breaks: t.minutes >= 60 });
    case 'errors': return startErrors('due').catch(() => startErrors('all'));
    case 'flashcards': return navigate('/flashcards');
    case 'grammar': return navigate('/grammar');
    case 'exam-full': return startExam('full', await nextExamPool('full'));
    case 'exam-section': { const k = t.scope === 'reading' ? 'reading' : 'listening'; return startExam(k, await nextExamPool(k)); }
    case 'mini-exam': return startMiniExam(t.size ?? 30);
    case 'checklist': return navigate('/exam-day');
  }
}

export function Home() {
  const profile = useProfile();
  const attempts = useAttempts();
  const states = useStates();
  const sessions = useSessions();
  const logs = useLogs();
  const [pick, setPick] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const today = dayKey();

  const data = useMemo(() => {
    const bank = getBank();
    const mastery = computeMastery(bank, attempts, { target: profile ? targetsFor(profile.targetMin) : undefined });
    const weak = priorities(mastery, 3);
    const wp = weakParts(mastery);
    const pace = readingPace(bank, attempts);
    const plan = profile ? buildPlan({ profile, sessions, logs, weakParts: wp, examCount: examPools(bank).length }) : [];
    const tp = todayPlan(plan, today);
    const todayLog = logs.find((l) => l.day === today);
    const rec = accOf(recent(attempts, 50));
    // premières tentatives uniquement : refaire une question déjà corrigée gonflerait l'estimation
    const last = recent(firstExposures(attempts), 300);
    const sec = sections(last);
    const est = sec.listening.total >= 40 && sec.reading.total >= 40 ? estimateFromRates(sec.listening.rate, sec.reading.rate, 'practice') : null;
    const series = dailySeries(attempts).slice(-10).map((d) => ({ label: formatDayFr(d.day, false), l: d.listening, r: d.reading }));
    const overview = profile ? planOverview(profile, today) : null;
    return { weak, plan, tp, todayLog, rec, est, series, sec, pace, mastery, overview, err: masteredCount(states) };
  }, [attempts, states, sessions, logs, profile, today]);

  if (!profile) return null;
  const ex = examStatus(profile, today);
  const gap = scoreGap(profile);
  const fresh = attempts.length === 0;
  const resume = [...sessions].reverse().find((s: Session) => s.status === 'active' || s.status === 'paused');
  const req = profile.targetMin !== undefined ? requiredRates(profile.targetMin) : null;
  const tasks = data.tp?.tasks ?? [];
  const doneTasks = tasks.filter((t) => t.done).length;
  const nextTask = tasks.find((t) => !t.done && t.kind !== 'checklist');
  const suggested = nextTask?.kind === 'daily' ? nextTask.minutes : 20;

  return (
    <Page>
      <div className="safe-top flex items-center justify-between pt-2">
        <div>
          <p className="m-0 text-xs font-semibold uppercase tracking-wider text-muted">{formatDayFr(today)}</p>
          <h1 className="m-0 text-2xl font-extrabold">{greeting(profile)} 👋</h1>
        </div>
        <button onClick={() => navigate('/settings')} aria-label="Profil et réglages" className="grid h-11 w-11 place-items-center rounded-full bg-surface">
          <Icon name="settings" />
        </button>
      </div>

      {/* Échéance : compte à rebours seulement si une date à venir est définie */}
      <Card className="mt-4 overflow-hidden !bg-primary !text-primary-ink !border-0">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            {ex.kind === 'upcoming' && <><p className="m-0 text-sm opacity-90">Examen TOEIC dans</p><p className="m-0 text-5xl font-black tabular-nums">J-{ex.days}</p><p className="m-0 text-sm opacity-90">{formatDayFr(ex.date)} {ex.date.slice(0, 4)}</p></>}
            {ex.kind === 'today' && <><p className="m-0 text-sm opacity-90">C'est aujourd'hui !</p><p className="m-0 text-5xl font-black">Jour J</p></>}
            {ex.kind === 'past' && <><p className="m-0 text-sm opacity-90">Ton TOEIC du {formatDayFr(ex.date, false)} est passé</p><p className="m-0 text-2xl font-black">Et ensuite ?</p></>}
            {ex.kind === 'none' && <><p className="m-0 text-sm opacity-90">Pas encore de date d'examen</p><p className="m-0 text-2xl font-black">Révision libre</p><button className="mt-1 text-sm font-semibold underline" onClick={() => navigate('/settings')}>Ajouter une date</button></>}
          </div>
          <div className="shrink-0 text-right text-sm">
            <p className="m-0 opacity-90">Série</p>
            <p className="m-0 text-3xl font-black">🔥 {streak(logs)}</p>
            <p className="m-0 opacity-90">jour(s)</p>
          </div>
        </div>
        {ex.kind === 'today' && <Button variant="soft" className="mt-3" block onClick={() => navigate('/exam-day')}>Ma checklist du jour J</Button>}
        {ex.kind === 'past' && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="soft" onClick={() => setResultOpen(true)}>Indiquer mon résultat</Button>
            <Button variant="soft" onClick={() => navigate('/settings')}>Nouvelle date</Button>
          </div>
        )}
      </Card>

      {resume && (
        <Card className="mt-3 flex items-center gap-3 !border-primary">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-xs font-semibold text-primary">Session interrompue</p>
            <p className="m-0 truncate font-semibold">{resume.title}</p>
            <p className="m-0 text-xs text-muted">{Object.keys(resume.answers).length} réponses · {formatDuration(resume.elapsedSec)}</p>
          </div>
          <Button size="sm" onClick={() => navigate(`/session?id=${resume.id}`)}>Reprendre</Button>
        </Card>
      )}

      {!profile.diagnosticSessionId && (
        <Notice className="mt-3">
          <b>{profile.baseScore === undefined ? 'Niveau inconnu ? Commence par le diagnostic' : 'Commence par le diagnostic'}</b> (50 questions, ~40 min) : il identifie tes points faibles et adapte ton planning. Il ne donne pas de score officiel.
          <Button size="sm" className="mt-2" onClick={() => run(startDiagnostic)}>Lancer le diagnostic</Button>
        </Notice>
      )}

      {/* Actions principales */}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button size="lg" onClick={() => setPick(true)}>Commencer ma révision</Button>
        <Button size="lg" variant="soft" onClick={() => navigate('/intensive')}><Icon name="bolt" size={18} /> Session intensive</Button>
      </div>

      {/* Score */}
      <SectionTitle action={<button className="text-sm font-semibold text-primary" onClick={() => navigate('/settings')}>Modifier</button>}>Mon objectif</SectionTitle>
      <Card>
        {(profile.baseScore !== undefined || profile.targetMin !== undefined || data.est) && <ScoreScale base={profile.baseScore} min={profile.targetMin} ideal={profile.targetIdeal} est={data.est?.total} />}
        <div className="mt-1 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-surface-2 p-2"><div className="text-[11px] text-muted">Dernier score officiel</div><div className="text-lg font-bold">{profile.baseScore ?? '—'}</div>{profile.baseScore === undefined && <div className="text-[11px] text-muted">inconnu</div>}</div>
          <div className="rounded-xl bg-surface-2 p-2"><div className="text-[11px] text-muted">Objectif</div><div className="text-lg font-bold">{profile.targetMin ?? '—'}</div>{profile.targetMin === undefined && <div className="text-[11px] text-muted">à définir</div>}</div>
          <div className="rounded-xl bg-surface-2 p-2"><div className="text-[11px] text-muted">Écart</div><div className="text-lg font-bold">{gap === undefined ? '—' : gap > 0 ? `+${gap}` : '✓'}</div><div className="text-[11px] text-muted">{gap === undefined ? 'score ou objectif manquant' : gap > 0 ? 'points à gagner' : 'objectif atteint'}</div></div>
        </div>
        <p className="mb-0 mt-3 text-xs text-muted">
          {data.est
            ? <>Estimation <b>indicative et non officielle</b> d'après tes 300 dernières questions vues pour la première fois : <b>{data.est.total.low}–{data.est.total.high}</b>. Elle ne prédit pas ton score réel.</>
            : <>Pas encore d'estimation d'entraînement : il faut au moins 40 réponses en Listening et 40 en Reading.</>}
          {req && <>{' '}Repère pour {profile.targetMin} : ≈ {Math.round(req.listening * 100)} % en Listening et {Math.round(req.reading * 100)} % en Reading en conditions d'examen.</>}
        </p>
      </Card>

      {fresh && (
        <Card className="mt-3">
          <h2 className="m-0 text-base font-bold">Bienvenue !</h2>
          <p className="mb-0 mt-1 text-sm text-muted">Aucune session pour l'instant : tes statistiques, ton historique et tes points faibles apparaîtront ici dès tes premières réponses. Rien n'est simulé.</p>
        </Card>
      )}

      {/* Aujourd'hui */}
      {!fresh && <>
      <SectionTitle>Aujourd'hui</SectionTitle>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Questions traitées" value={data.todayLog?.questions ?? 0} sub={<Progress value={(data.todayLog?.questions ?? 0) / profile.dailyGoalQuestions} className="mt-1.5" label="Objectif de questions du jour" />} />
        <Stat label="Temps de révision" value={formatDuration(data.todayLog?.seconds ?? 0)} sub={`objectif ${data.tp?.budget ?? profile.dailyMinutes} min`} />
        <Stat label="Score moyen récent" value={<Pct v={data.rec.total ? data.rec.rate : null} />} sub={`${data.rec.total} dernières réponses`} />
        <Stat label="Erreurs à revoir" value={data.err.due} sub={`${data.err.mastered} maîtrisée(s) / ${data.err.errors}`} />
      </div>
      <p className="mt-2 text-sm">{encouragement(data.rec.total ? data.rec.rate : null, data.rec.total, profile.targetMin)}</p>
      {data.err.due > 0 && <Button block variant="soft" className="mt-2" onClick={() => run(() => startErrors('due'))}>Revoir mes {data.err.due} erreurs du jour</Button>}
      </>}

      {/* Programme du jour */}
      <SectionTitle action={<button className="text-sm font-semibold text-primary" onClick={() => navigate('/plan')}>Tout le planning</button>}>
        Programme du jour {tasks.length > 0 && <span className="text-sm font-normal text-muted">({doneTasks}/{tasks.length})</span>}
      </SectionTitle>
      {data.tp ? (
        <Card className="space-y-1">
          <p className="m-0 text-xs font-semibold text-primary">{data.tp.phase}</p>
          <p className="m-0 mb-2 text-sm text-muted">{data.tp.focus}</p>
          {data.tp.note && <Notice tone="warn" className="mb-2">{data.tp.note}</Notice>}
          {data.overview?.messages.map((m) => <p key={m} className="m-0 mb-2 rounded-lg bg-surface-2 p-2 text-xs text-muted">{m}</p>)}
          {tasks.map((t) => <TaskRow key={t.id} t={t} />)}
        </Card>
      ) : (
        <Card><p className="m-0 text-sm text-muted">Aucun programme pour aujourd'hui. Les sessions libres restent disponibles.</p></Card>
      )}

      {/* Priorités du moteur de maîtrise */}
      <SectionTitle>Mes priorités</SectionTitle>
      <Card>
        {data.weak.length ? (
          <>
            <ol className="space-y-2">
              {data.weak.map((w, i) => (
                <li key={w.key} className="flex items-center gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-bad-soft text-sm font-bold text-bad">{i + 1}</span>
                  <span className="min-w-0 flex-1 text-sm"><b>{w.label}</b><span className="block text-xs text-muted">maîtrise estimée {Math.round(w.mastery * 100)} % · {w.correct}/{w.attempts} réussies · ≈ +{w.potential.toFixed(1)} question(s) par examen{w.pace && w.pace > 1.3 ? ' · trop lent' : ''}</span></span>
                  <Button size="sm" variant="soft" onClick={() => run(() => startFocus([w.key], 15, w.label))}>Travailler</Button>
                </li>
              ))}
            </ol>
            <Button block className="mt-3" onClick={() => run(() => startFocus(data.weak.map((w) => w.key), 20))}>Session ciblée 20 min sur ces priorités</Button>
            <p className="mb-0 mt-2 text-xs text-muted">Classement = écart à ta cible × fréquence de ce type de question à l'examen. La difficulté des questions proposées s'ajuste compétence par compétence.</p>
          </>
        ) : (
          <p className="m-0 text-sm text-muted">Pas encore assez de données. Le diagnostic et tes premières sessions vont les révéler automatiquement.</p>
        )}
      </Card>
      {data.pace.projectedMin !== null && data.pace.projectedMin > 75 && (
        <Notice tone="warn" className="mt-2">
          <b>Rythme Reading :</b> à ta vitesse actuelle, les 100 questions prendraient ≈ {Math.round(data.pace.projectedMin)} min pour 75 autorisées. Chaque question non lue est perdue : fais des sessions Reading chronométrées (Session intensive › Reading, sans correction immédiate).
        </Notice>
      )}

      {/* Évolution */}
      <SectionTitle action={<button className="text-sm font-semibold text-primary" onClick={() => navigate('/stats')}>Statistiques</button>}>Évolution Listening / Reading</SectionTitle>
      <Card>
        {data.series.length >= 1 ? <LineChart data={data.series} target={req ? { l: req.listening, r: req.reading } : undefined} /> : <p className="m-0 text-sm text-muted">La courbe apparaîtra après ta première session.</p>}
        {data.series.length >= 1 && <p className="mt-2 text-xs text-muted">Précision quotidienne à l'entraînement (pas un score TOEIC).{req ? ` Pointillés : repères pour ${profile.targetMin}.` : ''}</p>}
      </Card>

      <Sheet open={pick} onClose={() => setPick(false)} title="Révision du jour">
        <p className="mb-3 text-sm text-muted">Sélection adaptative : erreurs dues, parties faibles, questions jamais vues, difficulté ajustée.</p>
        <div className="grid gap-2">
          {DURATIONS.map((d) => (
            <button key={d.m} onClick={() => { setPick(false); run(() => startDaily(d.m)); }} className={cx('flex items-center justify-between rounded-xl border-2 px-4 py-3 text-left', d.m === suggested ? 'border-primary bg-primary-soft' : 'border-line')}>
              <span><b>{d.m} min</b> <span className="text-sm text-muted">· {d.label}</span></span>
              {d.m === suggested && <span className="text-xs font-semibold text-primary">Recommandé</span>}
            </button>
          ))}
        </div>
      </Sheet>
      {ex.kind === 'past' && (
        <Sheet open={resultOpen} onClose={() => setResultOpen(false)} title="Mon résultat officiel">
          <OfficialResultForm date={ex.date} onCancel={() => setResultOpen(false)} onSave={async (r) => { await saveProfile(officialResultPatch(profile, { date: ex.date, ...r })); setResultOpen(false); }} />
        </Sheet>
      )}
    </Page>
  );
}

export function TaskRow({ t, disabled }: { t: PlanTask; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 text-xs', t.done ? 'border-ok bg-ok text-white' : 'border-line')} aria-label={t.done ? 'Fait' : 'À faire'}>{t.done ? '✓' : ''}</span>
      <span className={cx('min-w-0 flex-1 text-sm', t.done && 'text-muted line-through')}>
        {t.label}
        <span className="block text-xs text-muted no-underline">{t.kind === 'checklist' ? '' : `${t.minutes} min`}{t.parts?.length ? ` · Parts ${t.parts.join(', ')}` : ''}</span>
      </span>
      {!t.done && !disabled && <Button size="sm" variant="soft" onClick={() => run(() => launchTask(t))}>Lancer</Button>}
    </div>
  );
}

function ScoreScale({ base, min, ideal, est }: { base?: number; min?: number; ideal?: number; est?: { low: number; high: number } }) {
  const values = [base, min, ideal, est?.low, est?.high].filter((v): v is number => v !== undefined);
  // échelle adaptée au profil (au moins 10–990 visible par tranche de 50)
  const lo = Math.max(10, Math.floor((Math.min(...values) - 60) / 50) * 50);
  const hi = 990;
  const pos = (v: number) => `${((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100}%`;
  const top = ideal !== undefined && min !== undefined && ideal > min ? ideal : min;
  const marks = [base !== undefined && { v: base, l: 'Actuel' }, min !== undefined && { v: min, l: String(min) }, ideal !== undefined && min !== undefined && ideal > min && { v: ideal, l: String(ideal) }].filter(Boolean) as { v: number; l: string }[];
  return (
    <div className="pt-6 pb-5">
      <div className="relative h-3 rounded-full bg-surface-2">
        {base !== undefined && top !== undefined && top > base && <div className="absolute inset-y-0 rounded-full bg-primary-soft" style={{ left: pos(base), right: `calc(100% - ${pos(top)})` }} />}
        {est && (
          <div className="absolute -inset-y-1 rounded-full border-2 border-dashed border-primary" style={{ left: pos(est.low), width: `calc(${pos(est.high)} - ${pos(est.low)})`, background: 'repeating-linear-gradient(135deg, color-mix(in srgb, var(--primary) 25%, transparent) 0 4px, transparent 4px 8px)' }} title="Estimation indicative" />
        )}
        {marks.map((m) => (
          <div key={m.l} className="absolute -top-6 -translate-x-1/2 text-[11px] font-semibold text-muted" style={{ left: pos(m.v) }}>
            {m.l}
            <div className="mx-auto mt-0.5 h-[34px] w-0.5 bg-ink/50" />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-muted"><span>{lo}</span><span>{hi}</span></div>
      {est && <p className="m-0 mt-1 text-[11px] text-muted">▨ zone hachurée = estimation indicative (non officielle)</p>}
    </div>
  );
}
