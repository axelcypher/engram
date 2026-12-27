# Anschluss für Agenten

Mit `MCP_API_KEY` (mindestens 32 Zeichen) bietet Engram unter `<PUBLIC_URL>/mcp` einen MCP-Server an: Streamable HTTP ohne Sitzungen, Anmeldung mit `Authorization: Bearer <Schlüssel>`. Ohne die Variable gibt es ihn nicht. `MCP_INSTRUCTIONS` hängt eigene Regeln an die Anweisungen für Agenten an.

| Werkzeug | Art | Zweck |
| --- | --- | --- |
| `faecher` | lesen | Fächer mit Deklaration, Anzahl und letzter ID je Art |
| `suche` | lesen | Einträge nach Text, Art oder Beziehung |
| `lies` | lesen | ganze Einträge mit Beziehungen, Aufnahmen und Kontexten |
| `verlauf` | lesen | Änderungen mit Vorher und Nachher |
| `meldungen` | lesen | beim Lernen gemeldete Fehler, ohne Konto |
| `aendere` | schreiben | Sätze anlegen, ändern, entfallen lassen, Deklaration des Fachs ändern; `probe` prüft nur |
| `nimm_zurueck` | schreiben | einzelne Änderungen zurücknehmen oder zur Fassung des letzten ZIPs zurückkehren |
| `lege_ton_ab` | schreiben | eine Aufnahme bis 2 MB speichern |
| `lade_teil` | schreiben | ein ZIP in Teilen schicken, zusammen bis 20 MB |
| `spiele_ein` | schreiben | das geschickte ZIP einspielen; `probe` prüft nur |
| `einspielfreigabe` | schreiben | ein ZIP bis 100 MB direkt schicken dürfen, 30 Minuten lang |
| `meldung_erledigt` | schreiben | Meldung als bearbeitet vermerken |

Kein Werkzeug ändert oder zeigt Konten, Anmeldungen oder Lernstände. Eine Änderung nennt nur, was anders wird:

```json
{ "fach": "hs", "wer": "Redaktion", "grund": "Zweiter Name fehlte", "aenderungen": [
  { "id": "hs:l-1", "daten": { "antworten": { "nennen": ["Paris, Frankreich"] } } },
  { "satz": "beziehung", "id": "hs:b-1", "daten": { "entfallen": true } }
] }
```

`null` entfernt ein Feld, Objekte werden zusammengeführt, Listen ganz ersetzt. Zusätzlich zu den Regeln für ZIP-Dateien vergleicht der Server mit den übrigen Sätzen derselben Art: Ein anderer Typ oder ein fehlendes Feld, das sonst immer gefüllt ist, wird abgelehnt.

## Ein ganzes Fach einspielen

Ein neues Fach oder eine neue Fassung kommt als ZIP, wie in der App, mit denselben Prüfungen und ganz oder gar nicht:

1. Das ZIP in Teile schneiden und jeden mit `lade_teil` schicken: `zip_sha256` für das ganze ZIP, `nr`, `von`, der Teil in `base64` und `teil_sha256`. Die Reihenfolge ist frei, ein beschädigter Teil fällt sofort auf und wird einzeln wiederholt. Die Antwort nennt, was noch fehlt. Wer die Teile selbst abschreibt statt sie von einem Programm schicken zu lassen, nimmt am besten einige Tausend Zeichen je Teil.
2. `spiele_ein` mit `zip_sha256` und `probe: true` prüft und nennt, was sich ändern würde.
3. `spiele_ein` ohne `probe` übernimmt es. Im `verlauf` steht danach ein Satz `zip` mit dem Bericht.

Teile liegen nur im Speicher und verfallen eine Stunde nach dem letzten. Ein Tonpaket geht denselben Weg und kommt vor dem Kartensatz, der es braucht.

Für große Pakete gibt `einspielfreigabe` einen fertigen `curl`-Befehl an `POST /einspielen`. Er enthält einen eigenen Schlüssel, der nur dafür, 30 Minuten und für ein gelungenes Einspielen gilt. Der Rechner muss den Server im Netz erreichen.

## Die Deklaration ändern

`faecher` zeigt sie, `aendere` ändert sie mit dem Satz `fach` und der Kennung des Fachs als `id`, auch zusammen mit Einträgen, die sie brauchen:

```json
{ "satz": "fach", "id": "hs", "daten": { "name": "Hauptstädte der Welt" } }
```

Für sie gilt dasselbe wie für Sätze: Verlauf, Zurücknehmen und das Zusammenführen mit dem nächsten ZIP. Arten, Fähigkeiten, Beziehungsarten, Formen und Lernbereiche führt es dabei einzeln nach ihrer Kennung zusammen. Eine Liste wie `bereiche` wird beim Ändern immer ganz angegeben.

## Zusammenspiel mit ZIP-Dateien

Hat ein ZIP dasselbe Feld anders geändert, nennt `faecher` den Satz unter `strittig`, bis jemand entscheidet: `nimm_zurueck` mit `ids` nimmt die Fassung des ZIPs, `aendere` mit dem Satz und leeren `daten` behält die des Servers. Zum Format siehe [kartensatz.md](kartensatz.md), zum Zusammenspiel mit ZIP-Dateien [ADR 5](adr/0005-pflege-ueber-mcp.md).
