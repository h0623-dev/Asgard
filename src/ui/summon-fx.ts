/**
 * 캐릭터 뽑기 연출 '물풍선 펑!'(사용자 2026-12-18, 기획안 5개 영상 가운데 4안을 골랐다).
 * 1) 대표 캐릭터(팀 맨 앞, 입은 차림·저마다의 색)가 블록으로 둘러싼 7×7 풀밭 가운데로 걸어와 물풍선(착용한 물풍선 꾸미기)을 놓고 피한다
 * 2) 3·2·1 뒤 물줄기가 십자로 뻗어 블록을 깨고, 깨진 블록 하나에 숨어 있던 물방울(뽑힌 캐릭터가 갇힌)이 떠오른다
 * 3) 물방울이 가운데로 와 커지다 터지면 캐릭터가 만세하며 나오고 이름·등급, 새 캐릭터인지 조각을 받았는지가 나온다
 * 화면을 누르면 결과로 건너뛰고(한 번 더 누르면 글까지 바로), 확인(또는 뒤로가기)으로 닫는다.
 * 그림은 붐힐 에셋(kit 캐릭터·물풍선·물줄기·물방울·블록·풀밭, fx 아틀라스, ui/levelup·checker)만 쓰고 판 테두리·빛·글자는 코드로 그린다.
 * 그림을 못 받으면 false 를 돌려주고, 부르는 쪽(lobby.showSummon)이 예전 결과 창을 띄운다.
 * 뽑기 탭의 뽑기 기계 화면(SummonStage)은 연출 첫 장면과 같은 판을 같은 도구(Painter)로 그린다.
 */
import { sfx, type Sfx } from '../audio/sound.ts';
import { ART_BASE } from '../config.ts';
import { CHARACTERS, type CharId, type Rarity } from '../shared/data.ts';
import type { CharWear, DecoId } from '../shared/deco.ts';
import { RARITY_NAMES } from '../shared/progression.ts';
import { dressedChar, effectSheet, frameAt, loadAtlas, loadImage, loadKit, type Anim, type Atlas, type Dressed, type KitJson, type Sheet } from './canvas-art.ts';
import { el } from './dom.ts';
import { decoImage, loadDecoJson, wearKey } from './dress.ts';
import { FONT_STACK, TEXT_STACK } from './font.ts';
import { setBack } from './modal.ts';

export interface SummonShow {
  id: CharId;
  duplicate: boolean;
  /** 받은 조각 수(중복일 때) */
  shards: number;
  /** 지금 가진 조각 */
  have: number;
  /** 다음 레벨업에 드는 조각(최고 레벨이면 null) */
  cost: number | null;
  /** 최고 레벨이라 조각이 반짝 조각이 됐을 때: 지금 가진 반짝 조각 */
  spark?: number;
  /** 물풍선을 놓는 캐릭터(대표)와 그 차림 */
  lead: CharId | null;
  leadWear?: CharWear;
  /** 뽑힌 캐릭터의 차림(이미 가진 캐릭터면 입은 그대로) */
  gotWear?: CharWear;
}

type Frames = { frame_w: number; frame_h: number; columns: number; offset: { x: number; y: number }; animations: Record<string, Anim> };
interface Spr { sheet: Sheet; meta: Frames }
type Tiles = Record<'grass' | 'grass_alt' | 'box_red' | 'box_orange', Spr>;
/** 판(뽑기 기계 화면과 연출 첫 장면)에 드는 그림 */
interface BoardArt {
  fx: Atlas;
  lead: Dressed | null;
  ball: Spr;
  tiles: Tiles;
  checker: HTMLImageElement | null;
}
/** 연출 전체에 드는 그림 */
interface Art extends BoardArt {
  got: Dressed;
  stream: Spr;
  trap: Spr;
  levelup: HTMLImageElement | null;
}
interface Block { c: number; r: number; kind: 'box_red' | 'box_orange' }
/** 판 위에 아래 줄부터 그릴 것 */
interface Item { y: number; draw: () => void }

// ── 시간(초) ──
const BOOM = 2.9; // 물풍선이 터진다
const POP = 4.45; // 물방울이 가운데에 와서 결과 보이기 시작
const BURST = 0.55; // 결과에서 물방울이 터지는 때
const SHOWN = 1.9; // 결과에서 글이 다 나온 때

// ── 화면 배치(가로 390 기준 논리 좌표, 화면에 맞춰 늘이고 줄인다) ──
const LW = 390;
/** 판 장면(제목~판 테두리)과 결과(빛 위쪽~글 판 아래)의 세로 범위. 둘을 저마다 화면 가운데에 놓는다 */
const SCENE_TOP = 0, SCENE_BOTTOM = 474, REVEAL_TOP = 80, REVEAL_BOTTOM = 680;
const FOOT = 96; // 아래 확인 버튼 자리(CSS px)
const GRID = 7, CELL = 50, TS = CELL / 40, FX0 = 20, FY0 = 104;
const CX = 195, FEET = 408, BUB = FEET - 118, PANEL = FEET + 54;
const RCOL = { common: '#e6efff', rare: '#4fb3ff', legend: '#ffb020' } as const;

