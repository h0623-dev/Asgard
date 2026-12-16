/**
 * 시작 화면(NEXON REPLAY BI 다음, 랩 트랙 필수 표기 포함).
 * - 배경: 붐힐마을 광장을 지형 아틀라스로 그린다(위쪽 집·나무 줄과 나무 길, 가운데 분수와 큰 나무, 아래쪽 바다와 배).
 *   캐릭터 10명이 저마다의 색으로 줄지어 서서 차례로 만세하고, 게임 이름 둘레에 반짝이가 터진다.
 *   게임 이름 양옆에는 붐힐 주사위 두 개가 번갈아 구른다
 * - 그림 불러오기 막대: 로비·판에서 쓸 그림을 미리 받는다(canvas-art preloadArt). BI 를 보여 주는 동안 시작하고,
 *   막대는 실제 진행만큼 차되 너무 빨리 끝나 보이지 않게 천천히 채운다. 다 차면 '화면을 터치하여 시작'
 * - 아래쪽: 콘텐츠 고유번호와 출처 문구(필수 표기)
 * - 에셋이 없으면 그림 없이 같은 화면. '동작 줄이기' 설정이면 그림이 움직이지 않는다
 * Phaser 없이 canvas 2D 로 그린다.
 */
import { CONTENT_ID_LABEL, GAME_TITLE, SOURCE_NOTICE_KO } from '../config.ts';
import type { CharId } from '../shared/data.ts';
import {
  CELL, charSheet, effectSheet, frameAt, loadAtlas, loadKit, pieceFrame, preloadArt, rand,
  type Anim, type Atlas, type Sheet, type SpriteMeta,
} from './canvas-art.ts';
import { DIE_CYCLE, DIE_REST, DIE_ROLL, dieSrc, preloadDice } from './dice.ts';
import { el } from './dom.ts';

/** 막대를 다 채우는 데 드는 가장 짧은 시간(ms) */
const MIN_FILL_MS = 900;
/** 만세 물결 한 바퀴(ms)와 한 사람의 만세 길이, 옆 사람까지 늦춤 */
const WAVE_MS = 5600;
const CHEER_MS = 1500;
const WAVE_STEP = 150;

/** 좁은 화면: 뒤 4명, 앞 6명(가운데에 다오·배찌). 넓은 화면은 한 줄 */
const BACK_LINE: CharId[] = ['kephi', 'mos', 'sue', 'lodumani'];
const FRONT_LINE: CharId[] = ['uni', 'dizni', 'dao', 'bazzi', 'marid', 'ethi'];
const ONE_LINE: CharId[] = ['kephi', 'mos', 'uni', 'dizni', 'dao', 'bazzi', 'marid', 'ethi', 'sue', 'lodumani'];
/** 위쪽 마을 줄(40 칸마다) */
const TOP_ROW = ['tree', 'house_red', 'flower_yellow', 'house_blue', 'herb', 'tree', 'house_yellow', 'mushroom_red', 'tree', 'house_blue', 'flower_red', 'house_red', 'stump', 'tree'];
/** 광장 양옆 소품(큰 나무 바깥쪽, 넓은 화면에서 보임) */
const SIDE_PROPS = ['house_yellow', 'tree', 'flower_red', 'house_blue', 'mushroom_blue', 'tree', 'house_red', 'flower_yellow', 'herb', 'tree'];

interface Actor { id: CharId; sheet: Sheet; meta: SpriteMeta; x: number; y: number; k: number }
interface Prop { name: string; x: number; y: number }
interface Puff { name: string; x: number; y: number; scale: number; born: number }

