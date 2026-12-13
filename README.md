# jhmod-figur

Eine gezeichnete Figur mit Kopf und Körper, die mitspricht: Mund im Takt der Stimme, Stimmung, Blinzeln, Gesten,
Hände im Takt der Rede, eine Kamera, die dem Gespräch folgt.
Gebaut als JHMOD-Modul mit dem [JHMOD-SDK](https://github.com/Netdoc64/jhmod-sdk) (`jhmod-modul` ab 5.3, ABI 5,
Ansicht 8).

Die Figur ist ab Werk **aus**. Sie führt nichts aus: sie zeigt und spricht nur, was der Host ohnehin sagt.

## Anpassen

Im Bereich „Anpassen“ stellt ein Mensch Gesichtsform, Haare, Kleidung, Farben und Körperbau ein. Das sind **Werte auf
der Grundfigur**, kein eigenes Modell ([`format/FIGUR.md`](format/FIGUR.md)).

| Schritt | Was geschieht |
|---|---|
| Regler, Formen, Farben | ändern den Entwurf; jede Änderung wird geprüft, Unzulässiges ändert nichts |
| „Als Zusatz speichern“ | legt die Figur unter ihrem Namen im Speicher des Moduls ab; sie gilt sofort und nach jedem Neustart |
| „Weitergeben und übernehmen“ | zeigt die Figur als kurzen Text zum Kopieren und nimmt einen solchen Text an; so kommt sie auf einen zweiten Rechner |

Ein Text, der keine Figur ist, wird mit Grund abgewiesen. Er wird geprüft und nie ausgeführt.

## Was hier liegt

| Teil | Ort | Wozu |
|---|---|---|
| Modul | [`src/`](src/lib.rs), [`jhmod.json`](jhmod.json), [`ki.md`](ki.md) | zeigt Stand und Schalter, nennt dem Host die Figur (Art `figur`) |
| Zeichner | [`zeichner/`](zeichner/zeichner.mjs) | zeichnet die Figur mit WebGPU, sonst als Ersatzbild in 2D |
| Testseite | [`zeichner/testseite/`](zeichner/testseite/index.html) | der Zeichner in jedem Browser, ohne Host |
| Steuerformat | [`format/STEUERUNG.md`](format/STEUERUNG.md), [Schema](format/figur-steuerung.schema.json), [Beispiele](format/beispiele.json) | Nachrichten vom Host an den Zeichner |
| Gesichtswerte | [`format/gesichtswerte.json`](format/gesichtswerte.json) | die 52 Werte nach ihren ARKit-Namen |
| Stimmungen | [`daten/stimmungen.json`](daten/stimmungen.json) | Stimmungen, Haltungen, Gesten |
| Körper | [`daten/koerper.json`](daten/koerper.json) | Masse, Ruhe- und Sprechbewegungen, Haltungen, Gesten am Körper |
| Kamera | [`daten/kamera.json`](daten/kamera.json) | Einstellungen und Fahrt |
| Detailstufen | [`daten/detailstufen.json`](daten/detailstufen.json) | Schwellen in Bildpunkten, Bildraten, Last, Budget |
| Grenzen | [`daten/zeichner-grenzen.json`](daten/zeichner-grenzen.json) | alle Schwellen und Zeiten des Zeichners |
| Beispielfigur | [`figuren/funke/`](figuren/funke/figur.json) | „Funke“, eigens für dieses Repo gezeichnet |
| Figurformat | [`format/FIGUR.md`](format/FIGUR.md), [Schema](format/figur.schema.json), [Beispiele](format/figur-beispiele.json) | angepasste Figur (Werte auf einer Grundfigur) und was von einer Figurdatei verlangt wird |
| Prüfer | [`pruefer/`](pruefer/figur-pruefen.mjs) | prüft angepasste Figuren und Figurdateien (VRM und GLB); reine Datenprüfung |
| Grenzen der Figuren | [`daten/figur-grenzen.json`](daten/figur-grenzen.json) | Regler, Formen, Farben, Schwellen und Rechte-Tafeln für VRM und GLB |
| Knochennamen | [`daten/knochen-namen.json`](daten/knochen-namen.json) | woran der Leser in einer GLB Kopf, Hals, Augen und Arme erkennt |

## Wer was tut

| | Modul (dieses Repo) | Zeichner (dieses Repo) | Host |
|---|---|---|---|
| Schalter Figur, Stimme, Lautstärke | zeigt sie und ruft Werkzeuge | – | führt aus und merkt sie sich |
| Figur in der Ansicht | nennt Figur, Stimmung, Geste | zeichnet | bettet den Zeichner ein und speist ihn |
| Stimme und Ton | – | – | erzeugt und spielt |
| Lippenbild | – | zeigt es zur Abspielzeit | rechnet es aus dem Ton und schickt es |
| Halt | – | verwirft den Zug im selben Bild | hält Ton und Werte an |

Das Modul bekommt weder Ton noch Bild der Figur. Der Zeichner lädt nichts nach und öffnet keine Verbindung: Figur,
Stimmungen und Grenzen bekommt er als Werte, alles Weitere als Nachrichten des Steuerformats.

## Werkzeuge, die das Modul vom Host braucht

Ein Mensch gibt sie am Host frei; ohne Freigabe zeigt das Modul die Abweisung mit dem nächsten Schritt.

