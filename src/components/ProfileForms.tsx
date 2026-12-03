/** Champs de profil partagés par l'onboarding, la page Profil et l'accueil. */
import { useState } from 'react';
import type { StudyFocus } from '../lib/types';
import { DAILY_SUGGESTIONS, TARGET_SUGGESTIONS, validDate, validScore, validSection } from '../lib/profile';
import { dayKey, formatDayFr } from '../lib/dates';
import { Button, Chip, Notice, cx } from './ui';

export const inputCls = 'w-full rounded-xl border border-line bg-surface px-3 py-3 text-base';

/** Score actuel : nombre 10–990 ou « inconnu » (undefined) */
export function ScoreField({ value, onChange, label = 'Dernier score TOEIC (sur 990)' }: { value: number | undefined; onChange: (v: number | undefined) => void; label?: string }) {
  const [text, setText] = useState(value !== undefined ? String(value) : '');
  const [unknown, setUnknown] = useState(value === undefined && text === '');
  const parsed = validScore(text);
  const invalid = !unknown && text.trim() !== '' && parsed === undefined;
  return (
    <div className="space-y-2">
      <label className="block font-medium">
        {label}
        <input type="number" inputMode="numeric" min={10} max={990} step={5} placeholder="ex. 650" className={cx(inputCls, 'mt-1', unknown && 'opacity-50')} disabled={unknown} value={text}
          onChange={(e) => { setText(e.target.value); onChange(validScore(e.target.value)); }} aria-invalid={invalid} />
      </label>
      {invalid && <p className="m-0 text-sm text-bad">Un score TOEIC Listening & Reading est compris entre 10 et 990.</p>}
      <Chip active={unknown} onClick={() => { const u = !unknown; setUnknown(u); onChange(u ? undefined : validScore(text)); }}>Je ne connais pas mon niveau</Chip>
    </div>
  );
}

/** Scores par section (facultatifs) */
export function SectionScores({ listening, reading, onChange }: { listening?: number; reading?: number; onChange: (l: number | undefined, r: number | undefined) => void }) {
  const [l, setL] = useState(listening !== undefined ? String(listening) : '');
  const [r, setR] = useState(reading !== undefined ? String(reading) : '');
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="text-sm font-medium">Listening (facultatif)<input type="number" inputMode="numeric" min={5} max={495} placeholder="5–495" className={cx(inputCls, 'mt-1')} value={l} onChange={(e) => { setL(e.target.value); onChange(validSection(e.target.value), validSection(r)); }} /></label>
      <label className="text-sm font-medium">Reading (facultatif)<input type="number" inputMode="numeric" min={5} max={495} placeholder="5–495" className={cx(inputCls, 'mt-1')} value={r} onChange={(e) => { setR(e.target.value); onChange(validSection(l), validSection(e.target.value)); }} /></label>
    </div>
  );
}

/** Objectif : suggestions non limitatives + valeur libre + « plus tard » */
export function TargetField({ value, onChange, base }: { value: number | undefined; onChange: (v: number | undefined) => void; base?: number }) {
  const [custom, setCustom] = useState(value !== undefined && !TARGET_SUGGESTIONS.includes(value) ? String(value) : '');
  const invalid = custom.trim() !== '' && validScore(custom) === undefined;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {TARGET_SUGGESTIONS.map((s) => <Chip key={s} active={value === s} onClick={() => { setCustom(''); onChange(s); }}>{s}</Chip>)}
      </div>
      <label className="block text-sm font-medium">Autre objectif
        <input type="number" inputMode="numeric" min={10} max={990} step={5} placeholder="ex. 720" className={cx(inputCls, 'mt-1')} value={custom} onChange={(e) => { setCustom(e.target.value); onChange(validScore(e.target.value)); }} aria-invalid={invalid} />
      </label>
      {invalid && <p className="m-0 text-sm text-bad">Choisis une valeur entre 10 et 990.</p>}
      {value !== undefined && base !== undefined && value <= base && <p className="m-0 text-sm text-muted">Cet objectif est inférieur ou égal à ton score actuel : le programme visera la régularité.</p>}
      <Chip active={value === undefined && !custom} onClick={() => { setCustom(''); onChange(undefined); }}>Je le définirai plus tard</Chip>
    </div>
  );
}

