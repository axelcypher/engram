/** Romaji in Kana und Angleichen japanischer Schreibungen. */

const TAFEL: Record<string, string> = (() => {
  const t: Record<string, string> = {};
  const reihe = (k: string, zeichen: string) => [...'aiueo'].forEach((v, i) => { const z = [...zeichen][i]; if (z && z !== '-') t[k + v] = z; });
  reihe('', 'あいうえお'); reihe('k', 'かきくけこ'); reihe('g', 'がぎぐげご'); reihe('s', 'さしすせそ'); reihe('z', 'ざじずぜぞ');
  reihe('t', 'たちつてと'); reihe('d', 'だぢづでど'); reihe('n', 'なにぬねの'); reihe('h', 'はひふへほ'); reihe('b', 'ばびぶべぼ');
  reihe('p', 'ぱぴぷぺぽ'); reihe('m', 'まみむめも'); reihe('r', 'らりるれろ'); reihe('y', 'や-ゆ-よ'); reihe('w', 'わ---を');
  reihe('x', 'ぁぃぅぇぉ'); reihe('l', 'ぁぃぅぇぉ');
  Object.assign(t, {
    shi: 'し', chi: 'ち', tsu: 'つ', fu: 'ふ', ji: 'じ', fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ', she: 'しぇ', sye: 'しぇ', che: 'ちぇ', je: 'じぇ',
    thi: 'てぃ', dhi: 'でぃ', twu: 'とぅ', dwu: 'どぅ', wi: 'うぃ', we: 'うぇ', va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ', tsa: 'つぁ',
    xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ', xtsu: 'っ', xtu: 'っ', ltu: 'っ',
  });
  const y: [string, string][] = [['ky', 'き'], ['gy', 'ぎ'], ['sh', 'し'], ['sy', 'し'], ['j', 'じ'], ['jy', 'じ'], ['zy', 'じ'], ['ch', 'ち'], ['ty', 'ち'], ['cy', 'ち'],
    ['dy', 'ぢ'], ['ny', 'に'], ['hy', 'ひ'], ['by', 'び'], ['py', 'ぴ'], ['my', 'み'], ['ry', 'り']];
  for (const [k, z] of y) { t[`${k}a`] = `${z}ゃ`; t[`${k}u`] = `${z}ゅ`; t[`${k}o`] = `${z}ょ`; }
  return t;
})();

const LANG: [RegExp, string][] = [[/[ūû]/g, 'uu'], [/[āâ]/g, 'aa'], [/[īî]/g, 'ii'], [/[ēê]/g, 'ee']];

/** `offen`: Es wird noch getippt, ein einzelnes n am Ende bleibt stehen. */
export function romajiZuKana(eingabe: string, offen = false): string {
  let s = eingabe.normalize('NFC').replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).toLowerCase().replace(/[ōô]/g, 'ou');
  for (const [r, e] of LANG) s = s.replace(r, e);
  let aus = '';
  for (let i = 0; i < s.length;) {
    const c = s[i]!, n = s[i + 1] ?? '', d = s[i + 2] ?? '';
    if (c === '-') { aus += 'ー'; i++; continue; }
    if (!/[a-z]/.test(c)) { aus += c; i++; continue; }
    if (c === 'n') {
      if (n === "'" || n === '’') { aus += 'ん'; i += 2; continue; }
      if (n === 'n') { aus += 'ん'; i += d !== 'n' && /[aiueoy]/.test(d) ? 1 : 2; continue; }
      if (!n) { aus += offen ? 'n' : 'ん'; i++; continue; }
      if (!/[aiueoy]/.test(n)) { aus += 'ん'; i++; continue; }
    }
    if (c === 'm' && /[bpm]/.test(n)) { aus += 'ん'; i++; continue; }
    if ((c === n && !/[aiueo]/.test(c)) || (c === 't' && n === 'c')) { aus += 'っ'; i++; continue; }
    let l = 4;
    for (; l > 0; l--) { const k = s.slice(i, i + l); if (k.length === l && TAFEL[k]) { aus += TAFEL[k]; break; } }
    if (l) i += l; else { aus += c; i++; }
  }
  return aus;
}

const hiragana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** Katakana = Hiragana; Leerzeichen, Satzzeichen und 〜 sind egal. */
export const angleichen = (s: string): string => hiragana(s.normalize('NFKC')).replace(/[\s。、．，.,!?！？・~〜～「」『』'’]/g, '');

const VOKALREIHEN = ['あかがさざただなはばぱまやらわゃぁ', 'いきぎしじちぢにひびぴみりぃ', 'うくぐすずつづぬふぶぷむゆるゅぅゔ', 'えけげせぜてでねへべぺめれぇ', 'おこごそぞとどのほぼぽもよろをょぉ'];

/** Schreibt lange Vokale einheitlich mit ー. */
export function langeVokale(s: string): string {
  let aus = '';
  for (const c of s) {
    const vor = aus.replace(/ー+$/, '').slice(-1);
    const v = vor ? VOKALREIHEN.findIndex((r) => r.includes(vor)) : -1;
    const lang = v >= 0 && (c === 'ー' || c === 'あいうえお'[v] || (v === 4 && c === 'う') || (v === 3 && c === 'い'));
    aus += lang ? 'ー' : c;
  }
  return aus;
}

/** Alle Lesarten einer Eingabe, die angezeigte zuerst. „nn“ vor Vokal oder y ist doppeldeutig. */
export function lesarten(eingabe: string): string[] {
  const klein = eingabe.toLowerCase();
  const basis = /[ōô]/.test(klein) ? [klein.replace(/[ōô]/g, 'ou'), klein.replace(/[ōô]/g, 'oo')] : [klein];
  const mit = basis.map((x) => x.replace(/(^|[^n])nn(?=[aiueoy])/g, "$1n'"));
  return [...new Set([...basis, ...mit].map((x) => angleichen(romajiZuKana(x))))].filter(Boolean);
}

/** Ti, di, tu und du sind in Fremdwörtern oft ティ, ディ, トゥ und ドゥ. */
export const mitFremdlauten = (eingabe: string): string[] => lesarten(LANG.reduce((s, [r, e]) => s.replace(r, e), eingabe.normalize('NFC').toLowerCase()).replace(/ti(?![aueo])/g, 'thi').replace(/di/g, 'dhi').replace(/tu/g, 'twu').replace(/du/g, 'dwu'));

/** ん vor Vokal oder y mit nur einem n getippt. */
export const mitFehlendemN = (eingabe: string): string => angleichen(romajiZuKana(eingabe.toLowerCase().replace(/([aiueo])n(?=[aiueoy])/g, "$1n'")));

export const ohneDakuten = (s: string): string => s.normalize('NFD').replace(/[\u3099\u309a]/g, '');
export const gleicherKlang = (s: string): string => s.replace(/ぢ/g, 'じ').replace(/づ/g, 'ず');
export const nurKana = (s: string): boolean => /^[ぁ-ゖー]+$/.test(s);
