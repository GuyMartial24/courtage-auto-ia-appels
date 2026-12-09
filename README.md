# Agent vocal IA de débordement pour un négociant automobile

Quand aucun conseiller ne décroche, un agent vocal IA (Aircall AI Voice Agent) prend l'appel, recueille la demande et les informations de rappel. n8n reçoit le compte rendu de l'appel, calcule une priorité, crée le contact, la tâche de rappel et, pour une réclamation, un ticket dans HubSpot, puis alerte le bon chargé de clientèle et relance les rappels en retard.

Ce projet complète [courtage-auto-ia-reclamations](https://github.com/GuyMartial24/courtage-auto-ia-reclamations) : une réclamation reçue par téléphone arrive dans le même pipeline de tickets, avec les mêmes niveaux de priorité, qu'une réclamation reçue par e-mail.

> Projet en construction. Toutes les données sont fictives.

## Contenu actuel

| Chemin | Rôle |
|---|---|
| [agent/configuration_agent.md](agent/configuration_agent.md) | configuration de l'agent Aircall : accueil, instructions, règles, transfert, paramètres d'appel |
| [agent/variables.json](agent/variables.json) | les 8 variables extraites en fin d'appel (référence pour l'agent, n8n et l'évaluation) |
| [agent/faq.md](agent/faq.md) | base de connaissances de l'agent, sans prix ni délai |
| [data/scenarios_appels.json](data/scenarios_appels.json) | 10 appels fictifs étiquetés, pour les tests vocaux, la démo et l'évaluation |