Die Figur ist ein weiteres Feld der Sprachausgabe des Hosts, kein zweiter Speicher.

| Werkzeug | Argumente | Antwort |
|---|---|---|
| `sprachausgabe_stand` | – | `einstellung` mit `figur` (Ja/Nein), `an` (Stimme, Ja/Nein) und `lautstaerke` (0 bis 100); `lage` (`bereit` oder ein anderes Wort); `text` |
| `sprachausgabe_einstellen` | `figur`, `an` oder `lautstaerke` | der neue Stand wie oben |

Fehlt `einstellung.figur`, gilt die Figur als aus. Ist die Stimme an und `lage` nicht `bereit`, zeigt das Modul `text`;
der Host schreibt dort Ursache und nächsten Schritt hinein.

## Ansehen

```sh
node zeichner/testseite/dienen.mjs
```

Dann die genannte Adresse öffnen. Mit `?figur=0` am Ende der Adresse zeigt die Seite eine angepasste Figur aus
[`format/figur-beispiele.json`](format/figur-beispiele.json). Die Testseite hat keine Stimme: „Sprechen“ bewegt nur den Mund, nach einer groben
Schätzung je Buchstabe. Mit „Ersatzbild erzwingen“ läuft das 2D-Bild auch auf einem Rechner mit WebGPU.

## Bauen und prüfen

```sh
cargo test
cargo build --release --target wasm32-unknown-unknown
node --test test/*.test.mjs
```

Ausgeliefert werden `target/wasm32-unknown-unknown/release/jhmod_figur.wasm` und `jhmod.json`. Installieren und
freigeben ist Sache des Hosts und eines Menschen.

## Stand

| Teil | Stand |
|---|---|
| Modul 0.3.0 | fertig, mit Tests: Schalter, Anpassen, Speichern, Weitergeben als Text, angepasste Figur an den Host |
| Angepasste Figur beim Host | das Modul nennt sie im Feld `werte` der Figur (Ansicht 9, SDK 5.3), sobald der Host mit `schirm` mindestens Fassung 9 meldet und die Figur von der Grundfigur abweicht. Ein älterer Host zeigt die Grundfigur, und das Modul sagt das im Bereich „Anpassen“. **Nicht in einem Host angesehen**, nur gegen den Vertrag getestet |
| Zeichner: angepasste Figur | Maße, Haare, Kleidung und Farben in WebGPU und im Ersatzbild; auf der Testseite angesehen (`?figur=0`). Haare und Kleidung sind aufgemalte Flächen, keine eigene Form |
| Zeichner: Ablauf, WebGPU, Ersatzbild 2D | fertig, mit Tests; auf der Testseite angesehen |
| Zeichner: WebGL2 als Zwischenstufe | **nicht gebaut**; ohne WebGPU kommt gleich das Ersatzbild |
| Figur | nur Kopf und Schultern der Beispielfigur; Körper und Detailstufen folgen |
| Figurformat und Prüfer | fertig, mit Tests: angepasste Figur; VRM und GLB werden geprüft (Adressen, Programme, Erweiterungen, Rechte; Größen über einer Schwelle nur als Hinweis) |
| Zeichner: Figurdatei (VRM) | [`zeichner/vrm/`](zeichner/vrm/laden.mjs): erst der Prüfer, dann der Leser, dann WebGPU. Netze mit Haut, Formen für die Mimik, Farbe und Bild je Stoff, Kopf, Blick und hängende Arme; die 52 Gesichtswerte gehen direkt auf gleichnamige Formen oder über einen Ersatz auf die Mundformen und Lider der Datei ([Tafel](daten/vrm-ausdruecke.json)). Mit Tests; auf der Testseite mit einer im Code erzeugten Prüffigur angesehen (`?vrm=1`, `?vrm=0`), **nicht** mit einer Datei aus einem Zeichenprogramm. **Nicht gebaut:** Körperbewegungen und Gesten am Körper, Federknochen (Haare, Kleidung), Umrisslinien und die übrigen Stoff-Angaben, Detailstufen, ein Ersatzbild in 2D der Datei (ohne WebGPU erscheint die mitgelieferte Figur) ([Liste](format/FIGUR.md#was-der-zeichner-für-figurdateien-nicht-tut)) |
| Lippenbild | kommt vom Host; die Testseite schätzt nur |
| Messung | Bildzeit je Bild wird gemeldet; Grafikspeicher und Strom sind nicht gemessen |

## Verboten

Dieses Repo und Figuren, die hierher eingereicht werden, bilden keinen echten Menschen nach, keine fremde Figur aus
Spiel, Film oder Marke, und keine Figur, die sich als Bank, Behörde oder Support ausgibt. Minderjährig wirkende
Figuren in sexuellem Zusammenhang sind ausgeschlossen, gleich welches Alter angegeben ist.

## Lizenz

Wahlweise unter einer dieser Lizenzen:

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE))
- MIT-Lizenz ([LICENSE-MIT](LICENSE-MIT))

Das gilt für Code, Daten und die Beispielfigur. Beiträge, die zur Aufnahme eingereicht werden, stehen ohne
ausdrückliche andere Angabe unter beiden Lizenzen (wie in der Apache-2.0-Lizenz beschrieben), ohne weitere Bedingungen.

Stimmen- und Lippenmodelle gehören nicht zu diesem Repo. Ein Host lädt sie unter ihrer eigenen Lizenz.
