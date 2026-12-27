import { inSchleife } from '../core/bereiche.ts';
import { zustand } from '../core/graph.ts';
import { kranz } from '../core/kranz.ts';
import { kartenId, type Schritt } from '../core/lernstand.ts';
import { liste, type Listenfilter } from '../core/liste.ts';
import { aufbau, faelligIn, gruppen, mitglieder, naechsteLektion, offenIn, schleifenzustand } from '../core/schleife.ts';
import { fuehrtEin, heuteDran, mehrNeues, mengen, wartende } from '../core/sitzung.ts';
import { aufgabentypen, bestand, lernzeit, oftFalsch, rat, schluessel, schwierige, trefferquote, verstaendlich, verwechslungen, vorschau } from '../core/statistik.ts';
import { gliederung, heute } from '../core/tagesziel.ts';
import type { Lage } from '../core/sitzung.ts';
import { tagPlus } from '../core/tag.ts';
import type { BereichDeklaration, Ereignistyp } from '../core/types.ts';
import { uebungsart, uebungsarten } from '../core/ueben.ts';
import { eigeneWerte, zusammenfuehrbar } from '../core/eigen.ts';
import { serie } from '../core/schleife.ts';
import { nichtMehrHeute, tagesrueckblick, tagestitel } from '../subjects/rueckblick.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { Agentenplan } from './agentenplan.ts';
import { Importfehler } from './bestand.ts';
import type { Db } from './db.ts';
import { satz } from './lernen.ts';

const rund = (n: number, stellen = 1): number => Math.round(n * 10 ** stellen) / 10 ** stellen;
export const pruefeBereich = (p: Agentenplan, bereich?: string): BereichDeklaration | undefined => {
  const b = p.bereiche().find((x) => x.id === bereich);
  if (bereich && !b) throw new Importfehler([`Den Bereich „${bereich}“ gibt es nicht. Bereiche: ${p.bereiche().map((x) => x.id).join(', ') || 'keine'}.`]);
  return b;
};

/** Was gerade gilt. `null` bei Mengen und Zeiten heißt „von selbst“, daneben steht, was sich daraus ergibt. */
export function einstellungen(p: Agentenplan): object {
  const haupt = p.kontowert<string>('hauptfach') ?? p.erstesFach();
  const werte = (fach: string, b?: BereichDeklaration) => {
    const w = (x: string) => (b ? p.bereichswert<number>(fach, b, x) : p.fachwert<number>(fach, x)) ?? null, l = p.lage(fach, b?.id), kreis = b && p.kreis(fach)?.id === b.id, m = kreis ? undefined : mengen(l, wartende(l).length);
    return {
      pausiert: !!w('pausiert'), minuten: w('minuten'), minuten_gelten: Math.round(p.zeitziel(fach, b?.id)),
      ...(m && fuehrtEin(l.inhalt) && { neue_eintraege: w('neueEintraege'), neue_eintraege_gelten: m.eintraege }), ...(m && { neue_faehigkeiten: w('neueFaehigkeiten'), neue_faehigkeiten_gelten: m.faehigkeiten }), ...(kreis && { gruppe: p.gruppe(fach) }),
    };
  };
  return {
    minuten_am_tag: p.minutenTag, hauptfach: haupt,
    faecher: Object.fromEntries(p.aktive.map(({ id }) => { const alle = p.bereiche(id); return [id, alle.length ? { pausiert: !!p.fachwert(id, 'pausiert'), minuten: p.fachwert<number>(id, 'minuten') ?? null, bereiche: Object.fromEntries(alle.map((b) => [b.id, werte(id, b)])) } : werte(id)]; })),
  };
}

