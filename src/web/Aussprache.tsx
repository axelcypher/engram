import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { balken, gesprochen } from '../core/welle.ts';
import { liesAufnahme, loescheAufnahme, merkeAufnahme } from './aufnahmen.ts';
import type { Lager } from './lager.ts';
import { Bildchen } from './teile.tsx';
import { halt, stoere, tonDaten } from './ton.ts';

/** Länger dauert kein Wort und kein Satz. */
const HOECHSTENS_MS = 12_000, PAUSE_MS = 350;
/** Striche über die Breite der längeren Aufnahme. */
const STRICHE = 72;

interface Stueck { puffer: AudioBuffer; von: number; bis: number; laut: number; kanal: Float32Array }
type Stand = 'ruhe' | 'laedt' | 'fragt' | 'hoert' | 'nimmt' | 'rechnet';
const WARTET: Partial<Record<Stand, string>> = { fragt: 'Mikrofon wird geöffnet …', hoert: 'Erst zuhören …' };
type Seite = 'vorlage' | 'eigene';

let geraet: Promise<boolean> | undefined;
/** Gibt es hier ein Mikrofon? Ohne eines fehlt der Knopf. */
const hatMikrofon = () => (geraet ??= (async () => {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return false;
  try { return (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'audioinput'); } catch { return false; }
})().then((da) => { if (!da) geraet = undefined; return da; }));

let kontext: AudioContext | undefined;
const audio = () => (kontext ??= new AudioContext());

async function alsStueck(daten: ArrayBuffer): Promise<Stueck | undefined> {
  const puffer = await audio().decodeAudioData(daten), kanal = puffer.getChannelData(0), g = gesprochen(kanal, puffer.sampleRate);
  return g && { puffer, ...g, kanal };
}

