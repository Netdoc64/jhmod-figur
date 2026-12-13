## Zweck
Zeigt eine gezeichnete Figur, die Antworten am PC mitspricht. Das Modul selbst spricht nicht und zeichnet nicht: es
zeigt den Stand und die Schalter. Stimme und Bild macht der Host.

## Abläufe
1. `sprachausgabe_stand` – lesen, ob Figur und Stimme an sind und was der Stimme fehlt. Dem Menschen in einem Satz sagen, was der Stand
   bedeutet, und den nächsten Schritt nennen, wenn der Stand einen nennt.

## Grenzen
Die KI schaltet die Figur nicht ein und nicht aus und ändert keine Lautstärke. Sie lässt die Figur nicht über dieses
Modul sprechen. Eine Abweisung ist normal, wenn der Stand nicht freigegeben ist; dann sagt `next`, was zu tun ist.

## Mensch
Figur und Stimme ein- und ausschalten, die Lautstärke und das Anpassen der Figur (Gesichtsform, Haare, Kleidung, Farben,
Körperbau, Speichern, Weitergeben) gehören dem Menschen in der Ansicht des Moduls. Fehlt etwas
zum Sprechen, sagt die KI dem Menschen, was fehlt, und dass er es am Host nachlädt. Sie versucht keinen anderen Weg.