function schleife(p: Agentenplan, b: BereichDeklaration, genau: boolean): object {
  const l = p.lage(p.fach, b.id), { inhalt, stand } = l, f = darstellungFuer(p.fach).schleife;
  return {
    gewaehlt: p.gruppe(), gruppen: gruppen(inhalt).map((g) => ({
      gruppe: g, name: f?.gruppen[g] ?? g, zum_wiederholen_dran: faelligIn(l, g).length, naechste_lektion: naechsteLektion(l, g)?.titel ?? null, ...(genau && { lektionen: aufbau(inhalt, g).lektionen.map((x) => {
        const alle = mitglieder(inhalt, x), je = (z: string) => alle.filter((e) => schleifenzustand(inhalt, stand, e.id) === z).map((e) => e.titel).join(' ');
        return Object.fromEntries(Object.entries({ id: x.id, titel: x.titel, offen: offenIn(l, x).length, neu: je('neu'), in_uebung: je('arbeit'), sitzt: je('sitzt'), gekonnt: je('gekonnt') }).filter(([, v]) => v !== ''));
      }) }),
    })),
  };
}

function tag(p: Agentenplan, genau: boolean, b?: BereichDeklaration): object {
  const l = p.lage(p.fach, b?.id), h = heute(l), s = bestand(l).verlauf.at(-1), kreis = inSchleife(l.inhalt), d = darstellungFuer(p.fach), hinweis = nichtMehrHeute(h), g = gliederung(l, h), name = (id: string) => { const k = d.kurz(id, l); return { id, titel: k.titel, text: k.text }; }, r = genau && l.stand.tag(l.lerntag).schritte.length ? tagesrueckblick(l) : undefined;
  return {
    ...(b && { bereich: b.id, name: b.name, pausiert: !!p.bereichswert(p.fach, b, 'pausiert') }), noch_heute: h.aufgaben, minuten: rund(h.minuten), wiederholungen: g.zuTun, neue_eintraege: g.neu.length, neue_richtungen: [...g.erst.values()].reduce((n, x) => n + x.length, 0),
    ...((h.bleiben || h.neuesBleibt) && { passt_heute_nicht_mehr: h.bleiben + h.neuesBleibt }), erledigt_heute: l.stand.tag(l.lerntag).schritte.length, ...(!kreis && { mehr_lernen_moeglich: mehrNeues(l) }),
    ...(hinweis && { hinweis }), ...(genau && { wiederholungen_je_richtung: Object.fromEntries(g.jeRichtung), neu: g.neu.map((e) => name(e.id)), erstmals: Object.fromEntries([...g.erst].map(([f, x]) => [f, x.map((e) => name(e.id))])), verwechslungspaare: h.paare.length }),
    ...(r && { rueckblick: { titel: tagestitel(h), auf_anhieb_richtig: `${r.richtig} von ${r.gefragt}`, minuten: r.minuten, neu_gelernt: r.neu.map(name), noch_einmal_ansehen: [...r.fehler].slice(0, 30).map(([id, [eingabe, gesucht]]) => ({ ...name(id), eingabe, ...(gesucht && { gesucht }) })), verwechselt: r.paare.slice(0, 30).map((x) => [name(x.a), name(x.b)]), faellt_schwer: r.schwer.map((x) => name(x.eintrag.id)) } }),
    bestand: { gesamt: bestand(l).gesamt, eingefuehrt: s?.eingefuehrt ?? 0, gekonnt: s?.gekonnt ?? 0, gefestigt: s?.gefestigt ?? 0 },
  };
}

