# 5. Agenten pflegen Kartensätze über MCP, der Server ist führend

Unter `/mcp` lassen sich Sätze des Kartensatzes suchen, lesen, anlegen und ändern. Der Zugang hat einen eigenen Schlüssel. Seit [ADR 9](0009-agenten-koennen-was-die-app-kann.md) erreicht er auch Lernstände.

**Warum:** Kleine Berichtigungen brauchten sonst jedes Mal ein vollständiges ZIP und jemanden, der es einspielt.

**Folgen:**

- Für jede Änderung gelten dieselben Prüfungen wie für ein ZIP, auf dem ganzen Fach. Ein Aufruf gilt ganz oder gar nicht.
- Es gibt zwei Quellen. Zu jedem hier geänderten Satz bewahrt `basis` deshalb die Fassung aus dem letzten ZIP. Das nächste ZIP wird Feld für Feld dagegen verglichen: Hier geänderte Felder bleiben, alle anderen kommen aus dem ZIP. Haben beide dasselbe Feld geändert, gilt der Server, und der Satz bleibt als strittig vermerkt, bis jemand entscheidet.
- Auch die Deklaration des Fachs lässt sich so ändern. Übrige Angaben des Manifests kommen nur aus dem ZIP.
- Ein ganzes ZIP geht über MCP in Teilen oder mit einer kurz gültigen Freigabe direkt. Beides endet in derselben Funktion wie das Einspielen in der App.
- Der Lernstand hängt an ID, Art und Fähigkeit. ID und Art lassen sich nicht ändern, gelöscht wird nichts, Wegfallendes ist `entfallen`.
- `aenderung` wird nur fortgeschrieben. Zurücknehmen ist eine weitere Änderung.
