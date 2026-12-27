import { gezaehlteDauer, istFrei, kartenId, paarId } from '../core/lernstand.ts';
import type { Lage } from '../core/sitzung.ts';
import { schwierige } from '../core/statistik.ts';
import type { Rest } from '../core/tagesziel.ts';
import type { AntwortDaten } from '../core/types.ts';
import { darstellungFuer } from './darstellungen.ts';

export const mehrzahl = (n: number, [eins, viele]: [string, string]): string => (n === 1 ? eins : viele);

/** Was heute nicht mehr drankommt, und warum. */
export function nichtMehrHeute({ bleiben, paareBleiben, neuesBleibt, grenze }: Rest): string {
  const n = bleiben + paareBleiben, wo = grenze === 'fragen' ? 'die Höchstzahl an Fragen für heute' : 'dein Zeitziel';
  if (!n) return neuesBleibt ? `Für mehr Neues reicht ${grenze === 'fragen' ? 'die Höchstzahl an Fragen' : 'dein Zeitziel'} heute nicht.` : '';
  const was = [bleiben && `${bleiben} ${mehrzahl(bleiben, ['Wiederholung', 'Wiederholungen'])}`, paareBleiben && `${paareBleiben} ${mehrzahl(paareBleiben, ['Verwechslungspaar', 'Verwechslungspaare'])}`].filter(Boolean).join(' und ');
  if (grenze === 'pause') return `${was} ${mehrzahl(n, ['kommt', 'kommen'])} an den nächsten Tagen dran, nach der Pause geht es in kleinen Schritten weiter.`;
  return `${was} ${mehrzahl(n, ['passt', 'passen'])} nicht mehr in ${wo} und ${mehrzahl(n, ['kommt', 'kommen'])} an den nächsten Tagen dran.${neuesBleibt ? ' Neues wartet so lange.' : ''}`;
}

/** Überschrift des Tagesabschlusses. */
export const tagestitel = (plan: Rest): string => (plan.aufgaben > 0 ? 'Bisher heute' : !nichtMehrHeute(plan) ? 'Für heute fertig' : { fragen: 'Genug Fragen für heute', zeit: 'Zeitziel erreicht', pause: 'Genug für heute' }[plan.grenze]);

/** Im Satz ist oft eine gebeugte Form gefragt, in der Liste steht die Grundform. */
export function gesuchteForm(l: Lage, a: Pick<AntwortDaten, 'eintrag' | 'faehigkeit' | 'grundart' | 'kontext'>): string | undefined {
  const { inhalt } = l, e = inhalt.eintrag(a.eintrag), kontext = inhalt.eintrag(a.kontext ?? ''), luecke = a.grundart === 'luecke';
  const teil = kontext?.teile?.find((t) => t.eintrag === a.eintrag && (luecke ? t.luecke : t.haupt));
  if (e && kontext && !teil) return darstellungFuer(inhalt.fach.id).gesucht?.(a, l);
  if (!e || !kontext || !teil || (!luecke && a.faehigkeit === inhalt.leitend(e))) return undefined;
  return luecke ? teil.text : inhalt.soll(e, a.faehigkeit, () => 0, { eintrag: kontext, teil, luecke }).akzeptiert[0];
}

/** Was der Tag gebracht hat. */
export function tagesrueckblick(l: Lage) {
  const { inhalt, stand, lerntag } = l, schritte = stand.tag(lerntag).schritte;
  const antworten = schritte.flatMap((s) => (s.typ === 'antwort' ? [s.daten] : []));
  // Gezählt wird je Fähigkeit die erste freie Antwort, Übung nicht.
  const erste = new Map<string, boolean>();
  // Eine Runde zählt einmal, mit ihrer Bewertung.
  for (const a of antworten) if (a.runde) { if (a.bewertung) erste.set(kartenId(a.eintrag, a.faehigkeit), a.bewertung > 1); } else if ((a.modus === 'lernen' || a.modus === 'pruefung') && istFrei(a.grundart) && a.ergebnis !== 'andere') { const k = kartenId(a.eintrag, a.faehigkeit); if (!erste.has(k)) erste.set(k, a.ergebnis === 'richtig'); }
  const runden = antworten.some((a) => a.runde), richtig = [...erste.values()].filter(Boolean).length;
  const minuten = Math.max(1, Math.round(schritte.reduce((n, s) => n + gezaehlteDauer(s), 0) / 60_000));
  const gewusst = new Set(antworten.filter((a) => a.modus === 'pruefung' && a.ergebnis === 'richtig').map((a) => a.eintrag));
  const neu = [...stand.eingefuehrt].filter(([id, t]) => t === lerntag && !gewusst.has(id) && inhalt.eintrag(id) && inhalt.regel(inhalt.eintrag(id)!, inhalt.leitend(inhalt.eintrag(id)!))).map(([id]) => id);
  const fehler = new Map<string, [eingabe: string, gesucht?: string]>();
  for (const a of antworten) if (istFrei(a.grundart) && a.modus !== 'paar' && (a.ergebnis === 'falsch' || a.ergebnis === 'leer') && !fehler.has(a.eintrag)) fehler.set(a.eintrag, [a.eingaben.at(-1) ?? '', gesuchteForm(l, a)]);
  const paare = [...new Set(antworten.filter((a) => a.verwechselt).map((a) => paarId(a.eintrag, a.verwechselt!)))].flatMap((k) => stand.paare.get(k) ?? []);

  const schwer = schwierige(l).filter((x) => x.faehigkeiten.some((f) => stand.karten.get(kartenId(x.eintrag.id, f))?.letzter === lerntag));
  return { richtig, gefragt: erste.size, runden, minuten, neu, fehler, paare, schwer };
}
