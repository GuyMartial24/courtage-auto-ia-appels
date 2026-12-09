// Tests de la logique métier des workflows (workflows/code/lib_appel.js), hors de n8n.
// Lancement : node --test tests/

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const code = readFileSync(new URL('../workflows/code/lib_appel.js', import.meta.url), 'utf8');
const lib = new Function(`${code}; return { normaliserTelephone, normaliserVariables, calculerPriorite,
  preparerActions, preparerAlerte, lireEvenementAircall, controlerDemande, transcriptionScenario, echapperHtml };`)();
const { scenarios } = JSON.parse(readFileSync(new URL('../data/scenarios_appels.json', import.meta.url), 'utf8'));


test('téléphone : formats français acceptés, le reste refusé', () => {
  assert.deepEqual(lib.normaliserTelephone('06 39 98 00 03'), { national: '06 39 98 00 03', e164: '+33639980003' });
  assert.equal(lib.normaliserTelephone('+33 6 39 98 00 03').national, '06 39 98 00 03');
  assert.equal(lib.normaliserTelephone('0033639980003').national, '06 39 98 00 03');
  assert.equal(lib.normaliserTelephone('12345'), null);
  assert.equal(lib.normaliserTelephone('ce numéro'), null);
});

test('variables : synonymes, booléen, repli sur le numéro appelant', () => {
  const { variables, controles } = lib.normaliserVariables({
    nom_appelant: ' Jean Martin ', est_client: 'oui', numero_dossier: 'cmd-2026-0412',
    motif: 'Réclamation sur ma commande', urgence: 'Élevée', numero_rappel: 'ce numéro', creneau_rappel: 'demain',
  }, '+33639980003');
  assert.equal(variables.nom_appelant, 'Jean Martin');
  assert.equal(variables.est_client, true);
  assert.equal(variables.numero_dossier, 'CMD-2026-0412');
  assert.equal(variables.motif, 'reclamation');
  assert.equal(variables.urgence, 'haute');
  assert.equal(variables.numero_rappel, '06 39 98 00 03');
  assert.equal(controles.length, 1, 'seul le motif reformulé est signalé');
});

test('variables : numéro de rappel invalide signalé, motif et urgence par défaut', () => {
  const { variables, controles } = lib.normaliserVariables({ numero_rappel: '06 12' }, '');
  assert.equal(variables.motif, 'autre');
  assert.equal(variables.urgence, 'moyenne');
  assert.equal(variables.numero_rappel, '');
  assert.ok(controles.some((c) => c.includes('invalide')));
  assert.ok(controles.some((c) => c.includes('aucun numéro')));
});

for (const scenario of scenarios) {
  test(`priorité du scénario ${scenario.id} (${scenario.titre})`, () => {
    const { variables } = lib.normaliserVariables(scenario.attendu, scenario.numero_appelant);
    const priorite = lib.calculerPriorite(variables, lib.transcriptionScenario(scenario));
    // Priorité attendue lue dans le jeu étiqueté (même référence que l'évaluation)
    const attendue = scenario.priorite_attendue;
    assert.equal(priorite.sans_suite, attendue === 'sans_suite', priorite.regles.join(' | '));
    if (attendue !== 'sans_suite') assert.equal(priorite.code, attendue, priorite.regles.join(' | '));
  });
}

test('le filet de mots-clés ne lit que les paroles de l\'appelant', () => {
  const variables = lib.normaliserVariables({ motif: 'achat', urgence: 'basse', nom_appelant: 'A' }, '').variables;
  const transcription = 'Agent : Je ne peux pas, un conseiller vous rappellera, pas de plainte possible.\nClient : Merci.';
  assert.equal(lib.calculerPriorite(variables, transcription).code, 'P4');
});

test('une demande d\'humain ou une menace d\'avis rend l\'appel prioritaire', () => {
  const variables = lib.normaliserVariables({ motif: 'suivi', urgence: 'moyenne', nom_appelant: 'A' }, '').variables;
  assert.equal(lib.calculerPriorite(variables, 'Client : Je veux parler à quelqu\'un, pas à un robot').code, 'P1');
  assert.equal(lib.calculerPriorite(variables, 'Client : Je préfère parler à une vraie personne').code, 'P1');
  assert.equal(lib.calculerPriorite(variables, 'Client : Je vais mettre un avis Google').code, 'P2');
  assert.equal(lib.calculerPriorite(variables, 'Client : Mon avocat va vous écrire').code, 'P1');
});

