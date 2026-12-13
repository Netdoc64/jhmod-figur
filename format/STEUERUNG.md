# Steuerformat der Figur, Fassung 1

Nachrichten vom Host an den Zeichner. Jede ist ein JSON-Objekt mit `art`. Maschinenlesbar:
[`figur-steuerung.schema.json`](figur-steuerung.schema.json) (erzeugt aus der Tabelle in
[`zeichner/pose.mjs`](../zeichner/pose.mjs)); ein ganzer Zug als Beispiel: [`beispiele.json`](beispiele.json).

Der Zeichner prüft jede Nachricht. Was nicht zur Form passt, lehnt er mit einem Grund ab; er wirft nie und bleibt
danach benutzbar. Ein unbekanntes Feld ist ein Fehler.

## Nachrichten

| `art` | Felder | Bedeutung |
|---|---|---|
| `zug` | `zug`, `generation`, optional `namen`, `bildrate` | Beginn eines Zugs. Verwirft die Bilder des vorigen |
| `werte` | `zug`, `generation`, `ab_ms`, `bilder` | Bilder des Lippenbilds ab der Tonzeit `ab_ms` |
| `uhr` | `zug`, `generation`, `t_ms`, optional `laeuft` | Stelle der Tonspur, die gerade zu hören ist |
| `ende` | `zug`, `generation` | der Ton des Zugs ist zu Ende |
| `halt` | `generation` | sofort still; verwirft alles bis zu dieser Generation |
| `stimmung` | `name`, optional `geste` | Stimmung, in der die Figur ruht; eine Geste läuft einmal |
| `haltung` | `name` | `ruhe`, `zuhoeren`, `denken`, `sprechen` |
| `pause` | `an` | der Zeichner steht (verdeckt, minimiert, gesperrt) |
| `bewegung` | `verringern` | kein Wiegen, kein wandernder Blick, keine Kamerafahrt, kaum Gesten |
| `stufe` | `name` | Bildqualität aus [`zeichner-grenzen.json`](../daten/zeichner-grenzen.json): deckelt die Bildrate der Detailstufe |
| `kamera` | `folgen`, optional `einstellung` | die Kamera folgt dem Gespräch, oder sie steht in einer Einstellung aus [`kamera.json`](../daten/kamera.json) |
| `strom` | `akku` | auf Akku geht der Zeichner eine Detailstufe herunter |

## Zug und Generation

Ein **Zug** ist eine Äußerung: ein Ton von Anfang bis Ende mit seinem Lippenbild. Jede Nachricht eines Zugs trägt
dessen Kennung `zug` und eine `generation`, die mit jedem Zug wächst.

- `halt` mit Generation *g* verwirft den laufenden Zug, wenn seine Generation höchstens *g* ist, und schließt den Mund
  im selben Bild. Alles, was danach noch mit einer Generation bis *g* ankommt, nimmt der Zeichner an und zeigt es nie.
- Ein `zug` mit einer kleineren Generation als der laufende wird verworfen.
- `werte`, `uhr` und `ende` gelten nur für den laufenden Zug.

So kann ein alter Zug nach einem Halt nie wieder auftauchen, gleich wie spät seine Nachrichten eintreffen.

## Lippenbild und Uhr

`werte` trägt Bilder in gleichmäßigem Abstand (`bildrate` des Zugs, Vorgabe 60 je Sekunde). Jedes Bild hat so viele
Zahlen wie `namen` im `zug`; ohne `namen` gilt die Reihenfolge aus [`gesichtswerte.json`](gesichtswerte.json). Namen,
die der Zeichner nicht kennt, übergeht er. Zahlen werden auf 0 bis 1 begrenzt.

Die Werte dürfen in Stücken kommen und dem Ton vorauslaufen. Gezeigt wird immer das Bild zur **Abspielzeit**:

- `uhr` nennt die Stelle der Tonspur in Millisekunden, die gerade zu hören ist. Zwischen zwei Uhren rechnet der
  Zeichner mit seiner eigenen Uhr weiter und mischt zwischen den Bildern.
- Bleibt die Uhr länger aus als `uhr.ausfall_ms` in den Grenzen, steht das Lippenbild und der Mund schließt. Wer den
  Ton spielt, schickt die Uhr deshalb mehrmals je Sekunde.
- `laeuft: false` hält das Bild an dieser Stelle fest (Ton pausiert).

Der Zeichner hört keinen Ton. Wer ihn spielt, meldet die Zeit; so bleiben Mund und Ton beieinander, auch wenn der
Zeichner Bilder auslässt.

## Stimmung, Haltung, Geste

Namen kommen aus [`stimmungen.json`](../daten/stimmungen.json) und haben die Form `^[a-z][a-z0-9_]{0,31}$`.

