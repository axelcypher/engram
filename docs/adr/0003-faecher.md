# 3. Ein Fach ist eine Deklaration und höchstens ein kleines Modul

Arten, Fähigkeiten, Beziehungsarten und Quellen eines Fachs stehen im Manifest des Kartensatzes. Code gibt es nur für das, was sich nicht beschreiben lässt: Prüfregeln einer Sprache, Umwandlung beim Tippen, Lernregeln und Darstellung.

**Warum:** Der Kern soll nichts über Japanisch wissen, und ein einfaches Fach soll ohne Programmieren gehen.

**Folgen:** Ein Modul liegt in `src/subjects/<id>/` und wird in `index.ts` und `darstellungen.ts` angemeldet. Ein Fach ohne Modul zeigt, wählt aus und lässt tippen. Die Oberfläche zeichnet nur, was `Darstellung` ihr als `Bild` gibt.