class TitleScene {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private map: Atlas | null = null;
  private fx: Atlas | null = null;
  private balloon: { sheet: Sheet; meta: SpriteMeta } | null = null;
  private sheets = new Map<CharId, { sheet: Sheet; meta: SpriteMeta }>();
  private actors: Actor[] = [];
  /** 움직이는 지형(분수·배·풍차)과 물풍선: 그릴 때마다 */
  private live: Prop[] = [];
  private balloons: { x: number; y: number }[] = [];
  private puffs: Puff[] = [];
  private nextPuff = 0;
  private bg: HTMLCanvasElement | null = null;
  private W = 0;
  private H = 0;
  private dpr = 1;
  /** 그림 1px 이 CSS 몇 px 인지(화면 높이에 맞춘다) */
  private S = 1;
  private raf = 0;
  private t0 = 0;
  private ready = false;
  private observer: ResizeObserver | null = null;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    this.canvas = el('canvas', { class: 'title-canvas', 'aria-hidden': 'true' });
    this.ctx = this.canvas.getContext('2d')!;
  }

  /** 미리 받아 둔 그림을 꺼낸다. 지형이 없는 예전 에셋이면 false(그림 없이) */
  async load(): Promise<boolean> {
    try {
      const [kit, map] = await Promise.all([loadKit(), loadAtlas('map')]);
      this.map = map;
      this.fx = await loadAtlas('fx').catch(() => null);
      const ids = [...ONE_LINE];
      const sheets = await Promise.all(ids.map((id) => charSheet(id)));
      ids.forEach((id, i) => {
        const sheet = sheets[i];
        const meta = kit.characters[id];
        if (sheet && meta) this.sheets.set(id, { sheet, meta });
      });
      const b = await effectSheet('balloon');
      const bm = kit.effects?.balloon;
      if (b && bm) this.balloon = { sheet: b, meta: bm };
      this.ready = this.sheets.size > 0;
      return this.ready;
    } catch {
      return false;
    }
  }

  start(): void {
    if (!this.ready || this.raf) return;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.canvas);
    this.resize();
    this.t0 = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.observer?.disconnect();
    this.observer = null;
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (!this.canvas.isConnected) return;
    this.draw(this.still ? 0 : now - this.t0);
    if (!this.still) this.raf = requestAnimationFrame(this.frame);
  };

  private resize(): void {
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (W === this.W && H === this.H && dpr === this.dpr && this.bg) return;
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    this.S = Math.min(2.6, Math.max(1.2, Math.min(W / 260, H / 480)));
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    this.layout();
    if (this.still) this.draw(0);
  }

  /** 그림 좌표(1 = 원본 그림 1px)로 본 화면 크기 */
  private get Wu(): number { return this.W / this.S; }
  private get Hu(): number { return this.H / this.S; }

  private layout(): void {
    const { Wu, Hu } = this;
    const cx = Wu / 2;
    // 캐릭터 줄
    this.actors = [];
    const put = (id: CharId, x: number, y: number) => {
      const s = this.sheets.get(id);
      if (s) this.actors.push({ id, sheet: s.sheet, meta: s.meta, x, y, k: 0 });
    };
    let rowY: number;
    let ballX: number;
    if (Wu >= ONE_LINE.length * 46 + 60) {
      const sp = 48;
      rowY = Hu * 0.75;
      ONE_LINE.forEach((id, i) => put(id, cx + (i - (ONE_LINE.length - 1) / 2) * sp, rowY));
      ballX = (ONE_LINE.length / 2 + 0.6) * sp;
      this.balloons = [{ x: cx - ballX, y: rowY }, { x: cx + ballX, y: rowY }];
    } else {
      const sp = Math.min(50, (Wu - 34) / (FRONT_LINE.length - 1));
      rowY = Hu * 0.705;
      const front = rowY + 36;
      BACK_LINE.forEach((id, i) => put(id, cx + (i - (BACK_LINE.length - 1) / 2) * sp, rowY));
      FRONT_LINE.forEach((id, i) => put(id, cx + (i - (FRONT_LINE.length - 1) / 2) * sp, front));
      this.balloons = [];
    }
    // 왼쪽부터 차례로 만세(물결)
    [...this.actors].sort((a, b) => a.x - b.x).forEach((a, i) => { a.k = i; });

    // 광장: 분수(뒤 줄 뒤) 양옆 큰 나무, 더 바깥은 집·나무
    const fy = rowY - 26;
    const roadTop = 100;
    this.live = [{ name: 'fountain', x: cx, y: fy }];
    // 좁은 화면: 분수 양옆에 물풍선
    if (!this.balloons.length) this.balloons = [{ x: cx - 96, y: fy + 8 }, { x: cx + 96, y: fy + 8 }];
    const props: Prop[] = [
      { name: 'bigtree', x: cx - 128, y: fy - 6 },
      { name: 'roundtree', x: cx + 128, y: fy - 6 },
    ];
    for (let i = 0, x = cx + 196; x < Wu + 40; i++, x += 46) props.push({ name: SIDE_PROPS[i % SIDE_PROPS.length], x, y: fy - 10 - (i % 2) * 14 });
    for (let i = 0, x = cx - 196; x > -40; i++, x -= 46) props.push({ name: SIDE_PROPS[(i + 5) % SIDE_PROPS.length], x, y: fy - 10 - (i % 2) * 14 });
    // 길 양옆 꽃밭(게임 이름과 분수 사이)
    const midA = roadTop + (fy - 132 - roadTop) * 0.55;
    const beds: [string, number, number][] = [
      ['flower_yellow', -54, 0], ['flower_red', -96, 18], ['mushroom_red', -70, 46], ['herb', -112, 60],
      ['flower_red', 54, 6], ['flower_yellow', 96, 22], ['mushroom_blue', 72, 50], ['herb', 114, 64],
    ];
    for (const [name, dx, dy] of beds) props.push({ name, x: cx + dx, y: midA + dy });
    if (Wu > 560) this.live.push({ name: 'windmill', x: cx - Math.min(Wu * 0.36, 330), y: fy - 40 });
    // 바다와 배
    const seaTop = Math.max(front0(this.actors) + 22, Hu * 0.86);
    this.live.push({ name: 'ship_blue', x: Math.max(52, Wu * 0.17), y: seaTop + 74 }, { name: 'ship_red', x: Math.min(Wu - 52, Wu * 0.83), y: seaTop + 80 });
    this.bg = this.drawBackground(roadTop, fy, seaTop, props);
  }

  /** 움직이지 않는 것(바닥, 집·나무 줄, 길, 소품)을 한 번 그려 둔다 */
  private drawBackground(roadTop: number, fy: number, seaTop: number, props: Prop[]): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    const { Wu, Hu } = this;
    const cols = Math.ceil(Wu / CELL) + 1;
    const off = (Wu - cols * CELL) / 2;
    const tile = (name: string, x: number, top: number) => this.blit(g, this.map!, name, 0, x, top + CELL, false);
    // 바닥: 마을 뒤 꽃밭, 나무 길, 잔디 바둑판
    for (let i = 0; i < cols; i++) {
      const x = off + i * CELL;
      tile(i % 2 ? 'meadow1' : 'meadow0', x, 20);
      tile(i % 2 ? 'meadow0' : 'meadow1', x, -20);
      tile('plank_h', x, 60);
      for (let y = roadTop, r = 0; y < seaTop; y += CELL, r++) tile((r + i) % 2 ? 'grass1' : 'grass0', x, y);
    }
    // 분수까지 이어지는 길
    const roadX = Wu / 2 - CELL / 2;
    for (let y = roadTop; y < fy - 60; y += CELL) tile('road_v', roadX, y);
    // 바다
    for (let i = 0; i < cols; i++) {
      const x = off + i * CELL;
      tile('sea_edge', x, seaTop);
      for (let y = seaTop + CELL; y < Hu + CELL; y += CELL) tile('sea', x, y);
    }
    // 위쪽 마을 줄(바닥 60)과 광장 소품
    for (let i = 0; i < cols; i++) this.blit(g, this.map!, TOP_ROW[i % TOP_ROW.length], 0, off + i * CELL, 60, false);
    for (const p of props.sort((a, b) => a.y - b.y)) this.blit(g, this.map!, p.name, 0, p.x, p.y, true);
    return c;
  }

  /**
   * 아틀라스 조각을 그린다. x 는 centered 면 가운데, 아니면 왼쪽. y 는 바닥.
   * 기기 픽셀에 맞춰 반올림해서 칸 사이에 틈이 생기지 않게 한다
   */
  private blit(g: CanvasRenderingContext2D, atlas: Atlas, name: string, t: number, x: number, bottom: number, centered: boolean): void {
    const f = pieceFrame(atlas, name, t)?.frame;
    if (!f) return;
    const k = this.S * this.dpr;
    const left = centered ? x - f.w / 2 : x;
    const x0 = Math.round(left * k);
    const y0 = Math.round((bottom - f.h) * k);
    g.drawImage(atlas.img, f.x, f.y, f.w, f.h, x0, y0, Math.round((left + f.w) * k) - x0, Math.round(bottom * k) - y0);
  }

  /** 키트 그림 한 프레임(발이 칸 아래쪽 가운데) */
  private sprite(sheet: Sheet, m: SpriteMeta, frame: number, x: number, feet: number): void {
    const k = this.S * this.dpr;
    const dx = x - CELL / 2 + m.offset.x;
    const dy = feet - CELL + m.offset.y;
    const x0 = Math.round(dx * k);
    const y0 = Math.round(dy * k);
    this.ctx.drawImage(sheet, (frame % m.columns) * m.frame_w, Math.floor(frame / m.columns) * m.frame_h, m.frame_w, m.frame_h,
      x0, y0, Math.round((dx + m.frame_w) * k) - x0, Math.round((dy + m.frame_h) * k) - y0);
  }

  private draw(t: number): void {
    const { ctx, bg } = this;
    if (!bg || !this.map) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bg, 0, 0);
    // 분수·배·풍차
    for (const p of this.live) this.blit(ctx, this.map, p.name, t, p.x, p.y, true);
    // 그림자, 물풍선, 캐릭터(아래쪽이 앞)
    const k = this.S * this.dpr;
    ctx.fillStyle = 'rgba(20, 40, 20, 0.3)';
    for (const a of this.actors) {
      const up = this.hop(a, t);
      ctx.beginPath();
      ctx.ellipse(a.x * k, (a.y - (a.meta.sole ?? 6) + 1) * k, (15 + up / 2) * k, (5 + up / 6) * k, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.balloon) {
      const { sheet, meta } = this.balloon;
      const idle = meta.animations.idle;
      this.balloons.forEach((b, i) => this.sprite(sheet, meta, idle ? frameAt(idle, t + i * 300) : 0, b.x, b.y));
    }
    for (const a of [...this.actors].sort((p, q) => p.y - q.y)) {
      const m = a.meta;
      const local = (t - a.k * WAVE_STEP) % WAVE_MS;
      const cheering = !this.still && local >= 0 && local < CHEER_MS;
      const anim = cheering ? cheerAnim(m) : m.animations.idle_down;
      const f = anim ? frameAt(anim, cheering ? local : t) : 0;
      this.sprite(a.sheet, m, f, a.x, a.y + this.hop(a, t));
    }
    // 게임 이름 둘레 반짝이
    if (this.fx && !this.still) this.drawPuffs(t);
  }

  /** 만세하며 깡충(위로 음수) */
  private hop(a: Actor, t: number): number {
    if (this.still) return 0;
    const local = (t - a.k * WAVE_STEP) % WAVE_MS;
    if (local < 0 || local >= CHEER_MS) return 0;
    return -Math.abs(Math.sin((local / 300) * Math.PI)) * 7;
  }

  private drawPuffs(t: number): void {
    const fx = this.fx!;
    const { Wu, Hu } = this;
    if (t >= this.nextPuff) {
      const name = Math.random() < 0.7 ? 'twinkle' : 'sparkle';
      const side = Math.random() < 0.5 ? -1 : 1;
      this.puffs.push({ name, x: Wu / 2 + side * rand(60, Math.min(150, Wu / 2 - 10)), y: Hu * rand(0.14, 0.34), scale: rand(0.3, 0.5), born: t });
      this.nextPuff = t + rand(500, 1100);
    }
    const k = this.S * this.dpr;
    this.puffs = this.puffs.filter((p) => {
      const info = fx.pieces[p.name];
      const life = info?.anim ? info.anim.frame_ms.reduce((s, m) => s + m, 0) : 500;
      const age = t - p.born;
      if (!info || age >= life) return false;
      const f = pieceFrame(fx, p.name, age)?.frame;
      if (!f) return false;
      const w = f.w * p.scale;
      const h = f.h * p.scale;
      this.ctx.drawImage(fx.img, f.x, f.y, f.w, f.h, Math.round((p.x - w / 2) * k), Math.round((p.y - h / 2) * k), Math.round(w * k), Math.round(h * k));
      return true;
    });
  }
}

