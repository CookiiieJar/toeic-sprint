# Présentation du projet — TOEIC Sprint

## Objectif

Application gratuite et hors ligne pour préparer le TOEIC Listening & Reading sur smartphone, **partageable par lien** : chaque personne configure son profil (score, objectif, date, temps, priorité) et garde ses données dans son propre navigateur. Créée à l'origine pour un usage personnel (préparation intensive de novembre 2026), rendue générique en décembre 2026 (session 5).

Principes : aucune API payante, aucun compte, aucun backend ; données sur l'appareil ; contenu original ; statistiques calculées uniquement sur les réponses réelles ; aucune estimation de score présentée comme officielle.

## Fonctionnalités implémentées

| Domaine | Détail |
|---|---|
| Onboarding | pseudo, score actuel ou « je ne connais pas mon niveau », objectif (suggestions non limitatives ou « plus tard »), date ou « pas de date », temps quotidien (10 min → 1 h ou personnalisé), priorité L/R, test du son, diagnostic |
| Accueil | bienvenue personnalisée, compte à rebours si date à venir, résultat officiel à saisir si l'examen est passé, série, reprise de session, objectif (score déclaré / objectif / écart / estimation hachurée indicative), état initial sans statistiques si aucune session, stats du jour, erreurs dues, programme du jour cliquable, 3 faiblesses, courbe L/R |
| Diagnostic | 50 questions sur les 7 parties, chronométré, analyse par partie, catégorie et temps, priorités |
| Révision du jour | 5 / 10 / 20 / 30 / 45 min, sélection adaptative |
| Session intensive | 30–180 min, L / R / mixte, parties au choix, difficulté élevée, correction immédiate ou finale, chronomètre, pauses, reprise |
| Par partie | sessions de 15 min sur une partie |
| Examens blancs | 5 examens distincts de 200 questions (complet, Listening seul, Reading seul), mini-examens 20/30/50, grille, drapeaux, historique, courbe |
| Correction | réponse, explication FR, citation du support, pièges, règle, ajout de la règle en flashcard, vocabulaire, favori |
| Cahier d'erreurs | filtres (dues, en cours, maîtrisées, favoris, partie), SM-2, « Pourquoi cette erreur ? » (causes), maîtrise manuelle |
| Grammaire | 13 fiches (explication, exemples, pièges, mini-quiz, maîtrise calculée), entraînement ciblé |
| Flashcards | vocabulaire pro, faux amis, collocations, règles et mots ajoutés, SM-2, création de cartes |
| Planning | généré par profil (`src/lib/plan.ts`) : de aujourd'hui au jour J en phases proportionnelles à l'horizon, ou hebdomadaire sans date ; examens blancs complets / par section / mini selon le temps ; synthèse honnête de l'écart score-objectif ; tâches cochées automatiquement |
| Statistiques | précision L/R et par partie, erreurs par catégorie, temps par question, maîtrise, temps cumulé, calendrier, examens, premières vs dernières réponses, potentiel d'amélioration, badges |
| Jour J | checklist et conseils de gestion du temps |
| Réglages | profil complet (pseudo, scores, objectif, date, temps, priorité, résultats officiels), thème, voix (test, voix par locuteur, une seule voix, vitesse), rappels (.ics + notifications), export/import JSON, import de packs de questions, réinitialisation |
| PWA | installable, hors ligne après premier chargement, mise à jour automatique |

## Fonctionnalités manquantes ou partielles

- Pas de vrais enregistrements audio (synthèse vocale de l'appareil ; support `audioFile` prévu mais aucun fichier fourni).
- Pas de photos réelles en Part 1 (illustrations SVG schématiques).
- Pas de synchronisation entre appareils (export/import manuel).
- Rappels : notifications seulement si l'app est ouverte ou récente ; l'export .ics est la méthode fiable.
- Pas de mode « saisie des résultats d'un test officiel papier » (idée proposée, non faite).
- Voir docs/ROADMAP.md.

## Parcours utilisateur type

1. Premier lancement : onboarding → diagnostic → bilan et planning adapté.
2. Chaque jour : Accueil → programme du jour (révision, intensive, erreurs, flashcards, grammaire) → corrections → bilan.
3. Selon le planning : examens blancs complets (J-13, J-10, J-7, J-5, J-3) → correction → erreurs à revoir.
4. Jour de l'examen : écran Jour J.

Navigation : barre du bas (Accueil, Réviser, Examens, Erreurs, Stats) ; Réglages via l'icône de l'accueil.
