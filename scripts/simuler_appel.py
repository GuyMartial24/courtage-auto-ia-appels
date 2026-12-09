"""Simule un appel pris par l'agent vocal, sans téléphone ni compte Aircall.

Deux modes :

- par défaut, l'API de test publique (aucune écriture) : le scénario est envoyé à
  /webhook/appel-test, un LLM extrait les 8 variables de la transcription, puis le
  traitement s'exécute en test à blanc. Utilisable par tout visiteur du dépôt :

      python scripts/simuler_appel.py --scenario A03
      python scripts/simuler_appel.py --transcription "Client : Bonjour, ..."

- --format-aircall : construit l'événement ai_voice_agent.summary qu'enverrait Aircall
  (variables déjà extraites par l'agent) et l'écrit dans un fichier, ou l'envoie au webhook
  de réception réel si le jeton est fourni par la variable d'environnement
  AIRCALL_WEBHOOK_TOKEN. Ce mode écrit dans le CRM : réservé à l'exploitant.

      python scripts/simuler_appel.py --scenario A03 --format-aircall --sortie appel.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import uuid
from pathlib import Path

import httpx

RACINE = Path(__file__).resolve().parent.parent
SCENARIOS = RACINE / "data" / "scenarios_appels.json"
URL_DEMO = "https://courtage-auto-demo.duckdns.org"
JETON_FICTIF = "__JETON__"


def charger_scenarios() -> dict[str, dict]:
    """Scénarios étiquetés, indexés par identifiant (A01 à A10)."""
    donnees = json.loads(SCENARIOS.read_text(encoding="utf-8"))
    return {s["id"]: s for s in donnees["scenarios"]}


def en_texte(valeur: object) -> str:
    """Valeur d'une variable telle que l'agent Aircall la transmet : du texte (booléens en true / false)."""
    if isinstance(valeur, bool):
        return str(valeur).lower()
    return "" if valeur is None else str(valeur)


def evenement_aircall(scenario: dict, jeton: str = JETON_FICTIF, horodatage: int | None = None) -> dict:
    """Événement ai_voice_agent.summary au format supposé d'Aircall, variables déjà extraites par l'agent.

    Le détail de ce format n'est pas publié par Aircall : le workflow de réception accepte
    plusieurs variantes (variables en objet ou en liste clé / valeur, plusieurs noms de champs).
    """
    session = f"sim-{scenario['id']}-{uuid.uuid4().hex[:8]}"
    return {
        "resource": "ai_voice_agent",
        "event": "ai_voice_agent.summary",
        "timestamp": horodatage if horodatage is not None else int(time.time()),
        "token": jeton,
        "source": "simulateur",
        "data": {
            "ai_voice_agent_session_id": session,
            "call_id": session,
            "caller_number": scenario["numero_appelant"],
            "transcript": [{"role": "customer", "text": r} for r in scenario["repliques_appelant"]],
            "summary": scenario["titre"],
            "extracted_variables": [
                {"key": cle, "value": en_texte(valeur)} for cle, valeur in scenario["attendu"].items()
            ],
        },
    }


def appeler_api_de_test(client: httpx.Client, url: str, corps: dict) -> dict:
    """Envoie un appel à l'API de test publique et renvoie sa réponse JSON."""
    reponse = client.post(f"{url}/webhook/appel-test", json=corps, timeout=120)
    try:
        return reponse.json()
    except ValueError:
        return {"statut": "erreur", "message": f"réponse HTTP {reponse.status_code} illisible"}


def afficher(resultat: dict) -> None:
    """Affiche le résultat d'une simulation de façon lisible dans un terminal."""
    if resultat.get("statut") in ("refus", "indisponible", "erreur"):
        print(f"  {resultat.get('statut')} : {resultat.get('message')}")
        return
    v, p = resultat["variables"], resultat["priorite"]
    print(
        f"  Priorité {p['code']} ({p['libelle']}), rappel sous {p['delai_rappel_h']} h"
        + ("  [classé sans suite]" if resultat.get("statut") == "sans_suite" else "")
    )
    for cle, valeur in v.items():
        if cle != "numero_rappel_e164":
            print(f"    {cle:<16} {valeur}")
    for regle in p["regles"]:
        print(f"    - {regle}")


def main() -> int:
    """Point d'entrée : lit les options, lance la ou les simulations, affiche les résultats."""
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--scenario", help="identifiant du scénario (A01 à A10)")
    parser.add_argument("--tous", action="store_true", help="enchaîne les 10 scénarios (API de test)")
    parser.add_argument("--transcription", help="transcription libre, une réplique « Client : ... » par ligne")
    parser.add_argument("--url", default=URL_DEMO, help=f"adresse de l'instance n8n (défaut : {URL_DEMO})")
    parser.add_argument("--format-aircall", action="store_true", help="construit l'événement au format Aircall")
    parser.add_argument("--sortie", help="avec --format-aircall : écrit l'événement dans ce fichier (sans l'envoyer)")
    parser.add_argument("--pause", type=float, default=20, help="pause entre deux scénarios avec --tous (quota du LLM)")
    parser.add_argument(
        "--il-y-a",
        type=float,
        default=0,
        metavar="HEURES",
        help="avec --format-aircall : appel daté d'il y a N heures (pour tester les relances)",
    )
    args = parser.parse_args()
    scenarios = charger_scenarios()

    if args.format_aircall:
        if not args.scenario or args.scenario.upper() not in scenarios:
            parser.error("--format-aircall demande --scenario A01 à A10")
        jeton = os.environ.get("AIRCALL_WEBHOOK_TOKEN", "")
        horodatage = int(time.time() - args.il_y_a * 3600)
        evenement = evenement_aircall(scenarios[args.scenario.upper()], jeton or JETON_FICTIF, horodatage)
        if args.sortie or not jeton:
            chemin = Path(args.sortie or f"evenement_{args.scenario.upper()}.json")
            evenement["token"] = JETON_FICTIF
            chemin.write_text(json.dumps(evenement, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"Événement écrit dans {chemin} (jeton à remplacer par celui du serveur)")
            return 0
        with httpx.Client() as client:
            reponse = client.post(f"{args.url}/webhook/aircall-appel", json=evenement, timeout=60)
        print(f"HTTP {reponse.status_code} : {reponse.text}")
        return 0 if reponse.is_success else 1

    with httpx.Client() as client:
        if args.transcription:
            print("Transcription libre")
            afficher(appeler_api_de_test(client, args.url, {"transcription": args.transcription}))
            return 0
        identifiants = list(scenarios) if args.tous else [(args.scenario or "").upper()]
        for rang, identifiant in enumerate(identifiants):
            if identifiant not in scenarios:
                parser.error("indiquez --scenario A01 à A10, --tous ou --transcription")
            if rang:
                time.sleep(args.pause)
            print(f"{identifiant} – {scenarios[identifiant]['titre']}")
            afficher(appeler_api_de_test(client, args.url, {"scenario": identifiant}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
