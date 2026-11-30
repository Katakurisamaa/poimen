const XLSX = require('xlsx');
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');

// 1. Load Supabase configuration from .env.local
const envFile = fs.readFileSync(path.join(__dirname, '../.env.local'), 'utf8');
const url = envFile.match(/NEXT_PUBLIC_SUPABASE_URL=(.*)/)?.[1]?.trim();
const key = envFile.match(/SUPABASE_SERVICE_ROLE_KEY=(.*)/)?.[1]?.trim();

if (!url || !key) {
  console.error('Supabase credentials missing in .env.local');
  process.exit(1);
}

const supabase = createClient(url, key);

function cleanText(val) {
  if (val === null || val === undefined) return '';
  const s = String(val).replace(/\s+/g, ' ').trim();
  if (s.toLowerCase() === 'ras' || s === '/') return '';
  return s;
}

function cleanName(prenomRaw, nomRaw) {
  let prenom = cleanText(prenomRaw);
  let nom = cleanText(nomRaw);

  // If first name is a dash or slash and last name has content, swap/fix
  if ((prenom === '-' || prenom === '/') && nom) {
    prenom = nom;
    nom = '';
  }
  if (nom === '/' || nom === '-') {
    nom = '';
  }

  return { prenom, nom };
}

function formatPhone(raw) {
  if (raw === null || raw === undefined) return '';
  let s = String(raw).replace(/\s+/g, '').trim();
  if (!s || s.toLowerCase() === 'ras' || s === '/') return '';

  const cleaned = s.replace(/[^0-9+]/g, '');
  if (!cleaned) return s;

  // Belgian numbers:
  // 1. 0032 4xx xx xx xx -> +32 4xx xx xx xx
  if (/^00324\d{8}$/.test(cleaned)) {
    return '+32 4' + cleaned.slice(5, 7) + ' ' + cleaned.slice(7, 9) + ' ' + cleaned.slice(9, 11) + ' ' + cleaned.slice(11);
  }
  // 2. +32 4xx xx xx xx
  if (/^\+324\d{8}$/.test(cleaned)) {
    return '+32 4' + cleaned.slice(4, 6) + ' ' + cleaned.slice(6, 8) + ' ' + cleaned.slice(8, 10) + ' ' + cleaned.slice(10);
  }
  // 3. 04xx xx xx xx (10 digits)
  if (/^04\d{8}$/.test(cleaned)) {
    return cleaned.slice(0, 4) + ' ' + cleaned.slice(4, 6) + ' ' + cleaned.slice(6, 8) + ' ' + cleaned.slice(8);
  }
  // 4. 4xx xx xx xx (9 digits missing 0)
  if (/^4\d{8}$/.test(cleaned)) {
    return '0' + cleaned.slice(0, 3) + ' ' + cleaned.slice(3, 5) + ' ' + cleaned.slice(5, 7) + ' ' + cleaned.slice(7);
  }

  // French numbers:
  // 5. +33 6/7 xx xx xx xx
  if (/^\+33[67]\d{8}$/.test(cleaned)) {
    return '+33 ' + cleaned.charAt(3) + ' ' + cleaned.slice(4, 6) + ' ' + cleaned.slice(6, 8) + ' ' + cleaned.slice(8, 10) + ' ' + cleaned.slice(10);
  }
  // 6. 06 / 07 xx xx xx xx
  if (/^0[67]\d{8}$/.test(cleaned)) {
    return cleaned.slice(0, 2) + ' ' + cleaned.slice(2, 4) + ' ' + cleaned.slice(4, 6) + ' ' + cleaned.slice(6, 8) + ' ' + cleaned.slice(8);
  }

  // German numbers (+49)
  if (/^\+49\d{9,11}$/.test(cleaned)) {
    return cleaned.slice(0, 3) + ' ' + cleaned.slice(3, 6) + ' ' + cleaned.slice(6);
  }

  // Cameroon numbers (+237)
  if (/^(?:\+237|237)\d{8,9}$/.test(cleaned)) {
    const digits = cleaned.replace(/^\+?237/, '');
    return '+237 ' + digits.slice(0, 3) + ' ' + digits.slice(3, 6) + ' ' + digits.slice(6);
  }

  return s;
}

