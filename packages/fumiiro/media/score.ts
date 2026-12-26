// 動画の音を外部素材なしで合成する（96 BPM、1小節 2.5 秒）。
const RATE = 48000;
const BEAT = 0.625;

export function score(duration: number) {
  const length = Math.round(duration * RATE);
  const left = new Float64Array(length);
  const right = new Float64Array(length);
  // 毎回同じ波形になるよう、乱数の種を固定する。
  let seed = 7;
  const noise = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 31 - 1;
  };
  const add = (
    at: number,
    seconds: number,
    pan: number,
    sample: (t: number, i: number) => number,
  ) => {
    const start = Math.round(at * RATE);
    const n = Math.min(Math.round(seconds * RATE), length - start);
    for (let i = 0; i < n; i++) {
      const v = sample(i / RATE, i);
      left[start + i] += v * Math.cos(((pan + 1) * Math.PI) / 4);
      right[start + i] += v * Math.sin(((pan + 1) * Math.PI) / 4);
    }
  };
  const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
  const sine = (f: number, t: number) => Math.sin(2 * Math.PI * f * t);

  // 木の鍵盤のような減衰音
  const pluck = (at: number, note: number, gain: number, pan = 0) => {
    const f = hz(note);
    add(
      at,
      1.6,
      pan,
      (t) =>
        gain *
        Math.min(1, t / 0.003) *
        (sine(f, t) * Math.exp(-t * 4.2) +
          0.32 * sine(f * 3.93, t) * Math.exp(-t * 16) +
          0.12 * sine(f * 2, t) * Math.exp(-t * 7)),
    );
  };
  const pad = (at: number, seconds: number, notes: number[], gain: number) => {
    notes.forEach((note, k) => {
      const f = hz(note);
      add(at, seconds + 0.6, k % 2 ? 0.5 : -0.5, (t) => {
        const envelope =
          Math.min(1, t / 0.7) * Math.min(1, (seconds + 0.6 - t) / 0.6);
        return (
          gain *
          envelope *
          (sine(f, t) + 0.5 * sine(f * 1.003, t) + 0.18 * sine(f * 2, t))
        );
      });
    });
  };
  const kick = (at: number, gain: number) =>
    add(
      at,
      0.32,
      0,
      (t) =>
        gain *
        Math.sin(2 * Math.PI * (48 * t + 3.2 * (1 - Math.exp(-t * 28)))) *
        Math.exp(-t * 13),
    );
  // 紙の上のペン。帯域を絞ったノイズを筆の動きに合わせて揺らす。
  const pen = (at: number, seconds: number, gain: number) => {
    let low = 0;
    let slow = 0;
    add(at, seconds, 0.2, (t) => {
      const n = noise();
      low += (n - low) * 0.45;
      slow += (n - slow) * 0.12;
      return (
        gain *
        (low - slow) *
        Math.sin((Math.PI * t) / seconds) ** 0.6 *
        (0.72 + 0.28 * sine(23, t))
      );
    });
  };
  const key = (at: number, gain: number) => {
    let last = 0;
    add(at, 0.03, -0.2, (t) => {
      const n = noise();
      const v = n - last;
      last = n;
      return gain * v * Math.exp(-t * 190);
    });
  };

  // D・Bm・G・A を2小節ずつ。冒頭は音数を減らし、朱の一面（15秒）で拍が入る。
  const chords = [
    [50, 57, 62, 66],
    [47, 54, 62, 66],
    [43, 55, 59, 66],
    [45, 57, 61, 64],
  ];
  const bars = Math.floor(duration / (BEAT * 4));
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * BEAT * 4;
    const last = bar >= bars - 2;
    const chord = last ? chords[0] : chords[bar % 4];
    pad(at, BEAT * 4, chord, bar < 3 ? 0.022 : 0.03);
    if (bar === bars - 1) continue;
    const steps = bar < 3 ? [0, 4] : bar < 6 ? [0, 3, 4, 6] : [0, 2, 3, 5, 6];
    steps.forEach((step, k) =>
      pluck(
        at + (step * BEAT) / 2,
        chord[(k + 1) % 4] + 12,
        bar < 3 ? 0.075 : 0.095,
        k % 2 ? 0.35 : -0.35,
      ),
    );
    if (bar >= 6 && !last)
      for (const beat of [0, 2]) {
        kick(at + beat * BEAT, 0.3);
        pluck(at + beat * BEAT, chord[0] - 12, 0.14);
      }
  }
  // 画面の動きに合わせた音。時刻は film.html の seek と揃える。
  pen(8.72, 0.5, 0.5);
  for (let i = 0; i < 7; i++) pen(9.98 + i * 0.09, 0.13, 0.32);
  kick(15, 0.6);
  for (let i = 0; i < 22; i++) key(20.7 + i * 0.055, 0.1 + (i % 3) * 0.025);
  pen(31.38, 0.62, 0.45);
  pen(37.53, 0.42, 0.42);
  pen(38.155, 0.42, 0.42);
  pluck(duration - BEAT * 4, 74, 0.11);

  let peak = 0;
  for (let i = 0; i < length; i++) {
    const fade = Math.min(1, (length - i) / (RATE * 1.5));
    left[i] = Math.tanh(left[i] * fade * 1.5);
    right[i] = Math.tanh(right[i] * fade * 1.5);
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const wav = Buffer.alloc(44 + length * 4);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + length * 4, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(length * 4, 40);
  for (let i = 0; i < length; i++) {
    wav.writeInt16LE(Math.round((left[i] / peak) * 27000), 44 + i * 4);
    wav.writeInt16LE(Math.round((right[i] / peak) * 27000), 46 + i * 4);
  }
  return wav;
}
