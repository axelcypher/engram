# Änderungen

## 0.16.0

- **KI-Tutor fragt nach dem Warum:** Zu jeder Auswahl gehört eine kurze Begründung, auch bei den Fragen zum Vorwissen. Ein Schritt sitzt erst, wenn auch sie trägt. So zählt Geratenes nicht als gelernt. „Weiß ich nicht“ braucht keine.
- Beginnt ein Schritt neu, erfährt die KI jetzt, welche Erklärungen und Fragen schon nicht geholfen haben. So kommt nicht dasselbe noch einmal.
- Bei „Weiß ich nicht“ geht die nächste Erklärung einen kleineren Schritt.
- Eingeschobene Grundlagen zeigen, ob sie eine Faustregel sind.
- Begonnene Themen laufen unverändert weiter.

## 0.15.0

Ein KI-Tutor, der ein Thema erklärt, bis es sitzt. Ohne eigene Einrichtung bleibt er aus.

- **Neues Fach „Wissen“:** Ein Satz reicht als Thema. Nach ein paar kurzen Fragen zum Vorwissen entsteht ein Weg aus wenigen Schritten. Was man kennt, überspringt man.
- **Schritt für Schritt:** Erst lesen, dann eine Frage aus dem Kopf. War die Antwort falsch, wird es anders erklärt. Fehlt eine Grundlage, kommt sie vorher dran.
- **Zwischenfragen** gehen jederzeit, danach geht es an derselben Stelle weiter, auch auf einem anderen Gerät.
- **Karten:** Am Ende wählt man, was man behalten will. Es kommt ab dem nächsten Tag in die Wiederholungen. Der Graph zeigt, was worauf aufbaut.
- **Claude oder GPT:** Beide laufen über ihre CLI mit dem eigenen Abo, in einem getrennten Dienst ohne Werkzeuge. An- und abmelden geht in den Einstellungen, mehr kann die Konsole nicht.
- **Messung:** Dauer und Verbrauch der Aufrufe stehen in den Einstellungen.
- **Agenten** bekommen dafür `tutor_lies` und `tutor_tu`.

## 0.14.0

Der Anschluss für Agenten kann jetzt, was die App kann.

- **Lernen:** Stand und Statistik lesen, Fragen stellen und beantworten, frei üben, einstufen, umwerten und mehr für heute freigeben. Fragen, Prüfung und Plan sind dieselben wie in der App.
- **Einstellen und bearbeiten:** Tagesziel, Mengen, Pausen, Notizen, Aussetzen, Vorziehen, eigene Antworten, eigene Einträge und Beispiele.
- **Abgesichert:** Zurücknehmen, Löschen und Zusammenführen zeigen erst, was passieren würde, und brauchen eine Bestätigung. Konten und Anmeldung bleiben außen vor.
- **Große Pakete:** Der Server lädt ein ZIP selbst von einer erlaubten Adresse (`MCP_PACKAGE_HOSTS`), nur mit passender Prüfsumme.
- `TZ` legt fest, nach welcher Zeitzone für Agenten der Lerntag wechselt.
- **Fehler in der App:** Lässt sich eine Seite nicht anzeigen, steht das jetzt da, mit einem Knopf zum Neuladen.

## 0.13.1

- **Lernen in Fächern ohne Lernbereiche** zeigte seit 0.13.0 eine leere Seite. Es geht wieder.

## 0.13.0

Kana für Kotonoha, als eigener Bereich mit eigener Art zu lernen.

