# Anschluss für Agenten

Mit `MCP_API_KEY` (mindestens 32 Zeichen) bietet Engram unter `<PUBLIC_URL>/mcp` einen MCP-Server an: Streamable HTTP ohne Sitzungen, Anmeldung mit `Authorization: Bearer <Schlüssel>`. Ohne die Variable gibt es ihn nicht. `MCP_INSTRUCTIONS` hängt eigene Regeln an die Anweisungen für Agenten an.

| Werkzeug | Art | Zweck |
| --- | --- | --- |
| `faecher` | lesen | Fächer mit Deklaration, Anzahl und letzter ID je Art |
| `suche` | lesen | Einträge nach Text, Art oder Beziehung |
| `lies` | lesen | ganze Einträge mit Beziehungen, Aufnahmen und Kontexten |
| `verlauf` | lesen | Änderungen mit Vorher und Nachher |
| `meldungen` | lesen | beim Lernen gemeldete Fehler, ohne Konto |
| `aendere` | schreiben | Sätze anlegen, ändern, entfallen lassen; `probe` prüft nur |
| `nimm_zurueck` | schreiben | einzelne Änderungen zurücknehmen oder zur Fassung des letzten ZIPs zurückkehren |
| `lege_ton_ab` | schreiben | eine Aufnahme bis 2 MB speichern |
| `meldung_erledigt` | schreiben | Meldung als bearbeitet vermerken |

Kein Werkzeug ändert oder zeigt Konten, Anmeldungen oder Lernstände. Eine Änderung nennt nur, was anders wird:

```json
{ "fach": "hs", "wer": "Redaktion", "grund": "Zweiter Name fehlte", "aenderungen": [
  { "id": "hs:l-1", "daten": { "antworten": { "nennen": ["Paris, Frankreich"] } } },
  { "satz": "beziehung", "id": "hs:b-1", "daten": { "entfallen": true } }
] }
```

`null` entfernt ein Feld, Objekte werden zusammengeführt, Listen ganz ersetzt. Zusätzlich zu den Regeln für ZIP-Dateien vergleicht der Server mit den übrigen Sätzen derselben Art: Ein anderer Typ oder ein fehlendes Feld, das sonst immer gefüllt ist, wird abgelehnt.

Hat ein ZIP dasselbe Feld anders geändert, nennt `faecher` den Satz unter `strittig`, bis jemand entscheidet: `nimm_zurueck` mit `ids` nimmt die Fassung des ZIPs, `aendere` mit dem Satz und leeren `daten` behält die des Servers. Zum Format siehe [kartensatz.md](kartensatz.md), zum Zusammenspiel mit ZIP-Dateien [ADR 5](adr/0005-pflege-ueber-mcp.md).