function cleanCountry(val) {
  const p = cleanText(val);
  if (!p) return '';
  const lower = p.toLowerCase();
  if (lower === 'ras') return '';
  if (lower === 'belgique' || lower === 'belgium') return 'Belgique';
  if (lower === 'france') return 'France';
  if (lower === 'italie' || lower === 'italy') return 'Italie';
  if (lower === 'allemagne' || lower === 'germany') return 'Allemagne';
  if (lower === 'cameroun') return 'Cameroun';
  if (lower === 'canada') return 'Canada';
  if (lower === 'pologne' || lower === 'poland') return 'Pologne';
  return p.charAt(0).toUpperCase() + p.slice(1);
}

function cleanStreet(raw) {
  if (!raw) return '';
  let s = String(raw).replace(/\s+/g, ' ').trim();
  if (s.toLowerCase() === 'ras' || s === '/') return '';

  // Clean inline dummy 'Ras'
  s = s.replace(/^ras\s*,\s*/i, '');
  s = s.replace(/,\s*ras\s*,/gi, ', ');
  s = s.replace(/,\s*ras$/i, '');
  s = s.replace(/,\s*,/g, ',');
  s = s.trim().replace(/^[,;]+/, '').replace(/[,;]+$/, '').trim();

  return s;
}

function formatCombinedAddress(rawAddress, rawPays) {
  const street = cleanStreet(rawAddress);
  const pays = cleanCountry(rawPays);

  if (street && pays) {
    const streetLower = street.toLowerCase();
    const paysLower = pays.toLowerCase();
    if (!streetLower.includes(paysLower)) {
      return `${street}, ${pays}`;
    }
    return street;
  }

  if (street) return street;

  // If only country is known, display it only if not Belgium (foreign country)
  if (pays && pays !== 'Belgique') {
    return pays;
  }

  return '';
}

function formatDate(val) {
  if (!val) return '';
  const s = String(val).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    return `${m[3]}/${m[2]}/${m[1]}`;
  }
  return s;
}

function formatStatus(statut, appelAbouti) {
  if (statut === 'conserve') return 'Fidélisé / Conservé';
  if (statut === 'sans_suite') return 'Sans suite';
  if (appelAbouti) return 'Contact établi';
  if (statut === 'en_attente_contact') return 'En attente de contact';
  if (statut === 'a_affecter') return 'À affecter';
  return statut || 'En attente';
}