- **Schnell hintereinander:** Zeichen lesen, Umschrift tippen, Return, nächstes. Es kommt immer dran, was am wenigsten sitzt, und Falsches kurz darauf noch einmal.
- **Lektionen:** Höchstens fünf neue Zeichen auf einmal, mit Eselsbrücke und Ton. Sitzen alle, geht es mit der nächsten Reihe weiter. Hiragana und Katakana sind getrennt.
- **Echte Wörter:** Zwischendurch kommen Wörter, die mit den bekannten Zeichen schon lesbar sind.
- **Was du schon kannst:** Eine kurze Prüfung überspringt bekannte Zeichen, für eine Schrift oder eine Lektion.
- **Verwechseltes** steht mit beiden Eselsbrücken nebeneinander und wird dann abwechselnd geübt.
- **Übersicht:** Die Tafel zeigt zu jedem Zeichen, wie gut es sitzt, mit ähnlichen Zeichen und Wörtern dazu. Von dort aus lassen sich einzelne Lektionen, alles oder nur Wörter frei üben.
- **Auffrischen:** Was sitzt, kommt in wachsenden Abständen wieder. Nur das zählt zum Tag, neue Lektionen sind freiwillig.

## 0.12.0

Grammatik für Kotonoha, als eigener Bereich.

- **Lektionen:** Jedes Thema wird mit Erklärung, Aufbau, Formen und Beispielen vorgestellt, danach in Sätzen wiedererkannt.
- **Anwenden:** Sitzt ein Thema, kommen Lücken in Sätzen und Formen bekannter Wörter dazu, immer drei Fragen als eine Runde. Erst alle zusammen geben eine Bewertung.
- **Genaue Prüfung:** Verwechselte Höflichkeit, Partikel nach Gehör und umgangssprachliche Formen bekommen einen Hinweis und einen zweiten Versuch. Ein Fehler zählt für das Thema, nie für das Wort.
- **Sofort möglich:** Grammatik setzt keine Vokabeln voraus. Unter unbekannten Wörtern steht ihre Bedeutung.
- **Nachschlagen:** Der Knopf bei der Grammatik zeigt die Lektionen nach Stufen, auch die noch nicht gelernten.
- **Getrennt von den Vokabeln:** Übungssätze der Grammatik tauchen dort nicht auf. „Frei üben“ beginnt mit dem Hauptbereich statt mit allem gemischt und zeigt am Ende zu jedem Fehler den Satz.
- **Nach einer Pause** steht unter „Heute“, wie viele Wiederholungen noch auf die nächsten Tage warten.
- **Liste:** Mit Lernbereichen steht ein Bereich nach dem anderen. Richtungen, die nicht jede Art hat, stehen in der Zeile statt in einer eigenen Spalte.
- **Frei üben mit wenigen Themen** bringt mehr verschiedene Sätze.

## 0.11.0

Getrennte Einstiege: Ein Modul kann in Lernbereiche geteilt sein, die jeder für sich gelernt werden.

- **Heute:** Jeder Bereich steht in einer eigenen Zeile, mit eigenem Knopf, Zeitring und dem, was drankommt. Eine Sitzung bleibt in ihrem Bereich.
- **Nichts vorweg:** Vor dem Abfragen nennt „Heute“ nur noch bei Neuem das Wort. Was abgefragt wird, steht als Anzahl da.
- **Nebenfächer** dürfen ihr Zeitziel ausschöpfen, wenn es länger dauert als geschätzt. Bisher konnte Fälliges liegen bleiben.
- **Einstellungen:** Zeit und Menge an Neuem je Bereich. Jeder lässt sich einzeln pausieren.
- **Liste, Graph, Statistik und freies Üben** lassen sich auf einen Bereich eingrenzen.
- **Für Kartensätze:** Die Bereiche stehen in der Deklaration des Fachs unter `bereiche` und lassen sich über MCP setzen. Ohne die Angabe bleibt alles wie bisher.

## 0.10.0

- **Lernmodule wechseln:** Der Name des Moduls oben auf jeder Seite öffnet jetzt die Auswahl, mit dem, was heute in jedem noch ansteht. Sie ist auch da, wenn es erst ein Modul gibt, und zeigt dann, für welche die Inhalte noch fehlen.
- **Reihenfolge:** Eine neue Fassung eines Moduls ändert nicht mehr, welches zuerst kommt und ohne eigene Wahl als Hauptfach gilt.
- **Einspielen über MCP:** Agenten können jetzt auch ganze Fächer einspielen, neue wie vorhandene, mit denselben Prüfungen wie in der App und auf Wunsch erst zur Probe. Jedes Einspielen steht im Verlauf.
- **Deklaration ändern:** Arten, Fähigkeiten und die übrigen Angaben zu einem Fach lassen sich über MCP ändern, ohne ein neues ZIP.

