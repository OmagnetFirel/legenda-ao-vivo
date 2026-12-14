import { describe, expect, it } from 'vitest';
import { Segmenter, type SegmentEvent } from './segmenter';

const RATE = 16000;

function tone(seconds: number, amp = 0.2): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * 220 * i) / RATE);
  return out;
}
const silence = (seconds: number) => new Float32Array(Math.round(seconds * RATE));

function feed(seg: Segmenter, ...chunks: Float32Array[]): SegmentEvent[] {
  const events: SegmentEvent[] = [];
  for (const c of chunks) {
    // Feed in 128-sample frames, like the AudioWorklet does.
    for (let i = 0; i < c.length; i += 128) events.push(...seg.push(c.subarray(i, i + 128)));
  }
  return events;
}

describe('Segmenter', () => {
  it('emits one final segment for speech followed by a pause', () => {
    const seg = new Segmenter();
    const events = feed(seg, silence(1), tone(2), silence(1));
    const finals = events.filter((e) => e.type === 'final');
    expect(finals).toHaveLength(1);
    expect(finals[0].startS).toBeGreaterThan(0.6);
    expect(finals[0].startS).toBeLessThan(1.05);
    expect(finals[0].endS).toBeGreaterThan(2.9);
  });

  it('emits partials while a segment grows', () => {
    const seg = new Segmenter({ partialEveryMs: 1000 });
    const events = feed(seg, tone(3.5));
    const partials = events.filter((e) => e.type === 'partial');
    expect(partials.length).toBeGreaterThanOrEqual(3);
    expect(partials.every((p) => p.segmentId === partials[0].segmentId)).toBe(true);
  });

  it('splits long monologues at maxSegmentS', () => {
    const seg = new Segmenter({ maxSegmentS: 5 });
    const finals = feed(seg, tone(12)).filter((e) => e.type === 'final');
    expect(finals.length).toBe(2);
    expect(finals[0].audio.length / RATE).toBeCloseTo(5, 0);
  });

  it('drops short noise blips', () => {
    const seg = new Segmenter({ minSpeechMs: 250 });
    const events = feed(seg, silence(1), tone(0.06), silence(1.5));
    expect(events.filter((e) => e.type === 'final')).toHaveLength(0);
  });

  it('flush closes an open segment', () => {
    const seg = new Segmenter();
    feed(seg, tone(1));
    const out = seg.flush();
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe('final');
  });
});
