import { describe, expect, it } from 'vitest';
import { srtTime, toSrt, toTxt } from './export';
import { cleanTranscript } from './text';
import { downsample } from './mic';

describe('srt', () => {
  it('formats times', () => {
    expect(srtTime(0)).toBe('00:00:00,000');
    expect(srtTime(3725.5)).toBe('01:02:05,500');
  });

  it('builds numbered cues with a minimum length', () => {
    const srt = toSrt([
      { id: 1, text: 'Olá, pessoal', startS: 1, endS: 2.25 },
      { id: 2, text: 'Bem-vindos', startS: 3, endS: 3 },
    ]);
    expect(srt).toBe('1\n00:00:01,000 --> 00:00:02,250\nOlá, pessoal\n\n2\n00:00:03,000 --> 00:00:03,500\nBem-vindos\n');
  });

  it('builds plain text', () => {
    expect(toTxt([])).toBe('');
    expect(toTxt([{ id: 1, text: 'a', startS: 0, endS: 1 }])).toBe('a\n');
  });
});

describe('cleanTranscript', () => {
  it('drops Whisper hallucinations and empty output', () => {
    expect(cleanTranscript(' Obrigado. ')).toBe('');
    expect(cleanTranscript('Legendas pela comunidade Amara.org')).toBe('');
    expect(cleanTranscript('[Música]')).toBe('');
    expect(cleanTranscript(' ... ')).toBe('');
  });

  it('keeps real sentences', () => {
    expect(cleanTranscript('  Obrigado a todos por virem   hoje. ')).toBe('Obrigado a todos por virem hoje.');
  });
});

describe('downsample', () => {
  it('reduces length by the ratio and averages', () => {
    const out = downsample(Float32Array.from([1, 1, 3, 3, 5, 5]), 2);
    expect(Array.from(out)).toEqual([1, 3, 5]);
  });
});
