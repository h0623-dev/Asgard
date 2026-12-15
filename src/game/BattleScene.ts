/**
 * 전투 화면 렌더러. 게임 규칙은 전혀 갖지 않고 controller.battle 상태와 이벤트만 그린다.
 * 그래픽은 모두 임시 도형이며, IP 아트 리소스를 받으면 스프라이트로 교체한다(docs/04 참고).
 */
import Phaser from 'phaser';
import type { GameController } from './controller';
import { WALL_X } from '../core/balance';
import { formatNumber } from '../core/format';
import { HEROES, HERO_BY_ID, type HeroId } from '../data/heroes';
import type { BattleEvent, Enemy } from '../core/sim';

interface Fx {
  kind: 'arrow' | 'orb' | 'slash' | 'blast' | 'heal';
  t: number;
  dur: number;
  x0: number; y0: number; x1: number; y1: number;
  color: number;
  radius: number;
}

const SKY = 0x1b2540;
const SKY_LOW = 0x2d3b5e;
const MOUNTAIN = 0x24304d;
const GROUND = 0x3b4a2f;
const GROUND_DARK = 0x2c3823;
const STONE = 0x8a8f9c;
const STONE_DARK = 0x5d6270;

export class BattleScene extends Phaser.Scene {
  private ctrl!: GameController;
  private bg!: Phaser.GameObjects.Graphics;
  private g!: Phaser.GameObjects.Graphics;
  private banner!: Phaser.GameObjects.Text;
  private texts: Phaser.GameObjects.Text[] = [];
  private fx: Fx[] = [];
  private hitFlash = new Map<number, number>();
  private time0 = 0;

  constructor() { super('battle'); }

  init(data: { ctrl: GameController }): void { this.ctrl = data.ctrl; }

