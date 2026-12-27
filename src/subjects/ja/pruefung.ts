import type { Pruefregel, Pruefung, Soll } from '../../core/pruefung.ts';
import { waehleVerwechslung } from '../../core/pruefung.ts';
import { abstand } from '../../core/text.ts';
import { pruefeGrammatik } from './grammatik.ts';
import { angleichen, gleicherKlang, langeVokale, lesarten, mitFehlendemN, mitFremdlauten, nurKana, ohneDakuten, romajiZuKana } from './kana.ts';

const zaehle = (s: string, z: string) => s.split(z).length - 1;

/** `nurLesung`: Beim Lesen von Kanji zählt nur Kana. `genauLesen`: Ein einzelnes falsches Kana ist kein Tippfehler. */
function pruefe(eingabe: string, soll: Soll, nurLesung: boolean, genauLesen = false): Pruefung {
  const arten = lesarten(eingabe);
  if (!arten.length) return { ergebnis: 'leer' };
  const akzeptiert = soll.akzeptiert.map((a) => angleichen(a).toLowerCase());
  const ist = (liste: string[]) => arten.some((x) => liste.includes(x));
  // Lateinische Buchstaben gehören manchmal zum Wort (Wi-Fi), deshalb auch so vergleichen, wie getippt wurde.
  const wieGetippt = angleichen(eingabe).toLowerCase();
  const eigene = soll.eigene.flatMap((a) => [...lesarten(a), angleichen(a).toLowerCase()]);
  if (ist(eigene) || eigene.includes(wieGetippt)) return { ergebnis: 'richtig' };
  if (nurLesung && !arten.some(nurKana)) return { ergebnis: 'fast', hinweis: 'Das ist keine Lesung. Schreib sie in Rōmaji oder Kana.' };

  const genau = ist(akzeptiert) || akzeptiert.includes(wieGetippt)
    // Ein Strich kann statt ー auch nur Wörter verbinden: Shinjuku-eki.
    || (eingabe.includes('-') && lesarten(eingabe.replace(/-/g, '')).some((x) => akzeptiert.includes(x)));
  // Bei doppeldeutigem „nn“ geht eine akzeptierte Lesart vor.
  if (ist(soll.ungenau.map(angleichen)) && !genau) return { ergebnis: 'fast', hinweis: soll.ungenauHinweis };
  const mitLaenge = soll.akzeptiert.filter((a) => a.includes('ー')).map((a) => langeVokale(angleichen(a)));
  if (genau || arten.some((x) => mitLaenge.includes(langeVokale(x)))) return { ergebnis: 'richtig' };
  if (akzeptiert.some((a) => /[てで]ぃ|[とど]ぅ/.test(a))) {
    const fremd = mitFremdlauten(eingabe), i = akzeptiert.findIndex((a) => fremd.some((x) => langeVokale(x) === langeVokale(a)));
    if (i >= 0) return { ergebnis: 'richtig', hinweis: `Geschrieben wird es ${soll.akzeptiert[i]}.` };
  }

  const funde = arten.flatMap((x) => soll.finde(x));
  // Beim Lesen steht das Kanji da: Ein Wort mit gleicher Bedeutung passt nicht auch.
  const auch = nurLesung ? undefined : funde.find((f) => soll.passtAuch(f.eintrag, f.form ?? 'grundform'));
  if (auch) return { ergebnis: 'andere', anderer: auch.eintrag };
  if (ist(soll.formen.map(angleichen))) return { ergebnis: 'fast', hinweis: 'Richtiges Wort, andere Form.' };
  if (funde.length) return { ergebnis: 'falsch', anderer: waehleVerwechslung(funde, soll) };

  // Fast getroffen: mit jeder akzeptierten Lesung vergleichen, gezeigt wird ihre eigene Schreibung.
  const kana = akzeptiert.map((a, i) => ({ a, zeige: soll.akzeptiert[i]! })).filter((x) => nurKana(x.a)), x = arten[0]!;
  const nah = (passt: (a: string) => boolean) => kana.find((k) => passt(k.a));
  const gleich = nah((a) => arten.some((y) => gleicherKlang(y) === gleicherKlang(a)));
  if (gleich) return { ergebnis: 'richtig', hinweis: `Geschrieben wird es ${gleich.zeige}.` };
  if (nah((a) => mitFehlendemN(eingabe) === a)) return { ergebnis: 'fast', hinweis: 'ん vor Vokal oder y: nn oder n’ tippen.' };
  const ohneTsu = (s: string) => s.replace(/っ/g, ''), tsu = nah((a) => ohneTsu(x) === ohneTsu(a));
  if (tsu) return { ergebnis: 'falsch', hinweis: `Das kleine っ ${zaehle(tsu.a, 'っ') > zaehle(x, 'っ') ? 'fehlt' : 'ist zu viel'}: ${tsu.zeige}` };
  const striche = nah((a) => ohneDakuten(x) === ohneDakuten(a));
  if (striche) return { ergebnis: 'falsch', hinweis: `Achte auf die Striche am Kana (Dakuten): ${striche.zeige}` };
  const kurz = (s: string) => langeVokale(s).replace(/ー/g, ''), lang = nah((a) => kurz(x) === kurz(a));
  if (lang) return { ergebnis: 'falsch', hinweis: `Achte auf die Länge des Vokals: ${lang.zeige}` };
  if (!genauLesen && nah((a) => a.length >= 4 && abstand(x, a) === 1)) return { ergebnis: 'fast', hinweis: 'Kleiner Tippfehler?' };
  return { ergebnis: 'falsch' };
}

/** Lesung eines ganzen Worts, wenn jedes Zeichen darin geübt wird. */
export const pruefeLesung = (eingabe: string, lesung: string): Pruefung =>
  pruefe(eingabe, { eintrag: '', faehigkeit: '', akzeptiert: [lesung], eigene: [], ungenau: [], ungenauHinweis: '', andererSinn: [], formen: [], finde: () => [], passtAuch: () => false, rang: () => 0, gemeinsam: () => false }, true, true);

export const japanisch: Pruefregel = {
  schluessel: (t) => [angleichen(t)],
  pruefe: (eingabe, soll) => soll.falsch ? pruefeGrammatik(eingabe, soll) : pruefe(eingabe, soll, soll.faehigkeit === 'kanji_lesen'),
  beimTippen: (s) => (/[a-zA-Zａ-ｚＡ-Ｚāīūēōâîûêô]/.test(s) ? romajiZuKana(s, true) : s),
  nachTippen: (s) => (/[a-zA-Zａ-ｚＡ-Ｚāīūēōâîûêô]/.test(s) ? romajiZuKana(s) : s),
};
