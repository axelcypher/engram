import { randomInt, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  angaben, type Aufrufart, type Auftrag, CLINAMEN, Formatfehler, nimmAn, neuerStand, offene, type Quelle, scheitere, sicht, type Tat, tue, type TutorCli, Tutorfehler, type Tutorsicht, type Tutorstand,
} from '../../core/tutor.ts';
import { manifest, WISSEN } from '../../subjects/wissen/index.ts';
import type { Stand } from '../../tutor/anmeldung.ts';
import type { Fehlerart } from '../../tutor/aufruf.ts';
import { Agentenplan } from '../agentenplan.ts';
import type { Konto } from '../anmeldung.ts';
import { Eingabefehler } from '../abgleich.ts';
import { Importfehler } from '../bestand.ts';
import type { Db } from '../db.ts';
import type { Tutorkonfiguration } from '../konfiguration.ts';
import { ANWEISUNGEN, GRUND } from './anweisungen.ts';
import { Dienstfehler, Tutordienst } from './dienst.ts';
import { alsBekannt, alsFundstellen, neueEintraege, passende } from './eintraege.ts';
import { FORMATE } from './formate.ts';

const quelle: Quelle = { rnd: () => randomInt(2 ** 32) / 2 ** 32, id: randomUUID };
const PRUEFER = Object.fromEntries(Object.entries(FORMATE).map(([k, f]) => [k, z.fromJSONSchema(f as Parameters<typeof z.fromJSONSchema>[0])])) as Record<Aufrufart, z.ZodType>;
const UNTERBROCHEN = 'Der Aufruf wurde unterbrochen.', STAND_GILT_MS = 10 * 60_000;

const melde = (cli: TutorCli, art: Fehlerart | 'dienst'): string => {
  const n = CLINAMEN[cli];
  switch (art) {
    case 'limit': return `Das Limit bei ${n} ist erreicht. Dein Stand bleibt, mach später weiter.`;
    case 'anmeldung': return `${n} ist nicht angemeldet. Das geht in den Einstellungen unter „KI-Tutor“.`;
    case 'zeit': return `${n} hat zu lange gebraucht.`;
    case 'format': return `${n} hat zweimal unpassend geantwortet.`;
    case 'dienst': return 'Der Tutor-Dienst ist nicht erreichbar.';
    default: return `Bei ${n} ging etwas schief.`;
  }
};

/** Anweisung und Angaben eines Aufrufs. Kein Text der Person kann den Block der Angaben beenden. */
export const anfrage = (art: Aufrufart, daten: object): string => `${ANWEISUNGEN[art]}\n\n<angaben>\n${JSON.stringify(daten).replace(/</g, '\\u003c')}\n</angaben>`;

const cli = z.enum(['claude', 'codex']), stelle = z.int().min(0).max(50), kennung = z.string().min(1).max(20);
const grund = z.string().max(1000).describe('Warum diese Wahl, in den Worten des Menschen. Pflicht zu jeder Auswahl, außer die Frage hat „begruenden“: false');
export const TAT = z.discriminatedUnion('art', [
  z.strictObject({ art: z.literal('vorwissen'), frage: stelle, wahl: stelle.nullable().describe('null: weiß ich nicht'), grund: grund.optional() }),
  z.strictObject({ art: z.literal('kenne'), schritt: kennung, ja: z.boolean() }),
  z.strictObject({ art: z.literal('beginne') }),
  z.strictObject({ art: z.literal('antworte'), schritt: kennung, runde: stelle, wahl: stelle.optional(), grund: grund.optional(), text: z.string().max(2000).optional() }).describe('Ohne wahl und text: weiß ich nicht'),
  z.strictObject({ art: z.literal('weiter'), schritt: kennung }),
  z.strictObject({ art: z.literal('zwischenfrage'), text: z.string().max(1000) }),
  z.strictObject({ art: z.literal('nochmal'), cli: cli.optional() }),
  z.strictObject({ art: z.literal('karten'), nummern: z.array(stelle).max(10) }),
]);
export const BEGINN = z.strictObject({ ziel: z.string().trim().min(3).max(500), cli });

