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

/** „Lehrer/in“ und „Lehrer/-innen“ meinen das Wort davor. */
const ohneEndung = (s: string) => s.replace(/(\p{L})\/-?(?:in|innen|r|n|s|e)(?!\p{L})/giu, '$1');

function pruefe(getippt: string, soll: Soll): Pruefung {
  const eingabe = ohneEndung(getippt), ganz = streng(eingabe);
  if (!ganz) return { ergebnis: 'leer' };
  const eigene = new Set(soll.eigene.map(leicht));
  if (eigene.has(leicht(getippt))) return { ergebnis: 'richtig' };
  if (soll.ungenau.some((u) => roh(u) === roh(eingabe))) return { ergebnis: 'fast', hinweis: soll.ungenauHinweis };

  const texte = soll.akzeptiert.flatMap(fassungen);
  const akzeptiert = new Set(texte.map(streng));
  const genau = new Set(texte.map(leicht));
  const gehoertZu = (schluessel: string) => soll.finde(schluessel);

  const einzeln = (teil: string): Pruefung => {
    const s = streng(teil), l = leicht(teil);
    if (eigene.has(l)) return { ergebnis: 'richtig' };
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
  const vertippt = (teil: string): Pruefung => {
    const s = streng(teil);
    // Die Antwort eines anderen Eintrags ist nie ein Tippfehler.
    if (gehoertZu(`=${leicht(teil)}`).length || gehoertZu(`~${s}`).length) return { ergebnis: 'falsch' };
    const t = texte.find((x) => abstand(s, streng(x)) <= erlaubteFehler(streng(x).replace(/ /g, '').length));
    return t ? { ergebnis: 'richtig', hinweis: `Kleiner Tippfehler. Richtig geschrieben: ${t.replace(/\s+/g, ' ').trim()}` } : { ergebnis: 'falsch' };
  };
  const alsGanzes = vertippt(eingabe);
  if (alsGanzes.ergebnis === 'richtig') return alsGanzes;
  const teile = eingabe.split(/[,;/]| und | oder /i).filter((t) => streng(t));
  if (teile.length > 1) {
    const e = teile.map((t) => { const x = einzeln(t); return x.ergebnis === 'falsch' && !x.anderer ? vertippt(t) : x; });
    return e.find((x) => x.ergebnis === 'falsch') ?? e.find((x) => x.ergebnis === 'andere') ?? { ergebnis: 'richtig', hinweis: e.find((x) => x.hinweis)?.hinweis };
  }
  return { ergebnis: 'falsch' };
}

export const deutsch: Pruefregel = {
  schluessel: (t) => [...new Set(fassungen(t).flatMap((f) => [`=${leicht(f)}`, `~${streng(f)}`]))],
  pruefe,
};
