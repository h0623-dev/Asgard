/**
 * 전투 무대(Phaser 장면 'battle'). 보드 장면 위에 덮어 그린다.
 *
 * - 결투(open): 두 팀이 양쪽에서 들어오고 VS 가 쾅. 전투 준비(카드·기술 고르기)가 끝날 때까지 무대에 남는다.
 * - 전투(fight): 고른 카드·기술 공개 → 큰 주사위가 굴러 하나씩 멈춤 → (슈퍼스타·저격으로 바뀐 눈) → 합계가 올라감
 *   → (악마로 값 맞바꿈) → 이긴 쪽이 달려가 물풍선을 던짐(물보라·물줄기, HIT·피해 숫자, 체력 줄어듦, 탈락이면 물풍선에 갇힘)
 *   → WIN!!/LOSE!! 글자와 색종이 → 닫기
 *   주사위는 붐힐 주사위 그림(kit/icons/die*.png)에 나온 수 딱지를 붙인다
 * - 그림은 모두 붐힐마을 에셋: 캐릭터·물풍선·물줄기(kit), 주사위(kit/icons), 마을 배경(map.png), 연출(fx.png: 물보라·별·색종이·HIT·숫자·WIN/LOSE 글자).
 *   fx.png 가 없으면(예전 에셋) 이 장면 대신 DOM 연출(src/ui/overlays.ts)을 쓴다.
 * - 크기는 400×600 설계 단위(u)로 잡고 화면에 맞춰 늘린다(캔버스는 기기 픽셀). 세로·가로 화면 모두.
 * - 연출 Promise 는 시간이 지나면 반드시 끝난다(트윈이 끊기거나 장면이 닫혀도).
 */
import Phaser from 'phaser';
import { CHARACTERS, ITEMS, POSITIONS, type CharId } from '../shared/data.ts';
import type { BattleSide, GameEvent } from '../shared/rules.ts';
import { sfx } from '../audio/sound.ts';
import { FONT_STACK } from '../ui/font.ts';
import { SEAT_COLORS, mixColor, wait } from '../ui/theme.ts';
import { DIE_CYCLE, DIE_REST } from '../ui/dice.ts';
import { FX_KEY, MAP_INFO_KEY, MAP_KEY, bombArt, cardKey, charMeta, diceReady, dieTexture, kitKey, kitOrigin, plateArt, registerFx, soleLift, teamChar, type FxPieceInfo, type Kit } from './art.ts';
import type { DecoId, Look } from '../shared/deco.ts';
import { BACKDROPS, type Backdrop } from './theme-maps.ts';
import type { MapPieceInfo } from './village-map.ts';

/** 글씨체: 배찌체(src/ui/font.ts) — main.ts 가 판을 열기 전에 불러 둔다 */
const FONT = FONT_STACK;
const NAVY = 0x1b2238;
const WHITE = 0xffffff;
const roll6 = () => 1 + Math.floor(Math.random() * 6);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/**
 * 설계 단위(400×600)의 주요 높이.
 * 주사위판(PANEL~592)은 주사위·합계·계산 줄·밀려남이 딱 들어갈 만큼만 잡고, 남는 높이는 무대(하늘·마을·캐릭터)에 준다.
 */
const HORIZON = 290;
const FEET = 378;
const PANEL = 424;
const HERO = 1.75;
/** 뒤에 선 두 팀원(싸우지 않는 공격·수비·작전 담당): 무대 뒤 바깥쪽에 작게 */
const MATE = 0.8;
const MATE_FEET = HORIZON + 24;

type BattleEvent = Extract<GameEvent, { e: 'battle' }>;
type DieStyle = 'plain' | 'star' | 'snipe';
/** 나온 수 딱지(그림이 없으면 판) 색과 슈퍼스타·저격 빛 */
const DIE_STYLE: Record<DieStyle, { fill: number; edge: number; text: string; glow: number | null }> = {
  plain: { fill: 0xffffff, edge: 0x1b2238, text: '#1b2238', glow: null },
  star: { fill: 0xffe14d, edge: 0xb45309, text: '#8a4b00', glow: 0xffd84a },
  snipe: { fill: 0x9fd8ff, edge: 0x1d4ed8, text: '#0b3a8a', glow: 0x5fb4ff },
};

/** 무대에 서는 한 팀 */
/** tint: 색 번호(theme.ts SEAT_COLORS). 개인전은 자리 번호, 팀전은 편. look: 꾸미기(장식·물풍선·이름표) */
export interface Fighter { seat: number; tint: number; name: string; team: CharId[]; hp: number; maxHp: number; look?: Look }
/** a = 덤빈 팀(왼쪽), b = 막는 팀(오른쪽) */
/** board: 판 id(배경을 판 테마로) */
export interface StageInfo { a: Fighter; b: Fighter; forced: boolean; mySeat: number; board: string; ready?: [boolean, boolean] }

/** 전투 주사위 하나: 붐힐 주사위 그림 + 나온 수 딱지. 그림이 없으면(예전 에셋) 판에 수만 쓴다 */
interface Die {
  c: Phaser.GameObjects.Container;
  img: Phaser.GameObjects.Image | null;
  /** 그림 뒤(빛·판) */
  back: Phaser.GameObjects.Graphics;
  /** 그림 앞(딱지) */
  g: Phaser.GameObjects.Graphics;
  t: Phaser.GameObjects.Text;
  size: number;
  value: number;
  style: DieStyle;
  /** 던진 팀의 꾸미기 주사위(없으면 기본) */
  skin: DecoId | null;
}

interface Side {
  info: Fighter;
  role: 'atk' | 'def';
  /** 1 = 오른쪽을 본다(왼쪽 팀) */
  dir: 1 | -1;
  /** 이 팀 칸의 가운데 x */
  col: number;
  group: Phaser.GameObjects.Container;
  hero: Phaser.GameObjects.Sprite;
  heroChar: CharId;
  /** 팀 색으로 칠한 그림 이름(애니메이션 `${heroLook}:${동작}`) */
  heroLook: string;
  heroX: number;
  heroScale: number;
  mates: { sprite: Phaser.GameObjects.Sprite; char: CharId }[];
  plate: Phaser.GameObjects.Container;
  hpBar: Phaser.GameObjects.Graphics;
  hpText: Phaser.GameObjects.Text;
  hp: number;
  readyTag: Phaser.GameObjects.Container | null;
  dice: Die[];
  total: Phaser.GameObjects.Text | null;
  /** 합계 아래 계산 줄의 y */
  calcY: number;
}

/** 무대 배경의 마을(가운데 분수에서 양옆으로) */

export class BattleScene extends Phaser.Scene {
  private kit?: Kit;
  private fx: Record<string, FxPieceInfo> | null = null;
  private root: Phaser.GameObjects.Container | null = null;
  private blocker: Phaser.GameObjects.Zone | null = null;
  private info: StageInfo | null = null;
  private sides: Side[] = [];
  private u = 1;
  private top = 0;
  private W = 0;
  private H = 0;
  private colOff = 100;
  private fighting = false;
  /** 장면을 비울 때마다 올라간다: 진행 중이던 연출은 다음 단계에서 멈춘다 */
  private run = 0;
  /** 장면이 없어졌다(판에서 나가면 장면을 지운다): 이어지던 연출은 아무것도 만들지 않고 멈춘다 */
  private dead = false;
  private vs: Phaser.GameObjects.Text | null = null;
  private sub: Phaser.GameObjects.Text | null = null;
  private prep: Phaser.GameObjects.Container | null = null;
  private panel: Phaser.GameObjects.Graphics | null = null;
  private note: Phaser.GameObjects.Container | null = null;

