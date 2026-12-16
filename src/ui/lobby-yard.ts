/**
 * 로비 '대전' 탭 위쪽의 마을 마당: 가진 캐릭터(팀 먼저, 최대 6명)가 붐힐마을 잔디밭을 걸어 다닌다.
 * 캐릭터는 저마다의 색(kit.json char_color)에 입힌 장식(꾸미기)을 입고, 누르면 만세한다(캐릭터 이름은 띄우지 않는다).
 * 팀 맨 앞(공격 자리, 판에서 내 말) 캐릭터 머리 위에는 내 닉네임이 늘 보인다.
 * 로비에서는 Phaser 를 받지 않으므로 canvas 2D 로 그린다. 에셋이 없으면 보이지 않는다.
 * 화면에 보일 때만 움직이고(탭을 옮기거나 판에 들어가면 멈춤), '동작 줄이기' 설정이면 걷지 않는다.
 */
import { sfx } from '../audio/sound.ts';
import type { CharId } from '../shared/data.ts';
import type { CharWear } from '../shared/deco.ts';
import { CELL, dressedChar, frameAt, loadAtlas, loadKit, rand, type Anim, type Atlas, type KitJson, type Sheet, type SpriteMeta } from './canvas-art.ts';
import { el } from './dom.ts';
import { wearKey } from './dress.ts';
import { hasArt } from './pics.ts';
import { FONT_STACK } from './font.ts';

const MAX_WALKERS = 6;
/** 마당 높이의 기본값(CSS px). 실제 높이는 .yard 의 CSS 높이를 따른다 */
const HEIGHT = 168;
/** 확대: 마당 가로가 이만큼(그림 px)쯤 보이게 키운다(1~2배, 0.25 단위) */
const VIEW_W = 220;
/** 뒤쪽 마을 줄의 바닥(발) 위치 */
const BACK = 52;
/** 걷는 속도(px/초) */
const SPEED = 44;
const CHEER_MS = 1700;
/** 발에서 머리 꼭대기까지(그림 px, 캐릭터마다 60~67). 닉네임 표는 그 위에 */
const HEAD_UP = 67;

type Dir = 'down' | 'up' | 'left' | 'right';
interface Walker {
  id: CharId;
  /** 입은 장식(wearKey). 바뀌면 그림을 다시 받는다 */
  look: string;
  sheet: Sheet;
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


export class LobbyYard {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement | null = null;
  private kit: KitJson | null = null;
  private map: Atlas | null = null;
  private walkers: Walker[] = [];
  /** 마당이 높을 때 세우는 마을 물건(큰 나무·우물·꽃). 캐릭터와 함께 발 위치 순서로 그린다 */
  private props: { name: string; x: number; y: number }[] = [];
  private want: CharId[] = [];
  private wear: Partial<Record<CharId, CharWear>> = {};
  /** 닉네임을 다는 캐릭터(팀 맨 앞)와 닉네임 */
  private lead: CharId | null = null;
  private nick = '';
  /** 마당 크기(그림 px)와 확대 배율. 화면 px = 그림 px × zoom */
  private W = 0;
  private H = HEIGHT;
  private zoom = 1;
  private cssW = 0;
  private cssH = 0;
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
  setChars(team: CharId[], owned: CharId[], nick: string, wear: Partial<Record<CharId, CharWear>> = {}): void {
    this.want = [...new Set([...team, ...owned])].slice(0, MAX_WALKERS);
    this.wear = wear;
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
      const [kit, map] = await Promise.all([loadKit(), loadAtlas('map')]);
      this.kit = kit;
      this.map = map;
    } catch {
      return; // 예전 에셋(지형 없음) 등: 마당을 보이지 않는다
    }
    this.el.hidden = false;
    this.resize();
    this.sync();
  }

