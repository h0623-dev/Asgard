/**
 * 보드 화면(Phaser). 규칙은 갖지 않고 받은 상태를 그리고, 이벤트 애니메이션을 Promise로 돌려준다.
 *
 * - 붐힐마을 에셋(public/boomhill/, `npm run assets`)이 있으면 스프라이트로, 없으면 도형으로 그린다.
 * - 캔버스는 기기 픽셀 해상도(board-game.ts). 한 칸 = cell px, 붐힐 원본 한 칸(40px) 대비 배율 = S.
 * - 지형(map.png)이 있으면 붐힐마을 지도(찻길·흙길·운하·집·나무·분수·풍차, village-map.ts)로 그리고,
 *   없으면 떨어진 발판과 그 사이 다리로 그린다. 어느 쪽이든 칸 표시와 말은 지형 위에 그린다.
 * - 애니메이션 Promise는 트윈이 끊겨도(화면 크기 변경 등) 정해진 시간 뒤에는 반드시 끝난다.
 */
import Phaser from 'phaser';
import { BOARDS, ELEMENT_NAMES, type Board, type CharId, type Element, type Tile } from '../shared/data.ts';
import type { GameView, Trap } from '../shared/rules.ts';
import { ELEMENT_COLOR, TILE_LOOK, WARP_COLOR } from '../ui/texts.ts';
import { SEAT_COLORS, wait } from '../ui/theme.ts';
import { MAP_INFO_KEY, MAP_KEY, iconKey, kitKey, kitOrigin, queueArt, registerAnims, registerMap, type Kit } from './art.ts';
import { villageLayout, type MapPieceInfo } from './village-map.ts';

const FONT = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const D = { ground: -3e6, bridge: -2.95e6, road: -2.9e6, deco: -2.85e6, mark: -2.8e6, hl: 8e6, fx: 9e6, text: 1e7 } as const;

type Dir = 'down' | 'up' | 'left' | 'right';

export interface BoardInit {
  view: GameView;
  art: boolean;
  onReady: (scene: BoardScene) => void;
  onTileTap: (tile: number) => void;
}

interface Token {
  seat: number;
  char: CharId;
  root: Phaser.GameObjects.Container;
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

