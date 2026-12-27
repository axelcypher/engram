# 9. Agenten können lernen, was die App kann

Der Anschluss unter `/mcp` bietet alles, was ein angemeldeter Mensch in der App tun kann, auch Lernen und Einstellen für ein Konto.

**Warum:** Wer mit einem Agenten arbeitet, soll nicht für einzelne Handgriffe in die App wechseln müssen.

**Folgen:**

- Der Plan (`src/core/lernplan.ts`) und die Regeln für eigene Einträge liegen im Kern und gelten für Browser und Server gleichermaßen. Neues in der App bekommt immer auch ein Werkzeug.
- Der Server rechnet den Stand bei jedem Aufruf aus dem Protokoll und schreibt wie ein weiteres Gerät (`mcp:` und der Name). Er führt keinen eigenen Lernstand. Offene Fragen liegen nur im Speicher und werden vor dem Werten neu gerechnet.
- Der Schlüssel gilt für alle Konten. Deshalb nennt jeder Aufruf das Konto ausdrücklich.
- Was sich leicht versehentlich auslösen lässt, zeigt erst eine Vorschau und braucht `bestaetigt`. Gelöscht wird auch hier nichts, das Protokoll wächst nur.
- Konten und Anmeldung bleiben ohne Werkzeug.
- Der Lerntag wechselt nach der Zeitzone des Servers (`TZ`), nicht nach der des Geräts.