/** 앞줄 발 위치(바다를 그 아래에 둔다) */
function front0(actors: Actor[]): number {
  return actors.reduce((m, a) => Math.max(m, a.y), 0);
}

/** 만세(첫 프레임은 원본에서 2초 가까이 멈춰 있어 빼고 되풀이) */
function cheerAnim(m: SpriteMeta): Anim | undefined {
  const h = m.animations.hurrah;
  return h && { frames: h.frames.slice(1), frame_ms: h.frame_ms.slice(1), loop: true };
}

/** 로고 양옆 주사위 자리. 붐힐 주사위 그림은 에셋이 있을 때 넣는다(비어 있으면 CSS 로 숨김) */
function logoDie(cls: string): HTMLElement {
  return el('span', { class: `logo-die ${cls}`, 'aria-hidden': 'true' });
}

/** 로고 주사위가 평소에 보이는 장면: 왼쪽은 구르는 모습, 오른쪽은 멈춘 모습 */
const LOGO_DICE = [DIE_ROLL[0], DIE_REST];
/** 로고 주사위를 번갈아 한 바퀴씩 굴리는 간격과 한 장면 길이(ms) */
const TOSS_EVERY_MS = 1600;
const TOSS_FRAME_MS = 90;

export class TitleScreen {
  readonly el: HTMLElement;
  private readonly scene = new TitleScene();
  private readonly fill: HTMLElement;
  private readonly pct: HTMLElement;
  private readonly loading: HTMLElement;
  private readonly tap: HTMLElement;
  /** 실제로 받은 비율(0~1)과 막대에 보이는 비율 */
  private progress = 0;
  private shown = 0;
  private readonly loaded: Promise<void>;
  private done = false;
  private readonly dice = LOGO_DICE.map((_, i) => logoDie(i ? 'right' : 'left'));

