import { startAudio, type AudioSource, type MicHandle } from './mic';
import { Segmenter, type SegmentEvent } from './segmenter';
import type { WorkerIn, WorkerOut } from './whisper-protocol';

export type Lang = 'pt' | 'en';

export interface EngineCallbacks {
  /** Provisional text for the sentence being spoken right now. */
  onPartial(text: string): void;
  /** A finished sentence, with times in seconds since start. */
  onFinal(text: string, startS: number, endS: number): void;
  onStatus(status: EngineStatus): void;
  onError(message: string): void;
}

export type EngineStatus =
  | { kind: 'loading'; loaded: number; total: number }
  | { kind: 'ready'; device?: string }
  | { kind: 'listening' }
  | { kind: 'stopped' };

export interface CaptionEngine {
  start(): Promise<void>;
  stop(): void;
  level(): number;
}

export interface WhisperOptions {
  model: string;
  language: Lang;
  preferGpu: boolean;
  source: AudioSource;
}

// The worker (and the model it holds) outlives engine instances, so stopping
// and starting again does not download or compile the model twice.
let sharedWorker: Worker | null = null;
function getWorker(): Worker {
  sharedWorker ??= new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
  return sharedWorker;
}

const WHISPER_LANG: Record<Lang, string> = { pt: 'portuguese', en: 'english' };

/** Whisper running locally in a Web Worker: private, offline after download. */
export class WhisperEngine implements CaptionEngine {
  private mic: MicHandle | null = null;
  private segmenter = new Segmenter();
  private worker = getWorker();
  private busy = false;
  private finals: SegmentEvent[] = [];
  private partial: SegmentEvent | null = null;
  private inFlight = new Map<number, SegmentEvent>();
  private nextJob = 1;
  private finishedSegments = new Set<number>();
  private running = false;

  constructor(private opts: WhisperOptions, private cb: EngineCallbacks) {}

  async start(): Promise<void> {
    this.running = true;
    this.worker.onmessage = (e: MessageEvent<WorkerOut>) => this.onWorker(e.data);
    await this.load();
    if (!this.running) return;
    this.segmenter = new Segmenter();
    this.mic = await startAudio(
      (frame) => {
        for (const ev of this.segmenter.push(frame)) this.enqueue(ev);
      },
      this.opts.source,
      () => this.stop(),
    );
    this.cb.onStatus({ kind: 'listening' });
  }

  stop(): void {
    this.running = false;
    for (const ev of this.segmenter.flush()) this.enqueue(ev);
    this.mic?.stop();
    this.mic = null;
    this.cb.onStatus({ kind: 'stopped' });
  }

  level(): number {
    return this.mic?.level() ?? 0;
  }

  private load(): Promise<void> {
    const files = new Map<string, { loaded: number; total: number }>();
    return new Promise((resolve, reject) => {
      const onMsg = (e: MessageEvent<WorkerOut>) => {
        const m = e.data;
        if (m.type === 'progress') {
          files.set(m.file, { loaded: m.loaded, total: m.total });
          let loaded = 0;
          let total = 0;
          for (const f of files.values()) {
            loaded += f.loaded;
            total += f.total;
          }
          this.cb.onStatus({ kind: 'loading', loaded, total });
        } else if (m.type === 'ready') {
          this.worker.removeEventListener('message', onMsg);
          this.cb.onStatus({ kind: 'ready', device: m.device });
          resolve();
        } else if (m.type === 'error' && m.id === undefined) {
          this.worker.removeEventListener('message', onMsg);
          reject(new Error(m.message));
        }
      };
      this.worker.addEventListener('message', onMsg);
      this.post({ type: 'load', model: this.opts.model, preferGpu: this.opts.preferGpu });
    });
  }

  private enqueue(ev: SegmentEvent) {
    if (ev.type === 'final') {
      this.finals.push(ev);
      if (this.partial?.segmentId === ev.segmentId) this.partial = null;
    } else {
      // Only the newest provisional view of a sentence matters.
      this.partial = ev;
    }
    this.pump();
  }

  private pump() {
    if (this.busy) return;
    const job = this.finals.shift() ?? this.partial;
    if (!job) return;
    if (job === this.partial) this.partial = null;
    this.busy = true;
    const id = this.nextJob++;
    this.inFlight.set(id, job);
    this.post({ type: 'transcribe', id, audio: job.audio, language: WHISPER_LANG[this.opts.language] });
  }

  private onWorker(m: WorkerOut) {
    if (m.type !== 'result' && !(m.type === 'error' && m.id !== undefined)) return;
    const job = this.inFlight.get(m.id!);
    this.inFlight.delete(m.id!);
    this.busy = false;
    if (m.type === 'error') {
      this.cb.onError(m.message);
    } else if (job) {
      if (job.type === 'final') {
        this.finishedSegments.add(job.segmentId);
        this.cb.onPartial('');
        if (m.text) this.cb.onFinal(m.text, job.startS, job.endS);
      } else if (!this.finishedSegments.has(job.segmentId)) {
        this.cb.onPartial(m.text);
      }
    }
    this.pump();
  }

  private post(msg: WorkerIn) {
    if (msg.type === 'transcribe') this.worker.postMessage(msg, [msg.audio.buffer]);
    else this.worker.postMessage(msg);
  }
}

/* ---------- Web Speech API (Chrome/Edge: fast, but audio goes to the browser vendor) ---------- */

type SpeechRecognitionCtor = new () => any;

export function webSpeechAvailable(): boolean {
  return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

const SPEECH_LANG: Record<Lang, string> = { pt: 'pt-BR', en: 'en-US' };

export class WebSpeechEngine implements CaptionEngine {
  private rec: any = null;
  private running = false;
  private t0 = 0;
  private segmentStart: number | null = null;

  constructor(private language: Lang, private cb: EngineCallbacks) {}

  async start(): Promise<void> {
    const Ctor: SpeechRecognitionCtor | undefined =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) throw new Error('Web Speech API indisponível neste navegador');
    this.running = true;
    this.t0 = performance.now();
    const rec = new Ctor();
    rec.lang = SPEECH_LANG[this.language];
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = String(r[0].transcript).trim();
        this.segmentStart ??= this.now();
        if (r.isFinal) {
          if (text) this.cb.onFinal(text, this.segmentStart, this.now());
          this.segmentStart = null;
        } else {
          interim += text + ' ';
        }
      }
      this.cb.onPartial(interim.trim());
    };
    rec.onerror = (e: any) => {
      if (e.error !== 'no-speech' && e.error !== 'aborted') this.cb.onError(`Web Speech: ${e.error}`);
    };
    // Chrome ends continuous recognition after a while; keep it going.
    rec.onend = () => {
      if (this.running) rec.start();
    };
    this.rec = rec;
    rec.start();
    this.cb.onStatus({ kind: 'listening' });
  }

  stop(): void {
    this.running = false;
    this.rec?.stop();
    this.rec = null;
    this.cb.onPartial('');
    this.cb.onStatus({ kind: 'stopped' });
  }

  level(): number {
    return 0;
  }

  private now() {
    return (performance.now() - this.t0) / 1000;
  }
}
