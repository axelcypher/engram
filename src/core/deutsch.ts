import type { Pruefregel, Pruefung, Soll } from './pruefung.ts';
import { waehleVerwechslung } from './pruefung.ts';
import { abstand } from './text.ts';

const roh = (s: string) => s.normalize('NFC').toLowerCase().replace(/[.,;:!?…„“"‚‘'’]/g, '').replace(/\s+/g, ' ').trim();

/** Groß- und Kleinschreibung, Satzzeichen, Umlaute. Artikel, „zu“ und „sich“ bleiben. */
const leicht = (s: string) =>
  s.normalize('NFC').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Zusätzlich ohne führende Artikel, „zu“ und „sich“. */
const streng = (s: string) => leicht(s).replace(/^(?:(?:der|die|das|ein|eine|sich|zu) )+(?=.)/, '');

/** Teile in Klammern sind freiwillig. */
const fassungen = (s: string) => (/\(/.test(s) ? [s.replace(/\([^)]*\)/g, ' '), s.replace(/[()]/g, '')] : [s]);

const erlaubteFehler = (laenge: number) => (laenge < 5 ? 0 : laenge < 9 ? 1 : 2);

function pruefe(eingabe: string, soll: Soll): Pruefung {
  const ganz = streng(eingabe);
  if (!ganz) return { ergebnis: 'leer' };
  if (soll.ungenau.some((u) => roh(u) === roh(eingabe))) return { ergebnis: 'fast', hinweis: soll.ungenauHinweis };

  const texte = soll.akzeptiert.flatMap(fassungen);
  const akzeptiert = new Set(texte.map(streng));
  const genau = new Set(texte.map(leicht));
  const gehoertZu = (schluessel: string) => soll.finde(schluessel);

  const einzeln = (teil: string): Pruefung => {
    const s = streng(teil), l = leicht(teil);
    if (akzeptiert.has(s)) {
      // Nur durch Weglassen passend und so, wie getippt, die Antwort eines anderen Eintrags?
      const fremd = genau.has(l) ? [] : gehoertZu(`=${l}`);
      if (!fremd.length) return { ergebnis: 'richtig' };
      const auch = fremd.find((f) => soll.passtAuch(f.eintrag));
      return auch ? { ergebnis: 'andere', anderer: auch.eintrag } : { ergebnis: 'falsch', anderer: waehleVerwechslung(fremd, soll) };
    }
    if (soll.andererSinn.flatMap(fassungen).some((a) => streng(a) === s)) {
      return { ergebnis: 'andere', hinweis: 'Stimmt, hier ist aber etwas anderes gemeint.' };
    }
    const exakt = gehoertZu(`=${l}`), funde = exakt.length ? exakt : gehoertZu(`~${s}`);
    const auch = funde.find((f) => soll.passtAuch(f.eintrag));
    if (auch) return { ergebnis: 'andere', anderer: auch.eintrag };
    if (funde.length) return { ergebnis: 'falsch', anderer: waehleVerwechslung(funde, soll) };
    return { ergebnis: 'falsch' };
  };

  const komplett = einzeln(eingabe);
  if (komplett.ergebnis !== 'falsch' || komplett.anderer) return komplett;
  const teile = eingabe.split(/[,;/]/).filter((t) => streng(t));
  if (teile.length > 1) {
    const e = teile.map(einzeln);
    return e.find((x) => x.ergebnis === 'falsch') ?? e.find((x) => x.ergebnis === 'andere') ?? { ergebnis: 'richtig' };
  }
  const getroffen = texte.find((t) => abstand(ganz, streng(t)) <= erlaubteFehler(streng(t).replace(/ /g, '').length));
  if (getroffen) return { ergebnis: 'richtig', hinweis: `Kleiner Tippfehler. Richtig geschrieben: ${getroffen.replace(/\s+/g, ' ').trim()}` };
  return { ergebnis: 'falsch' };
}

export const deutsch: Pruefregel = {
  schluessel: (t) => [...new Set(fassungen(t).flatMap((f) => [`=${leicht(f)}`, `~${streng(f)}`]))],
  pruefe,
};
