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

## Lernbereiche

`fach.bereiche` teilt ein Fach in Teile, die getrennt gelernt werden: jeder mit eigenem Einstieg, eigener Zeit und eigener Menge an Neuem. Ohne die Angabe wird das Fach als Ganzes gelernt.

```json
"bereiche": [
  { "id": "woerter", "name": "Wörter", "haupt": true, "neueEintraege": 6, "neueFaehigkeiten": 6,
    "umfasst": [{ "art": "wort", "faehigkeiten": ["verstehen", "abrufen"] }] },
  { "id": "schrift", "name": "Schrift", "minuten": 4, "neueEintraege": 0, "neueFaehigkeiten": 4,
    "langeWarteliste": { "ab": 40, "neueFaehigkeiten": 6 },
    "umfasst": [{ "art": "wort", "faehigkeiten": ["lesen"] }] }
]
```

| Feld | Bedeutung |
| --- | --- |
| `id`, `name` | Pflicht. Die Kennung besteht aus Kleinbuchstaben, Ziffern, `-` und `_` und bleibt gleich, daran hängen die Einstellungen. |
| `umfasst` | Pflicht. Jede Fähigkeit jeder gelernten Art steht in genau einem Bereich. |
| `haupt` | Genau ein Bereich ist der Hauptbereich. Er bekommt die Zeit, die die anderen übrig lassen. |
| `einheit` | Wie die Einträge hier heißen, einer und mehrere: `["Phrase", "Phrasen"]`. |
| `minuten` | Zeitziel am Tag, 1 bis 120. Nicht beim Hauptbereich. |
| `neueEintraege` | Neue Einträge am Tag, 0 bis 50. |
| `neueFaehigkeiten` | Neue Fähigkeiten an schon bekannten Einträgen am Tag, 0 bis 50. |
| `langeWarteliste` | Andere Mengen, sobald mehr als `ab` Fähigkeiten warten: `neueEintraege`, `neueFaehigkeiten`. |
| `mehr` | Was „Mehr lernen“ dazugibt, 1 bis 50. |

Zeiten und Mengen sind Startwerte. Was jemand in den Einstellungen wählt, geht vor. Der Gedächtnisstand gilt für das ganze Fach: Bereiche lassen sich ändern, ohne dass Gelerntes verloren geht.
