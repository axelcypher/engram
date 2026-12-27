# Begriffe

Der Code benutzt diese deutschen Wörter.

- **Fach**: etwas, das man lernt. Besteht aus einem Kartensatz und, wenn nötig, einem Fachmodul.
- **Kartensatz**: Inhalte eines Fachs in einer Fassung: Einträge, Beziehungen, Medien und die Deklaration des Fachs im Manifest.
- **Eintrag**: eine Sache im Kartensatz, zum Beispiel ein Wort. Seine *Art* sagt, was es ist.
- **Satz** (im Server): ein Datensatz des Kartensatzes, also Eintrag, Beziehung oder Medium. Nicht zu verwechseln mit einem Beispielsatz.
- **Rolle**: Arten ohne Rolle werden gelernt. `kontext` umgibt andere Einträge (Sätze), `gruppe` fasst zusammen (Themen), `information` wird nur gezeigt.
- **Teil**: Stück eines Kontexts, auf Wunsch mit einem Eintrag verknüpft.
- **Beziehung**: Verbindung zweier Einträge. Manche wirken auf falsche Antworten.
- **Linie**: Art von Verbindung im Graph, mit Name, Farbe und Muster. Sie kommt aus einer Beziehungsart, den eigenen Verwechslungen oder den Beispielen.
- **Umgebung**: Ausschnitt des Graphen um einen Eintrag.
- **Fähigkeit**: was man mit einem Eintrag kann, zum Beispiel verstehen oder abrufen. Jede hat einen eigenen Gedächtnisstand. Die *leitende* kommt zuerst.
- **Lernbereich**: Teil eines Fachs mit eigenem Einstieg, eigener Zeit und eigener Menge an Neuem, zum Beispiel nur die Phrasen. Er umfasst Fähigkeiten von Arten. Der *Hauptbereich* bekommt die übrige Zeit.
- **Karte**: Gedächtnisstand einer Fähigkeit eines Eintrags. S ist die Stabilität in Tagen.
- **gekonnt**: Der Eintrag war in seiner leitenden Fähigkeit erstmals bei S ≥ 7. Das öffnet die übrigen Fähigkeiten.
- **Aufgabentyp**: wie gefragt wird. Seine *Grundart* ist Einführung, Auswahl, Kacheln, Tippen, Lücke oder Aufdecken. Nur die freien (die letzten drei) werden bewertet.
- **Runde**: mehrere Fragen zu einer Fähigkeit, die zusammen eine Bewertung geben. Zwischen ihnen kommen andere Aufgaben.
- **Vorgabe**: was neben einer Lücke oder Grundform steht und sagt, welche Form gesucht ist.
- **Lektion**: Erklärung eines Themas mit Aufbau, Formen und Beispielen. Sie führt es ein und lässt sich nachschlagen. In der Schleife: eine Handvoll Einträge, die zusammen neu dazukommen.
- **Schleife**: Lernen ohne Ende und ohne Tagesplan, für viele kleine Einträge wie Schriftzeichen. Gefragt wird, was am wenigsten sitzt.
- **Serie**: richtige Antworten in Folge in der Schleife. Ab drei *sitzt* ein Eintrag und bekommt einen Termin.
- **Einstufung**: jeden noch neuen Eintrag der Schleife einmal fragen. Was richtig ist, sitzt sofort.
- **Paar**: zwei Einträge, die verwechselt wurden und deshalb nebeneinander geübt werden.
- **Nachsprechen**: die eigene Aussprache aufnehmen und nach Gehör mit der Vorlage vergleichen. Die Aufnahme bleibt auf dem Gerät.
- **Freies Üben**: eine Runde Fragen nach eigener Wahl. Die Antworten stehen im Protokoll, ändern aber den Lernstand nicht; nur ihre Dauer wird gezählt.
- **Lerntag**: Kalendertag in Ortszeit, der um 04:00 Uhr beginnt.
- **Schritt**: beantwortete Aufgabe oder Einführung an einem Lerntag.
- **Ereignis**: Zeile im Protokoll eines Kontos. Das Protokoll wird nur fortgeschrieben.
- **Lernstand**: alles, was aus Protokoll und Kartensatz berechnet wird. Er wird nirgends gespeichert.
- **Eigener Eintrag**: von einem Konto selbst angelegt, ID beginnt mit `eigen:`. Im Protokoll stehen nur die Formularfelder, den Eintrag baut das Fach daraus.
- **Verweis**: ein eigener Eintrag, der mit dem gleichen im Kartensatz zusammengeführt ist.
- **Überlagerung**: eigene Änderungen, Einträge und akzeptierte Antworten eines Kontos über dem Kartensatz.
- **Abgleich**: Gerät und Server tauschen Ereignisse aus.
- **Lager**: Zustand der App im Browser.
