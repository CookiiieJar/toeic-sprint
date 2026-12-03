# Transmission (handoff)

> À mettre à jour à la fin de chaque session qui modifie le projet.
> Dernière mise à jour : **3 décembre 2026** (session 5 : application générique multi-utilisateur). Il n'y a plus de date d'examen de référence dans le code : tout vient du profil local de chaque navigateur.

## 1. Contexte en une minute

PWA React/TypeScript 100 % cliente pour préparer le TOEIC L&R, partagée par lien : chaque personne configure son propre profil (score, objectif, date, temps, priorité — tout facultatif) et ses données restent dans son navigateur. Lire d'abord `CLAUDE.md` (règles impératives : données IndexedDB, identifiants de questions, pas de `git push` sans demande), puis ce fichier, puis `docs/ARCHITECTURE.md`.

La session 3 répondait à la demande : « analyser le dépôt, concevoir un moteur de révision qui identifie les faiblesses, adapte la difficulté et programme les révisions, l'implémenter et le tester ». Le choix a été d'**ajouter un moteur au-dessus de l'existant** (sélection, SRS, écrans), sans rien reconstruire et sans toucher au schéma de la base.

## 2. État exact

- Branche `main`. Sessions 3 et 4 committées. **Les modifications de la session 5 ne sont pas committées** (ni poussées).
- `npm run check` : ✅ banque valide (1 448 questions, 5 examens), ✅ **76 tests**, ✅ build.
- Schéma Dexie inchangé (`version(1)`). Seul le **format du profil** évolue (v1 → v2, migration applicative testée, voir § 3 ter).

## 3 ter. Session 5 (3 décembre 2026) : application générique multi-utilisateur

**Demande** : rendre l'application partageable à des amis, sans valeurs personnelles codées en dur, avec onboarding, profil modifiable, planning adapté et données isolées, sans rien perdre des données existantes.

