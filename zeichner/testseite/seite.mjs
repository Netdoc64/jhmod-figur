// Testseite: steuert den Zeichner mit den Nachrichten des Steuerformats, so wie es ein Host tut.

import { starteZeichner } from '../zeichner.mjs';
import { NAMEN, probeBilder } from './probe.mjs';

const lies = async (pfad) => (await fetch(new URL(pfad, import.meta.url))).json();
const [grundfigur, stimmungen, grenzen, gesichtswerte, koerper, kamera, detailstufen] = await Promise.all([
  lies('../../figuren/funke/figur.json'),
  lies('../../daten/stimmungen.json'),
  lies('../../daten/zeichner-grenzen.json'),
  lies('../../format/gesichtswerte.json'),
  lies('../../daten/koerper.json'),
  lies('../../daten/kamera.json'),
  lies('../../daten/detailstufen.json'),
]);

// Mit ?figur=0 (oder 1, …) zeigt die Seite eine angepasste Figur aus format/figur-beispiele.json statt der Grundfigur.
let figur = grundfigur;
const wahl = new URLSearchParams(location.search).get('figur');
if (wahl !== null) {
  const [{ pruefeWerte, anwenden }, figurGrenzen, beispiele] = await Promise.all([
    import('../../pruefer/werte.mjs'),
    lies('../../daten/figur-grenzen.json'),
    lies('../../format/figur-beispiele.json'),
  ]);
  const befund = pruefeWerte(beispiele.gueltig[Number(wahl)] ?? null, figurGrenzen);
  if (befund.ok) figur = anwenden(grundfigur, befund.figur, figurGrenzen);
}

// Was die Umgebung ueber den Rechner weiss; danach richten sich die Grenzen des Zeichners (laden.mjs).
const rechner = { speicher_gb: navigator.deviceMemory };

// Figurdatei: mit ?vrm=1 (VRM 1.0), ?vrm=0 (VRM 0.x), ?vrm=voll (mit den 52 feinen Formen) oder ?vrm=glb (dieselbe
// Figur ohne VRM-Angaben, Knochen mit den Namen eines verbreiteten Skeletts) zeichnet die Seite
// die Prueffigur aus prueffigur.mjs; ueber das Feld „Figurdatei“ eine Datei vom eigenen Rechner. Beide gehen denselben
// Weg: erst der Pruefer, dann der Leser, dann der Zeichner. Geladen wird nichts.
let datei = null;
let dateiHinweis = '';
async function nimmDatei(bytes) {
  const [{ ladeFigurdatei, grenzenFuerRechner }, { erzeugeVrmMaler }, figurGrenzen, tafel, knochenNamen] = await Promise.all([
    import('../vrm/laden.mjs'),
    import('../vrm/maler.mjs'),
    lies('../../daten/figur-grenzen.json'),
    lies('../../daten/vrm-ausdruecke.json'),
    lies('../../daten/knochen-namen.json'),
  ]);
  grenzen.vrm = grenzenFuerRechner(grenzen.vrm, rechner);
  const r = ladeFigurdatei(bytes, { figurGrenzen, zeichnerGrenzen: grenzen, gesichtswerte: gesichtswerte.namen, knochenNamen });
  datei = r.ok ? { modell: r.modell, tafel, maler: erzeugeVrmMaler } : null;
  dateiHinweis = r.ok ? [r.befund.vrm ? `Figurdatei (VRM ${r.befund.vrm})` : 'Figurdatei (GLB ohne VRM-Angaben)', ...r.befund.hinweise, ...r.modell.hinweise].join(' · ') : `Figurdatei abgewiesen: ${r.grund}`;
  globalThis.befund = r.befund;
}
const probe = new URLSearchParams(location.search).get('vrm');
if (probe !== null) {
  const { prueffigur } = await import('./prueffigur.mjs');
  const ohneAngaben = (g) => {
    delete g.extensions;
    delete g.extensionsUsed;
    ['Hips', 'Spine', 'Neck', 'Head', 'LeftArm', 'RightArm'].forEach((name, i) => { g.nodes[i].name = `mixamorig:${name}`; });
  };
  await nimmDatei(prueffigur(probe === 'voll' ? { namen: gesichtswerte.namen } : probe === 'glb' ? { aendern: ohneAngaben } : { fassung: probe === '0' ? '0' : '1' }));
}

