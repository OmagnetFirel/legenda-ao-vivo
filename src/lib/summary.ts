import type { Lang } from './engines';

export interface MissedSummary {
  points: string[];
  keywords: string[];
  method: 'chrome-ai' | 'extractive' | 'empty';
}

/* ---------- Extractive summary: works anywhere, no model ---------- */

const STOPWORDS: Record<Lang, Set<string>> = {
  pt: new Set(
    ('a o as os um uma uns umas de do da dos das em no na nos nas por para pra pro com sem sob sobre ' +
      'e ou mas que se como quando onde porque pois entao tambem ja nao sim muito muita muitos muitas ' +
      'mais menos bem so isso isto aquilo esse essa este esta esses essas estes estas aquele aquela ' +
      'eu tu ele ela nos vos eles elas voce voces me te lhe nos meu minha seu sua nosso nossa ' +
      'ser estar ter haver fazer ir vai vou foi era sao esta estao tem tinha ha faz fiz ' +
      'ai ali aqui la entao tipo ne ta tá ok gente coisa coisas vez agora hoje ainda aí até ate ' +
      'pode podem vamos vai dar deu diz disse dizer acho sei')
      .split(/\s+/),
  ),
  en: new Set(
    ('a an the of to in on at for with without by from about into over under and or but if then so ' +
      'that this these those it its is are was were be been being have has had do does did not no yes ' +
      'i you he she we they me him her us them my your his our their what which who when where why how ' +
      'all any some more most very just also only than too can could will would should may might ' +
      'there here now today still like really okay ok yeah well thing things gonna going go get got say said know think')
      .split(/\s+/),
  ),
};

function normalize(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

function words(text: string): string[] {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(normalize);
}

export function splitSentences(texts: string[]): string[] {
  return texts
    .flatMap((t) => t.split(/(?<=[.!?…])\s+/))
    .map((s) => s.trim())
    .filter((s) => words(s).length >= 3);
}

/**
 * Picks the sentences whose content words are most frequent in the whole
 * passage (a classic frequency-based extractive summary), keeping them in the
 * order they were said.
 */
export function extractiveSummary(texts: string[], lang: Lang, maxPoints = 5): MissedSummary {
  const sentences = splitSentences(texts);
  if (!sentences.length) return { points: [], keywords: [], method: 'empty' };

  const stop = STOPWORDS[lang];
  const freq = new Map<string, number>();
  // Accent-free keys for counting; the first spelling heard is what we show.
  const spelling = new Map<string, string>();
  for (const s of sentences) {
    for (const raw of s.match(/[\p{L}\p{N}]+/gu) ?? []) {
      const w = normalize(raw);
      if (w.length < 3 || stop.has(w) || /^\d+$/.test(w)) continue;
      freq.set(w, (freq.get(w) ?? 0) + 1);
      if (!spelling.has(w)) spelling.set(w, raw.toLowerCase());
    }
  }
  const top = Math.max(1, ...freq.values());

  const scored = sentences.map((s, index) => {
    const ws = words(s);
    const content = ws.filter((w) => freq.has(w));
    const unique = new Set(content);
    let score = 0;
    for (const w of unique) score += (freq.get(w) ?? 0) / top;
    // Favour informative sentences without letting very long ones win by size.
    return { s, index, score: score / Math.sqrt(Math.max(4, ws.length)), set: unique };
  });

  const count = Math.min(maxPoints, sentences.length, Math.max(2, Math.ceil(sentences.length * 0.3)));
  const chosen: typeof scored = [];
  for (const cand of [...scored].sort((a, b) => b.score - a.score)) {
    if (chosen.length >= count) break;
    // Skip near-duplicates (people repeat themselves when speaking).
    const dup = chosen.some((c) => overlap(c.set, cand.set) > 0.6);
    if (!dup) chosen.push(cand);
  }
  chosen.sort((a, b) => a.index - b.index);

  const keywords = [...freq.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => spelling.get(w) ?? w);

  return { points: chosen.map((c) => c.s), keywords, method: 'extractive' };
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size);
}

/* ---------- Chrome's built-in Summarizer (Gemini Nano, on device) ---------- */

declare const Summarizer: {
  availability(options: object): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  create(options: object): Promise<{ summarize(text: string, options?: object): Promise<string>; destroy(): void }>;
};

const SUMMARY_OPTIONS = (lang: Lang) => ({
  type: 'key-points',
  format: 'plain-text',
  length: 'short',
  expectedInputLanguages: [lang],
  outputLanguage: lang,
  sharedContext:
    lang === 'pt'
      ? 'Transcrição automática de uma live, aula ou reunião que a pessoa perdeu.'
      : 'Automatic transcript of a stream, class or meeting the person missed.',
});

/** True only when the on-device model is already downloaded and usable. */
export async function chromeSummarizerReady(lang: Lang): Promise<boolean> {
  if (!('Summarizer' in self)) return false;
  try {
    return (await Summarizer.availability(SUMMARY_OPTIONS(lang))) === 'available';
  } catch {
    return false;
  }
}

/** Parses "* point" / "- point" lines from the key-points output. */
export function parseKeyPoints(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

export async function summarizeMissed(texts: string[], lang: Lang): Promise<MissedSummary> {
  const extractive = extractiveSummary(texts, lang);
  if (extractive.method === 'empty') return extractive;
  if (await chromeSummarizerReady(lang)) {
    try {
      const summarizer = await Summarizer.create(SUMMARY_OPTIONS(lang));
      try {
        const out = await summarizer.summarize(texts.join('\n'));
        const points = parseKeyPoints(out);
        if (points.length) return { points, keywords: extractive.keywords, method: 'chrome-ai' };
      } finally {
        summarizer.destroy();
      }
    } catch (err) {
      console.warn('Resumo do Chrome falhou, usando extração', err);
    }
  }
  return extractive;
}