/** 블록 자리(가운데 십자 세 칸 안에 든 것은 깨진다). 대표 캐릭터가 걸어오는 (3,4)~(3,6) 은 비운다 */
const BLOCKS: Block[] = ([
  [3, 1], [3, 0], [1, 3], [0, 3], [5, 3], [6, 3], [2, 5], [1, 1], [5, 1], [1, 5], [5, 5], [2, 0], [4, 0], [0, 2], [6, 2], [0, 4], [6, 4], [2, 6], [4, 6], [6, 6], [0, 6], [0, 0], [6, 0],
] as const).map(([c, r]) => ({ c, r, kind: (c + r) % 2 ? 'box_red' : 'box_orange' }));
/** 물방울이 숨어 있던 블록 */
const HIDE = { c: 3, r: 1 };
/** 대표 캐릭터가 지나는 길: [시각, 칸 c, 칸 r] */
const PATH: [number, number, number][] = [[0.15, 3, 6.4], [1.15, 3, 3], [1.3, 3, 3], [1.55, 4, 3], [2.15, 4, 5]];

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const eOut = (u: number) => 1 - Math.pow(1 - u, 3);
const eBack = (u: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); };
const hash = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const TAU = Math.PI * 2;
const cellXY = (c: number, r: number): [number, number] => [FX0 + c * CELL + CELL / 2, FY0 + r * CELL + CELL / 2];
const inCross = (b: { c: number; r: number }) => (b.c === 3 && Math.abs(b.r - 3) <= 3) || (b.r === 3 && Math.abs(b.c - 3) <= 3);

/** 키트 연출 그림(물풍선·물줄기·물방울) */
async function effSpr(kit: KitJson, name: string): Promise<Spr | null> {
  const meta = kit.effects?.[name];
  const sheet = meta ? await effectSheet(name) : null;
  return meta && sheet ? { sheet, meta } : null;
}

const tileImgs = new Map<string, Promise<HTMLImageElement>>();
/** 지형·블록 그림(한 번만 받는다) */
async function tileSpr(kit: KitJson, name: string): Promise<Spr | null> {
  const meta = kit.tiles?.[name];
  if (!meta) return null;
  let img = tileImgs.get(meta.file);
  if (!img) {
    img = loadImage(ART_BASE + 'kit/' + meta.file);
    img.catch(() => tileImgs.delete(meta.file));
    tileImgs.set(meta.file, img);
  }
  return { sheet: await img, meta };
}

/** 화면 조각 그림(없어도 된다) */
const uiImg = (name: string) => loadImage(`${ART_BASE}ui/${name}.png`).catch(() => null);

/** 판 그림: 대표 캐릭터(차림), 착용한 물풍선(없으면 기본), 풀밭·블록. 하나라도 없으면 null */
async function loadBoardArt(lead: CharId | null, wear: CharWear | undefined): Promise<BoardArt | null> {
  const kit = await loadKit();
  const ball = async (): Promise<Spr | null> => {
    const skin: DecoId | undefined = wear?.bomb;
    if (skin) {
      const info = (await loadDecoJson())?.bomb[skin];
      const img = info ? await decoImage(info.file) : null;
      if (info && img) return { sheet: img, meta: info };
    }
    return effSpr(kit, 'balloon');
  };
  const [fx, man, b, grass, grassAlt, red, orange, checker] = await Promise.all([
    loadAtlas('fx'), lead ? dressedChar(lead, wear) : Promise.resolve(null), ball(),
    tileSpr(kit, 'grass'), tileSpr(kit, 'grass_alt'), tileSpr(kit, 'box_red'), tileSpr(kit, 'box_orange'), uiImg('checker'),
  ]);
  if (!b || !grass || !grassAlt || !red || !orange) return null;
  return { fx, lead: man, ball: b, tiles: { grass, grass_alt: grassAlt, box_red: red, box_orange: orange }, checker };
}

/** 연출 그림을 다 받으면 Art, 하나라도 없으면 null */
async function loadArt(r: SummonShow): Promise<Art | null> {
  const kit = await loadKit();
  const [board, got, stream, trap, levelup] = await Promise.all([
    loadBoardArt(r.lead, r.leadWear), dressedChar(r.id, r.gotWear), effSpr(kit, 'stream'), effSpr(kit, 'trap_bubble'), uiImg('levelup'),
  ]);
  if (!board || !got || !stream || !trap) return null;
  return { ...board, got, stream, trap, levelup };
}

/** 애니메이션 프레임(loop 를 정해서) */
const frameOf = (a: Anim | undefined, ms: number, loop: boolean) => (a ? frameAt({ ...a, loop }, Math.max(0, ms)) : 0);

/**
 * 뽑기 연출을 띄운다. 그림을 다 받아 연출을 시작하면 true(닫으면 onClose), 못 띄우면 false.
 * 움직임 줄이기 설정이면 띄우지 않는다(false)
 */
