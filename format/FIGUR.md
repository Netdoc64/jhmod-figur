# Figuren: angepasste Figur und Figurdatei

Zwei Wege führen zu einer eigenen Figur. Beide liefern **Daten**: nichts davon wird je ausgeführt, und nichts wird
nachgeladen.

| Weg | Was | Format | Prüfer |
|---|---|---|---|
| Anpassen | Werte auf einer mitgelieferten Grundfigur: Gesichtsform, Haare, Kleidung, Farben, Körperbau | `jhmod-figur-werte` (JSON, unten) | [`pruefer/werte.mjs`](../pruefer/werte.mjs) |
| Neu bauen | eine ganze Figur aus einem 3D-Programm | VRM (glTF binär) | [`pruefer/vrm.mjs`](../pruefer/vrm.mjs) |

Alle Grenzen und Listen stehen in [`daten/figur-grenzen.json`](../daten/figur-grenzen.json), keine im Code.

```sh
node pruefer/figur-pruefen.mjs meine-figur.json
node pruefer/figur-pruefen.mjs figur.vrm --absicht teilen
```

## Angepasste Figur (`jhmod-figur-werte`, Fassung 1)

```json
{
  "format": "jhmod-figur-werte", "fassung": 1,
  "id": "funke_rot", "titel": "Funke in Rot", "basiert_auf": "funke",
  "regler": { "gesicht_breite": 0.5, "augen_groesse": -0.5, "schultern": 1 },
  "haare": "kurz", "kleidung": "shirt",
  "farben": { "haut": "#f1d3bd", "haare": "#a8482c", "kleidung": "#8a3d4a" },
  "angaben": { "herkunft": "Im Modul angepasst.", "lizenz": "MIT OR Apache-2.0", "alterseinstufung": "alle" }
}
```

| Feld | Regel |
|---|---|
| `id` | Kleinbuchstabe, dann Kleinbuchstaben, Ziffern oder `_`, höchstens 32 Zeichen |
| `titel` | Text für Menschen |
| `basiert_auf` | eine Grundfigur aus `werte.grundfiguren` |
| `regler` | je Regler −1 bis 1; 0 oder fehlend ist die Grundfigur. Die Namen und was sie bewirken: `werte.regler` |
| `haare`, `kleidung` | Name einer Form aus `werte.haare` bzw. `werte.kleidung`; fehlend heißt wie die Grundfigur |
| `farben` | nur die Farben aus `werte.farben`, jede als `#rrggbb` |
| `angaben` | `herkunft`, `lizenz`, `alterseinstufung`; alle drei Pflicht |

Abgewiesen wird jedes unbekannte Feld, jeder Wert außerhalb der Grenzen und jeder Text, der eine Adresse oder
Programmtext enthält. Das [Schema](figur.schema.json) beschreibt die Form; maßgeblich ist der Prüfer.
[`figur-beispiele.json`](figur-beispiele.json) nennt gültige und ungültige Figuren mit dem erwarteten Befund.

`anwenden(grundfigur, werte, grenzen)` rechnet daraus die Figur für den Zeichner: die Farben ersetzt, `masse` (Anteil je
Maß, 1 = unverändert), dazu die Zahlen der gewählten Haar- und Kleidungsform.

Eine angepasste Figur ist klein (höchstens `werte.dateiMax_bytes`) und trägt sich als Text von einem Rechner zum
nächsten: Was der Prüfer als `figur` zurückgibt, nimmt jeder Prüfer derselben Fassung wieder an.

## Figurdatei (VRM)

Der Prüfer liest die Datei, vermisst sie und urteilt. Er zeichnet nicht und entpackt keine Bilder: von einem Bild liest
er nur den Kopf mit Breite und Höhe.

| Befund | Wann |
|---|---|
| `groesse` | Datei, beschreibender Teil oder ein Text größer als erlaubt |
| `kaputt` | keine binäre glTF-2-Datei, abgeschnitten, Anhang hinter dem Ende, Verweise neben den Datenteil, zu tief verschachtelt |
| `dateiart` | ein Bild, das weder PNG noch JPEG ist oder dessen Inhalt nicht zur Angabe passt; ein Teil unbekannter Art |
| `adresse` | irgendein Verweis `uri` (auch eine Datei daneben, auch eingebettete Daten), ein zweiter Datenteil, eine Adresse in einem Namen oder Zusatzfeld |
| `skript` | eine Erweiterung, die Abfolgen oder Programme tragen kann; Programmtext in einem Text |
| `erweiterung` | eine Erweiterung, die nicht in `vrm.erweiterungenErlaubt` steht |
| `textur` | ein Bild mit einer Kante über `vrm.texturMax_px`, zu viele Bilder, zu viele Bildpunkte zusammen |
| `dreiecke`, `knoten`, `knochen`, `netze` | mehr als die Grenze |
| `kein_vrm` | die Datei trägt keine VRM-Angaben (Rechte, Urheber) |
| `lizenz` | die Einreichung will mehr, als die Rechte in der Datei erlauben |