export interface Themenzeile { id: string; titel: string; phase: Tutorstand['phase']; schritte: number; fertig: number; karten: number; geaendert: string }
type Zeile = { id: string; konto: string; stand: Tutorstand };

export class Tutor {
  readonly dienst: Tutordienst;
  #laufend = new Map<string, Promise<void>>();
  #schreiben = new Map<string, Promise<unknown>>();
  #stand = new Map<TutorCli, { zeit: number; stand: Promise<Stand | null> }>();
  constructor(private db: Db, private k: Tutorkonfiguration) { this.dienst = new Tutordienst(k); }

  /** Das Fach gibt es, sobald der Tutor eingeschaltet ist. Es hat keinen Kartensatz, nur eine Deklaration. */
  async richteEin(): Promise<void> {
    await this.db.query('insert into fach (id, version, fassung, manifest) values ($1, $2, 1, $3) on conflict (id) do update set manifest = excluded.manifest, version = excluded.version, fassung = fach.fassung + 1, eingespielt = now() where fach.manifest <> excluded.manifest', [WISSEN, manifest.datenVersion, JSON.stringify(manifest)]);
  }
  erlaubt = (konto: Pick<Konto, 'subjekt' | 'verwaltet'>): boolean => (this.k.konten.length ? this.k.konten.includes(konto.subjekt) : konto.verwaltet);
  get clis(): { cli: TutorCli; name: string; modell: string }[] { return (['claude', 'codex'] as const).flatMap((c) => (this.k.modelle[c] ? [{ cli: c, name: CLINAMEN[c], modell: this.k.modelle[c] }] : [])); }

  async themen(konto: string): Promise<Themenzeile[]> {
    const { rows } = await this.db.query<Zeile & { geaendert: Date }>('select id, konto, stand, geaendert from tutor_thema where konto = $1 order by geaendert desc limit 200', [konto]);
    return rows.map(({ id, stand: s, geaendert }) => ({ id, titel: s.titel ?? s.ziel, phase: s.phase, schritte: s.weg.length, fertig: s.weg.filter((x) => x.stand !== 'offen').length, karten: s.behalten.length, geaendert: geaendert.toISOString() }));
  }

  async beginne(konto: string, b: z.infer<typeof BEGINN>): Promise<{ id: string } & Tutorsicht> {
    this.#pruefeCli(b.cli);
    const s = neuerStand(b.ziel, b.cli, quelle), id = randomUUID(), los = this.#merkeVor(id, { art: 'vorwissen' });
    try { await this.db.query('insert into tutor_thema (id, konto, stand) values ($1, $2, $3)', [id, konto, JSON.stringify(s)]); } catch (e) { los(false); throw e; }
    los(true);
    return { id, ...sicht(s) };
  }

  async zeige(konto: string, id: string): Promise<{ id: string } & Tutorsicht> {
    const s = await this.#mitStand(id, konto, (alt) => this.#ohneVerwaiste(id, alt));
    return { id, ...sicht(s) };
  }

