# 6. Lernbereiche sind Sichten auf ein Fach

Ein Fach lässt sich in Lernbereiche teilen, jeder mit eigenem Einstieg. Die Deklaration nennt, welche Fähigkeiten welcher Arten dazugehören. Der Kern rechnet je Bereich mit einer Sicht auf denselben Inhalt und denselben Lernstand, siehe `src/core/bereiche.ts`.

**Warum:** Wer nur Schriftzeichen üben will, soll nicht durch gemischte Aufgaben müssen. Getrennte Fächer wären der falsche Schnitt: Dasselbe Wort wird in einem Bereich verstanden und in einem anderen gelesen.

**Folgen:**

- Im Protokoll steht nur beim Wunsch nach mehr ein Bereich. Alles andere ergibt sich aus Art und Fähigkeit, auch für schon Gelerntes. Bereiche lassen sich deshalb jederzeit ändern.
- Gedächtnisstand und „gekonnt“ gelten für das ganze Fach. Was in einem Bereich sitzt, öffnet Fähigkeiten in einem anderen.
- Zeiten und Mengen zählen je Bereich. Einstellungen heißen `<bereich>.<feld>`, die Mengen des Hauptbereichs behalten die Namen des Fachs, damit frühere Einstellungen weiter gelten. Wird ein anderer Bereich zum Hauptbereich, gelten sie dort.
- Einen gemischten Einstieg gibt es nur bei Fächern ohne Bereiche.
