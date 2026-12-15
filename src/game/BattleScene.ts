/**
 * 전투 화면 렌더러. 게임 규칙은 전혀 갖지 않고 controller.battle 상태와 이벤트만 그린다.
 *
 * - 붐힐마을 에셋(public/boomhill/, `npm run assets`)이 있으면 스프라이트로 그린다.
 * - 없으면(에셋은 라이선스상 git에 없다) 같은 배치로 임시 도형을 그린다.
 *
 * 화면 구성(위→아래): 마을(집, 나무) / 길(적 3줄) / 왼쪽 끝에 상자 방벽과 캐릭터 4명.
 * 좌표: 캔버스는 기기 픽셀 해상도(main.ts)이고, k 는 "폭 412px 화면" 대비 배율이다.
 */
import Phaser from 'phaser';
import type { GameController } from './controller';
import { SPAWN_X, WALL_X } from '../core/balance';
import { formatNumber } from '../core/format';
import { HEROES, HERO_BY_ID, type HeroId } from '../data/heroes';
import { WAVES_PER_CHAPTER, chapterOf, type ChapterId } from '../data/enemies';
import { THEME, displayName } from '../data/theme';
import type { BattleEvent, Enemy } from '../core/sim';
import { type Kit, kitKey, kitOrigin, queueArt, registerAnims } from './art';

const FONT = 'system-ui, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
/** 장(chapter)마다 길과 풀밭 색조(곱하기 색) */
const CHAPTER_TINT: Record<ChapterId, { road: number; grass: number }> = {
  harbor: { road: 0xf2e2b8, grass: 0xffffff },
  forest: { road: 0xb8a684, grass: 0xb8dca0 },
  plains: { road: 0xe4ecd0, grass: 0xf0ffd8 },
  desert: { road: 0xffd98a, grass: 0xf6dc8c },
};
const D_FX = 100_000; // 투사체, 물줄기
const D_OVERLAY = D_FX + 10; // 체력바, 링
const D_TEXT = D_FX + 20;

interface Layout {
  W: number; H: number;
  /** 폭 412px 기준 배율 */
  k: number;
  /** 스프라이트 배율 */
  S: number;
  /** 붐힐 한 칸(40px) 의 화면 크기 */
  cell: number;
  /** 방벽 중심 x */
  wallX: number;
  /** 방벽 오른쪽 끝(적이 멈추는 선) */
  wallRight: number;
  /** 줄별 발 위치 y */
  lanes: [number, number, number];
  roadTop: number;
  roadBottom: number;
}

interface EnemyView { sprite: Phaser.GameObjects.Sprite; flashUntil: number }
interface Dying { sprite: Phaser.GameObjects.Sprite; key: string; at: number; gold: number; boss: boolean; started: boolean }
interface Shot {
  hero: HeroId; uid: number; t: number; dur: number; arc: number;
  x0: number; y0: number; x1: number; y1: number;
  damage: number; crit: boolean;
  sprite?: Phaser.GameObjects.Sprite;
}
interface Ring { t: number; dur: number; x: number; y: number; r: number; color: number; fill: boolean }

export class BattleScene extends Phaser.Scene {
  private ctrl!: GameController;
  private art = false;
  private kit?: Kit;
  private L!: Layout;
  private bgLayer?: Phaser.GameObjects.Container;
  private grassLayer: (Phaser.GameObjects.TileSprite | Phaser.GameObjects.Image)[] = [];
  private road?: Phaser.GameObjects.TileSprite;
  private tintedFor?: ChapterId;
  private bgGfx!: Phaser.GameObjects.Graphics;
  private g!: Phaser.GameObjects.Graphics;
  private banner!: Phaser.GameObjects.Text;
  private texts: Phaser.GameObjects.Text[] = [];

  private heroSprites = new Map<HeroId, Phaser.GameObjects.Sprite>();
  private heroHop = new Map<HeroId, number>();
  private boxes: { sprite: Phaser.GameObjects.Sprite; key: string; broken: boolean }[] = [];
  private boxFlashUntil = 0;
  private views = new Map<number, EnemyView>();
  private dying: Dying[] = [];
  private shots: Shot[] = [];
  private rings: Ring[] = [];
  private impactAt = new Map<number, number>();
  private spritePool: Phaser.GameObjects.Sprite[] = [];
  private time0 = 0;