## 0.9.0

Nachsprechen: die Vorlage hören, selbst sprechen und beides direkt nacheinander vergleichen.

- **Wo:** nach der Antwort und auf der Seite eines Eintrags, überall wo es eine Vorlage gibt. Ohne Mikrofon fehlt der Knopf.
- **Vergleich:** Beide Aufnahmen beginnen beim ersten Laut und sind gleich laut, darunter steht, worauf man achten kann. Eine Note gibt es nicht, und der Lernplan bleibt, wie er ist.
- **Nur auf dem Gerät:** Gespeichert wird je Eintrag nur die letzte Aufnahme. Sie geht nie an den Server und wird beim Abmelden gelöscht.

## 0.8.0

Freies Üben: Fragen für zwischendurch, ohne dass sich am Lernplan etwas ändert.

- **Auswahl:** alles Gelernte, was schwerfällt, ein Thema oder die Auswahl aus der Liste, dazu die Arten zu fragen und wie viele Fragen es werden.
- **Lernplan:** Was heute noch drankommt oder neu ist, bleibt draußen, bis man es dazunimmt. Antworten zählen nicht für Wiederholungen, Verwechslungen, Tagesziel und Trefferquote.
- **Danach:** Falsches steht mit der eigenen Antwort da und lässt sich gleich noch einmal üben. Die Zeit steht in der Statistik getrennt von der Lernzeit.

## 0.7.0

Eigene Wörter: Was im Kartensatz fehlt, lässt sich selbst anlegen, auch ohne Verbindung.

- **Anlegen:** Lesung und Bedeutung genügen. Kanji, Wortart, weitere Antworten, Thema, Notiz und ein Beispielsatz sind freiwillig. Schon beim Tippen zeigt die App, was es gleich oder ähnlich schon gibt.
- **Lernen:** Eigene Einträge kommen vor dem übrigen Neuen und folgen denselben Regeln.
- **Beispiele:** Eigene Beispiele gibt es zu jedem Wort. Die Stelle im Satz findet die App auch gebeugt.
- **Neue Kartensätze** ändern eigene Einträge nie. Steht einer später auch im Kartensatz, lassen sich beide zusammenführen; Lernstand, Notiz, Beispiele und Antworten bleiben.

## 0.6.0

Die Statistik ist da.

- **Vorschau:** die Wiederholungen der nächsten 14 Tage und wie viele Minuten sie am Tag brauchen.
- **Bestand:** was eingeführt, gekonnt und gefestigt ist, über die Zeit, und wann beim jetzigen Tempo alles eingeführt wäre.
- **Trefferquote:** je Richtung neben dem Ziel. Die App rät höchstens zu mehr oder weniger Neuem und ändert die Menge nie von selbst.
- **Genauer:** schwierige Einträge, Verwechslungen, Aufgabentypen, Lernzeit und, bei Japanisch, wie viele Sätze schon verständlich sind.

Schwierige Einträge lassen sich für 30 Tage aussetzen und stehen auch im Tagesabschluss. Sie bleiben 30 Tage in der Liste, auch wenn eine Antwort dazwischen richtig war. In den Einstellungen steht, wie viel Neues gerade von selbst kommt.

## 0.5.0

Ein neues, feineres Aussehen für die ganze App, dunkel und hell.

