# 10. Der KI-Tutor läuft in einem eigenen Dienst

Die KI spricht über die CLIs von Claude und Codex mit dem Abo der Person. Sie laufen getrennt von Engram, der Ablauf eines Themas steht im Kern (`src/core/tutor.ts`).

**Warum:** Eine CLI, die Dateien lesen und Befehle starten kann, gehört nicht in den Prozess mit Datenbank und Lernständen. Und wer erklärt bekommt, was er schon weiß, oder nach einer falschen Antwort dieselbe Erklärung, lernt nichts. Das soll nicht davon abhängen, ob sich ein Modell an eine Bitte hält.

**Folgen:**

- Der Dienst (`src/tutor`) hat keinen Zugriff auf die Datenbank, kein Internet außer über den Ausgang mit fester Liste und nimmt nur Aufrufe mit dem gemeinsamen Schlüssel an.
- Gestartet werden kann nur, was in `src/tutor/befehle.ts` steht: je CLI Anmelden, Status und Abmelden, dazu der eine Aufruf für eine Antwort, ohne Werkzeuge. Der Browser nennt nur Anbieter und Knopf. Ein Test hält das fest.
- Umgebungsvariablen mit API-Schlüsseln verhindern den Start. Sonst liefe ein Aufruf unbemerkt über ein Konto mit Abrechnung.
- Die KI liefert nur Inhalte in einem festen Format. Reihenfolge, Zahl der Versuche und ob eine Auswahl richtig ist, entscheidet der Kern. Zu jeder Auswahl gehört eine Begründung, damit Geratenes nicht als gelernt gilt. Ob sie trägt, beurteilt die KI. Eine falsche Auswahl kann sie nicht gelten lassen. Passt eine Antwort nicht, wird einmal neu gefragt, danach steht ein Fehler da.
- Der Verlauf liegt auf dem Server, nicht im Protokoll: Er ist groß, nur mit Verbindung nutzbar und kein Lernstand. Erst verstandene Schritte und angenommene Karten kommen als eigene Einträge ins Protokoll.
- Das Fach „Wissen“ hat keinen Kartensatz. Es steht nur bereit, wenn der Tutor eingerichtet ist.
- Texte der KI zeigt die App nur als Text.
