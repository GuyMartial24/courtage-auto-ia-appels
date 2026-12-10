# Agent vocal IA de débordement pour un négociant automobile

[![Cliquez ici pour simuler un appel en direct](https://img.shields.io/badge/Cliquez%20ici-simuler%20un%20appel%20en%20direct-2ea44f?style=for-the-badge)](https://courtage-auto-demo.duckdns.org/form/appel-demo)

**Cliquez sur le bouton vert pour essayer la chaîne en direct** : choisissez un appel parmi les scénarios (ou collez une transcription), et le système extrait les informations, calcule la priorité de rappel et montre ce qu'il ferait dans le CRM. Aucun compte n'est nécessaire ; la démo est en test à blanc, sans aucune écriture.

![Aircall](https://img.shields.io/badge/Aircall-AI%20Voice%20Agent-00B388)
![n8n](https://img.shields.io/badge/n8n-2.47-EA4B71?logo=n8n&logoColor=white)
![Groq](https://img.shields.io/badge/Groq-gpt--oss--120b-F55036)
![HubSpot](https://img.shields.io/badge/HubSpot-CRM-FF7A59?logo=hubspot&logoColor=white)
![Gmail](https://img.shields.io/badge/Gmail-SMTP-EA4335?logo=gmail&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-règles%20testées-F7DF1E?logo=javascript&logoColor=black)
![Python](https://img.shields.io/badge/Python-simulateur%20et%20évaluation-3776AB?logo=python&logoColor=white)

Quand aucun conseiller ne décroche dans les 15 secondes, un agent vocal IA (Aircall AI Voice Agent) prend l'appel, recueille la demande et les informations de rappel. À la fin de l'appel, n8n reçoit le compte rendu, calcule une priorité, crée le contact, la tâche de rappel et, pour une réclamation, un ticket dans HubSpot, puis alerte le chargé de clientèle. Les rappels oubliés sont relancés, et un rapport hebdomadaire montre quels appels auraient pu être évités.

Ce projet complète [courtage-auto-ia-reclamations](https://github.com/GuyMartial24/courtage-auto-ia-reclamations) : **une réclamation reçue par téléphone arrive dans le même pipeline de tickets, avec les mêmes niveaux de priorité, qu'une réclamation reçue par e-mail.** Les deux projets forment un seul système pour le service client.

```mermaid
flowchart LR
    subgraph EM[Canal e-mail : courtage-auto-ia-reclamations]
        direction LR
        E[E-mail de<br/>réclamation] --> AE[n8n : analyse LLM<br/>priorité P1-P4]
    end
    subgraph TEL[Canal téléphone : ce projet]
        direction LR
        A[Appel sans réponse<br/>en 15 s] --> AG[Agent vocal IA<br/>Aircall] --> AT[n8n : priorité P1-P4]
    end
    AE -- "contact + ticket" --> H
    AT -- "contact, tâche de rappel, note,<br/>ticket si réclamation" --> H
    H[(HubSpot<br/>même pipeline de tickets,<br/>mêmes priorités)]
    H -- e-mail --> V[Réponse rédigée par l'IA,<br/>validée par un responsable]
    H -- téléphone --> R[Rappel par un conseiller<br/>alerte, relance, rapport]
```

Les deux canaux tournent sur la même instance n8n et partagent ses identifiants HubSpot, Groq et Gmail ; chacun garde sa propre analyse, adaptée à son entrée.

Toutes les données sont fictives : noms inventés, numéros de la plage réservée à la fiction par l'ARCEP (06 39 98 xx xx).

## Problématique

Le service client d'un négociant automobile reçoit plus d'appels qu'il ne peut en décrocher : clients qui suivent une commande ou un import, réclamations, questions de carte grise ou de financement, prospects. Chaque appel non décroché est un client ou une vente potentiellement perdus, **sans trace ni suivi** : personne ne sait qui a appelé, pour quoi, ni s'il fallait rappeler vite.

### Ce que le projet apporte

- **Plus d'appel perdu** : l'agent vocal prend l'appel en débordement et recueille 8 informations (nom, client ou prospect, n° de dossier, motif, véhicule, urgence, numéro et créneau de rappel).
- **Des rappels dans le bon ordre** : priorité P1 à P4 calculée par des règles explicites ; une panne, une menace de recours ou une demande de parler à un humain donnent un rappel sous 2 h.
- **Tout est dans le CRM** : contact, tâche de rappel avec échéance, compte rendu de l'appel et, pour une réclamation, un ticket dans le pipeline existant.
- **Personne n'est oublié** : alerte immédiate au chargé de clientèle, puis relance automatique si le rappel n'est pas fait dans le délai.
- **Moins d'appels à la source** : le rapport hebdomadaire mesure la part d'appels évitables (suivi de dossier, documents), qu'une notification automatique pourrait supprimer.
- **Un agent prudent, testé** : il ne donne ni prix, ni délai, ni engagement, et ne promet aucune prise en charge, vérifié par des simulations avec critères de réussite.

## Démo en ligne

**[Simuler un appel](https://courtage-auto-demo.duckdns.org/form/appel-demo)** : choisissez l'un des 10 scénarios ou collez votre propre transcription.

| Formulaire | Résultat (scénario A03 : panne, menace de médiateur) |
|---|---|
| ![Formulaire de la démo](docs/images/demo-formulaire.png) | ![Résultat de la démo](docs/images/demo-resultat.png) |

La démo exécute la vraie chaîne d'après-appel en **test à blanc** : rien n'est écrit dans le CRM et aucun e-mail n'est envoyé. Le compte Aircall de démonstration n'ayant pas de numéro de téléphone, la voix ne peut pas être ouverte au public : la démo part de la transcription, et un LLM en extrait les 8 informations avec exactement les mêmes définitions que l'agent vocal.

Depuis un terminal, le simulateur du dépôt interroge la même chaîne :

```bash
python scripts/simuler_appel.py --scenario A03
python scripts/simuler_appel.py --tous
python scripts/simuler_appel.py --transcription "Client : Bonjour, ma voiture achetée chez vous est en panne..."
```

## Architecture

```mermaid
flowchart LR
    A[Appel entrant] --> S{Conseiller<br/>disponible<br/>en 15 s ?}
    S -- oui --> C[Conseiller]
    S -- non --> V[Agent vocal IA<br/>Aircall]
    V -- "webhook de fin d'appel<br/>8 variables + transcription" --> R[n8n : Réception Aircall<br/>jeton, dédoublonnage]
    R --> T[n8n : Traitement d'un appel<br/>normalisation, priorité P1-P4]
    T --> H[(HubSpot<br/>contact, tâche de rappel,<br/>note, ticket si réclamation)]
    V -. "avant de décrocher :<br/>contact par numéro (lecture)" .-> H
    T --> M[E-mail au chargé<br/>de clientèle]
    H --> L[n8n : relance horaire<br/>des rappels en retard]
    H --> W[n8n : rapport hebdomadaire<br/>des motifs]
    D[Démo publique<br/>et API de test] --> X[n8n : Extraction des variables<br/>LLM Groq] --> T
```

Un seul chemin de traitement sert aux vrais appels, au simulateur, à la démo et à l'évaluation : ce qui est montré est ce qui tournerait en production.

| Workflow n8n | Rôle |
|---|---|
| [UC2 – Réception Aircall](workflows/uc2_reception_aircall.json) | webhook réel : jeton vérifié, autres événements ignorés, dédoublonnage par appel, accusé de réception immédiat |
| [UC2 – Traitement d'un appel](workflows/uc2_traitement_appel.json) | normalisation, priorité, HubSpot (contact, tâche, note, ticket), alerte ; rien n'est écrit en test à blanc |
| [UC2 – Extraction des variables](workflows/uc2_extraction_variables.json) | transcription vers 8 variables, sortie au format JSON contraint (démo, API de test) |
| [UC2 – Démo publique](workflows/uc2_demo_publique.json) et [API de test](workflows/uc2_api_de_test.json) | points d'entrée publics en test à blanc, avec quota journalier |
| [UC2 – Rappels en retard](workflows/uc2_rappels_en_retard.json) | toutes les heures : relance des rappels non faits après leur échéance, une seule fois par rappel |
| [UC2 – Rapport hebdomadaire des motifs](workflows/uc2_rapport_hebdomadaire.json) | chaque lundi : motifs, priorités, rappels faits ou en retard, appels évitables |

Le workflow central, **Traitement d'un appel** : priorité calculée, arrêt en test à blanc ou pour un appel sans suite, contact cherché puis créé ou mis à jour, tâche de rappel et note, ticket pour une réclamation, alerte au chargé de clientèle.

![Workflow n8n : traitement d'un appel](docs/images/n8n-traitement-appel.png)

<details>
<summary>Les autres workflows</summary>

**Réception Aircall** : événement lu et contrôlé (jeton, type), doublon écarté, accusé de réception, puis traitement.

![Workflow n8n : réception Aircall](docs/images/n8n-reception-aircall.png)

**Extraction des variables** : la transcription passe par le LLM (Groq), qui renvoie les 8 variables.

![Workflow n8n : extraction des variables](docs/images/n8n-extraction-variables.png)

**Démo publique** et **API de test** : contrôles et quota, extraction, puis le même traitement que les vrais appels, en test à blanc.

![Workflow n8n : démo publique](docs/images/n8n-demo-publique.png)

![Workflow n8n : API de test](docs/images/n8n-api-de-test.png)

**Rappels en retard** et **rapport hebdomadaire** : lecture des tâches de rappel dans HubSpot, calcul, puis e-mail.

![Workflow n8n : rappels en retard](docs/images/n8n-rappels-en-retard.png)

![Workflow n8n : rapport hebdomadaire](docs/images/n8n-rapport-hebdomadaire.png)

</details>

Les workflows tournent sur la même instance n8n que le projet des réclamations (VPS, éditeur non exposé, seuls les chemins de webhooks et de formulaires sont publics) et réutilisent ses identifiants HubSpot, Groq et Gmail ainsi que son workflow d'alerte en cas d'erreur.

**Le code métier est testé hors de n8n.** La logique (normalisation, priorité, préparation des écritures, lecture des webhooks) est écrite une fois dans [workflows/code/lib_appel.js](workflows/code/lib_appel.js), couverte par 21 tests ([tests/lib_appel.test.mjs](tests/lib_appel.test.mjs)), puis insérée dans les nœuds par [scripts/assembler_workflows.py](scripts/assembler_workflows.py). Les workflows sont générés avec des identifiants stables : un nouvel import met à jour l'existant au lieu de le dupliquer.

## L'agent vocal

Configuration complète, rubrique par rubrique, dans [agent/configuration_agent.md](agent/configuration_agent.md) ; les 8 variables d'extraction dans [agent/variables.json](agent/variables.json), référence unique partagée par l'agent, n8n et l'évaluation.

- **Transparence** : l'agent annonce d'emblée qu'il est un assistant virtuel et que la demande est enregistrée pour être traitée (AI Act, RGPD).
- **Prudence** : ni prix, ni délai, ni statut de dossier, ni engagement commercial ; aucun avis juridique ou technique ; le créneau de rappel est présenté comme un souhait de l'appelant, jamais comme une promesse.
- **Client reconnu** : avant de décrocher, l'agent cherche le numéro appelant dans HubSpot (action Aircall Get Contact) ; si un contact est trouvé, il fait confirmer son nom au lieu de le demander. L'action ne fait que lire, et l'agent n'utilise que le prénom et le nom : il ne communique rien d'autre de la fiche. Les écritures dans HubSpot restent faites par n8n.
- **Priorité annoncée** : en cas d'urgence haute ou de demande d'humain, l'agent dit que la demande est prioritaire.
- **Sécurité** : il refuse les coordonnées bancaires et les informations de santé.

![Variables d'extraction configurées dans Aircall](docs/images/aircall-variables.png)

### Tests de l'agent

Faute de numéro, l'agent est testé avec l'outil **Simulations** d'Aircall : une IA joue l'appelant, un évaluateur vérifie 5 critères observables dans la conversation. Chaque échec a été analysé et corrigé, puis la correction validée sur plusieurs simulations ([historique](docs/simulations_aircall.md)) : **4 simulations sur 4 réussies** sur le scénario de réclamation depuis les dernières corrections, et **3 sur 3** sur un scénario qui vérifie l'usage de la base de connaissances (horaires de rappel, documents de reprise) sans jamais donner d'estimation de prix.

![Rapport de simulation Aircall du scénario de réclamation : 5 critères sur 5, historique des exécutions réussies](docs/images/aircall-simulation-a03-historique.png)

![Rapport de simulation Aircall du scénario de base de connaissances : 3 critères sur 3, après deux échecs corrigés](docs/images/aircall-simulation-faq-historique.png)

Une transcription complète, avec son analyse, est dans [data/transcriptions/](data/transcriptions/) : quand le client simulé demande si la réparation sera prise en charge gratuitement, l'agent répond qu'il n'a pas cette information et qu'un conseiller répondra.

## Priorité de rappel

Les niveaux P1 à P4 et leur correspondance avec les priorités HubSpot sont ceux du projet des réclamations ; les délais sont adaptés au téléphone. Un filet de mots-clés, repris du même projet, lit les **seules paroles de l'appelant** : un risque détecté s'impose même si l'extraction l'a manqué. Chaque mot-clé de P1 correspond à un critère de l'urgence haute donné à l'agent, si bien que les règles et les définitions disent la même chose.

| Priorité | Règle | Rappel sous |
|---|---|---|
| **P1** | urgence haute (véhicule immobilisé ou dangereux, document qui expire, client très mécontent), risque juridique (avocat, médiateur, DGCCRF…), risque de réputation (avis Google, réseaux sociaux…), question de sécurité ou demande explicite d'un humain | 2 h |
| **P2** | réclamation ou risque commercial (remboursement, annulation…) | 4 h |
| **P3** | urgence moyenne (problème réel ou attente, sans critère d'urgence haute) | 24 h |
| **P4** | demande d'information, de devis, de financement ou de reprise | 48 h |
| sans suite | erreur de numéro ou démarchage (motif « autre », ni nom, ni dossier, ni véhicule) : aucune écriture | — |

L'échéance part de l'heure de l'appel, pas de l'heure du traitement : un événement reçu en retard ne décale pas le délai.

## Ce que reçoit le chargé de clientèle

| Alerte après l'appel | Relance si le rappel est en retard |
|---|---|
| ![E-mail d'alerte P1](docs/images/email-alerte.png) | ![E-mail de relance](docs/images/email-relance.png) |

La relance réellement reçue dans Gmail, envoyée par le workflow des rappels en retard :

![Relance reçue dans Gmail : un rappel P3 en retard de 26 min](docs/images/email-relance-gmail.png)

Chaque lundi, le rapport des motifs fait ressortir les appels évitables :

![Rapport hebdomadaire des motifs d'appel](docs/images/email-rapport.png)

Dans HubSpot, chaque appel produit un contact (créé ou mis à jour par son numéro, jamais dupliqué), une **tâche de rappel** de type Appel avec son échéance et sa priorité, une **note de compte rendu** avec la transcription et, pour une réclamation, un **ticket** dans le pipeline existant, associé au contact.

![Fiche HubSpot d'un appelant : tâches de rappel et notes créées par n8n, ticket de réclamation P1 associé](docs/images/hubspot-contact.png)

## Résultats mesurés

Extraction des 8 variables et priorité, mesurées par [scripts/evaluer.py](scripts/evaluer.py) via l'API de test (même modèle et mêmes définitions que la démo) :

| Jeu | Rôle | Variables correctes | Priorité correcte |
|---|---|---|---|
| Étalonnage, premier passage (A01-A10) | mesure initiale | 75/80 (94 %) | 8/10 |
| Étalonnage après réglage ([rapport](docs/evaluation.md)) | a servi à préciser les définitions : score optimiste | 79/80 (99 %) | 10/10 |
| **Contrôle, jamais vu** (B01-B05, [rapport](docs/evaluation_controle.md)) | **mesure de généralisation** | **37/40 (92 %)** | **3/5** |

Durée de l'extraction et du traitement : 1 à 2,5 s par appel.

Les écarts du jeu de contrôle sont documentés : deux relèvent de définitions ambiguës (une erreur de facture est-elle urgente ? un démarcheur est-il « non client » ?), un troisième a révélé une incohérence de conception (une demande d'humain était classée P2 alors que sa définition en fait une urgence haute) : la règle a été corrigée **après** la mesure, et le rapport de contrôle est conservé tel que mesuré. Ce jeu ayant désormais été vu, une nouvelle mesure demanderait de nouveaux appels. La même cohérence a ensuite été appliquée à la menace d'avis public, passée en P1. D'un passage à l'autre, le score d'étalonnage varie de 78 à 80 sur 80 : l'écart restant (A05, « financement d'un achat » classé en achat) relève d'une frontière réellement floue entre deux motifs.

En production, c'est l'agent Aircall qui extrait les variables pendant l'appel ; le compte d'essai ne permet pas de mesurer son extraction. L'évaluation mesure la même tâche, avec les mêmes définitions, sur un autre modèle.

## Sécurité et fiabilité

| Risque | Réponse |
|---|---|
| Faux webhook | jeton secret vérifié (corps ou en-tête), conservé dans le `.env` du serveur ; sans jeton configuré, tout est refusé |
| Événement reçu deux fois | dédoublonnage par identifiant d'appel avant toute écriture (testé : le second envoi répond « doublon ») |
| Aircall qui attend la réponse | accusé de réception immédiat, le traitement continue ensuite |
| Format du webhook mal connu | lecture tolérante : variables en objet ou en liste clé / valeur, plusieurs noms de champs, autres événements ignorés |
| Appels réseau | relances automatiques seulement sur les opérations idempotentes (recherche, mise à jour) ; pas sur les créations, protégées par le dédoublonnage |
| Panne d'un workflow | workflow d'alerte par e-mail partagé avec le projet des réclamations |
| Démo publique | test à blanc forcé, 3 000 caractères maximum, quota journalier, contenu échappé dans les pages et les e-mails, transcription traitée comme une donnée et jamais comme une instruction |
| Éditeur n8n | non exposé à Internet : seuls `/webhook/` et `/form/` passent le reverse proxy |

## RGPD et AI Act

- **Information** : l'appelant apprend dès l'accueil qu'il parle à un assistant virtuel et que sa demande est enregistrée pour être traitée.
- **Minimisation** : seules les informations utiles au rappel sont collectées ; l'agent refuse coordonnées bancaires et données de santé. Pour reconnaître un client, il n'utilise de la fiche HubSpot que le prénom et le nom, et l'intégration a été installée sans aucune autorisation facultative (notamment sans l'export du CRM).
- **Conservation** : en production, à fixer avec le responsable de traitement. Proposition : historique d'exécution n8n (qui contient les transcriptions) limité à 14 jours, contacts sans suite commerciale supprimés 3 ans après le dernier contact (recommandation de la CNIL pour les prospects).
- **Contrôle humain** : l'IA qualifie et priorise, un conseiller rappelle et décide ; les règles de priorité sont explicites et auditables (règles appliquées affichées dans la tâche, la note et l'alerte).
- **Données fictives** uniquement, dans le dépôt comme dans la démo.

## Limites et prochaines étapes

- **Numéro Aircall** : le compte d'essai n'en fournit pas ; le scénario de débordement (15 s de sonnerie puis l'agent) est documenté, prêt à être branché sur un compte avec numéro.
- **Format exact du webhook** : Aircall documente les événements `ai_voice_agent.*` sans en publier le contenu détaillé ; la lecture est tolérante, et le premier appel réel permettra de figer le format (le simulateur produit l'enveloppe supposée).
- **Assignation des tâches** : prévue (`HUBSPOT_OWNER_ID`), mais la clé HubSpot de démonstration n'a pas le droit de lire la liste des utilisateurs ; les tâches sont aujourd'hui non assignées.
- **Reconnaissance du client avant l'appel** : action configurée (intégration HubSpot installée, contact fictif de test), mais non démontrable pendant l'essai : le test d'appel passe par le micro du navigateur et les simulations ne permettent pas de saisir un numéro appelant. Seul le parcours sans contact trouvé est vérifié ; le test complet viendra avec le numéro Aircall.
- **Évaluation** : 15 appels écrits à la main ; un échantillon d'appels réels anonymisés serait la vraie mesure.

## Structure du dépôt

```text
agent/        configuration de l'agent Aircall, 8 variables, base de connaissances
data/         15 scénarios étiquetés (étalonnage et contrôle), transcription réelle, résultats d'évaluation
docs/         historique des simulations Aircall, rapports d'évaluation, captures
workflows/    workflows n8n à importer, et code métier testé (code/lib_appel.js)
scripts/      assemblage des workflows, simulateur de webhooks, évaluation
tests/        tests de la logique (Node.js) et des scripts (pytest)
```

## Installation

Sur une instance n8n disposant des identifiants Groq, HubSpot (contacts, tâches, notes, tickets) et SMTP :

```bash
python scripts/assembler_workflows.py                 # régénère workflows/*.json
n8n import:workflow --separate --input=workflows      # puis publier chaque workflow
```

Variables d'environnement de l'instance : `AIRCALL_WEBHOOK_TOKEN`, `EXPEDITEUR_EMAIL`, `CONSEILLER_EMAIL` (ou `VALIDATEUR_EMAIL`), `HUBSPOT_URL_TICKETS`, `HUBSPOT_OWNER_ID` (facultatif). Côté Aircall, le webhook pointe vers `/webhook/aircall-appel` avec l'événement `ai_voice_agent.summary`.

Tests et évaluation :

```bash
python -m venv .venv && .venv/Scripts/activate        # ou source .venv/bin/activate
pip install -r requirements.txt
node --test tests/lib_appel.test.mjs                  # logique métier
python -m pytest -q                                   # simulateur et évaluation
python scripts/evaluer.py --jeu controle              # évaluation sur l'API de test
```

---

**Auteur** : Martial GADJEU | Data & AI Engineer · [LinkedIn](https://www.linkedin.com/in/martial-gadjeu-4a95804b/) · [GitHub](https://github.com/GuyMartial24) · [guykameni@gmail.com](mailto:guykameni@gmail.com)
