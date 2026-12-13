// Angepasste Figur: Werte auf einer Grundfigur (format/FIGUR.md). Prueft eine solche Beschreibung und rechnet aus
// ihr und der Grundfigur die Figur, die der Zeichner nimmt.
//
// Die Beschreibung ist Daten. Hier wird nichts ausgefuehrt, nichts geladen und keine Verbindung geoeffnet. Alle
// Grenzen und Listen kommen als Wert herein (daten/figur-grenzen.json); in diesem Code steht keine.

export const FORMAT = 'jhmod-figur-werte';
export const FASSUNG = 1;

const FELDER = ['format', 'fassung', 'id', 'titel', 'basiert_auf', 'regler', 'haare', 'kleidung', 'farben', 'angaben'];
const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const muster = (liste) => liste.map((m) => new RegExp(m, 'i'));

/** Ob `text` nach den Regeln der Grenzen wie eine Adresse oder wie Programmtext aussieht: `'adresse'`, `'skript'` oder `null`. */
export function textArt(text, zeichenkette) {
  if (muster(zeichenkette.skriptMuster).some((m) => m.test(text))) return 'skript';
  if (muster(zeichenkette.adressMuster).some((m) => m.test(text))) return 'adresse';
  return null;
}

/**
 * Prueft eine angepasste Figur. `eingabe` ist der Text der Datei oder das schon gelesene Objekt.
 * Liefert `{ ok, befunde, figur }`: `befunde` nennt jede Abweisung mit `code`, `stelle` und `text`; `figur` ist bei
 * `ok` die Beschreibung in fester Form (nur bekannte Felder, in fester Reihenfolge). Wirft nie.
 *
 * Codes: `groesse`, `kaputt`, `format`, `feld`, `id`, `titel`, `grundfigur`, `regler`, `haare`, `kleidung`, `farbe`,
 * `angaben`, `adresse`, `skript`.
 */
export function pruefeWerte(eingabe, grenzen) {
  const g = grenzen.werte;
  const befunde = [];
  const nein = (code, stelle, text) => befunde.push({ code, stelle, text });
  const ende = () => ({ ok: false, befunde });

  let v = eingabe;
  if (typeof eingabe === 'string') {
    if (new TextEncoder().encode(eingabe).length > g.dateiMax_bytes) {
      nein('groesse', '', `Die Beschreibung ist größer als ${g.dateiMax_bytes} Bytes.`);
      return ende();
    }
    try {
      v = JSON.parse(eingabe);
    } catch {
      nein('kaputt', '', 'Die Beschreibung ist kein lesbares JSON.');
      return ende();
    }
  }
  if (!istObjekt(v)) {
    nein('kaputt', '', 'Die Beschreibung ist kein Objekt.');
    return ende();
  }
  if (typeof eingabe !== 'string' && new TextEncoder().encode(JSON.stringify(v)).length > g.dateiMax_bytes) {
    nein('groesse', '', `Die Beschreibung ist größer als ${g.dateiMax_bytes} Bytes.`);
    return ende();
  }
  if (v.format !== FORMAT || v.fassung !== FASSUNG) {
    nein('format', 'format', `Erwartet wird das Format ${FORMAT} in Fassung ${FASSUNG}.`);
    return ende();
  }
  for (const k of Object.keys(v)) if (!FELDER.includes(k)) nein('feld', k, `Das Feld ${k} gibt es in diesem Format nicht.`);

  const text = (wert, stelle, max, code) => {
    if (typeof wert !== 'string' || !wert.trim() || wert.length > max) {
      nein(code, stelle, `${stelle} muss ein Text mit höchstens ${max} Zeichen sein.`);
      return '';
    }
    const art = textArt(wert, grenzen.zeichenkette);
    if (art === 'adresse') nein('adresse', stelle, `${stelle} darf keine Adresse nennen.`);
    if (art === 'skript') nein('skript', stelle, `${stelle} darf keinen Programmtext enthalten.`);
    return wert;
  };

  const id = typeof v.id === 'string' && new RegExp(g.idMuster).test(v.id) ? v.id : '';
  if (!id) nein('id', 'id', 'Die Kennung besteht aus Kleinbuchstaben, Ziffern und _, beginnt mit einem Buchstaben und hat höchstens 32 Zeichen.');
  const titel = text(v.titel, 'titel', g.titelMax, 'titel');
  if (!g.grundfiguren.includes(v.basiert_auf)) nein('grundfigur', 'basiert_auf', `Die Grundfigur ist unbekannt. Bekannt: ${g.grundfiguren.join(', ')}.`);

  const regler = {};
  if (v.regler !== undefined && !istObjekt(v.regler)) nein('regler', 'regler', 'regler muss ein Objekt sein.');
  for (const [name, x] of Object.entries(istObjekt(v.regler) ? v.regler : {})) {
    if (!Object.hasOwn(g.regler, name)) nein('regler', `regler.${name}`, `Den Regler ${name} gibt es nicht.`);
    else if (typeof x !== 'number' || !Number.isFinite(x) || x < g.reglerMin || x > g.reglerMax) {
      nein('regler', `regler.${name}`, `Der Regler ${name} liegt zwischen ${g.reglerMin} und ${g.reglerMax}.`);
    } else if (x !== 0) regler[name] = x;
  }

  const form = (wert, tafel, code) => {
    if (wert === undefined) return undefined;
    if (typeof wert !== 'string' || !Object.hasOwn(tafel, wert)) {
      nein(code, code, `Unbekannte Form. Bekannt: ${Object.keys(tafel).join(', ')}.`);
      return undefined;
    }
    return wert;
  };
  const haare = form(v.haare, g.haare, 'haare');
  const kleidung = form(v.kleidung, g.kleidung, 'kleidung');

  const farben = {};
  if (v.farben !== undefined && !istObjekt(v.farben)) nein('farbe', 'farben', 'farben muss ein Objekt sein.');
  const farbe = new RegExp(g.farbMuster);
  for (const [name, x] of Object.entries(istObjekt(v.farben) ? v.farben : {})) {
    if (!Object.hasOwn(g.farben, name)) nein('farbe', `farben.${name}`, `Die Farbe ${name} lässt sich nicht anpassen.`);
    else if (typeof x !== 'string' || !farbe.test(x)) nein('farbe', `farben.${name}`, 'Eine Farbe hat die Form #rrggbb mit Kleinbuchstaben.');
    else farben[name] = x;
  }

  const angaben = {};
  if (!istObjekt(v.angaben)) nein('angaben', 'angaben', 'Es fehlen die Angaben zu Herkunft, Lizenz und Alterseinstufung.');
  else {
    for (const k of Object.keys(v.angaben)) if (!g.angabenFelder.includes(k)) nein('feld', `angaben.${k}`, `Das Feld angaben.${k} gibt es nicht.`);
    angaben.herkunft = text(v.angaben.herkunft, 'angaben.herkunft', g.textMax, 'angaben');
    angaben.lizenz = text(v.angaben.lizenz, 'angaben.lizenz', g.textMax, 'angaben');
    if (!g.alterseinstufungen.includes(v.angaben.alterseinstufung)) {
      nein('angaben', 'angaben.alterseinstufung', `Die Alterseinstufung ist eine von: ${g.alterseinstufungen.join(', ')}.`);
    } else angaben.alterseinstufung = v.angaben.alterseinstufung;
  }

  if (befunde.length) return ende();
  const figur = { format: FORMAT, fassung: FASSUNG, id, titel, basiert_auf: v.basiert_auf, regler };
  if (haare !== undefined) figur.haare = haare;
  if (kleidung !== undefined) figur.kleidung = kleidung;
  figur.farben = farben;
  figur.angaben = angaben;
  return { ok: true, befunde, figur };
}

