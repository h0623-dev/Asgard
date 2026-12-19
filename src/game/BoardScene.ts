/**
 * 보드 화면(Phaser). 규칙은 갖지 않고 받은 상태를 그리고, 이벤트 애니메이션을 Promise로 돌려준다.
 *
 * - 붐힐마을 에셋(public/boomhill/, `npm run assets`)이 있으면 스프라이트로, 없으면 도형으로 그린다.
 * - 캔버스는 기기 픽셀 해상도(board-game.ts). 한 칸 = cell px, 붐힐 원본 한 칸(40px) 대비 배율 = S.
 * - 판은 화면보다 큰 세계(판 + 바깥 여백)에 그리고, 카메라가 움직이는 말을 따라간다.
 *   손가락으로 끌면 둘러보고, 다음 이동 때 다시 말을 따라간다. 전체 지도 보기(toggleOverview)는 판 전체를 한 화면에.
 * - 지형(map.png)이 있으면 판마다 붐힐 지도(붐힐마을 village-map.ts, 포레스트·해적선·팩토리·사막·얼음 theme-maps.ts)로 그리고,
 *   없으면 풀밭과 다리로 그린다. 그 위에 칸마다 도톰한 발판(윗면·옆면·그림자)을 올리고, 칸 표시와 말은 발판 위에.
 * - 말은 한 칸씩 깡충 뛰어 옮겨 간다.
 * - 애니메이션 Promise는 트윈이 끊겨도(화면 크기 변경 등) 정해진 시간 뒤에는 반드시 끝난다.
 */
import Phaser from 'phaser';
import { BOARDS, ELEMENT_NAMES, type Board, type CharId, type Element, type Tile } from '../shared/data.ts';
import type { FlagState, GameView, Monster, Trap } from '../shared/rules.ts';
import { ELEMENT_COLOR, TILE_LOOK, WARP_COLOR, isPadType } from '../ui/texts.ts';
import { SEAT_COLORS, mixColor, wait } from '../ui/theme.ts';
import { DIE_REST, DIE_ROLL } from '../ui/dice.ts';
import { FLAG_ICON, MAP_KEY, MON_KEY, bombArt, charMeta, diceReady, iconKey, kitKey, kitOrigin, optionalKey, padKey, queueArt, queueDecos, queueMon, registerAnims, registerMap, registerMon, soleLift, teamChar, uiKey, type Kit, type MonPiece } from './art.ts';
import type { Look } from '../shared/deco.ts';
import { mapLayout } from './theme-maps.ts';
import { WORLD_MARGIN, worldView, type MapPieceInfo } from './village-map.ts';
import { sfx } from '../audio/sound.ts';
import { FONT_STACK } from '../ui/font.ts';

/** 글씨체: 주아(src/ui/font.ts) — main.ts 가 판을 열기 전에 불러 둔다 */
const FONT = FONT_STACK;
/** 깊이: 바닥 → 장식(발 y 만큼 더함) → 바탕 누르는 막 → 길 띠 → 발판 → 화살표 → 칸 표시. 장식은 판 높이(수천 px)만큼만 올라가 막 아래에 남는다 */
/** 발판 물건이 들어가는 상자(한 칸 대비, 발판 윗면 0.88 안)와 둥실거리는 높이(한 칸 대비) */
const PAD_BOX = 0.72;
const PAD_BOB = 0.05;
const D = { ground: -3e6, deco: -2.85e6, shade: -2.822e6, track: -2.821e6, block: -2.82e6, arrow: -2.81e6, mark: -2.8e6, hl: 8e6, fx: 9e6, text: 1e7 } as const;

const mix = mixColor;
/** 발판 테두리(짙은 남색), 길 띠(바깥 테두리·안), 바탕 누르는 막 */
const EDGE = 0x1b2238;
const TRACK = { edge: 0x3a2414, fill: 0x6b4526 } as const;
const SHADE = { color: 0x0b1630, alpha: 0.2 } as const;

type Dir = 'down' | 'up' | 'left' | 'right';

export interface BoardInit {
  view: GameView;
  art: boolean;
  /** 내 자리(내 말 받침을 금색 테두리로) */
  me: number;
  /** 자리별 꾸미기(장식·물풍선). 없으면 기본 모습 */
  looks?: (Look | undefined)[];
  onReady: (scene: BoardScene) => void;
  onTileTap: (tile: number) => void;
}

/** 이야기 판 몬스터(판 위). 보스는 머리 위에 체력 막대. form: 두 모습 보스의 지금 모습(1·2) */
interface MonMark {
  id: number;
  kind: string;
  boss: boolean;
  form: number;
  tile: number;
  root: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Sprite | null;
  hp: { fill: Phaser.GameObjects.Rectangle; w: number; label: Phaser.GameObjects.Text } | null;
}
/** 몬스터 그림이 없을 때(예전 에셋) 도형 색 */
const MON_COLOR: Record<string, number> = {
  red: 0xe8483a, orange: 0xf29a2e, purple: 0x9a5ad8, slime: 0x58c46a, skull: 0xb8b8c8, seal: 0x5a8ad8,
  acorn: 0xd9822b, pebble: 0xa89a80, slug: 0xc04ad8, totem: 0x9a8060, golem: 0x6a8a4a,
};

interface Token {
  seat: number;
  char: CharId;
  /** 팀 색으로 칠한 그림의 이름(애니메이션 `${look}:${동작}`) */
  look: string;
  root: Phaser.GameObjects.Container;
  /** 깡충 뛰는 부분(몸). 발밑 그림자(base)는 땅에 남는다 */
  hop: Phaser.GameObjects.Container;
  base: Phaser.GameObjects.Ellipse;
  body: Phaser.GameObjects.Sprite | null;
  bubble: Phaser.GameObjects.GameObject | null;
  tag: Phaser.GameObjects.Text;
  tile: number;
  facing: Dir;
  moving: boolean;
}

const dirOf = (a: Tile, b: Tile): Dir => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
};
const opposite: Record<Dir, Dir> = { down: 'up', up: 'down', left: 'right', right: 'left' };
const ANGLE: Record<Dir, number> = { right: 0, down: 90, left: 180, up: -90 };

/** 빈 칸 장식(붐힐 키트 타일) — 자리마다 늘 같은 것. 상자는 선물 칸과 헷갈리므로 쓰지 않는다 */
const DECO = ['tree', 'grass_alt', 'house_red', 'tree', 'grass_alt', 'house_blue', 'tree', 'grass_alt', 'tree', 'house_red', 'grass_alt'] as const;

export class BoardScene extends Phaser.Scene {
  private cfg!: BoardInit;
  private board!: Board;
  private view!: GameView;
  private art = false;
  private kit?: Kit;
  /** 지형 조각 정보. 없으면 발판으로 그린다 */
  private mapInfo: Record<string, MapPieceInfo> | null = null;

  private cell = 40;
  private ox = 0;
  private oy = 0;
  private S = 1;
  /** 발판 두께(윗면이 바닥보다 올라온 만큼) */
  private lift = 5;
  private worldW = 0;
  private worldH = 0;

  // 카메라: 전체 지도 보기 / 손으로 옮겨 둔 상태 / 따라갈 자리
  private overview = false;
  private free = false;
  private followSeat = -1;
  private press: { x: number; y: number; sx: number; sy: number; moved: boolean } | null = null;
  private camReady = false;
  /** 판이 시작될 때 전체 지도를 보여 주는 남은 시간(ms) */
  private intro = 0;

  private statics: Phaser.GameObjects.GameObject[] = [];
  /** 발판 물건(특수 칸 위에 선 붐힐 물건): 둥실거림은 update() 에서 */
  private pads: { im: Phaser.GameObjects.Image; sh: Phaser.GameObjects.Ellipse; y: number; phase: number; tile: number }[] = [];
  /** 이야기 판: 몬스터 그림 정보(없으면 도형), 판 위 몬스터, 물폭탄 */
  private monInfo: Record<string, MonPiece> | null = null;
  private mons = new Map<number, MonMark>();
  private bombMark: Phaser.GameObjects.Container | null = null;
  private tokens: Token[] = [];
  private traps = new Map<number, Phaser.GameObjects.Container>();
  /** 속성 깃발(1:1 대결): 칸 → 깃발 그림(차지한 편의 색) */
  private flagMarks = new Map<number, Phaser.GameObjects.Container>();
  private hl: Phaser.GameObjects.Graphics | null = null;
  private hlTiles: number[] = [];
  /** 덤비기 때 상대 칸 위 '위험!'·화살표 */
  private warn: Phaser.GameObjects.Container | null = null;
  private warnAt: { tile: number; seat: number } | null = null;
  private marker!: Phaser.GameObjects.Graphics;
  private sky: Phaser.GameObjects.Rectangle | null = null;
  private turnSeat = -1;

  constructor() { super('board'); }

  init(data: BoardInit): void {
    this.cfg = data;
    this.art = data.art;
    this.view = structuredClone(data.view);
    this.board = BOARDS[data.view.board];
  }

