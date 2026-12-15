/**
 * 로비 '대전' 탭 위쪽의 마을 마당: 가진 캐릭터(팀 먼저, 최대 6명)가 붐힐마을 잔디밭을 걸어 다닌다.
 * 캐릭터는 저마다의 색(kit.json char_color)이고, 누르면 만세하며 캐릭터 이름이 뜬다.
 * 팀 맨 앞(공격 자리, 판에서 내 말) 캐릭터 머리 위에는 내 닉네임이 늘 보인다.
 * 로비에서는 Phaser 를 받지 않으므로 canvas 2D 로 그린다. 에셋이 없으면 보이지 않는다.
 * 화면에 보일 때만 움직이고(탭을 옮기거나 판에 들어가면 멈춤), '동작 줄이기' 설정이면 걷지 않는다.
 */
import { sfx } from '../audio/sound.ts';
import { ART_BASE } from '../config.ts';
import { CHARACTERS, type CharId } from '../shared/data.ts';
import { el } from './dom.ts';
import { hasArt } from './pics.ts';
import { recolor } from './recolor.ts';

const CELL = 40;
const MAX_WALKERS = 6;
/** 마당 높이(CSS px). 그림 1px = CSS 1px 로 그린다 */
const HEIGHT = 168;
/** 뒤쪽 마을 줄의 바닥(발) 위치 */
const BACK = 52;
/** 걷는 속도(px/초) */
const SPEED = 44;
const CHEER_MS = 1700;
/** 발에서 닉네임 표 가운데까지(캐릭터 머리 꼭대기는 발에서 60~67px 위) */
const TAG_UP = 78;
/** 닉네임 표와 그 위 이름 풍선이 들어갈 자리를 남기려고, 팀 맨 앞 캐릭터는 이만큼 더 아래에서 걷는다 */
const LEAD_DOWN = 24;
interface Anim { frames: number[]; frame_ms: number[]; loop: boolean }
interface SpriteMeta {
  file: string;
  team?: string;
  frame_w: number;
  frame_h: number;
  columns: number;
  offset: { x: number; y: number };
  animations: Record<string, Anim>;
  /** 서 있을 때 발바닥이 칸 아래쪽보다 몇 px 위에 있는지(예전 에셋은 없음: 6) */
  sole?: number;
}
interface KitJson { characters: Record<string, SpriteMeta>; char_color?: Record<string, number[] | null> }
interface Rect { x: number; y: number; w: number; h: number }
interface MapJson { frames: Record<string, { frame: Rect }> }

type Dir = 'down' | 'up' | 'left' | 'right';
interface Walker {
  id: CharId;
  sheet: HTMLImageElement | HTMLCanvasElement;
  meta: SpriteMeta;
  /** 발 위치(마당 좌표, CSS px) */
  x: number;
  y: number;
  dir: Dir;
  /** 가는 곳(걷는 중일 때) */
  tx: number;
  ty: number;
  moving: boolean;
  /** 다음 걸음까지 쉬는 시간(ms) */
  wait: number;
  /** 지금 동작이 시작된 뒤 지난 시간(ms) */
  t: number;
  cheer: number;
}

/** 뒤쪽 마을 줄(왼쪽부터 40px 칸마다, 끝나면 되풀이) */
const BACK_ROW = ['tree', 'house_red', 'flower_yellow', 'house_blue', 'herb', 'tree', 'house_yellow', 'mushroom_red', 'tree', 'house_blue', 'flower_red', 'house_red', 'stump', 'tree'];

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(src));
  img.src = src;
});
const fetchJson = async <T>(src: string): Promise<T> => {
  const res = await fetch(src);
  if (!res.ok) throw new Error(src);
  return res.json() as Promise<T>;
};
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** 애니메이션에서 t(ms) 때의 프레임 번호 */
function frameAt(a: Anim, t: number): number {
  const total = a.frame_ms.reduce((s, m) => s + m, 0) || 1;
  let left = a.loop ? t % total : Math.min(t, total - 1);
  for (let i = 0; i < a.frames.length; i++) {
    left -= a.frame_ms[i] ?? 100;
    if (left < 0) return a.frames[i];
  }
  return a.frames[a.frames.length - 1];
}

