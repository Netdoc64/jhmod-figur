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

## Figurdatei (VRM oder GLB)

Angenommen werden VRM 1.0, VRM 0.x und glTF binär ohne VRM-Angaben (GLB), etwa ein gekauftes oder selbst gebautes
Modell. Die Sicherheitsprüfungen sind für alle drei dieselben: keine Adresse, kein Programmtext, keine Erweiterung
außerhalb der Liste, nichts wird ausgeführt oder geladen.

Der Prüfer liest die Datei, vermisst sie und urteilt. Er zeichnet nicht und entpackt keine Bilder: von einem Bild liest
er nur den Kopf mit Breite und Höhe.

| Befund | Wann |
|---|---|
| `groesse` | Datei, beschreibender Teil oder ein Text größer als erlaubt |
| `kaputt` | keine binäre glTF-2-Datei, abgeschnitten, Anhang hinter dem Ende, Verweise neben den Datenteil, zu tief verschachtelt |
| `groesse` (an einem Bild) | ein Bild über `vrm.bildFest` (Kante oder Bildpunkte), oder alle Bilder zusammen über `alleBilder_bildpunkte`: Schutz vor Bildern, die beim Entpacken den Speicher füllen; weist immer ab |
| `kaputt` (an einem Zahlenfeld) | ein Zahlenfeld nennt Zahlen, die nicht in der Datei liegen, oder reicht über seinen Bereich hinaus: Schutz davor, dass wenige Bytes viel Speicher belegen; weist immer ab |
| `dateiart` | ein Bild, das weder PNG noch JPEG ist oder dessen Inhalt nicht zur Angabe passt; ein Teil unbekannter Art |
| `adresse` | irgendein Verweis `uri` (auch eine Datei daneben, auch eingebettete Daten), ein zweiter Datenteil, eine Adresse in einem Namen oder Zusatzfeld |
| `skript` | eine Erweiterung, die Abfolgen oder Programme tragen kann; Programmtext in einem Text |
| `erweiterung` | eine Erweiterung, die nicht in `vrm.erweiterungenErlaubt` steht |
| `gepackt` | Netze oder Bilder in einer Packung, die der Zeichner nicht entpackt (`vrm.nichtLesbar` nennt sie mit dem Satz, was zu tun ist) |
| `lizenz` | die Einreichung will mehr, als die Rechte in der Datei erlauben |

### Größe: Schwellen statt Abweisung

Dreiecke, Knoten, Knochen, Netze und Bilder haben eine Schwelle (`vrm.dreieckeMax`, `knotenMax`, `knochenMax`,
`netzeMax`, `texturenMax`, `texturMax_px`, `texelMax`). Über der Schwelle wird die Datei **angenommen**; der Prüfer nennt
es in `anpassungen` (Codes `dreiecke`, `knoten`, `knochen`, `netze`, `textur`) und als Satz in `hinweise`.

| Wer | Was geschieht über der Schwelle | Wo es steht |
|---|---|---|
| Prüfer | Hinweis, keine Abweisung, solange der Code in `vrm.nurHinweis` steht | [`daten/figur-grenzen.json`](../daten/figur-grenzen.json) |
| Zeichner | Bilder werden beim Entpacken verkleinert; eine Figur über dem Budget des Rechners wird ausgedünnt (nahe Punkte werden zu einem), eine Form über dem Budget weggelassen; beides wird genannt | [`daten/zeichner-grenzen.json`](../daten/zeichner-grenzen.json), Abschnitt `vrm` |
| Rechner | ab wie viel Arbeitsspeicher welche Werte gelten | dort `vrm.rechner.stufen` |

Fest bleiben die Größe der Datei und ihres beschreibenden Teils (`dateiMax_bytes`, `jsonMax_bytes`), die Tiefe und die
Länge eines Texts: daran hängt, ob sich die Datei überhaupt gefahrlos lesen lässt.

### Rechte

Bei VRM stehen die Rechte in der Datei selbst. Der Prüfer liest sie einzeln; **fehlt eine Angabe oder hat sie einen Wert, den es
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

### Rechte einer GLB

Eine GLB trägt keine Rechte. Der Mensch nennt sie beim Ablegen (`mensch.rechte`, dazu `quelle`, `lizenz`, `urheber`,
`name`); die erlaubten Werte je Recht stehen in `vrm.glb.rechte`. **Was er nicht nennt, gilt als das Strengere.** Was die
Datei über sich sagt (Titel, Urheber, Lizenz, Quelle als Text, Pfade in `vrm.glb.angaben`), wird nur angezeigt. Für den
eigenen Gebrauch weist auch hier keine Rechte-Angabe ab; eine VRM-Datei lässt sich durch `mensch` nicht überstimmen.

### Knochen und Formen einer GLB

| Was | Wie der Zeichner es findet | Wo es steht |
|---|---|---|
| Kopf, Hals, Augen, Oberarme | am Namen des Knotens, vereinfacht (klein, ohne Sonderzeichen, ohne Vorsilbe des Werkzeugs) | [`daten/knochen-namen.json`](../daten/knochen-namen.json) |
| die 52 Gesichtswerte | Formen gleichen Namens, auch mit Netzname davor (`Netz.Form`) und `_L`/`_R` für die Seite | [`daten/vrm-ausdruecke.json`](../daten/vrm-ausdruecke.json), `formnamen` |
| Mundformen, Blinzeln ohne feine Formen | bekannte Formnamen zählen als Ausdruck und gehen über den Ersatz | dort `formAlsAusdruck` |
| Arme | hängen sie schon, wird nur der Rest bis `vrm.armeSenken_grad` gesenkt; ohne Unterarm bleiben sie, wie sie sind | [`daten/zeichner-grenzen.json`](../daten/zeichner-grenzen.json) |

Findet sich ein Knochen nicht, bleibt dieser Teil still. Ohne Skelett steht die Figur; gezeichnet wird sie trotzdem.

### Mimik

Der Prüfer meldet `mimik`: `voll` (alle 52 Gesichtswerte aus [`gesichtswerte.json`](gesichtswerte.json) als Formen im
Netz), `grob` (nur die fünf Mundformen von VRM, bei einer GLB ein Teil der Gesichtswerte oder eine bekannte Mundform; der
Mund spricht mit, die Mimik wird gröber) oder `keine` (die Figur wird gezeichnet, ihr Mund spricht nicht mit).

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
| Netze vereinfachen (weniger Dreiecke rechnen) | Bilder über `vrm.texturKante_px` werden verkleinert; ein Netz über dem Budget des Rechners wird grob ausgedünnt (Punkte je Gitterzelle zusammengelegt); ein feineres Verfahren, das Kanten und Nähte schont, gibt es nicht |
| gepackte Netze und Bilder (Draco, Meshopt, KTX2, WebP) | der Prüfer nennt es mit dem Satz, was zu tun ist |
| Bewegungsabläufe der Datei (`animations`) | werden nicht abgespielt |
| Ersatzbild in 2D der Datei | ohne WebGPU erscheint die mitgelieferte Figur |