const jeZustand = (l: Lage) => { const z: Record<string, number> = {}; for (const x of liste(l.inhalt, l.stand, l.lerntag, {}, new Set())) z[x.zustand] = (z[x.zustand] ?? 0) + 1; return z; };
/** Auswertung wie auf der Seite „Statistik“. */
function statistik(p: Agentenplan, b?: BereichDeklaration): object {
  const l = p.lage(p.fach, b?.id), { inhalt, stand, lerntag } = l, d = darstellungFuer(p.fach), kurz = (id: string) => { const k = d.kurz(id, l); return { id, titel: k.titel, text: k.text }; };
  const v = vorschau(l), quoten = trefferquote(l), zeiten = lernzeit(stand), x = bestand(l), paare = verwechslungen(l), prozent = (q: { richtig: number; gesamt: number }) => ({ richtig: q.richtig, gesamt: q.gesamt, ...(q.gesamt && { prozent: Math.round((100 * q.richtig) / q.gesamt) }) });
  const pausiert = !!p.fachwert<boolean>(p.fach, 'pausiert') || (!!b && !!p.bereichswert<boolean>(p.fach, b, 'pausiert')), kreis = inSchleife(inhalt);
  return {
    trefferquote_ziel_prozent: Math.round(100 * inhalt.start.erinnerung), frei_geuebt_minuten_30_tage: rund([...stand.freiMs].reduce((n, [t, ms]) => n + (t > tagPlus(lerntag, -30) && t <= lerntag ? ms : 0), 0) / 60_000), je_zustand: jeZustand(l),
    trefferquote_30_tage: Object.fromEntries([...quoten].map(([f, q]) => [f, prozent(q)])),
    vorschau: { rueckstand: v.rueckstand, minuten_am_tag: rund(v.minuten), je_tag: v.tage }, minuten_je_tag: Object.fromEntries([...zeiten].slice(-30).map(([t, m]) => [t, rund(m)])),
    bestand_verlauf: x.verlauf.slice(-30), neu_je_tag: rund(x.tempo), alles_eingefuehrt_am: x.durch ?? null, rat: rat(l, { ziel: p.zeitziel(p.fach, b?.id), pausiert }) ?? null,
    schwierig: schwierige(l).slice(0, 50).map((s) => ({ ...kurz(s.eintrag.id), richtungen: s.faehigkeiten, fehler: s.fehler, antworten: s.antworten, zuletzt_richtig: s.zuletztRichtig })),
    verwechslungen: { in_uebung: paare.aktiv.map((y) => ({ eintraege: [kurz(y.a), kurz(y.b)], verwechselt: y.ereignisse.length, geschafft: `an ${y.geschafft.length} von ${inhalt.start.verwechslungGeschaffteTage} Tagen` })), geschafft: paare.geschafft.map((y) => ({ eintraege: [kurz(y.a), kurz(y.b)], am: y.beendet })) },
    aufgabentypen: aufgabentypen(l).map((t) => ({ typ: t.typ, name: d.typen[t.typ] ?? t.typ, ...prozent(t), sekunden: rund(t.sekunden), oft_falsch: oftFalsch(l, t.typ).map((o) => ({ ...kurz(o.id), fehler: o.fehler })) })),
    ...(!kreis && d.verstaendlich && { beispiele_verstaendlich: verstaendlich(inhalt, stand).slice(0, 60).map((y) => ({ gruppe: y.gruppe?.titel ?? 'alle', gesamt: y.gesamt, ganz: y.ganz, bis_auf_eins: y.fast })), dafuer_am_meisten_wert: schluessel(inhalt, stand).map((y) => ({ ...kurz(y.id), beispiele: y.beispiele })) }),
    stand_vom: lerntag,
  };
}

