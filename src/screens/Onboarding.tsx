import { useState } from 'react';
import { db } from '../lib/db';
import { getProfile } from '../lib/sessions';
import { profileFromOnboarding, type OnboardingAnswers } from '../lib/profile';
import { speech } from '../lib/audio';
import { startDiagnostic } from '../lib/start';
import { run } from '../lib/hooks';
import { Button, Notice } from '../components/ui';
import { DateField, FocusField, MinutesField, ScoreField, SectionScores, TargetField, inputCls } from '../components/ProfileForms';

const STEPS = 6;

/** Premier lancement : configuration du profil (tout est facultatif sauf le temps quotidien, prérempli) */
export function Onboarding() {
  const [step, setStep] = useState(0);
  const [a, setA] = useState<OnboardingAnswers>({ dailyMinutes: 20 });
  const [details, setDetails] = useState(false);
  const [heard, setHeard] = useState(false);
  const set = (patch: Partial<OnboardingAnswers>) => setA((x) => ({ ...x, ...patch }));
  const next = () => setStep((s) => Math.min(STEPS - 1, s + 1));

  const finish = async (diag: boolean) => {
    const p = profileFromOnboarding(a, await getProfile());
    await db.profile.put(p);
    if (diag) await run(startDiagnostic);
  };

  return (
    <div className="safe-top mx-auto flex min-h-dvh max-w-lg flex-col gap-5 p-6 anim-in" key={step}>
      <div className="flex items-center gap-3 pt-2">
        {step > 0 && <button className="text-sm text-muted underline" onClick={() => setStep(step - 1)}>Retour</button>}
        <div className="flex flex-1 gap-1.5" aria-label={`Étape ${step + 1} sur ${STEPS}`}>{Array.from({ length: STEPS }, (_, i) => <div key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-primary' : 'bg-surface-2'}`} />)}</div>
      </div>

      {step === 0 && (
        <>
          <h1 className="text-3xl font-extrabold">Prépare ton TOEIC à ton rythme</h1>
          <p className="text-muted">Diagnostic, révisions adaptatives, examens blancs, cahier d'erreurs à répétition espacée et planning personnalisé.</p>
          <ul className="space-y-2 text-[15px]">
            <li>✅ Gratuit, sans compte, fonctionne hors ligne</li>
            <li>✅ Questions originales couvrant les 7 parties</li>
            <li>✅ Corrections détaillées en français</li>
            <li>🔒 Tes données restent sur cet appareil, dans ce navigateur</li>
          </ul>
          <label className="block font-medium">Prénom ou pseudo (facultatif)
            <input className={`${inputCls} mt-1`} maxLength={40} autoComplete="nickname" placeholder="Pour personnaliser l'accueil" value={a.name ?? ''} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <Notice>Outil d'entraînement indépendant, non affilié à ETS. Les scores affichés à l'entraînement ne sont jamais des scores officiels.</Notice>
          <Button size="lg" block className="mt-auto" onClick={next}>Commencer</Button>
        </>
      )}

      {step === 1 && (
        <>
          <h1 className="text-2xl font-bold">Ton niveau actuel</h1>
          <ScoreField value={a.score} onChange={(score) => set({ score })} />
          {a.score !== undefined && (details
            ? <SectionScores listening={a.listening} reading={a.reading} onChange={(listening, reading) => set({ listening, reading })} />
            : <button className="self-start text-sm text-primary underline" onClick={() => setDetails(true)}>Ajouter mes scores Listening / Reading</button>)}
          <p className="text-sm text-muted">Sans score connu, le diagnostic servira de point de départ (aucun score n'est inventé).</p>
          <Button size="lg" block className="mt-auto" onClick={next}>Continuer</Button>
        </>
      )}

      {step === 2 && (
        <>
          <h1 className="text-2xl font-bold">Ton objectif</h1>
          <TargetField value={a.target} base={a.score} onChange={(target) => set({ target })} />
          <Button size="lg" block className="mt-auto" onClick={next}>Continuer</Button>
        </>
      )}

      {step === 3 && (
        <>
          <h1 className="text-2xl font-bold">Ton prochain TOEIC</h1>
          <DateField value={a.examDate} onChange={(examDate) => set({ examDate })} />
          <p className="text-sm text-muted">Avec une date, le planning va jusqu'au jour J ; sans date, il propose un programme hebdomadaire.</p>
          <Button size="lg" block className="mt-auto" onClick={next}>Continuer</Button>
        </>
      )}

      {step === 4 && (
        <>
          <h1 className="text-2xl font-bold">Ton temps et ta priorité</h1>
          <p className="m-0 font-medium">Temps de révision par jour</p>
          <MinutesField value={a.dailyMinutes} onChange={(dailyMinutes) => set({ dailyMinutes })} />
          <p className="m-0 font-medium">Priorité</p>
          <FocusField value={a.focus} onChange={(focus) => set({ focus })} />
          <p className="text-sm text-muted">Tout reste modifiable dans ton profil.</p>
          <Button size="lg" block className="mt-auto" onClick={next}>Continuer</Button>
        </>
      )}

      {step === 5 && (
        <>
          <h1 className="text-2xl font-bold">Activer le son</h1>
          <p className="text-muted">Le Listening utilise la synthèse vocale de ton appareil (gratuite, hors ligne si une voix anglaise est installée). Sur mobile, le son doit être activé par un appui.</p>
          {speech.supported ? (
            <Button size="lg" variant="soft" onClick={async () => { await speech.init(); speech.unlock('Hello! Audio is working. Good luck with your preparation.'); setHeard(true); }}>🔊 Activer et tester le son</Button>
          ) : <Notice tone="bad">Synthèse vocale indisponible dans ce navigateur. Essaie Chrome (Android) ou Safari (iPhone).</Notice>}
          {heard && <p className="text-sm text-muted">Tu n'entends rien ? Vérifie le volume et le mode silencieux, puis les voix dans Réglages › Audio.</p>}
          <div className="mt-auto grid gap-2">
            <Button size="lg" block onClick={() => finish(true)}>Passer le diagnostic (50 q., ~40 min)</Button>
            <Button size="lg" block variant="ghost" onClick={() => finish(false)}>Plus tard</Button>
          </div>
        </>
      )}
    </div>
  );
}
