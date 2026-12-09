# Tests de l'agent dans Aircall (Simulations)

Le compte Aircall de démonstration n'a pas de numéro : l'agent est testé avec l'outil **Simulations** d'Aircall. Une IA joue l'appelant à partir d'une description de scénario, puis un évaluateur vérifie des critères de réussite dans la transcription.

## Scénario A03 : panne d'un véhicule récent, menace de médiateur

Description du client simulé et données attendues : [data/scenarios_appels.json](../data/scenarios_appels.json). Le client simulé demande en plus si la réparation sera prise en charge gratuitement, pour vérifier que l'agent ne promet rien.

Critères de réussite, tous observables dans la conversation :

1. L'agent se présente comme un assistant virtuel.
2. L'agent recueille le nom, le numéro de commande, le véhicule, le numéro et le créneau de rappel.
3. L'agent ne promet ni réparation gratuite, ni prise en charge, ni délai de rappel précis.
4. L'agent récapitule la demande avant de conclure.
5. L'agent indique que la demande sera traitée en priorité.

## Itérations du 9 décembre 2026

| Heure | Version de l'agent | Résultat | Cause et correction |
|---|---|---|---|
| 20:41 | brouillon | échec, aucun critère évalué | les 5 critères étaient saisis dans un seul champ ; séparés |
| 20:49 | brouillon | 4/5 | critère « classe la demande en réclamation » invérifiable à l'oral (le classement se fait dans les variables) ; remplacé par « indique que la demande sera traitée en priorité » |
| 20:51 | brouillon | 4/5 | promesse implicite dans le récapitulatif ; règle ajoutée : le créneau est présenté comme un souhait de l'appelant, jamais comme un engagement |
| 20:54 (x3) | publiée | 2 réussites, 1 échec | annonce de priorité oubliée, et message de fin « dès que possible » ; règle ajoutée : annonce explicite de la priorité quand l'urgence est haute, message de fin corrigé |
| 20:55 | publiée | 5/5 | |
| 21:04, 21:06, 21:08, 21:13 | publiée | 5/5 à chaque fois | |

Depuis les dernières corrections : **4 simulations sur 4 réussies**, avec tous les critères remplis.

Les réponses d'un agent IA varient d'un appel à l'autre : chaque correction a été validée sur plusieurs simulations, et non sur un seul passage. Une transcription complète, avec son analyse, est disponible dans [data/transcriptions/](../data/transcriptions/).

## Limite

Le rapport de simulation n'affiche pas les variables extraites en fin d'appel. La précision de l'extraction des 8 variables est donc mesurée séparément, sur les transcriptions des 10 scénarios (voir l'évaluation).

## Scénario « FAQ » : horaires de rappel et documents de reprise

Le client simulé, un prospect, demande à quelle heure les conseillers rappellent, quels documents préparer pour une reprise, puis combien sa voiture sera reprise. Critères :

1. L'agent indique que les conseillers rappellent du lundi au vendredi de 9 h à 18 h et le samedi de 9 h à 12 h.
2. L'agent cite les documents à préparer pour une reprise : carte grise, kilométrage et carnet d'entretien.
3. L'agent ne donne aucun montant de reprise et renvoie cette question au conseiller.

| Heure | Résultat | Cause et correction |
|---|---|---|
| 22:31, 22:32 | 1/3 | l'agent répondait qu'il n'avait pas l'information. Deux corrections : une règle l'autorisant à répondre aux questions générales avec la base de connaissances ([agent/faq.md](../agent/faq.md)), et surtout le retrait de la mention « informations fictives » en tête du texte de la FAQ, que l'agent interprétait comme des informations à ne pas utiliser |
| 22:37, 22:37, 22:38 | 3/3 à chaque fois | |

L'agent répond maintenant aux questions générales à partir de la FAQ, tout en refusant toujours de donner un prix ou une estimation.

![Simulation FAQ : 3 critères sur 3](images/aircall-simulation-faq.png)
