// Logique métier du traitement des appels, partagée par les nœuds Code des workflows n8n.
//
// Ce fichier ne contient que des fonctions pures (sans $json, $env ni appel réseau) :
// il est testé hors de n8n (tests/lib_appel.test.mjs), puis inséré en tête des nœuds Code
// par scripts/assembler_workflows.py.

// ----------------------------------------------------------------- référentiels

const MOTIFS = {
  achat_import: 'Achat ou import',
  suivi_dossier: 'Suivi de dossier',
  reclamation: 'Réclamation',
  administratif: 'Administratif',
  facturation_financement: 'Facturation ou financement',
  autre: 'Autre',
};

// Synonymes acceptés pour le motif (texte sans accents, en minuscules). L'ordre compte pour la
// recherche partielle : les motifs les plus sensibles d'abord (« réclamation sur ma commande »).
const SYNONYMES_MOTIF = [
  ['reclamation', ['reclamation', 'plainte', 'litige', 'insatisfaction']],
  ['administratif', ['administratif', 'carte grise', 'immatriculation', 'document']],
  ['facturation_financement', ['facturation_financement', 'facturation', 'facture', 'financement', 'paiement', 'credit']],
  ['suivi_dossier', ['suivi_dossier', 'suivi_commande', 'suivi', 'livraison', 'commande']],
  ['achat_import', ['achat_import', 'achat', 'import', 'reprise', 'devis', 'prospect']],
];

const SYNONYMES_URGENCE = [
  ['haute', ['haute', 'elevee', 'urgente', 'urgent', 'critique']],
  ['moyenne', ['moyenne', 'normale', 'modere', 'moderee']],
  ['basse', ['basse', 'faible', 'aucune']],
];

// Priorités : mêmes codes et mêmes correspondances HubSpot que le projet des réclamations,
// délais de rappel adaptés au téléphone (un appelant attend un rappel rapide).
const PRIORITES = {
  P1: { libelle: 'critique', delai_rappel_h: 2, hubspot: 'HIGH' },
  P2: { libelle: 'élevée', delai_rappel_h: 4, hubspot: 'HIGH' },
  P3: { libelle: 'normale', delai_rappel_h: 24, hubspot: 'MEDIUM' },
  P4: { libelle: 'faible', delai_rappel_h: 48, hubspot: 'LOW' },
};

// Filet de mots-clés, repris du projet des réclamations : un mot présent rend le risque
// certain, même si l'extraction l'a manqué. Recherche dans les seules paroles de l'appelant.
const MOTS = {
  juridique: ['avocat', 'mise en demeure', 'dgccrf', 'ufc', 'que choisir', 'mediateur', 'plainte',
    'tribunal', 'justice', 'huissier', 'poursuites', 'association de consommateurs'],
  reputation: ['avis google', 'un avis', 'avis negatif', 'trustpilot', 'facebook', 'instagram', 'tiktok',
    'twitter', 'reseaux sociaux', 'presse', 'journaliste'],
  commercial: ['rembours', 'annuler la vente', 'annulation de la vente', 'retract', 'geste commercial',
    'dedommag', 'indemnis', 'echange du vehicule'],
  securite: ['dangereux', 'danger', 'accident', 'securite'],
  humain: ['un humain', 'vraie personne', 'pas un robot', 'pas a un robot', 'parler a quelqu',
    'parler a une personne', 'je veux un conseiller', 'parler a un conseiller'],
};

// ----------------------------------------------------------------- outils