async function exportInvites() {
  console.log('Connexion à Supabase...');
  const { data: invites, error } = await supabase
    .from('invites')
    .select('*')
    .order('first_name', { ascending: true });

  if (error) {
    console.error('Erreur Supabase:', error);
    process.exit(1);
  }

  console.log(`Nombre total d'invités trouvés dans la base: ${invites.length}`);

  // Tri alphabétique propre par Prénom puis Nom
  invites.sort((a, b) => {
    const { prenom: pA, nom: nA } = cleanName(a.first_name, a.last_name);
    const { prenom: pB, nom: nB } = cleanName(b.first_name, b.last_name);
    const fullA = `${pA} ${nA}`.toLowerCase();
    const fullB = `${pB} ${nB}`.toLowerCase();
    return fullA.localeCompare(fullB, 'fr');
  });

  // --- FEUILLE 1 : Les 4 colonnes demandées par l'utilisateur ---
  const headersSheet1 = ['Prénom', 'Nom', 'Numéro de téléphone', 'Adresse'];
  const rowsSheet1 = [headersSheet1];

  for (const inv of invites) {
    const { prenom, nom } = cleanName(inv.first_name, inv.last_name);
    const tel = formatPhone(inv.phone);
    const adresse = formatCombinedAddress(inv.address, inv.pays);

    rowsSheet1.push([prenom, nom, tel, adresse]);
  }

  // --- FEUILLE 2 : Format Détaillé enrichi ---
  const headersSheet2 = [
    'Prénom',
    'Nom',
    'Numéro de téléphone',
    'Adresse',
    'Pays',
    'Email',
    "Date d'arrivée",
    'Statut suivi',
    'Conseiller responsable'
  ];
  const rowsSheet2 = [headersSheet2];

  for (const inv of invites) {
    const { prenom, nom } = cleanName(inv.first_name, inv.last_name);
    const tel = formatPhone(inv.phone);
    const adresse = cleanStreet(inv.address);
    const pays = cleanCountry(inv.pays) || (adresse ? 'Belgique' : '');
    const email = cleanText(inv.email);
    const dateArrivee = formatDate(inv.arrival_date);
    const statut = formatStatus(inv.statut_affectation, inv.appel_abouti);
    const responsable = cleanText(inv.responsible) || 'Non assigné';

    rowsSheet2.push([prenom, nom, tel, adresse, pays, email, dateArrivee, statut, responsable]);
  }

  // Initialisation du classeur Excel
  const wb = XLSX.utils.book_new();

  // Création de la Feuille 1
  const ws1 = XLSX.utils.aoa_to_sheet(rowsSheet1);

  // Forcer le format Texte ('s') sur la colonne Téléphone pour garantir la conservation des 0 initiaux et du +
  for (let r = 1; r < rowsSheet1.length; r++) {
    const cellRef = XLSX.utils.encode_cell({ r, c: 2 });
    if (ws1[cellRef]) {
      ws1[cellRef].t = 's';
      ws1[cellRef].z = '@';
    }
  }

  // Largeurs de colonnes optimisées pour une lisibilité parfaite sans texte tronqué
  ws1['!cols'] = [
    { wch: 22 }, // Prénom
    { wch: 24 }, // Nom
    { wch: 22 }, // Numéro de téléphone
    { wch: 55 }  // Adresse
  ];

  // Filtre automatique sur les en-têtes et figeage de la première ligne
  ws1['!autofilter'] = { ref: ws1['!ref'] };
  ws1['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft', state: 'frozen' };

  XLSX.utils.book_append_sheet(wb, ws1, 'Invités');

  // Création de la Feuille 2
  const ws2 = XLSX.utils.aoa_to_sheet(rowsSheet2);
  for (let r = 1; r < rowsSheet2.length; r++) {
    const cellRef = XLSX.utils.encode_cell({ r, c: 2 });
    if (ws2[cellRef]) {
      ws2[cellRef].t = 's';
      ws2[cellRef].z = '@';
    }
  }

  ws2['!cols'] = [
    { wch: 20 }, // Prénom
    { wch: 22 }, // Nom
    { wch: 22 }, // Numéro de téléphone
    { wch: 45 }, // Adresse
    { wch: 16 }, // Pays
    { wch: 28 }, // Email
    { wch: 16 }, // Date arrivée
    { wch: 24 }, // Statut
    { wch: 24 }  // Conseiller responsable
  ];

  ws2['!autofilter'] = { ref: ws2['!ref'] };
  ws2['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft', state: 'frozen' };

  XLSX.utils.book_append_sheet(wb, ws2, 'Invités (Détaillé)');

  // Sauvegarde des fichiers Excel
  const rootExportPath = path.join(__dirname, '../Invités_Poimén.xlsx');
  XLSX.writeFile(wb, rootExportPath);

  const rootExportPathAscii = path.join(__dirname, '../Invites_Poimen.xlsx');
  XLSX.writeFile(wb, rootExportPathAscii);

  const publicExportsDir = path.join(__dirname, '../public/exports');
  if (!fs.existsSync(publicExportsDir)) {
    fs.mkdirSync(publicExportsDir, { recursive: true });
  }
  const publicExportPath = path.join(publicExportsDir, 'Invites_Poimen.xlsx');
  XLSX.writeFile(wb, publicExportPath);

  console.log(`\nFichiers Excel générés avec succès :`);
  console.log(`1. Racine du projet : ${rootExportPath}`);
  console.log(`2. Racine du projet (nom standard) : ${rootExportPathAscii}`);
  console.log(`3. Dossier public : ${publicExportPath}`);

  let validPhones = 0;
  let validAddresses = 0;
  invites.forEach(inv => {
    if (formatPhone(inv.phone)) validPhones++;
    if (formatCombinedAddress(inv.address, inv.pays)) validAddresses++;
  });

  console.log('\n--- RAPPORT QUALITÉ DES DONNÉES ---');
  console.log(`- Nombre total d'invités exportés : ${invites.length}`);
  console.log(`- Numéros de téléphone formatés : ${validPhones} / ${invites.length}`);
  console.log(`- Adresses complètes renseignées : ${validAddresses} / ${invites.length}`);
  console.log(`- Tri alphabétique : A -> Z`);
  console.log(`- Protection des numéros de téléphone : Forçage format Texte (aucun zéro perdu ni notation scientifique)`);
}

exportInvites().catch(err => {
  console.error('Erreur :', err);
  process.exit(1);
});