export async function playSummonFx(r: SummonShow, onClose: () => void): Promise<boolean> {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const art = await Promise.race([
    loadArt(r).catch(() => null),
    new Promise<null>((res) => setTimeout(() => res(null), 3000)),
  ]);
  if (!art) return false;
  new SummonFx(r, art, onClose);
  return true;
}

/** 판과 연출을 그리는 도구(뽑기 기계 화면과 연출이 같이 쓴다). 좌표는 가로 390 기준 논리 좌표 */
abstract class Painter {
  protected readonly canvas: HTMLCanvasElement;
  protected readonly ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  /** 프레임 가운데를 x,y 에 */
  protected center(s: Spr, idx: number, x: number, y: number, k: number, alpha = 1): void {
    const { frame_w: fw, frame_h: fh, columns: cols } = s.meta;
    const g = this.ctx;
    g.save();
    g.globalAlpha *= alpha;
    g.drawImage(s.sheet, (idx % cols) * fw, Math.floor(idx / cols) * fh, fw, fh, x - (fw * k) / 2, y - (fh * k) / 2, fw * k, fh * k);
    g.restore();
  }

  /** 캐릭터: 발(칸 아래 가운데)을 x,y 에(키트 offset 기준이라 차림을 입혀 넓어진 그림도 같은 자리) */
  protected char(d: Dressed, idx: number, x: number, y: number, k: number, alpha = 1): void {
    const m = d.meta;
    const g = this.ctx;
    g.save();
    g.globalAlpha *= alpha;
    g.drawImage(d.sheet, (idx % m.columns) * m.frame_w, Math.floor(idx / m.columns) * m.frame_h, m.frame_w, m.frame_h,
      x - 20 * k + m.offset.x * k, y - 40 * k + m.offset.y * k, m.frame_w * k, m.frame_h * k);
    g.restore();
  }

  /** 지형·블록: 왼쪽 아래를 x,y 에 */
  protected tile(s: Spr, idx: number, x: number, y: number): void {
    const { frame_w: fw, frame_h: fh, columns: cols } = s.meta;
    this.ctx.drawImage(s.sheet, (idx % cols) * fw, Math.floor(idx / cols) * fh, fw, fh, x, y - fh * TS, fw * TS, fh * TS);
  }

  /** fx 아틀라스 조각 한 번 재생(ms 가 끝을 넘으면 안 그린다) */
  protected piece(atlas: Atlas, name: string, ms: number, x: number, y: number, k: number): void {
    const p = atlas.pieces[name];
    if (!p?.anim || ms < 0) return;
    const total = p.anim.frame_ms.reduce((a, b) => a + b, 0);
    if (ms >= total) return;
    const i = frameAt({ frames: p.anim.frames, frame_ms: p.anim.frame_ms, loop: false }, ms);
    const f = atlas.frames[`${name}:${i}`]?.frame;
    if (!f) return;
    this.ctx.drawImage(atlas.img, f.x, f.y, f.w, f.h, x - (f.w * k) / 2, y - (f.h * k) / 2, f.w * k, f.h * k);
  }