  /** 만들자마자 그림을 받기 시작한다(BI 를 보여 주는 동안) */
  constructor(art: Promise<boolean>) {
    const [head, ...rest] = GAME_TITLE.split(' ');
    const sub = rest.join(' ');
    this.fill = el('i', {});
    this.pct = el('span', { class: 'load-text' }, '붐힐마을로 가는 중… 0%');
    this.loading = el('div', { class: 'title-load', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', 'aria-label': '그림 불러오기' },
      el('div', { class: 'load-bar' }, this.fill), this.pct);
    this.tap = el('div', { class: 'tap', hidden: '' }, '화면을 터치하여 시작');
    this.el = el('div', { class: 'boot-screen title-screen' },
      this.scene.canvas,
      el('div', { class: 'title-shade' }),
      el('h1', { class: 'title-logo', 'aria-label': GAME_TITLE },
        el('span', { class: 'logo-top' },
          this.dice[0],
          // 글자 수에 맞춰 크기를 줄여 양옆 주사위와 함께 한 줄에 들어가게 한다
          el('span', { class: 'logo-head', 'data-text': head, style: `--n:${[...head].length}` }, head),
          this.dice[1]),
        sub ? el('span', { class: 'logo-sub' }, sub) : ''),
      this.loading,
      this.tap,
      el('div', { class: 'title-foot' },
        el('div', { class: 'content-id' }, CONTENT_ID_LABEL),
        el('div', { class: 'source-notice' }, SOURCE_NOTICE_KO),
      ),
    );
    this.loaded = art
      .then(async (ok) => {
        if (!ok) return;
        this.showDice();
        await preloadArt((d, n) => { this.progress = n ? d / n : 1; });
        if (await this.scene.load()) {
          this.el.classList.add('art');
          if (this.el.isConnected) this.scene.start();
        }
      })
      .catch(() => undefined)
      .then(() => { this.progress = 1; });
  }

  /** 로고 주사위 그림을 넣고 번갈아 한 바퀴씩 굴린다('동작 줄이기'면 가만히) */
  private showDice(): void {
    preloadDice();
    const imgs = this.dice.map((box, i) => {
      const img = el('img', { src: dieSrc(LOGO_DICE[i]), alt: '', draggable: 'false' });
      img.onerror = () => box.replaceChildren();
      box.replaceChildren(img);
      return img;
    });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let turn = 0;
    const timer = setInterval(() => {
      if (this.done) { clearInterval(timer); return; }
      const i = turn++ % imgs.length;
      if (!imgs[i].isConnected) return;
      const start = DIE_CYCLE.indexOf(LOGO_DICE[i]) + 1;
      this.dice[i].classList.add('toss');
      DIE_CYCLE.forEach((_, k) => setTimeout(() => { imgs[i].src = dieSrc(DIE_CYCLE[(start + k) % DIE_CYCLE.length]); }, k * TOSS_FRAME_MS));
      setTimeout(() => this.dice[i].classList.remove('toss'), DIE_CYCLE.length * TOSS_FRAME_MS);
    }, TOSS_EVERY_MS);
  }

  /**
   * 새 버전 받기(자동 업데이트): 막대와 글을 받는 진행률로 쓴다. 화면에 붙인 뒤 run() 대신 부른다.
   * ratio 가 null 이면 받기 전(0%)
   */
  showUpdate(ratio: number | null): void {
    this.scene.start();
    const p = Math.round(Math.max(0, Math.min(1, ratio ?? 0)) * 100);
    this.fill.style.width = `${p}%`;
    this.pct.textContent = `새 버전으로 업데이트하는 중… ${p}%`;
    this.loading.setAttribute('aria-label', '새 버전 받기');
    this.loading.setAttribute('aria-valuenow', String(p));
  }

  /** 화면에 붙인 뒤: 막대를 채우고, 다 차면 터치(또는 Enter·Space)를 기다린다 */
  run(): Promise<void> {
    this.scene.start();
    return new Promise((resolve) => {
      let last = performance.now();
      const step = (now: number) => {
        const dt = now - last;
        last = now;
        this.shown = Math.min(this.progress, this.shown + dt / MIN_FILL_MS);
        const p = Math.round(this.shown * 100);
        this.fill.style.width = `${p}%`;
        this.pct.textContent = `붐힐마을로 가는 중… ${p}%`;
        this.loading.setAttribute('aria-valuenow', String(p));
        if (this.shown < 1) { requestAnimationFrame(step); return; }
        void this.loaded.then(() => this.ready(resolve));
      };
      requestAnimationFrame(step);
    });
  }

  private ready(resolve: () => void): void {
    this.loading.hidden = true;
    this.tap.hidden = false;
    this.el.classList.add('ready');
    const go = () => {
      if (this.done) return;
      this.done = true;
      this.scene.stop();
      document.removeEventListener('keydown', key);
      resolve();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') go(); };
    this.el.addEventListener('click', go, { once: true });
    document.addEventListener('keydown', key);
  }
}