const $ = (id) => document.getElementById(id);
const rahmen = $('rahmen');
const zustand = { text: 'lädt …', messung: '' };
let zeichner = null;
let generation = 0;
let takt = null;

function zeigeStand() {
  $('stand').textContent = [zustand.text, zustand.messung].filter(Boolean).join(' · ');
  $('dateistand').textContent = dateiHinweis;
}

function melde(m) {
  if (m.art === 'stand') {
    const texte = {
      laedt: 'lädt …',
      bereit: m.figur ? `Figurdatei bereit (WebGPU), Mimik ${m.figur.mimik}` : 'Figur bereit (WebGPU)',
      ersatz: `Ersatzbild in 2D – ${m.grund}`,
      fehler: `Die Figur kann hier nicht gezeichnet werden: ${m.grund}`,
    };
    zustand.text = texte[m.zustand] ?? m.zustand;
  } else if (m.art === 'messung') {
    const grafik = m.grafik_ms === null ? '' : `, Grafikeinheit ${m.grafik_ms.toFixed(1)} ms`;
    zustand.messung = `${m.bilder} Bilder je Sekunde, ${m.mittel_ms.toFixed(2)} ms je Bild${grafik} · Detailstufe ${detailstufen.stufen[m.detail].titel}, Gesicht ${m.gesicht_px} Bildpunkte hoch`;
    globalThis.messung = m;
  }
  zeigeStand();
}

function neueFlaeche() {
  const c = document.createElement('canvas');
  rahmen.replaceChildren(c);
  return c;
}

function passeGroesse() {
  const d = Math.min(globalThis.devicePixelRatio || 1, 2);
  zeichner?.groesse(rahmen.clientWidth * d, rahmen.clientHeight * d);
}

async function start() {
  zeichner?.ende();
  zustand.messung = '';
  zeichner = await starteZeichner({
    neueFlaeche,
    figur,
    stimmungen,
    grenzen,
    koerper,
    kamera,
    detailstufen,
    mundVorsilben: gesichtswerte.mundVorsilben,
    melde,
    nur: $('flach').checked ? 'flach' : null,
    datei,
  });
  passeGroesse();
  zeichner.nachricht({ art: 'bewegung', verringern: $('ruhig').checked });
  zeichner.nachricht({ art: 'stufe', name: $('stufe').value });
  zeichner.nachricht({ art: 'strom', akku: $('akku').checked });
  kameraSetzen();
  // Fuer Versuche in der Konsole.
  globalThis.zeichner = zeichner;
}

function kameraSetzen() {
  const wahl = $('kamera').value;
  zeichner.nachricht(wahl ? { art: 'kamera', folgen: false, einstellung: wahl } : { art: 'kamera', folgen: true });
}

function still() {
  if (takt) clearInterval(takt);
  takt = null;
  zeichner.nachricht({ art: 'halt', generation });
  zeichner.nachricht({ art: 'haltung', name: 'ruhe' });
  $('untertitel').textContent = '';
}

