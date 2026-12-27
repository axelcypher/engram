import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { aufbau, einstufung, faelligIn, gruppen, gruppeVon, mitglieder, naechsteLektion, nurImWort, offenIn, schleifenzustand, type Schleifenzustand } from '../core/schleife.ts';
import type { Lage } from '../core/sitzung.ts';
import type { Eintrag } from '../core/types.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import type { Lager } from './lager.ts';
import type { Lauf } from './Schleife.tsx';
import { Serienzeichen, Tafel, ZUSTANDSTEXT } from './Tafel.tsx';
import { Bildchen, fokussiere, mehrzahl, TonKnopf } from './teile.tsx';
import { spiele } from './ton.ts';

const ausAdresse = () => new URLSearchParams(location.search).get('eintrag') ?? undefined;

/** Übersicht des Bereichs mit Schleife: alle Zeichen einer Gruppe, die Lektionen und die Seite eines Zeichens. */
export function Zeichen({ lager, starte }: { lager: Lager; starte: (l: Lauf) => void }) {
  const b = lager.kreis()!, l = lager.lage(lager.fach, b.id), { inhalt, stand } = l, d = darstellungFuer(lager.fach).schleife!;
  const [id, setId] = useState(ausAdresse), e = id ? inhalt.eintrag(id) : undefined, gewaehlt = e?.art === inhalt.schleife!.art ? e : undefined, [eigene, setEigene] = useState<string>();
  const gruppe = gewaehlt ? gruppeVon(inhalt, gewaehlt) : (eigene ?? lager.gruppe()), alle = inhalt.schleifenreihe.filter((x) => gruppeVon(inhalt, x) === gruppe);
  useEffect(() => { const f = () => setId(ausAdresse()); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && id) setze(undefined); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  const setze = (neu?: string) => {
    const adresse = neu ? `${location.pathname}?eintrag=${encodeURIComponent(neu)}` : location.pathname;
    if (!neu && (history.state as { tafel?: boolean } | null)?.tafel) return history.back();
    history[id || !neu ? 'replaceState' : 'pushState'](neu ? { tafel: !id || (history.state as { tafel?: boolean } | null)?.tafel } : null, '', adresse);
    setId(neu);
  };
  const wechsle = (g: string) => { setEigene(g); lager.waehleGruppe(g); if (id) { history.replaceState(null, '', location.pathname); setId(undefined); } };
  const je = new Map<Schleifenzustand, number>();
  for (const x of alle) { const z = schleifenzustand(inhalt, stand, x.id); je.set(z, (je.get(z) ?? 0) + 1); }
  const sitzen = (je.get('sitzt') ?? 0) + (je.get('gekonnt') ?? 0), unberuehrt = (je.get('neu') ?? 0) === alle.length, faellig = faelligIn(l, gruppe).length, naechste = naechsteLektion(l, gruppe), pruefbar = einstufung(l, gruppe), offen = pruefbar.grundlage.length + pruefbar.rest.length;
  const andere = naechste || faellig ? undefined : gruppen(inhalt).find((g) => g !== gruppe && naechsteLektion(l, g)), lektionen = useRef<HTMLElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!id) fokussiere(go.current); }, [gruppe]);
  const pruefe = () => starte({ art: 'einstufung', gruppe, rest: !pruefbar.grundlage.length || undefined });
  return (
    <div class={`seite zeichen a-kanji${gewaehlt ? ' offen' : ''}`}>
      <div class="zhaupt">
        <header>
          <h1>{b.name}</h1>
          {gruppen(inhalt).length > 1 && <div class="gwechsel" role="group" aria-label="Schrift">{gruppen(inhalt).map((g) => <button key={g} type="button" aria-pressed={g === gruppe} onClick={() => wechsle(g)}>{d.gruppen[g] ?? g}</button>)}</div>}
        </header>
        {unberuehrt ? (
          <>
            <p class="leiste">{alle.length} Zeichen in {aufbau(inhalt, gruppe).lektionen.length} Lektionen. Fang vorn an, oder zeig erst, was du schon kannst: Was sitzt, kommt nicht noch einmal als neu.</p>
            <div class="knoepfe"><button type="button" class="go" ref={go} onClick={() => starte({ art: 'lernen', gruppe })}>Von vorn</button><button type="button" class="go zweit" onClick={pruefe}>Zeig, was ich schon kann</button></div>
          </>
        ) : (
          <>
            <p class="leiste"><b>{sitzen}</b> von {alle.length} sitzen{faellig > 0 && <>, <b>{faellig}</b> {mehrzahl(faellig, ['ist', 'sind'])} zum Wiederholen dran</>}.{naechste && ` Als Nächstes: ${naechste.titel}.`}</p>
            <div class="knoepfe">
              {(naechste || faellig > 0) && <button type="button" class="go" ref={go} onClick={() => starte({ art: 'lernen', gruppe })}><Bildchen n="spiel" g={16} />{naechste ? 'Weiter lernen' : 'Wiederholen'}</button>}
              {andere && <button type="button" class="go" ref={go} onClick={() => wechsle(andere)}>Weiter mit {d.gruppen[andere]}</button>}
              <button type="button" class="link" onClick={() => starte({ art: 'frei', gruppe })}>Frei üben</button>
              <button type="button" class="link" onClick={() => starte({ art: 'frei', gruppe, woerter: true })}>Nur Wörter</button>
              {offen > 0 && <button type="button" class="link" onClick={pruefe}>Zeig, was ich schon kann</button>}
            </div>
          </>
        )}
        {!gewaehlt && <p class="zsprung"><button type="button" class="link" onClick={() => lektionen.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>Zu den Lektionen</button></p>}
        <div class="schalter">
          <label><input type="checkbox" checked={!!lager.schalter.ohneTippen} onChange={(x) => lager.setzeSchalter({ ohneTippen: x.currentTarget.checked })} />Ohne Tippen</label>
          <label><input type="checkbox" checked={!!lager.schalter.ohneTon} onChange={(x) => lager.setzeSchalter({ ohneTon: x.currentTarget.checked })} />Ohne Ton</label>
        </div>
        <ul class="zstand2">{(['neu', 'arbeit', 'sitzt', 'gekonnt'] as const).map((z) => <li key={z}><span class={`szeichen s-${z}`} aria-hidden="true">{z === 'gekonnt' ? <i /> : [0, 1, 2].map((i) => <i key={i} class={i < { neu: 0, arbeit: 1, sitzt: 3 }[z] ? 'an' : ''} />)}</span>{ZUSTANDSTEXT[z]}<b>{je.get(z) ?? 0}</b></li>)}</ul>
        <Tafel l={l} gruppe={gruppe} gewaehlt={gewaehlt?.id} waehle={(x) => setze(x === id ? undefined : x)} />
      </div>
      <aside class="neben2 zneben" ref={lektionen}>{gewaehlt ? <Zeichenseite key={gewaehlt.id} l={l} e={gewaehlt} gehe={setze} starte={starte} /> : <Lektionen l={l} gruppe={gruppe} naechste={naechste} starte={starte} />}</aside>
    </div>
  );
}

