/**
 * 꾸미기 화면(캐릭터 탭의 '꾸미기'): 캐릭터 고르기, 입은 모습 미리 보기(걷는 모습·물풍선·이름표),
 * 머리·등·손 장식과 물풍선·이름표 고르기, 사기 전에 미리 입어 보기.
 * 규칙은 shared/deco.ts. 사기·입기는 서버에 요청만 하고, 서버가 보낸 프로필로 다시 그린다
 */
import { sfx } from '../audio/sound.ts';
import { CHARACTERS, CHAR_IDS, type CharId } from '../shared/data.ts';
import { DECOS, DECO_IDS, DECO_KINDS, KIND_NAMES, isPart, type CharWear, type DecoId, type DecoKind } from '../shared/deco.ts';
import type { Profile } from '../shared/progression.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { CELL, dressedChar, effectSheet, frameAt, loadKit, type Anim, type Sheet, type SpriteMeta } from './canvas-art.ts';
import { decoImage, loadDecoJson, type BombInfo } from './dress.ts';
import { el } from './dom.ts';
import { showModal, toast } from './modal.ts';
import { decoIcon, hasArt, icon, plateName, portrait } from './pics.ts';

export interface DecoHost {
  readonly profile: Profile | null;
  readonly online: boolean;
  send(msg: ClientMsg): boolean;
  /** 로비를 다시 그린다 */
  render(): void;
}

type Dir = 'down' | 'left' | 'up' | 'right';
const TURN: Dir[] = ['down', 'left', 'up', 'right'];
/** '없음' 칸 이름 */
const NONE_NAME: Record<DecoKind, string> = { head: '장식 없음', back: '장식 없음', hand: '장식 없음', bomb: '기본 물풍선', plate: '이름표 없음' };

/** 미리 보기 캔버스(원본 픽셀, 화면에서는 2배) */
const PW = 140;
const PH = 118;
const FEET = 104;
/** 캐릭터와 물풍선이 서는 x */
const BODY_X = 54;
const BALL_X = 112;

export class DecoEditor {
  private readonly host: DecoHost;
  private char: CharId | null = null;
  private kind: DecoKind = 'head';
  private dir: Dir = 'down';
  /** 사기 전에 미리 입어 보는 것 */
  private trying: DecoId | null = null;

  constructor(host: DecoHost) { this.host = host; }

  /** 들어올 때. char: 그 캐릭터부터(캐릭터 상세의 '꾸미기'). 처음에는 팀의 공격 자리(판에 나오는 캐릭터) */
  open(char?: CharId): void {
    if (char) this.char = char;
    this.trying = null;
  }

  private owned(p: Profile): CharId[] { return CHAR_IDS.filter((id) => p.chars[id]); }

  private pickChar(p: Profile): CharId {
    if (!this.char || !p.chars[this.char]) this.char = p.team[0] ?? this.owned(p)[0];
    return this.char;
  }

  /** 미리 보기 차림(미리 입어 보는 것을 얹어서) */
  private previewLook(p: Profile, char: CharId): { wear: CharWear; bomb: DecoId | null; plate: DecoId | null } {
    const wear: CharWear = { ...p.wear[char] };
    let { bomb, plate } = p;
    const t = this.trying;
    if (t) {
      const k = DECOS[t].kind;
      if (isPart(k)) wear[k] = t;
      else if (k === 'bomb') bomb = t;
      else plate = t;
    }
    return { wear, bomb, plate };
  }

