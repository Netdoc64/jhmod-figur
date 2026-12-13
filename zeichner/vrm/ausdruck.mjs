// Bildet die 52 Gesichtswerte auf die Ausdruecke und Formen einer Figurdatei ab. Die Regeln stehen als Daten in
// daten/vrm-ausdruecke.json; hier steht nur, wie sie angewendet werden.
//
// Ergebnis ist je Netz ein Feld mit einem Gewicht je Form (0 bis 1). Reine Rechnung.

const klein = (s) => String(s).toLowerCase();

/**
 * Der Name einer Form, wie er verglichen wird: ohne den Teil vor dem letzten Trenner (`Netz.Form`), Endungen fuer
 * die Seite ausgeschrieben, klein. Die Regeln stehen in der Tafel (`formnamen`).
 */
export function formName(name, regeln) {
  let n = String(name ?? '');
  for (const t of regeln?.trenner ?? []) if (t && n.includes(t)) n = n.slice(n.lastIndexOf(t) + t.length);
  n = n.toLowerCase();
  for (const [ende, lang] of regeln?.endungen ?? []) if (n.endsWith(ende)) { n = n.slice(0, -ende.length) + lang; break; }
  return n;
}

/**
 * - `modell`: aus `leseVrm` (Netze mit `formNamen`, `ausdruecke`, `art`).
 * - `namen`: die 52 Namen in der Reihenfolge des Zeichners.
 * - `tafel`: daten/vrm-ausdruecke.json.
 *
 * Liefert `{ mimik, direkt, ersatz, gewichte(werte, ziel) }`:
 * `mimik` ist `voll` (alle Werte gehen direkt), `grob` (ein Teil geht ueber den Ersatz) oder `keine`;
 * `gewichte` schreibt in `ziel` (ein Float32Array je Netz, aus `leereGewichte`) und liefert es zurueck.
 */
export function erzeugeAbbildung(modell, namen, tafel) {
  const stelle = new Map(namen.map((n, i) => [n, i]));
  const uebersetzt = (name) => (modell.art === 'vrm0' ? tafel.vrm0[klein(name)] ?? name : name);
  const ausdruck = new Map();
  const form = (f) => formName(f, tafel.formnamen);
  // Eine Datei ohne VRM-Angaben hat keine Ausdruecke: bekannte Formnamen (Mundformen, Blinzeln) zaehlen als solche.
  if (modell.art === 'glb') {
    for (const [roh, name] of Object.entries(tafel.formAlsAusdruck?.namen ?? {})) {
      const binden = [];
      modell.netze.forEach((netz, i) => netz.formNamen.forEach((f, j) => { if (form(f) === klein(roh)) binden.push({ netz: i, form: j, gewicht: 1 }); }));
      if (binden.length && !ausdruck.has(klein(name))) ausdruck.set(klein(name), binden);
    }
  }
  for (const a of modell.ausdruecke) if (a.binden.length && !ausdruck.has(klein(uebersetzt(a.name)))) ausdruck.set(klein(uebersetzt(a.name)), a.binden);

  // Direkt: ein Ausdruck mit dem Namen des Werts, sonst jede Form, die so heisst.
  const zuege = []; // { quellen: [[stelle, anteil]], binden: [{netz, form, gewicht}] }
  const direkt = new Set();
  for (const n of namen) {
    let binden = ausdruck.get(klein(n));
    if (!binden) {
      binden = [];
      modell.netze.forEach((netz, i) => netz.formNamen.forEach((f, j) => { if (form(f) === klein(n)) binden.push({ netz: i, form: j, gewicht: 1 }); }));
    }
    if (!binden.length) continue;
    direkt.add(n);
    zuege.push({ quellen: [[stelle.get(n), 1]], binden });
  }

  const ersatz = [];
  for (const e of tafel.ersatz) {
    const binden = ausdruck.get(klein(e.ausdruck));
    if (!binden || direkt.has(e.ausdruck)) continue;
    if ((e.nurOhne ?? []).some((n) => ausdruck.has(klein(n)))) continue;
    const quellen = Object.entries(e.aus).filter(([n]) => stelle.has(n));
    if (quellen.some(([n, anteil]) => anteil > 0 && direkt.has(n))) continue;
    ersatz.push(e.ausdruck);
    zuege.push({ quellen: quellen.map(([n, anteil]) => [stelle.get(n), anteil]), binden });
  }

  const mimik = namen.length && direkt.size === namen.length ? 'voll' : zuege.length ? 'grob' : 'keine';
  return {
    mimik,
    direkt: [...direkt],
    ersatz,
    gewichte(werte, ziel) {
      for (const feld of ziel) feld.fill(0);
      for (const zug of zuege) {
        let x = 0;
        for (const [i, anteil] of zug.quellen) x += werte[i] * anteil;
        if (!(x > 0)) continue;
        if (x > 1) x = 1;
        for (const b of zug.binden) ziel[b.netz][b.form] += x * b.gewicht;
      }
      for (const feld of ziel) for (let i = 0; i < feld.length; i++) feld[i] = feld[i] > 1 ? 1 : feld[i] < 0 ? 0 : feld[i];
      return ziel;
    },
  };
}

/** Ein leeres Gewichtsfeld je Netz des Modells. */
export const leereGewichte = (modell) => modell.netze.map((n) => new Float32Array(n.formen));