test('actions : tâche à l\'échéance de la priorité, ticket seulement pour une réclamation', () => {
  const scenario = scenarios.find((s) => s.id === 'A03');
  const { variables, controles } = lib.normaliserVariables(scenario.attendu, scenario.numero_appelant);
  const priorite = lib.calculerPriorite(variables, lib.transcriptionScenario(scenario));
  const maintenant = Date.parse('2026-12-10T08:00:00Z');
  const appel = { call_id: 'test-1', source: 'simulateur', recu_le: '2026-12-10T08:00:00Z', transcription: '' };
  const prep = lib.preparerActions(appel, variables, priorite, controles, { maintenant, ownerId: 42 });

  assert.equal(prep.tache.properties.hs_timestamp, String(maintenant + 2 * 3600 * 1000));
  assert.equal(prep.tache.properties.hs_task_priority, 'HIGH');
  assert.equal(prep.tache.properties.hubspot_owner_id, '42');
  assert.match(prep.tache.properties.hs_task_subject, /^Rappel P1 · Réclamation · Jean Martin \(Peugeot 3008\)$/);
  assert.equal(prep.ticket.properties.hs_pipeline, '0');
  assert.deepEqual(prep.contact.properties, { firstname: 'Jean', lastname: 'Martin', phone: '+33639980003' });
  assert.equal(prep.contact.cycle_de_vie, 'customer');

  const suivi = lib.normaliserVariables({ ...scenario.attendu, motif: 'suivi_dossier' }, '').variables;
  assert.equal(lib.preparerActions(appel, suivi, priorite, [], { maintenant }).ticket, null);
});

test('alerte : le contenu fourni par l\'appelant est échappé', () => {
  const variables = lib.normaliserVariables({ nom_appelant: '<script>x</script>', motif: 'achat' }, '0639980001').variables;
  const priorite = lib.calculerPriorite(variables, '');
  const prep = lib.preparerActions({ call_id: 'c', source: 'demo' }, variables, priorite, []);
  const { html } = lib.preparerAlerte(variables, priorite, prep, [], { contact: 'https://exemple.test/1' });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('webhook Aircall : jeton vérifié, autres événements ignorés', () => {
  const corps = { event: 'ai_voice_agent.summary', token: 'secret', data: { call_id: 1 } };
  assert.equal(lib.lireEvenementAircall(corps, {}, '').code_http, 503);
  assert.equal(lib.lireEvenementAircall({ ...corps, token: 'faux' }, {}, 'secret').code_http, 401);
  assert.equal(lib.lireEvenementAircall({ ...corps, event: 'ai_voice_agent.started' }, {}, 'secret').statut, 'ignore');
  assert.equal(lib.lireEvenementAircall({ ...corps, data: {} }, {}, 'secret').code_http, 400);
  assert.equal(lib.lireEvenementAircall({ ...corps, token: undefined }, { 'X-Aircall-Token': 'secret' }, 'secret').statut, 'ok');
});

test('webhook Aircall : variables en objet ou en liste clé / valeur', () => {
  const enListe = lib.lireEvenementAircall({
    event: 'ai_voice_agent.summary', token: 't', timestamp: 1765354800,
    data: { ai_voice_agent_session_id: 'abc', raw_digits: '+33 6 39 98 00 03',
      extracted_variables: [{ key: 'motif', value: 'reclamation' }, { name: 'urgence', answer: 'haute' }],
      transcript: [{ role: 'Customer', text: 'Bonjour' }] },
  }, {}, 't');
  assert.equal(enListe.appel.call_id, 'abc');
  assert.deepEqual(enListe.appel.variables_brutes, { motif: 'reclamation', urgence: 'haute' });
  assert.equal(enListe.appel.transcription, 'Customer : Bonjour');
  assert.equal(enListe.appel.recu_le, new Date(1765354800 * 1000).toISOString());

  const enObjet = lib.lireEvenementAircall({ token: 't', data: { call: { id: 7 }, variables: { motif: 'achat' } } }, {}, 't');
  assert.equal(enObjet.appel.call_id, '7');
  assert.deepEqual(enObjet.appel.variables_brutes, { motif: 'achat' });
});

test('démo : scénario, transcription libre, refus', () => {
  assert.equal(lib.controlerDemande({ scenario: 'A03 – Panne' }, scenarios).scenario, 'A03');
  assert.equal(lib.controlerDemande({ transcription: 'Client : Bonjour' }, scenarios).statut, 'ok');
  assert.equal(lib.controlerDemande({ transcription: 'x'.repeat(3001) }, scenarios).statut, 'refus');
  assert.equal(lib.controlerDemande({}, scenarios).statut, 'refus');
});

test('échéance calculée depuis l\'heure de l\'appel, pas depuis le traitement', () => {
  const variables = lib.normaliserVariables({ motif: 'suivi', urgence: 'moyenne', nom_appelant: 'A' }, '0639980002').variables;
  const priorite = lib.calculerPriorite(variables, '');
  const appel = { call_id: 'c', source: 'aircall', recu_le: '2026-12-01T09:00:00Z' };
  const prep = lib.preparerActions(appel, variables, priorite, []);
  assert.equal(prep.echeance, '2026-12-02T09:00:00.000Z');
});