  constructor() { super('battle'); }

  create(): void {
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this);
      this.clear();
    });
    // 장면을 지울 때(scene.remove)는 SHUTDOWN 없이 DESTROY 만 온다. 그림은 장면과 함께 지워지니 표시만 한다
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this);
      this.dead = true;
      this.run++;
      this.fighting = false;
      this.root = this.blocker = null;
      this.sides = [];
      this.vs = this.sub = this.note = null;
      this.prep = null;
      this.panel = null;
    });
  }

  /** 붐힐 에셋(캐릭터 키트·전투 연출)이 있어야 쓸 수 있다 */
  usable(): boolean {
    return !this.dead && this.sys.isActive() && this.textures.exists(FX_KEY) && this.cache.json.exists('bh-kit') && this.textures.exists(kitKey('dao'));
  }

  get isOpen(): boolean { return !!this.root; }

  /** 결투 시작: 무대를 펼치고 두 팀이 들어온다. 닫지 않고 전투 준비 동안 남는다 */
  async open(info: StageInfo, ms: number): Promise<void> {
    if (this.dead) return;
    this.build(info);
    const run = this.run;
    const { u } = this;
    const root = this.root!;
    root.setAlpha(0);
    this.tweens.add({ targets: root, alpha: 1, duration: Math.min(180, ms * 0.15) });
    for (const s of this.sides) {
      const gx = s.group.x;
      s.group.x = gx - s.dir * this.W * 0.7;
      this.tweens.add({ targets: s.group, x: gx, duration: ms * 0.38, ease: 'Back.easeOut', delay: ms * 0.05 });
      const py = s.plate.y;
      s.plate.y = py - 120 * u;
      this.tweens.add({ targets: s.plate, y: py, duration: ms * 0.3, ease: 'Back.easeOut', delay: ms * 0.12 });
    }
    for (const s of this.sides) {
      if (!s.readyTag) continue;
      s.readyTag.setAlpha(0);
      this.tweens.add({ targets: s.readyTag, alpha: 1, duration: 250, delay: ms * 0.6 });
    }
    const vs = this.vs!;
    vs.setScale(4).setAlpha(0);
    this.sub?.setAlpha(0);
    this.prep?.setAlpha(0);
    await wait(ms * 0.42);
    if (run !== this.run) return;
    this.tweens.add({ targets: vs, scale: 1, alpha: 1, duration: ms * 0.14, ease: 'Quad.easeIn' });
    await wait(ms * 0.14);
    if (run !== this.run) return;
    sfx('vs');
    this.cameras.main.shake(220, 0.01);
    this.cameras.main.flash(160, 255, 255, 255);
    this.burst('bubbles', vs.x, vs.y + 30 * u, 2.4);
    this.burst('sparkle', vs.x, vs.y, 1.1);
    this.tweens.add({ targets: vs, scale: { from: 1.25, to: 1 }, duration: 260, ease: 'Back.easeOut' });
    if (this.sub) this.tweens.add({ targets: this.sub, alpha: 1, duration: 200 });
    if (this.prep) this.tweens.add({ targets: this.prep, alpha: 1, duration: 250, delay: 150 });
    await wait(ms * 0.44);
  }

  /** 전투 준비 완료 표시 */
  ready(seat: number): void {
    if (!this.root || this.fighting) return;
    const s = this.sides.find((x) => x.info.seat === seat);
    if (s) this.markReady(s, true);
  }

  /** 무대를 바로 닫는다 */
  close(): void { this.clear(); }

  /** 전투 한 판. 끝나면 무대를 닫는다 */
  async fight(e: BattleEvent, info: StageInfo, ms: number): Promise<void> {
    const t0 = Date.now();
    if (this.dead) return;
    if (!this.root) await this.open(info, Math.min(900, ms * 0.15));
    if (!this.root || this.dead) return;
    const run = this.run;
    const alive = () => run === this.run && !!this.root && !this.dead;
    this.fighting = true;
    const [A, B] = this.sides;
    const W = e.winner === 'a' ? A : B;
    const L = e.winner === 'a' ? B : A;
    const lose = e.winner === 'a' ? e.b : e.a;
    const ko = lose.damage > 0 && lose.hpAfter <= 0;
    const changed = e.a.changed.length + e.b.changed.length > 0;
    const n = Math.max(e.a.dice.length, e.b.dice.length);
    const seg = {
      reveal: 650, dice: 900 + (n - 1) * 110 + 200, change: changed ? 500 : 0, total: 750, swap: e.swapped ? 800 : 0,
      // 결과(WIN/LOSE·결과 띠)를 다 보여 준 채로 머무는 시간을 늘렸다(예전엔 글자가 다 내려온 뒤 0.3초 만에 닫혔다).
      // 합계·공격을 조금 줄여 전체 길이(서버가 기다리는 6초)는 그대로
      attack: 1150, ko: ko ? 700 : 0, result: 1550, close: 300,
    };
    const k = Math.min(1, Math.max(0.3, ms - (Date.now() - t0)) / sum(Object.values(seg)));
    const T = (x: number) => x * k;

    // 준비 표시 걷기
    if (this.prep) this.tweens.add({ targets: this.prep, alpha: 0, duration: 150 });
    if (this.sub) this.tweens.add({ targets: this.sub, alpha: 0, duration: 150 });
    for (const s of this.sides) this.markReady(s, false);
    if (this.vs) this.tweens.add({ targets: this.vs, scale: 0.7, y: this.Y(258), duration: 250 });

    // 1) 고른 카드·기술 공개
    this.reveal(A, e.a);
    this.reveal(B, e.b);
    this.showPanel();
    await wait(T(seg.reveal));
    if (!alive()) return;

    // 2) 주사위
    const sides: [Side, BattleSide][] = [[A, e.a], [B, e.b]];
    const changedFrom = (s: BattleSide) => s.dice.map((v, i) => (s.changed.includes(i) ? (v === 6 ? 2 : 5) : v));
    sfx('dice');
    await Promise.all(sides.map(([s, bs]) => this.rollDice(s, changedFrom(bs), T(900), T(110))));
    await wait(T(200));
    if (!alive()) return;

    // 3) 슈퍼스타·저격으로 바뀐 눈
    if (changed) {
      for (const [s, bs] of sides) {
        for (const i of bs.changed) {
          const d = s.dice[i];
          if (!d) continue;
          const v = bs.dice[i];
          this.burst('starburst', d.c.x, d.c.y, d.size / (80 * this.u));
          this.drawDie(d, v, v === 6 ? 'star' : 'snipe');
          this.tweens.add({ targets: d.c, scale: { from: 1.5, to: 1 }, duration: 300, ease: 'Back.easeOut' });
        }
      }
      sfx('star');
      await wait(T(seg.change));
      if (!alive()) return;
    }

    // 4) 합계
    for (const [s, bs] of sides) this.showTotal(s, bs, T(500));
    if (e.rerolls) this.setNote(`같은 값! ${e.rerolls}번 다시 굴렸다`, '#bfe6ff');
    await wait(T(seg.total));
    if (!alive()) return;

    // 5) 악마: 최종 값 맞바꾸기
    if (e.swapped && A.total && B.total) {
      this.setNote('악마 카드! 두 팀의 값이 뒤바뀐다', '#e2b8ff');
      this.cameras.main.flash(220, 150, 80, 255);
      sfx('warp');
      const ta = A.total;
      const tb = B.total;
      const [ax, bx, y] = [ta.x, tb.x, ta.y];
      this.tweens.add({ targets: ta, x: bx, duration: T(450), ease: 'Sine.easeInOut' });
      this.tweens.add({ targets: ta, y: y - 34 * this.u, duration: T(225), yoyo: true, ease: 'Sine.easeOut' });
      this.tweens.add({ targets: tb, x: ax, duration: T(450), ease: 'Sine.easeInOut' });
      this.tweens.add({ targets: tb, y: y + 34 * this.u, duration: T(225), yoyo: true, ease: 'Sine.easeOut' });
      A.total = tb;
      B.total = ta;
      await wait(T(seg.swap));
      if (!alive()) return;
    }
    W.total?.setColor('#ffe14d');
    if (W.total) this.tweens.add({ targets: W.total, scale: 1.35, duration: 220, yoyo: true, ease: 'Quad.easeOut' });
    L.total?.setColor('#9aa3b5');

    // 6) 공격: 이긴 쪽이 달려가 물풍선을 던진다
    if (this.note) this.tweens.add({ targets: this.note, alpha: 0, duration: 200 });
    await this.attack(W, L, lose, T(seg.attack), alive);
    if (!alive()) return;
    if (ko) {
      await this.knockOut(L, T(seg.ko));
      if (!alive()) return;
    }

    // 7) 결과
    this.result(W, L, lose, ko);
    await wait(T(seg.result));
    if (!alive()) return;

    // 8) 닫기
    this.tweens.add({ targets: this.root, alpha: 0, duration: T(seg.close) });
    await wait(T(seg.close));
    if (run === this.run) this.clear();
  }

  // ── 무대 만들기 ──────────────────────────────────────

  private Y(y: number): number { return this.top + y * this.u; }

  /** 판을 닫을 때: 무대를 닫고, 이어지던 연출과 크기 바뀜 알림을 멈춘다 */
  retire(): void {
    if (this.dead) return;
    this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.clear();
    this.dead = true;
  }

  private onResize(): void {
    // 준비 중이면 새 크기로 다시 그린다(전투 중에는 끝나면 닫히므로 그대로 둔다). 숨겨져 아주 작아졌으면 그리지 않는다
    if (this.dead || !this.root || this.fighting || !this.info || this.scale.width < 64 || this.scale.height < 64) return;
    const info = this.info;
    info.ready = [this.sides[0]?.readyTag !== null, this.sides[1]?.readyTag !== null];
    this.build(info);
  }

  private clear(): void {
    this.run++;
    this.fighting = false;
    this.tweens?.killAll();
    this.time?.removeAllEvents();
    this.root?.destroy();
    this.blocker?.destroy();
    this.root = null;
    this.blocker = null;
    this.sides = [];
    this.vs = this.sub = this.note = null;
    this.prep = null;
    this.panel = null;
  }

  private build(info: StageInfo): void {
    this.clear();
    this.info = info;
    this.kit = this.cache.json.get('bh-kit') as Kit;
    this.fx = registerFx(this);
    this.W = this.scale.width;
    this.H = this.scale.height;
    this.u = Math.min(this.W / 400, this.H / 600);
    this.top = Math.max(0, (this.H - 600 * this.u) / 2);
    this.colOff = Math.min(this.W * 0.25, 150 * this.u);
    const { W, H, u } = this;
    this.cameras.main.setScroll(0, 0).setZoom(1);
    this.blocker = this.add.zone(0, 0, W, H).setOrigin(0).setInteractive();
    const root = this.add.container(0, 0);
    this.root = root;
    const horizon = this.Y(HORIZON);
    // 화면이 흔들릴 때 뒤의 판이 비치지 않게 가장자리를 넉넉히 칠한다
    const bleed = Math.ceil(0.03 * Math.max(W, H));

    // 하늘과 구름
    const sky = this.add.graphics();
    const look = BACKDROPS[info.board] ?? BACKDROPS.village;
    sky.fillGradientStyle(look.sky[0], look.sky[0], look.sky[1], look.sky[1], 1);
    sky.fillRect(-bleed, -bleed, W + 2 * bleed, horizon + 4 * u + bleed);
    root.add(sky);
    for (let i = 0; i < 5; i++) {
      const cx = ((i * 0.23 + 0.08) % 1) * W;
      const cy = this.Y(110 + (i % 3) * 34);
      const cloud = this.add.container(cx, cy);
      const r = (16 + (i % 2) * 6) * u;
      cloud.add([this.add.ellipse(0, 0, r * 3.6, r * 1.5, WHITE, 0.85), this.add.ellipse(-r * 0.8, -r * 0.4, r * 1.8, r * 1.5, WHITE, 0.85), this.add.ellipse(r * 0.6, -r * 0.55, r * 2, r * 1.7, WHITE, 0.85)]);
      root.add(cloud);
      this.tweens.add({ targets: cloud, x: cx + (i % 2 ? 1 : -1) * 30 * u, duration: 6000 + i * 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }

    // 마을(지형 아틀라스)과 잔디밭
    const map = this.textures.exists(MAP_KEY) && this.cache.json.exists(MAP_INFO_KEY)
      ? (this.cache.json.get(MAP_INFO_KEY) as { pieces?: Record<string, MapPieceInfo> }).pieces ?? null : null;
    const gs = 1.15 * u;
    const tile = 40 * gs;
    if (map) {
      this.backdrop(map, horizon, look);
      const floor = look.floor.every((f) => map[f]) ? look.floor : ['grass0', 'grass1'];
      const step = Math.max(4, tile - 0.5);
      for (let y = horizon, r = 0; y < H + bleed; y += step, r++) {
        for (let x = -tile, c = 1; x < W + bleed; x += step, c++) {
          root.add(this.add.image(x, y, MAP_KEY, `${floor[(r + c) % 2]}:0`).setOrigin(0).setScale(gs + 0.02));
        }
      }
    } else {
      const g = this.add.graphics();
      g.fillStyle(0x58b04a).fillRect(-bleed, horizon, W + 2 * bleed, H - horizon + bleed);
      root.add(g);
    }
    // 결투장 바닥
    const floor = this.add.graphics();
    floor.fillStyle(0xf4e4b4, 0.55).fillEllipse(W / 2, this.Y(FEET - 6), Math.min(W * 0.94, 380 * u * 1.4), 92 * u);
    floor.lineStyle(Math.max(2, 3 * u), WHITE, 0.75).strokeEllipse(W / 2, this.Y(FEET - 6), Math.min(W * 0.94, 380 * u * 1.4), 92 * u);
    root.add(floor);

    // 두 팀
    this.sides = [this.makeSide(info.a, 'atk', 1, info), this.makeSide(info.b, 'def', -1, info)];

    // VS 와 준비 표시
    // VS 뒤에서 천천히 도는 햇살
    const rays = this.add.graphics({ x: W / 2, y: this.Y(236) });
    const R = Math.max(W, H);
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = a0 + Math.PI / 16;
      rays.fillStyle(i % 2 ? 0xfff3b0 : WHITE, 0.16).fillTriangle(0, 0, Math.cos(a0) * R, Math.sin(a0) * R, Math.cos(a1) * R, Math.sin(a1) * R);
    }
    root.addAt(rays, 1);
    this.tweens.add({ targets: rays, angle: 360, duration: 24000, repeat: -1 });
    this.vs = this.label(W / 2, this.Y(236), 'VS', 62, '#ffe14d', '#c2410c').setShadow(0, 4 * u, '#1b2238', 0, true, true);
    this.sub = this.label(W / 2, this.Y(286), info.forced ? '결투장! 피할 수 없다' : '결투!', 17, '#ffffff');
    root.add([this.vs, this.sub]);
    const dots = this.label(0, 0, '카드·기술 고르는 중…', 13, '#ffffff');
    const bg = this.add.graphics();
    bg.fillStyle(NAVY, 0.72).fillRoundedRect(-dots.width / 2 - 12 * u, -14 * u, dots.width + 24 * u, 28 * u, 14 * u);
    this.prep = this.add.container(W / 2, this.Y(322), [bg, dots]);
    root.add(this.prep);
    this.tweens.add({ targets: dots, alpha: 0.45, duration: 600, yoyo: true, repeat: -1 });
    info.ready?.forEach((r, i) => { if (r) this.markReady(this.sides[i], true, false); });

    // 아래 판(주사위 자리): 전투 때 나온다
    const panel = this.add.graphics();
    const py = this.Y(PANEL);
    panel.fillStyle(0x0e1424, 0.78).fillRoundedRect(8 * u, py, W - 16 * u, H - py - 8 * u, 18 * u);
    panel.lineStyle(Math.max(2, 2.5 * u), 0xffe14d, 0.9).strokeRoundedRect(8 * u, py, W - 16 * u, H - py - 8 * u, 18 * u);
    panel.setAlpha(0);
    this.panel = panel;
    root.add(panel);
  }

  /** 판 테마 배경: 가운데 큰 그림과 좌우로 늘어선 그림, 울타리(theme-maps.ts BACKDROPS) */
  private backdrop(map: Record<string, MapPieceInfo>, horizon: number, look: Backdrop): void {
    const root = this.root!;
    const { W, u } = this;
    const vs = 1.05 * u;
    const put = (name: string, x: number, y: number, scale = vs): number => {
      const p = map[name];
      if (!p) return 0;
      const moving = !!p.anim && this.anims.exists(`map:${name}`);
      const img = moving ? this.add.sprite(x, y, MAP_KEY, `${name}:0`).play(`map:${name}`) : this.add.image(x, y, MAP_KEY, `${name}:0`);
      img.setOrigin(0.5, 1).setScale(scale);
      root.add(img);
      return p.w * scale;
    };
    const fy = horizon + 6 * u;
    // 가운데 그림은 너무 크지 않게(큰 기계·통나무집은 줄인다)
    const cp = map[look.center];
    const cs = cp ? Math.min(vs * 1.1, (170 * u) / cp.w, (150 * u) / cp.h) : vs;
    const fw = put(look.center, W / 2, fy + 4 * u, cs);
    for (const [list, sign] of [[look.right, 1], [look.left, -1]] as const) {
      let x = W / 2 + sign * (fw / 2 + 4 * u);
      for (let i = 0; i < 40 && (sign > 0 ? x < W + 60 * u : x > -60 * u); i++) {
        const name = list[i % list.length];
        const p = map[name];
        // 큰 그림(트럭·나무)은 줄여서 늘어선 줄 높이를 맞춘다
        const s = p ? Math.min(vs, (110 * u) / p.h) : vs;
        const w = (p?.w ?? 40) * s;
        put(name, x + sign * w / 2, fy - (name.startsWith('house') ? 0 : 2 * u), s);
        x += sign * (w + 6 * u);
      }
    }
    // 울타리
    const fence = look.fence;
    if (fence && map[fence]) {
      const w = map[fence].w * vs;
      for (let x = 0; w > 0 && x < W + w; x += w) {
        if (Math.abs(x + w / 2 - W / 2) < fw * 0.6) continue;
        put(fence, x + w / 2, horizon + 18 * u);
      }
    }
  }

  private makeSide(f: Fighter, role: 'atk' | 'def', dir: 1 | -1, info: StageInfo): Side {
    const { u, W } = this;
    const root = this.root!;
    const col = W / 2 - dir * this.colOff;
    const heroChar = f.team[role === 'atk' ? 0 : 1] ?? f.team[0];
    const mateChars = f.team.filter((_, i) => i !== (role === 'atk' ? 0 : 1)).slice(0, 2);
    const group = this.add.container(0, 0);
    root.add(group);
    const face = dir > 0 ? 'right' : 'left';
    const dressed = (char: CharId) => teamChar(this, char, f.tint, f.look?.wear?.[char]);
    const sprite = (char: CharId, x: number, y: number, scale: number) => {
      const look = dressed(char);
      const meta = charMeta(this, look, char);
      const o = kitOrigin(meta, 'feet');
      const s = this.add.sprite(x, y, kitKey(look), meta.animations[`idle_${face}`]?.frames[0] ?? 0).setOrigin(o.x, o.y).setScale(scale);
      s.play(`${look}:idle_${face}`);
      return s;
    };
    // 싸우지 않는 두 팀원: 무대 뒤(마을 앞 잔디) 바깥쪽에 작게 세워 누가 한 팀인지 보이게 한다. 발밑에 맡은 자리(공격·수비·작전)
    const mates = mateChars.map((char, i) => {
      const x = col - dir * (78 - i * 36) * u;
      const y = this.Y(MATE_FEET);
      // 발밑 그림자(원본 그림은 발바닥이 칸 바닥보다 조금 위라 그만큼 올린다)
      group.add(this.add.ellipse(x, y - soleLift(this.kit!.characters[char]) * MATE * u + u, 28 * u, 7 * u, 0x14280f, 0.35));
      const s = sprite(char, x, y, MATE * u);
      const pos = POSITIONS[f.team.indexOf(char)] ?? '';
      if (pos) group.add(this.label(x, y + 7 * u, pos, 9, '#ffffff'));
      return { sprite: s, char };
    });
    for (const m of mates) group.add(m.sprite);
    // 싸우는 캐릭터
    const heroX = col + dir * 16 * u;
    const feet = this.Y(FEET);
    const heroScale = HERO * u;
    // 받침은 발바닥 높이에(발이 받침 가운데를 딛는다)
    const base = this.add.ellipse(heroX, feet - soleLift(this.kit!.characters[heroChar]) * heroScale + 2 * u, 66 * u, 18 * u, SEAT_COLORS[f.tint], 0.9)
      .setStrokeStyle(Math.max(2, 3 * u), WHITE, 0.95);
    const hero = sprite(heroChar, heroX, feet, heroScale);
    group.add([base, hero]);
    const tag = this.label(heroX, feet + 17 * u, CHARACTERS[heroChar].name, 12, '#ffffff');
    group.add(tag);

    // 이름표: 역할, 이름, 체력
    const pw = Math.min(184 * u, this.colOff * 2 - 12 * u, (W / 2 - this.colOff) * 2 - 8 * u);
    const ph = 66 * u;
    const plate = this.add.container(col, this.Y(42));
    const color = SEAT_COLORS[f.tint];
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.25).fillRoundedRect(-pw / 2, -ph / 2 + 4 * u, pw, ph, 14 * u);
    bg.fillStyle(mixColor(color, NAVY, 0.5), 0.96).fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 14 * u);
    bg.lineStyle(Math.max(2, 3 * u), mixColor(color, WHITE, 0.35), 1).strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 14 * u);
    const roleBg = this.add.graphics();
    const roleText = this.label(0, -ph / 2 + 1 * u, role === 'atk' ? '덤빈 팀 · 공격' : '막는 팀 · 수비', 10, '#ffffff', '#00000000');
    roleBg.fillStyle(role === 'atk' ? 0xe0503c : 0x3b7be0, 1).fillRoundedRect(-roleText.width / 2 - 8 * u, -ph / 2 - 8 * u, roleText.width + 16 * u, 18 * u, 9 * u);
    const name = this.label(0, -8 * u, f.seat === info.mySeat && f.name !== '나' ? `${f.name} (나)` : f.name, 15, '#ffffff');
    name.setScale(Math.min(1, (pw - 16 * u) / Math.max(1, name.width)));
    const hpBar = this.add.graphics();
    const hpText = this.label(0, 16 * u, '', 10, '#ffffff');
    plate.add([bg, roleBg, roleText]);
    // 꾸미기 이름표: 이름 뒤에 깐다
    const plateKey = plateArt(this, f.look?.plate);
    if (plateKey) {
      const img = this.add.image(0, -8 * u, plateKey).setOrigin(0.5);
      this.textures.get(plateKey).setFilter(Phaser.Textures.FilterMode.NEAREST);
      img.setScale(Math.min((pw - 8 * u) / img.width, (30 * u) / img.height));
      plate.add(img);
    }
    plate.add([name, hpBar, hpText]);
    root.add(plate);
    const side: Side = {
      info: f, role, dir, col, group, hero, heroChar, heroLook: dressed(heroChar), heroX, heroScale, mates, plate, hpBar, hpText, hp: f.hp, readyTag: null, dice: [], total: null, calcY: 0,
    };
    this.drawHp(side, f.hp);
    return side;
  }

  private drawHp(s: Side, hp: number): void {
    const { u } = this;
    const pw = Math.min(184 * u, this.colOff * 2 - 12 * u, (this.W / 2 - this.colOff) * 2 - 8 * u);
    const w = pw - 22 * u;
    const h = 13 * u;
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, s.info.maxHp)));
    const g = s.hpBar;
    g.clear();
    g.fillStyle(0x0b1020, 0.9).fillRoundedRect(-w / 2, 16 * u - h / 2, w, h, h / 2);
    if (ratio > 0) {
      const c = ratio > 0.5 ? 0x4ade80 : ratio > 0.25 ? 0xffd23f : 0xff5d5d;
      g.fillStyle(c, 1).fillRoundedRect(-w / 2, 16 * u - h / 2, Math.max(h, w * ratio), h, h / 2);
      g.fillStyle(WHITE, 0.35).fillRoundedRect(-w / 2 + 2 * u, 16 * u - h / 2 + 2 * u, Math.max(h - 4 * u, w * ratio - 4 * u), h * 0.3, h * 0.15);
    }
    s.hpText.setText(`체력 ${Math.max(0, Math.round(hp))}/${s.info.maxHp}`);
    s.hp = hp;
  }

  private markReady(s: Side, on: boolean, animate = true): void {
    if (!on) {
      s.readyTag?.destroy();
      s.readyTag = null;
      return;
    }
    if (s.readyTag) return;
    const { u } = this;
    const t = this.label(0, 0, '준비 완료!', 12, '#ffffff', '#14532d');
    const bg = this.add.graphics();
    bg.fillStyle(0x22a35a, 1).fillRoundedRect(-t.width / 2 - 10 * u, -12 * u, t.width + 20 * u, 24 * u, 12 * u);
    bg.lineStyle(Math.max(1, 2 * u), WHITE, 0.9).strokeRoundedRect(-t.width / 2 - 10 * u, -12 * u, t.width + 20 * u, 24 * u, 12 * u);
    const c = this.add.container(s.col, this.Y(92), [bg, t]);
    this.root!.add(c);
    s.readyTag = c;
    if (animate) {
      c.setScale(0.3);
      this.tweens.add({ targets: c, scale: 1, duration: 260, ease: 'Back.easeOut' });
      sfx('click');
    }
  }

  private showPanel(): void {
    if (this.panel) this.tweens.add({ targets: this.panel, alpha: 1, duration: 220 });
  }

  /** 무대 가운데(두 캐릭터 사이) 알림: 다시 굴림, 악마 */
  private setNote(text: string, color: string): void {
    const { u } = this;
    this.note?.destroy();
    const t = this.label(0, 0, text, 15, color);
    const bg = this.add.graphics();
    bg.fillStyle(NAVY, 0.85).fillRoundedRect(-t.width / 2 - 12 * u, -16 * u, t.width + 24 * u, 32 * u, 16 * u);
    this.note = this.add.container(this.W / 2, this.Y(326), [bg, t]);
    this.root!.add(this.note);
    this.note.setScale(0.6);
    this.tweens.add({ targets: this.note, scale: 1, duration: 220, ease: 'Back.easeOut' });
  }

  // ── 연출 조각 ──────────────────────────────────────

  private label(x: number, y: number, s: string, size: number, color = '#ffffff', stroke = '#1b2238'): Phaser.GameObjects.Text {
    const px = Math.max(10, Math.round(size * this.u));
    return this.add.text(x, y, s, {
      fontFamily: FONT, fontStyle: 'bold', fontSize: `${px}px`, color, stroke, strokeThickness: stroke === '#00000000' ? 0 : Math.max(2, Math.round(px * 0.18)),
    }).setOrigin(0.5);
  }

  /** fx 애니메이션 한 번 재생하고 지운다. scale 은 u 배수 */
  private burst(name: string, x: number, y: number, scale: number, flipX = false): Phaser.GameObjects.Sprite | null {
    if (!this.fx?.[name] || !this.root) return null;
    const s = this.add.sprite(x, y, FX_KEY, `${name}:0`).setScale(scale * this.u).setFlipX(flipX);
    this.root.add(s);
    s.play(`fx:${name}`);
    s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
    this.time.delayedCall(3000, () => { if (s.active) s.destroy(); });
    return s;
  }

  /** 카드·기술 공개 */
  private reveal(s: Side, bs: BattleSide): void {
    const { u } = this;
    const y = this.Y(92);
    const parts: Phaser.GameObjects.GameObject[] = [];
    let text = '맨손';
    let color = '#c8d0e0';
    let fill = 0x2a3350;
    let icon: Phaser.GameObjects.Image | null = null;
    if (bs.pick?.card) {
      text = ITEMS[bs.pick.card].name;
      color = '#ffe14d';
      fill = 0x5a3d0c;
      if (this.textures.exists(cardKey(bs.pick.card))) {
        icon = this.add.image(0, 0, cardKey(bs.pick.card));
        icon.setScale((26 * u) / Math.max(icon.height, 1));
      }
      sfx('card');
    } else if (bs.pick?.skill) {
      text = `기술! ${CHARACTERS[bs.pick.skill].skill.name}`;
      color = '#ffe9a0';
      fill = 0x6b2fa3;
      const who = bs.pick.skill === s.heroChar ? s.hero : s.mates.find((m) => m.char === bs.pick!.skill)?.sprite;
      if (who) {
        const wx = who.x + s.group.x;
        this.burst('starburst', wx, who.y - 40 * who.scaleX, 1.3);
        this.tweens.add({ targets: who, y: who.y - 22 * u, duration: 180, yoyo: true, ease: 'Quad.easeOut' });
      }
      sfx('star');
    }
    const t = this.label(0, 0, text, 13, color);
    const iw = icon ? icon.displayWidth + 6 * u : 0;
    const w = t.width + iw + 22 * u;
    const bg = this.add.graphics();
    bg.fillStyle(fill, 0.95).fillRoundedRect(-w / 2, -16 * u, w, 32 * u, 16 * u);
    bg.lineStyle(Math.max(1, 2 * u), WHITE, 0.85).strokeRoundedRect(-w / 2, -16 * u, w, 32 * u, 16 * u);
    parts.push(bg);
    if (icon) { icon.setX(-w / 2 + 11 * u + icon.displayWidth / 2); parts.push(icon); }
    t.setX(icon ? -w / 2 + 11 * u + iw + t.width / 2 : 0);
    parts.push(t);
    const c = this.add.container(s.col, y, parts);
    this.root!.add(c);
    c.setScale(0.2);
    this.tweens.add({ targets: c, scale: 1, duration: 300, ease: 'Back.easeOut' });
    if (bs.pick?.card) this.burst('twinkle', s.col, y, 0.9);
  }

  /** 멈춘 주사위: 그림 + 나온 수 딱지 */
  private drawDie(d: Die, n: number, style: DieStyle = d.style): void {
    const s = d.size;
    const st = DIE_STYLE[style];
    d.back.clear();
    d.g.clear();
    if (st.glow !== null) d.back.fillStyle(st.glow, 0.3).fillCircle(0, 0, s * 0.66).fillStyle(st.glow, 0.4).fillCircle(0, 0, s * 0.5);
    if (d.img) {
      d.img.setTexture(dieTexture(this, d.skin, DIE_REST)).setDisplaySize(s, s);
      const r = s * 0.24;
      const b = s * 0.38;
      d.g.fillStyle(0x000000, 0.3).fillCircle(b, b + s * 0.04, r);
      d.g.fillStyle(st.fill, 1).fillCircle(b, b, r);
      d.g.lineStyle(Math.max(2, s * 0.05), st.edge, 1).strokeCircle(b, b, r);
      d.t.setPosition(b, b).setFontSize(Math.max(10, Math.round(r * 1.35)));
    } else {
      d.back.fillStyle(0x000000, 0.3).fillRoundedRect(-s / 2, -s / 2 + s * 0.09, s, s, s * 0.22);
      d.back.fillStyle(st.fill, 1).fillRoundedRect(-s / 2, -s / 2, s, s, s * 0.22);
      d.back.lineStyle(Math.max(2, s * 0.06), st.edge, 1).strokeRoundedRect(-s / 2, -s / 2, s, s, s * 0.22);
      d.t.setPosition(0, 0).setFontSize(Math.max(10, Math.round(s * 0.6)));
    }
    d.t.setText(String(n)).setColor(st.text).setVisible(true);
    d.value = n;
    d.style = style;
  }

  /** 구르는 중 step 번째 장면(그림이 없으면 아무 수나 번갈아) */
  private rollFrame(d: Die, step: number): void {
    if (!d.img) { this.drawDie(d, roll6()); return; }
    d.img.setTexture(dieTexture(this, d.skin, DIE_CYCLE[step % DIE_CYCLE.length])).setDisplaySize(d.size, d.size);
    d.back.clear();
    d.g.clear();
    d.t.setVisible(false);
  }

  /** 주사위를 던져 굴리다가 하나씩 멈춘다 */
  private async rollDice(s: Side, values: number[], tumble: number, stagger: number): Promise<void> {
    const { u } = this;
    const art = diceReady(this);
    const n = values.length;
    const rows = n > 4 ? 2 : 1;
    const per = Math.ceil(n / rows);
    const avail = this.colOff * 2 - 18 * u;
    const size = Math.min((rows === 1 ? 50 : 34) * u, avail / per - 12 * u);
    const gap = size + 8 * u;
    const ys = rows === 1 ? [this.Y(PANEL + 44)] : [this.Y(PANEL + 24), this.Y(PANEL + 24) + gap];
    const skin = s.info.look?.dice ?? null;
    s.dice = values.map((v, i) => {
      const r = rows === 1 ? 0 : Math.floor(i / per);
      const inRow = rows === 1 ? n : r === 0 ? per : n - per;
      const k = rows === 1 ? i : i - r * per;
      const x = s.col + (k - (inRow - 1) / 2) * gap;
      const back = this.add.graphics();
      const img = art ? this.add.image(0, 0, dieTexture(this, skin, DIE_REST)) : null;
      const g = this.add.graphics();
      const t = this.label(0, 0, '', 10, '#1b2238', '#00000000');
      const c = this.add.container(x, ys[r], img ? [back, img, g, t] : [back, g, t]);
      this.root!.add(c);
      const d: Die = { c, img, back, g, t, size, value: v, style: 'plain', skin };
      this.rollFrame(d, i * 2);
      c.y = ys[r] - 70 * u;
      this.tweens.add({ targets: c, y: ys[r], duration: Math.min(520, tumble * 0.6), ease: 'Bounce.easeOut', delay: i * 40 });
      // 그림은 구르는 장면이 따로 있어 돌리지 않는다. 판(그림 없음)만 빙글빙글
      if (!img) {
        c.angle = (Math.random() - 0.5) * 360;
        this.tweens.add({ targets: c, angle: c.angle + (Math.random() < 0.5 ? -1 : 1) * 720, duration: tumble + i * stagger, ease: 'Cubic.easeOut' });
      }
      return d;
    });
    let step = 0;
    const ticker = this.time.addEvent({
      delay: 80, loop: true,
      callback: () => {
        step++;
        s.dice.forEach((d, i) => { if (d.c.getData('done') !== true) this.rollFrame(d, step + i * 2); });
      },
    });
    await Promise.all(s.dice.map(async (d, i) => {
      await wait(tumble + i * stagger);
      if (!d.c.active) return;
      d.c.setData('done', true);
      this.tweens.killTweensOf(d.c);
      d.c.setAngle(0);
      d.c.y = rows === 1 ? ys[0] : ys[Math.floor(i / per)];
      this.drawDie(d, values[i]);
      this.tweens.add({ targets: d.c, scale: { from: 1.3, to: 1 }, duration: 200, ease: 'Back.easeOut' });
      this.burst('twinkle', d.c.x, d.c.y, d.size / (90 * u));
      sfx('diceStop');
    }));
    ticker.remove();
  }

  private showTotal(s: Side, bs: BattleSide, ms: number): void {
    const { u } = this;
    const lastY = s.dice.length ? Math.max(...s.dice.map((d) => d.c.y)) + (s.dice[0]?.size ?? 40 * u) / 2 : this.Y(PANEL + 60);
    const y = lastY + 28 * u;
    const t = this.label(s.col, y, '0', 44, '#ffffff', '#1b2238');
    this.root!.add(t);
    s.total = t;
    const o = { v: 0 };
    this.tweens.add({
      targets: o, v: bs.before, duration: ms, ease: 'Cubic.easeOut',
      onUpdate: () => t.setText(String(Math.round(o.v))),
      onComplete: () => { t.setText(String(bs.before)); sfx('tick'); },
    });
    this.tweens.add({ targets: t, scale: { from: 0.4, to: 1 }, duration: ms * 0.6, ease: 'Back.easeOut' });
    const bits = [`주사위 ${sum(bs.dice)}`];
    if (bs.wit) bits.push(`작전 +${bs.wit}`);
    if (bs.weather) bits.push(`날씨 ${bs.weather > 0 ? '+' : ''}${bs.weather}`);
    if (bs.bond) bits.push(`인연 +${bs.bond}`);
    if (bs.bonus) bits.push(`기술 +${bs.bonus}`);
    s.calcY = y + 27 * u;
    const calc = this.label(s.col, s.calcY, bits.join(' · '), 11, '#cfe0ff');
    calc.setWordWrapWidth(this.colOff * 2 - 16 * u).setAlign('center');
    this.root!.add(calc);
    calc.setAlpha(0);
    this.tweens.add({ targets: calc, alpha: 1, duration: 250, delay: ms * 0.5 });
    // 작전 값은 뒤에 선 작전 담당이 보탠다: 그 캐릭터가 폴짝 뛰며 +N
    const helper = s.mates.find((m) => m.char === s.info.team[2]);
    if (bs.wit && helper) {
      const sp = helper.sprite;
      const top = sp.y - sp.displayHeight * 0.7;
      this.time.delayedCall(ms * 0.5, () => {
        if (!sp.active) return;
        this.tweens.add({ targets: sp, y: sp.y - 12 * u, duration: 150, yoyo: true, ease: 'Quad.easeOut' });
        this.floatText(Math.min(this.W - 44 * u, Math.max(44 * u, sp.x + s.group.x)), top, `작전 +${bs.wit}`, '#cfe0ff');
      });
    }
  }

  /** 이긴 쪽이 달려가 물풍선을 던진다 → 물보라·물줄기, 피해 */
  private async attack(W: Side, L: Side, lose: BattleSide, ms: number, alive: () => boolean): Promise<void> {
    const { u } = this;
    const dash = W.dir * Math.abs(L.heroX - W.heroX) * 0.32;
    const from = W.hero.x;
    const feet = this.Y(FEET);
    this.tweens.killTweensOf(W.hero);
    W.hero.y = feet;
    W.hero.play(`${W.heroLook}:walk_${W.dir > 0 ? 'right' : 'left'}`);
    const trail = this.burst('star_trail', from - W.dir * 30 * u, feet - 50 * u, 1.5, W.dir < 0);
    if (trail) this.tweens.add({ targets: trail, x: from + dash - W.dir * 40 * u, duration: ms * 0.2 });
    sfx('boost');
    this.tweens.add({ targets: W.hero, x: from + dash, duration: ms * 0.2, ease: 'Quad.easeIn' });
    await wait(ms * 0.2);
    if (!alive()) return;
    W.hero.play(`${W.heroLook}:idle_${W.dir > 0 ? 'right' : 'left'}`);

    // 물풍선이 날아간다
    // 던지는 쪽이 고른 물풍선(꾸미기). 그림이 없으면 기본 물풍선
    const skin = bombArt(this, W.info.look?.bomb);
    const bMeta = skin?.meta ?? this.kit!.effects.balloon;
    const bName = skin?.name ?? 'balloon';
    const bo = kitOrigin(bMeta, 'center');
    const ball = this.add.sprite(W.hero.x + W.dir * 26 * u, feet - 70 * u, kitKey(bName), 0).setOrigin(bo.x, bo.y).setScale(1.7 * u);
    ball.play(`${bName}:idle`);
    this.root!.add(ball);
    const tx = L.hero.x;
    const ty = feet - 56 * u;
    const sx = ball.x;
    const sy = ball.y;
    const p = { t: 0 };
    this.tweens.add({
      targets: p, t: 1, duration: ms * 0.22, ease: 'Linear',
      onUpdate: () => {
        ball.x = sx + (tx - sx) * p.t;
        ball.y = sy + (ty - sy) * p.t - Math.sin(Math.PI * p.t) * 90 * u;
        ball.angle = p.t * 360 * W.dir;
      },
    });
    this.tweens.add({ targets: W.hero, x: from, duration: ms * 0.3, delay: ms * 0.08, ease: 'Quad.easeOut' });
    await wait(ms * 0.22);
    if (!alive()) return;
    ball.destroy();

    // 맞았다
    const blocked = lose.blocked;
    this.burst('splash', tx, ty, blocked ? 2.2 : 3.2);
    this.stream(tx, feet, blocked ? 0 : 1);
    sfx('pop');
    sfx(blocked ? 'clash' : 'hit');
    this.cameras.main.shake(blocked ? 160 : 280, blocked ? 0.006 : 0.014);
    if (!blocked) this.cameras.main.flash(120, 255, 255, 255);
    this.tweens.killTweensOf(L.hero);
    L.hero.y = feet;
    if (blocked) {
      // 방패·철벽: 앞에 막는 그림
      const icon = blocked === 'shield' && this.textures.exists(cardKey('shield')) ? this.add.image(tx - L.dir * 34 * u, feet - 64 * u, cardKey('shield')) : null;
      if (icon) {
        icon.setScale((64 * u) / Math.max(1, icon.height));
        this.root!.add(icon);
        this.tweens.add({ targets: icon, scale: { from: icon.scale * 0.3, to: icon.scale }, duration: 220, ease: 'Back.easeOut' });
        this.tweens.add({ targets: icon, alpha: 0, delay: ms * 0.5, duration: 200 });
      } else {
        this.burst('starburst', tx, feet - 56 * u, 1.4);
      }
      this.floatText(L.col, this.Y(216), blocked === 'guard' ? '철벽! 막았다' : '방패! 피해 없음', '#bfe6ff');
    } else {
      // 뒤로 밀리고 빨갛게
      L.hero.setTint(0xff8080);
      this.time.delayedCall(320, () => { if (L.hero.active) L.hero.clearTint(); });
      this.tweens.add({ targets: L.hero, x: L.hero.x + W.dir * 26 * u, duration: 110, yoyo: true, ease: 'Quad.easeOut' });
      this.damage(L.col, this.Y(216), lose.damage);
      const o = { hp: L.hp };
      const after = Math.max(0, lose.hpAfter);
      this.tweens.add({ targets: o, hp: after, duration: ms * 0.35, ease: 'Cubic.easeOut', onUpdate: () => this.drawHp(L, o.hp), onComplete: () => this.drawHp(L, after) });
      this.tweens.add({ targets: L.plate, x: L.plate.x + 6 * u, duration: 45, yoyo: true, repeat: 3 });
    }
    await wait(ms * 0.56);
  }

  /** 물풍선 물줄기(키트 stream): 가운데 + 양옆 arm 칸 */
  private stream(x: number, feet: number, arm: number): void {
    const meta = this.kit?.effects.stream;
    if (!meta) return;
    const o = kitOrigin(meta, 'feet');
    const sc = 1.5 * this.u;
    const cell = 40 * sc;
    const add = (dx: number, anim: string) => {
      const key = `stream:${anim}`;
      if (!this.anims.exists(key)) return;
      const s = this.add.sprite(x + dx * cell, feet + 6 * this.u, kitKey('stream'), 0).setOrigin(o.x, o.y).setScale(sc);
      this.root!.add(s);
      s.play(key);
      s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
      this.time.delayedCall(2000, () => { if (s.active) s.destroy(); });
    };
    add(0, 'FireC10');
    for (let i = 1; i <= arm; i++) {
      const tip = i === arm;
      add(i, tip ? 'FireR01' : 'FireR10');
      add(-i, tip ? 'FireL01' : 'FireL10');
    }
  }

  /** HIT + 피해 숫자(붐힐 숫자 그림) */
  private damage(x: number, y: number, n: number): void {
    const { u } = this;
    const c = this.add.container(x, y);
    this.root!.add(c);
    if (this.fx?.hit) {
      const hit = this.add.sprite(0, -26 * u, FX_KEY, 'hit:0').setScale(2 * u);
      hit.play({ key: 'fx:hit', repeat: 2 });
      c.add(hit);
    } else {
      c.add(this.label(0, -26 * u, 'HIT', 22, '#8cff5a'));
    }
    const digits = String(Math.max(0, n)).split('').map(Number);
    const sizes = this.fx?.digits?.sizes;
    if (sizes) {
      const sc = 1.25 * u;
      const ws = digits.map((d) => (sizes[d]?.[0] ?? 38) * sc * 0.82);
      let dx = -sum(ws) / 2;
      digits.forEach((d, i) => {
        c.add(this.add.image(dx + ws[i] / 2, 12 * u, FX_KEY, `digits:${d}`).setScale(sc));
        dx += ws[i];
      });
    } else {
      c.add(this.label(0, 12 * u, `-${n}`, 34, '#ff5d5d'));
    }
    c.setScale(0.3);
    this.tweens.add({ targets: c, scale: 1, duration: 260, ease: 'Back.easeOut' });
    this.tweens.add({ targets: c, y: y - 30 * u, alpha: 0, delay: 650, duration: 280, onComplete: () => c.destroy() });
  }

  private floatText(x: number, y: number, text: string, color: string): void {
    const t = this.label(x, y, text, 17, color);
    this.root!.add(t);
    t.setScale(0.4);
    this.tweens.add({ targets: t, scale: 1, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, y: y - 26 * this.u, alpha: 0, delay: 700, duration: 300, onComplete: () => t.destroy() });
  }

  /** 체력이 바닥: 물풍선에 갇혀 HELP! → 터진다 */
  private async knockOut(L: Side, ms: number): Promise<void> {
    const { u } = this;
    const meta = this.kit!.effects.trap_bubble;
    const o = kitOrigin(meta, 'feet');
    const feet = this.Y(FEET);
    const b = this.add.sprite(L.hero.x, feet, kitKey('trap_bubble'), 0).setOrigin(o.x, o.y).setScale(L.heroScale);
    this.root!.add(b);
    b.play('trap_bubble:trap');
    L.hero.play(`${L.heroLook}:trapped`, true);
    sfx('bubble');
    b.setScale(L.heroScale * 0.2);
    this.tweens.add({ targets: b, scale: L.heroScale, duration: 220, ease: 'Back.easeOut' });
    const help = this.burst('help', L.hero.x, feet - 192 * u, 1.6);
    help?.anims.setRepeat(1);
    await wait(ms * 0.6);
    if (!b.active) return;
    b.play('trap_bubble:pop_die');
    b.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => b.destroy());
    L.hero.play(`${L.heroLook}:die`);
    sfx('pop');
    this.burst('bubbles', L.hero.x, feet - 60 * u, 2.2);
    await wait(ms * 0.4);
  }

  /** WIN!! / LOSE!! 글자, 만세, 색종이, 결과 문장 */
  private result(W: Side, L: Side, lose: BattleSide, ko: boolean): void {
    const { u } = this;
    const my = this.info?.mySeat ?? -1;
    if (W.info.seat === my) sfx('win');
    else if (L.info.seat === my) sfx('lose');
    else sfx('star');
    this.letters('win', W.col, this.Y(172), 150);
    this.letters('lose', L.col, this.Y(172), 140);
    this.tweens.killTweensOf(W.hero);
    W.hero.y = this.Y(FEET);
    W.hero.play(`${W.heroLook}:hurrah`);
    for (const m of W.mates) this.tweens.add({ targets: m.sprite, y: m.sprite.y - 16 * u, duration: 160, yoyo: true, repeat: 2, ease: 'Quad.easeOut' });
    this.burst('confetti', W.heroX, this.Y(FEET - 100), 2.3);
    this.time.delayedCall(260, () => this.burst('confetti', W.heroX - W.dir * 50 * u, this.Y(FEET - 130), 1.8));
    this.burst('sparkle', W.col, this.Y(172), 1.2);
    if (!ko) {
      this.tweens.killTweensOf(L.hero);
      L.hero.y = this.Y(FEET);
      if (!lose.blocked) L.hero.play(`${L.heroLook}:faint`);
      L.hero.setTint(0xb8bcc8);
      for (const m of L.mates) m.sprite.setTint(0x9aa0b0);
    }
    // 밀려남
    if (lose.push && lose.blocked !== 'guard' && !ko) {
      const t = this.label(L.col, (L.calcY || this.Y(PANEL + 130)) + 22 * u, `${lose.push}칸 밀려남!`, 14, '#ffb36b');
      this.root!.add(t);
      t.setScale(0.4);
      this.tweens.add({ targets: t, scale: 1, duration: 240, delay: 200, ease: 'Back.easeOut' });
    }
    const wName = W.info.name;
    // 결과 문장: 주사위판 위쪽 테두리에 띠로 건다(판 아래에 따로 자리를 비워 두지 않는다)
    const vt = this.label(0, 0, W.role === 'atk' ? `${wName} 승리! 덤빈 팀이 이겼다` : `${wName} 승리! 막아 냈다`, 18, '#ffe14d');
    vt.setScale(Math.min(1, (this.W - 48 * u) / Math.max(1, vt.width)));
    const vw = vt.displayWidth + 32 * u;
    const vbg = this.add.graphics();
    vbg.fillStyle(NAVY, 0.96).fillRoundedRect(-vw / 2, -17 * u, vw, 34 * u, 17 * u);
    vbg.lineStyle(Math.max(2, 2.5 * u), 0xffe14d, 1).strokeRoundedRect(-vw / 2, -17 * u, vw, 34 * u, 17 * u);
    const verdict = this.add.container(this.W / 2, this.Y(PANEL), [vbg, vt]);
    this.root!.add(verdict);
    verdict.setScale(0.5);
    this.tweens.add({ targets: verdict, scale: 1, duration: 260, ease: 'Back.easeOut' });
  }

  /** 붐힐 글자(WIN!!, LOSE!!)를 한 글자씩 떨어뜨린다. width = 설계 단위 너비 */
  private letters(name: 'win' | 'lose', cx: number, y: number, width: number): void {
    const sizes = this.fx?.[name]?.sizes;
    const { u } = this;
    if (!sizes) {
      const t = this.label(cx, y, name === 'win' ? 'WIN!!' : 'LOSE!!', 34, name === 'win' ? '#5ad1ff' : '#c8d0e0');
      this.root!.add(t);
      return;
    }
    const raw = sum(sizes.map((s) => s[0]));
    const sc = Math.min((width * u) / raw, (this.colOff * 2 - 10 * u) / raw);
    let x = cx - (raw * sc) / 2;
    sizes.forEach(([w], i) => {
      const img = this.add.image(x + (w * sc) / 2, y, FX_KEY, `${name}:${i}`).setScale(sc);
      this.root!.add(img);
      x += w * sc;
      img.y = y - 90 * u;
      img.setAlpha(0);
      this.tweens.add({ targets: img, y, alpha: 1, duration: 340, delay: 120 + i * 60, ease: name === 'win' ? 'Bounce.easeOut' : 'Quad.easeIn' });
      if (name === 'lose') this.tweens.add({ targets: img, angle: (i % 2 ? 1 : -1) * 8, duration: 180, delay: 480 + i * 60, yoyo: true, repeat: 1 });
      else this.tweens.add({ targets: img, scale: sc * 1.12, duration: 200, delay: 560 + i * 60, yoyo: true });
    });
  }
}
