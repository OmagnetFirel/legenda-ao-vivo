/**
 * Splits a live 16 kHz mono stream into speech segments using a simple
 * energy-based voice activity detector with an adaptive noise floor.
 *
 * While a segment grows it emits `partial` events (for live, provisional
 * captions); when the speaker pauses, or the segment gets too long, it emits
 * one `final` event with the whole segment.
 */

export interface SegmentEvent {
  type: 'partial' | 'final';
  segmentId: number;
  audio: Float32Array;
  /** Seconds since the stream started. */
  startS: number;
  endS: number;
}

export interface SegmenterOptions {
  sampleRate?: number;
  /** Pause length that closes a segment. */
  silenceMs?: number;
  /** Hard limit; Whisper works on windows of at most 30 s. */
  maxSegmentS?: number;
  /** Segments with less voiced audio than this are dropped as noise. */
  minSpeechMs?: number;
  /** How often a growing segment is offered for a provisional transcription. */
  partialEveryMs?: number;
  /** Audio kept from before speech starts, so first syllables are not cut. */
  prerollMs?: number;
  /** Lowest RMS treated as speech, whatever the noise floor. */
  minThreshold?: number;
}

const WINDOW_MS = 30;

export class Segmenter {
  readonly sampleRate: number;
  private readonly opts: Required<SegmenterOptions>;
  private readonly windowSize: number;

  private pending: number[] = [];
  private preroll: Float32Array[] = [];
  private segment: Float32Array[] = [];
  private segmentSamples = 0;
  private speaking = false;
  private silenceMs = 0;
  private voicedMs = 0;
  private sinceLastPartialMs = 0;
  private segmentStartSample = 0;
  private processedSamples = 0;
  private noiseFloor = 0.003;
  private nextId = 1;

  constructor(options: SegmenterOptions = {}) {
    this.opts = {
      sampleRate: 16000,
      silenceMs: 700,
      maxSegmentS: 12,
      minSpeechMs: 250,
      partialEveryMs: 1200,
      prerollMs: 300,
      minThreshold: 0.008,
      ...options,
    };
    this.sampleRate = this.opts.sampleRate;
    this.windowSize = Math.round((this.sampleRate * WINDOW_MS) / 1000);
  }

  /** Current speech threshold (RMS). */
  get threshold(): number {
    return Math.max(this.opts.minThreshold, this.noiseFloor * 3);
  }

  push(samples: Float32Array): SegmentEvent[] {
    const events: SegmentEvent[] = [];
    for (let i = 0; i < samples.length; i++) this.pending.push(samples[i]);
    while (this.pending.length >= this.windowSize) {
      const win = Float32Array.from(this.pending.splice(0, this.windowSize));
      const ev = this.processWindow(win);
      if (ev) events.push(...ev);
    }
    return events;
  }

  /** Closes any open segment (e.g. when the user presses stop). */
  flush(): SegmentEvent[] {
    if (!this.speaking) return [];
    const ev = this.finish();
    return ev ? [ev] : [];
  }

  private processWindow(win: Float32Array): SegmentEvent[] | null {
    const rms = rmsOf(win);
    const isSpeech = rms >= this.threshold;
    const out: SegmentEvent[] = [];
    this.processedSamples += win.length;

    if (!this.speaking) {
      if (isSpeech) {
        this.speaking = true;
        this.segment = [...this.preroll, win];
        this.segmentSamples = this.segment.reduce((n, w) => n + w.length, 0);
        this.segmentStartSample = this.processedSamples - this.segmentSamples;
        this.preroll = [];
        this.silenceMs = 0;
        this.voicedMs = WINDOW_MS;
        this.sinceLastPartialMs = 0;
      } else {
        // Track background noise only while nobody is talking.
        this.noiseFloor = this.noiseFloor * 0.95 + rms * 0.05;
        this.preroll.push(win);
        const maxPreroll = Math.ceil(this.opts.prerollMs / WINDOW_MS);
        if (this.preroll.length > maxPreroll) this.preroll.shift();
      }
      return null;
    }

    this.segment.push(win);
    this.segmentSamples += win.length;
    this.sinceLastPartialMs += WINDOW_MS;
    if (isSpeech) {
      this.silenceMs = 0;
      this.voicedMs += WINDOW_MS;
    } else {
      this.silenceMs += WINDOW_MS;
    }

    const lengthS = this.segmentSamples / this.sampleRate;
    if (this.silenceMs >= this.opts.silenceMs || lengthS >= this.opts.maxSegmentS) {
      const ev = this.finish();
      if (ev) out.push(ev);
    } else if (this.sinceLastPartialMs >= this.opts.partialEveryMs && this.voicedMs >= this.opts.minSpeechMs) {
      this.sinceLastPartialMs = 0;
      out.push(this.event('partial'));
    }
    return out;
  }

  private finish(): SegmentEvent | null {
    const keep = this.voicedMs >= this.opts.minSpeechMs;
    const ev = keep ? this.event('final') : null;
    this.speaking = false;
    this.segment = [];
    this.segmentSamples = 0;
    this.silenceMs = 0;
    this.voicedMs = 0;
    this.nextId++;
    return ev;
  }

  private event(type: SegmentEvent['type']): SegmentEvent {
    const audio = new Float32Array(this.segmentSamples);
    let offset = 0;
    for (const w of this.segment) {
      audio.set(w, offset);
      offset += w.length;
    }
    return {
      type,
      segmentId: this.nextId,
      audio,
      startS: this.segmentStartSample / this.sampleRate,
      endS: (this.segmentStartSample + this.segmentSamples) / this.sampleRate,
    };
  }
}

export function rmsOf(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, samples.length));
}
