/// <reference lib="webworker" />
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import type { WorkerIn, WorkerOut } from './whisper-protocol';
import { cleanTranscript } from './text';

let transcriber: AutomaticSpeechRecognitionPipeline | null = null;
let loadedKey = '';

const post = (msg: WorkerOut) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);

async function load(model: string, preferGpu: boolean) {
  const key = `${model}|${preferGpu}`;
  if (transcriber && loadedKey === key) {
    post({ type: 'ready', device: preferGpu ? 'webgpu' : 'wasm' });
    return;
  }
  await transcriber?.dispose();
  transcriber = null;

  const progress_callback = (p: { status: string; file?: string; progress?: number; loaded?: number; total?: number }) => {
    if (p.status === 'progress' && p.file) {
      post({ type: 'progress', file: p.file, loaded: p.loaded ?? 0, total: p.total ?? 0 });
    }
  };

  const hasGpu = preferGpu && 'gpu' in navigator && !!(await (navigator as any).gpu?.requestAdapter?.());
  if (hasGpu) {
    try {
      transcriber = (await pipeline('automatic-speech-recognition', model, {
        device: 'webgpu',
        // Encoder in full precision, decoder quantized: the combination the
        // transformers.js WebGPU Whisper demos use.
        dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
        progress_callback,
      })) as AutomaticSpeechRecognitionPipeline;
      loadedKey = key;
      post({ type: 'ready', device: 'webgpu' });
      return;
    } catch (err) {
      console.warn('WebGPU indisponível, usando WASM', err);
    }
  }
  transcriber = (await pipeline('automatic-speech-recognition', model, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback,
  })) as AutomaticSpeechRecognitionPipeline;
  loadedKey = key;
  post({ type: 'ready', device: 'wasm' });
}

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  try {
    if (msg.type === 'load') {
      await load(msg.model, msg.preferGpu);
    } else if (msg.type === 'transcribe') {
      if (!transcriber) throw new Error('Modelo não carregado');
      const started = performance.now();
      const out = await transcriber(msg.audio, { language: msg.language, task: 'transcribe' });
      const text = cleanTranscript(Array.isArray(out) ? out[0].text : out.text);
      post({ type: 'result', id: msg.id, text, ms: performance.now() - started });
    }
  } catch (err) {
    post({ type: 'error', id: msg.type === 'transcribe' ? msg.id : undefined, message: String((err as Error)?.message ?? err) });
  }
};