  preload(): void {
    if (!this.art) return;
    queueArt(this);
    queueDecos(this, this.cfg.looks ?? []);
    if (this.view.story) queueMon(this);
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      // 지형·전투 연출·꾸미기 그림이 없는 예전 에셋이면 그것만 빼고 그린다(전투는 DOM 연출로, 꾸미기는 기본 모습으로)
      if (optionalKey(file.key)) return;
      this.art = false;
    });
  }

  create(): void {
    if (this.art) {
      try { this.kit = registerAnims(this); } catch (err) {
        console.warn('붐힐 에셋을 읽지 못해 도형으로 그립니다', err);
        this.art = false;
      }
      try { this.mapInfo = this.art ? registerMap(this) : null; } catch (err) {
        console.warn('붐힐 지형을 읽지 못해 발판으로 그립니다', err);
        this.mapInfo = null;
      }
      try { this.monInfo = this.art && this.view.story ? registerMon(this) : null; } catch (err) {
        console.warn('몬스터 그림을 읽지 못해 도형으로 그립니다', err);
        this.monInfo = null;
      }
    }
    this.marker = this.add.graphics().setDepth(D.text - 1);
    const cam = this.cameras.main;
    cam.setBackgroundColor('#2d4a2a');
    // 누르고 끌면 둘러보기, 끌지 않고 떼면 칸 누르기
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
      this.press = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY, moved: false };
    });
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (p: Phaser.Input.Pointer) => {
      const pr = this.press;
      if (!pr || !p.isDown) return;
      const dx = p.x - pr.x;
      const dy = p.y - pr.y;
      if (!pr.moved && Math.hypot(dx, dy) < 9 * Math.min(window.devicePixelRatio || 1, 3)) return;
      pr.moved = true;
      if (this.overview) return;
      this.free = true;
      cam.setScroll(pr.sx - dx / cam.zoom, pr.sy - dy / cam.zoom);
    });
    this.input.on(Phaser.Input.Events.POINTER_UP, (p: Phaser.Input.Pointer) => {
      const pr = this.press;
      this.press = null;
      if (!pr || pr.moved) return;
      const w = cam.getWorldPoint(p.x, p.y);
      const t = this.tileAt(w.x, w.y);
      if (t) this.cfg.onTileTap(t.id);
    });
    const release = () => { this.press = null; };
    this.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, release);
    this.input.on(Phaser.Input.Events.GAME_OUT, release);
    const relayout = () => this.relayout();
    this.scale.on(Phaser.Scale.Events.RESIZE, relayout);
    // 판에서 나가면 장면을 지운다(scene.remove: SHUTDOWN 없이 DESTROY). 어느 쪽이든 게임 전체의 크기 바뀜 알림을 뗀다
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, relayout));
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.scale.off(Phaser.Scale.Events.RESIZE, relayout));
    this.relayout();
    this.cfg.onReady(this);
  }

  update(time: number, delta: number): void {
    this.updateCamera(Math.min(delta, 100));
    this.bobPads(time);
    const tk = this.tokens[this.turnSeat];
    if (!tk || this.view.phase === 'ended') { this.marker.setVisible(false); return; }
    const bounce = Math.sin(time / 180) * this.cell * 0.08;
    this.marker.setVisible(true).setPosition(tk.root.x, tk.root.y + tk.hop.y - this.cell * (this.art ? 1.85 : 1.05) + bounce);
  }

  // ── 카메라 ────────────────────────────────────────
  /** 전체 지도 보기 켜고 끄기. 끄면 다시 말을 따라간다 */
  toggleOverview(on = !this.overview): boolean {
    this.overview = on;
    this.free = false;
    return on;
  }

  get isOverview(): boolean { return this.overview; }

  /** 이 자리의 말을 따라간다(손으로 옮겨 둔 카메라도 돌아온다) */
  private follow(seat: number): void {
    this.followSeat = seat;
    this.free = false;
  }

  /** 판(바다 한 줄까지)이 한 화면에 들어가는 배율 */
  private fitZoom(): number {
    const b = this.board;
    const w = (b.cols + 0.4) * this.cell;
    const h = (b.rows - 1.2) * this.cell;
    return Math.min(1, this.scale.width / w, this.scale.height / h);
  }

  private boardCenter(): { x: number; y: number } {
    const b = this.board;
    return { x: this.ox + (b.cols * this.cell) / 2, y: this.oy + ((b.rows - 1.4) * this.cell) / 2 };
  }

  /** 화면 가운데가 세계 밖을 보여 주지 않게 */
  private clampCenter(x: number, y: number, z: number): { x: number; y: number } {
    const hw = this.scale.width / (2 * z);
    const hh = this.scale.height / (2 * z);
    return {
      x: this.worldW <= hw * 2 ? this.worldW / 2 : Phaser.Math.Clamp(x, hw, this.worldW - hw),
      y: this.worldH <= hh * 2 ? this.worldH / 2 : Phaser.Math.Clamp(y, hh, this.worldH - hh),
    };
  }

  private updateCamera(dt: number): void {
    const cam = this.cameras.main;
    const W = this.scale.width;
    const H = this.scale.height;
    if (this.intro > 0) this.intro -= dt;
    const wide = this.overview || this.intro > 0;
    const zt = wide ? this.fitZoom() : 1;
    let z = cam.zoom + (zt - cam.zoom) * (1 - Math.exp(-dt / 200));
    if (Math.abs(z - zt) < 0.002) z = zt;
    if (z !== cam.zoom) cam.setZoom(z);
    const cur = { x: cam.scrollX + W / 2, y: cam.scrollY + H / 2 };
    let target = cur;
    let k = 1 - Math.exp(-dt / 150);
    if (wide) target = this.boardCenter();
    else if (this.free) k = 1;
    else {
      // 길은 대체로 위로 올라가므로 말을 화면 가운데보다 조금 아래에 두고 앞길을 더 보여 준다
      const tk = this.tokens[this.followSeat >= 0 ? this.followSeat : this.turnSeat] ?? this.tokens[0];
      if (tk) target = { x: tk.root.x, y: tk.root.y - this.cell * 0.5 - (H / z) * 0.1 };
    }
    const c = this.clampCenter(target.x, target.y, z);
    let nx = cur.x + (c.x - cur.x) * k;
    let ny = cur.y + (c.y - cur.y) * k;
    // 픽셀 그림이 흔들리지 않게 확대 1배에서는 정수 픽셀로
    if (z === 1) { nx = Math.round(nx); ny = Math.round(ny); }
    cam.setScroll(nx - W / 2, ny - H / 2);
  }

  /**
   * 이 자리 말(발밑)이 화면 높이의 어디쯤 보이는지(0 = 맨 위, 1 = 맨 아래). 카메라가 따라가는 중이면 다 따라간 뒤의 자리.
   * 판 위에 뜨는 창(주사위 등)을 말과 겹치지 않는 쪽에 두려고 쓴다
   */
  seatScreenY(seat: number): number | null {
    const tk = this.tokens[seat];
    if (!tk) return null;
    const cam = this.cameras.main;
    const H = this.scale.height;
    const wide = this.overview || this.intro > 0;
    const z = wide ? this.fitZoom() : this.free ? cam.zoom : 1;
    let cy: number;
    if (wide) cy = this.clampCenter(this.boardCenter().x, this.boardCenter().y, z).y;
    else if (this.free) cy = cam.scrollY + H / 2;
    else {
      const f = this.tokens[this.followSeat >= 0 ? this.followSeat : this.turnSeat] ?? tk;
      cy = this.clampCenter(f.root.x, f.root.y - this.cell * 0.5 - (H / z) * 0.1, z).y;
    }
    return (tk.root.y - (cy - H / (2 * z))) / (H / z);
  }

  /** 세계 좌표의 칸(발판 윗면 기준) */
  private tileAt(wx: number, wy: number): Tile | undefined {
    const x = Math.floor((wx - this.ox) / this.cell);
    const y = Math.floor((wy + this.lift - this.oy) / this.cell);
    return this.board.tiles.find((t) => t.x === x && t.y === y);
  }

  // ── 배치 ──────────────────────────────────────────
  private relayout(): void {
    const W = this.scale.width;
    const H = this.scale.height;
    const b = this.board;
    // 화면에 가로 6칸 남짓, 세로 7칸 남짓이 보이는 크기(큰 화면에서는 한 칸 96 CSS px까지)
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.cell = Math.max(24, Math.floor(Math.min(W / 6.4, H / 7.4, 96 * dpr)));
    this.lift = Math.round(this.cell * 0.12);
    this.ox = WORLD_MARGIN.x * this.cell;
    this.oy = WORLD_MARGIN.y * this.cell;
    this.worldW = (b.cols + WORLD_MARGIN.x * 2) * this.cell;
    this.worldH = (b.rows + WORLD_MARGIN.y * 2) * this.cell;
    this.S = this.cell / 40;
    this.buildStatic();
    this.buildTokens();
    this.syncTraps(this.view.traps);
    this.syncStory(true);
    this.drawMarker();
    this.setWeather(this.view.weather);
    if (this.hlTiles.length) this.highlight(this.hlTiles);
    if (this.warnAt) this.danger(this.warnAt);
    if (!this.camReady) {
      // 처음에는 판 전체를 보여 주고, 차례인 말 쪽으로 다가간다
      this.camReady = true;
      this.intro = 1200;
      const cam = this.cameras.main;
      const z = this.fitZoom();
      const c = this.clampCenter(this.boardCenter().x, this.boardCenter().y, z);
      cam.setZoom(z).setScroll(c.x - W / 2, c.y - H / 2);
    }
  }

  private tile(id: number): Tile { return this.board.tiles[id]; }
  private cx(t: Tile): number { return this.ox + (t.x + 0.5) * this.cell; }
  /** 발판 윗면 가운데 */
  private cy(t: Tile): number { return this.oy + (t.y + 0.5) * this.cell - this.lift; }
  /** 발판 위에서 캐릭터 발이 닿는 y */
  private fy(t: Tile): number { return this.cy(t) + this.cell * 0.2; }
  private fontPx(r: number): string { return `${Math.max(9, Math.round(this.cell * r))}px`; }

  private text(x: number, y: number, s: string, size: number, color = '#ffffff', stroke = '#1b2238'): Phaser.GameObjects.Text {
    return this.add.text(x, y, s, {
      fontFamily: FONT, fontStyle: 'bold', fontSize: this.fontPx(size), color, stroke, strokeThickness: Math.max(2, Math.round(this.cell * 0.08)),
    }).setOrigin(0.5);
  }

  private keep<T extends Phaser.GameObjects.GameObject>(o: T): T { this.statics.push(o); return o; }

  private buildStatic(): void {
    for (const o of this.statics) o.destroy();
    this.statics = [];
    if (this.art && this.mapInfo) this.buildMap(this.mapInfo);
    else this.buildPads();
    // 바탕(지형·집·나무)을 살짝 눌러 칸이 떠 보이게
    this.keep(this.add.rectangle(0, 0, this.worldW, this.worldH, SHADE.color, SHADE.alpha).setOrigin(0).setDepth(D.shade));
    this.buildTrack();
    this.buildBlocks();
    this.buildArrows();
    // 칸 표시
    const mg = this.keep(this.add.graphics().setDepth(D.mark));
    for (const t of this.board.tiles) this.drawMark(mg, t);
    this.buildPadObjects();
    for (const c of this.flagMarks.values()) c.destroy();
    this.flagMarks.clear();
    this.syncFlags(this.view.flags ?? []);
  }

  /** 판 지도(붐힐마을 village-map.ts, 다른 판 theme-maps.ts): 바닥·길 → 장식(발판·칸 표시와 말 아래) */
  private buildMap(info: Record<string, MapPieceInfo>): void {
    const { cell, ox, oy } = this;
    const b = this.board;
    const layout = mapLayout(b, worldView(b));
    for (const gc of layout.ground) {
      if (!info[gc.piece]) continue;
      // 1px 겹쳐 깔아 칸 사이 이음매가 보이지 않게 한다
      this.keep(this.add.image(ox + gc.x * cell, oy + gc.y * cell, MAP_KEY, `${gc.piece}:0`)
        .setOrigin(0).setDisplaySize(cell + 1, cell + 1).setDepth(D.ground));
    }
    for (const d of layout.deco) {
      const p = info[d.piece];
      if (!p) continue;
      const x = ox + d.fx * cell;
      const y = oy + d.fy * cell;
      const scale = (d.wc * cell) / p.w;
      const depth = D.deco + y;
      if (p.anim) {
        const sp = this.keep(this.add.sprite(x, y, MAP_KEY, `${d.piece}:0`).setOrigin(0.5, 1).setScale(scale).setFlipX(!!d.flip).setDepth(depth));
        sp.play({ key: `map:${d.piece}`, startFrame: Math.floor(Math.random() * p.anim.frames.length) });
      } else {
        this.keep(this.add.image(x, y, MAP_KEY, `${d.piece}:0`).setOrigin(0.5, 1).setScale(scale).setFlipX(!!d.flip).setDepth(depth));
      }
    }
  }

  /** 발판 색: 윗면, 옆면. 특수 칸은 진한 칸 색(윗면 가운데에는 흰 판을 깐다) */
  private blockColors(t: Tile): [top: number, side: number] {
    if (t.type === 'plain') return [0xf6ecd0, 0x8a6a40];
    // 운명 칸의 칸 색(흰색)은 흰 판과 겹쳐 회색으로
    const c = t.type === 'fate' ? 0x8a93a8 : this.tileColor(t);
    return [mix(c, 0xffffff, 0.08), mix(c, 0x10182a, 0.5)];
  }

  /** 칸 밑의 길 띠: 떨어진 칸들이 한 줄로 이어진 길로 보이게(전체 지도에서도 길이 읽힌다) */
  private buildTrack(): void {
    const { cell } = this;
    const g = this.keep(this.add.graphics().setDepth(D.track));
    const y = (t: Tile) => this.cy(t) + this.lift * 0.5;
    const band = (w: number, color: number) => {
      g.lineStyle(w, color, 1);
      for (const t of this.board.tiles) for (const n of t.next) g.lineBetween(this.cx(t), y(t), this.cx(this.tile(n)), y(this.tile(n)));
      // 꺾이는 곳이 비지 않게 칸마다 네모를 덧깐다
      g.fillStyle(color, 1);
      for (const t of this.board.tiles) g.fillRoundedRect(this.cx(t) - w / 2, y(t) - w / 2, w, w, w * 0.2);
    };
    band(cell * 1.04, TRACK.edge);
    band(cell * 0.9, TRACK.fill);
  }

  /**
   * 칸마다 도톰한 발판: 그림자 → 옆면 → 윗면. 모든 칸에 짙은 테두리.
   * 특수 칸은 높고 진한 칸 색 테두리 안에 흰 판(아이콘이 칸 색에 묻히지 않게), 기본 칸은 낮고 조금 작게 해 둘이 한눈에 갈린다.
   * 윗면 높이는 모두 같아 칸 표시·말 자리는 그대로다. 아래 줄이 위 줄을 덮도록 위에서부터
   */
  private buildBlocks(): void {
    const { cell, lift, ox, oy } = this;
    const g = this.keep(this.add.graphics().setDepth(D.block));
    const pad = Math.round(cell * 0.06);
    const r = cell * 0.15;
    const lw = Math.max(2, cell * 0.055);
    const box = (t: Tile) => {
      const plain = t.type === 'plain';
      const ins = pad + (plain ? Math.round(cell * 0.05) : 0);
      // below: 옆면 아래 끝(기본 칸은 얇게, 특수 칸은 두껍게)
      return { plain, x0: ox + t.x * cell + ins, y0: oy + t.y * cell + ins, w: cell - ins * 2, below: plain ? -lift * 0.45 : lift * 0.7 };
    };
    const tiles = [...this.board.tiles].sort((a, b) => a.y - b.y);
    for (const t of tiles) {
      const b = box(t);
      g.fillStyle(0x0b1a10, 0.3).fillRoundedRect(b.x0 + cell * 0.04, b.y0 + cell * 0.07, b.w, b.w, r);
      g.fillStyle(0x0b1a10, 0.35).fillRoundedRect(b.x0 + cell * 0.03, b.y0 + b.below + cell * 0.08, b.w, b.w, r);
    }
    for (const t of tiles) {
      const { plain, x0, y0, w, below } = box(t);
      const [top, side] = this.blockColors(t);
      g.fillStyle(side).fillRoundedRect(x0, y0 + below, w, w, r);
      g.lineStyle(lw, EDGE, 1).strokeRoundedRect(x0, y0 + below, w, w, r);
      g.fillStyle(top).fillRoundedRect(x0, y0 - lift, w, w, r);
      g.lineStyle(lw, EDGE, 1).strokeRoundedRect(x0, y0 - lift, w, w, r);
      if (!plain) {
        const m = w * 0.13;
        g.fillStyle(0xfffaf0, 1).fillRoundedRect(x0 + m, y0 - lift + m, w - m * 2, w - m * 2, r * 0.7);
      }
      g.fillStyle(0xffffff, plain ? 0.4 : 0.55).fillRoundedRect(x0 + w * 0.12, y0 - lift + w * 0.035, w * 0.76, Math.max(2, w * 0.05), Math.max(1, w * 0.025));
    }
  }

  private tileColor(t: Tile): number {
    const look = TILE_LOOK[t.type];
    if (t.type === 'warp') return WARP_COLOR[t.label ?? 'A'] ?? look.color;
    if (t.type === 'weather' && t.el) return ELEMENT_COLOR[t.el];
    // 깃발 칸(1:1 대결)은 칸에 그린 속성 색으로
    if (t.type === 'flag') return ELEMENT_COLOR[t.el ?? 'water'];
    return look.color;
  }

  /** 지형이 없을 때: 풀밭과 장식(길 띠는 buildTrack, 발판은 buildBlocks) */
  private buildPads(): void {
    const { cell, S, ox, oy } = this;
    const b = this.board;
    const W = this.worldW;
    const H = this.worldH;
    const onPath = new Set(b.tiles.map((t) => `${t.x},${t.y}`));
    const g = this.keep(this.add.graphics().setDepth(D.ground));

    // 바닥
    if (this.art) {
      this.keep(this.add.tileSprite(0, 0, W, H, kitKey('grass')).setOrigin(0).setTileScale(S).setDepth(D.ground - 1));
    } else {
      g.fillStyle(0x4f8a3a).fillRect(0, 0, W, H);
    }

    // 빈 칸 장식
    for (let y = 0; y < b.rows; y++) {
      for (let x = 0; x < b.cols; x++) {
        if (onPath.has(`${x},${y}`)) continue;
        // 키 큰 장식(나무·집)은 위 칸을 가리므로, 바로 위가 길이면 풀만 깐다
        const tall = !onPath.has(`${x},${y - 1}`);
        const pick = tall ? DECO[(x * 7 + y * 13 + ((x * y) % 5)) % DECO.length] : 'grass_alt';
        const px = ox + (x + 0.5) * cell;
        const feet = oy + (y + 1) * cell;
        if (!this.art) {
          if (pick === 'tree') g.fillStyle(0x2f6b2a).fillCircle(px, feet - cell * 0.45, cell * 0.32);
          else if (pick.startsWith('house')) {
            g.fillStyle(pick === 'house_red' ? 0xc84b3c : 0x3c6fc8).fillTriangle(px - cell * 0.4, feet - cell * 0.5, px + cell * 0.4, feet - cell * 0.5, px, feet - cell * 0.9);
            g.fillStyle(0xf1e3c6).fillRect(px - cell * 0.3, feet - cell * 0.5, cell * 0.6, cell * 0.42);
          }
          continue;
        }
        if (pick === 'grass_alt') {
          this.keep(this.add.image(ox + x * cell, oy + y * cell, kitKey('grass_alt')).setOrigin(0).setScale(S).setDepth(D.ground));
          continue;
        }
        const meta = this.kit!.tiles[pick];
        const o = kitOrigin(meta, 'feet');
        this.keep(this.add.image(px, feet, kitKey(pick), 0).setOrigin(o.x, o.y).setScale(S * 0.82).setDepth(D.deco + feet));
      }
    }
  }

  /**
   * 이어진 칸 사이 가운데의 작은 화살표(갈림길에서는 노랗게).
   * 둥근 판(1:1 대결)은 두 사람이 반대로 돌므로 자리 색 화살표 두 개를 길 양옆에 나란히 그린다
   */
  private buildArrows(): void {
    const { cell } = this;
    const g = this.keep(this.add.graphics().setDepth(D.arrow));
    const arrow = (from: Tile, to: Tile, color: number, side: number) => {
      const a = Phaser.Math.DegToRad(ANGLE[dirOf(from, to)]);
      const mx = (this.cx(from) + this.cx(to)) / 2 - Math.sin(a) * side * cell * 0.16;
      const my = (this.cy(from) + this.cy(to)) / 2 + Math.cos(a) * side * cell * 0.16;
      const r = cell * (side ? 0.09 : 0.11);
      const pt = (dx: number, dy: number): [number, number] => [mx + dx * Math.cos(a) - dy * Math.sin(a), my + dx * Math.sin(a) + dy * Math.cos(a)];
      const [p1, p2, p3] = [pt(r, 0), pt(-r, -r), pt(-r, r)];
      g.fillStyle(color, 1).fillTriangle(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
      g.lineStyle(Math.max(1, cell * 0.03), 0x1b2238, 0.85).strokeTriangle(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
    };
    const dirs = this.board.ring ? this.board.dirs ?? [1] : null;
    for (const t of this.board.tiles) {
      for (const n of t.next) {
        if (!dirs) { arrow(t, this.tile(n), t.next.length > 1 ? 0xffe14d : 0xffffff, 0); continue; }
        // 둥근 판: 앞으로 도는 자리(번호가 커지는 쪽)와 거꾸로 도는 자리
        dirs.forEach((d, seat) => {
          const color = SEAT_COLORS[this.tintOf(seat)];
          if (d > 0) arrow(t, this.tile(n), color, 1);
          else arrow(this.tile(n), t, color, 1);
        });
      }
    }
  }

  private star(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, points: number, inner: number, color: number): void {
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i < points * 2; i++) {
      const rr = i % 2 ? r * inner : r;
      const a = -Math.PI / 2 + (i * Math.PI) / points;
      pts.push(new Phaser.Math.Vector2(x + Math.cos(a) * rr, y + Math.sin(a) * rr));
    }
    g.fillStyle(color).fillPoints(pts, true);
  }

  private iconAt(name: string, x: number, y: number, size: number): boolean {
    if (!this.art || !this.textures.exists(iconKey(name))) return false;
    const img = this.add.image(x, y, iconKey(name));
    img.setScale(size / Math.max(img.width, img.height)).setDepth(D.mark + 1);
    this.keep(img);
    return true;
  }

  /** 이 칸에 세울 발판 물건의 그림 키(그림이 없거나 특수 칸이 아니면 null: 칸 안 표시를 그린다) */
  private padOf(t: Tile): string | null {
    if (!this.art || !isPadType(t.type)) return null;
    const key = padKey(t.type);
    return this.textures.exists(key) ? key : null;
  }

  /**
   * 발판 물건: 특수 칸의 색 판 위에 붐힐 물건을 세운다(칸 안 작은 표시 대신). 발 밑에 그림자.
   * 물건은 둥실거리는 높이까지 합쳐 발판 윗면(한 칸의 0.88) 안 PAD_BOX 상자에 들어가게 줄이고, 그 상자를 칸 가운데에 둔다
   * (발판 밖으로 나가지 않는다. 둘레에 칸 색 테두리가 보인다).
   * 물풍선 함정(fy+0.2)·말(fy+0.5)보다 뒤
   */
  private buildPadObjects(): void {
    const { cell } = this;
    const box = cell * PAD_BOX;
    const travel = cell * PAD_BOB;
    this.pads = [];
    for (const t of this.board.tiles) {
      const key = this.padOf(t);
      if (!key) continue;
      this.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
      const x = this.cx(t);
      const depth = this.fy(t) + 0.1;
      const im = this.keep(this.add.image(x, 0, key).setOrigin(0.5, 1).setDepth(depth));
      im.setScale(Math.min((box - travel) / im.height, box / im.width));
      // 둥실 범위(쉴 때 ~ travel 만큼 위)를 합친 상자의 가운데가 칸 가운데
      const y = this.cy(t) + (im.displayHeight + travel) / 2;
      im.setY(y);
      const sh = this.keep(this.add.ellipse(x, y - cell * 0.02, Math.min(im.displayWidth, cell * 0.5), cell * 0.1, 0x000000, 0.28).setDepth(depth - 0.01));
      this.pads.push({ im, sh, y, phase: t.id * 0.9, tile: t.id });
    }
  }

  /** 발판 물건이 위아래로 둥실거린다(쉴 때 자리에서 PAD_BOB 칸만큼 위까지). 떠오르면 그림자가 조금 작아진다 */
  private bobPads(time: number): void {
    if (!this.pads.length) return;
    const travel = this.cell * PAD_BOB;
    for (const p of this.pads) {
      const k = (1 - Math.cos(time / 260 + p.phase)) / 2;
      p.im.setY(p.y - travel * k);
      p.sh.setScale(1 - 0.15 * k);
    }
  }

  private drawMark(g: Phaser.GameObjects.Graphics, t: Tile): void {
    if (this.padOf(t)) return;
    const { cell } = this;
    const x = this.cx(t);
    const y = this.cy(t);
    const look = TILE_LOOK[t.type];
    const badge = (color: number, label: string, size = 0.32) => {
      g.fillStyle(color).fillCircle(x, y, cell * 0.28);
      g.lineStyle(Math.max(1, cell * 0.04), 0xffffff, 0.95).strokeCircle(x, y, cell * 0.28);
      if (label) this.keep(this.text(x, y, label, size).setDepth(D.mark + 1));
    };
    switch (t.type) {
      case 'start': {
        // 둥근 판은 자리마다 출발 칸이 달라 그 자리 색으로 칠한다
        const seat = this.board.starts?.indexOf(t.id) ?? -1;
        const color = this.board.ring && seat >= 0 ? SEAT_COLORS[this.tintOf(seat)] : look.color;
        g.fillStyle(color).fillRoundedRect(x - cell * 0.4, y - cell * 0.2, cell * 0.8, cell * 0.4, cell * 0.1);
        g.lineStyle(Math.max(1, cell * 0.03), 0xffffff, 0.9).strokeRoundedRect(x - cell * 0.4, y - cell * 0.2, cell * 0.8, cell * 0.4, cell * 0.1);
        this.keep(this.text(x, y, '출발', 0.26).setDepth(D.mark + 1));
        break;
      }
      case 'goal': {
        const n = 4;
        const sz = (cell * 0.76) / n;
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          g.fillStyle((i + j) % 2 ? 0x222222 : 0xffffff).fillRect(x - cell * 0.38 + i * sz, y - cell * 0.38 + j * sz, sz, sz);
        }
        this.keep(this.text(x, y, '골', 0.4, '#ffd84a').setDepth(D.mark + 1));
        break;
      }
      case 'item': {
        if (this.iconAt('tile_item', x, y, cell * 0.56)) break;
        const s = cell * 0.46;
        g.fillStyle(look.color).fillRect(x - s / 2, y - s / 2 + s * 0.12, s, s * 0.88);
        g.fillStyle(0xd8443c).fillRect(x - s * 0.08, y - s / 2, s * 0.16, s).fillRect(x - s / 2, y - s * 0.02, s, s * 0.16);
        break;
      }
      case 'bless': {
        g.fillStyle(look.color).fillCircle(x, y, cell * 0.28);
        this.star(g, x, y, cell * 0.22, 4, 0.35, 0xffffff);
        break;
      }
      case 'curse': {
        if (this.iconAt('tile_curse', x, y, cell * 0.6)) break;
        badge(look.color, '심', 0.3);
        break;
      }
      case 'boost': {
        g.fillStyle(look.color).fillRoundedRect(x - cell * 0.34, y - cell * 0.24, cell * 0.68, cell * 0.48, cell * 0.12);
        if (this.board.ring) {
          // 둥근 판은 두 사람이 반대로 도니 화살표 없이 '앞으로 +n'
          this.keep(this.text(x, y, `+${t.n ?? 3}`, 0.3, '#e6fbff').setDepth(D.mark + 1));
          break;
        }
        const next = this.tile(t.next[0]);
        this.keep(this.text(x, y - cell * 0.04, '>>', 0.3).setAngle(ANGLE[dirOf(t, next)]).setDepth(D.mark + 1));
        this.keep(this.text(x + cell * 0.2, y + cell * 0.2, `+${t.n ?? 3}`, 0.2, '#e6fbff').setDepth(D.mark + 2));
        break;
      }
      case 'jail': {
        if (this.art) {
          const meta = this.kit!.effects.trap_bubble;
          const o = kitOrigin(meta, 'feet');
          this.keep(this.add.image(x, this.fy(t), kitKey('trap_bubble'), 0).setOrigin(o.x, o.y).setScale(this.S * 0.62).setDepth(D.mark + 1));
        } else {
          g.fillStyle(0x9fd8ff, 0.5).fillCircle(x, y, cell * 0.3);
          g.lineStyle(Math.max(1, cell * 0.05), 0x2f6fd0).strokeCircle(x, y, cell * 0.3);
        }
        const bars = this.keep(this.add.graphics().setDepth(D.mark + 2));
        bars.lineStyle(Math.max(1, cell * 0.04), 0x1b2238, 0.85);
        for (const dx of [-0.12, 0, 0.12]) bars.lineBetween(x + dx * cell, y - cell * 0.2, x + dx * cell, y + cell * 0.2);
        break;
      }
      case 'warp': {
        const c = WARP_COLOR[t.label ?? 'A'] ?? look.color;
        g.fillStyle(c).fillCircle(x, y, cell * 0.3);
        g.lineStyle(Math.max(1, cell * 0.035), 0xffffff, 0.7).strokeCircle(x, y, cell * 0.21).strokeCircle(x, y, cell * 0.12);
        this.keep(this.text(x, y, t.label ?? '', 0.3).setDepth(D.mark + 1));
        break;
      }
      case 'fate': {
        // 붐힐 주사위 두 개(구르는 것·멈춘 것)
        if (this.art && diceReady(this)) {
          const s = cell * 0.44;
          this.iconAt(DIE_ROLL[0], x - s * 0.36, y - s * 0.24, s);
          this.iconAt(DIE_REST, x + s * 0.36, y + s * 0.22, s);
          break;
        }
        badge(0x8a93a8, look.glyph, 0.3);
        break;
      }
      case 'gauge': {
        g.fillStyle(look.color).fillCircle(x, y, cell * 0.28);
        this.star(g, x, y, cell * 0.22, 5, 0.45, 0xffd84a);
        break;
      }
      case 'lucky': {
        g.lineStyle(Math.max(1, cell * 0.045), look.color);
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          g.lineBetween(x + Math.cos(a) * cell * 0.2, y + Math.sin(a) * cell * 0.2, x + Math.cos(a) * cell * 0.32, y + Math.sin(a) * cell * 0.32);
        }
        g.fillStyle(look.color).fillCircle(x, y, cell * 0.16);
        break;
      }
      case 'unlucky': {
        g.fillStyle(look.color);
        g.fillCircle(x - cell * 0.13, y + cell * 0.04, cell * 0.13).fillCircle(x + cell * 0.04, y - cell * 0.06, cell * 0.17).fillCircle(x + cell * 0.18, y + cell * 0.06, cell * 0.11);
        g.fillRect(x - cell * 0.13, y + cell * 0.04, cell * 0.31, cell * 0.13);
        g.lineStyle(Math.max(1, cell * 0.03), 0x4a90d9);
        for (const dx of [-0.1, 0.04, 0.16]) g.lineBetween(x + dx * cell, y + cell * 0.22, x + (dx - 0.04) * cell, y + cell * 0.32);
        break;
      }
      case 'weather': {
        const el = t.el ?? 'water';
        badge(ELEMENT_COLOR[el], ELEMENT_NAMES[el], ELEMENT_NAMES[el].length > 1 ? 0.2 : 0.3);
        break;
      }
      case 'arena': {
        g.fillStyle(look.color, 0.35).fillRoundedRect(x - cell * 0.38, y - cell * 0.38, cell * 0.76, cell * 0.76, cell * 0.12);
        if (this.iconAt('tile_arena', x, y, cell * 0.52)) break;
        badge(look.color, 'VS', 0.24);
        break;
      }
      case 'joker': {
        if (this.iconAt('tile_joker', x, y, cell * 0.58)) break;
        badge(look.color, '?', 0.38);
        break;
      }
      case 'flag': {
        // 바닥: 속성 색 판(깃발 그림은 syncFlags 가 위에 올린다)
        const c = ELEMENT_COLOR[t.el ?? 'water'];
        g.fillStyle(c, 0.4).fillRoundedRect(x - cell * 0.4, y - cell * 0.4, cell * 0.8, cell * 0.8, cell * 0.14);
        g.lineStyle(Math.max(1, cell * 0.04), c, 1).strokeRoundedRect(x - cell * 0.4, y - cell * 0.4, cell * 0.8, cell * 0.8, cell * 0.14);
        break;
      }
      default:
        break;
    }
  }

  // ── 속성 깃발(1:1 대결) ─────────────────────────────────
  private syncFlags(flags: FlagState[]): void {
    for (const f of flags) {
      const have = this.flagMarks.get(f.tile);
      if (have && have.getData('side') === f.side) continue;
      this.drawFlag(f);
    }
  }

  /** 깃발 한 개: 붐힐 깃발 그림(차지한 편의 색, 아무도 없으면 회색) + 속성 글자 */
  private drawFlag(f: FlagState, pop = false): Phaser.GameObjects.Container {
    this.flagMarks.get(f.tile)?.destroy();
    const t = this.tile(f.tile);
    const { cell } = this;
    const x = this.cx(t);
    const y = this.cy(t);
    const c = this.add.container(x, y - cell * 0.06).setDepth(D.mark + 3).setData('side', f.side);
    const color = f.side === null ? 0xb8bcc8 : SEAT_COLORS[f.side];
    const key = iconKey(FLAG_ICON(f.side));
    if (this.art && this.textures.exists(key)) {
      const img = this.add.image(0, 0, key);
      img.setScale((cell * 0.6) / Math.max(img.width, img.height));
      c.add(img);
    } else {
      // 그림이 없는 예전 에셋: 깃대와 삼각 깃발
      const g = this.add.graphics();
      g.lineStyle(Math.max(2, cell * 0.05), 0x5a4630).lineBetween(-cell * 0.16, -cell * 0.26, -cell * 0.16, cell * 0.26);
      g.fillStyle(color).fillTriangle(-cell * 0.14, -cell * 0.26, cell * 0.24, -cell * 0.12, -cell * 0.14, cell * 0.02);
      g.lineStyle(Math.max(1, cell * 0.03), 0xffffff, 0.9).strokeTriangle(-cell * 0.14, -cell * 0.26, cell * 0.24, -cell * 0.12, -cell * 0.14, cell * 0.02);
      c.add(g);
    }
    const el = t.el ?? 'water';
    const r = cell * 0.15;
    c.add(this.add.circle(cell * 0.24, cell * 0.22, r, ELEMENT_COLOR[el]).setStrokeStyle(Math.max(1, cell * 0.03), 0xffffff));
    c.add(this.text(cell * 0.24, cell * 0.22, ELEMENT_NAMES[el], ELEMENT_NAMES[el].length > 1 ? 0.13 : 0.18));
    this.flagMarks.set(f.tile, c);
    if (pop) this.tweens.add({ targets: c, scale: { from: 1.6, to: 1 }, duration: 380, ease: 'Back.easeOut' });
    return c;
  }

  /** 깃발을 차지함(연출) */
  setFlag(tile: number, side: number): void {
    const f = (this.view.flags ?? []).find((x) => x.tile === tile);
    if (!f) return;
    f.side = side;
    this.drawFlag(f, true);
  }

  private drawMarker(): void {
    const c = this.cell;
    this.marker.clear();
    this.marker.fillStyle(0xffffff).fillTriangle(-c * 0.2, -c * 0.16, c * 0.2, -c * 0.16, 0, c * 0.12);
    this.marker.lineStyle(Math.max(1, c * 0.04), 0x1b2238).strokeTriangle(-c * 0.2, -c * 0.16, c * 0.2, -c * 0.16, 0, c * 0.12);
  }

  /** 날씨: 보드 전체에 옅은 빛깔 */
  setWeather(el: Element | null): void {
    this.view.weather = el;
    this.sky?.destroy();
    this.sky = null;
    if (!el) return;
    this.sky = this.add.rectangle(0, 0, this.worldW, this.worldH, ELEMENT_COLOR[el], 0.1).setOrigin(0).setDepth(D.hl - 1);
  }

  // ── 말(공격 자리 캐릭터) ─────────────────────────────
  private buildTokens(): void {
    const old = new Map(this.tokens.map((t) => [t.seat, t]));
    for (const t of this.tokens) t.root.destroy();
    this.tokens = this.view.players.map((p) => {
      const prev = old.get(p.seat);
      return this.makeToken(p.seat, p.team[0].id, prev ? prev.tile : p.tile, prev?.facing ?? 'down');
    });
    this.placeTokens();
    this.syncStatus();
  }

  private makeToken(seat: number, char: CharId, tile: number, facing: Dir): Token {
    const { cell, S } = this;
    const root = this.add.container(0, 0);
    // 받침은 발바닥 높이에(원본 그림은 발바닥이 칸 바닥보다 조금 위라 그만큼 올린다)
    const baseY = this.art ? -soleLift(this.kit!.characters[char]) * S * 0.95 + S : -cell * 0.02;
    const tint = this.tintOf(seat);
    const mine = seat === this.cfg.me;
    const base = this.add.ellipse(0, baseY, cell * 0.66, cell * 0.26, SEAT_COLORS[tint], 0.95)
      .setStrokeStyle(Math.max(1, cell * (mine ? 0.07 : 0.04)), mine ? 0xffd84a : 0xffffff, 0.95);
    const hop = this.add.container(0, 0);
    root.add([base, hop]);
    let body: Phaser.GameObjects.Sprite | null = null;
    const look = this.art ? teamChar(this, char, tint, this.cfg.looks?.[seat]?.wear?.[char]) : char;
    if (this.art) {
      const meta = charMeta(this, look, char);
      const o = kitOrigin(meta, 'feet');
      body = this.add.sprite(0, 0, kitKey(look), 0).setOrigin(o.x, o.y).setScale(S * 0.95);
      hop.add(body);
    } else {
      hop.add(this.add.circle(0, -cell * 0.36, cell * 0.3, SEAT_COLORS[tint]).setStrokeStyle(Math.max(1.5, cell * 0.06), 0xffffff));
      hop.add(this.text(0, -cell * 0.36, String(seat + 1), 0.34));
    }
    const tag = this.text(0, -cell * (this.art ? 1.45 : 0.8), '', 0.22, '#cfe6ff').setVisible(false);
    root.add(tag);
    const tk: Token = { seat, char, look, root, hop, base, body, bubble: null, tag, tile, facing, moving: false };
    this.idle(tk);
    return tk;
  }

  private idle(tk: Token): void {
    if (this.view.players[tk.seat]?.out) return;
    if (tk.body?.active && !tk.bubble) tk.body.play(`${tk.look}:idle_${tk.facing}`, true);
  }

  private walk(tk: Token, dir: Dir): void {
    tk.facing = dir;
    if (tk.body?.active && !tk.bubble) tk.body.play(`${tk.look}:walk_${dir}`, true);
  }

  /** 색 번호: 개인전은 자리, 팀전은 편 */
  private tintOf(seat: number): number { return this.view.players[seat]?.side ?? seat; }

  /** 같은 칸에 여럿이면 옆으로 나란히 */
  private placeTokens(): void {
    const groups = new Map<number, Token[]>();
    for (const tk of this.tokens) {
      if (tk.moving) continue;
      const list = groups.get(tk.tile) ?? [];
      list.push(tk);
      groups.set(tk.tile, list);
    }
    for (const [id, list] of groups) {
      const t = this.tile(id);
      list.forEach((tk, i) => {
        const dx = (i - (list.length - 1) / 2) * this.cell * (list.length > 4 ? 0.26 : 0.34);
        tk.root.setPosition(this.cx(t) + dx, this.fy(t)).setDepth(this.fy(t) + 0.5 + i * 0.01);
      });
    }
  }

  /** 탈락·감옥·함정·부엉이 표시 */
  private syncStatus(): void {
    for (const tk of this.tokens) {
      const p = this.view.players[tk.seat];
      if (!p) continue;
      let tag = '';
      let color = '#cfe6ff';
      if (p.out) { tag = '탈락'; color = '#ff9a9a'; }
      else if (p.jail > 0) tag = `감옥 ${p.jail}`;
      else if (p.skip > 0) tag = `쉼 ${p.skip}`;
      else if (p.peace > 0) { tag = `부엉이 ${p.peace}`; color = '#ffe9a0'; }
      tk.tag.setText(tag).setColor(color).setVisible(!!tag && !p.finished);
      const held = !p.out && (p.jail > 0 || p.skip > 0);
      if (held && !tk.bubble) this.addBubble(tk, false);
      if (!held && tk.bubble) this.popBubble(tk, true);
      tk.root.setAlpha(p.out ? 0.4 : 1);
      if (p.out && tk.body?.active) { tk.body.stop(); tk.body.setFrame(0); }
    }
  }

  private addBubble(tk: Token, animate: boolean): void {
    if (tk.bubble) return;
    const { cell, S } = this;
    if (this.art) {
      const meta = this.kit!.effects.trap_bubble;
      const o = kitOrigin(meta, 'feet');
      const b = this.add.sprite(0, 0, kitKey('trap_bubble'), 0).setOrigin(o.x, o.y).setScale(S * 0.95);
      b.play('trap_bubble:trap');
      tk.root.add(b);
      tk.bubble = b;
      if (tk.body?.active) tk.body.play(`${tk.look}:trapped`, true);
    } else {
      const b = this.add.circle(0, -cell * 0.4, cell * 0.44).setStrokeStyle(Math.max(2, cell * 0.07), 0x9fd8ff).setFillStyle(0x9fd8ff, 0.25);
      tk.root.add(b);
      tk.bubble = b;
    }
    if (animate) {
      const b = tk.bubble as unknown as Phaser.GameObjects.Components.Transform;
      const sx = b.scaleX;
      b.setScale(sx * 0.2);
      this.tweens.add({ targets: tk.bubble, scaleX: sx, scaleY: sx, duration: 220, ease: 'Back.easeOut' });
    }
  }

  private popBubble(tk: Token, rescue: boolean): void {
    const b = tk.bubble;
    if (!b) return;
    tk.bubble = null;
    if (this.art && b instanceof Phaser.GameObjects.Sprite) {
      b.play(rescue ? 'trap_bubble:pop_rescue' : 'trap_bubble:pop_die');
      b.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => b.destroy());
      this.time.delayedCall(600, () => { if (b.active) b.destroy(); });
    } else b.destroy();
    this.idle(tk);
  }

  // ── 상태 맞추기 ──────────────────────────────────────
  /** 서버 상태로 화면을 맞춘다(애니메이션 없음) */
  sync(view: GameView): void {
    this.view = structuredClone(view);
    for (const tk of this.tokens) {
      const p = view.players[tk.seat];
      tk.moving = false;
      tk.tile = p.tile;
      tk.root.setScale(1);
      this.idle(tk);
    }
    this.placeTokens();
    this.syncStatus();
    this.syncTraps(view.traps);
    this.syncStory(false);
    this.syncFlags(this.view.flags ?? []);
    this.setWeather(view.weather);
    this.turnSeat = view.phase === 'ended' ? -1 : view.turn;
    // 연출이 끝나면 차례인 말을 따라간다(다시 접속했을 때도)
    this.followSeat = -1;
  }

  setTurn(seat: number): void {
    this.turnSeat = seat;
    this.follow(seat);
  }

  private syncTraps(traps: Trap[]): void {
    const want = new Map(traps.map((t) => [t.tile, t]));
    for (const [tile, c] of this.traps) {
      if (!want.has(tile)) { c.destroy(); this.traps.delete(tile); }
    }
    for (const t of traps) if (!this.traps.has(t.tile)) this.placeTrap(t.tile, t.owner);
  }

  placeTrap(tile: number, owner: number): void {
    this.traps.get(tile)?.destroy();
    const t = this.tile(tile);
    const { cell, S } = this;
    const c = this.add.container(this.cx(t) + cell * 0.22, this.fy(t) - cell * 0.02).setDepth(this.fy(t) + 0.2);
    if (this.art) {
      // 놓은 사람이 고른 물풍선(꾸미기). 그림이 없으면 기본 물풍선
      const skin = bombArt(this, this.cfg.looks?.[owner]?.bomb);
      const meta = skin?.meta ?? this.kit!.effects.balloon;
      const name = skin?.name ?? 'balloon';
      const o = kitOrigin(meta, 'feet');
      const s = this.add.sprite(0, 0, kitKey(name), 0).setOrigin(o.x, o.y).setScale(S * 0.62);
      s.play({ key: `${name}:idle`, startFrame: tile % meta.frame_count });
      c.add(s);
    } else {
      c.add(this.add.circle(0, -cell * 0.2, cell * 0.18, 0x3d7dff).setStrokeStyle(Math.max(1, cell * 0.04), 0xffffff));
    }
    c.add(this.add.circle(cell * 0.14, -cell * 0.05, cell * 0.07, SEAT_COLORS[this.tintOf(owner)]).setStrokeStyle(1, 0xffffff));
    this.traps.set(tile, c);
  }

  removeTrap(tile: number): void {
    this.traps.get(tile)?.destroy();
    this.traps.delete(tile);
  }

  // ── 이야기 판: 몬스터·보스·물폭탄 ─────────────────────
  /** 판 위 몬스터와 물폭탄을 상태에 맞춘다. all 이면(화면 크기가 바뀜) 다시 만든다 */
  private syncStory(all: boolean): void {
    const st = this.view.story;
    const want = new Map((st?.mons ?? []).map((m) => [m.id, m]));
    for (const [id, mk] of this.mons) {
      const m = want.get(id);
      if (all || !m || m.tile !== mk.tile) { this.tweens.killTweensOf(mk.root); mk.root.destroy(); this.mons.delete(id); }
    }
    for (const m of want.values()) {
      const mk = this.mons.get(m.id);
      if (!mk) this.makeMon(m);
      else {
        mk.root.setPosition(this.cx(this.tile(m.tile)), this.fy(this.tile(m.tile)));
        // 변신 연출을 건너뛰었으면(화면이 꺼져 있었다) 모습만 맞춘다
        if (mk.form !== (m.form ?? 1)) { mk.form = m.form ?? 1; this.monIdle(mk); }
        this.setMonHp(m.id, m.hp ?? 0, m.maxHp ?? 0, false);
      }
    }
    if (all || !st?.bomb || st.bomb.tile !== this.bombTile()) this.setBomb(st?.bomb?.tile ?? null);
    this.hidePads();
  }

  /** 몬스터가 선 특수 칸은 발판 물건을 숨긴다(겹쳐 보이지 않게) */
  private hidePads(): void {
    const taken = new Set([...this.mons.values()].map((m) => m.tile));
    for (const p of this.pads) { p.im.setVisible(!taken.has(p.tile)); p.sh.setVisible(!taken.has(p.tile)); }
  }

  private makeMon(m: Monster): void {
    const t = this.tile(m.tile);
    const { cell } = this;
    const boss = !!m.boss;
    const root = this.add.container(this.cx(t), this.fy(t)).setDepth(this.fy(t) + 0.45);
    const info = this.monInfo?.[m.kind];
    let body: Phaser.GameObjects.Sprite | null = null;
    let top: number;
    if (this.art && info?.stand) {
      const st = info.stand;
      // 졸개는 발판 한 칸 안(폭 0.8칸), 보스는 골 칸 위에 크게(폭 1.5칸)
      const scale = boss ? (cell * 1.5) / st.w : Math.min(this.S * 0.95, (cell * 0.8) / st.w);
      const act = boss ? ((m.form ?? 1) >= 2 && info.anims.idle2 ? 'idle2' : 'idle') : 'walk';
      root.add(this.add.ellipse(0, -cell * 0.02, st.w * scale * 0.85, cell * (boss ? 0.3 : 0.16), 0x000000, 0.3));
      body = this.add.sprite(0, 0, MON_KEY, `${m.kind}_${act}:0`).setOrigin(st.x / info.w, st.y / info.h).setScale(scale);
      body.play({ key: `mon:${m.kind}_${act}`, startFrame: m.id % Math.max(1, info.anims[act]?.frames.length ?? 1) });
      root.add(body);
      top = st.h * scale;
    } else {
      const r = cell * (boss ? 0.55 : 0.28);
      root.add(this.add.circle(0, -r, r, MON_COLOR[m.kind] ?? 0x9a5ad8).setStrokeStyle(Math.max(1.5, cell * 0.05), 0x1b2238));
      root.add(this.text(0, -r, boss ? '보스' : '!', boss ? 0.3 : 0.32));
      top = r * 2;
    }
    let hp: MonMark['hp'] = null;
    if (boss) {
      const w = cell * 1.3;
      const h = cell * 0.17;
      const y = -top - cell * 0.18;
      root.add(this.add.rectangle(0, y, w + cell * 0.08, h + cell * 0.08, 0x1b2238).setStrokeStyle(Math.max(1, cell * 0.03), 0xffffff));
      const fill = this.add.rectangle(-w / 2, y, w, h, 0xff4a4a).setOrigin(0, 0.5);
      const label = this.text(0, y - cell * 0.24, '', 0.22, '#ffe0e0');
      root.add([fill, label]);
      hp = { fill, w, label };
    }
    const mk: MonMark = { id: m.id, kind: m.kind, boss, form: m.form ?? 1, tile: m.tile, root, body, hp };
    this.mons.set(m.id, mk);
    if (boss) this.setMonHp(m.id, m.hp ?? 0, m.maxHp ?? 0, false);
  }

  /** 보스 체력 막대 */
  setMonHp(id: number, hp: number, max: number, animate = true): void {
    const bar = this.mons.get(id)?.hp;
    if (!bar || max <= 0) return;
    const w = Math.max(0, bar.w * Math.min(1, hp / max));
    bar.label.setText(`체력 ${hp}/${max}`);
    this.tweens.killTweensOf(bar.fill);
    if (animate) this.tweens.add({ targets: bar.fill, width: w, duration: 400, ease: 'Cubic.easeOut' });
    else bar.fill.width = w;
  }

  /** 두 번째 모습이면 그 모습의 동작(이름 끝 2, 있을 때만) */
  private monAct(mk: MonMark, act: string): string {
    return mk.form >= 2 && this.anims.exists(`mon:${mk.kind}_${act}2`) ? `${act}2` : act;
  }

  private monAnim(mk: MonMark, act0: string, back0: string): void {
    const body = mk.body;
    const act = this.monAct(mk, act0);
    const back = this.monAct(mk, back0);
    if (!body?.active || !this.anims.exists(`mon:${mk.kind}_${act}`)) return;
    body.play(`mon:${mk.kind}_${act}`);
    body.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => { if (body.active && this.anims.exists(`mon:${mk.kind}_${back}`)) body.play(`mon:${mk.kind}_${back}`); });
  }

  /** 가만히 있는 동작(보스는 숨쉬기, 졸개는 제자리 걸음)으로 */
  private monIdle(mk: MonMark): void {
    const key = `mon:${mk.kind}_${mk.boss ? this.monAct(mk, 'idle') : 'walk'}`;
    if (mk.body?.active && this.anims.exists(key)) mk.body.play(key);
  }

  /**
   * 보스 변신(두 번째 모습): 화면이 흔들리고 변신 동작 → 두 번째 모습 숨쉬기, 체력 막대가 다시 찬다.
   * 대왕골렘: 나무 몸 → 파랗게 빛나는 돌 몸
   */
  async monChange(id: number, hp: number, max: number, ms: number): Promise<void> {
    const mk = this.mons.get(id);
    if (!mk) return;
    const body = mk.body;
    this.cameras.main.shake(Math.min(500, ms * 0.25), 0.008);
    sfx('warp');
    const key = `mon:${mk.kind}_change`;
    if (body?.active && this.anims.exists(key)) {
      body.play(key);
      await Promise.race([
        new Promise<void>((r) => body.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => r())),
        wait(ms * 0.9),
      ]);
    } else {
      this.splash(mk.tile);
      await wait(ms * 0.5);
    }
    mk.form = 2;
    this.monIdle(mk);
    sfx('boost');
    this.floatTile(mk.tile, '변신!', '#9fe3ff');
    this.setMonHp(id, hp, max);
    await wait(ms * 0.1);
  }

  /** 몬스터와 마주침: 말과 몬스터가 칸 양쪽으로 비켜 서서 부딪친다 */
  async monClash(seat: number, id: number, ms: number): Promise<void> {
    const tk = this.tokens[seat];
    const mk = this.mons.get(id);
    if (!tk || !mk) return;
    const t = this.tile(mk.tile);
    tk.tile = mk.tile;
    tk.moving = false;
    this.follow(seat);
    const gap = this.cell * (mk.boss ? 0.62 : 0.3);
    const x = this.cx(t);
    tk.root.setPosition(x - gap, this.fy(t));
    tk.facing = 'right';
    if (tk.body?.active) tk.body.play(`${tk.look}:walk_right`, true);
    if (mk.boss) this.monAnim(mk, 'anger', 'idle');
    await Promise.all([
      this.tween({ targets: mk.root, x: x + gap * (mk.boss ? 0.25 : 0.6), duration: ms * 0.25, ease: 'Quad.easeOut' }),
      wait(ms * 0.25),
    ]);
    const d = this.cell * 0.16;
    await Promise.all([
      this.tween({ targets: tk.root, x: tk.root.x + d, duration: ms * 0.18, yoyo: true, ease: 'Quad.easeIn' }),
      this.tween({ targets: mk.root, x: mk.root.x - d, duration: ms * 0.18, yoyo: true, ease: 'Quad.easeIn' }),
    ]);
    this.splash(mk.tile);
    sfx('clash');
    this.cameras.main.shake(Math.min(220, ms * 0.3), 0.006);
    this.idle(tk);
  }

  /** 싸움 결과: 이기면 몬스터가 맞고(보스는 체력이 준다), 지면 몬스터가 때리고 내 말이 빨갛게 */
  monResult(seat: number, id: number, win: boolean, hp?: { hp: number; max: number }): void {
    const mk = this.mons.get(id);
    if (!mk) return;
    if (win) {
      if (mk.boss) this.monAnim(mk, 'hit', 'idle');
      const body = mk.body;
      if (body?.active) { body.setTint(0xff8080); this.time.delayedCall(320, () => { if (body.active) body.clearTint(); }); }
      this.tweens.add({ targets: mk.root, x: mk.root.x + this.cell * 0.08, duration: 50, yoyo: true, repeat: 3 });
      if (hp) this.setMonHp(id, hp.hp, hp.max);
    } else {
      if (mk.boss) this.monAnim(mk, 'attack', 'idle');
      else this.tweens.add({ targets: mk.root, y: mk.root.y - this.cell * 0.2, duration: 140, yoyo: true, ease: 'Quad.easeOut' });
      this.hurt(seat);
    }
  }

  /** 몬스터가 제자리(칸 가운데)로 돌아간다(싸움에 져서 내 말이 밀려난 뒤) */
  monHome(id: number): void {
    const mk = this.mons.get(id);
    if (!mk) return;
    this.tweens.add({ targets: mk.root, x: this.cx(this.tile(mk.tile)), duration: 300, ease: 'Quad.easeOut' });
  }

  /** 몬스터가 쓰러진다: 쓰러지는 동작 → 흐려지며 사라진다 */
  async monDown(id: number, ms: number): Promise<void> {
    const mk = this.mons.get(id);
    if (!mk) return;
    this.mons.delete(id);
    sfx('pop');
    const body = mk.body;
    if (body?.active && this.anims.exists(`mon:${mk.kind}_die`)) body.play(`mon:${mk.kind}_die`);
    else this.splash(mk.tile);
    mk.hp?.fill.setVisible(false);
    await wait(ms * 0.55);
    await this.tween({ targets: mk.root, alpha: 0, duration: ms * 0.35 });
    mk.root.destroy();
    this.hidePads();
  }

  /** 보스를 쓰러뜨림: 쓰러지는 동작이 길다 */
  bossDown(id: number): number {
    const mk = this.mons.get(id);
    const a = mk && this.anims.get(`mon:${mk.kind}_die`);
    return a ? a.duration : 800;
  }

  private bombTile(): number | null {
    return (this.bombMark?.getData('tile') as number | undefined) ?? null;
  }

  /** 물폭탄(내 차례가 끝나면 터진다): 칸 위 빨간 경고 테두리와 키트 물풍선 */
  setBomb(tile: number | null): void {
    if (this.bombMark) { this.tweens.killTweensOf([this.bombMark, ...this.bombMark.list]); this.bombMark.destroy(); }
    this.bombMark = null;
    if (tile === null) return;
    const t = this.tile(tile);
    const { cell, S } = this;
    const c = this.add.container(this.cx(t), this.cy(t)).setDepth(this.fy(t) + 0.3).setData('tile', tile);
    const ring = this.add.graphics();
    ring.lineStyle(Math.max(2, cell * 0.08), 0xff3b30, 1).strokeRoundedRect(-cell * 0.44, -cell * 0.44, cell * 0.88, cell * 0.88, cell * 0.14);
    ring.fillStyle(0xff3b30, 0.22).fillRoundedRect(-cell * 0.44, -cell * 0.44, cell * 0.88, cell * 0.88, cell * 0.14);
    c.add(ring);
    this.tweens.add({ targets: ring, alpha: 0.35, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    let ball: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform;
    if (this.art) {
      const meta = this.kit!.effects.balloon;
      const o = kitOrigin(meta, 'feet');
      const sp = this.add.sprite(0, cell * 0.36, kitKey('balloon'), 0).setOrigin(o.x, o.y).setScale(S * 0.7);
      sp.play('balloon:idle');
      ball = sp;
    } else {
      ball = this.add.circle(0, 0, cell * 0.22, 0x3d7dff).setStrokeStyle(Math.max(1, cell * 0.05), 0xffffff);
    }
    c.add(ball);
    const sc = ball.scaleX;
    this.tweens.add({ targets: ball, scaleX: sc * 1.08, scaleY: sc * 1.08, duration: 300, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    c.setScale(0.2);
    this.tweens.add({ targets: c, scale: 1, duration: 260, ease: 'Back.easeOut' });
    this.bombMark = c;
  }

  /** 물폭탄이 터진다: 물줄기가 십자로 퍼지고, 맞았으면 화면이 흔들린다 */
  async boom(tile: number, hit: boolean, ms: number): Promise<void> {
    const t = this.tile(tile);
    this.setBomb(null);
    sfx('pop');
    if (this.art) {
      const meta = this.kit!.effects.stream;
      const o = kitOrigin(meta, 'feet');
      const x = this.cx(t);
      const y = this.fy(t) + this.cell * 0.14;
      const arms: [string, number, number][] = [['FireC10', 0, 0], ['FireL10', -1, 0], ['FireR10', 1, 0], ['FireU10', 0, -1], ['FireD10', 0, 1]];
      for (const [a, dx, dy] of arms) {
        if (!this.anims.exists(`stream:${a}`)) continue;
        const s = this.add.sprite(x + dx * this.cell * 0.8, y + dy * this.cell * 0.8, kitKey('stream'), 0).setOrigin(o.x, o.y).setScale(this.S * 0.85).setDepth(D.fx);
        s.play(`stream:${a}`);
        s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
        this.time.delayedCall(1500, () => { if (s.active) s.destroy(); });
      }
    } else this.splash(tile);
    if (hit) this.cameras.main.shake(Math.min(260, ms * 0.3), 0.008);
    await wait(ms * 0.5);
  }

  highlight(tiles: number[] | null): void {
    this.hl?.destroy();
    this.hl = null;
    this.hlTiles = tiles ?? [];
    if (!tiles?.length) return;
    const g = this.add.graphics().setDepth(D.hl);
    const { cell } = this;
    g.lineStyle(Math.max(2, cell * 0.09), 0xffe14d, 1);
    for (const id of tiles) {
      const t = this.tile(id);
      g.strokeRoundedRect(this.ox + t.x * cell + 2, this.oy + t.y * cell + 2 - this.lift, cell - 4, cell - 4, cell * 0.16);
    }
    this.tweens.add({ targets: g, alpha: 0.35, duration: 450, yoyo: true, repeat: -1 });
    this.hl = g;
  }

  /**
   * 덤비기를 고를 때 길을 막은 상대(seat, 그 말이 선 칸 tile) 머리 위에 붐힐 UI 의 '위험!' 글자와 빨간 아래 화살표를 띄운다(null 이면 지운다).
   * 화살표 끝은 상대 머리(말 이름표 높이), 가로는 그 상대 말(한 칸에 여럿이면 옆으로 비켜 선 자리). 그림이 없는 예전 에셋이면 빨간 글자와 삼각형으로
   */
  danger(at: { tile: number; seat: number } | null): void {
    if (this.warn) {
      this.tweens.killTweensOf([this.warn, ...this.warn.list]);
      this.warn.destroy();
    }
    this.warn = null;
    this.warnAt = at;
    if (!at) return;
    const { cell } = this;
    const t = this.tile(at.tile);
    const tk = this.tokens[at.seat];
    const x = tk && !tk.moving && tk.tile === at.tile ? tk.root.x : this.cx(t);
    // 말 이름표 높이(그림 말이면 칸 윗변 0.75칸 위, 동그라미 말이면 바로 위)
    const c = this.add.container(x, this.fy(t) - cell * (this.art ? 1.45 : 0.75)).setDepth(D.hl + 1);
    const art = this.art && this.textures.exists(uiKey('danger')) && this.textures.exists(uiKey('arrow_down'));
    let arrow: Phaser.GameObjects.Image | Phaser.GameObjects.Graphics;
    let word: Phaser.GameObjects.Image | Phaser.GameObjects.Text;
    const aw = cell * 0.7;
    if (art) {
      arrow = this.add.image(0, 0, uiKey('arrow_down')).setOrigin(0.5, 1).setDisplaySize(aw, aw);
      const src = this.textures.get(uiKey('danger')).getSourceImage();
      const ww = cell * 1.8;
      word = this.add.image(0, -aw + cell * 0.04, uiKey('danger')).setOrigin(0.5, 0.85).setDisplaySize(ww, (ww * src.height) / src.width);
    } else {
      const g = this.add.graphics();
      g.fillStyle(0xe8342a, 1).lineStyle(Math.max(2, cell * 0.06), 0xffffff, 1);
      g.fillTriangle(-aw * 0.4, -aw, aw * 0.4, -aw, 0, 0).strokeTriangle(-aw * 0.4, -aw, aw * 0.4, -aw, 0, 0);
      arrow = g;
      word = this.text(0, -aw - cell * 0.3, '위험!', 0.5, '#ff4a3a', '#ffffff');
    }
    // 글자는 톡 튀어나와 살짝 숨쉬고, 화살표는 위아래로 까딱인다
    const ws = word.scaleX;
    word.setAngle(-6).setScale(0);
    c.add([arrow, word]);
    this.tweens.add({
      targets: word, scale: ws, duration: 260, ease: 'Back.easeOut',
      onComplete: () => { if (word.active) this.tweens.add({ targets: word, scale: ws * 1.06, duration: 520, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' }); },
    });
    this.tweens.add({ targets: arrow, y: -cell * 0.14, duration: 380, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.warn = c;
  }

  // ── 애니메이션 ───────────────────────────────────────
  /** 트윈 Promise. 대상이 사라져도 duration 뒤에는 끝난다 */
  private tween(cfg: Phaser.Types.Tweens.TweenBuilderConfig & { duration: number }): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      this.tweens.add({ ...cfg, onComplete: finish });
      setTimeout(finish, cfg.duration * (cfg.yoyo ? 2 : 1) + 250);
    });
  }

  async move(seat: number, path: number[], msPerTile: number): Promise<void> {
    await this.stepAlong(seat, path, msPerTile, false);
  }

  /** 뒤로 밀려남(바나나·전투 패배·운명의 주사위) */
  async push(seat: number, path: number[], msPerTile: number): Promise<void> {
    await this.stepAlong(seat, path, msPerTile, true);
  }

  /** 한 칸씩 옮긴다. 화면 크기가 바뀌어 말이 새로 만들어져도 이어지도록 칸마다 말을 다시 찾는다 */
  private async stepAlong(seat: number, path: number[], msPerTile: number, back: boolean): Promise<void> {
    if (!this.tokens[seat] || !path.length) return;
    this.follow(seat);
    for (const id of path) {
      const tk = this.tokens[seat];
      if (!tk) return;
      tk.moving = true;
      this.placeTokens();
      const from = this.tile(tk.tile);
      const to = this.tile(id);
      if (back) { tk.facing = opposite[dirOf(from, to)]; this.idle(tk); } else this.walk(tk, dirOf(from, to));
      tk.root.setDepth(Math.max(this.fy(from), this.fy(to)) + 0.6);
      // 한 칸씩 깡충: 몸은 포물선, 발밑 그림자는 땅을 따라가며 작아졌다 커진다
      const [sx, sy, ex, ey] = [tk.root.x, tk.root.y, this.cx(to), this.fy(to)];
      const height = this.cell * (back ? 0.12 : 0.32);
      const prog = { p: 0 };
      await this.tween({
        targets: prog, p: 1, duration: msPerTile, ease: back ? 'Quad.easeOut' : 'Linear',
        onUpdate: () => {
          const cur = this.tokens[seat];
          if (!cur?.root.active) return;
          const up = Math.sin(Math.PI * prog.p);
          cur.root.setPosition(sx + (ex - sx) * prog.p, sy + (ey - sy) * prog.p);
          cur.hop.y = -up * height;
          cur.base.setScale(1 - up * 0.3);
        },
      });
      const cur = this.tokens[seat];
      if (cur) { cur.hop.y = 0; cur.base.setScale(1); cur.root.setPosition(ex, ey); }
      tk.tile = id;
      sfx(back ? 'slide' : 'hop');
    }
    const tk = this.tokens[seat];
    if (!tk) return;
    tk.moving = false;
    this.idle(tk);
    this.placeTokens();
  }

  /** 순간이동(비밀 통로, 출발점으로) */
  async jump(seat: number, to: number, ms: number): Promise<void> {
    const tk = this.tokens[seat];
    if (!tk) return;
    this.follow(seat);
    sfx('warp');
    this.swirl(tk.tile);
    await this.tween({ targets: tk.root, scaleX: 0.1, scaleY: 1.6, alpha: 0, duration: ms * 0.4, ease: 'Quad.easeIn' });
    const cur = this.tokens[seat];
    if (!cur) return;
    cur.tile = to;
    cur.facing = 'down';
    this.placeTokens();
    this.swirl(to);
    await this.tween({ targets: cur.root, scaleX: 1, scaleY: 1, alpha: 1, duration: ms * 0.4, ease: 'Back.easeOut' });
    this.idle(cur);
  }

  private swirl(tile: number): void {
    const t = this.tile(tile);
    const c = this.add.circle(this.cx(t), this.cy(t), this.cell * 0.2).setStrokeStyle(Math.max(2, this.cell * 0.07), 0xd9c2ff).setDepth(D.fx);
    this.tweens.add({ targets: c, scale: 3, alpha: 0, duration: 500, onComplete: () => c.destroy() });
  }

  /** 전투 시작: 두 말이 서로 부딪친다 */
  async clash(a: number, b: number, tile: number, ms: number): Promise<void> {
    const A = this.tokens[a];
    const B = this.tokens[b];
    if (!A || !B) return;
    for (const tk of [A, B]) { tk.tile = tile; tk.moving = false; }
    this.follow(a);
    this.placeTokens();
    const d = this.cell * 0.16;
    const ax = A.root.x;
    const bx = B.root.x;
    const aRight = bx >= ax;
    if (A.body?.active) A.body.play(`${A.look}:walk_${aRight ? 'right' : 'left'}`, true);
    if (B.body?.active) B.body.play(`${B.look}:walk_${aRight ? 'left' : 'right'}`, true);
    await Promise.all([
      this.tween({ targets: A.root, x: ax + (aRight ? d : -d), duration: ms * 0.22, yoyo: true, ease: 'Quad.easeIn' }),
      this.tween({ targets: B.root, x: bx + (aRight ? -d : d), duration: ms * 0.22, yoyo: true, ease: 'Quad.easeIn' }),
    ]);
    this.splash(tile);
    sfx('clash');
    this.cameras.main.shake(Math.min(220, ms * 0.3), 0.006);
    this.idle(A);
    this.idle(B);
    this.placeTokens();
  }

  /** 전투에서 짐: 빨갛게 깜빡 */
  hurt(seat: number): void {
    const tk = this.tokens[seat];
    if (!tk) return;
    const body = tk.body;
    if (body?.active) {
      body.setTint(0xff7070);
      this.time.delayedCall(320, () => { if (body.active) body.clearTint(); });
    }
    this.tweens.add({ targets: tk.root, x: tk.root.x + this.cell * 0.08, duration: 50, yoyo: true, repeat: 3 });
  }

  /** 탈락: 물풍선에 갇혔다 터지고 흐려진다 */
  async out(seat: number, ms: number): Promise<void> {
    const tk = this.tokens[seat];
    if (!tk) return;
    this.addBubble(tk, true);
    sfx('bubble');
    await wait(ms * 0.4);
    this.popBubble(tk, false);
    sfx('pop');
    if (tk.body?.active) tk.body.play(`${tk.look}:die`);
    this.floatSeat(seat, '탈락!', '#ff8a8a');
    await wait(ms * 0.35);
    this.view.players[seat].out = true;
    await this.tween({ targets: tk.root, alpha: 0.4, duration: ms * 0.2 });
    this.syncStatus();
  }

  /** 물풍선 함정·감옥에 갇힘 */
  async trap(seat: number, needle: boolean, ms: number, label = '갇혔다!'): Promise<void> {
    const tk = this.tokens[seat];
    if (!tk) return;
    this.addBubble(tk, true);
    sfx('bubble');
    await wait(ms * 0.5);
    if (needle) {
      this.popBubble(tk, true);
      sfx('pop');
      this.floatSeat(seat, '바늘로 탈출!', '#bfe6ff');
      await wait(ms * 0.4);
    } else {
      this.floatSeat(seat, label, '#9fd8ff');
    }
  }

  /** 감옥 탈출 */
  release(seat: number): void {
    const tk = this.tokens[seat];
    if (!tk) return;
    this.view.players[seat].jail = 0;
    this.popBubble(tk, true);
    sfx('pop');
    this.syncStatus();
  }

  /** 물줄기 터지는 효과 */
  splash(tile: number): void {
    const t = this.tile(tile);
    if (this.art) {
      const meta = this.kit!.effects.stream;
      const o = kitOrigin(meta, 'feet');
      const s = this.add.sprite(this.cx(t), this.fy(t) + this.cell * 0.14, kitKey('stream'), 0).setOrigin(o.x, o.y).setScale(this.S * 1.1).setDepth(D.fx);
      s.play('stream:FireC10');
      s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
      this.time.delayedCall(1500, () => { if (s.active) s.destroy(); });
    } else {
      const c = this.add.circle(this.cx(t), this.cy(t), this.cell * 0.2, 0x7fd0ff, 0.8).setDepth(D.fx);
      this.tweens.add({ targets: c, scale: 3, alpha: 0, duration: 450, onComplete: () => c.destroy() });
    }
  }

  hurrah(seat: number): void {
    const tk = this.tokens[seat];
    if (!tk) return;
    if (tk.body?.active) tk.body.play(`${tk.look}:hurrah`);
    this.floatSeat(seat, '골인!', '#ffd84a');
  }

  floatSeat(seat: number, text: string, color = '#ffffff'): void {
    const tk = this.tokens[seat];
    if (!tk) return;
    this.floatAt(tk.root.x, tk.root.y - this.cell * (this.art ? 1.55 : 0.95), text, color);
  }

  floatTile(tile: number, text: string, color = '#ffffff'): void {
    const t = this.tile(tile);
    this.floatAt(this.cx(t), this.cy(t) - this.cell * 0.3, text, color);
  }

  private floatAt(x: number, y: number, text: string, color: string): void {
    const t = this.text(x, y, text, 0.34, color).setDepth(D.text);
    this.tweens.add({ targets: t, y: y - this.cell * 0.9, alpha: { from: 1, to: 0 }, duration: 1300, ease: 'Cubic.easeOut', onComplete: () => t.destroy() });
  }
}
