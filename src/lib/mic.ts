/**
 * Captures the microphone as 16 kHz mono Float32 frames.
 *
 * Chrome resamples for us when the AudioContext runs at 16 kHz. Firefox refuses
 * to connect a microphone to a context with a different rate, so there we run
 * at the device rate and downsample in JS.
 */

export const TARGET_RATE = 16000;

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('tap', Tap);
`;

export interface MicHandle {
  stop(): void;
  /** Live input level 0..1 (RMS of the last frame), for a level meter. */
  level(): number;
}

export async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'audioinput');
}

export type AudioSource = { kind: 'mic'; deviceId?: string } | { kind: 'tab' };

export class NoTabAudioError extends Error {
  constructor() {
    super('no-tab-audio');
  }
}

/** Microphone, or the audio of a tab/screen the user picks to share. */
async function openStream(source: AudioSource): Promise<MediaStream> {
  if (source.kind === 'mic') {
    return navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: source.deviceId ? { exact: source.deviceId } : undefined,
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  }
  // Chrome only shares audio together with video; the video track is ignored.
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    // Chrome-specific hints: offer tabs first and keep this app out of the list.
    ...({ preferCurrentTab: false, selfBrowserSurface: 'exclude', systemAudio: 'include' } as object),
  });
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((t) => t.stop());
    throw new NoTabAudioError();
  }
  return stream;
}

export async function startAudio(
  onFrame: (frame: Float32Array) => void,
  from: AudioSource,
  onEnded?: () => void,
): Promise<MicHandle> {
  const stream = await openStream(from);
  // The user can end a screen share from the browser's own bar.
  stream.getAudioTracks()[0].addEventListener('ended', () => onEnded?.());

  let ctx: AudioContext;
  let source: MediaStreamAudioSourceNode;
  try {
    ctx = new AudioContext({ sampleRate: TARGET_RATE });
    source = ctx.createMediaStreamSource(stream);
  } catch {
    ctx = new AudioContext();
    source = ctx.createMediaStreamSource(stream);
  }
  const ratio = ctx.sampleRate / TARGET_RATE;

  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);

  const tap = new AudioWorkletNode(ctx, 'tap');
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(tap).connect(mute).connect(ctx.destination);

  let lastLevel = 0;
  tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
    const frame = ratio === 1 ? e.data : downsample(e.data, ratio);
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    lastLevel = Math.sqrt(sum / Math.max(1, frame.length));
    onFrame(frame);
  };

  return {
    stop() {
      tap.port.onmessage = null;
      source.disconnect();
      tap.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
    },
    level: () => lastLevel,
  };
}

/** Averaging downsampler; good enough for speech recognition. */
export function downsample(input: Float32Array, ratio: number): Float32Array {
  const outLength = Math.floor(input.length / ratio);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}
