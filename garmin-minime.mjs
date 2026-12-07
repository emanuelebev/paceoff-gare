// Alza da sola la versione minima del Garmin in versione.json (garminMinima
// per Pace Off sull'orologio, campoMinima per Pace Off km) quando lo store
// Connect IQ ha una versione nuova. L'iPhone confronta la minima con la
// versione che l'orologio dice, e sotto propone «Aggiorna»: le app Garmin
// non si aggiornano da sole, e fino al 7 dicembre 2026 le minime si alzavano
// a mano e restavano indietro.
//
// Non alza se la versione nuova va su meno orologi della volta prima
// (garmin-orologi.json): chi resta fuori non potrebbe aggiornare e vedrebbe
// l'avviso per sempre. Allora lo scrive in GITHUB_OUTPUT, e il controllo
// apre una issue.
//
// Lo lancia ogni mattina .github/workflows/garmin-minime.yml; si prova a
// mano con `node garmin-minime.mjs` (scrive i file, non fa commit).
import fs from 'node:fs';

// Gli id dello store non sono quelli del manifest delle app.
const APP = [
  { chiave: 'garminMinima', nome: 'Pace Off sull\'orologio', store: '8f1344f9-2dab-473c-9603-67c7aa1f6dad' },
  { chiave: 'campoMinima', nome: 'Pace Off km', store: 'e702c09d-074f-4eae-907d-1d15180da640' },
];
const API = 'https://apps.garmin.com/api/appsLibraryExternalServices/api/asw/apps/';

// 1.0.13 = 10013, come VERSIONE nelle due app e come le legge l'iPhone.
export const numero = (s) => {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{1,2})$/.exec(String(s || ''));
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : null;
};

async function leggiStore(id) {
  let ultimo;
  for (let tentativo = 1; tentativo <= 2; tentativo++) {
    try {
      const r = await fetch(API + id, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      ultimo = e;
      if (tentativo === 1) await new Promise((ok) => setTimeout(ok, 30000));
    }
  }
  throw ultimo;
}

const versione = JSON.parse(fs.readFileSync('versione.json', 'utf8'));
const orologi = fs.existsSync('garmin-orologi.json') ? JSON.parse(fs.readFileSync('garmin-orologi.json', 'utf8')) : {};
const alzate = [];
const problemi = [];
let cambiato = false;

for (const a of APP) {
  let d;
  try {
    d = await leggiStore(a.store);
  } catch (e) {
    // Un intoppo dello store non e' un problema nostro: si riprova domani.
    console.log(`${a.nome}: lo store non risponde (${e.message}), si riprova domani`);
    continue;
  }
  const n = numero(d.latestExternalVersion);
  const ora = [...new Set(d.compatibleDevicePartNumbers || [])].sort();
  if (d.status !== 'APPROVED' || !n || !ora.length) {
    console.log(`${a.nome}: sullo store ${d.status} ${d.latestExternalVersion}, ${ora.length} orologi: non tocco niente`);
    continue;
  }
  const prima = versione[a.chiave] || 0;
  if (!orologi[a.chiave]) {
    orologi[a.chiave] = ora;
    cambiato = true;
  }
  if (n <= prima) {
    console.log(`${a.nome}: ${d.latestExternalVersion} sullo store, minima ${prima}: niente da alzare`);
    continue;
  }
  const persi = orologi[a.chiave].filter((p) => !ora.includes(p));
  if (persi.length) {
    problemi.push(`${a.nome} ${d.latestExternalVersion} va su ${persi.length === 1 ? 'un orologio' : `${persi.length} orologi`} in meno della versione di prima (${persi.join(', ')}): ${a.chiave} resta ${prima}. Chi ha quegli orologi non puo' aggiornare: decidere a mano se alzarla.`);
    continue;
  }
  versione[a.chiave] = n;
  orologi[a.chiave] = ora;
  cambiato = true;
  alzate.push(`${a.nome} ${d.latestExternalVersion} (${a.chiave} ${prima} -> ${n})`);
}

if (cambiato) {
  fs.writeFileSync('versione.json', JSON.stringify(versione, null, 2) + '\n');
  fs.writeFileSync('garmin-orologi.json', JSON.stringify(orologi, null, 2) + '\n');
}
for (const x of alzate) console.log(`Alzata: ${x}`);
for (const x of problemi) console.log(`Da guardare: ${x}`);

if (process.env.GITHUB_OUTPUT) {
  // Solo le chiavi con qualcosa dentro: il workflow guarda se ci sono.
  const riga = (k, v) => (v ? `${k}<<FINE\n${v}\nFINE\n` : '');
  fs.appendFileSync(process.env.GITHUB_OUTPUT,
    riga('cambiato', cambiato ? 'si' : '') + riga('alzate', alzate.join('; ')) + riga('problemi', problemi.map((p) => `- ${p}`).join('\n')));
}
