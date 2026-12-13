# Bauplan für Coding-Agenten: Modul `figur`

Diese Datei ist für dich, den Coding-Agenten. Der Mensch muss weder Rust noch WebGPU kennen.

## Was hier liegt

| Ordner | Was | Sprache |
|---|---|---|
| `src/`, `jhmod.json`, `ki.md` | das Modul: Stand, Schalter, das Element `figur` in der Ansicht, Bereich „Anpassen“ (`src/anpassen.rs`) | Rust, `wasm32-unknown-unknown` |
| `zeichner/` | der Zeichner: Ablauf (`pose.mjs`), Körper (`koerper.mjs`), Kamera (`kamera.mjs`), Detailstufen (`detail.mjs`), Gesichtsform (`gesicht.mjs`), WebGPU (`raum.mjs`), Ersatzbild in 2D (`flach.mjs`), Einstieg (`zeichner.mjs`), Testseite | JavaScript-Module ohne Pakete |
| `zeichner/vrm/` | Zeichner für Figurdateien im Format VRM: Weg vom Prüfer zum Modell (`laden.mjs`), Leser (`lesen.mjs`), Abbildung der 52 Gesichtswerte auf die Ausdrücke der Datei (`ausdruck.mjs`, Regeln in `daten/vrm-ausdruecke.json`), Gerüst und Kamera (`geruest.mjs`), WebGPU (`maler.mjs`) | JavaScript-Module ohne Pakete |
| `format/` | Steuerformat (Schema, Beispiele, Beschreibung) und die Namen der 52 Gesichtswerte | JSON, Markdown |
| `daten/` | Stimmungen, Haltungen, Gesten; Körper mit Bewegungen; Kamera; Detailstufen; Grenzen des Zeichners; Sperrliste | JSON |
| `figuren/` | mitgelieferte Beispielfigur | JSON |
| `pruefer/` | Prüfer für angepasste Figuren (`werte.mjs`) und Figurdateien im Format VRM (`vrm.mjs`), Befehlszeile (`figur-pruefen.mjs`) | JavaScript-Module ohne Pakete |
| `test/` | Tests für Zeichner, Daten und „offenes Repo“ | `node --test` |

Den Vertrag zwischen Modul und Host legt das SDK fest: [jhmod-sdk](https://github.com/Netdoc64/jhmod-sdk),
`jhmod-modul/vertrag.json` und `docs/ANSICHT.md` (Abschnitt „Fassung 8: Figur“). Steht hier etwas anderes, gilt das SDK.

## Regeln

- **Das Modul zeichnet und spricht nicht.** Es nennt die Figur in der Ansicht und ruft drei Werkzeuge des Hosts.
  Mundbild und Ton laufen nie durch das Modul.
- **Der Zeichner lädt nichts nach und öffnet keine Verbindung.** Figur, Stimmungen und Grenzen bekommt er als Werte.
  Kein `fetch`, kein `import()` zur Laufzeit, keine Pakete. Nur die Testseite lädt die Datendateien.
- **Grenzen und Listen sind Daten.** Schwellen, Zeiten, Stimmungen, Gesten, Stufen, Masse des Körpers, Bewegungen und
  Einstellungen der Kamera stehen in `daten/`, nie im Code.
- **Beide Zeichner zeigen dieselbe Figur.** WebGPU und Ersatzbild nehmen dieselbe Gesichtsform (`gesicht.mjs`) und
  dieselben Gelenkpunkte (`koerper.mjs`). Wer die Figur ändert, ändert beide.
- **Eine Geste hat Kopf und Körper.** Der Kopf steht in `daten/stimmungen.json`, der Körper unter demselben Namen in
  `daten/koerper.json`; ein Test hält beide Listen gleich.
- **Bewegungen sind selbst geschrieben.** Keine Aufnahmen, keine fremden Bewegungsdaten ohne klare offene Lizenz.
- **Nichts flackert.** Detailstufen wechseln mit Abstand an der Schwelle (`test/detail.test.mjs`), die Kamera fährt
  ohne Ruck (`test/kamera.test.mjs`).
- **Jede Nachricht eines Zugs trägt `zug` und `generation`.** Ein Halt verwirft alles bis zu seiner Generation. Wer
  daran etwas ändert, ändert zuerst die Tests in `test/pose.test.mjs`.
- **Der Mund gehört beim Sprechen dem Lippenbild.** Eine Stimmung schreibt dann keine Mundwerte.
- **Unbekanntes wird neutral.** Eine unbekannte Stimmung, Haltung oder Stufe fällt auf die Vorgabe, eine unbekannte
  Geste fällt weg. Abgelehnt wird nur, was nicht zur Form passt.
- **Eine Figur ist Daten.** Der Prüfer liest, vermisst und urteilt. Er führt nichts aus, lädt nichts und folgt keiner
  Adresse. Jede Grenze und jede Liste dazu steht in `daten/figur-grenzen.json`. Prüfdateien entstehen im Test
  (`test/hilfe/vrm-bauen.mjs`); im Repo liegt keine Figurdatei. Ein neuer Abweisungsgrund bekommt einen Test.
- **Eine Figurdatei wird erst geprüft, dann gelesen, dann gezeichnet.** Der einzige Weg zum Modell ist
  `zeichner/vrm/laden.mjs`; er ruft zuerst den Prüfer. Der Leser prüft trotzdem jeden Verweis selbst und wirft nie.
  Wie die 52 Gesichtswerte auf die Ausdrücke einer Datei gehen, steht als Daten in `daten/vrm-ausdruecke.json`; jeder
  Wert hat dort einen Ersatz oder steht ausdrücklich ohne. Die Prüffigur entsteht im Code
  (`zeichner/testseite/prueffigur.mjs`).
- **Öffentliches Repo.** Hier steht kein Name eines bestimmten Hosts oder Rechners, kein Pfad, kein Geheimnis und
  keine Adresse außer der des SDK und dieses Repos. Keine Modelle, keine Programme. `test/offen.test.mjs` prüft das.
- **Keine Figur, die einen echten Menschen, eine fremde Marke oder eine Figur aus Spiel oder Film nachbildet.** Die
  mitgelieferte Figur ist erkennbar gezeichnet.

## Prüfen

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo build --release --target wasm32-unknown-unknown
node --test test/*.test.mjs
```

Nach einer Änderung an `zeichner/pose.mjs` (Tabelle der Nachrichten) oder an den Grenzen der Steuerung:

```sh
node werkzeuge/schema-erzeugen.mjs
```

Nach einer Änderung an Reglern, Formen oder Farben in `daten/figur-grenzen.json`:

```sh
node werkzeuge/figur-schema-erzeugen.mjs
```

Ansehen: `node zeichner/testseite/dienen.mjs`, dann die genannte Adresse im Browser öffnen. Prüfe dort beide Zeichner
(Schalter „Ersatzbild erzwingen“), Sprechen und Still, jede Stimmung, jede Haltung und Geste am ganzen Körper, die
Kamera (folgt, steht) und die Bedienung nur mit der Tastatur. Mit `?vrm=1`, `?vrm=0` oder `?vrm=voll` zeichnet die Seite
die Prüffigur als Figurdatei; über das Feld „Figurdatei“ eine Datei vom eigenen Rechner. Unter dem Bild steht, welche Detailstufe gilt.

## Was du dem Menschen am Ende sagst

Was sich geändert hat, was du geprüft hast (mit Ergebnis) und was nicht. Wenn die Figur anders aussieht oder sich
anders bewegt: sag ihm, dass er es sich auf der Testseite ansehen soll.