  private sync(): void {
    if (!this.kit) return;
    this.walkers = this.walkers.filter((w) => this.want.includes(w.id));
    for (const id of this.want) {
      const look = wearKey(this.wear[id]);
      if (this.walkers.some((w) => w.id === id && w.look === look)) continue;
      void dressedChar(id, this.wear[id]).then((art) => {
        if (!art || !this.want.includes(id) || wearKey(this.wear[id]) !== look) return;
        const old = this.walkers.find((w) => w.id === id);
        if (old) {
          // 장식만 바뀌었다: 서 있던 곳 그대로 그림만 바꾼다
          Object.assign(old, { look, sheet: art.sheet, meta: art.meta });
          this.draw();
          return;
        }
        const [x, y] = this.spot();
        this.walkers.push({ id, look, sheet: art.sheet, meta: art.meta, x, y, dir: 'down', tx: x, ty: y, moving: false, wait: rand(200, 1600), t: rand(0, 1000), cheer: 0 });
        this.wake();
      });
    }
  }

  /** 걸을 수 있는 곳(맨 위에 서도 머리 위 닉네임이 마당 안에 들어온다) */
  private bounds() {
    return { x0: 18, x1: Math.max(40, this.W - 18), y0: BACK + 46, y1: Math.max(BACK + 50, this.H - (this.H >= 200 ? 40 : 8)) };
  }

  /** 빈 곳(다른 캐릭터와 겹치지 않게, 몇 번 해 보고 안 되면 아무 데나) */
  private spot(): [number, number] {
    const b = this.bounds();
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
    const cssW = Math.round(this.el.clientWidth);
    const cssH = Math.round(this.el.clientHeight) || HEIGHT;
    if (!cssW || !this.map) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (cssW === this.cssW && cssH === this.cssH && dpr === this.dpr && this.bg) return;
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    // 넓은 마당은 확대해 캐릭터를 크게(높이가 낮으면 덜 키운다)
    this.zoom = Math.max(1, Math.min(2, Math.round(Math.min(cssW / VIEW_W, cssH / HEIGHT) * 4) / 4));
    this.W = cssW / this.zoom;
    this.H = cssH / this.zoom;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    const { W: w, H: h } = this;
    this.props = h >= 200 ? [
      { name: 'bigtree', x: -62, y: h + 14 },
      { name: 'well', x: Math.round(w - 70), y: Math.round(h * 0.6) },
    ] : [];
    this.bg = this.drawBackground();
    const b = this.bounds();
    for (const w of this.walkers) {
      w.x = Math.min(b.x1, Math.max(b.x0, w.x));
      w.tx = Math.min(b.x1, Math.max(b.x0, w.tx));
      w.y = Math.min(b.y1, Math.max(b.y0, w.y));
      w.ty = Math.min(b.y1, Math.max(b.y0, w.ty));
    }
    this.draw();
    this.wake();
  }