### Rechte

Die Rechte stehen in der Datei selbst. Der Prüfer liest sie einzeln; **fehlt eine Angabe oder hat sie einen Wert, den es
nicht gibt, gilt das Strengere.** VRM 0.x hat andere Feldnamen und wird in dieselben Ergebnisse übersetzt
(`vrm.rechte.vrm0`).

| Ergebnis | VRM 1.0 | streng |
|---|---|---|
| `nutzer`: `alle` oder `eigen` | `avatarPermission` = `everyone` | `eigen`: nur eigener Gebrauch, kein Teilen |
| `teilen` | `allowRedistribution` = `true` | `nein` |
| `abwandeln`: `nein`, `ja`, `weitergeben` | `modification` | `nein`: auch keine erzeugten Detailstufen zum Teilen |
| `verkauf` | `commercialUsage` außer `personalNonProfit` | `nein`: nur kostenlos |
| `ab18` | `allowExcessivelySexualUsage` = `true` | `nein` |
| `gewalt`, `hass`, `politik` | die drei weiteren `allow…Usage` | `nein` |
| `nennung` | `creditNotation` außer `unnecessary` | `ja`: der Urheber steht sichtbar am Eintrag |

Adressen in den Rechte-Angaben (`licenseUrl` und die anderen Felder aus `vrm.adressfelder`) werden angezeigt und nie
geladen.

**Für den eigenen Gebrauch auf dem eigenen Rechner weist keine Rechte-Angabe ab.** Eine Einreichung nennt ihre
`absicht` (`teilen`, `abgewandelt_teilen`, `verkauf`, `ab18`); widerspricht die Datei, lautet der Befund `lizenz`.

### Mimik

Der Prüfer meldet `mimik`: `voll` (alle 52 Gesichtswerte aus [`gesichtswerte.json`](gesichtswerte.json) als Formen im
Netz), `grob` (nur die fünf Mundformen von VRM; der Mund spricht mit, die Mimik wird gröber) oder `keine`.

### Was der Prüfer nicht tut

| Nicht gebaut | Folge |
|---|---|
| Bilder neu kodieren | ein Bild wird nur am Kopf vermessen; der Zeichner entpackt es zu Bildpunkten und legt es neu auf die Grafikeinheit |
| Detailstufen erzeugen | nicht gebaut, auch nicht im Zeichner |
| Ersatz-Mimik bauen | der Prüfer meldet nur, dass sie gröber wird; die Abbildung macht der Zeichner ([Tafel](../daten/vrm-ausdruecke.json)) |

### Was der Zeichner für Figurdateien nicht tut

Der Zeichner ([`zeichner/vrm/`](../zeichner/vrm/laden.mjs)) zeichnet eine Figurdatei, die der Prüfer angenommen hat.

| Nicht gebaut | Folge |
|---|---|
| Körperbewegungen, Gesten am Körper, Atmen | die Figur steht; es bewegen sich Kopf, Augen, Lider und Mund |
| Federknochen (`VRMC_springBone`), Zwänge zwischen Knoten | Haare und Kleidung bleiben starr |
| Umrisslinien, Schattierungsbilder und die übrigen Angaben von `VRMC_materials_mtoon` | Farbe und Bild je Stoff mit einem weichen Licht |
| Formen, die Normalen ändern; dünn besetzte Zahlenfelder | die Normalen bleiben die der Ruhe; eine Datei mit dünn besetzten Feldern wird mit einem Satz abgelehnt |
| Detailstufen für Figurdateien | jede Datei wird ganz gezeichnet; Bilder über `vrm.texturKante_px` (Grenzen des Zeichners) werden verkleinert |
| Ersatzbild in 2D der Datei | ohne WebGPU erscheint die mitgelieferte Figur |