/** Texte en minuscules, sans accents ni espaces superflus, pour des comparaisons robustes. */
function sansAccents(texte) {
  return String(texte ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Échappe un texte avant de l'insérer dans du HTML (pages de démo, e-mails, notes). */
function echapperHtml(valeur) {
  return String(valeur ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Ramène une valeur libre à une valeur autorisée, d'après une liste de synonymes :
 * correspondance exacte d'abord, puis recherche partielle dans l'ordre de la liste.
 */
function normaliserListe(valeur, synonymes, parDefaut) {
  const texte = sansAccents(valeur).replace(/_/g, ' ');
  if (!texte) return parDefaut;
  const forme = (mot) => mot.replace(/_/g, ' ');
  const exact = synonymes.find(([, mots]) => mots.some((mot) => texte === forme(mot)));
  if (exact) return exact[0];
  const partiel = synonymes.find(([, mots]) => mots.some((mot) => texte.includes(forme(mot))));
  return partiel ? partiel[0] : parDefaut;
}

/** Convertit oui/non/vrai/faux/true/false en booléen ; null si inconnu. */
function normaliserBooleen(valeur) {
  if (typeof valeur === 'boolean') return valeur;
  const texte = sansAccents(valeur);
  if (['true', 'vrai', 'oui', 'yes', '1', 'client'].includes(texte)) return true;
  if (['false', 'faux', 'non', 'no', '0', 'prospect'].includes(texte)) return false;
  return null;
}

/**
 * Normalise un numéro français. Renvoie { national: '06 39 98 00 03', e164: '+33639980003' },
 * ou null si le numéro n'est pas un numéro français à 10 chiffres.
 */
function normaliserTelephone(valeur) {
  let chiffres = String(valeur ?? '').replace(/[^\d+]/g, '');
  if (chiffres.startsWith('+33')) chiffres = '0' + chiffres.slice(3);
  else if (chiffres.startsWith('0033')) chiffres = '0' + chiffres.slice(4);
  else if (chiffres.startsWith('33') && chiffres.length === 11) chiffres = '0' + chiffres.slice(2);
  chiffres = chiffres.replace(/\D/g, '');
  if (!/^0[1-9]\d{8}$/.test(chiffres)) return null;
  return { national: chiffres.replace(/(\d{2})(?=\d)/g, '$1 ').trim(), e164: '+33' + chiffres.slice(1) };
}

/** Garde les paroles de l'appelant (lignes « Client : », « Customer : », « Appelant : »), ou tout le texte. */
function parolesAppelant(transcription) {
  const lignes = String(transcription ?? '').split(/\r?\n/);
  const appelant = lignes.filter((l) => /^\s*(client|customer|appelant|caller)\s*:/i.test(l));
  return (appelant.length ? appelant : lignes).join('\n');
}

/** Mots-clés de chaque famille présents dans le texte. */
function motsTrouves(texte) {
  const t = sansAccents(texte);
  return Object.fromEntries(Object.entries(MOTS).map(([famille, mots]) => [famille, mots.filter((m) => t.includes(m))]));
}

// ----------------------------------------------------------------- étapes

/**
 * Nettoie les 8 variables extraites (par l'agent Aircall ou par le LLM de la démo) :
 * valeurs autorisées, booléen, téléphone normalisé, repli sur le numéro appelant.
 * Renvoie { variables, controles } ; controles liste les anomalies à signaler au conseiller.
 */
function normaliserVariables(brutes, numeroAppelant) {
  const b = brutes || {};
  const texte = (v) => String(v ?? '').trim();
  const controles = [];

  const appelant = normaliserTelephone(numeroAppelant);
  let rappel = normaliserTelephone(b.numero_rappel);
  const rappelSaisi = texte(b.numero_rappel);
  if (!rappel) {
    if (rappelSaisi && !/ce numero|meme numero|celui ci|numero appelant/.test(sansAccents(rappelSaisi))) {
      controles.push(`numéro de rappel invalide (« ${rappelSaisi} ») : numéro appelant utilisé`);
    }
    rappel = appelant;
  }
  if (!rappel) controles.push('aucun numéro de rappel exploitable');

  const variables = {
    nom_appelant: texte(b.nom_appelant),
    est_client: normaliserBooleen(b.est_client),
    numero_dossier: texte(b.numero_dossier).toUpperCase(),
    motif: normaliserListe(b.motif, SYNONYMES_MOTIF, 'autre'),
    vehicule: texte(b.vehicule),
    urgence: normaliserListe(b.urgence, SYNONYMES_URGENCE, 'moyenne'),
    numero_rappel: rappel ? rappel.national : '',
    numero_rappel_e164: rappel ? rappel.e164 : '',
    creneau_rappel: texte(b.creneau_rappel),
  };
  if (!variables.nom_appelant) controles.push('nom de l\'appelant non communiqué');
  if (texte(b.motif) && !MOTIFS[sansAccents(b.motif).replace(/ /g, '_')]) {
    controles.push(`motif « ${texte(b.motif)} » ramené à « ${variables.motif} »`);
  }
  return { variables, controles };
}

/**
 * Calcule la priorité de rappel. Règles (dans l'ordre) :
 *  P1 : urgence haute, risque juridique, risque de réputation, question de sécurité ou demande
 *       explicite d'un humain : chaque mot-clé correspond à un critère de l'urgence haute défini
 *       pour l'agent, la règle rattrape donc une urgence sous-estimée par l'extraction ;
 *  P2 : réclamation ou risque commercial ;
 *  P3 : urgence moyenne ;  P4 : sinon.
 * Un appel sans objet (erreur de numéro : motif « autre », ni nom, ni dossier, ni véhicule)
 * est classé sans suite : pas de tâche de rappel.
 */
function calculerPriorite(variables, transcription) {
  const mots = motsTrouves(parolesAppelant(transcription));
  const risques = {
    juridique: mots.juridique.length > 0,
    reputation: mots.reputation.length > 0,
    commercial: mots.commercial.length > 0,
    securite: mots.securite.length > 0,
    demande_humain: mots.humain.length > 0,
  };
  const regles = [];
  const v = variables;

  let code;
  if (v.urgence === 'haute' || risques.juridique || risques.reputation || risques.securite || risques.demande_humain) {
    code = 'P1';
    if (v.urgence === 'haute') regles.push('urgence haute : P1');
    if (risques.juridique) regles.push(`risque juridique (${mots.juridique.join(', ')}) : P1`);
    if (risques.reputation) regles.push(`risque de réputation (${mots.reputation.join(', ')}) : P1`);
    if (risques.securite) regles.push(`sécurité (${mots.securite.join(', ')}) : P1`);
    if (risques.demande_humain) regles.push('demande explicite d\'un humain : P1');
  } else if (v.motif === 'reclamation' || risques.commercial) {
    code = 'P2';
    if (v.motif === 'reclamation') regles.push('réclamation : P2');
    if (risques.commercial) regles.push(`risque commercial (${mots.commercial.join(', ')}) : P2`);
  } else if (v.urgence === 'moyenne') {
    code = 'P3';
    regles.push('urgence moyenne : P3');
  } else {
    code = 'P4';
    regles.push('urgence basse : P4');
  }

  const sansSuite = v.motif === 'autre' && !v.nom_appelant && !v.numero_dossier && !v.vehicule;
  if (sansSuite) regles.push('appel sans objet (erreur de numéro ou démarchage) : classé sans suite');

  return { code, ...PRIORITES[code], risques, regles, sans_suite: sansSuite };
}

/** Date lisible en heure de Paris, par exemple « mer. 9 déc. 2026, 21:30 ». */
function dateParis(date) {
  return new Date(date).toLocaleString('fr-FR', {
    timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

/**
 * Prépare tout ce que le workflow écrit ensuite : contact, tâche de rappel, note de compte rendu,
 * ticket (réclamation uniquement) et texte de l'alerte. Aucun appel réseau ici.
 */
function preparerActions(appel, variables, priorite, controles, options = {}) {
  // L'échéance part de l'heure de l'appel (et non de l'heure du traitement) : un événement
  // reçu en retard ne décale pas le délai de rappel promis par la priorité.
  const maintenant = new Date(options.maintenant ?? appel.recu_le ?? Date.now());
  const echeance = new Date(maintenant.getTime() + priorite.delai_rappel_h * 3600 * 1000);
  const v = variables;
  const motif = MOTIFS[v.motif];
  const qui = v.nom_appelant || v.numero_rappel || 'Appelant non identifié';
  const [prenom, ...nom] = v.nom_appelant.split(/\s+/).filter(Boolean);
  const oui = (b) => (b === true ? 'oui' : b === false ? 'non' : 'non précisé');

  const lignes = [
    ['Appelant', v.nom_appelant || 'non communiqué'],
    ['Client', oui(v.est_client)],
    ['N° de dossier', v.numero_dossier || 'aucun'],
    ['Motif', motif],
    ['Véhicule', v.vehicule || 'non précisé'],
    ['Urgence', v.urgence],
    ['Rappeler au', v.numero_rappel || 'aucun numéro'],
    ['Créneau souhaité', v.creneau_rappel || 'non précisé'],
  ];
  const texteLignes = lignes.map(([k, val]) => `${k} : ${val}`).join('\n');
  const regles = priorite.regles.map((r) => `- ${r}`).join('\n');
  const anomalies = controles.length ? controles.map((c) => `- ${c}`).join('\n') : '- aucune';

  const sujetTache = `Rappel ${priorite.code} · ${motif} · ${qui}${v.vehicule ? ` (${v.vehicule})` : ''}`.slice(0, 250);
  const corpsTexte = [
    `Rappeler avant le ${dateParis(echeance)} (priorité ${priorite.code}, ${priorite.libelle}).`,
    '',
    texteLignes,
    '',
    'Règles de priorité appliquées :',
    regles,
    '',
    'Contrôles :',
    anomalies,
    '',
    appel.resume ? `Résumé de l'agent : ${appel.resume}` : null,
    `Appel ${appel.call_id} reçu le ${dateParis(appel.recu_le || maintenant)} (source : ${appel.source}).`,
  ].filter((l) => l !== null).join('\n');

  const tache = {
    properties: {
      hs_task_subject: sujetTache,
      hs_task_body: corpsTexte,
      hs_timestamp: String(echeance.getTime()),
      hs_task_status: 'NOT_STARTED',
      hs_task_priority: priorite.hubspot,
      hs_task_type: 'CALL',
      ...(options.ownerId ? { hubspot_owner_id: String(options.ownerId) } : {}),
    },
  };

  const transcriptionHtml = appel.transcription
    ? `<p><strong>Transcription</strong></p><pre>${echapperHtml(appel.transcription).slice(0, 6000)}</pre>`
    : '';
  const note = {
    properties: {
      hs_timestamp: String(maintenant.getTime()),
      hs_note_body: `<p><strong>Compte rendu d'appel (agent vocal IA)</strong></p>`
        + `<p>${echapperHtml(corpsTexte).replace(/\n/g, '<br>')}</p>${transcriptionHtml}`,
    },
  };

  const ticket = v.motif === 'reclamation' ? {
    properties: {
      subject: `[${priorite.code}] Réclamation téléphonique – ${v.vehicule || qui}`.slice(0, 250),
      content: `Réclamation reçue par téléphone (agent vocal IA).\n\n${corpsTexte}`,
      hs_pipeline: '0',
      hs_pipeline_stage: '1',
      hs_ticket_priority: priorite.hubspot,
    },
  } : null;

  const contact = {
    properties: {
      ...(prenom ? { firstname: prenom } : {}),
      ...(nom.length ? { lastname: nom.join(' ') } : {}),
      ...(v.numero_rappel_e164 ? { phone: v.numero_rappel_e164 } : {}),
    },
    // Étape du cycle de vie, fixée seulement à la création (HubSpot refuse de la faire reculer)
    cycle_de_vie: v.est_client === true ? 'customer' : 'lead',
  };

  const actions = priorite.sans_suite
    ? ['appel classé sans suite : aucune écriture dans HubSpot, aucune alerte']
    : [
      `contact HubSpot créé ou mis à jour (${v.numero_rappel || 'sans numéro'})`,
      `tâche de rappel ${priorite.code} à échéance du ${dateParis(echeance)}`,
      'note de compte rendu rattachée au contact',
      ...(ticket ? ['ticket de réclamation dans le pipeline existant'] : []),
      `alerte e-mail au chargé de clientèle${priorite.code === 'P1' ? ' (immédiate, P1)' : ''}`,
    ];

  return { echeance: echeance.toISOString(), echeance_lisible: dateParis(echeance), contact, tache, note, ticket, actions, lignes };
}

/**
 * Prépare l'e-mail d'alerte au chargé de clientèle, avec les liens HubSpot quand ils sont connus.
 */
function preparerAlerte(variables, priorite, preparation, controles, liens = {}) {
  const v = variables;
  const COULEURS = { P1: '#b42318', P2: '#c4320a', P3: '#175cd3', P4: '#475467' };
  const qui = v.nom_appelant || v.numero_rappel || 'appelant non identifié';
  const sujet = `[${priorite.code}] Rappel à faire avant ${preparation.echeance_lisible} : ${qui} – ${MOTIFS[v.motif]}`;
  const lignes = preparation.lignes.map(([k, val]) => `<tr><td style="padding:6px 10px;color:#57534e;width:38%">${echapperHtml(k)}</td><td style="padding:6px 10px">${echapperHtml(val)}</td></tr>`).join('');
  const liste = (elements) => `<ul>${elements.map((e) => `<li>${echapperHtml(e)}</li>`).join('')}</ul>`;
  const lien = (url, texte) => (url ? `<a href="${echapperHtml(url)}">${texte}</a>` : '');
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;color:#1c1917;max-width:640px">
<p style="background:${COULEURS[priorite.code]};color:#fff;padding:10px 14px;border-radius:8px;font-weight:600;margin:0 0 12px">
Priorité ${priorite.code} (${priorite.libelle}) : rappeler avant le ${echapperHtml(preparation.echeance_lisible)}</p>
<table style="border-collapse:collapse;width:100%">${lignes}</table>
<p style="margin:14px 0 4px"><strong>Pourquoi cette priorité</strong></p>${liste(priorite.regles)}
${controles.length ? `<p style="margin:14px 0 4px"><strong>À vérifier</strong></p>${liste(controles)}` : ''}
<p>${[lien(liens.contact, 'Ouvrir le contact dans HubSpot'), lien(liens.ticket, 'Ouvrir le ticket')].filter(Boolean).join(' · ')}</p>
<p style="color:#78716c;font-size:12px">Alerte générée automatiquement après un appel pris par l'agent vocal IA. Données fictives (démonstration).</p>
</div>`;
  return { sujet, html };
}

/**
 * Lit un événement webhook Aircall (agent vocal IA) et le ramène à un appel normalisé.
 * Le format exact de l'événement ai_voice_agent.summary n'est pas publié en détail :
 * plusieurs noms de champs sont acceptés, et les autres événements sont ignorés.
 */
function lireEvenementAircall(corps, entetes, jetonAttendu, maintenant) {
  const c = corps || {};
  const h = Object.fromEntries(Object.entries(entetes || {}).map(([k, val]) => [k.toLowerCase(), val]));
  if (!jetonAttendu) return { statut: 'refus', code_http: 503, message: 'jeton du webhook non configuré sur le serveur' };
  const jeton = String(c.token ?? h['x-aircall-token'] ?? '');
  if (jeton !== String(jetonAttendu)) return { statut: 'refus', code_http: 401, message: 'jeton invalide' };

  const evenement = String(c.event ?? c.event_name ?? '');
  if (evenement && evenement !== 'ai_voice_agent.summary') {
    return { statut: 'ignore', code_http: 200, message: `événement ${evenement} ignoré` };
  }

  const d = c.data || {};
  const candidates = [d.extracted_variables, d.extraction_variables, d.variables, d.intake_answers, d.answers];
  const source = candidates.find((x) => x && (Array.isArray(x) ? x.length : Object.keys(x).length)) || {};
  const variables = Array.isArray(source)
    ? Object.fromEntries(source.map((x) => [x.key ?? x.name ?? x.variable ?? x.question, x.value ?? x.answer ?? '']))
    : source;

  const callId = d.call_id ?? d.call?.id ?? d.ai_voice_agent_session_id ?? d.id ?? c.id;
  if (callId === undefined || callId === null || callId === '') {
    return { statut: 'refus', code_http: 400, message: 'identifiant d\'appel absent' };
  }

  let transcription = d.transcript ?? d.transcription ?? '';
  if (Array.isArray(transcription)) {
    transcription = transcription.map((t) => `${t.role ?? t.speaker ?? ''} : ${t.text ?? t.content ?? ''}`).join('\n');
  }
  const horodatage = Number(c.timestamp);
  const recuLe = Number.isFinite(horodatage) && horodatage > 0
    ? new Date(horodatage > 1e12 ? horodatage : horodatage * 1000)
    : new Date(maintenant ?? Date.now());

  return {
    statut: 'ok',
    code_http: 200,
    appel: {
      call_id: String(callId),
      source: c.source === 'simulateur' ? 'simulateur' : 'aircall',
      recu_le: recuLe.toISOString(),
      numero_appelant: String(d.caller_number ?? d.raw_digits ?? d.call?.raw_digits ?? d.from ?? ''),
      transcription: String(transcription),
      resume: String(d.summary ?? d.call_summary ?? ''),
      variables_brutes: variables,
      dry_run: false,
    },
  };
}

/** Transcription d'un scénario du jeu de test : une ligne « Client : » par réplique de l'appelant. */
function transcriptionScenario(scenario) {
  return scenario.repliques_appelant.map((r) => `Client : ${r}`).join('\n');
}

/**
 * Contrôles des points d'entrée publics (démo, API de test) : scénario ou transcription,
 * longueur maximale. Le quota journalier est géré par l'appelant (données statiques n8n).
 */
function controlerDemande(demande, scenarios, longueurMax = 3000) {
  const d = demande || {};
  const transcriptionLibre = String(d.transcription ?? '').trim();
  const identifiant = String(d.scenario ?? '').trim().slice(0, 3).toUpperCase();
  const scenario = scenarios.find((s) => s.id === identifiant);

  if (transcriptionLibre) {
    if (transcriptionLibre.length > longueurMax) {
      return { statut: 'refus', code_http: 400, message: `La transcription dépasse ${longueurMax} caractères.` };
    }
    const numero = normaliserTelephone(d.numero_appelant);
    return { statut: 'ok', transcription: transcriptionLibre, numero_appelant: numero ? numero.national : '06 39 98 00 99', scenario: null };
  }
  if (scenario) {
    return { statut: 'ok', transcription: transcriptionScenario(scenario), numero_appelant: scenario.numero_appelant, scenario: scenario.id };
  }
  return { statut: 'refus', code_http: 400, message: 'Choisissez un scénario ou collez une transcription.' };
}
