import { Component, type ComponentChildren } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { WISSEN } from '../subjects/wissen/index.ts';
import { Abschluss } from './Abschluss.tsx';
import { Einstellungen } from './Einstellungen.tsx';
import { Graph } from './Graph.tsx';
import { Heute } from './Heute.tsx';
import type { Listenfilter } from '../core/liste.ts';
import type { Lager } from './lager.ts';
import { modulname } from './speicher.ts';
import { Lernen } from './Lernen.tsx';
import { Liste, waehleVor } from './Liste.tsx';
import { Lizenzen } from './Lizenzen.tsx';
import { Modulwahl } from './Modulwahl.tsx';
import { type Lauf, Schleife } from './Schleife.tsx';
import { Statistik } from './Statistik.tsx';
import { Ueben } from './Ueben.tsx';
import { Bildchen, Mond, Sonne } from './teile.tsx';
import { lade } from './ton.ts';
import { Tutor } from './Tutor.tsx';
import { Wissen } from './Wissen.tsx';
import { Zeichen } from './Zeichen.tsx';

type Ansicht = 'heute' | 'lernen' | 'ueben' | 'abschluss' | 'graph' | 'woerter' | 'statistik' | 'einstellungen' | 'lizenzen' | 'zeichen' | 'tutor';
const PFADE: Record<Ansicht, string> = { heute: '/', lernen: '/lernen', ueben: '/ueben', abschluss: '/abschluss', graph: '/graph', woerter: '/woerter', statistik: '/statistik', einstellungen: '/einstellungen', lizenzen: '/lizenzen', zeichen: '/zeichen', tutor: '/tutor' };
const ansichtAus = (pfad: string): Ansicht => (Object.keys(PFADE) as Ansicht[]).find((a) => PFADE[a] === pfad) ?? 'heute';
const DUNKEL = 'engram-dunkel';
/** Ohne eigene Wahl gilt die Einstellung des Geräts. */
const warDunkel = () => { try { const w = localStorage.getItem(DUNKEL); if (w !== null) return w === '1'; } catch { /* ohne Ablage */ } return matchMedia('(prefers-color-scheme: dark)').matches; };
const merkeDunkel = (an: boolean) => { try { localStorage.setItem(DUNKEL, an ? '1' : '0'); } catch { /* nur für diese Sitzung */ } };

/** Lässt sich eine Seite nicht zeichnen, steht das da statt einer leeren Fläche. */
class Auffang extends Component<{ children: ComponentChildren }, { kaputt?: boolean }> {
  static override getDerivedStateFromError = () => ({ kaputt: true });
  override componentDidCatch(e: unknown) { console.error(e); }
  override render() {
    if (!this.state.kaputt) return this.props.children;
    return <div class="seite" role="alert"><h1>Diese Seite ließ sich nicht anzeigen</h1><p class="leiste">Deine Antworten sind gespeichert. Oft hilft es, neu zu laden.</p><div class="knoepfe"><button type="button" class="go" onClick={() => location.reload()}>Neu laden</button><button type="button" class="link" onClick={() => location.assign('/')}>Zu „Heute“</button></div></div>;
  }
}