  async tue(konto: string, id: string, t: Tat): Promise<{ id: string } & Tutorsicht> {
    if (t.art === 'nochmal' && t.cli) this.#pruefeCli(t.cli);
    let los: ((ja: boolean) => void) | undefined;
    try {
      const s = await this.#mitStand(id, konto, async (alt) => {
        const f = tue(this.#ohneVerwaiste(id, alt), t, quelle);
        if (f.auftrag) los = this.#merkeVor(id, f.auftrag);
        // Karten stehen in den Wiederholungen, bevor das Thema als fertig gilt.
        if (t.art === 'karten') await this.#trageEin(konto, f.stand);
        return f.stand;
      });
      los?.(true);
      if (t.art === 'antworte') void this.#trageEin(konto, s).catch((e: unknown) => console.error('Tutor:', (e as Error).message));
      return { id, ...sicht(s) };
    } catch (e) {
      los?.(false);
      throw e instanceof Tutorfehler ? new Eingabefehler(e.message) : e;
    }
  }

  /** Wartet auf laufende Aufrufe, für Tests und Agenten. */
  async ruhe(id: string): Promise<void> { for (;;) { const l = [...this.#laufend].filter(([k]) => k.startsWith(`${id}|`)); if (!l.length) break; await Promise.all(l.map(([, p]) => p)); } }

  // --- Anmeldung der CLIs ---
  /** Ob die CLIs angemeldet sind. Gefragt werden sie höchstens alle zehn Minuten. */
  async stand(): Promise<Partial<Record<TutorCli, Stand | null>>> {
    return Object.fromEntries(await Promise.all(this.clis.map(async ({ cli: c }) => {
      let x = this.#stand.get(c);
      if (!x || Date.now() - x.zeit > STAND_GILT_MS) {
        const neu = { zeit: Date.now(), stand: this.dienst.stand(c).catch(() => null) };
        this.#stand.set(c, (x = neu));
        void neu.stand.then((s) => { if (!s && this.#stand.get(c) === neu) this.#stand.delete(c); });
      }
      return [c, await x.stand] as const;
    })));
  }
  vergissStand(): void { this.#stand.clear(); }

  async messung(konto: string) {
    const je = (await this.db.query("select cli, schritt, count(*)::int as aufrufe, count(fehler)::int as fehler, round(avg(dauer_ms))::int as dauer_ms, max(dauer_ms) as laengste_ms, coalesce(sum(tokens_ein), 0)::float8 as tokens_ein, coalesce(sum(tokens_aus), 0)::float8 as tokens_aus from tutor_aufruf where konto = $1 and zeit > now() - interval '7 days' group by cli, schritt order by cli, schritt", [konto])).rows;
    const letzte = (await this.db.query('select schritt, cli, modell, dauer_ms, tokens_ein, tokens_aus, fehler, zeit from tutor_aufruf where konto = $1 order by id desc limit 30', [konto])).rows;
    return { je, letzte };
  }

  #pruefeCli(c: TutorCli): void { if (!this.k.modelle[c]) throw new Eingabefehler(`${CLINAMEN[c]} ist hier nicht eingerichtet.`); }
  #schluessel = (id: string, a: Auftrag) => `${id}|${a.art}${a.art === 'zwischenfrage' ? a.nummer : ''}`;

  /** Nach einem Neustart wartet niemand mehr auf die Antwort. Dann lässt sich der Aufruf wiederholen. */
  #ohneVerwaiste(id: string, s: Tutorstand): Tutorstand {
    return offene(s).filter((a) => !this.#laufend.has(this.#schluessel(id, a))).reduce((x, a) => scheitere(x, a, UNTERBROCHEN), s);
  }

  async #mitStand(id: string, konto: string, f: (s: Tutorstand) => Tutorstand | Promise<Tutorstand>): Promise<Tutorstand> {
    if (!z.uuid().safeParse(id).success) throw new Eingabefehler('Dieses Thema gibt es nicht.');
    const c: PoolClient = await this.db.connect();
    try {
      await c.query('begin');
      const alt = (await c.query<Zeile>('select id, konto, stand from tutor_thema where id = $1 and konto = $2 for update', [id, konto])).rows[0]?.stand;
      if (!alt) throw new Eingabefehler('Dieses Thema gibt es nicht.');
      const neu = await f(alt);
      if (neu !== alt) await c.query('update tutor_thema set stand = $2, geaendert = now() where id = $1', [id, JSON.stringify(neu)]);
      await c.query('commit');
      return neu;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }

  /** Meldet einen Aufruf an, bevor er gespeichert ist, damit ihn niemand für verwaist hält. Danach startet er oder entfällt. */
  #merkeVor(id: string, a: Auftrag): (ja: boolean) => void {
    const k = this.#schluessel(id, a), { promise, resolve } = Promise.withResolvers<boolean>();
    const p: Promise<void> = promise.then((ja) => (ja ? this.#fuehreAus(id, a) : undefined)).catch((e: unknown) => console.error('Tutor:', (e as Error).message)).finally(() => { if (this.#laufend.get(k) === p) this.#laufend.delete(k); });
    this.#laufend.set(k, p);
    return resolve;
  }

  async #fuehreAus(id: string, a: Auftrag): Promise<void> {
    const { konto, stand: s } = (await this.db.query<Zeile>('select id, konto, stand from tutor_thema where id = $1', [id])).rows[0]!, c = s.cli, modell = this.k.modelle[c]!;
    let art: Fehlerart | 'dienst' = 'format';
    try {
      const e = s.einschaetzung, worte = [s.ziel, e?.ziel, ...(e?.gedanken ?? []).flatMap((g) => [g.name, g.traegt, g.endet]), ...s.weg.flatMap((x) => [x.name, x.aussage])].filter(Boolean).join(' ');
      const plan = ['vorwissen', 'weg', 'abschluss'].includes(a.art) ? await Agentenplan.oeffne(this.db, konto) : undefined, da = plan ? passende(plan, worte) : [], eintraege = alsFundstellen(da);
      const text = anfrage(a.art, angaben(s, a, { bekannt: plan && a.art === 'vorwissen' ? alsBekannt(plan, da) : [], eintraege }));
      for (let versuch = 0; versuch < 2; versuch++) {
        const r = await this.dienst.frage({ cli: c, modell, aufwand: a.art === 'weg' ? 'medium' : 'low', grund: GRUND, anfrage: text, schema: FORMATE[a.art] });
        let folge: Auftrag | undefined, los: ((ja: boolean) => void) | undefined, fehler: Fehlerart | null = r.fehler ?? null, neu: Tutorstand | undefined;
        if (!fehler) {
          const g = PRUEFER[a.art].safeParse(r.antwort);
          if (!g.success) fehler = 'format';
          else try {
            neu = await this.#mitStand(id, konto, (alt) => { const f = nimmAn(alt, a, g.data, quelle, eintraege); folge = f.auftrag; if (folge) los = this.#merkeVor(id, folge); return f.stand; });
          } catch (x) { los?.(false); if (!(x instanceof Formatfehler)) throw x; fehler = 'format'; }
        }
        await this.db.query('insert into tutor_aufruf (konto, thema, schritt, cli, modell, dauer_ms, tokens_ein, tokens_aus, fehler) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [konto, id, a.art, c, modell, r.dauer_ms, r.tokens_ein, r.tokens_aus, fehler]).catch((x: unknown) => console.error('Tutor:', (x as Error).message));
        if (neu) {
          los?.(true);
          if (a.art === 'anders' || a.art === 'abschluss') await this.#trageEin(konto, neu).catch((x: unknown) => console.error('Tutor:', (x as Error).message));
          return;
        }
        art = fehler!;
        if (fehler === 'anmeldung') this.#stand.delete(c);
        if (fehler !== 'format') break;
      }
    } catch (e) {
      art = e instanceof Dienstfehler ? 'dienst' : 'fehler';
      console.error('Tutor:', (e as Error).message);
    }
    await this.#mitStand(id, konto, (alt) => scheitere(alt, a, melde(c, art)));
  }

  /** Schreibt Schritte und Karten ins Protokoll, je Konto nacheinander und auch neben einem Gerät, das gerade lernt. */
  #trageEin(konto: string, s: Tutorstand): Promise<void> {
    const los = async () => {
      for (let i = 0; ; i++) {
        const p = await Agentenplan.oeffne(this.db, konto, WISSEN);
        try { await p.schreibe('Tutor', neueEintraege(p, s)); return; } catch (e) { if (i >= 4 || !(e instanceof Importfehler)) throw e; }
      }
    };
    const p = (this.#schreiben.get(konto) ?? Promise.resolve()).then(los);
    this.#schreiben.set(konto, p.catch(() => {}));
    return p;
  }
}