  private statics: Phaser.GameObjects.GameObject[] = [];
  private tokens: Token[] = [];
  private traps = new Map<number, Phaser.GameObjects.Container>();
  private hl: Phaser.GameObjects.Graphics | null = null;
  private hlTiles: number[] = [];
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
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      // 지형이 없는 예전 에셋이면 지형만 빼고 그린다
      if (file.key === MAP_KEY || file.key === MAP_INFO_KEY) return;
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
    }
    this.marker = this.add.graphics().setDepth(D.text - 1);
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
      const x = Math.floor((p.x - this.ox) / this.cell);
      const y = Math.floor((p.y - this.oy) / this.cell);
      const t = this.board.tiles.find((tt) => tt.x === x && tt.y === y);
      if (t) this.cfg.onTileTap(t.id);
    });
    const relayout = () => this.relayout();
    this.scale.on(Phaser.Scale.Events.RESIZE, relayout);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, relayout));
    this.relayout();
    this.cfg.onReady(this);
  }

  update(time: number): void {
    const tk = this.tokens[this.turnSeat];
    if (!tk || this.view.phase === 'ended') { this.marker.setVisible(false); return; }
    const bounce = Math.sin(time / 180) * this.cell * 0.08;
    this.marker.setVisible(true).setPosition(tk.root.x, tk.root.y - this.cell * (this.art ? 1.85 : 1.05) + bounce);
  }

  // ── 배치 ──────────────────────────────────────────
  private relayout(): void {
    const W = this.scale.width;
    const H = this.scale.height;
    const b = this.board;
    // 위로 1칸(맨 윗줄 말의 차례 표시, 공원 울타리), 아래로 0.7칸(항구 바다) 여유
    this.cell = Math.max(8, Math.floor(Math.min(W / (b.cols + 0.3), H / (b.rows + 1.7))));
    this.ox = Math.round((W - this.cell * b.cols) / 2);
    this.oy = Math.round((H - this.cell * b.rows) * (1 / 1.7));
    this.S = this.cell / 40;
    this.buildStatic();
    this.buildTokens();
    this.syncTraps(this.view.traps);
    this.drawMarker();
    this.setWeather(this.view.weather);
    if (this.hlTiles.length) this.highlight(this.hlTiles);
  }

  private tile(id: number): Tile { return this.board.tiles[id]; }
  private cx(t: Tile): number { return this.ox + (t.x + 0.5) * this.cell; }
  private cy(t: Tile): number { return this.oy + (t.y + 0.5) * this.cell; }
  /** 칸 안에서 캐릭터 발이 닿는 y */
  private fy(t: Tile): number { return this.oy + (t.y + 0.86) * this.cell; }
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
    if (this.art && this.mapInfo) this.buildVillage(this.mapInfo);
    else this.buildPads();
    this.buildArrows();
    // 칸 표시
    const mg = this.keep(this.add.graphics().setDepth(D.mark));
    for (const t of this.board.tiles) this.drawMark(mg, t);
  }

  /** 붐힐마을 지도: 바닥·길 → 장식(칸 표시와 말 아래) */
  private buildVillage(info: Record<string, MapPieceInfo>): void {
    const { cell, ox, oy } = this;
    const b = this.board;
    const W = this.scale.width;
    const H = this.scale.height;
    const view = {
      x0: Math.floor(-ox / cell), x1: Math.ceil((W - ox) / cell) - 1,
      y0: Math.floor(-oy / cell), y1: Math.ceil((H - oy) / cell) - 1,
    };
    const layout = villageLayout(b, view);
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
    // 특별한 칸: 길 위에 옅은 색판과 테두리
    const rim = this.keep(this.add.graphics().setDepth(D.road + 1));
    const pad = cell * 0.08;
    for (const t of b.tiles) {
      if (t.type === 'plain') continue;
      const color = this.tileColor(t);
      const [x0, y0, w] = [ox + t.x * cell + pad, oy + t.y * cell + pad, cell - pad * 2];
      // 밝은 바닥(나무 길)에서도 표시가 보이게 어두운 바탕을 먼저 깐다
      rim.fillStyle(0x1b2238, 0.32).fillRoundedRect(x0, y0, w, w, cell * 0.16);
      rim.fillStyle(color, 0.26).fillRoundedRect(x0, y0, w, w, cell * 0.16);
      rim.lineStyle(Math.max(1.5, cell * 0.06), color, 1).strokeRoundedRect(x0, y0, w, w, cell * 0.16);
    }
  }

  private tileColor(t: Tile): number {
    const look = TILE_LOOK[t.type];
    if (t.type === 'warp') return WARP_COLOR[t.label ?? 'A'] ?? look.color;
    if (t.type === 'weather' && t.el) return ELEMENT_COLOR[t.el];
    return look.color;
  }

  /** 지형이 없을 때: 풀밭 위 떨어진 발판과 그 사이 다리 */
  private buildPads(): void {
    const { cell, S, ox, oy } = this;
    const b = this.board;
    const W = this.scale.width;
    const H = this.scale.height;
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

    // 이어진 칸 사이의 길(다리)
    const bridge = this.keep(this.add.graphics().setDepth(D.bridge));
    for (const t of b.tiles) {
      for (const n of t.next) {
        const u = this.tile(n);
        const [x1, y1, x2, y2] = [this.cx(t), this.cy(t), this.cx(u), this.cy(u)];
        bridge.lineStyle(cell * 0.4, 0x8a6a3c, 1).lineBetween(x1, y1, x2, y2);
        bridge.lineStyle(cell * 0.28, 0xd9c28c, 1).lineBetween(x1, y1, x2, y2);
      }
    }

    // 발판
    const pad = cell * 0.09;
    const rim = this.keep(this.add.graphics().setDepth(D.road + 1));
    for (const t of b.tiles) {
      const x0 = ox + t.x * cell + pad;
      const y0 = oy + t.y * cell + pad;
      const w = cell - pad * 2;
      if (this.art) {
        this.keep(this.add.image(this.cx(t), this.cy(t), kitKey('road')).setScale(w / 40).setDepth(D.road));
      } else {
        g.fillStyle(0xe8d7a7).fillRoundedRect(x0, y0, w, w, cell * 0.16);
      }
      if (t.type !== 'plain') rim.lineStyle(Math.max(1.5, cell * 0.07), this.tileColor(t), 1).strokeRoundedRect(x0, y0, w, w, cell * 0.16);
    }
  }

  /** 이어진 칸 사이 가운데의 작은 화살표(갈림길에서는 노랗게) */
  private buildArrows(): void {
    const { cell } = this;
    const g = this.keep(this.add.graphics().setDepth(D.road + 2));
    const village = !!(this.art && this.mapInfo);
    for (const t of this.board.tiles) {
      for (const n of t.next) {
        const u = this.tile(n);
        const mx = (this.cx(t) + this.cx(u)) / 2;
        const my = (this.cy(t) + this.cy(u)) / 2;
        const a = Phaser.Math.DegToRad(ANGLE[dirOf(t, u)]);
        const r = cell * (village ? 0.11 : 0.09);
        const pt = (dx: number, dy: number): [number, number] => [mx + dx * Math.cos(a) - dy * Math.sin(a), my + dx * Math.sin(a) + dy * Math.cos(a)];
        const [p1, p2, p3] = [pt(r, 0), pt(-r, -r), pt(-r, r)];
        const fork = t.next.length > 1;
        if (village) {
          g.fillStyle(fork ? 0xffe14d : 0xffffff, fork ? 1 : 0.85).fillTriangle(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
          g.lineStyle(Math.max(1, cell * 0.025), 0x1b2238, 0.7).strokeTriangle(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
        } else {
          g.fillStyle(fork ? 0xffe14d : 0x7a5a2e, 1).fillTriangle(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
        }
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

  private die(g: Phaser.GameObjects.Graphics, x: number, y: number, s: number, n: number): void {
    g.fillStyle(0xffffff).fillRoundedRect(x - s / 2, y - s / 2, s, s, s * 0.2);
    g.lineStyle(Math.max(1, this.cell * 0.03), 0x1b2238).strokeRoundedRect(x - s / 2, y - s / 2, s, s, s * 0.2);
    g.fillStyle(n === 1 ? 0xd8443c : 0x1b2238);
    const spots: Record<number, [number, number][]> = { 1: [[0, 0]], 3: [[-1, -1], [0, 0], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]] };
    for (const [dx, dy] of spots[n] ?? spots[5]) g.fillCircle(x + dx * s * 0.27, y + dy * s * 0.27, s * 0.1);
  }

  private iconAt(name: string, x: number, y: number, size: number): boolean {
    if (!this.art || !this.textures.exists(iconKey(name))) return false;
    const img = this.add.image(x, y, iconKey(name));
    img.setScale(size / Math.max(img.width, img.height)).setDepth(D.mark + 1);
    this.keep(img);
    return true;
  }

  private drawMark(g: Phaser.GameObjects.Graphics, t: Tile): void {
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
        g.fillStyle(look.color).fillRoundedRect(x - cell * 0.4, y - cell * 0.2, cell * 0.8, cell * 0.4, cell * 0.1);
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
        const s = cell * 0.3;
        this.die(g, x - s * 0.5, y - s * 0.25, s, 1);
        this.die(g, x + s * 0.5, y + s * 0.25, s, 5);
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
      default:
        break;
    }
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
    this.sky = this.add.rectangle(0, 0, this.scale.width, this.scale.height, ELEMENT_COLOR[el], 0.1).setOrigin(0).setDepth(D.hl - 1);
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
    root.add(this.add.ellipse(0, -cell * 0.02, cell * 0.66, cell * 0.26, SEAT_COLORS[seat], 0.95).setStrokeStyle(Math.max(1, cell * 0.04), 0xffffff, 0.9));
    let body: Phaser.GameObjects.Sprite | null = null;
    if (this.art) {
      const meta = this.kit!.characters[char];
      const o = kitOrigin(meta, 'feet');
      body = this.add.sprite(0, 0, kitKey(char), 0).setOrigin(o.x, o.y).setScale(S * 0.95);
      root.add(body);
    } else {
      root.add(this.add.circle(0, -cell * 0.36, cell * 0.3, SEAT_COLORS[seat]).setStrokeStyle(Math.max(1.5, cell * 0.06), 0xffffff));
      root.add(this.text(0, -cell * 0.36, String(seat + 1), 0.34));
    }
    const tag = this.text(0, -cell * (this.art ? 1.45 : 0.8), '', 0.22, '#cfe6ff').setVisible(false);
    root.add(tag);
    const tk: Token = { seat, char, root, body, bubble: null, tag, tile, facing, moving: false };
    this.idle(tk);
    return tk;
  }

  private idle(tk: Token): void {
    if (this.view.players[tk.seat]?.out) return;
    if (tk.body?.active && !tk.bubble) tk.body.play(`${tk.char}:idle_${tk.facing}`, true);
  }

  private walk(tk: Token, dir: Dir): void {
    tk.facing = dir;
    if (tk.body?.active && !tk.bubble) tk.body.play(`${tk.char}:walk_${dir}`, true);
  }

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
        const dx = (i - (list.length - 1) / 2) * this.cell * 0.34;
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
      if (tk.body?.active) tk.body.play(`${tk.char}:trapped`, true);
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
    this.setWeather(view.weather);
    this.turnSeat = view.phase === 'ended' ? -1 : view.turn;
  }

  setTurn(seat: number): void { this.turnSeat = seat; }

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
      const meta = this.kit!.effects.balloon;
      const o = kitOrigin(meta, 'feet');
      const s = this.add.sprite(0, 0, kitKey('balloon'), 0).setOrigin(o.x, o.y).setScale(S * 0.62);
      s.play({ key: 'balloon:idle', startFrame: tile % 4 });
      c.add(s);
    } else {
      c.add(this.add.circle(0, -cell * 0.2, cell * 0.18, 0x3d7dff).setStrokeStyle(Math.max(1, cell * 0.04), 0xffffff));
    }
    c.add(this.add.circle(cell * 0.14, -cell * 0.05, cell * 0.07, SEAT_COLORS[owner]).setStrokeStyle(1, 0xffffff));
    this.traps.set(tile, c);
  }

  removeTrap(tile: number): void {
    this.traps.get(tile)?.destroy();
    this.traps.delete(tile);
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
      g.strokeRoundedRect(this.ox + t.x * cell + 2, this.oy + t.y * cell + 2, cell - 4, cell - 4, cell * 0.16);
    }
    this.tweens.add({ targets: g, alpha: 0.35, duration: 450, yoyo: true, repeat: -1 });
    this.hl = g;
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
    for (const id of path) {
      const tk = this.tokens[seat];
      if (!tk) return;
      tk.moving = true;
      this.placeTokens();
      const from = this.tile(tk.tile);
      const to = this.tile(id);
      if (back) { tk.facing = opposite[dirOf(from, to)]; this.idle(tk); } else this.walk(tk, dirOf(from, to));
      tk.root.setDepth(Math.max(this.fy(from), this.fy(to)) + 0.6);
      await this.tween({ targets: tk.root, x: this.cx(to), y: this.fy(to), duration: msPerTile, ease: back ? 'Quad.easeOut' : 'Linear' });
      tk.tile = id;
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
    this.placeTokens();
    const d = this.cell * 0.16;
    const ax = A.root.x;
    const bx = B.root.x;
    const aRight = bx >= ax;
    if (A.body?.active) A.body.play(`${A.char}:walk_${aRight ? 'right' : 'left'}`, true);
    if (B.body?.active) B.body.play(`${B.char}:walk_${aRight ? 'left' : 'right'}`, true);
    await Promise.all([
      this.tween({ targets: A.root, x: ax + (aRight ? d : -d), duration: ms * 0.22, yoyo: true, ease: 'Quad.easeIn' }),
      this.tween({ targets: B.root, x: bx + (aRight ? -d : d), duration: ms * 0.22, yoyo: true, ease: 'Quad.easeIn' }),
    ]);
    this.splash(tile);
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
    await wait(ms * 0.4);
    this.popBubble(tk, false);
    if (tk.body?.active) tk.body.play(`${tk.char}:die`);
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
    await wait(ms * 0.5);
    if (needle) {
      this.popBubble(tk, true);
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
    if (tk.body?.active) tk.body.play(`${tk.char}:hurrah`);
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