export async function lernstand(db: Db, konto: string, fach?: string, bereich?: string, ausfuehrlich = false): Promise<object> {
  const p = await Agentenplan.oeffne(db, konto, fach), faecher = fach ? [fach] : p.aktive.map((f) => f.id);
  if (bereich && !fach) throw new Importfehler(['„bereich“ braucht auch „fach“.']);
  if (!p.aktive.length) return { lerntag: p.lerntag, faecher: [] };
  return {
    lerntag: p.lerntag, einstellungen: einstellungen(p),
    faecher: faecher.map((id) => {
      p.fach = id;
      const gleiche = zusammenfuehrbar(p.inhalt());
      const b = pruefeBereich(p, bereich), alle = b ? [b] : p.bereiche(), kreis = p.kreis();
      return {
        fach: id, ...(gleiche.length && { jetzt_auch_im_kartensatz: gleiche.map((x) => ({ eigener: x.eigen.id, titel: x.eigen.titel, eintrag: x.ziel.id })) }), heute: alle.length ? alle.map((x) => tag(p, !!fach, x)) : [tag(p, !!fach)], ...(kreis && (!b || b.id === kreis.id) && { schleife: schleife(p, kreis, b?.id === kreis.id) }),
        ...(!!fach && { arten_zu_fragen: Object.fromEntries(uebungsarten(p.inhalt()).flatMap((a) => a.typen.map((t) => { const d = darstellungFuer(id); return [uebungsart(a.faehigkeit, t), `${d.faehigkeiten[a.faehigkeit] ?? a.faehigkeit}: ${d.typen[t] ?? t}`]; }))) }), ...(ausfuehrlich && { statistik: statistik(p, b) }),
      };
    }),
  };
}

export async function lernliste(db: Db, konto: string, fach: string, f: Listenfilter, ab: number, grenze: number): Promise<object> {
  const p = await Agentenplan.oeffne(db, konto, fach);
  pruefeBereich(p, f.bereich);
  const arten = p.inhalt().fach.arten.map((a) => a.art), nurKreis = p.inhalt().schleife;
  if (f.art && !arten.includes(f.art)) throw new Importfehler([`Die Art „${f.art}“ gibt es nicht. Es gibt: ${arten.join(', ')}.`]);
  if (f.gruppe && p.inhalt().rolle(f.gruppe) !== 'gruppe') throw new Importfehler([`Das Thema „${f.gruppe}“ gibt es nicht.`]);
  if (f.art && nurKreis?.art === f.art && !f.bereich) f = { ...f, bereich: p.kreis()?.id };
  const l = p.lage(), d = darstellungFuer(fach), alle = liste(l.inhalt, l.stand, l.lerntag, f, p.gemeldet());
  return { gesamt: alle.length, eintraege: alle.slice(ab, ab + grenze).map(({ e, zustand: z, faellig }) => { const k = d.kurz(e.id, l); return { id: e.id, art: e.art, titel: k.titel, ...(k.neben && { lesung: k.neben }), text: k.text, zustand: z, ...(faellig && { naechster_termin: faellig }), ...(e.eigen && { eigen: true }) }; }) };
}

