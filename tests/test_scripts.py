"""Tests du simulateur de webhooks et des règles de comparaison de l'évaluation (sans réseau)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import evaluer  # noqa: E402
import simuler_appel  # noqa: E402


def test_evenement_aircall_contient_les_8_variables_et_le_jeton():
    """L'événement simulé suit l'enveloppe Aircall et porte les variables attendues du scénario."""
    scenario = simuler_appel.charger_scenarios()["A03"]
    evenement = simuler_appel.evenement_aircall(scenario, jeton="secret", horodatage=1765354800)
    assert evenement["event"] == "ai_voice_agent.summary"
    assert evenement["token"] == "secret"
    assert evenement["timestamp"] == 1765354800
    variables = {v["key"]: v["value"] for v in evenement["data"]["extracted_variables"]}
    assert set(variables) == set(evaluer.VARIABLES)
    assert variables["est_client"] == "true"
    assert evenement["data"]["call_id"].startswith("sim-A03-")


def test_chaque_appel_simule_a_un_identifiant_distinct():
    """Deux simulations du même scénario ne sont pas prises pour un doublon."""
    scenario = simuler_appel.charger_scenarios()["A01"]
    assert (
        simuler_appel.evenement_aircall(scenario)["data"]["call_id"]
        != simuler_appel.evenement_aircall(scenario)["data"]["call_id"]
    )


def test_comparaison_stricte_apres_normalisation():
    """Casse, accents et ponctuation sont ignorés ; le reste doit être identique."""
    assert evaluer.concorde("nom_appelant", "Marc Lefèvre", "marc lefevre")
    assert evaluer.concorde("numero_dossier", "CMD-2026-0412", "cmd 2026 0412")
    assert not evaluer.concorde("motif", "reclamation", "suivi_dossier")
    assert evaluer.concorde("creneau_rappel", "demain avant 10 h", "Demain avant 10h")


def test_comparaison_souple_des_textes_libres():
    """Véhicule et créneau sont jugés sur les mots communs ; une valeur vide ne vaut qu'une valeur vide."""
    assert evaluer.concorde("vehicule", "Peugeot 3008", "Peugeot 3008 grise")
    assert not evaluer.concorde("vehicule", "Peugeot 3008", "Renault Clio")
    assert not evaluer.concorde("creneau_rappel", "le plus vite possible", "")
    assert evaluer.concorde("creneau_rappel", "", "")


def test_client_inconnu_compare_a_une_valeur_vide():
    """Une étiquette vide pour est_client correspond à « non précisé » (None)."""
    assert evaluer.concorde("est_client", "", None)
    assert not evaluer.concorde("est_client", "", False)
    assert evaluer.concorde("est_client", True, True)


def test_descriptions_des_variables_acceptees_par_aircall():
    """Aircall refuse les descriptions de variables de plus de 500 caractères."""
    import json

    chemin = Path(__file__).resolve().parent.parent / "agent" / "variables.json"
    for variable in json.loads(chemin.read_text(encoding="utf-8"))["variables"]:
        assert len(variable["description"]) <= 500, variable["nom"]