/**
 * Rechnet aus der Grundfigur (figuren/<name>/figur.json) und einer geprueften angepassten Figur die Figur fuer den
 * Zeichner: Farben ersetzt, dazu `masse` (Anteil je Mass des Zeichners, 1 = unveraendert), `haare` und `kleidung`
 * (die Zahlen der gewaehlten Form). Der Zeichner nimmt davon nur, was er kennt.
 */
export function anwenden(grundfigur, werte, grenzen) {
  const g = grenzen.werte;
  const masse = {};
  for (const [name, x] of Object.entries(werte.regler ?? {})) {
    for (const w of g.regler[name]?.wirkung ?? []) {
      const faktor = 1 + w.anteil * x;
      if (w.stelle === undefined) masse[w.mass] = (masse[w.mass] ?? 1) * faktor;
      else {
        const liste = Array.isArray(masse[w.mass]) ? masse[w.mass] : [];
        while (liste.length <= w.stelle) liste.push(1);
        liste[w.stelle] *= faktor;
        masse[w.mass] = liste;
      }
    }
  }
  const farben = { ...grundfigur.farben };
  for (const [name, e] of Object.entries(g.farben)) if (e.vorgabe && !farben[name]) farben[name] = e.vorgabe;
  Object.assign(farben, werte.farben ?? {});
  const zahlen = (tafel, name) => {
    const { titel: _titel, ...rest } = tafel[name] ?? {};
    return Object.keys(rest).length ? rest : undefined;
  };
  const figur = {
    ...grundfigur,
    id: werte.id,
    titel: werte.titel,
    basiert_auf: grundfigur.id,
    herkunft: werte.angaben.herkunft,
    lizenz: werte.angaben.lizenz,
    farben,
    masse,
  };
  const haare = werte.haare && zahlen(g.haare, werte.haare);
  const kleidung = werte.kleidung && zahlen(g.kleidung, werte.kleidung);
  if (haare) figur.haare = haare;
  if (kleidung) figur.kleidung = kleidung;
  return figur;
}

/** Die Schritte eines Reglers fuer eine Ansicht: `[{ wert, text }]` mit den Worten des Reglers eingesetzt. */
export function stufen(name, grenzen) {
  const r = grenzen.werte.regler[name];
  return grenzen.werte.stufen.map((s) => ({ wert: s.wert, text: s.text.replace('{niedrig}', r.niedrig).replace('{hoch}', r.hoch) }));
}
