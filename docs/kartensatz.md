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

## Grammatik im Fach `ja`

Themen haben die Art `grammatik`, ihre Übungssätze die Art `uebung` mit der Rolle `kontext`. Beide sind freiwillig.

- **Thema:** `titel`, `position` und in `fachdaten` die Lektion: `frage`, `kurzantwort`, `erklaerung` (Zeichen mit Lesung), `aufbau` (Liste davon), `tabelle` (`grundform`, `ergebnis`, `bedeutung`), `beispiele` (`furigana`, `bedeutung`), `stufe`, `stufenname`. Fähigkeiten sind `erkennen` (leitend) und `anwenden`; reine Erklärungen nennen `ohne: ["anwenden"]`.
- **Übungssatz:** Genau ein Teil verweist mit `haupt` und `luecke` auf das Thema, sein `fachdaten.wort` nennt das gebeugte Wort. `fachdaten.vorgabe` (`grundform`, `text`) steht neben der Lücke. `falscheLuecken` braucht mindestens drei Texte, `falscheBedeutungen` auch oder fehlt ganz, `auchMoeglich` nennt, was ebenso stimmt. Übungssätze gelten nur für ihr Thema, nicht für die Wörter darin.
- **`fachdaten.formuebung`** am Thema lässt Formen gelernter Wörter bilden: `wortart` und `form` (wie in `fachdaten.formen` der Wörter), auf Wunsch `anhang`, `stil` als Vorgabe, die immer neben dem Wort steht, `nurMitForm` und `ausser` (IDs) als Einschränkung. Ohne `stil` steht bei einem `anhang` da, was im Titel hinter dem Doppelpunkt steht. Bei der Form `vor_nomen` fragt die App nach der Stellung vor einem Nomen.

Das Einspielen prüft diese Angaben, auch bei Änderungen über MCP.

## Schriftzeichen im Fach `ja`

Zeichen werden in einer Schleife gelernt: Lektion für Lektion, gefragt wird, was am wenigsten sitzt. Sie brauchen einen eigenen Lernbereich, der die Art `zeichen` mit der Fähigkeit `lesen` umfasst. Dessen `minuten` begrenzen nur die Wiederholungen eines Tages.

- **`zeichen`:** `titel` ist das Zeichen, höchstens zwei Buchstaben wie bei きゃ. In `fachdaten` stehen `schrift` und `lesungen`: jede Umschrift, die gilt, die übliche zuerst. Auf Wunsch `merkhilfe`. Mit `nurImWort: true` wird das Zeichen nie allein gefragt, sondern über Wörter, in denen es vorkommt (っ und ー).
- **`kanalektion`** mit der Rolle `information`: `titel`, `position` und in `fachdaten` die Felder `schrift`, `gruppe` (Überschrift; mit den Lektionen unter `Grundzeichen` fängt man an), `erklaerung`, `zeichen` (IDs in der Reihenfolge, in der sie vorgestellt werden) und `woerter` (IDs der Wörter, die mit dieser Lektion lesbar werden). Jedes Zeichen steht in genau einer Lektion seiner Schrift.
- **`lesewort`** mit der Rolle `information`: Wörter, die nur zum Lesen da sind und nicht als Vokabel gelernt werden. Aufbau wie bei `wort`.
- **Beziehungen:** `verwechselbar` zwischen ähnlichen Zeichen, `andere_schrift` zwischen Hiragana und Katakana.

Die drei Arten erscheinen nicht in Wortliste, Graph und Suche.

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