export function App({ lager }: { lager: Lager }) {
  const [, zeichne] = useReducer((n: number) => n + 1, 0);
  const [ansicht, setAnsicht] = useState<Ansicht>(() => ansichtAus(location.pathname));
  const [dunkel, setDunkel] = useState(warDunkel);
  // Vor dem ersten Zeichnen, sonst geht eine schnelle Meldung verloren
  useLayoutEffect(() => lager.abonniere(() => zeichne(undefined as never)), [lager]);
  /** Nennt die Adresse einen Eintrag eines anderen Lernmoduls, etwa nach „Zurück“, gilt dieses Modul. */
  const lernfach = useRef('');
  const folge = useCallback(() => {
    const fach = new URLSearchParams(location.search).get('eintrag')?.split(':')[0];
    if (fach !== lager.fach && lager.aktive.some((f) => f.id === fach)) lager.waehle(fach!);
  }, [lager]);
  // Auf einem neuen Gerät kommen die Module nacheinander an
  const geladen = lager.phase === 'bereit' ? lager.aktive.length : 0;
  useLayoutEffect(() => { if (geladen) folge(); }, [geladen, folge]);
  useEffect(() => { if (ansicht === 'lernen' || ansicht === 'ueben') lernfach.current = lager.fach; }, [ansicht, lager.fach]);
  useEffect(() => {
    const f = () => {
      folge();
      let a = ansichtAus(location.pathname);
      // „Zurück“ in eine Lektion, nachdem das Modul gewechselt wurde: Sie gehörte zum anderen.
      if ((a === 'lernen' || a === 'ueben') && lernfach.current && lernfach.current !== lager.fach) { history.replaceState(null, '', PFADE.heute); a = 'heute'; }
      setAnsicht(a);
    };
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, [folge, lager]);
  useEffect(() => {
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dunkel ? '#1b1e28' : '#e8ebf4');
  }, [dunkel]);
  const gehe = useCallback((a: Ansicht, ersetze = false) => {
    if (location.pathname !== PFADE[a]) history[ersetze ? 'replaceState' : 'pushState'](null, '', PFADE[a]);
    // Derselbe Bereich noch einmal: zurück auf seine erste Seite
    else if (location.search) { history.pushState(null, '', PFADE[a]); dispatchEvent(new PopStateEvent('popstate')); }
    setAnsicht(a);
  }, []);
  /** Anderes Lernmodul, derselbe Bereich. Eintrag und Filter in der Adresse gehören zum alten. */
  const wechsle = useCallback((fach: string) => {
    if (['abschluss', 'lizenzen', 'zeichen', 'tutor'].includes(ansichtAus(location.pathname))) gehe('heute');
    else history.replaceState(null, '', location.pathname);
    lager.waehle(fach);
  }, [gehe, lager]);
  const kreis = lager.hat() ? lager.kreis() : undefined;
  const einheit = lager.hat() ? darstellungFuer(lager.fach).einheit[1] : 'Einträge';
  useEffect(() => { const name = { heute: 'Heute', lernen: 'Lernen', ueben: 'Frei üben', abschluss: 'Tagesabschluss', graph: 'Graph', woerter: einheit, statistik: 'Statistik', einstellungen: 'Einstellungen', lizenzen: 'Lizenzen', zeichen: kreis?.name ?? 'Heute', tutor: 'Verstehen' }[ansicht]; document.title = `${name} · Engram`; }, [ansicht, einheit, kreis?.name]);
  const heim = useCallback(() => gehe('heute'), [gehe]), fertig = useCallback(() => gehe('abschluss', true), [gehe]);

  const ueben = useCallback((filter?: Listenfilter) => { history.pushState({ filter }, '', PFADE.ueben); setAnsicht('ueben'); }, []);
  const zumTutor = useCallback(() => { gehe('einstellungen'); setTimeout(() => document.getElementById('ki-tutor')?.scrollIntoView()); }, [gehe]);
  /** Eine Übungsrunde nimmt wie das Lernen den ganzen Bildschirm. */
  const [inRunde, setInRunde] = useState(false);
  const zumEintrag = useCallback((id: string) => { const zeichen = !!lager.kreis() && lager.lage().inhalt.eintrag(id)?.art === lager.lage().inhalt.schleife!.art, a = zeichen ? 'zeichen' : 'woerter'; history.pushState({ fokus: true }, '', `${PFADE[a]}?eintrag=${encodeURIComponent(id)}`); setAnsicht(a); }, [lager]);
  const starte = useCallback((lauf: Lauf) => { lager.waehleBereich(lager.kreis()!.id); history.pushState({ lauf }, '', PFADE.lernen); setAnsicht('lernen'); }, [lager]);

  // Ton für die nächsten Tage laden, sobald gerade nicht gelernt wird
  const bereit = lager.phase === 'bereit' && lager.hat() && lager.online && !lager.abgelaufen;
  useEffect(() => {
    if (!bereit || ansicht === 'lernen' || ansicht === 'tutor' || inRunde) return;
    let an = true;
    const t = setTimeout(() => { void lager.ladeSchrift(); void lade(lager.vorrat(), undefined, () => an); }, 1500);
    return () => { an = false; clearTimeout(t); };
  }, [bereit, ansicht, inRunde, lager.fremd]);

  const rahmen = `rahmen${dunkel ? ' dunkel' : ''}`;
  if (lager.phase === 'laedt') return <div class={rahmen} />;
  if (lager.phase === 'anmelden') {
    return (
      <div class={rahmen}><main class="anmelden">
        <h1>Engram</h1>
        {lager.online ? <><p>Melde dich an, um zu lernen.</p><a class="go" href="/auth/login">Anmelden</a></> : <><p>Keine Verbindung zum Server.</p><button type="button" class="go" onClick={() => location.reload()}>Noch einmal versuchen</button></>}
      </main></div>
    );
  }
  const bereich = lager.bereiche().find((b) => b.id === lager.lernbereich)?.name;
  const f = lager.faecher.find((x) => x.id === lager.fach), zusatz = f && darstellungFuer(f.id).zusatz, lernt = ansicht === 'lernen' && lager.hat(), thema = ansicht === 'tutor' && lager.konto?.tutor ? new URLSearchParams(location.search).get('thema') : null, voll = lernt || !!thema || (ansicht === 'ueben' && inRunde);
  const nav: ['heute' | 'woerter' | 'graph' | 'statistik' | 'einstellungen', string][] = [['heute', 'Heute'], ['woerter', f && lager.hat() ? darstellungFuer(f.id).einheit[1] : 'Einträge'], ['graph', 'Graph'], ['statistik', 'Statistik'], ['einstellungen', 'Einstellungen']];
  return (
    <div class={`${rahmen}${voll ? ' lernt' : ''}`}><div class="app">
      <header class="top">
        <svg class="marke" width="24" height="24" viewBox="-12 -12 24 24" aria-hidden="true"><circle r="9.6" fill="none" stroke="currentColor" stroke-width="1.4" />{Array.from({ length: 10 }, (_, i) => <circle key={i} cx={6.4 * Math.sin((i * Math.PI) / 5)} cy={-6.4 * Math.cos((i * Math.PI) / 5)} r="0.95" fill="currentColor" opacity={i < 7 ? 1 : 0.35} />)}<circle r="3.1" fill="currentColor" /></svg>
        <strong class="name">Engram</strong>
        {!voll && lager.phase === 'bereit' ? <Modulwahl lager={lager} waehle={wechsle} einspielen={() => { gehe('einstellungen'); setTimeout(() => { const e = document.getElementById('einspielen'); e?.scrollIntoView(); e?.focus({ preventScroll: true }); }); }} /> : f && <span class="modul">{modulname(f)}{zusatz && <> <span lang={zusatz.lang}>{zusatz.text}</span></>}{lernt && bereich && <> · {bereich}</>}</span>}
        <button type="button" class="leise hell" onClick={() => { merkeDunkel(!dunkel); setDunkel(!dunkel); }}>{dunkel ? <Sonne /> : <Mond />}<span>{dunkel ? 'Hell' : 'Dunkel'}</span></button>
      </header>
      <nav class="nav" aria-label="Bereiche">
        {nav.map(([a, name]) => <button key={a} type="button" aria-current={(ansicht === 'lizenzen' ? 'einstellungen' : ['graph', 'woerter', 'statistik', 'einstellungen'].includes(ansicht) ? ansicht : 'heute') === a ? 'page' : undefined} onClick={() => gehe(a)}><Bildchen n={a} g={19} /><span>{name}</span></button>)}
      </nav>
      <main class="main" key={lernt ? 'l' : ansicht}>
        {(lager.abgelaufen || lager.fehler) && !voll && (
          <p class="balken" role="alert">{lager.fehler || 'Deine Anmeldung ist abgelaufen. Du kannst weiterlernen, übertragen wird nach dem Anmelden.'} {lager.abgelaufen && <a href="/auth/login">Anmelden</a>}</p>
        )}
        <Auffang>{thema ? <Tutor key={thema} id={thema} lager={lager} beenden={heim} einstellungen={zumTutor} />
          : ansicht === 'einstellungen' ? <Einstellungen lager={lager} lizenzen={() => gehe('lizenzen')} />
          : ansicht === 'lizenzen' ? <Lizenzen lager={lager} zurueck={() => gehe('einstellungen')} />
          : ansicht === 'graph' && lager.hat() ? <Graph key={lager.fach} lager={lager} dunkel={dunkel} />
          : ansicht === 'woerter' && lager.hat() ? <Liste key={lager.fach} lager={lager} ueben={ueben} imGraph={(id) => { history.pushState(null, '', `/graph?eintrag=${encodeURIComponent(id)}`); setAnsicht('graph'); }} />
          : ansicht === 'statistik' && lager.hat() ? <Statistik lager={lager} ueben={ueben} zumEintrag={zumEintrag} einstellungen={() => gehe('einstellungen')} />
          : ansicht === 'ueben' && lager.hat() ? <Ueben key={lager.fach} lager={lager} dunkel={dunkel} setInRunde={setInRunde} heim={heim} zumEintrag={zumEintrag} />
          : lernt && kreis && kreis.id === lager.lernbereich ? <Schleife key={lager.fach} lager={lager} beenden={() => gehe('zeichen', true)} />
          : ansicht === 'zeichen' && kreis ? <Zeichen key={lager.fach} lager={lager} starte={starte} />
          : lernt ? <Lernen key={lager.fach} lager={lager} dunkel={dunkel} beenden={heim} fertig={fertig} />
            : ansicht === 'abschluss' && lager.hat() && (!kreis || kreis.id !== lager.lernbereich) && lager.lernlage().stand.tag(lager.lerntag).schritte.length ? <Abschluss lager={lager} zumEintrag={zumEintrag} heim={heim} lernen={() => gehe('lernen')} />
              : lager.konto?.tutor && lager.fach === WISSEN && lager.hat() ? <Wissen lager={lager} oeffne={(id) => { history.pushState(null, '', `${PFADE.tutor}?thema=${encodeURIComponent(id)}`); setAnsicht('tutor'); }} lernen={() => gehe('lernen')} ueben={() => ueben()} einstellungen={zumTutor} />
              : <Heute lager={lager} nachschlagen={(art) => { waehleVor(lager.fach, { art }); gehe('woerter'); }} ueben={() => ueben()} lernen={() => gehe('lernen')} abschluss={() => gehe('abschluss')} einstellungen={() => gehe('einstellungen')} uebersicht={() => gehe('zeichen')} />}</Auffang>
      </main>
    </div></div>
  );
}
