export interface CaptionLine {
  id: number;
  text: string;
  startS: number;
  endS: number;
  /** Wall-clock time (ms) when the line was finalized. */
  at?: number;
}

/** 3725.5 → "01:02:05,500" */
export function srtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const rest = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(rest, 3)}`;
}

export function toSrt(lines: CaptionLine[]): string {
  return lines
    .map((l, i) => {
      const end = Math.max(l.endS, l.startS + 0.5);
      return `${i + 1}\n${srtTime(l.startS)} --> ${srtTime(end)}\n${l.text}\n`;
    })
    .join('\n');
}

export function toTxt(lines: CaptionLine[]): string {
  return lines.map((l) => l.text).join('\n') + (lines.length ? '\n' : '');
}

export function download(filename: string, content: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
