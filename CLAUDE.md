# Engram

Lern-App mit Fächern als Modulen. Begriffe in `GLOSSARY.md`, Entscheidungen in `docs/adr/`, Format der Inhalte in `docs/kartensatz.md`.

- `src/core` (Lernkern) und `src/subjects` (Fächer) laufen im Browser und in Node: kein DOM, kein Node, keine Uhr, kein echter Zufall.
- `src/server`: Fastify und Postgres. `src/web`: Preact, zeichnet nur, was `Darstellung` liefert.
- Das Repo ist öffentlich. Keine Inhalte aus Kartensätzen, keine Aufnahmen, keine Namen, Adressen oder Angaben zu einer bestimmten Installation. Tests benutzen die erfundenen Daten in `test/daten`.
- Vor jedem Push `bash scripts/pruefe.sh`. Ohne Docker `TEST_DATABASE_URL` setzen.
- Release: neue `version` in `package.json` auf `main`.