/** Vorlage hören, selbst sprechen, beides nacheinander vergleichen. Verglichen wird mit den Ohren, eine Note gibt es nicht. */
export function Aussprache({ lager, eintrag, vorlage, hilfe, name, taste, aktiv }: { lager: Lager; eintrag: string; vorlage: string; hilfe?: string; /** Was nachgesprochen wird, wenn es sonst unklar wäre. */ name?: string; taste?: boolean; /** Es wird gerade aufgenommen oder verglichen. */ aktiv?: (an: boolean) => void }) {
  const konto = lager.konto!.id;
  const [da, setDa] = useState(false), [alt, setAlt] = useState<Blob>(), [stand, setStand] = useState<Stand>('ruhe'), [fehler, setFehler] = useState(''), [spielt, setSpielt] = useState<Seite | null>(null);
  const [paar, setPaar] = useState<{ vorlage: Stueck; eigene: Stueck }>(), [pegel, setPegel] = useState(0);
  const [geloescht, setGeloescht] = useState<{ alt?: Blob; paar?: typeof paar }>();
  const arbeitet = stand !== 'ruhe', beansprucht = arbeitet || spielt !== null;
  useLayoutEffect(() => { if (beansprucht) { aktiv?.(true); return () => aktiv?.(false); } }, [beansprucht]);
  // Jeder neue Schritt macht die vorigen ungültig, auch der Wechsel zur nächsten Frage
  const lauf = useRef(0), quelle = useRef<AudioScheduledSourceNode>(undefined), strom = useRef<MediaStream>(undefined), rekorder = useRef<MediaRecorder>(undefined), beschaeftigt = useRef(false);
  beschaeftigt.current = arbeitet;
  const still = () => { const q = quelle.current; quelle.current = undefined; if (q) { q.onended = null; q.stop(); } setSpielt(null); };
  const schliesseStrom = () => { for (const t of strom.current?.getTracks() ?? []) t.stop(); strom.current = undefined; };
  const brichAb = () => { lauf.current++; still(); if (rekorder.current?.state === 'recording') rekorder.current.stop(); schliesseStrom(); setStand('ruhe'); };
  useEffect(() => {
    let an = true;
    void hatMikrofon().then((x) => { if (an) setDa(x); });
    void liesAufnahme(konto, eintrag).then((b) => { if (an) setAlt(b); });
    // Anderer Ton unterbricht nur den Vergleich, nie eine laufende Aufnahme
    const stoert = () => { if (!beschaeftigt.current) brichAb(); return beschaeftigt.current; };
    const versteckt = () => { if (document.hidden && beschaeftigt.current) brichAb(); };
    stoere.add(stoert);
    document.addEventListener('visibilitychange', versteckt);
    return () => { an = false; stoere.delete(stoert); document.removeEventListener('visibilitychange', versteckt); brichAb(); void kontext?.suspend(); };
  }, []);

  // Der angetippte Knopf verschwindet mit jedem Schritt; mit der Tastatur geht es beim nächsten weiter. Beim Lernen gehört Enter danach wieder „Weiter“.
  const huelle = useRef<HTMLDivElement>(null), fokus = useRef(false);
  const behalteFokus = () => { fokus.current = !!huelle.current?.contains(document.activeElement); };
  useLayoutEffect(() => { if (fokus.current && !taste && (document.activeElement === document.body || !document.activeElement)) huelle.current?.querySelector<HTMLElement>('.sknoepfe button')?.focus({ preventScroll: true }); }, [stand]);
  useEffect(() => { if (paar && !arbeitet) huelle.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [paar]);

  /** Spielt die Stücke nacheinander, nur den Teil, in dem gesprochen wird. */
  const spiele = (stuecke: [Seite, Stueck][], n: number) => new Promise<void>((fertig) => {
    const [erstes, ...rest] = stuecke;
    if (!erstes || n !== lauf.current) return fertig();
    still();
    const [seite, s] = erstes, a = audio(), q = a.createBufferSource(), v = a.createGain();
    q.buffer = s.puffer;
    // Beide gleich laut, sonst gewinnt die Vorlage
    v.gain.value = Math.min(6, 0.8 / s.laut);
    q.connect(v).connect(a.destination);
    const ende = () => {
      if (quelle.current !== q) return;
      still();
      if (rest.length) setTimeout(() => void spiele(rest, n).then(fertig), PAUSE_MS); else fertig();
    };
    q.onended = ende;
    quelle.current = q;
    setSpielt(seite);
    q.start(0, s.von, s.bis - s.von);
    // Hält das Gerät den Ton an, kommt das Ende nie
    setTimeout(ende, (s.bis - s.von) * 1000 + 1500);
  });
  const hoere = (p: NonNullable<typeof paar>, welche: Seite[]) => { halt(); setFehler(''); setGeloescht(undefined); const n = ++lauf.current; void audio().resume(); void spiele(welche.map((w) => [w, p[w]]), n); };
  /** Die Vorlage, oder warum es sie gerade nicht gibt. */
  const holeVorlage = async (): Promise<Stueck | string> => {
    if (paar) return paar.vorlage;
    const daten = await tonDaten(vorlage).catch(() => undefined);
    if (!daten) return 'Die Vorlage lässt sich gerade nicht laden.';
    return (await alsStueck(daten).catch(() => undefined)) ?? 'Die Vorlage lässt sich in diesem Browser nicht vergleichen.';
  };
  const scheitere = (text: string) => { brichAb(); setFehler(text); };

  const vergleiche = async (b: Blob, n: number, neu: boolean) => {
    setStand('rechnet');
    setFehler('');
    const [v, e] = await Promise.all([holeVorlage(), b.arrayBuffer().then(alsStueck).catch(() => null)]);
    // Eine gelungene Aufnahme bleibt, auch wenn man schon weiter ist, aber nicht nach dem Abmelden
    if (neu && e && lager.angemeldet()) void merkeAufnahme(konto, eintrag, b);
    if (n !== lauf.current) return;
    if (e === null) return scheitere('Diese Aufnahme lässt sich nicht abspielen.');
    if (!e) return scheitere('Es war nichts zu hören. Ist das richtige Mikrofon an und laut genug?');
    if (typeof v === 'string') return scheitere(v);
    setStand('ruhe');
    setAlt(b);
    const p = { vorlage: v, eigene: e };
    setPaar(p);
    hoere(p, ['vorlage', 'eigene']);
  };
  const nimmAuf = async () => {
    behalteFokus();
    brichAb();
    halt();
    const n = lauf.current;
    void audio().resume();
    setFehler('');
    setGeloescht(undefined);
    setStand('laedt');
    const v = await holeVorlage();
    if (n !== lauf.current) return;
    if (typeof v === 'string') return scheitere(v);
    setStand('fragt');
    let s: MediaStream;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) {
      if (n !== lauf.current) return;
      const was = (e as DOMException).name;
      scheitere(was === 'NotFoundError' ? 'Es ist gerade kein Mikrofon da.' : was === 'NotAllowedError' ? 'Der Browser lässt das Mikrofon hier nicht zu. In seinen Einstellungen für diese Seite kannst du es erlauben.' : 'Das Mikrofon ist gerade nicht erreichbar. Benutzt es ein anderes Programm?');
      return;
    }
    if (n !== lauf.current) { for (const t of s.getTracks()) t.stop(); return; }
    strom.current = s;
    // Erst hören, dann sprechen: Liefe beides zugleich, wäre die Vorlage mit auf der Aufnahme
    setStand('hoert');
    await spiele([['vorlage', v]], n);
    if (n !== lauf.current) return;
    try { starte(s, n); } catch { scheitere('Die Aufnahme ließ sich nicht starten.'); }
  };
  const starte = (s: MediaStream, n: number) => {
    const r = new MediaRecorder(s), stuecke: Blob[] = [];
    let uhr: ReturnType<typeof setInterval> | undefined, ein: MediaStreamAudioSourceNode | undefined;
    // Der Pegel ist nur Zierde: Kann der Browser ihn nicht messen, geht die Aufnahme trotzdem
    try {
      const messer = audio().createAnalyser(), werte = new Float32Array(messer.fftSize);
      ein = audio().createMediaStreamSource(s);
      ein.connect(messer);
      uhr = setInterval(() => { messer.getFloatTimeDomainData(werte); setPegel(Math.min(1, werte.reduce((m, x) => Math.max(m, Math.abs(x)), 0) * 2)); }, 60);
    } catch { /* ohne Pegel */ }
    const ende = setTimeout(() => { if (r.state === 'recording') r.stop(); }, HOECHSTENS_MS);
    r.ondataavailable = (e) => { if (e.data.size) stuecke.push(e.data); };
    r.onstop = () => {
      clearInterval(uhr);
      clearTimeout(ende);
      ein?.disconnect();
      setPegel(0);
      for (const t of s.getTracks()) t.stop();
      if (n === lauf.current) void vergleiche(new Blob(stuecke, { type: r.mimeType }), n, true);
    };
    r.onerror = () => { if (n === lauf.current) scheitere('Die Aufnahme ist abgebrochen.'); };
    rekorder.current = r;
    try { r.start(); } catch (e) { clearInterval(uhr); clearTimeout(ende); ein?.disconnect(); throw e; }
    behalteFokus();
    setStand('nimmt');
  };
  const fertig = () => { behalteFokus(); if (rekorder.current?.state === 'recording') rekorder.current.stop(); };
  const loesche = () => { behalteFokus(); brichAb(); setFehler(''); setGeloescht({ alt, paar }); setPaar(undefined); setAlt(undefined); void loescheAufnahme(konto, eintrag); };
  const holeZurueck = () => { setPaar(geloescht?.paar); setAlt(geloescht?.alt); if (geloescht?.alt && lager.angemeldet()) void merkeAufnahme(konto, eintrag, geloescht.alt); setGeloescht(undefined); };

  // Solange aufgenommen wird, gehört die Tastatur hierher: Enter beendet die Aufnahme, statt zur nächsten Frage zu gehen
  const tu = useRef<(e: KeyboardEvent) => void>(() => {}), geschluckt = useRef('');
  tu.current = (e) => {
    if (e.type === 'keyup') { if (e.key === geschluckt.current) { geschluckt.current = ''; e.preventDefault(); e.stopPropagation(); } return; }
    if (!da || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || (e.target as HTMLElement).closest('input, textarea, [inert]')) return;
    const r = e.key.toLowerCase() === 'r', bestaetigt = e.key === 'Enter' || e.key === ' ', hier = huelle.current?.contains(e.target as Node);
    if (spielt && !arbeitet && e.key === 'Escape' && (taste || hier)) { e.preventDefault(); e.stopPropagation(); return brichAb(); }
    if (arbeitet ? !taste && !hier : !r || !taste) return;
    if (arbeitet && bestaetigt && (e.target as HTMLElement).closest('.sweg')) return;
    e.preventDefault();
    e.stopPropagation();
    geschluckt.current = e.key;
    if (e.repeat) return;
    if (!arbeitet) void nimmAuf(); else if (e.key === 'Escape') brichAb(); else if (stand === 'nimmt' && (r || bestaetigt)) fertig();
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => tu.current(e);
    for (const art of ['keydown', 'keyup'] as const) addEventListener(art, f, true);
    return () => { for (const art of ['keydown', 'keyup'] as const) removeEventListener(art, f, true); };
  }, []);

  if (!da) return null;
  const lang = paar && Math.max(paar.vorlage.bis - paar.vorlage.von, paar.eigene.bis - paar.eigene.von);
  const zeile = (was: Seite, titel: string) => {
    const s = paar![was], striche = balken(s.kanal, s.puffer.sampleRate, s, STRICHE / lang!);
    return (
      <button type="button" class={`welle${spielt === was ? ' an' : ''}`} onClick={() => (spielt === was ? brichAb() : hoere(paar!, [was]))} aria-label={`${titel} ${spielt === was ? 'anhalten' : 'anhören'}`}>
        <span>{titel}</span>
        <svg viewBox={`0 0 ${STRICHE} 24`} preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d={striche.map((h, i) => `M${i + 0.5} ${12 - Math.max(0.5, h * 11)}v${Math.max(1, h * 22)}`).join('')} /></svg>
        <small>{(s.bis - s.von).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s</small>
      </button>
    );
  };
  const abbrechen = <button type="button" class="link sweg" onClick={() => { behalteFokus(); brichAb(); }}>Abbrechen</button>;
  return (
    <div class={`sprechen${arbeitet ? ' laeuft' : ''}`} ref={huelle}>
      {paar && !arbeitet && <div class="wellen">{zeile('vorlage', 'Vorlage')}{zeile('eigene', 'Du')}<button type="button" class="sloesch" onClick={loesche} aria-label="Aufnahme löschen" title="Aufnahme löschen"><Bildchen n="korb" g={15} /></button></div>}
      <div class="sknoepfe">
        {stand === 'nimmt' ? <><span class="nimmt" role="status"><i style={{ '--p': pegel }} />Sprich jetzt</span><button type="button" class="sfertig" onClick={fertig}>Fertig{taste && <kbd>Enter</kbd>}</button>{abbrechen}</>
          : arbeitet ? <><span class="swarte" role="status">{WARTET[stand] ?? 'Einen Moment …'}</span>{abbrechen}</>
          : <>
            {paar && <button type="button" onClick={() => (spielt ? brichAb() : hoere(paar, ['vorlage', 'eigene']))}><Bildchen n={spielt ? 'pause' : 'spiel'} g={16} />{spielt ? 'Anhalten' : 'Beide hören'}</button>}
            {!paar && alt && <button type="button" onClick={() => { behalteFokus(); void audio().resume(); void vergleiche(alt, ++lauf.current, false); }}><Bildchen n="spiel" g={16} />Letzter Vergleich</button>}
            <button type="button" onClick={() => void nimmAuf()}><Bildchen n="mikrofon" g={16} />{paar || alt ? 'Neu aufnehmen' : name ? `${name} nachsprechen` : 'Nachsprechen'}{taste && <kbd>R</kbd>}</button>
          </>}
      </div>
      {fehler && !arbeitet && <p class="shilfe fehlt" role="alert">{fehler}</p>}
      {geloescht && !arbeitet && <p class="shilfe" role="status">Aufnahme gelöscht. <button type="button" class="link" onClick={holeZurueck}>Zurücknehmen</button></p>}
      {paar && !arbeitet && !fehler && <p class="shilfe">{hilfe ?? 'Hör auf Länge und Betonung.'}</p>}
    </div>
  );
}
