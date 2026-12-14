/**
 * Whisper "hallucinates" stock phrases on silence or noise, mostly lines it saw
 * in subtitle files during training. Drop segments that are only that.
 */
const HALLUCINATIONS = [
  /^obrigad[oa]( por assistir)?[.!]?$/i,
  /legendas? (pela|por) comunidade amara\.org/i,
  /^thanks? (you )?(for watching)?[.!]?$/i,
  /^thank you[.!]?$/i,
  /subtitles? by the amara\.org community/i,
  /^\[?(m[uú]sica|music|risos|laughter|aplausos|applause|sil[eê]ncio|silence)\]?$/i,
  /^\(?(m[uú]sica|music)\)?$/i,
  /inscreva-se no canal/i,
];

export function cleanTranscript(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return '';
  if (HALLUCINATIONS.some((re) => re.test(text))) return '';
  return text;
}
