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
| `bewegung` | `verringern` | kein Wiegen, kein wandernder Blick |
| `stufe` | `name` | Bildqualität aus [`zeichner-grenzen.json`](../daten/zeichner-grenzen.json) |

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
- Eine **Geste** ist eine kurze Kopfbewegung. Unbekanntes fällt weg.
- **Beim Sprechen gehört der Mund dem Lippenbild.** Werte, deren Name mit `jaw`, `mouth` oder `tongue` beginnt, kommen
  dann nur aus `werte`; Stimmung und Haltung wirken auf Augen, Brauen, Wangen und Kopf.

Blinzeln, Blick und ein leichtes Wiegen laufen ohne Steuerung. Mit `bewegung` (`verringern: true`) bleiben nur
Lidschlag und Mund.

## Was der Zeichner zurückmeldet

Über die Funktion `melde`, die ihm der Host beim Start gibt:

| `art` | Felder | Bedeutung |
|---|---|---|
| `stand` | `zustand` (`laedt`, `bereit`, `ersatz`, `fehler`), optional `grund` | wie gezeichnet wird |
| `messung` | `zeichner`, `bilder`, `mittel_ms`, `max_ms`, `sprechend` | einmal je Sekunde: Bilder und Rechenzeit je Bild |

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
