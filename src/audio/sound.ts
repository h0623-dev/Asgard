/**
 * 효과음과 배경음(Web Audio 합성). 소리 파일 없이 코드로 만든다.
 *
 * - 붐힐 공식 사운드 에셋은 아직 나오지 않았다(랩트랙 FAQ: 순차 제공 예정).
 *   그때까지 쓰는 이 게임만의 소리이고, 멜로디도 이 파일에서 새로 지은 것이다(다른 게임의 곡을 옮기지 않는다).
 *   공식 소리가 나오면 sfx()/playBgm() 안쪽만 파일 재생으로 바꾸면 된다(부르는 쪽은 그대로).
 * - 브라우저는 사용자가 한 번 누르기 전에는 소리를 막으므로, 첫 누름에서 unlockAudio()로 연다.
 * - 효과음·배경음 켜고 끄기는 기기에 저장한다(localStorage).
 * - 화면이 꺼지거나 앱이 뒤로 가면 소리를 멈춘다.
 */

export type Sfx =
  | 'hop' | 'slide' | 'dice' | 'diceStop' | 'card' | 'use' | 'clash' | 'hit' | 'bubble' | 'pop'
  | 'warp' | 'star' | 'good' | 'bad' | 'turn' | 'click' | 'win' | 'lose' | 'vs' | 'boost' | 'goal' | 'tick';
export type Track = 'lobby' | 'board';

const KEY_SFX = 'bh.sound.sfx';
const KEY_BGM = 'bh.sound.bgm';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let bgmBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

function readFlag(key: string): boolean {
  try { return localStorage.getItem(key) !== '0'; } catch { return true; }
}
function writeFlag(key: string, on: boolean): void {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* 저장 못 해도 이번 실행에는 적용 */ }
}

let sfxOn = readFlag(KEY_SFX);
let bgmOn = readFlag(KEY_BGM);

export function soundSettings(): { sfx: boolean; bgm: boolean } { return { sfx: sfxOn, bgm: bgmOn }; }

export function setSfxOn(on: boolean): void {
  sfxOn = on;
  writeFlag(KEY_SFX, on);
  if (sfxBus && ctx) sfxBus.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.02);
}

export function setBgmOn(on: boolean): void {
  bgmOn = on;
  writeFlag(KEY_BGM, on);
  if (bgmBus && ctx) bgmBus.gain.setTargetAtTime(on ? 0.32 : 0, ctx.currentTime, 0.05);
  if (on) startScheduler(); else stopScheduler();
}

/** 첫 누름(터치·클릭·키)에서 부른다. 여러 번 불러도 된다 */
export function unlockAudio(): void {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch { return; }
    master = ctx.createGain();
    master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = sfxOn ? 0.9 : 0;
    sfxBus.connect(master);
    bgmBus = ctx.createGain();
    bgmBus.gain.value = bgmOn ? 0.32 : 0;
    bgmBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) void ctx.suspend();
      else void ctx.resume();
    });
  }
  if (ctx.state === 'suspended' && !document.hidden) void ctx.resume();
  if (track) startScheduler();
}

/** 앱 시작 때 한 번: 첫 누름에서 소리를 연다 */
export function installAudioUnlock(): void {
  const once = () => unlockAudio();
  for (const ev of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(ev, once, { capture: true, passive: true });
  // 버튼 누르는 소리(판 화면의 카드·기술 버튼 포함)
  document.addEventListener('click', (e) => {
    if ((e.target as HTMLElement | null)?.closest?.('button')) sfx('click');
  }, { capture: true });
}

// ── 소리 재료 ─────────────────────────────────────────
const NOTE: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
/** 'C5', 'Bb4' → Hz */
export function freq(name: string): number {
  const m = /^([A-G][b#]?)(-?\d)$/.exec(name);
  if (!m) return 440;
  const midi = (Number(m[2]) + 1) * 12 + NOTE[m[1]];
  return 440 * 2 ** ((midi - 69) / 12);
}

interface ToneOpts {
  type?: OscillatorType;
  f: number;
  /** 끝 주파수(미끄러짐) */
  to?: number;
  at?: number;
  dur: number;
  vol?: number;
  attack?: number;
  /** 저역 통과 필터 */
  lp?: number;
  vibrato?: [rate: number, depth: number];
  bus?: GainNode | null;
}

function tone(o: ToneOpts): void {
  if (!ctx) return;
  const t0 = (o.at ?? ctx.currentTime) + 0.002;
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'square';
  osc.frequency.setValueAtTime(o.f, t0);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + o.dur);
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = o.vibrato[0];
    lg.gain.value = o.vibrato[1];
    lfo.connect(lg).connect(osc.frequency);
    lfo.start(t0);
    lfo.stop(t0 + o.dur + 0.05);
  }
  const g = ctx.createGain();
  const v = o.vol ?? 0.2;
  const a = o.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  let node: AudioNode = osc;
  if (o.lp) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lp;
    node = node.connect(f);
  }
  node.connect(g).connect(o.bus ?? sfxBus!);
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.02);
}