  protected text(s: string, x: number, y: number, size: number, o: { font?: string; color?: string; stroke?: string | null; alpha?: number; glow?: string; max?: number } = {}): void {
    const g = this.ctx;
    g.save();
    g.globalAlpha *= o.alpha ?? 1;
    const family = o.font ?? FONT_STACK;
    let px = size;
    g.font = `${px}px ${family}`;
    // 칸보다 길면 줄인다(12px 아래로는 줄이지 않는다)
    while (o.max && px > 12 && g.measureText(s).width > o.max) g.font = `${--px}px ${family}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    if (o.glow) { g.shadowColor = o.glow; g.shadowBlur = 18; }
    if (o.stroke !== null) { g.lineWidth = Math.max(3, px * 0.2); g.strokeStyle = o.stroke ?? '#072a6a'; g.strokeText(s, x, y); }
    g.shadowBlur = 0;
    g.fillStyle = o.color ?? '#fff';
    g.fillText(s, x, y);
    g.restore();
  }

  protected rr(x: number, y: number, w: number, h: number, r: number): void {
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, w, h, r);
  }

  protected glow(x: number, y: number, r: number, color: string, a: number): void {
    if (a <= 0) return;
    const g = this.ctx;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, rgba(color, a));
    grad.addColorStop(1, rgba(color, 0));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }

  /** 판: 나무 테두리·풀밭·블록과 extra(캐릭터·물풍선)를 아래 줄이 앞에 오게. frame(b): 그 블록의 프레임(null 이면 깨져 없어짐) */
  protected board(tiles: Tiles, frame: (b: Block) => number | null, extra: Item[]): void {
    const g = this.ctx;
    this.rr(FX0 - 10, FY0 - 10, GRID * CELL + 20, GRID * CELL + 20, 14);
    g.fillStyle = '#3a2414';
    g.fill();
    g.strokeStyle = '#1b2238';
    g.lineWidth = 4;
    g.stroke();
    for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) this.tile((r + c) % 2 ? tiles.grass_alt : tiles.grass, 0, FX0 + c * CELL, FY0 + (r + 1) * CELL);
    const items: Item[] = [];
    for (const b of BLOCKS) {
      const f = frame(b);
      if (f === null) continue;
      const s = tiles[b.kind];
      items.push({ y: b.r, draw: () => this.tile(s, f, FX0 + b.c * CELL, FY0 + (b.r + 1) * CELL + 5 * TS) });
    }
    [...items, ...extra].sort((a, b) => a.y - b.y).forEach((x) => x.draw());
  }
}

class SummonFx extends Painter {
  private readonly root: HTMLElement;
  private readonly ok: HTMLButtonElement;
  private readonly start = performance.now();
  /** 건너뛰기로 앞당긴 시간(초) */
  private shift = 0;
  private raf = 0;
  private W = 0;
  private H = 0;
  private k = 1;
  private ox = 0;
  /** 판 장면·결과의 세로 위치(CSS px) */
  private oyScene = 0;
  private oyReveal = 0;
  private readonly sounds: [number, Sfx][];
  private nextSound = 0;
  private readonly r: SummonShow;
  private readonly art: Art;
  private readonly onClose: () => void;
  private readonly rar: Rarity;
  private readonly col: string;

  constructor(r: SummonShow, art: Art, onClose: () => void) {
    super(el('canvas', { 'aria-hidden': 'true' }));
    this.r = r;
    this.art = art;
    this.onClose = onClose;
    this.rar = CHARACTERS[r.id].rarity;
    this.col = RCOL[this.rar];
    const steps: [number, Sfx][] = [[0.3, 'hop'], [0.7, 'hop'], [1.4, 'hop'], [1.85, 'hop']];
    const tick = (BOOM - 1.25) / 3;
    this.sounds = ([
      ...(r.lead ? steps : []), [1.25, 'use'], [1.25, 'tick'], [1.25 + tick, 'tick'], [1.25 + tick * 2, 'tick'],
      [BOOM, 'boost'], [BOOM + 0.05, 'clash'], [BOOM + 0.3, 'bubble'], [POP + BURST, 'pop'],
      [POP + 0.85, this.rar === 'legend' ? 'win' : r.duplicate ? 'star' : 'good'],
    ] as [number, Sfx][]).sort((a, b) => a[0] - b[0]);
    this.ok = el('button', { type: 'button', class: 'btn primary big sfx-ok' }, '확인');
    this.ok.addEventListener('click', (e) => { e.stopPropagation(); this.close(); });
    this.root = el('div', { class: 'summon-fx', role: 'dialog', 'aria-modal': 'true', 'aria-label': `캐릭터 뽑기 결과: ${CHARACTERS[r.id].name}` }, this.canvas, this.ok);
    this.root.addEventListener('pointerdown', (e) => { if (e.target !== this.ok) this.skip(); });
    setBack(this.root, () => (this.t() >= POP + SHOWN ? this.close() : this.skip()));
    document.getElementById('modal-root')!.append(this.root);
    this.raf = requestAnimationFrame(this.frame);
  }

  private t(): number {
    return (performance.now() - this.start) / 1000 + this.shift;
  }

  /** 결과로 건너뛰기: 연출 중이면 물방울이 터지기 직전으로, 결과 중이면 글이 다 나온 때로 */
  private skip(): void {
    const t = this.t();
    if (t < POP) this.shift += POP + 0.4 - t;
    else if (t < POP + SHOWN) this.shift += POP + SHOWN - t;
  }

  private close(): void {
    cancelAnimationFrame(this.raf);
    this.root.remove();
    this.onClose();
  }

  private readonly frame = (): void => {
    if (!this.root.isConnected) return;
    this.raf = requestAnimationFrame(this.frame);
    const t = this.t();
    // 건너뛴 소리는 내지 않는다
    while (this.nextSound < this.sounds.length && this.sounds[this.nextSound][0] <= t) {
      const [at, name] = this.sounds[this.nextSound++];
      if (t - at < 0.25) sfx(name);
    }
    this.ok.classList.toggle('show', t >= POP + 1.4);
    this.fit();
    const g = this.ctx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    this.room(t);
    this.inBox(this.oyScene, () => this.scene(t));
    if (t < POP) this.skipHint(1 - seg(t, POP - 0.2, POP));
    if (t >= POP) this.reveal(t - POP);
  };

  /** 캔버스 크기와 논리 좌표 배율을 화면에 맞춘다 */
  private fit(): void {
    const W = this.root.clientWidth, H = this.root.clientHeight;
    if (W === this.W && H === this.H) return;
    this.W = W;
    this.H = H;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    const room = H - FOOT;
    this.k = Math.min(W / LW, room / (REVEAL_BOTTOM - REVEAL_TOP), 1.5);
    this.ox = (W - LW * this.k) / 2;
    this.oyScene = Math.max(8, (room - (SCENE_BOTTOM - SCENE_TOP) * this.k) / 2) - SCENE_TOP * this.k;
    this.oyReveal = Math.max(8, (room - (REVEAL_BOTTOM - REVEAL_TOP) * this.k) / 2) - REVEAL_TOP * this.k;
  }

  /** 논리 좌표(가로 390)로 그리기 */
  private inBox(oy: number, draw: () => void): void {
    const g = this.ctx;
    g.save();
    g.translate(this.ox, oy);
    g.scale(this.k, this.k);
    draw();
    g.restore();
  }

  private rays(x: number, y: number, r: number, n: number, rot: number, a: number, rainbow: boolean): void {
    if (a <= 0) return;
    const g = this.ctx;
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU, w = (Math.PI / n) * 0.5;
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
      if (rainbow) {
        const h = Math.round((i / n) * 360);
        grad.addColorStop(0, `hsla(${h},100%,62%,${a})`);
        grad.addColorStop(1, `hsla(${h},100%,62%,0)`);
      } else {
        grad.addColorStop(0, rgba(this.col, a));
        grad.addColorStop(1, rgba(this.col, 0));
      }
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, r, a0 - w, a0 + w);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  // ── 장면 ──
  /** 오락실 같은 어두운 방(화면 전체): 벽 불빛 점, 아래는 붐힐 바둑판 바닥 */
  private room(t: number): void {
    const g = this.ctx;
    const { W, H } = this;
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#1b1350');
    grad.addColorStop(0.6, '#2c1a6e');
    grad.addColorStop(1, '#130c36');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 46; i++) {
      const a = 0.08 + 0.12 * (0.5 + 0.5 * Math.sin(t * 2.2 + i));
      g.fillStyle = `rgba(190,220,255,${a})`;
      g.beginPath();
      g.arc(hash(i) * W, hash(i + 99) * H * 0.8, 1 + hash(i + 7) * 1.6, 0, TAU);
      g.fill();
    }
    const fy = this.oyScene + (FY0 + GRID * CELL + 24) * this.k;
    const ck = this.art.checker;
    if (ck && fy < H) {
      const s = 48 * this.k;
      for (let y = fy; y < H; y += s) for (let x = -s / 2; x < W; x += s) g.drawImage(ck, x, y, s, s);
      const fg = g.createLinearGradient(0, fy, 0, H);
      fg.addColorStop(0, 'rgba(19,12,54,.55)');
      fg.addColorStop(1, 'rgba(19,12,54,.9)');
      g.fillStyle = fg;
      g.fillRect(0, fy, W, H - fy);
    }
  }

  private scene(t: number): void {
    const g = this.ctx;
    const { art } = this;
    this.text('캐릭터 뽑기', CX, 40, 28);
    this.text('물풍선이 터지면 숨어 있던 캐릭터가 나와요', CX, 76, 14, { font: TEXT_STACK, stroke: null, color: '#bfe0ff', max: 360 });
    const boomMs = (t - BOOM) * 1000;
    const items: Item[] = [];
    // 대표 캐릭터: 가운데로 걸어와 물풍선을 놓고 오른쪽 아래로 피했다가, 터지면 만세
    let pc = 3, pr = 6.4, dir = 'up', moving = false;
    for (let i = 0; i < PATH.length - 1; i++) {
      const [t0, c0, r0] = PATH[i], [t1, c1, r1] = PATH[i + 1];
      const d = c1 > c0 ? 'right' : r1 > r0 ? 'down' : 'up';
      if (t >= t0 && t < t1) {
        const u = (t - t0) / (t1 - t0);
        pc = lerp(c0, c1, u);
        pr = lerp(r0, r1, u);
        moving = c0 !== c1 || r0 !== r1;
        dir = d;
      } else if (t >= t1) {
        pc = c1;
        pr = r1;
        dir = d;
      }
    }
    if (t > PATH[PATH.length - 1][0]) dir = 'down';
    const lead = art.lead;
    if (lead) {
      const [lx, ly] = cellXY(pc, pr);
      const scared = t > BOOM && t < BOOM + 0.6;
      const cheer = t > BOOM + 0.6;
      const anim = lead.meta.animations[moving ? `walk_${dir}` : cheer ? 'hurrah' : `idle_${dir}`];
      const hop = scared ? Math.abs(Math.sin(t * 20)) * 6 : 0;
      items.push({ y: pr + 0.1, draw: () => this.char(lead, frameOf(anim, t * 1000, true), lx, ly + CELL / 2 - hop, TS) });
    }
    if (t >= 1.25 && t < BOOM) {
      const [bx, by] = cellXY(3, 3);
      const pulse = 1 + 0.08 * Math.sin((t - 1.25) * (8 + (t - 1.25) * 10));
      items.push({
        y: 3, draw: () => {
          g.save();
          g.translate(bx, by + 8);
          g.scale(pulse, 1 / pulse);
          this.center(art.ball, frameOf(art.ball.meta.animations.idle, t * 1000, true), 0, -8, TS);
          g.restore();
        },
      });
    }
    // 십자 안의 블록은 터지면 깨진다
    this.board(art.tiles, (b) => {
      if (!inCross(b) || t < BOOM + 0.06) return 0;
      const bm = boomMs - 60;
      return bm > 450 ? null : frameOf(art.tiles[b.kind].meta.animations.break, bm, false);
    }, items);
    // 3·2·1
    if (t >= 1.25 && t < BOOM) {
      const [bx, by] = cellXY(3, 3);
      const n = 3 - Math.floor((t - 1.25) / ((BOOM - 1.25) / 3));
      if (n >= 1 && n <= 3) this.text(String(n), bx, by - 44, 28, { color: '#ffe45c' });
    }
    // 십자 물줄기
    if (t >= BOOM && boomMs < 600) {
      const [bx, by] = cellXY(3, 3);
      const piece = (name: string, x: number, y: number) => this.center(art.stream, frameOf(art.stream.meta.animations[name], boomMs, false), x, y, TS);
      piece('FireC10', bx, by);
      for (let i = 1; i <= 3; i++) {
        const tip = i === 3, c = CELL * i;
        piece(tip ? 'FireR01' : 'FireR10', bx + c, by);
        piece(tip ? 'FireL01' : 'FireL10', bx - c, by);
        piece(tip ? 'FireU01' : 'FireU10', bx, by - c);
        piece(tip ? 'FireD01' : 'FireD10', bx, by + c);
      }
    }
    // 숨어 있던 물방울이 떠올라 가운데로
    if (t >= BOOM + 0.3 && t < POP) {
      const [sx, sy] = cellXY(HIDE.c, HIDE.r);
      const u = seg(t, BOOM + 0.3, BOOM + 0.55), v = seg(t, BOOM + 0.75, POP);
      let x = sx, y = sy - 4, s = lerp(0.4, 1.25, eBack(u));
      if (v > 0) {
        // 결과 화면의 물방울 자리(결과는 따로 가운데에 놓으므로 판 장면 좌표로 바꾼다)
        const to = BUB + (this.oyReveal - this.oyScene) / this.k;
        x = lerp(sx, CX, eOut(v));
        y = lerp(sy - 4, to, eOut(v)) - 40 * Math.sin(Math.PI * v);
        s = lerp(1.25, 2.6, eOut(v));
      }
      this.glow(x, y, 50 * s, '#e6efff', 0.4);
      this.bubbleChar(x, y, s, t);
      if (u > 0 && u < 1) this.piece(this.art.fx, 'splash', (t - BOOM - 0.3) * 1000, sx, sy, 1.6);
    }
  }

  /** 물방울에 갇힌 뽑힌 캐릭터(물방울 가운데가 x,y) */
  private bubbleChar(x: number, y: number, s: number, t: number): void {
    const { trap, got } = this.art;
    const w = 1 + 0.05 * Math.sin(t * 12);
    this.center(trap, 6, x, y, s * w, 0.55);
    this.char(got, frameOf(got.meta.animations.trapped, t * 1000, true), x, y + 56 * (s / 3.2), s * 0.78, 0.95);
    const g = this.ctx;
    g.save();
    g.globalCompositeOperation = 'lighter';
    this.center(trap, 6, x, y, s * w, 0.28);
    g.restore();
  }

  private skipHint(a: number): void {
    if (a <= 0) return;
    this.text('화면을 누르면 바로 결과', this.W / 2, this.H - FOOT / 2, 14, { font: TEXT_STACK, stroke: null, color: '#bfe0ff', alpha: a * 0.8 });
  }

  /** 결과: 어둡게 → 빛 → 물방울이 터지며 만세 → 이름·등급·한 줄(조각이면 조각 막대) */
  private reveal(t: number): void {
    const g = this.ctx;
    const { art, rar, col } = this;
    g.fillStyle = `rgba(8,6,30,${0.8 * eOut(seg(t, 0, 0.35))})`;
    g.fillRect(0, 0, this.W, this.H);
    this.inBox(this.oyReveal, () => {
      const ra = eOut(seg(t, 0.5, 0.95));
      if (rar === 'legend' && ra > 0 && art.levelup) {
        const L = art.levelup, s = 1.9;
        g.save();
        g.globalAlpha = ra * 0.8;
        g.translate(CX, BUB);
        g.rotate(t * 0.5);
        g.drawImage(L, (-L.width * s) / 2, (-L.height * s) / 2, L.width * s, L.height * s);
        g.restore();
      }
      this.rays(CX, BUB, 330, rar === 'common' ? 10 : 16, t * 0.6, (rar === 'common' ? 0.35 : 0.5) * ra, rar === 'legend');
      this.glow(CX, BUB, 170, col, 0.5 * ra);
      if (t < BURST) {
        // 물방울이 가운데에서 커지고 빛난다
        const s = lerp(2.6, 3.2, eBack(seg(t, 0, 0.32)));
        this.bubbleChar(CX, BUB, s, t);
        if (t > 0.3) {
          g.save();
          g.globalCompositeOperation = 'lighter';
          this.glow(CX, BUB, (120 * s) / 3, col, 0.5 * seg(t, 0.3, BURST));
          g.restore();
        }
      } else {
        const pm = (t - BURST) * 1000;
        if (pm < 360) this.center(art.trap, [6, 7, 8][Math.floor(pm / 120)], CX, BUB, 3.2, 1 - pm / 480);
        this.piece(this.art.fx, 'splash', pm, CX, BUB, 3.2);
        this.piece(this.art.fx, 'bubbles', pm, CX, BUB - 20, 2.4);
        const jy = -58 * Math.sin(Math.PI * seg(t, BURST, BURST + 0.42));
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.beginPath();
        g.ellipse(CX, FEET + 4, 60 + jy * 0.3, 14, 0, 0, TAU);
        g.fill();
        this.char(art.got, frameOf(art.got.meta.animations.hurrah, pm, true), CX, FEET + jy, 3);
        for (let i = 0; i < (rar === 'common' ? 4 : 8); i++) {
          const tt = pm - i * 140;
          this.piece(this.art.fx, i % 2 ? 'twinkle' : 'sparkle', ((tt % 700) + 700) % 700, CX + (hash(i + 3) - 0.5) * 300, BUB - 20 + (hash(i + 11) - 0.5) * 240, 1.4);
        }
        if (rar === 'legend') for (let i = 0; i < 4; i++) this.piece(this.art.fx, 'confetti', pm - i * 260, 70 + i * 85, BUB - 190 + hash(i) * 60, 2.2);
      }
      this.result(t);
    });
  }

  private result(t: number): void {
    const g = this.ctx;
    const { r, rar, col } = this;
    const name = CHARACTERS[r.id].name;
    const ta = seg(t, 0.85, 1.1);
    if (ta <= 0) return;
    const tall = r.duplicate ? (r.cost !== null ? 210 : 170) : 170;
    g.save();
    g.globalAlpha = ta;
    this.rr(CX - 160, PANEL, 320, tall, 22);
    g.fillStyle = 'rgba(10,8,40,.82)';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = rgba(col, 0.9);
    g.stroke();
    g.restore();
    g.save();
    g.translate(CX, PANEL + 38);
    const sc = lerp(1.8, 1, eBack(ta));
    g.scale(sc, sc);
    this.text(name, 0, 0, 40, { alpha: ta, glow: col });
    g.restore();
    const pa = seg(t, 1.0, 1.2);
    if (pa > 0) {
      g.save();
      g.globalAlpha = pa;
      this.rr(CX - 42, PANEL + 72, 84, 28, 14);
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = col;
      g.stroke();
      this.text(RARITY_NAMES[rar], CX, PANEL + 87, 16, { color: col, stroke: null });
      g.restore();
    }
    const la = seg(t, 1.15, 1.4);
    if (la <= 0) return;
    const line = (s: string, y: number, size = 16, color = '#fff') => this.text(s, CX, y, size, { font: TEXT_STACK, stroke: null, alpha: la, color, max: 296 });
    if (!r.duplicate) {
      line(rar === 'legend' ? '전설 캐릭터를 얻었어요!' : '새 캐릭터를 얻었어요!', PANEL + 126);
      line('도감에서 처음 만난 선물을 받을 수 있어요', PANEL + 152, 14, '#bfe0ff');
      return;
    }
    if (r.cost === null) {
      line(`이미 있어서 반짝 조각 +${r.shards}개`, PANEL + 126, 16, '#ffe45c');
      line(`최고 레벨이라 반짝 조각이 돼요 · 모두 ${r.spark ?? r.shards}개`, PANEL + 152, 14, '#bfe0ff');
      return;
    }
    line(`이미 있어서 ${name} 조각 +${r.shards}개`, PANEL + 126);
    const w = 240, x = CX - w / 2, y = PANEL + 148, fill = Math.min(1, r.have / r.cost);
    g.save();
    g.globalAlpha = la;
    this.rr(x, y, w, 26, 13);
    g.fillStyle = 'rgba(0,0,0,.4)';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#072a6a';
    g.stroke();
    this.rr(x + 2, y + 2, Math.max(1, (w - 4) * fill * eOut(seg(t, 1.3, 1.8))), 22, 11);
    g.fillStyle = fill >= 1 ? '#4fdc6a' : '#a98bff';
    g.fill();
    this.text(`조각 ${r.have} / ${r.cost}`, CX, y + 13, 16);
    g.restore();
    if (r.have >= r.cost) this.text('레벨업 할 수 있어요!', CX, PANEL + 190, 16, { color: '#4fdc6a', alpha: seg(t, 1.7, 1.9) });
  }
}

// ── 뽑기 탭의 뽑기 기계 화면 ──
const SW = 390, SH = 380;
/** 기계 화면 안에서 판을 놓는 세로 위치(판 테두리 위쪽이 5) */
const STAGE_DY = 5 - (FY0 - 10);

/**
 * 뽑기 탭 위쪽의 뽑기 기계 화면: 연출 첫 장면과 같은 판. 대표 캐릭터(입은 차림)가 아래 칸에 서 있고,
 * 가운데 칸에는 놓을 물풍선(착용한 꾸미기)이 흐리게 떠 있다. 테두리 전구가 돌고, 블록이 하나씩 반짝인다(캐릭터가 숨어 있다).
 * 화면에 보일 때만 움직이고, '동작 줄이기'면 멈춘 한 장만 그린다. 그림을 못 받으면 숨긴다
 */
export class SummonStage extends Painter {
  readonly el: HTMLElement;
  private art: BoardArt | null = null;
  private key = '';
  private raf = 0;
  private readonly start = performance.now();
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    super(el('canvas', { role: 'img', 'aria-label': '뽑기 기계: 물풍선이 터지면 블록에 숨은 캐릭터가 나와요' }));
    this.el = el('div', { class: 'sm-screen' }, this.canvas);
    new ResizeObserver(() => this.paint()).observe(this.el);
    document.addEventListener('visibilitychange', () => this.wake());
  }

  /** 대표 캐릭터와 차림(바뀌면 그림을 다시 받는다). 그린 뒤 화면에 보이면 움직인다 */
  set(lead: CharId | null, wear: CharWear | undefined): void {
    const key = `${lead ?? ''}|${wearKey(wear)}|${wear?.bomb ?? ''}`;
    if (key === this.key) { this.wake(); return; }
    this.key = key;
    loadBoardArt(lead, wear).then((art) => {
      if (this.key !== key) return;
      this.art = art;
      this.el.hidden = !art;
      this.paint();
      this.wake();
    }, () => { if (this.key === key) this.el.hidden = true; });
  }

  /** 화면에 다시 보일 때 부른다(보이지 않으면 저절로 멈춘다) */
  wake(): void {
    if (this.raf || this.still || !this.art || !this.visible()) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private visible(): boolean {
    return this.el.isConnected && !document.hidden && this.el.offsetParent !== null;
  }

  private readonly frame = (): void => {
    if (!this.visible()) { this.raf = 0; return; }
    this.raf = requestAnimationFrame(this.frame);
    this.paint();
  };

  private paint(): void {
    const art = this.art;
    const w = this.el.clientWidth;
    if (!art || !w) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(w * dpr), ch = Math.round(((w * SH) / SW) * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    const t = this.still ? 0.4 : (performance.now() - this.start) / 1000;
    const g = this.ctx;
    const k = cw / SW;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, SW, SH);
    g.translate(0, STAGE_DY);
    // 대표 캐릭터: 아래 칸에서 이쪽을 보고 서 있다가 가끔 만세
    const items: Item[] = [];
    const lead = art.lead;
    if (lead) {
      const cheer = !this.still && t % 6 > 5.1;
      const anim = lead.meta.animations[cheer ? 'hurrah' : 'idle_down'];
      const [lx, ly] = cellXY(3, 6);
      items.push({ y: 6.1, draw: () => this.char(lead, frameOf(anim, t * 1000, true), lx, ly + CELL / 2, TS) });
    }
    // 가운데 칸: 놓을 물풍선이 흐리게 떠 있다
    const [bx, by] = cellXY(3, 3);
    items.push({
      y: 3, draw: () => {
        const p = 0.5 + 0.5 * Math.sin(t * 3);
        g.save();
        g.setLineDash([5, 5]);
        g.lineDashOffset = -t * 12;
        g.strokeStyle = `rgba(255,255,255,${0.35 + 0.3 * p})`;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(bx, by, 21 + 2 * p, 0, TAU);
        g.stroke();
        g.restore();
        this.center(art.ball, frameOf(art.ball.meta.animations.idle, t * 1000, true), bx, by - 4 - 3 * Math.sin(t * 2.4), TS, 0.55 + 0.2 * p);
      },
    });
    this.board(art.tiles, () => 0, items);
    // 블록 하나씩 반짝(캐릭터가 숨어 있다)
    if (!this.still) {
      const step = 0.8, n = Math.floor(t / step);
      const b = BLOCKS[Math.floor(hash(n) * BLOCKS.length)];
      const [x, y] = cellXY(b.c, b.r);
      this.piece(art.fx, 'twinkle', (t - n * step) * 1000, x, y - 6, 0.5);
    }
    // 테두리 전구(오락실 기계처럼 돈다)
    const L = FX0 - 5, T = FY0 - 5, side = GRID * CELL + 10, count = 48;
    for (let i = 0; i < count; i++) {
      const d = (i / count) * side * 4;
      const s = Math.floor(d / side), u = d - s * side;
      const x = s === 0 ? L + u : s === 1 ? L + side : s === 2 ? L + side - u : L;
      const y = s === 0 ? T : s === 1 ? T + u : s === 2 ? T + side : T + side - u;
      const on = this.still ? i % 2 === 0 : (i + Math.floor(t * 8)) % 3 === 0;
      const col = i % 2 ? '#ff5aa8' : '#ffe45c';
      if (on) this.glow(x, y, 9, col, 0.6);
      g.fillStyle = on ? '#fffbe0' : '#5a3a1a';
      g.beginPath();
      g.arc(x, y, 2.6, 0, TAU);
      g.fill();
    }
  }
}
