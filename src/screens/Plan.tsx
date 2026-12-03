import { examPools } from '../lib/bankCore';
import { getBank } from '../lib/bank';
import { useMemo } from 'react';
import { useAttempts, useLogs, useProfile, useSessions } from '../lib/hooks';
import { buildPlan, planOverview, PHASE_INFO, PHASE_ORDER } from '../lib/plan';
import { examStatus, FOCUS_FR } from '../lib/profile';
import { dayKey, formatDayFr } from '../lib/dates';
import { navigate } from '../lib/router';
import { saveProfile } from '../lib/sessions';
import { Button, Card, Chip, Header, Notice, Page, SectionTitle, cx } from '../components/ui';
import { TaskRow, weakPartsOf } from './Home';

/** Jours affichés en détail ; au-delà, le programme suit le même principe */
const DETAIL_DAYS = 21;

export function Plan() {
  const profile = useProfile();
  const sessions = useSessions();
  const logs = useLogs();
  const attempts = useAttempts();
  const today = dayKey();
  const wp = useMemo(() => weakPartsOf(attempts), [attempts]);
  const plan = useMemo(() => (profile ? buildPlan({ profile, sessions, logs, weakParts: wp, examCount: examPools(getBank()).length }) : []), [profile, sessions, logs, wp]);
  if (!profile) return null;
  const ex = examStatus(profile, today);
  const ov = planOverview(profile, today);
  // en horizon long : 3 premières semaines + la dernière semaine avant l'examen
  const shown = plan.length > DETAIL_DAYS + 7 ? [...plan.slice(0, DETAIL_DAYS), ...plan.slice(-7)] : plan;
  const hidden = plan.length - shown.length;
  const minutesChips = [10, 20, 30, 45, 60, 90, 120];
  return (
    <>
      <Header title="Mon planning" subtitle={ex.kind === 'upcoming' ? `Jusqu'au ${formatDayFr(ex.date)} ${ex.date.slice(0, 4)}` : ex.kind === 'today' ? "Jour de l'examen" : 'Programme hebdomadaire (pas de date)'} onBack={() => navigate('/')} />
      <Page>
        <Notice>
          Programme calculé à partir de ton profil ({ov.mode === 'exam' ? `${ov.daysLeft} jour(s) restants, ≈ ${ov.hours} h prévues` : `≈ ${ov.hours} h par semaine`}{profile.focus ? `, priorité ${FOCUS_FR[profile.focus]}` : ''}) et de tes résultats (parties faibles : {wp.length ? `Parts ${wp.join(', ')}` : 'pas encore détectées'}). Les tâches se cochent automatiquement ; les sessions libres restent disponibles à tout moment. C'est une recommandation, pas une garantie de score.
        </Notice>
        {ov.messages.map((m) => <p key={m} className="mb-0 mt-2 rounded-lg bg-surface-2 p-2 text-xs text-muted">{m}</p>)}
        {(ex.kind === 'past' || ex.kind === 'none') && (
          <Button block variant="soft" className="mt-3" onClick={() => navigate('/settings')}>{ex.kind === 'past' ? "La date d'examen est passée : définir la prochaine" : "Ajouter une date d'examen"}</Button>
        )}

        <SectionTitle>Ma disponibilité</SectionTitle>
        <Card className="space-y-3">
          <div>
            <p className="m-0 mb-1.5 text-sm font-medium">En semaine (par jour)</p>
            <div className="flex flex-wrap gap-2">{minutesChips.map((m) => <Chip key={m} active={profile.dailyMinutes === m} onClick={() => saveProfile({ dailyMinutes: m })}>{m >= 60 ? `${m / 60} h${m % 60 ? ' 30' : ''}` : `${m} min`}</Chip>)}</div>
          </div>
          <div>
            <p className="m-0 mb-1.5 text-sm font-medium">Le week-end (par jour)</p>
            <div className="flex flex-wrap gap-2">{[...minutesChips, 180, 240].map((m) => <Chip key={m} active={profile.weekendMinutes === m} onClick={() => saveProfile({ weekendMinutes: m })}>{m >= 60 ? `${m / 60} h${m % 60 ? ' 30' : ''}` : `${m} min`}</Chip>)}</div>
          </div>
        </Card>

        {PHASE_ORDER.map((key) => {
          const days = shown.filter((d) => d.phaseKey === key);
          if (!days.length) return null;
          return (
            <section key={key}>
              <SectionTitle>{PHASE_INFO[key].name}</SectionTitle>
              <p className="-mt-1 mb-2 text-sm text-muted">{PHASE_INFO[key].focus}</p>
              <div className="space-y-2">
                {days.map((d) => (
                  <div key={d.day}>
                    {hidden > 0 && d.day === plan[plan.length - 7].day && <p className="my-2 text-center text-xs text-muted">… {hidden} jour(s) suivant le même principe …</p>}
                    <Card className={cx(d.isToday && '!border-primary ring-1 ring-primary')}>
                      <div className="mb-1 flex items-center justify-between">
                        <b className="capitalize">{formatDayFr(d.day)}{d.isToday ? " · aujourd'hui" : ''}</b>
                        <span className="text-xs text-muted">{d.j === null ? `${d.budget} min` : d.j > 0 ? `J-${d.j}` : 'Jour J'}</span>
                      </div>
                      {d.note && <Notice tone="warn" className="mb-1">{d.note}</Notice>}
                      {d.tasks.map((t) => <TaskRow key={t.id} t={t} disabled={!d.isToday && t.kind !== 'checklist'} />)}
                    </Card>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </Page>
    </>
  );
}