- Eine **Stimmung** legt Gesichtswerte und eine Kopfhaltung fest. Unbekanntes wird `neutral`.
- Eine **Haltung** sagt, was die Figur gerade tut. Unbekanntes wird `ruhe`.
- Eine **Geste** ist eine kurze Bewegung von Kopf und Körper im selben Takt. Unbekanntes fällt weg.
- **Beim Sprechen gehört der Mund dem Lippenbild.** Werte, deren Name mit `jaw`, `mouth` oder `tongue` beginnt, kommen
  dann nur aus `werte`; Stimmung und Haltung wirken auf Augen, Brauen, Wangen und Kopf.

Blinzeln, Blick und ein leichtes Wiegen laufen ohne Steuerung. Mit `bewegung` (`verringern: true`) bleiben
Lidschlag, Mund, ein flacher Atem und ein Rest jeder Geste.

## Körper

Die Figur hat Rumpf, Arme und Hände ([`koerper.json`](../daten/koerper.json)). Ohne Steuerung atmet sie, verlagert das
Gewicht und schwebt. Jede Haltung hat eine Stellung der Hände; beim Sprechen gehen die Hände im Takt, stärker, wenn
der Kiefer weit aufgeht. Alle Bewegungen sind für dieses Repo als Zahlen geschrieben.

## Kamera

In Ruhe steht die ganze Figur im Bild. Meldet der Host eine andere Haltung als `ruhe` oder läuft ein Lippenbild,
fährt die Kamera näher; zurück fährt sie erst, wenn die Ruhe `zurueck_nach_ms` gedauert hat. Mit `kamera`
(`folgen: false`) steht sie in der genannten Einstellung; Unbekanntes wird die Ruhe.

## Detailstufen

Der Zeichner wählt die Detailstufe selbst ([`detailstufen.json`](../daten/detailstufen.json)). Entscheidend ist die
Höhe des Gesichts in **Bildpunkten der Zeichenfläche**, nicht der Zoom. Der Host gibt die Größe darum in echten
Bildpunkten an (Größe im Fenster mal Skalierung des Bildschirms) und noch einmal, wenn das Fenster auf einen anderen
Bildschirm wandert.

| Stufe | Gesicht | Bilder je Sekunde |
|---|---|---|
| `nah` | alle 52 Werte, Zierde | 60 |
| `mittel` | Mund, Augen, Brauen | 60 |
| `ganz` | Mund auf und zu, Blinzeln, grobe Stimmung | 30 |

- An einer Schwelle wird mit Abstand gewechselt und nie zweimal kurz hintereinander; was eine Stufe nicht zeigt,
  blendet aus.
- Der Zeichner misst die eigene Bildzeit. Liegt sie zu lange zu hoch, geht er eine Stufe herunter, später wieder
  hinauf. Auf Akku (`strom`) geht er eine Stufe herunter.
- Die Zeichenfläche hat einen eigenen Deckel für ihren Speicher; ist sie größer, wird sie gleichmäßig verkleinert.
- `pause` hält auch die Kamera und den Körper an.

## Was der Zeichner zurückmeldet

Über die Funktion `melde`, die ihm der Host beim Start gibt:

| `art` | Felder | Bedeutung |
|---|---|---|
| `stand` | `zustand` (`laedt`, `bereit`, `ersatz`, `fehler`), optional `grund` | wie gezeichnet wird |
| `messung` | `zeichner`, `bilder`, `mittel_ms`, `max_ms`, `grafik_ms`, `sprechend`, `detail`, `gesicht_px`, `abzug`, `einstellung`, `flaeche`, `flaeche_bytes` | einmal je Sekunde: Bilder, Rechenzeit je Bild, Zeit der Grafikeinheit je Bild (oder `null`), Detailstufe, Höhe des Gesichts in Bildpunkten, Abzug wegen Last oder Akku, Einstellung der Kamera, Größe und Speicher der Zeichenfläche |

`ersatz` heißt: Es läuft das Bild in 2D, weil WebGPU hier nicht geht oder die Grafikeinheit verloren ging. Stimme und
Antworten hängen nie am Zeichner.

## Anbindung an Stimme und Lippenmodell

Der Zeichner kennt kein Modell. Ein Host braucht:

1. eine Stimme, die Text zu Ton macht und den Ton spielt;
2. ein Lippenmodell, das aus demselben Ton Gesichtswerte mit ARKit-Namen in fester Bildrate rechnet;
3. die Abspielzeit des Tons.

Daraus schickt er je Äußerung `zug`, dann `werte` in Stücken, `uhr` während des Abspielens und am Schluss `ende`.
Wird unterbrochen, schickt er `halt`. Ohne Lippenmodell genügt eine Schätzung aus Lautstärke und Vokalen; die
Testseite zeigt eine solche in [`probe.mjs`](../zeichner/testseite/probe.mjs).