function Lektionen({ l, gruppe, naechste, starte }: { l: Lage; gruppe: string; naechste?: Eintrag; starte: (l: Lauf) => void }) {
  const { inhalt, stand } = l, d = darstellungFuer(inhalt.fach.id).schleife!;
  return (
    <>
      <h2>Lektionen</h2>
      <ol class="zlektionen">{aufbau(inhalt, gruppe).lektionen.map((x) => {
        const alle = mitglieder(inhalt, x), da = alle.filter((e) => ['sitzt', 'gekonnt'].includes(schleifenzustand(inhalt, stand, e.id))).length, neu = alle.every((e) => !stand.eingefuehrt.has(e.id)), fertig = !offenIn(l, x).length;
        return (
          <li key={x.id} class={`${fertig ? 'fertig' : ''}${x === naechste ? ' dran' : ''}`}>
            <button type="button" onClick={() => starte(fertig ? { art: 'frei', gruppe, lektion: x.id } : { art: 'lernen', gruppe, lektion: x.id })} aria-label={`${x.titel}, ${da} von ${alle.length} sitzen, ${fertig ? 'üben' : neu ? 'anfangen' : 'weiter lernen'}`}>
              <span class="ztitel">{x.titel}<small lang={d.lang}>{alle.slice(0, 5).map((e) => e.titel).join(' ')}{alle.length > 5 && ' …'}</small></span>
              <span class="zbahn" aria-hidden="true"><i style={{ width: `${(da / alle.length) * 100}%` }} /></span>
              <span class="zzahl">{da}/{alle.length}</span>
              <span class="ztun">{fertig ? 'Üben' : neu ? 'Anfangen' : 'Weiter'}</span>
            </button>
            {neu && <button type="button" class="link" onClick={() => starte({ art: 'einstufung', gruppe, lektion: x.id })} aria-label={`${x.titel}: kann ich schon`}>Kann ich schon</button>}
          </li>
        );
      })}</ol>
    </>
  );
}

