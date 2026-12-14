export type WorkerIn =
  | { type: 'load'; model: string; preferGpu: boolean }
  | { type: 'transcribe'; id: number; audio: Float32Array; language: string };

export type WorkerOut =
  | { type: 'progress'; file: string; loaded: number; total: number }
  | { type: 'ready'; device: 'webgpu' | 'wasm' }
  | { type: 'result'; id: number; text: string; ms: number }
  | { type: 'error'; id?: number; message: string };
