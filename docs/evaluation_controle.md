# Évaluation sur le jeu de contrôle

Généré le 09/12/2026 à 21:53 par [scripts/evaluer.py](../scripts/evaluer.py), sur les 5 appels étiquetés de [data/scenarios_controle.json](../data/scenarios_controle.json).

Ces appels ont été écrits après le réglage des définitions et n'ont jamais servi à les ajuster : ils mesurent la généralisation.

Chaque transcription est envoyée à l'API de test (test à blanc). Un LLM (openai/gpt-oss-120b, via Groq) extrait les 8 variables avec les mêmes définitions que l'agent Aircall ([agent/variables.json](../agent/variables.json)), puis les règles calculent la priorité. Les transcriptions ne contiennent que les répliques de l'appelant.

## Précision par variable

| Variable | Correctes | Précision |
|---|---|---|
| `nom_appelant` | 5/5 | 100 % |
| `est_client` | 4/5 | 80 % |
| `numero_dossier` | 5/5 | 100 % |
| `motif` | 5/5 | 100 % |
| `vehicule` | 5/5 | 100 % |
| `urgence` | 3/5 | 60 % |
| `numero_rappel` | 5/5 | 100 % |
| `creneau_rappel` | 5/5 | 100 % |
| **Ensemble des variables** | **37/40** | **92 %** |

## Priorité de rappel

Priorité correcte (P1 à P4, ou classement sans suite) : **3/5**.

| Appel | Attendue | Obtenue | Règles appliquées |
|---|---|---|---|
| B01 | P1 | P1 | urgence haute : P1 ; sécurité (dangereux, danger) : P1 |
| B02 | P4 | P4 | urgence basse : P4 |
| B03 | P3 | P4 (écart) | urgence basse : P4 |
| B04 | P1 | P2 (écart) | demande explicite d'un humain : P2 |
| B05 | sans_suite | sans_suite | urgence basse : P4 ; appel sans objet (erreur de numéro ou démarchage) : classé sans suite |

## Écarts d'extraction

| Appel | Variable | Attendu | Obtenu |
|---|---|---|---|
| B03 | `urgence` | moyenne | basse |
| B04 | `urgence` | haute | moyenne |
| B05 | `est_client` |  | False |

## Durée

Aller-retour complet de l'API (extraction puis traitement) : médiane 1.7 s, de 1.5 à 1.9 s.

## Limites

- 10 appels : un ordre de grandeur, pas une mesure statistique. Les réponses d'un LLM varient d'un passage à l'autre.
- En production, c'est l'agent Aircall qui extrait les variables, pendant l'appel. Le compte d'essai sans numéro ne permet pas de mesurer son extraction : cette évaluation mesure la même tâche, avec les mêmes définitions, sur un autre modèle.
- Les variables en texte libre (`vehicule`, `creneau_rappel`) sont jugées sur les mots communs, les autres à l'identique après normalisation (casse, accents, ponctuation).