interface NoiseOpts {
  at?: number;
  dur: number;
  vol?: number;
  type?: BiquadFilterType;
  f: number;
  to?: number;
  q?: number;
  bus?: GainNode | null;
}

function noise(o: NoiseOpts): void {
  if (!ctx || !noiseBuf) return;
  const t0 = (o.at ?? ctx.currentTime) + 0.002;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.f, t0);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
  f.Q.value = o.q ?? 1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(o.vol ?? 0.2, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  src.connect(f).connect(g).connect(o.bus ?? sfxBus!);
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + o.dur + 0.02);
}

const jitter = (x: number, r = 0.06) => x * (1 + (Math.random() * 2 - 1) * r);
const lastPlayed = new Map<Sfx, number>();

// ── 효과음 ───────────────────────────────────────────
/** 효과음 하나. 소리가 아직 열리지 않았거나 꺼져 있으면 아무것도 하지 않는다 */
export function sfx(name: Sfx): void {
  if (!ctx || !sfxOn || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  // 같은 소리가 한꺼번에 겹치면(주사위 두 줄 등) 한 번만
  if (now - (lastPlayed.get(name) ?? -1) < 0.04) return;
  lastPlayed.set(name, now);
  switch (name) {
    case 'hop': // 통통 한 칸
      tone({ type: 'sine', f: jitter(440), to: jitter(760), dur: 0.09, vol: 0.16 });
      tone({ type: 'triangle', f: jitter(880), dur: 0.05, vol: 0.05, at: now + 0.02 });
      break;
    case 'slide': // 미끄러져 뒤로
      tone({ type: 'triangle', f: 620, to: 260, dur: 0.14, vol: 0.14 });
      break;
    case 'dice': // 주사위 구르는 달그락
      for (let i = 0; i < 7; i++) {
        const at = now + i * 0.055 + Math.random() * 0.02;
        noise({ at, dur: 0.03, vol: 0.22, f: jitter(2600, 0.25), q: 3 });
        tone({ type: 'square', f: jitter(1400, 0.2), dur: 0.02, vol: 0.03, at, lp: 3000 });
      }
      break;
    case 'diceStop': // 탁! 멈춤
      noise({ dur: 0.05, vol: 0.3, f: 1800, q: 2 });
      tone({ type: 'triangle', f: 1046, dur: 0.12, vol: 0.12, at: now + 0.03 });
      break;
    case 'card': // 카드 한 장
      ['E6', 'G6', 'C7'].forEach((n, i) => tone({ type: 'square', f: freq(n), dur: 0.07, vol: 0.06, at: now + i * 0.05, lp: 5000 }));
      noise({ dur: 0.08, vol: 0.06, type: 'highpass', f: 5000 });
      break;
    case 'use': // 카드 쓰기: 휙
      noise({ dur: 0.25, vol: 0.16, f: 600, to: 4000, q: 2 });
      tone({ type: 'sine', f: 400, to: 1300, dur: 0.22, vol: 0.1 });
      break;
    case 'clash': // 쿵!
      tone({ type: 'sine', f: 160, to: 45, dur: 0.3, vol: 0.5 });
      noise({ dur: 0.22, vol: 0.35, type: 'lowpass', f: 1600, to: 300 });
      break;
    case 'hit': // 맞음
      tone({ type: 'square', f: 260, to: 90, dur: 0.18, vol: 0.16, lp: 1800 });
      noise({ dur: 0.12, vol: 0.2, f: 900, q: 1 });
      break;
    case 'bubble': // 물풍선에 갇힘: 보글보글
      for (let i = 0; i < 6; i++) tone({ type: 'sine', f: jitter(300 + i * 90, 0.15), to: jitter(700 + i * 120, 0.15), dur: 0.07, vol: 0.12, at: now + i * 0.045 });
      break;
    case 'pop': // 펑
      noise({ dur: 0.06, vol: 0.3, type: 'highpass', f: 1500 });
      tone({ type: 'sine', f: 900, to: 180, dur: 0.08, vol: 0.2 });
      break;
    case 'warp': // 비밀 통로
      tone({ type: 'sine', f: 280, to: 1600, dur: 0.45, vol: 0.14, vibrato: [18, 40] });
      tone({ type: 'triangle', f: 560, to: 2400, dur: 0.4, vol: 0.05, at: now + 0.08 });
      break;
    case 'star': // 별가루·게이지
      tone({ type: 'square', f: freq('B5'), dur: 0.07, vol: 0.08, lp: 6000 });
      tone({ type: 'square', f: freq('E6'), dur: 0.28, vol: 0.08, at: now + 0.07, lp: 6000 });
      break;
    case 'good': // 축복·행운
      ['C6', 'E6', 'G6', 'C7'].forEach((n, i) => tone({ type: 'triangle', f: freq(n), dur: 0.16, vol: 0.13, at: now + i * 0.06 }));
      break;
    case 'bad': // 심술·먹구름
      ['E4', 'C4', 'Ab3'].forEach((n, i) => tone({ type: 'square', f: freq(n), dur: 0.16, vol: 0.08, at: now + i * 0.1, lp: 1400 }));
      break;
    case 'turn': // 내 차례
      tone({ type: 'sine', f: freq('G5'), dur: 0.25, vol: 0.16 });
      tone({ type: 'sine', f: freq('D6'), dur: 0.4, vol: 0.16, at: now + 0.12 });
      tone({ type: 'triangle', f: freq('D7'), dur: 0.2, vol: 0.03, at: now + 0.12 });
      break;
    case 'click':
      tone({ type: 'triangle', f: 1250, dur: 0.035, vol: 0.07 });
      break;
    case 'tick':
      tone({ type: 'square', f: 1800, dur: 0.03, vol: 0.05, lp: 4000 });
      break;
    case 'vs': // 결투 시작: 북소리와 올라가는 소리
      for (let i = 0; i < 4; i++) tone({ type: 'sine', f: 130, to: 55, dur: 0.12, vol: 0.32, at: now + i * 0.09 });
      tone({ type: 'sawtooth', f: freq('A3'), to: freq('A5'), dur: 0.45, vol: 0.06, lp: 2400 });
      break;
    case 'boost': // 물살
      noise({ dur: 0.5, vol: 0.2, type: 'lowpass', f: 400, to: 3500, q: 0.7 });
      tone({ type: 'sine', f: 300, to: 900, dur: 0.4, vol: 0.06 });
      break;
    case 'win': // 전투·판 승리
      ['C5', 'E5', 'G5'].forEach((n, i) => tone({ type: 'square', f: freq(n), dur: 0.12, vol: 0.1, at: now + i * 0.09, lp: 4000 }));
      ['C6', 'E5', 'G5'].forEach((n) => tone({ type: 'square', f: freq(n), dur: 0.55, vol: 0.07, at: now + 0.29, lp: 4000 }));
      break;
    case 'lose':
      ['G4', 'E4', 'C4'].forEach((n, i) => tone({ type: 'triangle', f: freq(n), dur: 0.22, vol: 0.14, at: now + i * 0.16 }));
      tone({ type: 'triangle', f: freq('C4'), to: freq('A3'), dur: 0.5, vol: 0.1, at: now + 0.5 });
      break;
    case 'goal': // 골인 팡파르
      ['G4', 'C5', 'E5', 'G5', 'E5', 'G5'].forEach((n, i) => tone({ type: 'square', f: freq(n), dur: i === 5 ? 0.6 : 0.11, vol: 0.09, at: now + i * 0.1, lp: 4500 }));
      ['C4', 'G4'].forEach((n) => tone({ type: 'triangle', f: freq(n), dur: 0.8, vol: 0.12, at: now + 0.5 }));
      break;
    default:
      break;
  }
}

// ── 배경음 ───────────────────────────────────────────
/**
 * 곡: 8분음표 칸으로 적는다. 멜로디는 '음' 또는 '.'(쉼) '-'(앞 음 늘이기), 마디는 '|'.
 * 화음은 마디마다(두 개면 반 마디씩) 밑음 이름. 베이스와 드럼은 곡의 모양(style)대로 만든다.
 * 두 곡 모두 이 게임을 위해 새로 지은 짧은 루프다.
 */
interface Song {
  bpm: number;
  lead: string;
  chords: string;
  style: 'stroll' | 'drive';
  leadWave: OscillatorType;
}

export const SONGS: Record<Track, Song> = {
  // 붐힐 산책(로비): 다장조, 느긋하게 통통
  lobby: {
    bpm: 112,
    leadWave: 'triangle',
    style: 'stroll',
    chords: 'C | Am | F | G | C | Am | Dm G | C',
    lead: [
      'E5 . G5 E5 C5 . D5 E5',
      'C5 . A4 C5 E5 - D5 C5',
      'A4 . C5 F5 A5 - G5 F5',
      'G5 - - . D5 . B4 D5',
      'E5 . G5 E5 C6 . B5 A5',
      'G5 . E5 C5 A4 - C5 E5',
      'F5 - E5 D5 B4 - D5 F5',
      'E5 - C5 . C5 . . .',
    ].join(' | '),
  },
  // 주사위 길(판): 바장조, 경쾌하게
  board: {
    bpm: 132,
    leadWave: 'square',
    style: 'drive',
    chords: 'F | C | Dm | Bb C | F | C | Bb | C',
    lead: [
      'C5 F5 A5 F5 C6 - A5 F5',
      'G5 . E5 G5 C6 - G5 E5',
      'F5 . D5 F5 A5 - G5 F5',
      'D5 - F5 . E5 - G5 .',
      'A5 . C6 A5 F5 . A5 C6',
      'Bb5 . G5 E5 C5 - E5 G5',
      'F5 . D5 Bb4 D5 F5 Bb5 -',
      'A5 - G5 - E5 - C5 .',
    ].join(' | '),
  },
};

interface NoteEv { step: number; len: number; note: string }

/** 멜로디 글을 음 목록으로(칸 = 8분음표) */
export function parseLead(src: string): { notes: NoteEv[]; steps: number } {
  const toks = src.split(/\s+/).filter((t) => t && t !== '|');
  const notes: NoteEv[] = [];
  toks.forEach((t, i) => {
    if (t === '-') { if (notes.length) notes[notes.length - 1].len++; return; }
    if (t === '.') return;
    notes.push({ step: i, len: 1, note: t });
  });
  return { notes, steps: toks.length };
}

/** 화음 글을 칸별 밑음으로(마디 = 8칸) */
export function parseChords(src: string): string[] {
  const out: string[] = [];
  for (const bar of src.split('|')) {
    const roots = bar.trim().split(/\s+/);
    for (let i = 0; i < 8; i++) out.push(roots[Math.floor((i * roots.length) / 8)]);
  }
  return out;
}

const FIFTH: Record<string, string> = { C: 'G', Am: 'E', F: 'C', G: 'D', Dm: 'A', Bb: 'F', Em: 'B', D: 'A' };
const rootName = (ch: string) => ch.replace('m', '');

interface Compiled { song: Song; lead: NoteEv[]; chords: string[]; steps: number }
const compiled = new Map<Track, Compiled>();
function compile(t: Track): Compiled {
  let c = compiled.get(t);
  if (!c) {
    const song = SONGS[t];
    const { notes, steps } = parseLead(song.lead);
    c = { song, lead: notes, chords: parseChords(song.chords), steps };
    compiled.set(t, c);
  }
  return c;
}

let track: Track | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let nextTime = 0;
let step = 0;

/** 배경음 바꾸기(같은 곡이면 그대로, null이면 멈춤) */
export function playBgm(t: Track | null): void {
  if (t === track) return;
  track = t;
  step = 0;
  if (!t) { stopScheduler(); return; }
  startScheduler();
}

function startScheduler(): void {
  if (!ctx || !track || !bgmOn || timer) return;
  nextTime = ctx.currentTime + 0.08;
  timer = setInterval(schedule, 25);
}

function stopScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** 앞으로 0.15초 안에 울릴 칸들을 미리 예약한다 */
function schedule(): void {
  if (!ctx || !track) return;
  if (ctx.state !== 'running') { nextTime = ctx.currentTime + 0.08; return; }
  const c = compile(track);
  const stepDur = 60 / c.song.bpm / 2;
  // 화면이 멈췄다 돌아와 한참 뒤처졌으면 지금부터 다시
  if (nextTime < ctx.currentTime - 0.2) nextTime = ctx.currentTime + 0.05;
  while (nextTime < ctx.currentTime + 0.15) {
    playStep(c, step % c.steps, nextTime, stepDur);
    nextTime += stepDur;
    step++;
  }
}

function playStep(c: Compiled, s: number, at: number, stepDur: number): void {
  const bus = bgmBus;
  // 멜로디
  for (const n of c.lead) {
    if (n.step !== s) continue;
    tone({ type: c.song.leadWave, f: freq(n.note), dur: n.len * stepDur * 0.92, vol: c.song.leadWave === 'square' ? 0.07 : 0.14, at, lp: 3200, attack: 0.01, bus });
  }
  const ch = c.chords[s];
  const root = rootName(ch);
  const inBar = s % 8;
  if (c.song.style === 'stroll') {
    // 4분음표 베이스: 밑음 - 5음 번갈아
    if (inBar % 2 === 0) {
      const n = inBar % 4 === 0 ? `${root}2` : `${FIFTH[ch] ?? root}2`;
      tone({ type: 'triangle', f: freq(n) * 2, dur: stepDur * 1.7, vol: 0.2, at, attack: 0.01, bus });
    }
    // 가벼운 박자: 1·3박 북, 엇박 찰랑
    if (inBar % 4 === 0) tone({ type: 'sine', f: 120, to: 50, dur: 0.12, vol: 0.22, at, bus });
    if (inBar % 2 === 1) noise({ at, dur: 0.03, vol: 0.05, type: 'highpass', f: 7000, bus });
  } else {
    // 8분음표 베이스: 밑음 옥타브 왕복
    const n = inBar % 2 === 0 ? `${root}2` : `${root}3`;
    tone({ type: 'triangle', f: freq(n) * 2, dur: stepDur * 0.9, vol: 0.17, at, attack: 0.005, bus });
    // 1·3박 북, 2·4박 스네어, 8분 찰랑
    if (inBar % 4 === 0) tone({ type: 'sine', f: 150, to: 45, dur: 0.14, vol: 0.3, at, bus });
    if (inBar % 4 === 2) noise({ at, dur: 0.1, vol: 0.12, f: 1800, q: 0.8, bus });
    noise({ at, dur: 0.025, vol: inBar % 2 ? 0.05 : 0.03, type: 'highpass', f: 8000, bus });
    // 반 마디마다 화음 받침(짧게)
    if (inBar === 0 || inBar === 4) {
      const third = ch.endsWith('m') ? 3 : 4;
      const base = freq(`${root}4`);
      for (const semi of [0, third, 7]) tone({ type: 'sine', f: base * 2 ** (semi / 12), dur: stepDur * 1.6, vol: 0.04, at, bus });
    }
  }
}
