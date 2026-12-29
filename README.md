# Engram

A self-hosted learning app with spaced repetition. Subjects plug in as modules, everything works offline, and progress follows you between devices. Code, documentation and interface are in German.

Engram ist eine Lern-App für den eigenen Server. Sie plant Wiederholungen mit [FSRS](https://github.com/open-spaced-repetition/ts-fsrs), prüft getippte Antworten selbst und mischt Wörter, Sätze und Verwechslungspaare zu einem Lerntag mit festem Zeitziel. Gelernt wird im Browser, am PC und am Handy, auch ohne Verbindung.

- **Fächer als Module:** Ein Kartensatz beschreibt sein Fach selbst. Was darüber hinausgeht, etwa Rōmaji-Eingabe und Furigana, bringt ein kleines Modul mit. Dabei sind Japanisch (`ja`) und Songwriting (`song`); andere Fächer laufen mit den Standardregeln.
- **Liste:** alle Einträge mit Suche, Auswahl und nächstem Termin, dazu eigene Notizen und eigene Antworten.
- **Statistik:** Vorschau, Bestand, Trefferquote, schwierige Einträge und Lernzeit, jeweils mit dem, was man daraus machen kann.
- **Graph:** Verbindungen zwischen den Einträgen, so wie der Kartensatz sie vorgibt, mit dem eigenen Lernstand.
- **Mehrere Konten:** Anmeldung über OpenID Connect. Kartensätze gelten für alle, der Lernstand gehört zum Konto.
- **KI-Tutor** (freiwillig): erklärt ein Thema Schritt für Schritt, fragt nach und legt am Ende Karten an, mit Claude oder GPT über das eigene Abo.
- **Pflege über MCP:** Agenten können Kartensätze durchsuchen und berichtigen, geprüft und mit Verlauf.
- **Offline:** Inhalte, Antworten und der Ton der nächsten Tage liegen auf dem Gerät und werden später abgeglichen.

Kartensätze und Aufnahmen gehören nicht zu diesem Repo. Sie werden in der App eingespielt.

## Betrieb

`compose.yaml` zeigt einen vollständigen Aufbau mit Postgres. Nötig ist ein Reverse Proxy mit HTTPS.

| Variable | Bedeutung |
| --- | --- |
| `PUBLIC_URL` | Adresse der App im Browser |
| `DATABASE_URL` oder `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Postgres |
| `OIDC_DISCOVERY_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Anbieter für die Anmeldung, Rückkehradresse `<PUBLIC_URL>/auth/callback` |
| `OIDC_SCOPES` | Standard `openid profile email` |
| `ADMIN_SUBJECTS` | Kennungen (`sub`), die Kartensätze einspielen dürfen, mit Komma getrennt. Ohne Angabe ist es das erste Konto |
| `MEDIA_DIR` | Ablage der Aufnahmen, im Image `/medien` |
| `TRUST_PROXY` | `true`, wenn ein Proxy `X-Forwarded-*` setzt |
| `MCP_API_KEY`, `MCP_INSTRUCTIONS`, `MCP_PACKAGE_HOSTS` | Zugang für Agenten, siehe [docs/mcp.md](docs/mcp.md). Ohne Schlüssel aus |
| `TZ` | Zeitzone, nach der für Agenten der Lerntag wechselt, zum Beispiel `Europe/Berlin` |
| `TUTOR_URL`, `TUTOR_KEY`, `TUTOR_SUBJECTS`, `TUTOR_CLAUDE_MODEL`, `TUTOR_GPT_MODEL` | KI-Tutor, siehe unten. Ohne `TUTOR_URL` aus |
| `PORT`, `HOST` | Standard `8080`, `0.0.0.0` |

Jede Variable gibt es auch als `<NAME>_FILE` mit dem Pfad einer Datei. Gesichert werden müssen die Datenbank und `MEDIA_DIR`. `/health` antwortet mit 200, wenn die Datenbank erreichbar ist.

Nach der ersten Anmeldung unter „Einstellungen“ die ZIP-Dateien eines Kartensatzes auswählen. Das Format steht in [docs/kartensatz.md](docs/kartensatz.md).

### KI-Tutor

Der Tutor läuft als eigener Dienst (`tutor/Dockerfile`), in dem nur die CLIs von Claude und Codex stecken. `compose.yaml` zeigt ihn im Profil `tutor`: ein internes Netz ohne Internet, davor ein Ausgang, der nur die Adressen der beiden Anbieter durchlässt. Er gehört nicht hinter den Reverse Proxy.

- `TUTOR_URL` ist seine Adresse, `TUTOR_KEY` ein gemeinsamer Schlüssel mit mindestens 32 Zeichen.
- `TUTOR_SUBJECTS` nennt die Kennungen (`sub`), die ihn benutzen dürfen. Ohne Angabe sind es die Konten, die Kartensätze einspielen dürfen. Alle Freigeschalteten teilen sich dieselbe Anmeldung bei den Anbietern.
- `TUTOR_CLAUDE_MODEL` ist ohne Angabe `claude-sonnet-5-6`. GPT gibt es erst, wenn `TUTOR_GPT_MODEL` ein Modell nennt.
- Angemeldet wird in der App unter „Einstellungen“, „KI-Tutor“. Die Konsole dort kennt je Anbieter nur Anmelden, Status und Abmelden. Der Browser schickt nie einen Befehl.
- API-Schlüssel nimmt der Dienst nicht an, damit nichts über ein Konto mit Abrechnung läuft.
- Die Anmeldungen liegen im Datenordner des Dienstes (`/daten`). Verlauf und Karten stehen in der Datenbank von Engram.

Die CLIs haben eigene Lizenzen und Nutzungsbedingungen. Deshalb gibt es dieses Image hier nicht fertig, man baut es selbst.

## Entwicklung

```bash
npm ci
npm test                                   # Kern; Servertests brauchen TEST_DATABASE_URL
bash scripts/pruefe.sh                     # alles wie in der CI, mit Docker
npm run build
TEST_LOGIN=true DATABASE_URL=postgres://… npm start   # Anmeldung ohne Anbieter, nur auf localhost
```

Begriffe stehen in [GLOSSARY.md](GLOSSARY.md), Entscheidungen in [docs/adr](docs/adr).

## Lizenz

[MIT](LICENSE). Die mitgelieferte Schrift Noto Sans JP steht unter der SIL Open Font License 1.1.
