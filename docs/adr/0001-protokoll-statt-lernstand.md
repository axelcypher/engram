# 1. Gespeichert wird das Protokoll, nicht der Lernstand

Jede Antwort, Korrektur und Einstellung ist ein Ereignis. Server und Geräte bewahren nur diese Liste auf, der Lernstand wird aus ihr berechnet.

**Warum:** Zwei Geräte können ohne Verbindung lernen und danach zusammenführen, ohne dass ein Stand den anderen überschreibt. „Rückgängig“ und nachträgliche Korrekturen sind weitere Ereignisse. Ändern sich die Lernregeln, gelten sie auch rückwirkend.

**Folgen:** Das Berechnen muss schnell bleiben (knapp 8.000 Ereignisse in rund 20 ms) und darf nur von Protokoll und Kartensatz abhängen, nie von Uhr oder Zufall. Zufall kommt deshalb aus `zufall.ts` mit festem Startwert. Ereignisse werden nie geändert oder gelöscht.
