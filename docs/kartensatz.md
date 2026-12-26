# Format eines Kartensatzes

Ein Kartensatz ist ein ZIP mit JSON-Dateien (Schema 2). Aufnahmen können im selben ZIP oder in eigenen Ton-ZIPs liegen; die Ton-ZIPs werden zuerst eingespielt. Die Typen stehen in `src/core/types.ts`, geprüft wird in `src/core/importpruefung.ts`. Ein vollständiges kleines Beispiel baut `test/daten/ja.ts`.

## manifest.json

```json
{
  "schema": "lernapp/manifest",
  "schemaVersion": 2,
  "datenVersion": "1.0.0",
  "fach": {
    "id": "hs",
    "name": "Hauptstädte",
    "ausgangssprache": "de",
    "arten": [
      { "art": "land", "datei": "laender", "faehigkeiten": [
        { "id": "nennen", "frageAus": ["titel"], "antwortAus": ["bedeutungen"], "antwortsprache": "de", "leitend": true }
      ] }
    ],
    "beziehungsarten": [
      { "art": "verwechselbar", "name": "leicht zu verwechseln", "gerichtet": false, "wirkung": "bevorzugte_falsche_antwort" }
    ]
  },
  "dateien": {
    "laender": { "datei": "laender.json", "anzahl": 1 },
    "beziehungen": { "datei": "beziehungen.json", "anzahl": 0 },
    "medien": { "datei": "medien.json", "anzahl": 0 }
  },
  "quellen": [{ "was": "Länder", "woher": "selbst geschrieben" }]
}
```

Jede weitere Datei hat die Form `{ "fach": "hs", "eintraege": [ … ] }`. Quellen mit `nennung` zeigt die App unter „Lizenzen“, erreichbar unten in den Einstellungen.

## Einträge

```json
{ "id": "hs:l-1", "art": "land", "position": 1, "titel": "Frankreich", "bedeutungen": [{ "nr": 1, "texte": ["Paris"] }] }
```

- `id` beginnt mit der Kennung des Fachs, auch bei Beziehungen und Medien, und bleibt für immer gleich. Wegfallende Einträge bleiben mit `"entfallen": true` stehen.
- `antworten` nennt je Fähigkeit weitere richtige Antworten, `ungenau` solche, nach denen die App noch einmal fragt, `ohne` Fähigkeiten, die es hier nicht gibt.
- Kontexte (Art mit `"rolle": "kontext"`) bestehen aus `teile`. Ein Teil mit `eintrag` ist verknüpft; hat der Eintrag mehrere Bedeutungen, nennt `sinn` die gemeinte. `luecke` erlaubt das Teil als Lücke.
- Eigene Angaben des Fachs stehen in `fachdaten`.

## Beziehungen und Medien

```json
{ "id": "hs:b-1", "art": "verwechselbar", "von": "hs:l-1", "nach": "hs:l-2" }
{ "id": "hs:a-1", "art": "ton", "zu": "hs:l-1", "datei": "audio/l-1.mp3", "sha256": "…", "bevorzugt": true, "lizenz": "…" }
```

Eine Aufnahme wird über ihre Prüfsumme gefunden, der Dateiname ist nur für Menschen.