export class LobbyYard {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement | null = null;
  private kit: KitJson | null = null;
  private map: { img: HTMLImageElement; frames: MapJson['frames'] } | null = null;
  private readonly sheets = new Map<CharId, Promise<HTMLImageElement | HTMLCanvasElement | null>>();
  private walkers: Walker[] = [];
  private want: CharId[] = [];
  /** 닉네임을 다는 캐릭터(팀 맨 앞)와 닉네임 */
  private lead: CharId | null = null;
  private nick = '';
  private W = 0;
  private dpr = 1;
  private raf = 0;
  private last = 0;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    this.canvas = el('canvas', { 'aria-label': '마을 마당: 내 캐릭터들이 걸어 다닙니다. 누르면 만세!' });
    this.ctx = this.canvas.getContext('2d')!;
    this.el = el('section', { class: 'yard', hidden: '' }, this.canvas);
    this.canvas.addEventListener('pointerdown', (e) => this.tap(e));
    new ResizeObserver(() => this.resize()).observe(this.el);
    document.addEventListener('visibilitychange', () => this.wake());
    if (hasArt()) void this.load();
  }

  /** 마당에 나올 캐릭터: 팀 먼저, 그다음 가진 캐릭터. 팀 맨 앞 캐릭터 머리 위에 닉네임 */
  setChars(team: CharId[], owned: CharId[], nick: string): void {
    this.want = [...new Set([...team, ...owned])].slice(0, MAX_WALKERS);
    this.lead = team[0] ?? null;
    this.nick = nick;
    this.sync();
    this.draw();
  }

  /** 화면에 다시 보일 때 부른다(보이지 않으면 저절로 멈춘다) */
  wake(): void {
    if (this.raf || !this.bg || !this.visible()) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private visible(): boolean {
    return this.el.isConnected && !document.hidden && this.el.offsetParent !== null;
  }

  private async load(): Promise<void> {
    try {
      const [kit, map, img] = await Promise.all([
        fetchJson<KitJson>(ART_BASE + 'kit.json'), fetchJson<MapJson>(ART_BASE + 'map.json'), loadImage(ART_BASE + 'map.png'),
      ]);
      this.kit = kit;
      this.map = { img, frames: map.frames };
    } catch {
      return; // 예전 에셋(지형 없음) 등: 마당을 보이지 않는다
    }
    this.el.hidden = false;
    this.resize();
    this.sync();
  }

  /** 캐릭터 그림(저마다의 색으로 칠한 것). 처음 한 번 받는다 */
  private sheet(id: CharId): Promise<HTMLImageElement | HTMLCanvasElement | null> {
    let p = this.sheets.get(id);
    if (!p) {
      const meta = this.kit!.characters[id];
      const tint = this.kit!.char_color?.[id];
      p = (async () => {
        if (!meta) return null;
        const img = await loadImage(ART_BASE + 'kit/' + meta.file);
        if (!tint || !meta.team) return img;
        try {
          return recolor(img, await loadImage(ART_BASE + 'kit/' + meta.team), tint);
        } catch {
          return img;
        }
      })().catch(() => null);
      this.sheets.set(id, p);
    }
    return p;
  }

  private sync(): void {
    if (!this.kit) return;
    this.walkers = this.walkers.filter((w) => this.want.includes(w.id));
    // 팀 맨 앞이 바뀌면 그 캐릭터가 걷는 곳도 바뀐다
    for (const w of this.walkers) {
      const b = this.bounds(w.id);
      w.y = Math.max(b.y0, w.y);
      w.ty = Math.max(b.y0, w.ty);
    }
    for (const id of this.want) {
      if (this.walkers.some((w) => w.id === id)) continue;
      void this.sheet(id).then((sheet) => {
        if (!sheet || !this.want.includes(id) || this.walkers.some((w) => w.id === id)) return;
        const meta = this.kit!.characters[id];
        const [x, y] = this.spot(id);
        this.walkers.push({ id, sheet, meta, x, y, dir: 'down', tx: x, ty: y, moving: false, wait: rand(200, 1600), t: rand(0, 1000), cheer: 0 });
        this.wake();
      });
    }
  }

  /** 걸을 수 있는 곳(팀 맨 앞 캐릭터는 머리 위 닉네임 자리만큼 아래쪽) */
  private bounds(id?: CharId) {
    return { x0: 18, x1: Math.max(40, this.W - 18), y0: BACK + 46 + (id && id === this.lead ? LEAD_DOWN : 0), y1: HEIGHT - 8 };
  }

  /** 빈 곳(다른 캐릭터와 겹치지 않게, 몇 번 해 보고 안 되면 아무 데나) */
  private spot(id: CharId): [number, number] {
    const b = this.bounds(id);
    for (let i = 0; ; i++) {
      const x = rand(b.x0, b.x1);
      const y = rand(b.y0, b.y1);
      if (i >= 12 || !this.crowded(null, x, y)) return [x, y];
    }
  }

  /** (x, y)에 서면 다른 캐릭터(서 있는 곳이나 가는 곳)와 겹치는지 */
  private crowded(self: Walker | null, x: number, y: number): boolean {
    return this.walkers.some((o) => o !== self && [[o.x, o.y], [o.tx, o.ty]].some(([ox, oy]) => Math.abs(ox - x) < 34 && Math.abs(oy - y) < 22));
  }

  private resize(): void {
    const W = Math.round(this.el.clientWidth);
    if (!W || !this.map) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (W === this.W && dpr === this.dpr && this.bg) return;
    this.W = W;
    this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(HEIGHT * dpr);
    this.bg = this.drawBackground();
    const b = this.bounds();
    for (const w of this.walkers) {
      w.x = Math.min(b.x1, Math.max(b.x0, w.x));
      w.tx = Math.min(b.x1, Math.max(b.x0, w.tx));
    }
    this.draw();
    this.wake();
  }

  /** 잔디밭과 뒤쪽 마을 줄(붐힐마을 지형 그림) */
  private drawBackground(): HTMLCanvasElement {
    const { W, dpr } = this;
    const { img, frames } = this.map!;
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const piece = (name: string, x: number, bottom: number) => {
      const f = frames[`${name}:0`]?.frame;
      if (f) g.drawImage(img, f.x, f.y, f.w, f.h, x, bottom - f.h, f.w, f.h);
    };
    // 바닥: 마당은 잔디 두 가지를 바둑판처럼, 집 앞은 나무 길, 집 뒤는 꽃밭
    for (let y = BACK + CELL, r = 0; y < HEIGHT + CELL; y += CELL, r++) {
      for (let x = 0, k = 0; x < W; x += CELL, k++) piece((r + k) % 2 ? 'grass1' : 'grass0', x, y + CELL);
    }
    for (let x = 0, k = 0; x < W; x += CELL, k++) {
      piece('plank_h', x, BACK + CELL);
      piece(k % 2 ? 'meadow1' : 'meadow0', x, BACK);
      piece(k % 2 ? 'meadow0' : 'meadow1', x, BACK - CELL);
    }
    // 뒤쪽 마을 줄
    const n = Math.ceil(W / CELL);
    const off = Math.round((W - n * CELL) / 2);
    for (let i = 0; i < n; i++) piece(BACK_ROW[i % BACK_ROW.length], off + i * CELL, BACK);
    return c;
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (!this.visible()) return; // 다시 보이면 wake()
    const dt = Math.min(50, now - this.last);
    this.last = now;
    for (const w of this.walkers) this.step(w, dt);
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private step(w: Walker, dt: number): void {
    w.t += dt;
    if (w.cheer > 0) {
      w.cheer -= dt;
      if (w.cheer <= 0) w.t = 0;
      return;
    }
    if (w.moving) {
      const dx = w.tx - w.x;
      const dy = w.ty - w.y;
      const d = Math.abs(dx) + Math.abs(dy);
      const s = (SPEED * dt) / 1000;
      if (d <= s) {
        w.x = w.tx;
        w.y = w.ty;
        w.moving = false;
        w.wait = rand(700, 2800);
        if (Math.random() < 0.35) w.dir = 'down';
        w.t = 0;
      } else {
        w.x += Math.sign(dx) * Math.min(Math.abs(dx), s);
        w.y += Math.sign(dy) * Math.min(Math.abs(dy), s);
      }
      return;
    }
    w.wait -= dt;
    if (w.wait > 0 || this.still) return;
    // 크레이지아케이드처럼 가로나 세로 한 방향으로만 걷는다
    const b = this.bounds(w.id);
    const across = Math.random() < 0.6;
    const len = rand(40, 150) * (Math.random() < 0.5 ? -1 : 1);
    const tx = across ? Math.min(b.x1, Math.max(b.x0, w.x + len)) : w.x;
    const ty = across ? w.y : Math.min(b.y1, Math.max(b.y0, w.y + len * 0.5));
    if (Math.abs(tx - w.x) + Math.abs(ty - w.y) < 12 || this.crowded(w, tx, ty)) { w.wait = 200; return; }
    w.tx = tx;
    w.ty = ty;
    w.dir = across ? (tx > w.x ? 'right' : 'left') : ty > w.y ? 'down' : 'up';
    w.moving = true;
    w.t = 0;
  }

  private draw(): void {
    const { ctx, dpr } = this;
    if (!this.bg) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const list = [...this.walkers].sort((a, b) => a.y - b.y);
    for (const w of list) {
      // 그림자는 발바닥 높이에(원본 그림은 발바닥이 칸 바닥보다 조금 위다). 만세로 뛰면 작아진다
      const up = w.cheer > 0 ? Math.abs(Math.sin(((CHEER_MS - w.cheer) / 260) * Math.PI)) : 0;
      ctx.fillStyle = 'rgba(20, 40, 20, 0.3)';
      ctx.beginPath();
      ctx.ellipse(w.x, w.y - (w.meta.sole ?? 6) + 1, 15 - up * 3, 5 - up, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const w of list) {
      const m = w.meta;
      const a = w.cheer > 0 ? this.cheerAnim(m) : m.animations[`${w.moving ? 'walk' : 'idle'}_${w.dir}`];
      const f = a ? frameAt(a, w.t) : 0;
      const hop = this.hop(w);
      // 키트 그림: 칸 왼쪽 위에서 offset 만큼. 발은 칸 아래쪽 가운데
      const dx = Math.round(w.x - CELL / 2 + m.offset.x);
      const dy = Math.round(w.y - CELL + m.offset.y + hop);
      ctx.drawImage(w.sheet, (f % m.columns) * m.frame_w, Math.floor(f / m.columns) * m.frame_h, m.frame_w, m.frame_h, dx, dy, m.frame_w, m.frame_h);
    }
    for (const w of list) if (w.id === this.lead && this.nick) this.tag(w);
    for (const w of list) if (w.cheer > 0) this.bubble(w);
  }

  /** 만세할 때 깡충 뛰는 높이(위로 음수) */
  private hop(w: Walker): number {
    return w.cheer > 0 ? -Math.abs(Math.sin(((CHEER_MS - w.cheer) / 260) * Math.PI)) * 6 : 0;
  }

  /** 둥근 이름표: 가운데 (x, y), 글자 크기 size. 화면 밖으로 나가지 않게 x 를 당긴다 */
  private pill(text: string, x: number, y: number, size: number, color: string, bg: string, border?: string): void {
    const { ctx } = this;
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    const h = size + 9;
    const bw = ctx.measureText(text).width + 14;
    const cx = Math.min(this.W - bw / 2 - 4, Math.max(bw / 2 + 4, x));
    ctx.fillStyle = bg;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(cx - bw / 2, y - h / 2, bw, h, h / 2);
    else ctx.rect(cx - bw / 2, y - h / 2, bw, h);
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, y + 0.5);
  }

  /** 내 닉네임(팀 맨 앞 캐릭터 머리 위, 늘 보인다) */
  private tag(w: Walker): void {
    this.pill(this.nick, w.x, w.y - TAG_UP + this.hop(w), 11, '#ffe14d', 'rgba(14, 20, 36, 0.8)', 'rgba(255, 225, 77, 0.55)');
  }

  /** 만세(첫 프레임은 원본에서 2초 가까이 멈춰 있어 빼고 되풀이) */
  private cheerAnim(m: SpriteMeta): Anim | undefined {
    const h = m.animations.hurrah;
    return h && { frames: h.frames.slice(1), frame_ms: h.frame_ms.slice(1), loop: true };
  }

  /** 누른 캐릭터의 이름 풍선(닉네임이 달린 캐릭터는 닉네임 위에) */
  private bubble(w: Walker): void {
    const up = w.id === this.lead && this.nick ? TAG_UP + 23 : TAG_UP;
    this.ctx.globalAlpha = Math.min(1, w.cheer / 250);
    this.pill(CHARACTERS[w.id].name, w.x, Math.max(12, w.y - up + this.hop(w)), 12, '#ffffff', 'rgba(14, 20, 36, 0.85)');
    this.ctx.globalAlpha = 1;
  }

  private tap(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * this.W;
    const py = ((e.clientY - r.top) / r.height) * HEIGHT;
    // 앞(아래)에 선 캐릭터부터
    const hit = [...this.walkers].sort((a, b) => b.y - a.y).find((w) => Math.abs(px - w.x) < 20 && py < w.y + 4 && py > w.y - 64);
    if (!hit) return;
    hit.cheer = CHEER_MS;
    hit.moving = false;
    hit.dir = 'down';
    hit.wait = rand(400, 1200);
    hit.t = 0;
    sfx('star');
    this.wake();
  }
}