- **Configuration utilisateur** : `src/lib/profile.ts`. `blankProfile()` = profil vierge (aucun score, objectif, date ni nom). Champs facultatifs : `name`, `baseScore` (+ `listeningPrev`/`readingPrev`), `targetMin`, `examDate`, `focus` ; `results` = historique des résultats officiels déclarés. Validation centralisée (`validScore` 10–990 par pas de 5, `validDate`, `validMinutes` 5–600…). Formulaires partagés : `src/components/ProfileForms.tsx`.
- **Onboarding** (`Onboarding.tsx`, 6 étapes) : pseudo, score (« Je ne connais pas mon niveau »), objectif (suggestions ou valeur libre, « plus tard »), date (« pas encore de date »), temps quotidien, priorité, son, puis diagnostic ou « Plus tard ». Tout est modifiable dans Réglages › Mon profil.
- **Accueil** : salutation, compte à rebours selon `examStatus()` (à venir / aujourd'hui / passé → saisie du résultat officiel ou nouvelle date / aucune → révision libre), écart à l'objectif seulement si les deux valeurs existent, état d'accueil sans fausses statistiques avant la première réponse.
- **Planning** (`plan.ts`, réécrit) : phases fondations → simulation → consolidation → veille → jour J calculées sur l'horizon réel (≤ 120 jours affichés), durées proportionnelles au temps disponible, examens blancs complets seulement avec ≥ 110 min, sinon sections ou mini-examens ; mode « libre » hebdomadaire sans date ; `planOverview()` donne heures disponibles et ambition qualitative, **sans promesse de score**.
- **Isolation** : une base IndexedDB par origine × navigateur × appareil ; aucun serveur, aucun compte. Deux amis sur le même lien ne voient jamais les données de l'autre ; deux personnes sur le **même** navigateur partagent le même profil.
- **Migration** : `migrateProfile()` appliquée à la lecture, à l'import et réécrite au démarrage (`persistProfileMigration`, idempotente). Un profil v1 configuré garde toutes ses valeurs ; un profil v1 jamais configuré perd les anciennes valeurs par défaut (680/800/850/28-11). Aucune table vidée, aucun `id` modifié. Pas de `version(2)` Dexie (évite qu'un ancien service worker se heurte à une base plus récente).
- **Mes données** (Réglages) : export JSON ; import avec aperçu, avertissement si des données locales existent, case à cocher et copie de sécurité automatique ; « Réinitialiser la progression » (garde le profil) et « Tout effacer » (retour à l'onboarding), chacun après saisie de « EFFACER ».
- **Divers** : écran « stockage indisponible », textes neutres (« J'hésite »), métadonnées/manifest neutres, mention « outil indépendant, non affilié à ETS ».
- **Vérifié** : 76 tests (dont `tests/profile.test.ts` 12 et `tests/plan.test.ts` 11, scénarios A/B/C de la demande) ; parcours Chromium headless sur le build de production (script temporaire non conservé) : 28 contrôles OK — onboarding, tableau de bord, planning, réponses, redémarrage du navigateur, changement d'objectif, suppression de date, export, import, import invalide refusé, second navigateur vierge, migration d'un profil v1 avec saisie du résultat officiel ; aucune erreur console.
- **Non vérifié** : vrais téléphones, navigateur réellement privé de stockage (testé seulement en unitaire), données réelles d'amis. Les seuils d'ambition du planning sont des repères internes.

**Partager / déployer** : pousser sur `main` → GitHub Actions publie sur GitHub Pages ; envoyer simplement l'URL du site. Ne jamais changer l'URL (les données de tous seraient « perdues ») ; exporter ses données avant tout déploiement par précaution.

## 3 bis. Session 4 (19 novembre 2026) : questions repliables

- **Où** : `src/screens/SessionPlayer.tsx` (toutes les sessions : entraînement, intensif, ciblée, erreurs, diagnostic, examens). Utile surtout dans les unités de plusieurs questions (Parts 3, 4, 6, 7), puisque le lecteur affiche une unité à la fois.
- **Quand une question est repliable** (`foldStatus` dans `src/lib/fold.ts`) : entraînement avec correction immédiate → une fois **validée** (une sélection en attente ne compte pas) ; examen ou entraînement sans correction → dès qu'une réponse est enregistrée. Une question non traitée n'est jamais repliée (même via la commande globale).
- **En-tête replié** : numéro, pastille « ✓ Correcte · D » / « ✗ Incorrecte · A » (seulement si la correction est déjà affichée) ou « Répondue · B » (examen : **aucun résultat révélé**), début de l'énoncé, chevron. Le contenu est masqué par l'attribut `hidden` (pas démonté) : la correction et ses boutons gardent leur état.
- **Jamais de repli automatique** : une question validée reste ouverte pour lire la correction.
- **Commandes globales** « Replier / Déplier les questions répondues » : au-dessus des questions, uniquement si l'unité a ≥ 2 questions et au moins une traitée ; chaque bouton n'apparaît que s'il a un effet.
- **État** : `useState<Set<string>>` dans `SessionPlayer`, non réinitialisé au changement d'unité (retour arrière → même état), **non persisté** (rechargement / reprise = tout déplié). Aucun accès à la base, au chronomètre ou aux tentatives.
- **Accessibilité** : `aria-expanded` / `aria-controls`, libellé vocal complet, focus conservé sur le bouton après bascule, cibles ≥ 40 px.
- **Vérifié** : `tests/fold.test.ts` (4 tests) ; parcours Chromium headless 390 px (script temporaire, non conservé) : 31 contrôles OK — repli/dépli unitaire et au clavier, successifs, globaux, question non répondue utilisable, réponses/tentatives inchangées en base, chronomètre actif, aller-retour entre unités, examen sans correction révélée et réponse encore modifiable. **Non vérifié** : vrai téléphone.

## 3. Ce qui a été fait en session 3

### Nouveau : `src/lib/mastery.ts` (moteur de maîtrise, pur, testé)
- Compétence = `partie × catégorie` (clé `p5:word-form`). Niveau θ estimé en **rejouant la table `attempts`** dans l'ordre chronologique (rien de nouveau à stocker).
- Modèle : `P(réussite) = g + (1−g)·σ(θ − b)` ; `g` = hasard (1/4, 1/3 en Part 2), `b` = −0,9 / 0 / +0,9 selon le niveau 1/2/3 ; mise à jour type Elo `θ += K·poids·(résultat − P)`, `K = max(0,2 ; 0,9/(1+0,08·n))`.
- Pondérations : question déjà vue = 0,3 (réussite) ou 0,6 (échec) ; bonne réponse « pas sûre » = 0,5 ; **sans réponse = ignorée**. Une compétence peu observée est rapprochée du niveau de sa partie (4 réponses fictives).
- Sorties : `mastery` (réussite attendue sur la difficulté réelle des examens blancs), `examWeight` (questions de ce type par examen, normalisé sur la structure officielle), `potential = (cible − mastery) × examWeight`, `pace` (temps médian / cible, Reading).
- Fonctions : `computeMastery`, `priorities`, `weakParts`, `readingPace` (projection de la durée des 100 questions du Reading), `firstExposures`, `targetsFor`, `pCorrect`, `examMix`.

### Sélection (`src/lib/selection.ts`)
- La note d'une unité repose désormais sur le moteur : gain potentiel (racine carrée normalisée), **difficulté adaptée par compétence** (probabilité de réussite visée 72 %, 55 % en mode difficile), exploration des compétences peu observées, option `focus` (compétences ciblées). Les règles existantes sont conservées : erreurs dues en tête, nouveauté, plafond de 40 % par partie, budget de temps.
- `targetLevel` (niveau global unique) supprimé.

### Répétition espacée (`src/lib/srs.ts`, `sessions.ts`, `cards.ts`)
- Bouton **« Pas sûre »** à côté de « Valider » (entraînement avec correction immédiate). Bonne réponse hésitante → carte `err.soft` à reconfirmer le lendemain ; l'indicateur `unsure` est enregistré dans `AnswerRec` et `Attempt` (champs facultatifs, non indexés).
- `examHorizon()` : plafond d'intervalle = jours restants − 1, pour que chaque erreur et chaque flashcard repasse avant l'examen. Sans examen à venir, plafond normal (21 j).

### Écrans
- **Accueil** : bloc « Mes priorités » (3 compétences, maîtrise estimée, gain en questions/examen, bouton « Travailler » → `startFocus`), bouton « Session ciblée 20 min », alerte si le Reading projeté dépasse 75 min. Année de l'examen plus codée en dur.
- **Stats** : potentiel par compétence, « Maîtrise estimée par partie », « Rythme en Reading ».
- **Erreurs** : libellé des cartes « réussie avec hésitation ».
- Estimation /990 (Accueil, Stats) calculée sur les **premières tentatives uniquement** (les questions refaites gonflaient le résultat).

### Supprimé
- `weaknesses()` de `stats.ts` (remplacé par `priorities()` ; précision brute sur 400 réponses, sans difficulté ni mémorisation).

## 4. Vérifié / non vérifié

**Vérifié pendant la session**
- 55 tests unitaires, validation de la banque, build de production.
- Simulation d'une élève fictive (8 jours) : les faiblesses injectées ressortent en tête des priorités ; réussite quotidienne 65–80 % (difficulté visée). Calibrage : biais < 0,2 logit et écart-type ≈ 0,5 logit après 30 réponses par compétence — **les priorités fondées sur moins de ~10 réponses sont donc fragiles** (le nombre de réponses est affiché).
- Parcours réel dans Chromium headless (390 px) avec données synthétiques : Accueil, Stats, session ciblée, « Pas sûre » → tentative `unsure`, carte `soft` due le lendemain, aucune erreur console.

**Non vérifié (à dire à l'utilisatrice)**
- **Ses vraies données** : elles sont dans l'IndexedDB de son téléphone, inaccessibles ici. Le diagnostic pédagogique porte sur le code, pas sur ses résultats réels.
- **Gain de score** : aucune preuve que le moteur améliore le score ; les constantes (72 %, poids 0,3/0,6, K) sont des choix raisonnés, pas calibrés sur des données réelles.
- Rendu sur un vrai téléphone, audio réel, site GitHub Pages, écran Examens (inchangé depuis la session 2).
- Pas de test de bout en bout dans le dépôt (le script de vérification navigateur était temporaire).

## 5. Diagnostic : problèmes connus restants (par priorité)

1. **Réserve d'entraînement trop petite pour la Part 7** (≈ 48 questions en `practice`, alors que la Part 7 pèse 54 questions/examen et que le moteur la met en avant) : les mêmes textes reviennent vite. Les questions d'un examen blanc rejoignent l'entraînement une fois l'examen passé, ce qui atténue le problème. Ajouter des groupes Part 7 (puis 3/4) reste l'amélioration de contenu la plus rentable — voir `docs/QUESTION_BANK.md` § 4, contenu original uniquement.
2. **Questions non répondues en examen** : `finishSession` les enregistre comme fausses (attendu pour le score) et crée une carte d'erreur. Le moteur les ignore, mais le cahier d'erreurs peut être gonflé après un Reading non terminé.
3. **Temps par question** : mesuré avec l'horloge murale (`mark()` dans `SessionPlayer`), donc faussé si le téléphone reste posé ; le moteur plafonne à 5× la cible. En groupe, le temps de lecture du texte est attribué à la première question.
4. **Planning** (`plan.ts`) : adapté au profil depuis la session 5, mais les tâches restent « par partie » (pas encore par compétence via `priorities()`) et les seuils ne sont pas calibrés sur de vrais usages.
7. Pas de sélecteur de profils : plusieurs personnes sur un même navigateur partagent les mêmes données.
5. `SessionPlayer.tsx` (~470 lignes) concentre trop de logique ; pas d'ESLint ; table `meta` inutilisée ; bundle unique de 1,36 Mo.
6. Cartes d'erreur « maîtrisées » : plus jamais reproposées, même la veille de l'examen.

## 6. Prochaines actions recommandées

1. Demander à la propriétaire du dépôt si elle veut **committer / déployer** la session 5 (l'URL ne change pas, ses données sont migrées sans perte — conseiller malgré tout un export dans Réglages › Mes données avant).
1 bis. Après déploiement : faire tester l'onboarding par un ami sur Android et sur iPhone (installation PWA, son).
2. Après quelques jours d'usage, lui demander un export JSON : rejouer `computeMastery` dessus pour vérifier que les priorités sont crédibles et ajuster les constantes.
3. Contenu : +30 à 50 questions Part 7 (doubles/triples documents), puis Parts 3/4.
4. « Révision finale » J-2/J-1 : session reprenant toutes les erreurs, y compris maîtrisées, et les règles associées.
5. Brancher `plan.ts` sur `priorities()` (tâches « compétence » plutôt que « partie »).
6. Test de bout en bout reproductible (Playwright en devDependency) ; il faut `libnspr4`, `libnss3`, `libasound2` sur la machine pour lancer Chromium.

## 7. Fichiers importants

| Fichier | Rôle |
|---|---|
| `src/lib/profile.ts` | **configuration utilisateur** (profil vierge, validation, migration, statut d'examen) |
| `src/lib/plan.ts` | planning adapté au profil |
| `src/lib/backup.ts` | export / import vérifié / réinitialisations |
| `src/lib/mastery.ts` | **moteur de maîtrise** (modèle, priorités, rythme) |
| `src/lib/selection.ts` | sélection adaptative (utilise le moteur) |
| `src/lib/srs.ts`, `src/lib/sessions.ts` | SM-2 adapté, `applyResult` (cartes d'erreur, hésitations, horizon d'examen) |
| `src/lib/start.ts` | lanceurs de session (`startFocus` = session ciblée) |
| `src/screens/Home.tsx`, `Stats.tsx`, `SessionPlayer.tsx` | affichage des priorités, bouton « J'hésite » |
| `src/lib/types.ts`, `src/lib/db.ts` | contrat de données et schéma (ne pas casser) |
| `src/data/bank/**`, `src/lib/bankCore.ts` | banque et validateur |
| `tests/mastery.test.ts` | 15 tests du moteur et de la sélection |
| `tests/profile.test.ts`, `tests/plan.test.ts` | profil, migration, isolation, import ; scénarios de planning |

## 8. Reprendre rapidement

```bash
cd ~/toeic-sprint
export PATH=~/.local/node/bin:$PATH
git status && git log --oneline | head -5
npm install
npm run check
npm run dev
```

Git : `git add -A && git commit -m "…"` ; `git push` **uniquement sur demande explicite**.

## 9. Rappel sur les données

La progression est dans **IndexedDB du navigateur de chaque appareil**, pas dans Git. Chaque personne qui ouvre le lien a sa propre base. Seul l'export JSON (Réglages › Mes données) la sauvegarde. Changer l'URL de déploiement ou effacer les données du site la fait disparaître. Les champs ajoutés en session 3 (`unsure`, `err.soft`) sont facultatifs : les anciennes sauvegardes restent importables. Le profil est versionné (`profileVersion`, v2) : toute évolution passe par `migrateProfile` et un test.