- **Knoten:** Jeder Eintrag hat ein eigenes Zeichen. Die Farbe zeigt die Art, vier Punkte je Richtung zeigen, wie fest es sitzt, der Ring den Lernstand. Es ist im Graph, in der Liste, auf „Heute“ und auf der Seite des Eintrags dasselbe.
- **Graph:** Die Einträge liegen nach Themen geordnet. Linien unterscheiden sich nach Farbe und Muster, weichen anderen Knoten aus und lassen sich in einer Liste mit Erklärung ein- und ausschalten. Am Handy beginnt er mit einer Übersicht der Themen, ein Tipp öffnet eines davon.
- **Heute:** Ein Ring zeigt, woraus der Tag besteht, jeder Abschnitt nennt seine Aufgaben. Daneben stehen die letzten sieben Tage, der Lernstand und wie weit jede Art ist.
- **Lernen:** Die Frage bleibt nach dem Prüfen an ihrem Platz, am Handy steht die eigene Antwort direkt unter der Lösung.
- **Liste:** Spalten für jede Richtung, „teils gefestigt“ für Einträge, bei denen eine begonnene Richtung noch nicht sitzt.
- **Seite eines Eintrags:** Was aufeinander aufbaut, steht als Baum, dazu die Richtungen mit Termin und geschätzter Haltbarkeit.

## 0.4.1

Ziehen im Graph bricht nicht mehr ab, wenn auf der Seite Text markiert ist. Ein Doppelklick auf den Graphen markiert keinen Text mehr.

## 0.4.0

Die Liste ist da: alle Einträge eines Fachs mit Suche, Auswahl nach Lernstand, Thema und Art und dem nächsten Termin. Schwierige, gemeldete und selbst ergänzte Einträge lassen sich herausfiltern.

Auf der Seite eines Eintrags gibt es jetzt eine eigene Notiz, eigene Antworten, „Verwechsle ich mit …“ und „Auf morgen verschieben“. Sie öffnet sich beim Lernen nach der Antwort mit G, auch bei Einträgen ohne Verwandte. Die Notiz erscheint beim Lernen nach der Antwort.

Die Übung für verwechselte Einträge fragt nur noch, was sich bei den beiden unterscheidet.

## 0.3.0

Der Graph ist da. Er zeigt die Verbindungen aus dem Kartensatz und die eigenen Verwechslungen, ganz oder als Umgebung eines Eintrags, mit Suche, Schaltern je Verbindungsart und Auswahl nach Thema, Art und Lernstand. Jeder Eintrag hat dort seine Seite mit Bedeutung, Lernstand, Verwandten, Beispielen und Ton. Von dort aus lässt er sich vorziehen, als bekannt melden, aussetzen oder als fehlerhaft melden; ganze Themen lassen sich vorziehen und aussetzen. Beim Lernen öffnet G nach der Antwort die Verwandten.

Die Quellen stehen nicht mehr auf der Übersicht, sondern auf einer eigenen Seite „Lizenzen“, erreichbar unten in den Einstellungen.

## 0.2.1

- „Meine Antwort war richtig“ gilt jetzt immer: Selbst akzeptierte Antworten gehen allen anderen Regeln vor, auch zu ungenauen Antworten und den Antworten anderer Einträge. In der Fremdsprache gelten sie je Form.
- Neue Einträge und neu geöffnete Fähigkeiten kommen im Verhältnis der Tagesmengen dran statt abwechselnd. So wächst die Warteliste nicht mehr an.
- „Kenne ich schon“ wird auch an einem späteren Lerntag noch geprüft. Eine falsche Antwort führt dann zur Einführung und wird nicht bewertet.

## 0.2.0

Kartensätze lassen sich über MCP pflegen: suchen, lesen, anlegen, ändern, entfallen lassen, einzelne Aufnahmen ablegen und gemeldete Fehler abarbeiten, mit Verlauf und Zurücknehmen. Ein neues ZIP überschreibt solche Änderungen nicht mehr. Beim Einspielen werden weitere Antworten, abgewählte Fähigkeiten und die IDs von Beziehungen und Aufnahmen strenger geprüft.

## 0.1.0

Erste Fassung: tägliches Lernen mit Wiederholungen nach FSRS, getippten Antworten, Auswahl, Lücken und Verwechslungspaaren. Fächer Japanisch und Songwriting als Module. Anmeldung über OpenID Connect, Einspielen von Kartensätzen in der App, Lernen ohne Verbindung mit späterem Abgleich.