/** Date du prochain TOEIC : aujourd'hui ou plus tard, ou « pas encore de date » */
export function DateField({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const today = dayKey();
  const [text, setText] = useState(value ?? '');
  const past = !!validDate(text) && text < today;
  return (
    <div className="space-y-2">
      <label className="block font-medium">Date du prochain TOEIC
        <input type="date" min={today} className={cx(inputCls, 'mt-1')} value={text} onChange={(e) => { setText(e.target.value); const d = validDate(e.target.value); onChange(d && d >= today ? d : undefined); }} />
      </label>
      {past && <p className="m-0 text-sm text-bad">Cette date est passée : choisis la date de ton prochain examen.</p>}
      {value && <p className="m-0 text-sm text-muted">Examen le {formatDayFr(value)} {value.slice(0, 4)}.</p>}
      <Chip active={!value} onClick={() => { setText(''); onChange(undefined); }}>Je n'ai pas encore de date</Chip>
    </div>
  );
}

/** Temps de révision quotidien : suggestions + durée personnalisée */
export function MinutesField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const isCustom = !DAILY_SUGGESTIONS.includes(value);
  const [custom, setCustom] = useState(isCustom ? String(value) : '');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {DAILY_SUGGESTIONS.map((m) => <Chip key={m} active={value === m && !custom} onClick={() => { setCustom(''); onChange(m); }}>{m === 60 ? '1 h' : `${m} min`}</Chip>)}
      </div>
      <label className="block text-sm font-medium">Durée personnalisée (minutes)
        <input type="number" inputMode="numeric" min={5} max={600} placeholder="ex. 90" className={cx(inputCls, 'mt-1')} value={custom} onChange={(e) => { setCustom(e.target.value); const n = Number(e.target.value); if (n >= 5 && n <= 600) onChange(Math.round(n)); }} />
      </label>
    </div>
  );
}

export const FOCUS_OPTIONS: [StudyFocus | undefined, string, string][] = [
  ['listening', 'Listening', 'Compréhension orale (Parts 1 à 4)'],
  ['reading', 'Reading', 'Grammaire et lecture (Parts 5 à 7)'],
  ['both', 'Les deux', 'Équilibre Listening / Reading'],
  [undefined, 'Je ne sais pas encore', 'Le diagnostic et tes résultats décideront'],
];

export function FocusField({ value, onChange }: { value: StudyFocus | undefined; onChange: (v: StudyFocus | undefined) => void }) {
  return (
    <div className="grid gap-2" role="radiogroup" aria-label="Priorité">
      {FOCUS_OPTIONS.map(([k, l, d]) => (
        <button key={l} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)} className={cx('rounded-xl border-2 px-4 py-3 text-left', value === k ? 'border-primary bg-primary-soft' : 'border-line bg-surface')}>
          <b>{l}</b><span className="block text-sm text-muted">{d}</span>
        </button>
      ))}
    </div>
  );
}

/** Saisie d'un résultat officiel après l'examen */
export function OfficialResultForm({ date, onSave, onCancel }: { date: string; onSave: (r: { total: number; listening?: number; reading?: number }) => void; onCancel: () => void }) {
  const [total, setTotal] = useState<number | undefined>();
  const [l, setL] = useState<number | undefined>();
  const [r, setR] = useState<number | undefined>();
  const incoherent = total !== undefined && l !== undefined && r !== undefined && l + r !== total;
  return (
    <div className="space-y-3">
      <p className="m-0 text-sm text-muted">Résultat officiel de ton TOEIC du {formatDayFr(date)} {date.slice(0, 4)}. Il devient ton nouveau score de référence.</p>
      <label className="block font-medium">Score total (sur 990)
        <input type="number" inputMode="numeric" min={10} max={990} step={5} className={cx(inputCls, 'mt-1')} onChange={(e) => setTotal(validScore(e.target.value))} />
      </label>
      <SectionScores onChange={(a, b) => { setL(a); setR(b); }} />
      {incoherent && <Notice tone="warn">Listening + Reading ({(l ?? 0) + (r ?? 0)}) ne correspond pas au total ({total}).</Notice>}
      <div className="grid gap-2">
        <Button block disabled={total === undefined || incoherent} onClick={() => total !== undefined && onSave({ total, listening: l, reading: r })}>Enregistrer mon résultat</Button>
        <Button block variant="ghost" onClick={onCancel}>Annuler</Button>
      </div>
    </div>
  );
}