/** Ein Eintrag mit allem, was nur dieses Konto angeht. Den Kartensatz selbst zeigt „lies“. */
export function eintragsstand(p: Agentenplan, id: string): object {
  const l = p.lage(), { inhalt, stand, lerntag } = l, e = inhalt.eintrag(id), d = darstellungFuer(p.fach);
  if (!e) throw new Importfehler([`Den Eintrag „${id}“ gibt es nicht.`]);
  const k = d.kurz(id, l), z = zustand(inhalt, stand, e, lerntag), imKreis = e.art === inhalt.schleife?.art, karte = imKreis ? stand.karten.get(kartenId(id, inhalt.schleife!.faehigkeit)) : undefined, wert = (feld: string) => stand.einstellung('eintrag', id, feld), thema = stand.ausgesetztesThema(id, lerntag);
  return Object.fromEntries(Object.entries({
    id, fach: p.fach, art: e.art, titel: k.titel, lesung: k.neben, text: k.text, eigen: e.eigen || undefined, zustand: z, in_den_lektionen: imKreis ? schleifenzustand(inhalt, stand, id) : undefined, naechster_termin: karte?.faellig, richtige_in_folge: imKreis ? serie(stand.schleife, id).n : undefined, werte: e.eigen ? eigeneWerte(inhalt, id) : undefined, eingefuehrt_am: stand.eingefuehrt.get(id),
    richtungen: z && kranz(inhalt, stand, e).map((t) => ({ richtung: t.faehigkeit, name: d.faehigkeiten[t.faehigkeit], stufe: `${t.stufe} von 4`, offen: t.offen, ...(t.karte && { naechster_termin: t.karte.faellig, haelt_tage: Math.max(1, Math.round(t.karte.s)), antworten: t.karte.bewertungen, schwierig: t.karte.schwierig }) })),
    heute_dran: heuteDran(l).has(id) || undefined, verschoben: stand.verschoben(id, lerntag) || undefined, als_naechstes: typeof wert('vorgezogen') === 'string' || undefined, ausgesetzt: wert('ausgesetzt') || undefined, ausgesetzt_ueber_thema: thema,
    notiz: e.notiz, eigene_antworten: inhalt.faehigkeiten(e).flatMap((f) => [...new Set([...(inhalt.ueber.akzeptiert.get(kartenId(id, f.id))?.values() ?? [])].map((x) => x.text))].map((text) => ({ richtung: f.id, text }))),
    verwechselt_mit: [...stand.paare.values()].filter((x) => x.a === id || x.b === id).map((x) => ({ id: x.a === id ? x.b : x.a, beendet: x.beendet })), gemeldet: p.meldungen(id),
    eigene_beispiele: inhalt.kontexteVon(id).filter((x) => x.eigen).map((x) => { const b = d.kontext?.(x, id, l); return { id: x.id, text: b ? satz(b.segmente) : (x.teile ?? []).map((t) => t.text).join(''), uebersetzung: x.bedeutungen?.[0]?.texte.join(', ') }; }),
  }).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));
}

/** Das Fach, zu dem ein Eintrag gehört. Eigene stehen nur im Protokoll. */
export async function oeffneMit(db: Db, konto: string, id: string): Promise<Agentenplan> {
  const p = await Agentenplan.oeffne(db, konto), f = p.aktive.find((x) => p.inhalt(x.id).eintrag(id));
  if (!f) throw new Importfehler([`Den Eintrag „${id}“ gibt es in diesem Konto nicht.`]);
  p.fach = f.id;
  return p;
}

export async function protokoll(db: Db, konto: string, f: { fach?: string; eintrag?: string; typen?: Ereignistyp[]; tag?: string; grenze: number }): Promise<object> {
  const p = await Agentenplan.oeffne(db, konto, f.fach), weg = new Set(p.protokoll.flatMap((e) => (e.typ === 'rueckgaengig' ? [e.daten.zu] : [])));
  const fachVon = (id: string) => p.aktive.find((x) => p.inhalt(x.id).eintrag(id))?.id;
  const alle = p.protokoll.filter((e) => {
    const d = e.daten as { fach?: string; eintrag?: string; id?: string; a?: string; b?: string; paar?: string };
    const ids = [d.eintrag, e.typ === 'setze' ? d.id : undefined, d.a, d.b, ...(d.paar?.split('~') ?? [])].filter((x) => x !== undefined);
    return (!f.typen || f.typen.includes(e.typ)) && (!f.tag || e.lerntag === f.tag) && (!f.eintrag || ids.includes(f.eintrag)) && (!f.fach || (d.fach ?? ids.map(fachVon).find(Boolean)) === f.fach || ids.includes(f.fach));
  });
  return { gesamt: alle.length, ereignisse: alle.slice(-f.grenze).reverse().map((e) => ({ id: e.id, zeit: e.zeit, lerntag: e.lerntag, geraet: e.geraet.startsWith('mcp:') ? e.geraet : 'App', typ: e.typ, daten: e.daten, ...(weg.has(e.id) && { zurueckgenommen: true }) })) };
}

/** Der letzte Schritt des heutigen Tages, den „Rückgängig“ in der App zurücknähme. */
export const letzterSchritt = (p: Agentenplan, bereich?: string): Schritt | undefined => p.lage(p.fach, bereich).stand.tag(p.lerntag).schritte.at(-1);