function sprich() {
  still();
  const text = $('satz').value.trim();
  if (!text) return;
  generation += 1;
  const zug = `probe-${generation}`;
  const meine = generation;
  const rate = 60;
  const bilder = probeBilder(text, rate);
  zeichner.nachricht({ art: 'zug', zug, generation: meine, namen: NAMEN, bildrate: rate });
  // Wie ein Host: die Werte kommen in Stuecken, die Uhr laeuft daneben.
  const stueck = grenzen.steuerung.bilderJeNachrichtMax;
  for (let i = 0; i < bilder.length; i += stueck) {
    zeichner.nachricht({ art: 'werte', zug, generation: meine, ab_ms: (i * 1000) / rate, bilder: bilder.slice(i, i + stueck) });
  }
  zeichner.nachricht({ art: 'haltung', name: 'sprechen' });
  $('untertitel').textContent = text;
  const ab = performance.now();
  const dauer = (bilder.length * 1000) / rate;
  zeichner.nachricht({ art: 'uhr', zug, generation: meine, t_ms: 0, laeuft: true });
  takt = setInterval(() => {
    const t = performance.now() - ab;
    if (t >= dauer) {
      clearInterval(takt);
      takt = null;
      zeichner.nachricht({ art: 'ende', zug, generation: meine });
      zeichner.nachricht({ art: 'haltung', name: 'ruhe' });
      $('untertitel').textContent = '';
      return;
    }
    zeichner.nachricht({ art: 'uhr', zug, generation: meine, t_ms: t, laeuft: true });
  }, 100);
}

function knoepfe(ziel, eintraege, druck, einzeln) {
  const feld = $(ziel);
  for (const [name, e] of Object.entries(eintraege)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = e.titel;
    if (einzeln) b.setAttribute('aria-pressed', String(name === einzeln));
    b.addEventListener('click', () => {
      if (einzeln) for (const x of feld.children) x.setAttribute('aria-pressed', String(x === b));
      druck(name);
    });
    feld.append(b);
  }
}

let stimmung = stimmungen.neutral;
knoepfe('stimmungen', stimmungen.stimmungen, (name) => {
  stimmung = name;
  zeichner.nachricht({ art: 'stimmung', name });
}, stimmungen.neutral);
knoepfe('gesten', stimmungen.gesten, (name) => zeichner.nachricht({ art: 'stimmung', name: stimmung, geste: name }));
knoepfe('haltungen', stimmungen.haltungen, (name) => zeichner.nachricht({ art: 'haltung', name }), stimmungen.ruhehaltung);

for (const [name, s] of Object.entries(grenzen.stufen)) {
  const o = new Option(`${s.titel} (${s.bildrate} Bilder je Sekunde)`, name, name === grenzen.stufeVorgabe, name === grenzen.stufeVorgabe);
  $('stufe').append(o);
}

$('kamera').append(new Option('folgt dem Gespräch', '', true, true));
for (const [name, e] of Object.entries(kamera.einstellungen)) $('kamera').append(new Option(`steht: ${e.titel}`, name));
$('kamera').addEventListener('change', kameraSetzen);
$('akku').addEventListener('change', (e) => zeichner.nachricht({ art: 'strom', akku: e.target.checked }));

$('sprich').addEventListener('click', sprich);
$('still').addEventListener('click', still);
$('pause').addEventListener('change', (e) => zeichner.nachricht({ art: 'pause', an: e.target.checked }));
$('ruhig').addEventListener('change', (e) => zeichner.nachricht({ art: 'bewegung', verringern: e.target.checked }));
$('stufe').addEventListener('change', (e) => zeichner.nachricht({ art: 'stufe', name: e.target.value }));
$('flach').addEventListener('change', start);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') still();
});
// Verdeckt heisst Pause: der Zeichner steht, bis die Seite wieder sichtbar ist.
document.addEventListener('visibilitychange', () => {
  zeichner?.nachricht({ art: 'pause', an: document.hidden || $('pause').checked });
});
new ResizeObserver(passeGroesse).observe(rahmen);
// Wandert das Fenster auf einen anderen Bildschirm, zaehlen dessen Bildpunkte.
(function dichte() {
  globalThis.matchMedia(`(resolution: ${globalThis.devicePixelRatio}dppx)`).addEventListener('change', () => { passeGroesse(); dichte(); }, { once: true });
})();

$('ruhig').checked = globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
await start();

$('datei').addEventListener('change', async () => {
  const gewaehlt = $('datei').files[0];
  if (!gewaehlt) return;
  await nimmDatei(new Uint8Array(await gewaehlt.arrayBuffer()));
  await start();
});