  /** 잔디밭과 뒤쪽 마을 줄(붐힐마을 지형 그림) */
  private drawBackground(): HTMLCanvasElement {
    const { W, H } = this;
    const k = this.dpr * this.zoom;
    const { img, frames } = this.map!;
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.setTransform(k, 0, 0, k, 0, 0);
    const piece = (name: string, x: number, bottom: number) => {
      const f = frames[`${name}:0`]?.frame;
      if (f) g.drawImage(img, f.x, f.y, f.w, f.h, x, bottom - f.h, f.w, f.h);
    };
    // 바닥: 마당은 잔디 두 가지를 바둑판처럼, 집 앞은 나무 길, 집 뒤는 꽃밭
    for (let y = BACK + CELL, r = 0; y < H + CELL; y += CELL, r++) {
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
    // 높은 마당: 아래쪽에 울타리 덤불과 꽃
    if (H >= 200) {
      const FRONT = ['hedge', 'flower_red', 'hedge2', 'flower_yellow', 'hedge', 'herb', 'hedge2'];
      for (let i = 0; i < n; i++) piece(FRONT[i % FRONT.length], off + i * CELL, H + 10);
    }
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
    const b = this.bounds();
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
    const { ctx } = this;
    const k = this.dpr * this.zoom;
    if (!this.bg) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg, 0, 0);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const list = [...this.walkers].sort((a, b) => a.y - b.y);
    const { img, frames } = this.map!;
    const prop = (pr: { name: string; x: number; y: number }) => {
      const f = frames[`${pr.name}:0`]?.frame;
      if (f) ctx.drawImage(img, f.x, f.y, f.w, f.h, pr.x, pr.y - f.h, f.w, f.h);
    };
    for (const w of list) {
      // 그림자는 발바닥 높이에(원본 그림은 발바닥이 칸 바닥보다 조금 위다). 만세로 뛰면 작아진다
      const up = w.cheer > 0 ? Math.abs(Math.sin(((CHEER_MS - w.cheer) / 260) * Math.PI)) : 0;
      ctx.fillStyle = 'rgba(20, 40, 20, 0.3)';
      ctx.beginPath();
      ctx.ellipse(w.x, w.y - (w.meta.sole ?? 6) + 1, 15 - up * 3, 5 - up, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const props = [...this.props].sort((a, b) => a.y - b.y);
    let next = 0;
    for (const w of list) {
      while (next < props.length && props[next].y <= w.y) prop(props[next++]);
      const m = w.meta;
      const a = w.cheer > 0 ? this.cheerAnim(m) : m.animations[`${w.moving ? 'walk' : 'idle'}_${w.dir}`];
      const f = a ? frameAt(a, w.t) : 0;
      const hop = this.hop(w);
      // 키트 그림: 칸 왼쪽 위에서 offset 만큼. 발은 칸 아래쪽 가운데
      const dx = Math.round(w.x - CELL / 2 + m.offset.x);
      const dy = Math.round(w.y - CELL + m.offset.y + hop);
      ctx.drawImage(w.sheet, (f % m.columns) * m.frame_w, Math.floor(f / m.columns) * m.frame_h, m.frame_w, m.frame_h, dx, dy, m.frame_w, m.frame_h);
    }
    while (next < props.length) prop(props[next++]);
    for (const w of list) if (w.id === this.lead && this.nick) this.tag(w);
  }

  /** 만세할 때 깡충 뛰는 높이(위로 음수) */
  private hop(w: Walker): number {
    return w.cheer > 0 ? -Math.abs(Math.sin(((CHEER_MS - w.cheer) / 260) * Math.PI)) * 6 : 0;
  }

  /** 내 닉네임(팀 맨 앞 캐릭터 머리 위, 늘 보인다). 확대와 상관없이 화면 px 로 그린다. 마당 밖으로 나가지 않게 가로 위치를 당긴다 */
  private tag(w: Walker): void {
    const { ctx, zoom } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.font = `14px ${FONT_STACK}`;
    const h = 24;
    const bw = ctx.measureText(this.nick).width + 18;
    const x = Math.min(this.cssW - bw / 2 - 4, Math.max(bw / 2 + 4, w.x * zoom));
    const y = Math.max(h / 2 + 2, (w.y - HEAD_UP + this.hop(w)) * zoom - h / 2 - 4);
    ctx.fillStyle = 'rgba(14, 20, 36, 0.8)';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x - bw / 2, y - h / 2, bw, h, h / 2);
    else ctx.rect(x - bw / 2, y - h / 2, bw, h);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 225, 77, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffe14d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.nick, x, y + 0.5);
  }

  /** 만세(첫 프레임은 원본에서 2초 가까이 멈춰 있어 빼고 되풀이) */
  private cheerAnim(m: SpriteMeta): Anim | undefined {
    const h = m.animations.hurrah;
    return h && { frames: h.frames.slice(1), frame_ms: h.frame_ms.slice(1), loop: true };
  }

  private tap(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * this.W;
    const py = ((e.clientY - r.top) / r.height) * this.H;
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
