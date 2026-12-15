/**
 * 스테이지 화면 렌더러. 게임 규칙은 전혀 갖지 않고 controller.battle 상태와 이벤트만 그린다.
 *
 * - 붐힐마을 에셋(public/boomhill/, `npm run assets`)이 있으면 스프라이트로 그린다.
 * - 없으면(에셋은 라이선스상 git에 없다) 같은 배치로 임시 도형을 그린다.
 *
 * 좌표: 캔버스는 기기 픽셀 해상도(main.ts). 격자 한 칸 = L.cell px, 붐힐 원본 한 칸(40px) 대비 배율 = L.S.
 * 그리는 순서(붐힐 샘플 키트 draw_order): 바닥 → 위쪽 줄부터 [아이템, 블록, 물풍선, 물줄기, 캐릭터, 갇힘 물방울].
 */
import Phaser from 'phaser';
import type { GameController } from './controller';
import { formatNumber } from '../core/format';
import { BOX, COLS, PILLAR, ROWS, idx, type Dir } from '../core/board';
import { unitPos, type BattleEvent, type CharUnit, type MonUnit } from '../core/sim';
import { CHARACTER_BY_ID } from '../data/characters';
import { chapterOf, isBossStage, stageLabel, type ChapterId } from '../data/enemies';
import { THEME, displayName } from '../data/theme';
import { type Kit, kitKey, kitOrigin, queueArt, registerAnims } from './art';

const FONT = 'system-ui, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
/** 장(chapter)마다 바닥 색조(곱하기 색) */
const CHAPTER_TINT: Record<ChapterId, number> = {
  harbor: 0xffffff,
  forest: 0xb8dca0,
  plains: 0xf0ffd8,
  desert: 0xf6dc8c,
};
/** 같은 줄 안에서의 그리는 순서(칸 높이에 대한 비율) */
const LAYER = { item: 0.01, block: 0.02, balloon: 0.03, stream: 0.04, unit: 0.05, bubble: 0.06 } as const;
const D_OVERLAY = 1e6;
const D_TEXT = D_OVERLAY + 10;
const STREAM_STEP_MS = 30;

interface Layout {
  W: number; H: number;
  /** 격자 한 칸(px) */
  cell: number;
  /** 원본 40px 대비 배율 */
  S: number;
  /** 격자 왼쪽 위 */
  ox: number;
  oy: number;
  /** 글자 배율 */
  k: number;
}

interface CharView { sprite: Phaser.GameObjects.Sprite; name: string; holdUntil: number; bubble?: Phaser.GameObjects.Sprite }
interface MonView { sprite: Phaser.GameObjects.Sprite; key: string; flashUntil: number; boss: boolean }

const pad2 = (n: number) => String(Math.max(1, Math.min(10, n))).padStart(2, '0');

export class StageScene extends Phaser.Scene {
  private ctrl!: GameController;
  private art = false;
  private kit?: Kit;
  private L!: Layout;

  private floor?: Phaser.GameObjects.TileSprite;
  private board?: Phaser.GameObjects.TileSprite;
  private boardDeco: Phaser.GameObjects.GameObject[] = [];
  private tiles = new Map<number, { sprite: Phaser.GameObjects.Sprite; key: string; box: boolean }>();
  private balloons = new Map<number, Phaser.GameObjects.Sprite>();
  private chars = new Map<number, CharView>();
  private mons = new Map<number, MonView>();
  private g!: Phaser.GameObjects.Graphics;
  private banner!: Phaser.GameObjects.Text;
  private bossLabel!: Phaser.GameObjects.Text;
  private texts: Phaser.GameObjects.Text[] = [];
  private pool: Phaser.GameObjects.Sprite[] = [];
  /** 도형 모드에서 물줄기 표시 */
  private shapeStreams: { cells: number[]; until: number }[] = [];
  private taps: { x: number; y: number; t: number }[] = [];
  private now = 0;

  constructor() { super('stage'); }

  init(data: { ctrl: GameController; art: boolean }): void {
    this.ctrl = data.ctrl;
    this.art = data.art;
  }

