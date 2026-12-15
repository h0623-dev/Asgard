/**
 * 보드 화면(Phaser). 규칙은 갖지 않고 받은 상태를 그리고, 이벤트 애니메이션을 Promise로 돌려준다.
 *
 * - 붐힐마을 에셋(public/boomhill/, `npm run assets`)이 있으면 스프라이트로, 없으면 도형으로 그린다.
 * - 캔버스는 기기 픽셀 해상도(board-game.ts). 한 칸 = cell px, 붐힐 원본 한 칸(40px) 대비 배율 = S.
 * - 애니메이션 Promise는 트윈이 끊겨도(화면 크기 변경 등) 정해진 시간 뒤에는 반드시 끝난다.
 */
import Phaser from 'phaser';
import { BOARDS, MONSTERS, type Board, type CharId, type Tile } from '../shared/data.ts';
import type { GameView, Trap } from '../shared/rules.ts';
import { SEAT_COLORS, wait } from '../ui/theme.ts';
import { MONSTER_ATLAS, iconKey, kitKey, kitOrigin, queueArt, registerAnims, type Kit } from './art.ts';

const FONT = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const D = { ground: -3e6, road: -2.9e6, mark: -2.8e6, hl: 8e6, fx: 9e6, text: 1e7 } as const;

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
  rest: Phaser.GameObjects.Text;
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

/** 빈 칸 장식(붐힐 키트 타일) — 자리마다 늘 같은 것. 상자는 아이템 칸과 헷갈리므로 쓰지 않는다 */
const DECO = ['tree', 'grass_alt', 'house_red', 'tree', 'grass_alt', 'house_blue', 'tree', 'grass_alt', 'tree', 'house_red', 'grass_alt'] as const;

export class BoardScene extends Phaser.Scene {
  private cfg!: BoardInit;
  private board!: Board;
  private view!: GameView;
  private art = false;
  private kit?: Kit;

  private cell = 40;
  private ox = 0;
  private oy = 0;
  private S = 1;

