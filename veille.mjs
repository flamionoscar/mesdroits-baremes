// Veille des barèmes de « Mes Droits Facilités ».
// Lit les pages officielles (service-public.fr, OpenFisca) et met à jour baremes.json, que l'app télécharge.
// Garde-fous : une valeur n'est publiée que si elle est lue sans ambiguïté, dans ses bornes (schema.json),
// et à moins de 40 % de la valeur précédente. Sinon l'ancienne valeur est gardée et une alerte est écrite
// dans alertes.md (la GitHub Action en fait une « issue », donc un e-mail).
// Usage : node veille.mjs [--init]   (Node 18+, aucune dépendance ; --init : première lecture, sans la limite des 40 %)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const INIT = process.argv.includes('--init');
const DIR = path.dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(fs.readFileSync(path.join(DIR, 'schema.json'), 'utf8'));
const outFile = path.join(DIR, 'baremes.json');
const prev = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : { params: {}, sources: {} };

const SP = 'https://entreprendre.service-public.fr/vosdroits/';
const OF = 'https://api.fr.openfisca.org/latest/parameter/';
const num = (s) => Number(String(s).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
const pct = (s) => Math.round(num(s) * 1000) / 100000; // « 12,3 » → 0.123

const pages = {};
async function page(id) {
  if (!pages[id]) {
    const r = await fetch(SP + id, { headers: { 'User-Agent': 'MesDroitsFacilites-veille/1.0', 'Accept-Language': 'fr-FR' } });
    if (!r.ok) throw new Error(`${id} : HTTP ${r.status}`);
    let t = await r.text();
    t = t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&rsquo;/g, '’')
      .replace(/titleContent/g, ' ').replace(/\s+/g, ' ');
    const v = t.match(/Vérifié le (\d{1,2} \S+ \d{4})/);
    pages[id] = { text: t, verified: v ? v[1] : null };
  }
  return pages[id];
}
const all = (t, re) => [...t.matchAll(re)].map((m) => m[1]);
const one = (vals) => {
  const u = [...new Set(vals)];
  if (u.length !== 1) throw new Error(`lecture ambiguë (${u.length} valeurs : ${u.join(', ') || 'aucune'})`);
  return u[0];
};
const mostFrequent = (vals) => {
  const c = {}; vals.forEach((v) => (c[v] = (c[v] || 0) + 1));
  const s = Object.entries(c).sort((a, b) => b[1] - a[1]);
  if (!s.length || (s[1] && s[1][1] === s[0][1])) throw new Error('lecture ambiguë');
  return Number(s[0][0]);
};

async function tvaSection(titre, n) {
  const p = await page('F21746');
  const re = new RegExp(titre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
    ' Pour bénéficier de la franchise.{0,700}?inférieur ou égal à ([\\d  \\u202f]+) € \\(seuil de la franchise en base de TVA\\).{0,500}?inférieur ou égal à ([\\d  \\u202f]+) € \\(seuil majoré', 'g');
  const vals = [...p.text.matchAll(re)].map((m) => num(m[n]));
  return { value: one(vals), url: SP + 'F21746', verified: p.verified };
}