  view(): HTMLElement {
    const p = this.host.profile;
    const box = el('div', { class: 'deco-view' });
    if (!p) { box.append(el('section', { class: 'card' }, el('p', { class: 'notice' }, '서버에 연결되면 꾸밀 수 있어요'))); return box; }
    if (this.trying && p.decos.includes(this.trying)) this.trying = null;
    const char = this.pickChar(p);
    const look = this.previewLook(p, char);
    const online = this.host.online;

    // 캐릭터 고르기
    const chars = el('div', { class: 'deco-chars' });
    for (const id of this.owned(p)) {
      const worn = Object.keys(p.wear[id] ?? {}).length;
      const b = el('button', { type: 'button', class: `deco-char${id === char ? ' sel' : ''}` }, portrait(id, 38), el('small', {}, CHARACTERS[id].name),
        worn ? el('i', { class: 'deco-dot', title: '장식을 입었어요' }) : el('span'));
      b.addEventListener('click', () => { if (id !== char) { this.char = id; this.trying = null; this.host.render(); } });
      chars.append(b);
    }

    // 미리 보기
    const canvas = el('canvas', { class: 'deco-canvas', width: String(PW), height: String(PH), 'aria-label': `${CHARACTERS[char].name} 미리 보기` }) as HTMLCanvasElement;
    this.animate(canvas, char, look.wear, look.bomb);
    const turn = el('button', { type: 'button', class: 'btn small deco-turn', 'aria-label': '돌려 보기' }, '돌려 보기');
    turn.addEventListener('click', () => { this.dir = TURN[(TURN.indexOf(this.dir) + 1) % TURN.length]; this.host.render(); });
    const stage = el('div', { class: 'deco-stage' }, canvas, turn, el('div', { class: 'deco-plate' }, plateName(p.name, look.plate)));

    // 입은 것 요약
    const parts = el('div', { class: 'deco-worn' });
    for (const k of DECO_KINDS) {
      const id = isPart(k) ? look.wear[k] : k === 'bomb' ? look.bomb : look.plate;
      parts.append(el('span', { class: `deco-worn-item${id ? ' on' : ''}` }, el('b', {}, KIND_NAMES[k]), id ? DECOS[id].name : '없음'));
    }

    // 미리 입어 보는 중: 사기
    let trybar: HTMLElement | string = '';
    if (this.trying) {
      const t = this.trying;
      const def = DECOS[t];
      const buy = el('button', { type: 'button', class: 'btn primary' }, '사기', el('small', {}, `${def.price} 코인`)) as HTMLButtonElement;
      buy.disabled = !online;
      buy.addEventListener('click', () => this.buy(p, t, char));
      const stop = el('button', { type: 'button', class: 'btn' }, '그만 보기');
      stop.addEventListener('click', () => { this.trying = null; this.host.render(); });
      trybar = el('div', { class: 'deco-try' }, el('div', { class: 'grow' }, el('b', {}, `'${def.name}' 입어 보는 중`),
        el('small', {}, p.coins >= def.price ? `사면 ${isPart(def.kind) ? `${CHARACTERS[char].name}에게 바로 입혀요` : '바로 써요'}` : `코인이 ${def.price - p.coins} 모자라요`)), stop, buy);
    }

    // 고르기
    const seg = el('div', { class: 'seg deco-seg' });
    for (const k of DECO_KINDS) {
      const b = el('button', { type: 'button', class: `btn${this.kind === k ? ' on' : ''}` }, KIND_NAMES[k]);
      b.addEventListener('click', () => { if (k !== this.kind) { this.kind = k; this.host.render(); } });
      seg.append(b);
    }
    const grid = el('div', { class: 'deco-grid' });
    const kind = this.kind;
    const cur = isPart(kind) ? p.wear[char]?.[kind] ?? null : kind === 'bomb' ? p.bomb : p.plate;
    const none = el('button', { type: 'button', class: `deco-item none${!cur && !(this.trying && DECOS[this.trying].kind === kind) ? ' on' : ''}` },
      el('div', { class: 'pic deco-ico none', style: '--s:44px' }, el('span', { class: 'pic-txt' }, '×')), el('b', {}, NONE_NAME[kind]), el('small', {}, cur ? '벗기' : '쓰는 중'));
    none.addEventListener('click', () => {
      this.trying = null;
      if (cur) this.wear(kind, null, char);
      else this.host.render();
    });
    grid.append(none);
    for (const id of DECO_IDS) {
      const def = DECOS[id];
      if (def.kind !== kind) continue;
      const own = p.decos.includes(id);
      const on = cur === id;
      const trying = this.trying === id;
      const state = on ? '쓰는 중' : own ? '가짐' : `${def.price} 코인`;
      const b = el('button', { type: 'button', class: `deco-item k-${kind}${on ? ' on' : ''}${own ? ' own' : ' shop'}${trying ? ' trying' : ''}${!own && p.coins < def.price ? ' poor' : ''}` },
        decoIcon(id, 44), el('b', {}, def.name), el('small', {}, state));
      b.addEventListener('click', () => {
        if (own) {
          this.trying = null;
          this.wear(kind, on ? null : id, char);
          return;
        }
        this.trying = trying ? null : id;
        this.host.render();
      });
      grid.append(b);
    }
    // 한 카드에: 미리 보기(목록을 내려도 위에 붙어 있다) → 입은 것 → 고르기
    const card = el('section', { class: 'card deco-top' },
      el('div', { class: 'row' }, el('h3', {}, '꾸미기'), el('div', { class: 'grow' }), el('div', { class: 'l-coins' }, icon('coin', '₩', 16), el('b', {}, String(p.coins)))),
      el('p', { class: 'muted' }, '캐릭터마다 머리·등·손 장식을 입히고, 물풍선과 이름표를 골라요. 판·전투·광장에서 모두에게 보여요. 한 번 산 장식은 가진 캐릭터 누구에게나 입힐 수 있어요.'),
      chars,
      el('div', { class: 'deco-pin' }, stage, trybar),
      parts, seg,
      el('p', { class: 'muted deco-hint' }, isPart(kind)
        ? `${CHARACTERS[char].name}의 ${KIND_NAMES[kind]} 장식이에요. 가진 것은 누르면 입고(입은 것을 다시 누르면 벗어요), 안 가진 것은 누르면 먼저 입어 볼 수 있어요.`
        : kind === 'bomb' ? '판에 놓는 물풍선과 전투에서 던지는 물풍선이 바뀌어요. 안 가진 것은 누르면 먼저 볼 수 있어요.' : '광장·방·판에서 이름 뒤에 깔려요. 안 가진 것은 누르면 먼저 볼 수 있어요.'),
      grid);
    if (!online) card.append(el('p', { class: 'notice' }, '서버에 연결된 뒤에 사고 입을 수 있습니다'));
    box.append(card);
    return box;
  }