  private statics: Phaser.GameObjects.GameObject[] = [];
  private monsters = new Map<number, Phaser.GameObjects.Sprite>();
  private tokens: Token[] = [];
  private traps = new Map<number, Phaser.GameObjects.Container>();
  private hl: Phaser.GameObjects.Graphics | null = null;
  private hlTiles: number[] = [];
  private marker!: Phaser.GameObjects.Graphics;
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
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, () => { this.art = false; });
  }

  create(): void {
    if (this.art) {
      try { this.kit = registerAnims(this); } catch (err) {
        console.warn('붐힐 에셋을 읽지 못해 도형으로 그립니다', err);
        this.art = false;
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
    this.cell = Math.max(8, Math.floor(Math.min(W / (b.cols + 0.3), H / (b.rows + 1.1))));
    this.ox = Math.round((W - this.cell * b.cols) / 2);
    this.oy = Math.round((H - this.cell * b.rows) / 2 + this.cell * 0.5);
    this.S = this.cell / 40;
    this.buildStatic();
    this.buildTokens();
    this.syncTraps(this.view.traps);
    this.drawMarker();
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
    this.monsters.clear();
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
        const pick = DECO[(x * 7 + y * 13 + ((x * y) % 5)) % DECO.length];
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
        this.keep(this.add.image(px, feet, kitKey(pick), 0).setOrigin(o.x, o.y).setScale(S * 0.82).setDepth(feet));
      }
    }
    // 풍차 하나(마을 분위기)
    if (this.art && this.textures.exists(iconKey('deco_windmill'))) {
      const wx = ox + 6.5 * cell;
      const wy = oy + 6 * cell;
      const img = this.add.image(wx, wy, iconKey('deco_windmill')).setOrigin(0.5, 0.95);
      img.setScale((cell * 1.35) / img.height).setDepth(wy);
      this.keep(img);
    }

    // 길
    for (const t of b.tiles) {
      const x0 = ox + t.x * cell;
      const y0 = oy + t.y * cell;
      if (this.art) {
        const road = this.keep(this.add.image(x0, y0, kitKey('road')).setOrigin(0).setScale(S).setDepth(D.road));
        if (t.type === 'gate') road.setTint(0xd9c8ff);
      } else {
        g.fillStyle(t.type === 'gate' ? 0xcbb8ef : 0xe8d7a7).fillRoundedRect(x0 + 1, y0 + 1, cell - 2, cell - 2, cell * 0.14);
      }
    }
    // 칸 표시
    const mg = this.keep(this.add.graphics().setDepth(D.mark));
    for (const t of b.tiles) this.drawMark(mg, t);
  }

  private drawMark(g: Phaser.GameObjects.Graphics, t: Tile): void {
    const { cell, S } = this;
    const x = this.cx(t);
    const y = this.cy(t);
    const badge = (color: number, label: string, size = 0.36) => {
      g.fillStyle(color).fillCircle(x, y, cell * 0.3);
      g.lineStyle(Math.max(1, cell * 0.05), 0xffffff, 0.95).strokeCircle(x, y, cell * 0.3);
      if (label) this.keep(this.text(x, y, label, size).setDepth(D.mark + 1));
    };
    switch (t.type) {
      case 'start': {
        g.fillStyle(0x56627e).fillRoundedRect(x - cell * 0.42, y - cell * 0.22, cell * 0.84, cell * 0.44, cell * 0.1);
        this.keep(this.text(x, y, '출발', 0.28).setDepth(D.mark + 1));
        break;
      }
      case 'goal': {
        const n = 4;
        const sz = (cell * 0.8) / n;
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          g.fillStyle((i + j) % 2 ? 0x222222 : 0xffffff).fillRect(x - cell * 0.4 + i * sz, y - cell * 0.4 + j * sz, sz, sz);
        }
        this.keep(this.text(x, y, '골', 0.42, '#ffd84a').setDepth(D.mark + 1));
        break;
      }
      case 'item': {
        if (this.art) {
          const meta = this.kit!.tiles.box_orange;
          const o = kitOrigin(meta, 'feet');
          const box = this.add.image(x, this.fy(t) + cell * 0.06, kitKey('box_orange'), 0).setOrigin(o.x, o.y).setScale(S * 0.62).setDepth(D.mark + 1);
          this.keep(box);
          this.keep(this.text(x, y - cell * 0.02, '?', 0.3).setDepth(D.mark + 2));
        } else badge(0xff9f1c, '?', 0.4);
        break;
      }
      case 'monster':
      case 'gate': {
        const gate = t.type === 'gate';
        g.fillStyle(gate ? 0x8a4dff : 0xe5534b, 0.55).fillEllipse(x, this.fy(t), cell * 0.8, cell * 0.3);
        const m = MONSTERS[t.monster!];
        if (this.art && m && this.anims.exists(`${m.sprite}:walk`)) {
          const s = this.add.sprite(x, this.fy(t), MONSTER_ATLAS, `${m.sprite}/walk/0`);
          const k = Math.min((cell * (gate ? 1.25 : 0.95)) / s.height, (cell * (gate ? 1.2 : 0.95)) / s.width);
          s.setScale(k).setDepth(this.fy(t) - 1);
          s.play({ key: `${m.sprite}:walk`, startFrame: t.id % 4 });
          s.setData('sprite', m.sprite);
          this.keep(s);
          this.monsters.set(t.id, s);
        } else badge(gate ? 0x8a4dff : 0xe5534b, gate ? '문' : '몹', 0.34);
        break;
      }
      case 'boost': {
        g.fillStyle(0x1fb5d6).fillRoundedRect(x - cell * 0.36, y - cell * 0.24, cell * 0.72, cell * 0.48, cell * 0.12);
        const next = this.tile(t.next[0]);
        const angle = { right: 0, left: 180, up: -90, down: 90 }[dirOf(t, next)];
        this.keep(this.text(x, y, '>>', 0.34).setAngle(angle).setDepth(D.mark + 1));
        break;
      }
      case 'slip': {
        if (this.art && this.textures.exists(iconKey('card_banana'))) {
          const img = this.add.image(x, y, iconKey('card_banana'));
          img.setScale((cell * 0.62) / Math.max(img.width, img.height)).setDepth(D.mark + 1);
          this.keep(img);
        } else badge(0xf2cf2c, '~', 0.42);
        break;
      }
      case 'heal': {
        if (this.art && this.textures.exists(iconKey('deco_fountain'))) {
          const img = this.add.image(x, this.fy(t) + cell * 0.08, iconKey('deco_fountain')).setOrigin(0.5, 1);
          img.setScale((cell * 0.92) / img.width).setDepth(this.fy(t) - 2);
          this.keep(img);
        } else badge(0x3fb950, '+', 0.46);
        break;
      }
      case 'checkpoint': {
        const px = x - cell * 0.14;
        g.lineStyle(Math.max(1.5, cell * 0.06), 0x5a3b1c).lineBetween(px, y + cell * 0.32, px, y - cell * 0.34);
        g.fillStyle(0x3d7dff).fillTriangle(px, y - cell * 0.34, px + cell * 0.42, y - cell * 0.2, px, y - cell * 0.06);
        g.lineStyle(Math.max(1, cell * 0.03), 0xffffff, 0.9).strokeTriangle(px, y - cell * 0.34, px + cell * 0.42, y - cell * 0.2, px, y - cell * 0.06);
        break;
      }
      case 'dice': {
        const s = cell * 0.46;
        g.fillStyle(0xffffff).fillRoundedRect(x - s / 2, y - s / 2, s, s, s * 0.2);
        g.lineStyle(Math.max(1, cell * 0.03), 0x1b2238).strokeRoundedRect(x - s / 2, y - s / 2, s, s, s * 0.2);
        g.fillStyle(0x1b2238);
        for (const [dx, dy] of [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]]) g.fillCircle(x + dx * s * 0.27, y + dy * s * 0.27, s * 0.09);
        break;
      }
      case 'water': {
        g.fillStyle(0x56b8ff, 0.95).fillEllipse(x, y + cell * 0.08, cell * 0.8, cell * 0.46);
        g.fillStyle(0xbfe6ff, 0.9).fillEllipse(x - cell * 0.12, y, cell * 0.28, cell * 0.12);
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

  // ── 말(팀 리더) ────────────────────────────────────
  private buildTokens(): void {
    const old = new Map(this.tokens.map((t) => [t.seat, t]));
    for (const t of this.tokens) t.root.destroy();
    this.tokens = this.view.players.map((p) => {
      const prev = old.get(p.seat);
      return this.makeToken(p.seat, p.team[0].id, prev ? prev.tile : p.tile, prev?.facing ?? 'down');
    });
    for (const p of this.view.players) {
      const tk = this.tokens[p.seat];
      if (p.skip > 0 && old.get(p.seat)?.bubble) this.addBubble(tk, false);
    }
    this.placeTokens();
    this.syncRest();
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
    const rest = this.text(cell * 0.3, -cell * (this.art ? 1.45 : 0.8), 'Zz', 0.26, '#cfe6ff').setVisible(false);
    root.add(rest);
    const tk: Token = { seat, char, root, body, bubble: null, rest, tile, facing, moving: false };
    this.idle(tk);
    return tk;
  }

  private idle(tk: Token): void {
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

  private syncRest(): void {
    for (const tk of this.tokens) {
      const p = this.view.players[tk.seat];
      tk.rest.setVisible(p.skip > 0 && !tk.bubble && !p.finished);
      tk.root.setAlpha(p.skip > 0 && !tk.bubble ? 0.75 : 1);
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
      if (p.skip === 0 && tk.bubble) this.popBubble(tk, true);
      this.idle(tk);
    }
    this.placeTokens();
    this.syncRest();
    this.syncTraps(view.traps);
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
      setTimeout(finish, cfg.duration + 250);
    });
  }

  async move(seat: number, path: number[], msPerTile: number): Promise<void> {
    await this.stepAlong(seat, path, msPerTile, false);
  }

  /** 뒤로 밀려남(미끄러짐·패배) */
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

  /** 기절: 물풍선에 갇혔다 터지고 쉼터로 돌아간다 */
  async ko(seat: number, to: number, ms: number): Promise<void> {
    const tk = this.tokens[seat];
    if (!tk) return;
    this.addBubble(tk, true);
    await wait(ms * 0.35);
    this.popBubble(tk, false);
    if (tk.body?.active) tk.body.play(`${tk.char}:faint`);
    this.floatSeat(seat, '기절!', '#ff8a8a');
    await wait(ms * 0.2);
    await this.tween({ targets: tk.root, alpha: 0, duration: ms * 0.15 });
    tk.tile = to;
    tk.facing = 'down';
    this.idle(tk);
    this.placeTokens();
    await this.tween({ targets: tk.root, alpha: 1, duration: ms * 0.2 });
  }

  /** 물풍선 함정·물웅덩이 */
  async trap(seat: number, needle: boolean, ms: number): Promise<void> {
    const tk = this.tokens[seat];
    if (!tk) return;
    this.addBubble(tk, true);
    await wait(ms * 0.5);
    if (needle) {
      this.popBubble(tk, true);
      this.floatSeat(seat, '바늘로 탈출!', '#bfe6ff');
      await wait(ms * 0.4);
    } else {
      this.floatSeat(seat, '갇혔다!', '#9fd8ff');
    }
  }

  async dart(from: number, to: number, ms: number): Promise<void> {
    const a = this.tokens[from];
    const b = this.tokens[to];
    if (!a || !b) return;
    const lift = this.cell * (this.art ? 0.9 : 0.4);
    let proj: Phaser.GameObjects.Image | Phaser.GameObjects.Arc;
    if (this.art && this.textures.exists(iconKey('card_dart'))) {
      const img = this.add.image(a.root.x, a.root.y - lift, iconKey('card_dart'));
      img.setScale((this.cell * 0.6) / Math.max(img.width, img.height));
      img.setRotation(Phaser.Math.Angle.Between(a.root.x, a.root.y, b.root.x, b.root.y) + Math.PI / 4);
      proj = img;
    } else {
      proj = this.add.circle(a.root.x, a.root.y - lift, this.cell * 0.12, 0xffffff);
    }
    proj.setDepth(D.fx);
    await this.tween({ targets: proj, x: b.root.x, y: b.root.y - lift, duration: ms * 0.55, ease: 'Quad.easeIn' });
    proj.destroy();
    this.splash(b.tile);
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

  /** 배틀 장면(보드 위): 물줄기 + 몬스터 반응 */
  battle(tile: number, pve: boolean, playerWon: boolean): void {
    this.splash(tile);
    if (!pve) return;
    const s = this.monsters.get(tile);
    if (!s) return;
    const sprite = String(s.getData('sprite'));
    const key = playerWon ? `${sprite}:die` : `${sprite}:attack`;
    if (!this.anims.exists(key)) return;
    s.play(key);
    this.time.delayedCall(1400, () => { if (s.active) { s.setAlpha(1); s.play(`${sprite}:walk`); } });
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
