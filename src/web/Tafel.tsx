import { aufbau, mitglieder, nurImWort, schleifenzustand, type Schleifenzustand, serie } from '../core/schleife.ts';
import type { Lage } from '../core/sitzung.ts';
import type { Eintrag } from '../core/types.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { Haken, Kreuz } from './teile.tsx';

export const ZUSTANDSTEXT: Record<Schleifenzustand, string> = { neu: 'neu', arbeit: 'in Übung', sitzt: 'sitzt', gekonnt: 'gekonnt' };

/** Ein Strich je richtiger Antwort in Folge. Was gekonnt ist, hat einen durchgehenden. */
export function Serienzeichen({ l, e }: { l: Lage; e: Eintrag }) {
  const z = schleifenzustand(l.inhalt, l.stand, e.id), ab = l.inhalt.schleife!.sitztAb, n = z === 'neu' ? 0 : Math.min(ab, serie(l.stand.schleife, e.id).n);
  return <span class={`szeichen s-${z}`} aria-hidden="true">{z === 'gekonnt' ? <i /> : Array.from({ length: ab }, (_, i) => <i key={i} class={i < n ? 'an' : ''} />)}</span>;
}

/** Alle Zeichen einer Gruppe in ihrer üblichen Anordnung. Mit `ergebnis` steht statt des Lernstands, was in der Einstufung richtig war. */
export function Tafel({ l, gruppe, nur, ergebnis, gewaehlt, waehle }: { l: Lage; gruppe: string; nur?: ReadonlySet<string>; ergebnis?: ReadonlyMap<string, boolean>; gewaehlt?: string; waehle?: (id: string) => void }) {
  const { inhalt } = l, r = inhalt.schleife!, d = darstellungFuer(inhalt.fach.id).schleife!, abschnitte = new Map<string, Eintrag[]>();
  for (const x of aufbau(inhalt, gruppe).lektionen) { const name = String(x.fachdaten?.[r.abschnitt] ?? ''), da = abschnitte.get(name) ?? []; da.push(...mitglieder(inhalt, x)); abschnitte.set(name, da); }
  // Was allein keinen Laut hat, passt in keine Spalte und steht am Ende seines Abschnitts
  const feld = (e: Eintrag | undefined, i: number) => {
    if (!e || (nur && !nur.has(e.id))) return <td key={i} class={e ? 'fern' : ''} lang={d.lang}>{e && <b>{e.titel}</b>}</td>;
    const z = schleifenzustand(inhalt, l.stand, e.id), gut = ergebnis?.get(e.id), innen = <><b lang={d.lang}>{e.titel}</b><small>{d.laut(e) ?? ' '}</small>{ergebnis ? <span class={`szeichen ${gut === undefined ? '' : gut ? 'm-ja' : 'm-nein'}`}>{gut === undefined ? null : gut ? <Haken /> : <Kreuz />}</span> : <Serienzeichen l={l} e={e} />}</>;
    return <td key={i} class={ergebnis ? `s-erg${gut === undefined ? ' ohne' : ''}` : `s-${z}`}>{waehle ? <button type="button" data-id={e.id} aria-pressed={gewaehlt === e.id} aria-label={`${e.titel}, ${d.laut(e) ?? 'nur im Wort'}, ${ZUSTANDSTEXT[z]}`} onClick={() => waehle(e.id)}>{innen}</button> : <span>{innen}</span>}</td>;
  };
  return (
    <div class="tafeln">{[...abschnitte].flatMap(([name, alle]) => {
      if (nur && !alle.some((e) => nur.has(e.id))) return [];
      const t = d.tafel(alle.filter((e) => !nurImWort(inhalt, e))), lose = alle.filter((e) => nurImWort(inhalt, e));
      return [
        <section key={name}><h3>{name}</h3>
          {alle.length > lose.length && <table class={t.spalten ? `tafel sp${t.spalten.length}` : 'tafel lose'}>
            {t.spalten && <thead><tr>{t.spalten.map((s) => <th key={s} scope="col">{s}</th>)}</tr></thead>}
            <tbody>{t.zeilen.map((z, i) => <tr key={i}>{(t.spalten ? Array.from({ length: t.spalten.length }, (_, j) => z[j]) : z).map(feld)}</tr>)}</tbody>
          </table>}
          {lose.length > 0 && <table class="tafel lose"><tbody><tr>{lose.map(feld)}</tr></tbody></table>}
        </section>,
      ];
    })}</div>
  );
}
