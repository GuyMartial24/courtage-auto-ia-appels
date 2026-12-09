# Évaluation de l'extraction et de la priorisation

Généré le 09/12/2026 à 21:51 par [scripts/evaluer.py](../scripts/evaluer.py), sur les 10 appels étiquetés de [data/scenarios_appels.json](../data/scenarios_appels.json).

Chaque transcription est envoyée à l'API de test (test à blanc). Un LLM (openai/gpt-oss-120b, via Groq) extrait les 8 variables avec les mêmes définitions que l'agent Aircall ([agent/variables.json](../agent/variables.json)), puis les règles calculent la priorité. Les transcriptions ne contiennent que les répliques de l'appelant.

## Précision par variable

| Variable | Correctes | Précision |
|---|---|---|
| `nom_appelant` | 10/10 | 100 % |
| `est_client` | 10/10 | 100 % |
| `numero_dossier` | 10/10 | 100 % |
| `motif` | 10/10 | 100 % |
| `vehicule` | 10/10 | 100 % |
| `urgence` | 10/10 | 100 % |
| `numero_rappel` | 10/10 | 100 % |
| `creneau_rappel` | 10/10 | 100 % |
| **Ensemble des variables** | **80/80** | **100 %** |

## Priorité de rappel

Priorité correcte (P1 à P4, ou classement sans suite) : **10/10**.

| Appel | Attendue | Obtenue | Règles appliquées |
|---|---|---|---|
| A01 | P4 | P4 | urgence basse : P4 |
| A02 | P3 | P3 | urgence moyenne : P3 |
| A03 | P1 | P1 | urgence haute : P1 ; risque juridique (mediateur) : P1 |
| A04 | P1 | P1 | urgence haute : P1 |
| A05 | P4 | P4 | urgence basse : P4 |
| A06 | P4 | P4 | urgence basse : P4 |
| A07 | P1 | P1 | urgence haute : P1 |
| A08 | P4 | P4 | urgence basse : P4 |
| A09 | sans_suite | sans_suite | urgence basse : P4 ; appel sans objet (erreur de numéro ou démarchage) : classé sans suite |
| A10 | P1 | P1 | urgence haute : P1 |

## Écarts d'extraction

Aucun écart.

## Durée

Aller-retour complet de l'API (extraction puis traitement) : médiane 1.6 s, de 1.2 à 2.4 s.

## Limites

- 10 appels : un ordre de grandeur, pas une mesure statistique. Les réponses d'un LLM varient d'un passage à l'autre.
- En production, c'est l'agent Aircall qui extrait les variables, pendant l'appel. Le compte d'essai sans numéro ne permet pas de mesurer son extraction : cette évaluation mesure la même tâche, avec les mêmes définitions, sur un autre modèle.
- Les variables en texte libre (`vehicule`, `creneau_rappel`) sont jugées sur les mots communs, les autres à l'identique après normalisation (casse, accents, ponctuation).