  private wear(kind: DecoKind, id: DecoId | null, char: CharId): void {
    if (!this.host.online) { toast('서버에 연결된 뒤에 입을 수 있습니다'); return; }
    sfx('card');
    this.host.send(isPart(kind) ? { t: 'wearDeco', kind, id, char } : { t: 'wearDeco', kind, id });
  }

  private buy(p: Profile, id: DecoId, char: CharId): void {
    const def = DECOS[id];
    if (p.coins < def.price) { toast(`코인이 ${def.price - p.coins} 모자라요. 코인은 판을 마치면 얻습니다`); return; }
    const after = isPart(def.kind) ? `사면 ${CHARACTERS[char].name}에게 바로 입혀요.` : '사면 바로 써요.';
    showModal(`'${def.name}' 사기`, `${def.price} 코인을 써서 '${def.name}'을(를) 살까요? ${after} (지금 ${p.coins} 코인)`, [
      { label: '그만두기', back: true },
      {
        label: `${def.price} 코인으로 사기`, primary: true, onClick: () => {
          sfx('star');
          this.host.send(isPart(def.kind) ? { t: 'buyDeco', id, char } : { t: 'buyDeco', id });
        },
      },
    ]);
  }

  /** 미리 보기: 걷는 캐릭터와 그 옆의 물풍선. 캔버스가 화면에서 빠지면 멈춘다 */
  private animate(canvas: HTMLCanvasElement, char: CharId, wear: CharWear, bomb: DecoId | null): void {
    const g = canvas.getContext('2d');
    if (!g || !hasArt()) return;
    g.imageSmoothingEnabled = false;
    const dir = this.dir;
    let body: { sheet: Sheet; meta: SpriteMeta } | null = null;
    let ball: { sheet: Sheet; meta: { frame_w: number; frame_h: number; columns: number; offset: { x: number; y: number }; animations: Record<string, Anim> } } | null = null;
    void dressedChar(char, wear).then((x) => { body = x; });
    void (async () => {
      if (bomb) {
        const json = await loadDecoJson();
        const info: BombInfo | undefined = json?.bomb[bomb];
        const img = info ? await decoImage(info.file) : null;
        if (info && img) { ball = { sheet: img, meta: info }; return; }
      }
      const [kit, sheet] = await Promise.all([loadKit(), effectSheet('balloon')]);
      const meta = kit.effects?.balloon;
      if (sheet && meta) ball = { sheet, meta };
    })().catch(() => {});
    const start = performance.now();
    let seen = false;
    const draw = (now: number) => {
      if (canvas.isConnected) seen = true;
      else if (seen || now - start > 3000) return;
      const t = now - start;
      g.clearRect(0, 0, PW, PH);
      // 발밑 그림자
      g.fillStyle = 'rgba(20,40,15,.28)';
      g.beginPath(); g.ellipse(BODY_X, FEET - 2, 16, 4, 0, 0, Math.PI * 2); g.fill();
      if (ball) {
        const a = ball.meta.animations.idle;
        const f = a ? frameAt(a, t) : 0;
        const m = ball.meta;
        g.drawImage(ball.sheet, (f % m.columns) * m.frame_w, Math.floor(f / m.columns) * m.frame_h, m.frame_w, m.frame_h,
          Math.round(BALL_X - CELL / 2 + m.offset.x), Math.round(FEET - CELL + m.offset.y), m.frame_w, m.frame_h);
      }
      if (body) {
        const m = body.meta;
        const a = m.animations[`walk_${dir}`] ?? m.animations[`idle_${dir}`];
        const f = a ? frameAt(a, t) : 0;
        g.drawImage(body.sheet, (f % m.columns) * m.frame_w, Math.floor(f / m.columns) * m.frame_h, m.frame_w, m.frame_h,
          Math.round(BODY_X - CELL / 2 + m.offset.x), Math.round(FEET - CELL + m.offset.y), m.frame_w, m.frame_h);
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  }
}