  constructor() { super('battle'); }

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
    this.bgGfx = this.add.graphics().setDepth(-1_000_000);
    this.g = this.add.graphics().setDepth(D_OVERLAY);
    this.banner = this.add.text(0, 0, '', {
      fontFamily: FONT, fontStyle: 'bold', color: '#ffffff', stroke: '#1d2a4a', align: 'center',
    }).setOrigin(0.5).setAlpha(0).setDepth(D_TEXT + 1);
    for (let i = 0; i < 40; i++) {
      this.texts.push(this.add.text(0, 0, '', {
        fontFamily: FONT, fontStyle: 'bold', color: '#ffffff', stroke: '#000000',
      }).setOrigin(0.5).setVisible(false).setDepth(D_TEXT));
    }
    if (this.art) {
      for (const def of HEROES) {
        const name = THEME.heroes[def.id].sprite;
        const o = kitOrigin(this.kit!.characters[name], 'feet');
        const s = this.add.sprite(0, 0, kitKey(name), 15).setOrigin(o.x, o.y).setVisible(false);
        s.play(`${name}:idle_right`);
        this.heroSprites.set(def.id, s);
      }
    }
    const relayout = () => this.relayout();
    relayout();
    this.scale.on(Phaser.Scale.Events.RESIZE, relayout);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, relayout));
    this.showWaveBanner(this.ctrl.state.wave, false);
  }

  // ── 배치 ────────────────────────────────────────
  private relayout(): void {
    const W = this.scale.width;
    const H = this.scale.height;
    const k = Math.max(0.5, Math.min(W / 412, H / 400));
    const S = 0.85 * k;
    const cell = 40 * S;
    const wallX = Math.max(W * 0.25, cell * 2.7);
    const lanes: [number, number, number] = [H * 0.54, H * 0.69, H * 0.84];
    this.L = {
      W, H, k, S, cell, wallX, wallRight: wallX + cell * 0.5, lanes,
      roadTop: lanes[0] - cell * 0.95, roadBottom: lanes[2] + cell * 0.35,
    };
    this.banner.setFontSize(Math.round(22 * k)).setStroke('#1d2a4a', Math.round(5 * k));
    for (const t of this.texts) t.setStroke('#000000', Math.max(2, Math.round(3 * k)));
    for (const s of this.heroSprites.values()) s.setScale(S);
    for (const v of this.views.values()) v.sprite.setScale(S);
    if (this.art) this.buildArtBackground();
    else this.drawShapeBackground();
  }

  /** 필드 x(0~100) → 화면 x. 적은 방벽 오른쪽 끝에 발 칸이 닿게 멈춘다 */
  private enemyPos(x: number, lane: number, boss: boolean): { x: number; y: number } {
    const { W, cell, wallRight, lanes } = this.L;
    const half = (boss ? 1.5 : 0.5) * cell;
    const span = W + cell * 2 - wallRight;
    return { x: wallRight + half + ((x - WALL_X) / (SPAWN_X - WALL_X)) * span, y: lanes[lane] ?? lanes[1] };
  }

  private heroBase(id: HeroId): { x: number; y: number } {
    const { wallX, cell, lanes } = this.L;
    const front = wallX - cell * 0.95;
    const back = wallX - cell * 2.05;
    switch (id) {
      case 'archer': return { x: front, y: lanes[0] };
      case 'warrior': return { x: front, y: lanes[1] };
      case 'mage': return { x: front, y: lanes[2] };
      case 'priest': return { x: back, y: (lanes[0] + lanes[1]) / 2 + cell * 0.2 };
    }
  }

  /** 물풍선을 던지는 손 위치 */
  private heroHand(id: HeroId): { x: number; y: number } {
    const p = this.heroBase(id);
    return { x: p.x + this.L.cell * 0.3, y: p.y - this.L.cell * 0.9 };
  }

  private viewPos(uid: number): { x: number; y: number } | undefined {
    const v = this.views.get(uid);
    return v ? { x: v.sprite.x, y: v.sprite.y } : undefined;
  }

  // ── 배경 ────────────────────────────────────────
  private buildArtBackground(): void {
    const { W, H, S, cell, wallX, roadTop, roadBottom, lanes } = this.L;
    const kit = this.kit!;
    this.bgLayer?.destroy(true);
    const layer = this.add.container(0, 0).setDepth(-999_999);
    this.bgLayer = layer;

    this.grassLayer = [this.add.tileSprite(0, 0, W, H, kitKey('grass')).setOrigin(0).setTileScale(S)];
    // 풀밭 무늬(고정 패턴)
    for (let gy = 0; gy * cell < H; gy++) {
      for (let gx = 0; gx * cell < W; gx++) {
        if (hash(gx, gy) % 7 !== 0) continue;
        this.grassLayer.push(this.add.image(gx * cell, gy * cell, kitKey('grass_alt')).setOrigin(0).setScale(S));
      }
    }
    layer.add(this.grassLayer);
    const roadX = wallX - cell * 0.5;
    this.road = this.add.tileSprite(roadX, roadTop, W - roadX, roadBottom - roadTop, kitKey('road')).setOrigin(0).setTileScale(S);
    layer.add(this.road);
    this.tintedFor = undefined;

    // 마을: 방벽 뒤(왼쪽)는 집이 모인 붐힐마을, 오른쪽은 듬성듬성 나무. 뒤 줄부터 그려 앞 줄이 덮게
    const rows: number[] = [];
    for (let y = roadTop - cell * 0.1; y > cell * 0.2; y -= cell * 1.2) rows.push(y);
    for (let ri = rows.length - 1; ri >= 0; ri--) {
      const y = rows[ri];
      for (let i = 0, x = cell * 0.55 + (ri % 2) * cell * 0.5; x < W + cell * 0.5; i++, x += cell * 1.1) {
        const h = hash(i, ri + 11);
        const village = x < wallX + cell * (2.2 - ri * 0.6);
        let name = '';
        if (village && ri < 3) name = h % 5 === 0 ? 'tree' : h % 2 === 0 ? 'house_red' : 'house_blue';
        else if (ri === 0) name = h % 3 === 0 ? 'tree' : '';
        else name = h % (ri === 1 ? 4 : 3) === 0 ? 'tree' : h % 11 === 0 ? 'house_blue' : '';
        if (!name) continue;
        const meta = kit.tiles[name];
        const o = kitOrigin(meta, 'feet');
        layer.add(this.add.image(x, y, kitKey(name), 0).setOrigin(o.x, o.y).setScale(S));
      }
    }
    // 아래쪽 가장자리 나무
    for (let i = 0, x = wallX + cell * 1.5; x < W; i++, x += cell * 1.6) {
      if (hash(i, 99) % 3 !== 0) continue;
      const meta = kit.tiles.tree;
      const o = kitOrigin(meta, 'feet');
      layer.add(this.add.image(x, Math.min(H + cell * 0.6, roadBottom + cell * 1.9), kitKey('tree'), 0).setOrigin(o.x, o.y).setScale(S));
    }

    // 상자 방벽
    for (const b of this.boxes) b.sprite.destroy();
    this.boxes = [];
    const top = lanes[0] - cell * 0.55;
    const bottom = lanes[2] + cell * 0.3;
    const n = Math.max(3, Math.round((bottom - top) / cell) + 1);
    for (let i = 0; i < n; i++) {
      const key = i % 2 === 0 ? 'box_red' : 'box_orange';
      const o = kitOrigin(kit.tiles[key], 'feet');
      const y = top + ((bottom - top) * i) / (n - 1);
      const sprite = this.add.sprite(wallX, y, kitKey(key), 0).setOrigin(o.x, o.y).setScale(S).setDepth(y);
      this.boxes.push({ sprite, key, broken: false });
    }
  }

  private applyChapterTint(): void {
    const id = chapterOf(this.ctrl.state.wave).id;
    if (id === this.tintedFor) return;
    this.tintedFor = id;
    const t = CHAPTER_TINT[id];
    this.road?.setTint(t.road);
    for (const o of this.grassLayer) o.setTint(t.grass);
  }

  private drawShapeBackground(): void {
    const { W, H, cell, wallX, roadTop, roadBottom, lanes } = this.L;
    const g = this.bgGfx.clear();
    g.fillStyle(0x5e9c45, 1).fillRect(0, 0, W, H);
    g.fillStyle(0xc9b07a, 1).fillRect(wallX - cell * 0.5, roadTop, W, roadBottom - roadTop);
    for (let x = cell * 0.6; x < W; x += cell * 1.1) {
      g.fillStyle(0x3f7a33, 1).fillCircle(x, roadTop - cell * 0.9, cell * 0.45);
    }
    const top = lanes[0] - cell * 1.2;
    g.fillStyle(0xd9534f, 1).fillRect(wallX - cell * 0.5, top, cell, lanes[2] - top + cell * 0.3);
  }

  // ── 매 프레임 ──────────────────────────────────
  update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.25);
    this.time0 += dt;
    this.ctrl.advance(dt);
    this.consumeEvents();
    if (this.art) {
      this.applyChapterTint();
      this.syncEnemies();
      this.updateHeroes();
      this.updateBoxes();
      this.updateDying();
    }
    this.updateShots(dt);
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
      case 'attack': {
        const from = this.heroHand(ev.hero);
        const boss = !!this.views.get(ev.uid)?.sprite.getData('boss');
        const to = this.viewPos(ev.uid) ?? this.enemyPos(ev.x, ev.lane, boss);
        const dur = ev.hero === 'warrior' ? 0.14 : ev.hero === 'archer' ? 0.26 : 0.34;
        const arc = (ev.hero === 'warrior' ? 0.2 : ev.hero === 'archer' ? 1.0 : 1.7) * cell;
        const shot: Shot = { hero: ev.hero, uid: ev.uid, t: 0, dur, arc, x0: from.x, y0: from.y, x1: to.x, y1: to.y, damage: ev.damage, crit: ev.crit };
        if (this.art) {
          const s = this.takeSprite(kitKey('balloon'));
          const o = kitOrigin(this.kit!.effects.balloon, 'center');
          s.setOrigin(o.x, o.y).setScale(this.L.S * (ev.hero === 'mage' ? 0.95 : 0.6)).setDepth(D_FX).setPosition(from.x, from.y);
          s.play('balloon:idle');
          shot.sprite = s;
        }
        this.shots.push(shot);
        this.impactAt.set(ev.uid, this.time0 + dur);
        this.heroHop.set(ev.hero, this.time0);
        break;
      }
      case 'kill': {
        const v = this.views.get(ev.uid);
        const at = Math.max(this.time0, this.impactAt.get(ev.uid) ?? 0);
        this.impactAt.delete(ev.uid);
        if (v) {
          this.views.delete(ev.uid);
          v.sprite.anims.pause();
          this.dying.push({ sprite: v.sprite, key: v.sprite.getData('key'), at, gold: ev.gold, boss: ev.boss, started: false });
        } else {
          const p = this.enemyPos(ev.x, ev.lane, ev.boss);
          this.time.delayedCall((at - this.time0) * 1000, () => this.goldText(p.x, p.y - cell * 1.6, ev.gold, ev.boss));
        }
        break;
      }
      case 'fortressHit':
        this.boxFlashUntil = this.time0 + 0.08;
        if (ev.damage > this.ctrl.battle.fortressMaxHp * 0.05) this.cameras.main.shake(90, 0.004);
        break;
      case 'heal': {
        const x = this.L.wallX;
        const y = (this.L.lanes[0] + this.L.lanes[2]) / 2;
        this.rings.push({ t: 0, dur: 0.6, x, y, r: cell * 1.6, color: 0x8dffb0, fill: false });
        this.floatText(x, y - cell * 1.6, '+' + formatNumber(ev.amount), '#8dffb0', 13 * k);
        this.heroHop.set('priest', this.time0);
        break;
      }
      case 'waveStart': this.showWaveBanner(ev.wave, ev.boss); break;
      case 'waveClear':
        this.showBanner('웨이브 클리어!');
        this.playHeroes('hurrah');
        break;
      case 'waveFail':
        this.showBanner(`${THEME.fortressName}이 무너졌다…\n이전 웨이브로 후퇴`);
        this.playHeroes('faint');
        break;
    }
  }

  private showWaveBanner(wave: number, boss: boolean): void {
    const chapter = chapterOf(wave);
    const chapterName = THEME.chapters[chapter.id].name;
    if (boss) this.showBanner(`보스 웨이브 ${wave}\n${displayName(THEME.enemies[chapter.boss])} 등장!`);
    else if ((wave - 1) % WAVES_PER_CHAPTER === 0) this.showBanner(`${chapterName}\nWAVE ${wave}`);
    else this.showBanner(`WAVE ${wave}`);
  }

  private playHeroes(anim: 'hurrah' | 'faint'): void {
    for (const [id, s] of this.heroSprites) {
      const name = THEME.heroes[id].sprite;
      s.play(`${name}:${anim}`);
      s.chain(`${name}:idle_right`);
    }
  }

  // ── 스프라이트 ──────────────────────────────────
  private takeSprite(texture: string): Phaser.GameObjects.Sprite {
    const s = this.spritePool.pop() ?? this.add.sprite(0, 0, texture);
    s.setTexture(texture).setVisible(true).setActive(true).setAlpha(1).setAngle(0);
    return s;
  }

  private releaseSprite(s: Phaser.GameObjects.Sprite): void {
    s.stop();
    s.off(Phaser.Animations.Events.ANIMATION_COMPLETE);
    s.setVisible(false).setActive(false);
    this.spritePool.push(s);
  }

  private syncEnemies(): void {
    const b = this.ctrl.battle;
    const alive = new Set<number>();
    for (const e of b.enemies) {
      alive.add(e.uid);
      let v = this.views.get(e.uid);
      if (!v) v = this.createEnemyView(e);
      const p = this.enemyPos(e.x, e.lane, !!e.def.boss);
      const s = v.sprite;
      s.setPosition(p.x, p.y).setDepth(p.y + e.lane * 0.01);
      const atWall = e.x <= WALL_X;
      const attackKey = `${e.def.sprite}:attack`;
      if (atWall && this.anims.exists(attackKey)) s.play(attackKey, true);
      // 맞으면 잠깐 번쩍(보스는 화면을 크게 가리므로 붉게만)
      if (this.time0 >= v.flashUntil) s.clearTint();
      else if (e.def.boss) s.setTint(0xff9a9a);
      else s.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    }
    // 처치가 아닌 이유(웨이브 재시작 등)로 사라진 적
    for (const [uid, v] of this.views) {
      if (alive.has(uid)) continue;
      v.sprite.destroy();
      this.views.delete(uid);
    }
  }

  private createEnemyView(e: Enemy): EnemyView {
    const key = e.def.sprite;
    const s = this.add.sprite(0, 0, 'bh-monsters', `${key}/walk/0`);
    s.setScale(this.L.S).setData('key', key).setData('boss', !!e.def.boss);
    const walk = this.anims.get(`${key}:walk`);
    // 같은 종류가 똑같이 걷지 않게 시작 프레임을 엇갈린다
    if (walk) s.play({ key: walk.key, startFrame: e.uid % walk.frames.length });
    const v: EnemyView = { sprite: s, flashUntil: 0 };
    this.views.set(e.uid, v);
    return v;
  }

  private updateHeroes(): void {
    const s = this.ctrl.state;
    HEROES.forEach((def, i) => {
      const sprite = this.heroSprites.get(def.id)!;
      const visible = s.heroLevels[def.id] > 0;
      sprite.setVisible(visible);
      if (!visible) return;
      const p = this.heroBase(def.id);
      const hopT = this.time0 - (this.heroHop.get(def.id) ?? -10);
      const hop = hopT < 0.16 ? Math.sin((hopT / 0.16) * Math.PI) * this.L.cell * 0.18 : 0;
      const bob = Math.sin(this.time0 * 3 + i * 1.7) * this.L.k * 1.2;
      sprite.setPosition(p.x, p.y - hop - Math.max(0, bob)).setDepth(p.y);
    });
  }

  private updateBoxes(): void {
    const b = this.ctrl.battle;
    const n = this.boxes.length;
    const intact = Math.ceil((b.fortressHp / Math.max(1, b.fortressMaxHp)) * n);
    const flashing = this.time0 < this.boxFlashUntil;
    this.boxes.forEach((box, i) => {
      const broken = i < n - intact; // 위에서부터 부서진다
      if (broken && !box.broken) box.sprite.play(`${box.key}:break`);
      else if (!broken && box.broken) box.sprite.stop().setFrame(0);
      box.broken = broken;
      if (flashing && !broken) box.sprite.setTint(0xff8080);
      else box.sprite.clearTint();
    });
  }

  private updateDying(): void {
    for (const d of this.dying) {
      if (d.started || this.time0 < d.at) continue;
      d.started = true;
      const s = d.sprite;
      s.clearTint();
      this.goldText(s.x, s.y - this.L.cell * (d.boss ? 3.6 : 1.4), d.gold, d.boss);
      const dieKey = `${d.key}:die`;
      const done = () => {
        this.tweens.add({ targets: s, alpha: 0, duration: 180, onComplete: () => s.destroy() });
      };
      if (this.anims.exists(dieKey)) {
        const total = this.anims.get(dieKey)?.duration ?? 0;
        s.play({ key: dieKey, timeScale: Math.max(1, total / 1300) });
        s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, done);
      } else {
        // 죽는 그림이 없는 몬스터: 물풍선에 갇혔다가 터진다
        const bubble = this.takeSprite(kitKey('trap_bubble'));
        const o = kitOrigin(this.kit!.effects.trap_bubble, 'center');
        const size = d.boss ? 2.6 : 1.1;
        bubble.setOrigin(o.x, o.y).setScale(this.L.S * size).setDepth(s.depth + 0.5)
          .setPosition(s.x, s.y - this.L.cell * (d.boss ? 1.6 : 0.5));
        bubble.play('trap_bubble:trap');
        bubble.chain('trap_bubble:pop_die');
        this.tweens.add({ targets: s, alpha: 0, scale: s.scale * 0.85, delay: 250, duration: 250 });
        this.time.delayedCall(800, () => { this.releaseSprite(bubble); s.destroy(); });
      }
      // 안전장치: 애니메이션 이벤트를 놓쳐도 남지 않게
      this.time.delayedCall(2500, () => { if (s.active) s.destroy(); });
    }
    this.dying = this.dying.filter((d) => !d.started);
  }

  private updateShots(dt: number): void {
    for (const sh of this.shots) {
      sh.t += dt;
      const live = this.viewPos(sh.uid);
      if (live) { sh.x1 = live.x; sh.y1 = live.y - this.L.cell * 0.5; }
      const k = Math.min(1, sh.t / sh.dur);
      const x = sh.x0 + (sh.x1 - sh.x0) * k;
      const y = sh.y0 + (sh.y1 - sh.y0) * k - Math.sin(k * Math.PI) * sh.arc;
      if (sh.sprite) sh.sprite.setPosition(x, y);
      if (k >= 1) this.impact(sh);
    }
    this.shots = this.shots.filter((sh) => sh.t < sh.dur);
  }

  private impact(sh: Shot): void {
    const { cell, k } = this.L;
    if (sh.sprite) { this.releaseSprite(sh.sprite); sh.sprite = undefined; }
    const v = this.views.get(sh.uid);
    if (v) v.flashUntil = this.time0 + 0.07;
    this.floatText(sh.x1, sh.y1 - cell * 0.9, formatNumber(sh.damage), sh.crit ? '#ffd84a' : '#ffffff', (sh.crit ? 18 : 13) * k);
    if (this.art) {
      const parts: [string, number, number][] = [['FireC10', 0, 0]];
      if (sh.hero === 'mage') parts.push(['FireL10', -1, 0], ['FireR10', 1, 0], ['FireU10', 0, -1], ['FireD10', 0, 1]);
      const scale = this.L.S * (sh.hero === 'archer' ? 0.65 : sh.hero === 'warrior' ? 0.85 : 0.8);
      const o = kitOrigin(this.kit!.effects.stream, 'center');
      for (const [anim, dx, dy] of parts) {
        const s = this.takeSprite(kitKey('stream'));
        s.setOrigin(o.x, o.y).setScale(scale).setDepth(D_FX - 1).setPosition(sh.x1 + dx * 40 * scale, sh.y1 + dy * 40 * scale);
        s.play(`stream:${anim}`);
        s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => this.releaseSprite(s));
      }
    } else {
      const r = sh.hero === 'mage' ? ((HERO_BY_ID.mage.splashRadius ?? 8) / (SPAWN_X - WALL_X)) * this.L.W : cell * 0.5;
      this.rings.push({ t: 0, dur: 0.25, x: sh.x1, y: sh.y1, r, color: 0x7fd4ff, fill: true });
    }
  }

  // ── 그래픽 덮개(체력바, 도형 모드) ──────────────
  private drawOverlay(dt: number): void {
    const g = this.g.clear();
    const { cell, k } = this.L;
    const b = this.ctrl.battle;

    if (!this.art) this.drawShapes(g);

    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.dur);
    for (const r of this.rings) {
      const p = r.t / r.dur;
      if (r.fill) g.fillStyle(r.color, 0.3 * (1 - p)).fillCircle(r.x, r.y, r.r * (0.5 + 0.5 * p));
      else g.lineStyle(2 * k, r.color, 1 - p).strokeCircle(r.x, r.y, r.r * (0.5 + 0.5 * p));
    }

    // 체력바
    for (const e of b.enemies) {
      if (e.hp >= e.maxHp && !e.def.boss) continue;
      const boss = !!e.def.boss;
      const v = this.views.get(e.uid);
      const p = v ? { x: v.sprite.x, y: v.sprite.y } : this.enemyPos(e.x, e.lane, boss);
      const top = v ? v.sprite.y - v.sprite.displayHeight * v.sprite.originY : p.y - cell * (boss ? 3 : 1);
      const w = boss ? cell * 2.2 : cell * 0.9;
      const h = Math.max(3, 4 * k);
      const y = top - h - 3 * k;
      g.fillStyle(0x000000, 0.6).fillRect(p.x - w / 2 - 1, y - 1, w + 2, h + 2);
      g.fillStyle(boss ? 0xff5a5a : 0x6ee36e, 1).fillRect(p.x - w / 2, y, w * Math.max(0, e.hp / e.maxHp), h);
    }

    if (b.phase === 'failed') g.fillStyle(0xff2a2a, 0.18).fillRect(0, 0, this.L.W, this.L.H);
  }

  /** 에셋이 없을 때의 임시 도형 */
  private drawShapes(g: Phaser.GameObjects.Graphics): void {
    const { cell } = this.L;
    const s = this.ctrl.state;
    for (const def of HEROES) {
      if (s.heroLevels[def.id] <= 0) continue;
      const p = this.heroBase(def.id);
      g.fillStyle(def.color, 1).fillRoundedRect(p.x - cell * 0.4, p.y - cell * 1.2, cell * 0.8, cell * 1.2, cell * 0.2);
      g.fillStyle(0xf2d1b3, 1).fillCircle(p.x, p.y - cell * 1.35, cell * 0.35);
    }
    for (const e of this.ctrl.battle.enemies) {
      const p = this.enemyPos(e.x, e.lane, !!e.def.boss);
      const r = (e.def.boss ? 1.3 : 0.45) * cell;
      g.fillStyle(e.def.color, 1).fillEllipse(p.x, p.y - r, r * 2, r * 1.8);
      g.fillStyle(0xffffff, 1).fillCircle(p.x - r * 0.35, p.y - r * 1.2, r * 0.22);
    }
    for (const sh of this.shots) {
      const kk = Math.min(1, sh.t / sh.dur);
      const x = sh.x0 + (sh.x1 - sh.x0) * kk;
      const y = sh.y0 + (sh.y1 - sh.y0) * kk - Math.sin(kk * Math.PI) * sh.arc;
      g.fillStyle(0x7fd4ff, 1).fillCircle(x, y, cell * (sh.hero === 'mage' ? 0.35 : 0.22));
    }
  }

  // ── 글자 ───────────────────────────────────────
  private goldText(x: number, y: number, gold: number, boss: boolean): void {
    this.floatText(x, y, '+' + formatNumber(gold), '#ffcc33', (boss ? 20 : 14) * this.L.k);
  }

  private floatText(x: number, y: number, str: string, color: string, size: number): void {
    const t = this.texts.find((tx) => !tx.visible);
    if (!t) return;
    this.tweens.killTweensOf(t);
    t.setText(str).setColor(color).setFontSize(Math.round(size)).setPosition(x, y).setAlpha(1).setVisible(true);
    this.tweens.add({ targets: t, y: y - 28 * this.L.k, alpha: 0, duration: 700, ease: 'Cubic.easeOut', onComplete: () => t.setVisible(false) });
  }

  private showBanner(msg: string): void {
    this.tweens.killTweensOf(this.banner);
    this.banner.setText(msg).setPosition(this.L.W / 2, this.L.H * 0.2).setAlpha(1).setScale(0.8);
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
