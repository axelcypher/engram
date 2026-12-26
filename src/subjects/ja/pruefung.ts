import type { Pruefregel, Pruefung, Soll } from '../../core/pruefung.ts';
import { waehleVerwechslung } from '../../core/pruefung.ts';
import { abstand } from '../../core/text.ts';
import { angleichen, gleicherKlang, langeVokale, lesarten, mitFehlendemN, nurKana, ohneDakuten, romajiZuKana } from './kana.ts';

const zaehle = (s: string, z: string) => s.split(z).length - 1;

/** `nurLesung`: Beim Lesen von Kanji zählt nur Kana. */
function pruefe(eingabe: string, soll: Soll, nurLesung: boolean): Pruefung {
  const arten = lesarten(eingabe);
  if (!arten.length) return { ergebnis: 'leer' };
  const akzeptiert = soll.akzeptiert.map(angleichen);
  const ist = (liste: string[]) => arten.some((x) => liste.includes(x));
  if (nurLesung && !arten.some(nurKana)) return { ergebnis: 'fast', hinweis: 'Gefragt ist die Lesung, bitte in Kana.' };

  const genau = ist(akzeptiert);
  // Bei doppeldeutigem „nn“ geht eine akzeptierte Lesart vor.
  if (ist(soll.ungenau.map(angleichen)) && !genau) return { ergebnis: 'fast', hinweis: soll.ungenauHinweis };
  const mitLaenge = soll.akzeptiert.filter((a) => a.includes('ー')).map((a) => langeVokale(angleichen(a)));
  if (genau || arten.some((x) => mitLaenge.includes(langeVokale(x)))) return { ergebnis: 'richtig' };

  const funde = arten.flatMap((x) => soll.finde(x));
  const auch = funde.find((f) => soll.passtAuch(f.eintrag, f.form ?? 'grundform'));
  if (auch) return { ergebnis: 'andere', anderer: auch.eintrag };
  if (ist(soll.formen.map(angleichen))) return { ergebnis: 'fast', hinweis: 'Richtiges Wort, andere Form.' };
  if (funde.length) return { ergebnis: 'falsch', anderer: waehleVerwechslung(funde, soll) };

  const loesung = akzeptiert.find(nurKana) ?? akzeptiert[0] ?? '';
  if (arten.some((x) => gleicherKlang(x) === gleicherKlang(loesung))) return { ergebnis: 'richtig', hinweis: `Geschrieben wird es ${loesung}.` };
  if (mitFehlendemN(eingabe) === loesung) return { ergebnis: 'fast', hinweis: 'ん vor Vokal oder y: nn oder n’ tippen.' };
  const x = arten[0]!;
  const ohneTsu = (s: string) => s.replace(/っ/g, '');
  if (ohneTsu(x) === ohneTsu(loesung)) {
    return { ergebnis: 'falsch', hinweis: `Das kleine っ ${zaehle(loesung, 'っ') > zaehle(x, 'っ') ? 'fehlt' : 'ist zu viel'}: ${loesung}` };
  }
  if (ohneDakuten(x) === ohneDakuten(loesung)) return { ergebnis: 'falsch', hinweis: `Achte auf die Striche am Kana (Dakuten): ${loesung}` };
  const kurz = (s: string) => langeVokale(s).replace(/ー/g, '');
  if (kurz(x) === kurz(loesung)) return { ergebnis: 'falsch', hinweis: `Achte auf die Länge des Vokals: ${loesung}` };
  if (loesung.length >= 4 && abstand(x, loesung) === 1) return { ergebnis: 'fast', hinweis: 'Kleiner Tippfehler?' };
  return { ergebnis: 'falsch' };
}

export const japanisch: Pruefregel = {
  schluessel: (t) => [angleichen(t)],
  pruefe: (eingabe, soll) => pruefe(eingabe, soll, soll.faehigkeit === 'kanji_lesen'),
  beimTippen: (s) => (/[a-zA-Zａ-ｚＡ-Ｚāīūēōâîûêô]/.test(s) ? romajiZuKana(s, true) : s),
};