  create(): void {
    this.bg = this.add.graphics();
    this.g = this.add.graphics();
    this.banner = this.add.text(0, 0, '', {
      fontFamily: 'system-ui, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
      fontSize: '22px', fontStyle: 'bold', color: '#ffffff', stroke: '#000000', strokeThickness: 5, align: 'center',
    }).setOrigin(0.5).setAlpha(0).setDepth(10);
    for (let i = 0; i < 40; i++) {
      this.texts.push(this.add.text(0, 0, '', {
        fontFamily: 'system-ui, sans-serif', fontSize: '14px', fontStyle: 'bold', color: '#ffffff', stroke: '#000000', strokeThickness: 3,
      }).setOrigin(0.5).setVisible(false).setDepth(9));
    }
    const layout = () => this.drawBackground();
    layout();
    this.scale.on(Phaser.Scale.Events.RESIZE, layout);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, layout));
    this.showBanner(`WAVE ${this.ctrl.state.wave}`);
  }

  // ── 좌표 변환 ───────────────────────────────────
  private get W() { return this.scale.width; }
  private get H() { return this.scale.height; }
  private get groundY() { return this.H * 0.8; }
  /** 필드 1단위의 픽셀 크기 */
  private get u() { return Math.min(this.W / 100, this.H / 45); }
  /** 캐릭터 그리기 배율(필드 단위보다 크게 보여 가독성 확보) */
  private get su() { return this.u * 1.5; }
  private fx_(x: number) { return (x / 100) * this.W; }
  private laneY(lane: number) { return this.groundY + (lane - 1) * this.H * 0.05; }
  private wallTop() { return this.groundY - this.H * 0.42; }
  private heroPos(id: HeroId): { x: number; y: number } {
    const top = this.wallTop();
    switch (id) {
      case 'warrior': return { x: this.fx_(WALL_X) + this.su * 0.6, y: this.laneY(1) - this.su * 3.1 };
      case 'archer': return { x: this.fx_(WALL_X * 0.78), y: top - this.su * 3 };
      case 'mage': return { x: this.fx_(WALL_X * 0.48), y: top - this.su * 3 };
      case 'priest': return { x: this.fx_(WALL_X * 0.18), y: top - this.su * 3 };
    }
  }
  /** 적은 전사 앞에 멈춰 서도록 렌더 위치를 살짝 오른쪽으로 민다 */
  private enemyPos(e: { x: number; lane: number }) { return { x: this.fx_(e.x) + this.su * 3.2, y: this.laneY(e.lane) }; }

  // ── 배경 ────────────────────────────────────────
  private drawBackground(): void {
    const { W, H } = this;
    const g = this.bg.clear();
    g.fillStyle(SKY, 1).fillRect(0, 0, W, H);
    g.fillStyle(SKY_LOW, 1).fillRect(0, H * 0.35, W, H * 0.45);
    // 먼 산
    g.fillStyle(MOUNTAIN, 1);
    const peaks = 7;
    for (let i = 0; i <= peaks; i++) {
      const cx = (i / peaks) * W;
      const ph = H * (0.18 + ((i * 37) % 10) / 60);
      g.fillTriangle(cx - W * 0.16, this.groundY, cx, this.groundY - ph, cx + W * 0.16, this.groundY);
    }
    // 별
    g.fillStyle(0xffffff, 0.6);
    for (let i = 0; i < 30; i++) g.fillRect(((i * 97) % 100) / 100 * W, ((i * 53) % 35) / 100 * H, 1.5, 1.5);
    // 땅
    g.fillStyle(GROUND, 1).fillRect(0, this.groundY - this.H * 0.07, W, H);
    g.fillStyle(GROUND_DARK, 1).fillRect(0, this.groundY + this.H * 0.09, W, H);
    // 성채
    const wx = this.fx_(WALL_X);
    const top = this.wallTop();
    const u = this.u;
    g.fillStyle(STONE_DARK, 1).fillRect(0, top, wx, this.groundY - top + u * 2);
    g.fillStyle(STONE, 1).fillRect(0, top, wx - u, this.groundY - top + u * 2);
    const merlon = Math.max(6, wx / 5);
    for (let x = 0; x < wx - u; x += merlon * 1.6) g.fillRect(x, top - u * 2.2, merlon, u * 2.2);
    g.fillStyle(STONE_DARK, 1);
    for (let row = 0; row < 8; row++) {
      const y = top + row * ((this.groundY - top) / 8);
      g.fillRect(0, y, wx - u, 1);
    }
    // 성문
    g.fillStyle(0x4a3424, 1).fillRoundedRect(wx * 0.3, this.groundY - u * 7, wx * 0.45, u * 7, { tl: u * 2, tr: u * 2, bl: 0, br: 0 });
  }

  // ── 매 프레임 ──────────────────────────────────
  update(_time: number, delta: number): void {
    const dt = delta / 1000;
    this.time0 += dt;
    this.ctrl.advance(dt);
    this.consumeEvents();
    this.updateFx(dt);
    this.draw();
  }

  private consumeEvents(): void {
    const events = this.ctrl.battle.events;
    if (events.length === 0) return;
    for (const ev of events) this.onEvent(ev);
    events.length = 0;
    this.ctrl.emit();
  }

  private onEvent(ev: BattleEvent): void {
    switch (ev.type) {
      case 'attack': {
        const from = this.heroPos(ev.hero);
        const to = this.enemyPos(ev);
        to.y -= this.u * 2;
        const color = HERO_BY_ID[ev.hero].color;
        if (ev.hero === 'warrior') this.fx.push({ kind: 'slash', t: 0, dur: 0.18, x0: to.x, y0: to.y, x1: to.x, y1: to.y, color: 0xffffff, radius: this.u * 4 });
        else if (ev.hero === 'archer') this.fx.push({ kind: 'arrow', t: 0, dur: 0.16, x0: from.x, y0: from.y, x1: to.x, y1: to.y, color, radius: 0 });
        else if (ev.hero === 'mage') {
          this.fx.push({ kind: 'orb', t: 0, dur: 0.22, x0: from.x, y0: from.y, x1: to.x, y1: to.y, color, radius: this.u * 1.2 });
          this.fx.push({ kind: 'blast', t: -0.22, dur: 0.25, x0: to.x, y0: to.y, x1: to.x, y1: to.y, color, radius: (HERO_BY_ID.mage.splashRadius ?? 8) * (this.W / 100) });
        }
        this.hitFlash.set(ev.uid, this.time0);
        this.floatText(to.x, to.y - this.u * 2, formatNumber(ev.damage), ev.crit ? '#ffd84a' : '#ffffff', ev.crit ? 18 : 13);
        break;
      }
      case 'kill': {
        const p = this.enemyPos(ev);
        this.floatText(p.x, p.y - this.u * 6, '+' + formatNumber(ev.gold), '#ffcc33', ev.boss ? 20 : 14);
        this.hitFlash.delete(ev.uid);
        break;
      }
      case 'fortressHit':
        if (ev.damage > this.ctrl.battle.fortressMaxHp * 0.05) this.cameras.main.shake(90, 0.004);
        break;
      case 'heal': {
        const p = this.heroPos('priest');
        this.fx.push({ kind: 'heal', t: 0, dur: 0.6, x0: p.x, y0: p.y, x1: p.x, y1: p.y, color: 0x8dffb0, radius: this.fx_(WALL_X) * 0.7 });
        break;
      }
      case 'waveStart': this.showBanner(ev.boss ? `보스 웨이브 ${ev.wave}!` : `WAVE ${ev.wave}`); break;
      case 'waveClear': this.showBanner('웨이브 클리어'); break;
      case 'waveFail': this.showBanner('성채 함락…\n이전 웨이브로 후퇴'); break;
    }
  }

  private floatText(x: number, y: number, str: string, color: string, size: number): void {
    const t = this.texts.find((tx) => !tx.visible);
    if (!t) return;
    this.tweens.killTweensOf(t);
    t.setText(str).setColor(color).setFontSize(size).setPosition(x, y).setAlpha(1).setVisible(true);
    this.tweens.add({ targets: t, y: y - 28, alpha: 0, duration: 700, ease: 'Cubic.easeOut', onComplete: () => t.setVisible(false) });
  }

  private showBanner(msg: string): void {
    this.tweens.killTweensOf(this.banner);
    this.banner.setText(msg).setPosition(this.W / 2, this.H * 0.16).setAlpha(1).setScale(0.8);
    this.tweens.add({ targets: this.banner, scale: 1, duration: 180, ease: 'Back.easeOut' });
    this.tweens.add({ targets: this.banner, alpha: 0, delay: 1100, duration: 400 });
  }

  private updateFx(dt: number): void {
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter((f) => f.t < f.dur);
  }

  private draw(): void {
    const g = this.g.clear();
    const u = this.u;
    const b = this.ctrl.battle;
    const s = this.ctrl.state;

    // 영웅
    HEROES.forEach((def, i) => {
      const lv = s.heroLevels[def.id];
      if (lv <= 0) return;
      const p = this.heroPos(def.id);
      const bob = Math.sin(this.time0 * 4 + i) * u * 0.25;
      this.drawHero(g, p.x, p.y + bob, def.color, this.su, def.id);
    });

    // 적 (뒤 줄부터)
    const sorted = [...b.enemies].sort((a, c) => a.lane - c.lane || c.x - a.x);
    for (const e of sorted) this.drawEnemy(g, e, this.su);

    // 이펙트
    for (const f of this.fx) {
      if (f.t < 0) continue;
      const k = f.t / f.dur;
      switch (f.kind) {
        case 'arrow': {
          const x = f.x0 + (f.x1 - f.x0) * k;
          const y = f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * u * 4;
          g.lineStyle(2, 0xf3e3b5, 1).lineBetween(x - u * 1.6, y, x, y);
          break;
        }
        case 'orb': {
          const x = f.x0 + (f.x1 - f.x0) * k;
          const y = f.y0 + (f.y1 - f.y0) * k;
          g.fillStyle(f.color, 0.35).fillCircle(x, y, f.radius * 2);
          g.fillStyle(0xffffff, 1).fillCircle(x, y, f.radius);
          break;
        }
        case 'blast':
          g.fillStyle(f.color, 0.45 * (1 - k)).fillCircle(f.x0, f.y0, f.radius * (0.4 + 0.6 * k));
          break;
        case 'slash':
          g.lineStyle(3, f.color, 1 - k);
          g.beginPath();
          g.arc(f.x0 - f.radius * 0.5, f.y0, f.radius, -0.9 + k * 0.4, 0.9 + k * 0.4, false);
          g.strokePath();
          break;
        case 'heal':
          g.fillStyle(f.color, 0.25 * (1 - k)).fillCircle(f.x0, f.y0, f.radius * (0.5 + k));
          break;
      }
    }

    // 실패 시 성채 붉게
    if (b.phase === 'failed') {
      g.fillStyle(0xff2a2a, 0.18).fillRect(0, 0, this.W, this.H);
    }
  }

  private drawHero(g: Phaser.GameObjects.Graphics, x: number, y: number, color: number, u: number, id: HeroId): void {
    // 몸통
    g.fillStyle(0x000000, 0.25).fillEllipse(x, y + u * 3.1, u * 3, u * 0.8);
    g.fillStyle(color, 1).fillRoundedRect(x - u * 1.2, y - u * 0.5, u * 2.4, u * 3.2, u * 0.6);
    // 머리
    g.fillStyle(0xf2d1b3, 1).fillCircle(x, y - u * 1.4, u * 1.1);
    g.fillStyle(0x222222, 1).fillRect(x - u * 0.55, y - u * 1.55, u * 0.3, u * 0.3);
    // 무기
    g.lineStyle(Math.max(1.5, u * 0.35), 0xdddddd, 1);
    if (id === 'warrior') g.lineBetween(x + u * 1.2, y + u * 0.8, x + u * 3, y - u * 1.6);
    else if (id === 'archer') { g.beginPath(); g.arc(x + u * 1.6, y + u * 0.6, u * 1.6, -1.3, 1.3, false); g.strokePath(); }
    else if (id === 'mage') { g.lineBetween(x + u * 1.5, y + u * 2.5, x + u * 1.5, y - u * 2); g.fillStyle(0x9fd0ff, 1).fillCircle(x + u * 1.5, y - u * 2.2, u * 0.6); }
    else { g.lineBetween(x + u * 1.5, y + u * 2.5, x + u * 1.5, y - u * 1.8); g.lineBetween(x + u * 0.9, y - u * 1.2, x + u * 2.1, y - u * 1.2); }
  }

  private drawEnemy(g: Phaser.GameObjects.Graphics, e: Enemy, u: number): void {
    const p = this.enemyPos(e);
    const r = e.def.radius * u;
    const flashing = (this.time0 - (this.hitFlash.get(e.uid) ?? -1)) < 0.08;
    const walk = e.x > WALL_X ? Math.abs(Math.sin(this.time0 * 8 + e.uid)) * r * 0.15 : 0;
    const cy = p.y - r - walk;
    g.fillStyle(0x000000, 0.25).fillEllipse(p.x, p.y, r * 2, r * 0.5);
    g.fillStyle(flashing ? 0xffffff : e.def.color, 1).fillEllipse(p.x, cy, r * 2, r * 1.8);
    if (e.def.boss) {
      g.fillStyle(0xffd84a, 1).fillTriangle(p.x - r * 0.6, cy - r * 0.7, p.x - r * 0.3, cy - r * 1.4, p.x, cy - r * 0.8);
      g.fillTriangle(p.x, cy - r * 0.8, p.x + r * 0.3, cy - r * 1.4, p.x + r * 0.6, cy - r * 0.7);
    }
    // 눈 (성채 쪽 = 왼쪽을 본다)
    g.fillStyle(0xffffff, 1).fillCircle(p.x - r * 0.45, cy - r * 0.2, r * 0.25).fillCircle(p.x - r * 0.05, cy - r * 0.2, r * 0.25);
    g.fillStyle(0x111111, 1).fillCircle(p.x - r * 0.52, cy - r * 0.18, r * 0.12).fillCircle(p.x - r * 0.12, cy - r * 0.18, r * 0.12);
    // 체력바
    if (e.hp < e.maxHp || e.def.boss) {
      const w = Math.max(r * 2, u * 4);
      const y = cy - r * (e.def.boss ? 1.7 : 1.3);
      g.fillStyle(0x000000, 0.6).fillRect(p.x - w / 2, y, w, 4);
      g.fillStyle(e.def.boss ? 0xff5a5a : 0x6ee36e, 1).fillRect(p.x - w / 2, y, w * Math.max(0, e.hp / e.maxHp), 4);
    }
  }
}