// Une règle de lecture par paramètre
const READERS = {
  pass_annuel: async () => {
    const r = await fetch(OF + 'prelevements_sociaux.pss.plafond_securite_sociale_annuel');
    const d = await r.json(); const today = new Date().toISOString().slice(0, 10);
    const date = Object.keys(d.values).filter((k) => k <= today).sort().pop();
    return { value: d.values[date], url: 'https://www.urssaf.fr/accueil/outils-documentation/taux-baremes/plafonds-securite-sociale.html', note: `OpenFisca, en vigueur au ${date}` };
  },
  // Année des barèmes : celle du plafond de la Sécurité sociale en vigueur (revalorisé chaque 1er janvier)
  annee: async () => {
    const r = await fetch(OF + 'prelevements_sociaux.pss.plafond_securite_sociale_annuel');
    const d = await r.json(); const today = new Date().toISOString().slice(0, 10);
    const date = Object.keys(d.values).filter((k) => k <= today).sort().pop();
    return { value: Number(date.slice(0, 4)), url: 'https://api.fr.openfisca.org', note: `barèmes en vigueur au ${date}` };
  },
  taux_cotis_ae: async () => {
    const p = await page('F11677');
    return { value: pct(one(all(p.text, /En tant que commerçant, le montant de ses cotisations sociales correspond à ([\d,]+) ?%/g))), url: SP + 'F11677', verified: p.verified };
  },
  acre_reduction: async () => {
    const p = await page('F11677');
    return { value: pct(one(all(p.text, /L’exonération de cotisations sociales est donc de ([\d,]+) ?%/g))), url: SP + 'F11677', verified: p.verified };
  },
  vfl_taux: async () => {
    const p = await page('F23267');
    return { value: pct(one(all(p.text, /([\d,]+) ?% pour les autres activités relevant des BIC/g))), url: SP + 'F23267', verified: p.verified };
  },
  vfl_seuil_part: async () => {
    const p = await page('F23267');
    return { value: num(one(all(p.text, /([\d  \u202f]+) € pour une personne seule/g).map(num))), url: SP + 'F23267', verified: p.verified };
  },
  micro_bic_services_plafond: async () => {
    const p = await page('F23267');
    const vals = all(p.text, /n’a pas dépassé ([\d  \u202f]+) €/g).map(num).filter((v) => v >= 60000 && v <= 120000);
    return { value: mostFrequent(vals), url: SP + 'F23267', verified: p.verified };
  },
  // Chaque catégorie a sa section : « Activité de prestation de services », « Activité commerciale et d'hébergement »
  tva_franchise_services: async () => tvaSection('Activité de prestation de services', 1),
  tva_tolerance_services: async () => tvaSection('Activité de prestation de services', 2),
  tva_franchise_ventes: async () => tvaSection("Activité commerciale et d'hébergement", 1),
};

const params = { ...prev.params }, sources = { ...(prev.sources || {}) }, alerts = [], changes = [];
for (const [key, def] of Object.entries(schema.params)) {
  const read = READERS[key];
  if (!read) { alerts.push(`- **${def.label}** (\`${key}\`) : aucune règle de lecture.`); continue; }
  try {
    const r = await read();
    const v = r.value, old = params[key] ?? def.default;
    if (typeof v !== 'number' || !isFinite(v)) throw new Error('valeur non numérique');
    if (v < def.min || v > def.max) throw new Error(`${v} hors bornes [${def.min}, ${def.max}]`);
    if (!INIT && Math.abs(v - old) / old > 0.4) throw new Error(`${old} → ${v} : écart de plus de 40 %, à vérifier à la main`);
    if (v !== old) changes.push(`- **${def.label}** : ${old} → ${v} (${r.url})`);
    params[key] = v;
    sources[key] = { url: r.url, verified: r.verified || null, note: r.note || null, read: new Date().toISOString().slice(0, 10) };
  } catch (e) {
    alerts.push(`- **${def.label}** (\`${key}\`) : ${e.message}. Valeur gardée : ${params[key] ?? def.default}.`);
  }
}

const changed = JSON.stringify(params) !== JSON.stringify(prev.params);
const out = {
  schema: 1,
  updated: changed || !prev.updated ? new Date().toISOString().slice(0, 10) : prev.updated,
  checked: new Date().toISOString(),
  params, sources,
};
fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
fs.writeFileSync(path.join(DIR, 'alertes.md'), alerts.length ? `La veille n'a pas pu lire ces barèmes :\n\n${alerts.join('\n')}\n` : '');
console.log(changes.length ? `Changements :\n${changes.join('\n')}` : 'Aucun changement.');
if (alerts.length) console.log(`Alertes :\n${alerts.join('\n')}`);
