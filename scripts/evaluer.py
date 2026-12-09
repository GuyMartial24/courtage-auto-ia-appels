"""Évalue l'extraction des 8 variables et la priorité sur les 10 appels étiquetés (F10).

Chaque scénario est envoyé à l'API de test publique (aucune écriture) : un LLM extrait les
variables de la transcription, puis le traitement calcule la priorité. Les valeurs obtenues
sont comparées aux valeurs attendues de data/scenarios_appels.json.

Écrit :
- data/resultats_evaluation.json : le détail de chaque appel ;
- docs/evaluation.md : le rapport (précision par variable, écarts, durées).

Lancement : python scripts/evaluer.py [--url https://...] [--pause 20]
La pause entre deux appels respecte le quota gratuit du LLM (8 000 jetons par minute).
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
import time
import unicodedata
from datetime import datetime
from pathlib import Path

import httpx

RACINE = Path(__file__).resolve().parent.parent
# Deux jeux : « etalonnage » (A01-A10, ayant servi à préciser les définitions) et « controle »
# (B01-B05, écrits ensuite et jamais utilisés pour les ajuster)
JEUX = {
    "etalonnage": ("scenarios_appels.json", "resultats_evaluation.json", "evaluation.md"),
    "controle": ("scenarios_controle.json", "resultats_evaluation_controle.json", "evaluation_controle.md"),
}
URL_DEMO = "https://courtage-auto-demo.duckdns.org"
VARIABLES = [
    "nom_appelant",
    "est_client",
    "numero_dossier",
    "motif",
    "vehicule",
    "urgence",
    "numero_rappel",
    "creneau_rappel",
]
# Variables en texte libre : comparées par mots communs plutôt qu'à l'identique
LIBRES = {"vehicule", "creneau_rappel"}


def simplifier(valeur: object) -> str:
    """Texte comparable : minuscules, sans accents, sans ponctuation ni espaces multiples."""
    texte = unicodedata.normalize("NFD", str(valeur if valeur is not None else "")).lower()
    texte = "".join(c for c in texte if unicodedata.category(c) != "Mn")
    texte = re.sub(r"(\d)\s*h\b", r"\1h", texte)
    return re.sub(r"\s+", " ", re.sub(r"[^\w]+", " ", texte)).strip()


def concorde(variable: str, attendu: object, obtenu: object) -> bool:
    """Vrai si la valeur obtenue correspond à la valeur attendue pour cette variable."""
    if variable == "est_client":
        attendu = None if attendu == "" else attendu
        return attendu == obtenu
    a, o = simplifier(attendu), simplifier(obtenu)
    if variable in LIBRES:
        if not a or not o:
            return a == o
        mots_a, mots_o = set(a.split()), set(o.split())
        return mots_a <= mots_o or mots_o <= mots_a or len(mots_a & mots_o) / len(mots_a) >= 0.6
    return a == o


def evaluer_scenario(client: httpx.Client, url: str, scenario: dict, par_transcription: bool) -> dict:
    """Envoie un scénario à l'API de test et compare le résultat aux valeurs attendues.

    Les scénarios d'étalonnage sont connus de l'API (envoi de leur identifiant) ; ceux du jeu
    de contrôle sont envoyés en transcription libre, comme le ferait un visiteur.
    """
    if par_transcription:
        corps = {
            "transcription": "\n".join(f"Client : {r}" for r in scenario["repliques_appelant"]),
            "numero_appelant": scenario["numero_appelant"],
        }
    else:
        corps = {"scenario": scenario["id"]}
    debut = time.perf_counter()
    reponse = client.post(f"{url}/webhook/appel-test", json=corps, timeout=180)
    duree = round(time.perf_counter() - debut, 2)
    resultat = reponse.json() if reponse.content else {}
    if resultat.get("statut") in (None, "refus", "indisponible"):
        erreur = resultat.get("message", f"HTTP {reponse.status_code}")
        return {"id": scenario["id"], "erreur": erreur, "duree_s": duree}
    obtenues = resultat["variables"]
    priorite = "sans_suite" if resultat.get("statut") == "sans_suite" else resultat["priorite"]["code"]
    comparaison = {
        v: {
            "attendu": scenario["attendu"][v],
            "obtenu": obtenues.get(v),
            "ok": concorde(v, scenario["attendu"][v], obtenues.get(v)),
        }
        for v in VARIABLES
    }
    return {
        "id": scenario["id"],
        "titre": scenario["titre"],
        "duree_s": duree,
        "variables": comparaison,
        "priorite": {
            "attendue": scenario["priorite_attendue"],
            "obtenue": priorite,
            "ok": priorite == scenario["priorite_attendue"],
            "regles": resultat["priorite"]["regles"],
        },
    }


def rapport(resultats: list[dict], modele: str, jeu: str) -> str:
    """Rapport Markdown : précision par variable, priorité, écarts détaillés, durées."""
    valides = [r for r in resultats if "erreur" not in r]
    fichier = JEUX[jeu][0]
    titre = (
        "Évaluation sur le jeu de contrôle"
        if jeu == "controle"
        else "Évaluation de l'extraction et de la priorisation (jeu d'étalonnage)"
    )
    presentation = (
        "Ces appels ont été écrits après le réglage des définitions et n'ont jamais servi à les ajuster : "
        "ils mesurent la généralisation."
        if jeu == "controle"
        else "Ces appels ont servi à préciser les définitions de l'urgence et du créneau après un premier passage "
        "(75/80 variables, 8/10 priorités) : le score ci-dessous est donc optimiste. Le "
        "[jeu de contrôle](evaluation_controle.md) mesure la généralisation sur des appels jamais vus."
    )
    lignes = [
        f"# {titre}",
        "",
        f"Généré le {datetime.now():%d/%m/%Y à %H:%M} par [scripts/evaluer.py](../scripts/evaluer.py), "
        f"sur les {len(resultats)} appels étiquetés de [data/{fichier}](../data/{fichier}).",
        "",
        presentation,
        "",
        f"Chaque transcription est envoyée à l'API de test (test à blanc). Un LLM ({modele}, via Groq) extrait les "
        "8 variables avec les mêmes définitions que l'agent Aircall ([agent/variables.json](../agent/variables.json)), "
        "puis les règles calculent la priorité. Les transcriptions ne contiennent que les répliques de l'appelant.",
        "",
        "## Précision par variable",
        "",
        "| Variable | Correctes | Précision |",
        "|---|---|---|",
    ]
    for v in VARIABLES:
        ok = sum(r["variables"][v]["ok"] for r in valides)
        lignes.append(f"| `{v}` | {ok}/{len(valides)} | {round(100 * ok / len(valides)) if valides else 0} % |")
    toutes = sum(r["variables"][v]["ok"] for r in valides for v in VARIABLES)
    ok_prio = sum(r["priorite"]["ok"] for r in valides)
    lignes += [
        f"| **Ensemble des variables** | **{toutes}/{len(valides) * len(VARIABLES)}** | "
        f"**{round(100 * toutes / (len(valides) * len(VARIABLES))) if valides else 0} %** |",
        "",
        "## Priorité de rappel",
        "",
        f"Priorité correcte (P1 à P4, ou classement sans suite) : **{ok_prio}/{len(valides)}**.",
        "",
        "| Appel | Attendue | Obtenue | Règles appliquées |",
        "|---|---|---|---|",
    ]
    for r in valides:
        p = r["priorite"]
        lignes.append(
            f"| {r['id']} | {p['attendue']} | {p['obtenue']}{'' if p['ok'] else ' (écart)'} | "
            f"{' ; '.join(p['regles'])} |"
        )
    ecarts = [(r["id"], v, d) for r in valides for v, d in r["variables"].items() if not d["ok"]]
    lignes += ["", "## Écarts d'extraction", ""]
    if ecarts:
        lignes += ["| Appel | Variable | Attendu | Obtenu |", "|---|---|---|---|"]
        lignes += [f"| {i} | `{v}` | {d['attendu']!s} | {d['obtenu']!s} |" for i, v, d in ecarts]
    else:
        lignes.append("Aucun écart.")
    durees = [r["duree_s"] for r in valides]
    lignes += [
        "",
        "## Durée",
        "",
        f"Aller-retour complet de l'API (extraction puis traitement) : médiane {statistics.median(durees):.1f} s, "
        f"de {min(durees):.1f} à {max(durees):.1f} s."
        if durees
        else "Aucune mesure.",
        "",
        "## Limites",
        "",
        "- 10 appels : un ordre de grandeur, pas une mesure statistique. Les réponses d'un LLM varient d'un passage "
        "à l'autre.",
        "- En production, c'est l'agent Aircall qui extrait les variables, pendant l'appel. Le compte d'essai sans "
        "numéro ne permet pas de mesurer son extraction : cette évaluation mesure la même tâche, avec les mêmes "
        "définitions, sur un autre modèle.",
        "- Les variables en texte libre (`vehicule`, `creneau_rappel`) sont jugées sur les mots communs, les autres à "
        "l'identique après normalisation (casse, accents, ponctuation).",
    ]
    erreurs = [r for r in resultats if "erreur" in r]
    if erreurs:
        lignes += ["", "## Appels non évalués", ""] + [f"- {r['id']} : {r['erreur']}" for r in erreurs]
    return "\n".join(lignes) + "\n"


def main() -> int:
    """Lance l'évaluation complète et écrit le détail et le rapport."""
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--url", default=URL_DEMO, help=f"adresse de l'instance n8n (défaut : {URL_DEMO})")
    parser.add_argument("--pause", type=float, default=20, help="pause entre deux appels, en secondes")
    parser.add_argument("--modele", default="openai/gpt-oss-120b", help="modèle indiqué dans le rapport")
    parser.add_argument("--jeu", choices=list(JEUX), default="etalonnage", help="jeu de scénarios à évaluer")
    args = parser.parse_args()

    nom_scenarios, nom_resultats, nom_rapport = JEUX[args.jeu]
    resultats_chemin = RACINE / "data" / nom_resultats
    rapport_chemin = RACINE / "docs" / nom_rapport
    scenarios = json.loads((RACINE / "data" / nom_scenarios).read_text(encoding="utf-8"))["scenarios"]
    resultats = []
    with httpx.Client() as client:
        for rang, scenario in enumerate(scenarios):
            if rang:
                time.sleep(args.pause)
            resultat = evaluer_scenario(client, args.url, scenario, par_transcription=args.jeu == "controle")
            if "erreur" in resultat:
                print(f"{scenario['id']} : non évalué ({resultat['erreur']})")
            else:
                ok = sum(d["ok"] for d in resultat["variables"].values())
                print(
                    f"{scenario['id']} : {ok}/8 variables, priorité {resultat['priorite']['obtenue']} "
                    f"({'ok' if resultat['priorite']['ok'] else 'écart'}), {resultat['duree_s']} s"
                )
            resultats.append(resultat)

    # Fins de ligne LF, quel que soit le système (le dépôt est en LF)
    contenu = json.dumps(resultats, ensure_ascii=False, indent=2) + "\n"
    resultats_chemin.write_text(contenu, encoding="utf-8", newline="\n")
    rapport_chemin.write_text(rapport(resultats, args.modele, args.jeu), encoding="utf-8", newline="\n")
    print(f"Rapport : {rapport_chemin.relative_to(RACINE)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
