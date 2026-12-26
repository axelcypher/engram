# 2. Der Lernkern läuft im Browser

Planung, Antwortprüfung und Gedächtnismodell stehen in `src/core` und laufen auf dem Gerät. Der Server prüft Anmeldung und Form der Daten, verteilt Kartensätze und sammelt Ereignisse.

**Warum:** Lernen soll ohne Verbindung vollständig gehen und sofort antworten. Eine zweite Fassung der Regeln auf dem Server würde auseinanderlaufen.

**Folgen:** `src/core` und `src/subjects` benutzen weder DOM noch Node. Die nächste Aufgabe folgt allein aus Protokoll und Kartensatz, deshalb geht eine Sitzung auf jedem Gerät an derselben Stelle weiter.