function Zeichenseite({ l, e, gehe, starte }: { l: Lage; e: Eintrag; gehe: (id?: string) => void; starte: (l: Lauf) => void }) {
  const { inhalt, stand } = l, fach = darstellungFuer(inhalt.fach.id), d = fach.schleife!, gruppe = gruppeVon(inhalt, e), b = aufbau(inhalt, gruppe), lektion = b.lektionVon.get(e.id), kopf = useRef<HTMLHeadingElement>(null);
  const z = schleifenzustand(inhalt, stand, e.id), worte = b.worte.filter((x) => x.aus.includes(e.id)).slice(0, 8), aehnlich = [...inhalt.verwechselbar(e.id)].flatMap((id) => { const x = inhalt.eintrag(id); return x && !x.entfallen && gruppeVon(inhalt, x) === gruppe ? [x] : []; });
  const gegen = inhalt.beziehungenVon(e.id).filter((x) => x.art === d.gegenstueck).flatMap((x) => inhalt.eintrag(x.von === e.id ? x.nach : x.von) ?? []).find((x) => !x.entfallen);
  useLayoutEffect(() => { if (matchMedia('(max-width: 900px)').matches) kopf.current?.closest('.main')?.scrollTo(0, 0); kopf.current?.focus({ preventScroll: true }); }, []);
  const karte = stand.karten.get(`${e.id}|${inhalt.schleife!.faehigkeit}`);
  const kachel = (x: Eintrag) => <button key={x.id} type="button" onClick={() => gehe(x.id)}><b lang={d.lang}>{x.titel}</b>{d.laut(x)}</button>;
  return (
    <div class="zseite">
      <button type="button" class="leise" onClick={() => gehe(undefined)}><Bildchen n="zurueck" g={15} />Alle Lektionen</button>
      <h2 class="zgross" lang={d.lang} tabIndex={-1} ref={kopf}>{e.titel}</h2>
      <p class="zlaut">{d.laut(e) ?? <small>hat allein keinen Laut</small>}{inhalt.tonVon(e.id) && <TonKnopf name={`${e.titel} anhören`} spiele={() => void spiele(inhalt.tonVon(e.id)?.sha256)} />}</p>
      <p class="zzustand"><Serienzeichen l={l} e={e} />{ZUSTANDSTEXT[z]}{karte && <small>wieder dran am {new Date(`${karte.faellig}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}</small>}</p>
      {e.merkhilfe && <p class="zmerk">{e.merkhilfe}</p>}
      {nurImWort(inhalt, e) && <p class="satzung">Dieses Zeichen übst du nur in ganzen Wörtern.</p>}
      {aehnlich.length > 0 && <><h3>Leicht zu verwechseln</h3><p class="zkacheln">{aehnlich.map(kachel)}</p></>}
      {gegen && <><h3>In {d.gruppen[gruppeVon(inhalt, gegen)]}</h3><p class="zkacheln">{kachel(gegen)}</p></>}
      {worte.length > 0 && <><h3>Wörter damit</h3><ul class="zworte">{worte.map(({ wort, aus }) => { const w = d.wort(wort, aus.map((id) => inhalt.eintrag(id)!)); return <li key={wort.id}><b lang={d.lang}>{w.silben.map((s, i) => (s.id === e.id ? <mark key={i}>{s.text}</mark> : s.text))}</b><span>{w.silben.map((s) => s.laut).join('')}<small>{w.text}</small></span></li>; })}</ul></>}
      {lektion && <p class="knoepfe"><button type="button" class="kn" onClick={() => starte({ art: z === 'neu' || z === 'arbeit' ? 'lernen' : 'frei', gruppe, lektion: lektion.id })}>Lektion „{lektion.titel}“ {z === 'neu' || z === 'arbeit' ? 'lernen' : 'üben'}</button></p>}
    </div>
  );
}