  preload(): void {
    if (!this.art) return;
    queueArt(this);
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, () => { this.art = false; });
  }

  create(): void {
    if (this.art) {
      try {
        this.kit = registerAnims(this);
      } catch (err) {
        console.warn('붐힐 에셋을 읽지 못해 임시 도형으로 그립니다', err);
        this.art = false;
      }
    }
    this.g = this.add.graphics().setDepth(D_OVERLAY);
    this.banner = this.add.text(0, 0, '', {
      fontFamily: FONT, fontStyle: 'bold', color: '#ffffff', stroke: '#1d2a4a', align: 'center',
    }).setOrigin(0.5).setAlpha(0).setDepth(D_TEXT + 1);
    this.bossLabel = this.add.text(0, 0, '', {
      fontFamily: FONT, fontStyle: 'bold', color: '#ffffff', stroke: '#000000',
    }).setOrigin(0.5, 1).setDepth(D_TEXT).setVisible(false);
    for (let i = 0; i < 48; i++) {
      this.texts.push(this.add.text(0, 0, '', { fontFamily: FONT, fontStyle: 'bold', color: '#ffffff', stroke: '#000000' })
        .setOrigin(0.5).setVisible(false).setDepth(D_TEXT));
    }
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => this.onTap(p.x, p.y));

    const relayout = () => this.relayout();
    relayout();
    this.scale.on(Phaser.Scale.Events.RESIZE, relayout);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, relayout));
    this.showStageBanner();
  }

  // ── 배치 ────────────────────────────────────────
  private relayout(): void {
    const W = this.scale.width;
    const H = this.scale.height;
    // 위로 솟은 그림(집·나무·캐릭터)이 잘리지 않게 위쪽에 0.9칸 정도 여유를 둔다
    const cell = Math.floor(Math.min(W / (COLS + 0.3), H / (ROWS + 1.0)));
    const ox = Math.round((W - cell * COLS) / 2);
    const oy = Math.round(Math.max(cell * 0.85, (H - cell * ROWS) / 2 + cell * 0.3));
    this.L = { W, H, cell, S: cell / 40, ox, oy, k: Math.max(0.6, cell / 46) };
    this.banner.setFontSize(Math.round(22 * this.L.k)).setStroke('#1d2a4a', Math.round(5 * this.L.k));
    this.bossLabel.setFontSize(Math.round(12 * this.L.k)).setStroke('#000000', Math.round(3 * this.L.k));
    for (const t of this.texts) t.setStroke('#000000', Math.max(2, Math.round(3 * this.L.k)));
    for (const v of this.chars.values()) { v.sprite.setScale(this.L.S); v.bubble?.setScale(this.L.S); }
    for (const v of this.mons.values()) v.sprite.setScale(this.L.S);
    this.buildBoard();
  }

  private cellX(c: number): number { return this.L.ox + (c + 0.5) * this.L.cell; }
  /** 칸의 발밑(아래쪽) y */
  private feetY(r: number): number { return this.L.oy + (r + 1) * this.L.cell; }
  private depthAt(feetY: number, layer: number): number { return feetY + layer * this.L.cell; }

  /** 바닥, 기둥, 상자를 새로 깐다(스테이지 시작, 화면 크기 변경) */
  private buildBoard(): void {
    const { W, H, cell, S, ox, oy } = this.L;
    for (const t of this.tiles.values()) t.sprite.destroy();
    this.tiles.clear();
    for (const o of this.boardDeco) o.destroy();
    this.boardDeco = [];
    if (!this.art) return;
    const kit = this.kit!;
    const tint = CHAPTER_TINT[chapterOf(this.ctrl.battle.stage).id];

    // 바깥 풀밭(어둡게)과 격자 안 바닥
    this.floor?.destroy();
    this.floor = this.add.tileSprite(0, 0, W, H, kitKey('grass')).setOrigin(0).setTileScale(S).setDepth(-2e6)
      .setTint(Phaser.Display.Color.ValueToColor(tint).darken(28).color);
    this.board?.destroy();
    this.board = this.add.tileSprite(ox, oy, cell * COLS, cell * ROWS, kitKey('grass')).setOrigin(0).setTileScale(S)
      .setDepth(-1.9e6).setTint(tint);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (hash(c, r + this.ctrl.battle.stage) % 6 !== 0) continue;
        this.boardDeco.push(this.add.image(ox + c * cell, oy + r * cell, kitKey('grass_alt')).setOrigin(0).setScale(S).setDepth(-1.8e6).setTint(tint));
      }
    }
    // 격자 위쪽 바깥: 붐힐마을 울타리처럼 나무를 한 줄
    for (let c = -1; c <= COLS; c++) {
      const name = hash(c, 7) % 4 === 0 ? 'house_blue' : hash(c, 3) % 3 === 0 ? 'house_red' : 'tree';
      const o = kitOrigin(kit.tiles[name], 'feet');
      this.boardDeco.push(this.add.image(this.cellX(c), oy, kitKey(name), 0).setOrigin(o.x, o.y).setScale(S).setDepth(this.depthAt(oy, LAYER.block)));
    }

    // 기둥(집, 나무)과 상자
    const cells = this.ctrl.battle.cells;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const v = cells[idx(c, r)];
        if (v !== PILLAR && v !== BOX) continue;
        const h = hash(c, r);
        const key = v === BOX ? (h % 2 === 0 ? 'box_red' : 'box_orange') : (h % 3 === 0 ? 'tree' : h % 2 === 0 ? 'house_red' : 'house_blue');
        const o = kitOrigin(kit.tiles[key], 'feet');
        const sprite = this.add.sprite(this.cellX(c), this.feetY(r), kitKey(key), 0).setOrigin(o.x, o.y).setScale(S)
          .setDepth(this.depthAt(this.feetY(r), LAYER.block));
        this.tiles.set(idx(c, r), { sprite, key, box: v === BOX });
      }
    }
  }

  // ── 입력 ────────────────────────────────────────
  private onTap(x: number, y: number): void {
    const { cell, ox, oy } = this.L;
    const c = Math.floor((x - ox) / cell);
    const r = Math.floor((y - oy) / cell);
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return;
    const ok = this.ctrl.tap(c, r);
    this.taps.push({ x: this.cellX(c), y: this.feetY(r) - cell / 2, t: ok ? 0.35 : 0.2 });
    if (!ok && this.ctrl.battle.tapCharges < 1) this.floatText(this.cellX(c), this.feetY(r) - cell, '충전 중', '#9fd8ff', 12 * this.L.k);
  }

  // ── 매 프레임 ──────────────────────────────────
  update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.25);
    this.now += dt;
    this.ctrl.advance(dt);
    this.consumeEvents();
    if (this.art) {
      this.syncBoxes();
      this.syncBalloons();
      this.syncChars();
      this.syncMons();
    }
    this.drawOverlay(dt);
  }

  private consumeEvents(): void {
    const events = this.ctrl.battle.events;
    if (events.length === 0) return;
    for (const ev of events) this.onEvent(ev);
    events.length = 0;
    this.ctrl.emit();
  }

  private onEvent(ev: BattleEvent): void {
    const { cell, k } = this.L;
    switch (ev.type) {
      case 'stageStart':
        this.clearUnits();
        this.buildBoard();
        this.showStageBanner();
        break;
      case 'explode':
        this.playStream(ev.c, ev.r, ev.power, ev.arms);
        break;
      case 'hit': {
        const v = this.mons.get(ev.uid);
        if (v) {
          v.flashUntil = this.now + 0.08;
          this.floatText(v.sprite.x + (Math.random() - 0.5) * cell * 0.4, v.sprite.y - cell * (v.boss ? 2.6 : 1.1), formatNumber(ev.damage), '#ffffff', 11 * k);
        }
        break;
      }
      case 'kill': this.killMonster(ev.uid, ev.gold, ev.boss, ev.c, ev.r); break;
      case 'box': {
        const x = this.cellX(ev.c);
        const y = this.feetY(ev.r) - cell * 0.7;
        this.floatText(x, y, '+' + formatNumber(ev.gold), '#ffcc33', 11 * k);
        if (ev.gems > 0) this.floatText(x, y - cell * 0.45, `보석 +${ev.gems}`, '#8ff0ff', 12 * k);
        if (ev.item) this.popItem(ev.c, ev.r, ev.item);
        break;
      }
      case 'charHit': {
        const v = this.chars.get(ev.uid);
        if (v) v.sprite.setTint(0xff8080);
        this.time.delayedCall(90, () => v?.sprite.clearTint());
        break;
      }
      case 'ko': this.koChar(ev.uid); break;
      case 'stageClear': {
        const lines = ['클리어!'];
        if (ev.gems > 0) lines.push(`보석 +${ev.gems}`);
        if (ev.gear) lines.push(`${THEME.gearGrades[ev.gear.grade]} ${THEME.gearSlots[ev.gear.slot]} 획득${ev.gearEquipped ? ' (장착)' : ''}`);
        this.showBanner(lines.join('\n'));
        this.playParty('hurrah');
        break;
      }
      case 'stageFail':
        this.showBanner(ev.reason === 'time' ? '시간 초과!\n이전 스테이지로' : '모두 쓰러졌다…\n이전 스테이지로');
        this.playParty('faint');
        break;
      default: break;
    }
  }

  private showStageBanner(): void {
    const b = this.ctrl.battle;
    const chapter = chapterOf(b.stage);
    const label = stageLabel(b.stage);
    if (isBossStage(b.stage)) this.showBanner(`보스 스테이지 ${label}\n${displayName(THEME.enemies[chapter.boss])} 등장!`);
    else if ((b.stage - 1) % 10 === 0) this.showBanner(`${THEME.chapters[chapter.id].name}\n${label}`);
    else this.showBanner(label);
  }

  // ── 스프라이트 풀 ───────────────────────────────
  private take(texture: string): Phaser.GameObjects.Sprite {
    const s = this.pool.pop() ?? this.add.sprite(0, 0, texture);
    s.setTexture(texture).setVisible(true).setActive(true).setAlpha(1).setAngle(0).setFlipX(false).clearTint();
    return s;
  }

  private release(s: Phaser.GameObjects.Sprite): void {
    s.stop();
    s.off(Phaser.Animations.Events.ANIMATION_COMPLETE);
    this.tweens.killTweensOf(s);
    s.setVisible(false).setActive(false);
    this.pool.push(s);
  }

  private clearUnits(): void {
    for (const s of this.balloons.values()) this.release(s);
    this.balloons.clear();
    for (const v of this.chars.values()) { v.sprite.destroy(); if (v.bubble) this.release(v.bubble); }
    this.chars.clear();
    for (const v of this.mons.values()) v.sprite.destroy();
    this.mons.clear();
  }

  // ── 동기화 ──────────────────────────────────────
  private syncBoxes(): void {
    const cells = this.ctrl.battle.cells;
    for (const [i, t] of this.tiles) {
      if (!t.box || cells[i] === BOX) continue;
      this.tiles.delete(i);
      t.sprite.play(`${t.key}:break`);
      t.sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => t.sprite.destroy());
    }
  }

  private syncBalloons(): void {
    const { S } = this.L;
    const alive = new Set<number>();
    for (const bl of this.ctrl.battle.balloons) {
      alive.add(bl.id);
      if (this.balloons.has(bl.id)) continue;
      const s = this.take(kitKey('balloon'));
      const o = kitOrigin(this.kit!.effects.balloon, 'feet');
      const y = this.feetY(bl.r);
      s.setOrigin(o.x, o.y).setScale(S).setPosition(this.cellX(bl.c), y).setDepth(this.depthAt(y, LAYER.balloon));
      if (bl.owner < 0) s.setTint(0xffe9a0); // 터치 물풍선은 살짝 노랗게
      s.play({ key: 'balloon:idle', startFrame: bl.id % 4 });
      this.balloons.set(bl.id, s);
    }
    for (const [id, s] of this.balloons) {
      if (alive.has(id)) continue;
      this.release(s);
      this.balloons.delete(id);
    }
  }

  private playStream(c: number, r: number, power: number, arms: Record<Dir, number>): void {
    const p = Math.min(10, power);
    if (!this.art) {
      const cells = [idx(c, r)];
      for (const [d, dc, dr] of [['L', -1, 0], ['R', 1, 0], ['U', 0, -1], ['D', 0, 1]] as const) {
        for (let k = 1; k <= arms[d]; k++) cells.push(idx(c + dc * k, r + dr * k));
      }
      this.shapeStreams.push({ cells, until: this.now + 0.4 });
      return;
    }
    const meta = this.kit!.effects.stream;
    const o = kitOrigin(meta, 'feet');
    const put = (cc: number, rr: number, anim: string, delay: number) => {
      const spawn = () => {
        const s = this.take(kitKey('stream'));
        const y = this.feetY(rr);
        s.setOrigin(o.x, o.y).setScale(this.L.S).setPosition(this.cellX(cc), y).setDepth(this.depthAt(y, LAYER.stream));
        s.play(`stream:${anim}`);
        s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => this.release(s));
      };
      if (delay > 0) this.time.delayedCall(delay, spawn); else spawn();
    };
    put(c, r, `FireC${pad2(p)}`, 0);
    for (const [d, dc, dr] of [['L', -1, 0], ['R', 1, 0], ['U', 0, -1], ['D', 0, 1]] as const) {
      for (let k = 1; k <= arms[d]; k++) put(c + dc * k, r + dr * k, `Fire${d}${pad2(p - k + 1)}`, k * STREAM_STEP_MS);
    }
  }

  private charName(ch: CharUnit): string {
    return this.kit?.characters[ch.id] ? ch.id : 'dao';
  }

  private syncChars(): void {
    const { S } = this.L;
    const alive = new Set<number>();
    for (const ch of this.ctrl.battle.chars) {
      alive.add(ch.uid);
      let v = this.chars.get(ch.uid);
      if (!v) {
        const name = this.charName(ch);
        const o = kitOrigin(this.kit!.characters[name], 'feet');
        const sprite = this.add.sprite(0, 0, kitKey(name), 0).setOrigin(o.x, o.y).setScale(S);
        v = { sprite, name, holdUntil: 0 };
        this.chars.set(ch.uid, v);
      }
      const p = unitPos(ch);
      const y = this.L.oy + (p.y + 1) * this.L.cell;
      v.sprite.setPosition(this.L.ox + (p.x + 0.5) * this.L.cell, y).setDepth(this.depthAt(y, LAYER.unit));
      if (v.bubble) v.bubble.setPosition(v.sprite.x, y).setDepth(this.depthAt(y, LAYER.bubble));
      if (ch.ko || this.now < v.holdUntil) continue;
      const moving = ch.c !== ch.nc || ch.r !== ch.nr;
      v.sprite.play(`${v.name}:${moving ? 'walk' : 'idle'}_${ch.facing}`, true);
    }
    for (const [uid, v] of this.chars) {
      if (alive.has(uid)) continue;
      v.sprite.destroy();
      if (v.bubble) this.release(v.bubble);
      this.chars.delete(uid);
    }
  }

  private koChar(uid: number): void {
    const v = this.chars.get(uid);
    if (!v) return;
    v.sprite.play(`${v.name}:trapped`);
    const bubble = this.take(kitKey('trap_bubble'));
    const o = kitOrigin(this.kit!.effects.trap_bubble, 'feet');
    bubble.setOrigin(o.x, o.y).setScale(this.L.S).setPosition(v.sprite.x, v.sprite.y);
    bubble.play('trap_bubble:trap');
    v.bubble = bubble;
    this.time.delayedCall(1400, () => {
      if (v.bubble !== bubble || !bubble.active) return;
      bubble.play('trap_bubble:pop_die');
      this.tweens.add({ targets: v.sprite, alpha: 0, duration: 250 });
      bubble.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => { if (v.bubble === bubble) { this.release(bubble); v.bubble = undefined; } });
    });
  }

  private playParty(anim: 'hurrah' | 'faint'): void {
    for (const [uid, v] of this.chars) {
      const ch = this.ctrl.battle.chars.find((x) => x.uid === uid);
      if (!ch || ch.ko) continue;
      v.sprite.play(`${v.name}:${anim}`);
      v.holdUntil = this.now + 3;
    }
  }

  private monPos(m: MonUnit): { x: number; y: number } {
    const p = unitPos(m);
    // 보스는 3x3 칸을 차지하므로 발밑이 한 줄 아래
    return { x: this.L.ox + (p.x + 0.5) * this.L.cell, y: this.L.oy + (p.y + (m.boss ? 2 : 1)) * this.L.cell };
  }

  private syncMons(): void {
    const alive = new Set<number>();
    for (const m of this.ctrl.battle.mons) {
      alive.add(m.uid);
      let v = this.mons.get(m.uid);
      if (!v) {
        const key = m.def.sprite;
        const sprite = this.add.sprite(0, 0, 'bh-monsters', `${key}/walk/0`).setScale(this.L.S);
        const walk = this.anims.get(`${key}:walk`);
        if (walk) sprite.play({ key: walk.key, startFrame: m.uid % walk.frames.length });
        v = { sprite, key, flashUntil: 0, boss: m.boss };
        this.mons.set(m.uid, v);
      }
      const p = this.monPos(m);
      const s = v.sprite;
      s.setPosition(p.x, p.y).setDepth(this.depthAt(p.y, LAYER.unit));
      if (m.facing === 'right') s.setFlipX(true);
      else if (m.facing === 'left') s.setFlipX(false);
      const attackKey = `${v.key}:attack`;
      const attacking = m.attackCd > 0 && m.attackCd < 0.5 && this.anims.exists(attackKey);
      s.play(attacking ? attackKey : `${v.key}:walk`, true);
      if (this.now >= v.flashUntil) s.clearTint();
      else if (v.boss) s.setTint(0xff9a9a);
      else s.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    }
    for (const [uid, v] of this.mons) {
      if (alive.has(uid)) continue;
      v.sprite.destroy();
      this.mons.delete(uid);
    }
  }

  private killMonster(uid: number, gold: number, boss: boolean, c: number, r: number): void {
    const { cell, k } = this.L;
    const v = this.mons.get(uid);
    const x = v?.sprite.x ?? this.cellX(c);
    const y = v?.sprite.y ?? this.feetY(r);
    this.floatText(x, y - cell * (boss ? 3.2 : 1.5), '+' + formatNumber(gold), '#ffcc33', (boss ? 20 : 14) * k);
    if (!v || !this.art) return;
    this.mons.delete(uid);
    const s = v.sprite;
    s.clearTint();
    const dieKey = `${v.key}:die`;
    if (this.anims.exists(dieKey)) {
      const total = this.anims.get(dieKey)?.duration ?? 0;
      s.play({ key: dieKey, timeScale: Math.max(1, total / 1100) });
      s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => this.tweens.add({ targets: s, alpha: 0, duration: 160, onComplete: () => s.destroy() }));
    } else {
      // 죽는 그림이 없는 몬스터: 물방울에 갇혔다가 터진다
      s.anims.pause();
      const bubble = this.take(kitKey('trap_bubble'));
      const o = kitOrigin(this.kit!.effects.trap_bubble, 'feet');
      bubble.setOrigin(o.x, o.y).setScale(this.L.S * (boss ? 2.4 : 1)).setPosition(s.x, s.y).setDepth(s.depth + 0.5);
      bubble.play('trap_bubble:trap');
      bubble.chain('trap_bubble:pop_die');
      this.tweens.add({ targets: s, alpha: 0, delay: 250, duration: 250 });
      this.time.delayedCall(800, () => { this.release(bubble); s.destroy(); });
    }
    this.time.delayedCall(2500, () => { if (s.active) s.destroy(); });
  }

  private popItem(c: number, r: number, item: 'balloon' | 'power' | 'speed'): void {
    const { cell, k } = this.L;
    const x = this.cellX(c);
    const y = this.feetY(r);
    this.floatText(x, y - cell * 1.6, THEME.stageItems[item], '#b8ff7a', 13 * k);
    if (!this.art) return;
    const name = { balloon: 'balloon_up', power: 'power_up', speed: 'speed_up' }[item];
    const o = kitOrigin(this.kit!.items[name], 'feet');
    const s = this.take(kitKey(name));
    s.setOrigin(o.x, o.y).setScale(this.L.S).setPosition(x, y).setDepth(this.depthAt(y, LAYER.item) + cell);
    this.tweens.add({ targets: s, y: y - cell * 0.8, alpha: 0, delay: 250, duration: 650, onComplete: () => this.release(s) });
  }

  // ── 덮개(체력바, 터치 표시, 도형 모드) ──────────
  private drawOverlay(dt: number): void {
    const g = this.g.clear();
    const { cell, k, W } = this.L;
    const b = this.ctrl.battle;

    if (!this.art) this.drawShapes(g);

    for (const t of this.taps) t.t -= dt;
    this.taps = this.taps.filter((t) => t.t > 0);
    for (const t of this.taps) g.lineStyle(2 * k, 0xfff2a0, Math.min(1, t.t * 4)).strokeRect(t.x - cell / 2 + 2, t.y - cell / 2 + 2, cell - 4, cell - 4);

    // 몬스터 체력
    let boss: MonUnit | undefined;
    for (const m of b.mons) {
      if (m.boss) { boss = m; continue; }
      if (m.hp >= m.maxHp) continue;
      const v = this.mons.get(m.uid);
      const p = v ? { x: v.sprite.x, y: v.sprite.y } : this.monPos(m);
      this.bar(g, p.x, p.y - cell * 1.15, cell * 0.8, m.hp / m.maxHp, 0x6ee36e);
    }
    // 캐릭터 체력(발밑)
    for (const ch of b.chars) {
      if (ch.ko || ch.hp >= ch.maxHp) continue;
      const v = this.chars.get(ch.uid);
      const x = v?.sprite.x ?? this.L.ox + (unitPos(ch).x + 0.5) * cell;
      const y = v?.sprite.y ?? this.L.oy + (unitPos(ch).y + 1) * cell;
      this.bar(g, x, y + 2 * k, cell * 0.7, ch.hp / ch.maxHp, 0x4fb3ff);
    }
    // 보스 체력: 격자 위쪽 큰 막대
    if (boss) {
      const w = Math.min(W - 24 * k, cell * COLS);
      const y = Math.max(8 * k, this.L.oy - cell * 0.75);
      this.bar(g, W / 2, y, w, boss.hp / boss.maxHp, 0xff5a5a, 9 * k);
      this.bossLabel.setVisible(true).setPosition(W / 2, y - 2 * k).setText(displayName(THEME.enemies[boss.def.id]));
    } else this.bossLabel.setVisible(false);

    if (b.phase === 'failed') g.fillStyle(0xff2a2a, 0.15).fillRect(0, 0, this.L.W, this.L.H);
  }

  private bar(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, ratio: number, color: number, h = Math.max(3, 4 * this.L.k)): void {
    g.fillStyle(0x000000, 0.6).fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
    g.fillStyle(color, 1).fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, ratio)), h);
  }

  /** 에셋이 없을 때의 임시 도형 */
  private drawShapes(g: Phaser.GameObjects.Graphics): void {
    const { cell, ox, oy, W, H } = this.L;
    const b = this.ctrl.battle;
    g.fillStyle(0x3e6e33, 1).fillRect(0, 0, W, H);
    g.fillStyle(0x5e9c45, 1).fillRect(ox, oy, cell * COLS, cell * ROWS);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const v = b.cells[idx(c, r)];
        const x = ox + c * cell;
        const y = oy + r * cell;
        if (v === PILLAR) g.fillStyle(0x8a8f9c, 1).fillRect(x + 2, y + 2, cell - 4, cell - 4);
        else if (v === BOX) g.fillStyle(0xc97a3a, 1).fillRect(x + 4, y + 4, cell - 8, cell - 8);
      }
    }
    this.shapeStreams = this.shapeStreams.filter((s) => s.until > this.now);
    for (const s of this.shapeStreams) {
      for (const i of s.cells) {
        const c = i % COLS;
        g.fillStyle(0x7fd4ff, 0.7).fillRect(ox + c * cell + 3, oy + ((i - c) / COLS) * cell + 3, cell - 6, cell - 6);
      }
    }
    for (const bl of b.balloons) g.fillStyle(0x2f7bff, 1).fillCircle(ox + (bl.c + 0.5) * cell, oy + (bl.r + 0.5) * cell, cell * 0.32);
    for (const ch of b.chars) {
      if (ch.ko) continue;
      const p = unitPos(ch);
      const color = { common: 0xe8ecf5, rare: 0x7fb2ff, legend: 0xffcc33 }[CHARACTER_BY_ID[ch.id].rarity];
      g.fillStyle(color, 1).fillCircle(ox + (p.x + 0.5) * cell, oy + (p.y + 0.5) * cell, cell * 0.36);
    }
    for (const m of b.mons) {
      const p = unitPos(m);
      g.fillStyle(m.def.color, 1).fillCircle(ox + (p.x + 0.5) * cell, oy + (p.y + 0.5) * cell, cell * m.def.radius);
    }
  }

  // ── 글자 ───────────────────────────────────────
  private floatText(x: number, y: number, str: string, color: string, size: number): void {
    const t = this.texts.find((tx) => !tx.visible);
    if (!t) return;
    this.tweens.killTweensOf(t);
    t.setText(str).setColor(color).setFontSize(Math.round(size)).setPosition(x, y).setAlpha(1).setVisible(true);
    this.tweens.add({ targets: t, y: y - 26 * this.L.k, alpha: 0, duration: 750, ease: 'Cubic.easeOut', onComplete: () => t.setVisible(false) });
  }

  private showBanner(msg: string): void {
    this.tweens.killTweensOf(this.banner);
    this.banner.setText(msg).setPosition(this.L.W / 2, this.L.oy + this.L.cell * ROWS * 0.4).setAlpha(1).setScale(0.8);
    this.tweens.add({ targets: this.banner, scale: 1, duration: 180, ease: 'Back.easeOut' });
    this.tweens.add({ targets: this.banner, alpha: 0, delay: 1300, duration: 400 });
  }
}

/** 고정 배치용 간단한 정수 해시 */
function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
