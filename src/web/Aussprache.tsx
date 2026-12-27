import { useEffect, useRef, useState } from 'preact/hooks';
import { balken, gesprochen } from '../core/welle.ts';
import { liesAufnahme, loescheAufnahme, merkeAufnahme } from './aufnahmen.ts';
import { Bildchen } from './teile.tsx';
import { halt, stoere, tonDaten } from './ton.ts';

/** Länger dauert kein Wort und kein Satz. */
const HOECHSTENS_MS = 12_000, PAUSE_MS = 350, JE_SEKUNDE = 40;

interface Stueck { puffer: AudioBuffer; von: number; bis: number; laut: number; balken: number[] }
type Stand = 'ruhe' | 'fragt' | 'hoert' | 'nimmt' | 'rechnet';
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
  return g && { puffer, ...g, balken: balken(kanal, puffer.sampleRate, g, JE_SEKUNDE) };
}

/** Vorlage hören, selbst sprechen, beides nacheinander vergleichen. Verglichen wird mit den Ohren, eine Note gibt es nicht. */
export function Aussprache({ konto, eintrag, vorlage, hilfe, taste }: { konto: string; eintrag: string; vorlage: string; hilfe?: string; taste?: boolean }) {
  const [da, setDa] = useState(false), [alt, setAlt] = useState<Blob>(), [stand, setStand] = useState<Stand>('ruhe'), [fehler, setFehler] = useState(''), [spielt, setSpielt] = useState<Seite | null>(null);
  const [paar, setPaar] = useState<{ vorlage: Stueck; eigene: Stueck }>(), [pegel, setPegel] = useState(0);
  // Jeder neue Schritt macht die vorigen ungültig, auch der Wechsel zur nächsten Frage
  const lauf = useRef(0), quellen = useRef<AudioScheduledSourceNode[]>([]), strom = useRef<MediaStream>(undefined), rekorder = useRef<MediaRecorder>(undefined);
  const still = () => { for (const q of quellen.current) { q.onended = null; try { q.stop(); } catch { /* lief noch nicht */ } } quellen.current = []; setSpielt(null); };
  const schliesseStrom = () => { for (const t of strom.current?.getTracks() ?? []) t.stop(); strom.current = undefined; };
  const brichAb = () => { lauf.current++; still(); if (rekorder.current?.state === 'recording') rekorder.current.stop(); schliesseStrom(); };
  useEffect(() => {
    let an = true;
    void hatMikrofon().then((x) => { if (an) setDa(x); });
    void liesAufnahme(konto, eintrag).then((b) => { if (an) setAlt(b); });
    const weg = () => { brichAb(); setStand('ruhe'); };
    stoere.add(weg);
    return () => { an = false; stoere.delete(weg); brichAb(); };
  }, []);

  /** Spielt die Stücke nacheinander, nur den Teil, in dem gesprochen wird. */
  const spiele = (stuecke: [Seite, Stueck][], n: number) => new Promise<void>((fertig) => {
    still();
    const [erstes, ...rest] = stuecke;
    if (!erstes || n !== lauf.current) return fertig();
    const [seite, s] = erstes, a = audio(), q = a.createBufferSource(), v = a.createGain();
    q.buffer = s.puffer;
    // Beide gleich laut, sonst gewinnt die Vorlage
    v.gain.value = Math.min(6, 0.8 / s.laut);
    q.connect(v).connect(a.destination);
    q.onended = () => { quellen.current = []; setSpielt(null); if (rest.length) setTimeout(() => void spiele(rest, n).then(fertig), PAUSE_MS); else fertig(); };
    quellen.current = [q];
    setSpielt(seite);
    q.start(0, s.von, s.bis - s.von);
  });
  const hoere = (p: NonNullable<typeof paar>, welche: Seite[]) => { halt(); const n = ++lauf.current; void audio().resume(); void spiele(welche.map((w) => [w, p[w]]), n); };
  const holeVorlage = async () => { const d = await tonDaten(vorlage); return d && alsStueck(d); };

  const vergleiche = async (b: Blob, n: number, neu: boolean) => {
    setStand('rechnet');
    try {
      const [v, e] = await Promise.all([paar?.vorlage ?? holeVorlage(), b.arrayBuffer().then(alsStueck)]);
      if (n !== lauf.current) return;
      setStand('ruhe');
      if (!v) return setFehler('Die Vorlage lässt sich gerade nicht laden.');
      if (!e) return setFehler('Es war nichts zu hören. Ist das richtige Mikrofon an und laut genug?');
      if (neu) void merkeAufnahme(konto, eintrag, b);
      setAlt(b);
      const p = { vorlage: v, eigene: e };
      setPaar(p);
      hoere(p, ['vorlage', 'eigene']);
    } catch { if (n === lauf.current) { setStand('ruhe'); setFehler('Diese Aufnahme lässt sich nicht abspielen.'); } }
  };
  const nimmAuf = async () => {
    brichAb();
    halt();
    const n = lauf.current;
    void audio().resume();
    setFehler('');
    setStand('fragt');
    let s: MediaStream;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) {
      if (n !== lauf.current) return;
      setStand('ruhe');
      const was = (e as DOMException).name;
      if (was === 'NotFoundError') return setDa(false);
      return setFehler(was === 'NotAllowedError' ? 'Der Browser lässt das Mikrofon hier nicht zu. In seinen Einstellungen für diese Seite kannst du es erlauben.' : 'Das Mikrofon ist gerade nicht erreichbar. Benutzt es ein anderes Programm?');
    }
    if (n !== lauf.current) { for (const t of s.getTracks()) t.stop(); return; }
    strom.current = s;
    // Erst hören, dann sprechen: Liefe beides zugleich, wäre die Vorlage mit auf der Aufnahme
    const v = paar?.vorlage ?? (await holeVorlage().catch(() => undefined));
    if (n !== lauf.current) return;
    if (!v) { schliesseStrom(); setStand('ruhe'); return setFehler('Die Vorlage lässt sich gerade nicht laden.'); }
    setStand('hoert');
    await spiele([['vorlage', v]], n);
    if (n !== lauf.current) return;
    const r = new MediaRecorder(s), stuecke: Blob[] = [], messer = audio().createAnalyser(), quelle = audio().createMediaStreamSource(s), werte = new Float32Array(messer.fftSize);
    rekorder.current = r;
    quelle.connect(messer);
    const uhr = setInterval(() => { messer.getFloatTimeDomainData(werte); setPegel(Math.min(1, Math.max(...werte.map(Math.abs)) * 2)); }, 60), ende = setTimeout(() => { if (r.state === 'recording') r.stop(); }, HOECHSTENS_MS);
    r.ondataavailable = (e) => { if (e.data.size) stuecke.push(e.data); };
    r.onstop = () => {
      clearInterval(uhr);
      clearTimeout(ende);
      quelle.disconnect();
      schliesseStrom();
      setPegel(0);
      if (n === lauf.current) void vergleiche(new Blob(stuecke, { type: r.mimeType }), n, true);
    };
    r.start();
    setStand('nimmt');
  };
  const fertig = () => { if (rekorder.current?.state === 'recording') rekorder.current.stop(); };
  const loesche = () => { brichAb(); setPaar(undefined); setAlt(undefined); void loescheAufnahme(konto, eintrag); };

  // Enter beendet hier die Aufnahme, statt zur nächsten Frage zu gehen
  const tu = useRef<(e: KeyboardEvent) => void>(() => {});
  tu.current = (e) => {
    if (!taste || e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target as HTMLElement).closest('input, textarea, [inert]')) return;
    const r = e.key.toLowerCase() === 'r';
    if (stand === 'nimmt' ? r || e.key === 'Enter' || e.key === ' ' : r && stand === 'ruhe') { e.preventDefault(); e.stopPropagation(); if (stand === 'nimmt') fertig(); else void nimmAuf(); }
  };
  useEffect(() => { const f = (e: KeyboardEvent) => tu.current(e); addEventListener('keydown', f, true); return () => removeEventListener('keydown', f, true); }, []);

  if (!da) return null;
  const lang = paar && Math.max(paar.vorlage.bis - paar.vorlage.von, paar.eigene.bis - paar.eigene.von), arbeitet = stand !== 'ruhe';
  const zeile = (was: Seite, name: string) => {
    const s = paar![was], n = s.balken.length;
    return (
      <button type="button" class={`welle${spielt === was ? ' an' : ''}`} onClick={() => hoere(paar!, [was])} aria-label={`${name} anhören`}>
        <span>{name}</span>
        <svg viewBox={`0 0 ${Math.max(1, lang! * JE_SEKUNDE)} 24`} preserveAspectRatio="none" aria-hidden="true">{s.balken.map((h, i) => <rect key={i} x={i + 0.2} width="0.6" y={12 - Math.max(0.6, h * 11)} height={Math.max(1.2, h * 22)} style={{ '--i': i / n }} />)}</svg>
        <small>{(s.bis - s.von).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s</small>
      </button>
    );
  };
  return (
    <div class="sprechen">
      {paar && !arbeitet && <div class="wellen">{zeile('vorlage', 'Vorlage')}{zeile('eigene', 'Du')}</div>}
      <div class="sknoepfe" role="status">
        {stand === 'nimmt' ? <button type="button" class="nimmt" onClick={fertig}><i style={{ '--p': pegel }} />Jetzt sprechen, dann hier tippen{taste && <kbd>Enter</kbd>}</button>
          : arbeitet ? <><span class="swarte">{stand === 'fragt' ? 'Mikrofon wird geöffnet …' : stand === 'hoert' ? 'Erst zuhören …' : 'Einen Moment …'}</span><button type="button" class="link" onClick={() => { brichAb(); setStand('ruhe'); }}>Abbrechen</button></>
          : <>
            {paar && <button type="button" onClick={() => hoere(paar, ['vorlage', 'eigene'])}><Bildchen n="spiel" g={16} />Beide hören</button>}
            {!paar && alt && <button type="button" onClick={() => { void audio().resume(); void vergleiche(alt, ++lauf.current, false); }}><Bildchen n="spiel" g={16} />Letzte Aufnahme</button>}
            <button type="button" onClick={() => void nimmAuf()}><Bildchen n="mikrofon" g={16} />{paar || alt ? 'Neu aufnehmen' : 'Nachsprechen'}{taste && <kbd>R</kbd>}</button>
            {(paar || alt) && <button type="button" class="link" onClick={loesche}>Löschen</button>}
          </>}
      </div>
      {fehler && !arbeitet && <p class="shilfe" role="alert">{fehler}</p>}
      {paar && !arbeitet && <p class="shilfe">{hilfe ?? 'Hör auf Länge und Betonung.'}</p>}
    </div>
  );
}
