/**
 * 꾸미기 화면(캐릭터 탭의 '꾸미기'): 캐릭터 고르기, 입은 모습 미리 보기(걷는 모습·물풍선 또는 주사위·이름표),
 * 머리·등·손 장식과 물풍선·주사위·이름표 고르기, 사기 전에 미리 입어 보기. 장식·물풍선·주사위는 고른 캐릭터의 것(캐릭터마다 따로 산다), 이름표는 계정의 것.
 * 규칙은 shared/deco.ts. 사기·입기는 서버에 요청만 하고, 서버가 보낸 프로필로 다시 그린다
 */
import { sfx } from '../audio/sound.ts';
import { CHARACTERS, CHAR_IDS, type CharId } from '../shared/data.ts';
import { DECOS, DECO_IDS, DECO_KINDS, KIND_NAMES, decoGems, isCharKind, isPart, ownsDeco, type CharWear, type DecoId, type DecoKind } from '../shared/deco.ts';
import type { Profile } from '../shared/progression.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { CELL, dressedChar, effectSheet, frameAt, loadKit, type Anim, type Sheet, type SpriteMeta } from './canvas-art.ts';
import { DIE_CYCLE, DIE_REST, dieSrc } from './dice.ts';
import { decoImage, loadDecoJson, type BombInfo } from './dress.ts';
import { el } from './dom.ts';
import { showModal, toast } from './modal.ts';
import { decoIcon, hasArt, icon, plateName, portrait } from './pics.ts';
import { gemIcon, priceTag } from './wallet-ui.ts';
import { isWide, toRight } from './panes.ts';

export interface DecoHost {
  readonly profile: Profile | null;
  readonly online: boolean;
  send(msg: ClientMsg): boolean;
  /** 로비를 다시 그린다 */
  render(): void;
  /** 다이아 충전 창 */
  topUp(): void;
}

type Dir = 'down' | 'left' | 'up' | 'right';
const TURN: Dir[] = ['down', 'left', 'up', 'right'];
/** '없음' 칸 이름 */
const NONE_NAME: Record<DecoKind, string> = { head: '장식 없음', back: '장식 없음', hand: '장식 없음', bomb: '기본 물풍선', dice: '기본 주사위', plate: '이름표 없음' };
/** 미리 보기 주사위: 이만큼 쉬었다가(ms) 한 번 구른다 */
const DIE_REST_MS = 1600;
const DIE_ROLL_MS = 640;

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
  private previewLook(p: Profile, char: CharId): { wear: CharWear; bomb: DecoId | null; dice: DecoId | null; plate: DecoId | null } {
    const wear: CharWear = { ...p.wear[char] };
    let plate = p.plate;
    const t = this.trying;
    if (t) {
      const k = DECOS[t].kind;
      if (isCharKind(k)) wear[k] = t;
      else plate = t;
    }
    return { wear, bomb: wear.bomb ?? null, dice: wear.dice ?? null, plate };
  }

  view(): HTMLElement {
    const p = this.host.profile;
    const box = el('div', { class: 'deco-view' });
    if (!p) { box.append(el('section', { class: 'card' }, el('p', { class: 'notice' }, '서버에 연결되면 꾸밀 수 있어요'))); return box; }
    const char = this.pickChar(p);
    if (this.trying && ownsDeco(p, this.trying, char)) this.trying = null;
    const look = this.previewLook(p, char);
    const online = this.host.online;

    // 캐릭터 고르기
    const chars = el('div', { class: 'deco-chars' });
    for (const id of this.owned(p)) {
      const worn = Object.keys(p.wear[id] ?? {}).length;
      const b = el('button', { type: 'button', class: `deco-char${id === char ? ' sel' : ''}` }, portrait(id, 38), el('small', {}, CHARACTERS[id].name),
        worn ? el('i', { class: 'deco-dot', title: '꾸몄어요' }) : el('span'));
      b.addEventListener('click', () => { if (id !== char) { this.char = id; this.trying = null; this.host.render(); } });
      chars.append(b);
    }

    // 미리 보기
    const canvas = el('canvas', { class: 'deco-canvas', width: String(PW), height: String(PH), 'aria-label': `${CHARACTERS[char].name} 미리 보기` }) as HTMLCanvasElement;
    // 주사위를 고르는 중이면 물풍선 대신 주사위를 보여 준다
    const showDice = this.kind === 'dice' || (!!this.trying && DECOS[this.trying].kind === 'dice');
    this.animate(canvas, char, look.wear, look.bomb, showDice ? { skin: look.dice } : null);
    const turn = el('button', { type: 'button', class: 'btn small deco-turn', 'aria-label': '돌려 보기' }, '돌려 보기');
    turn.addEventListener('click', () => { this.dir = TURN[(TURN.indexOf(this.dir) + 1) % TURN.length]; this.host.render(); });
    const stage = el('div', { class: 'deco-stage' }, canvas, turn, el('div', { class: 'deco-plate' }, plateName(p.name, look.plate)));

    // 입은 것 요약
    const parts = el('div', { class: 'deco-worn' });
    for (const k of DECO_KINDS) {
      const id = isPart(k) ? look.wear[k] : k === 'bomb' ? look.bomb : k === 'dice' ? look.dice : look.plate;
      parts.append(el('span', { class: `deco-worn-item${id ? ' on' : ''}` }, el('b', {}, KIND_NAMES[k]), id ? DECOS[id].name : '없음'));
    }

    // 미리 입어 보는 중: 사기
    let trybar: HTMLElement | string = '';
    if (this.trying) {
      const t = this.trying;
      const def = DECOS[t];
      const buy = el('button', { type: 'button', class: 'btn primary' }, '사기', priceTag(def.price, decoGems(t), 12)) as HTMLButtonElement;
      buy.disabled = !online;
      buy.addEventListener('click', () => this.buy(p, t, char));
      const stop = el('button', { type: 'button', class: 'btn' }, '그만 보기');
      stop.addEventListener('click', () => { this.trying = null; this.host.render(); });
      trybar = el('div', { class: 'deco-try' }, el('div', { class: 'grow' }, el('b', {}, `'${def.name}' 입어 보는 중`),
        el('small', {}, p.coins >= def.price || p.gems >= decoGems(t) ? `사면 ${isCharKind(def.kind) ? `${CHARACTERS[char].name}에게 바로 ${isPart(def.kind) ? '입혀요' : '줘요'}` : '바로 써요'}` : `코인이 ${def.price - p.coins} 모자라요`)), stop, buy);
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
    const cur = isCharKind(kind) ? p.wear[char]?.[kind] ?? null : p.plate;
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
      const own = ownsDeco(p, id, char);
      const on = cur === id;
      const trying = this.trying === id;
      const state = on ? el('small', {}, '쓰는 중') : own ? el('small', {}, '가짐') : priceTag(def.price, decoGems(id), 12);
      const poor = !own && p.coins < def.price && p.gems < decoGems(id);
      const b = el('button', { type: 'button', class: `deco-item k-${kind}${on ? ' on' : ''}${own ? ' own' : ' shop'}${trying ? ' trying' : ''}${poor ? ' poor' : ''}` },
        decoIcon(id, 44), el('b', {}, def.name), state);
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
    // 한 카드에: 미리 보기(목록을 내려도 위에 붙어 있다) → 입은 것 → 고르기.
    // 넓은 화면에서는 미리 보기 카드(왼쪽)와 고르기 카드(오른쪽) 두 장으로 나눈다
    const card = el('section', { class: 'card deco-top' },
      el('div', { class: 'row' }, el('h3', {}, '꾸미기'), el('div', { class: 'grow' }), el('div', { class: 'l-coins' }, icon('coin', '₩', 16), el('b', {}, String(p.coins))), this.gemPill(p.gems)),
      el('p', { class: 'muted' }, '머리·등·손 장식과 물풍선·주사위는 캐릭터마다 따로 사서 그 캐릭터만 써요. 이름표는 계정에 하나예요. 판·전투·광장에서 모두에게 보여요.'),
      chars,
      el('div', { class: 'deco-pin' }, stage, trybar),
      parts);
    const pick = isWide() ? toRight(el('section', { class: 'card deco-pick' })) : card;
    pick.append(seg,
      el('p', { class: 'muted deco-hint' }, isPart(kind)
        ? `${CHARACTERS[char].name}의 ${KIND_NAMES[kind]} 장식이에요. 가진 것은 누르면 입고(입은 것을 다시 누르면 벗어요), 안 가진 것은 누르면 먼저 입어 볼 수 있어요.`
        : kind === 'bomb' ? `${CHARACTERS[char].name}의 물풍선이에요. 전투에서 던지는 물풍선이 바뀌고, 대표 캐릭터(팀 첫 자리)면 판에 놓는 물풍선도 바뀌어요. 안 가진 것은 누르면 먼저 볼 수 있어요.`
          : kind === 'dice' ? `${CHARACTERS[char].name}의 주사위예요. 전투에서 굴리는 주사위가 바뀌고, 대표 캐릭터(팀 첫 자리)면 판에서 굴리는 주사위(이동·운명·탈출)도 바뀌어요. 같은 이름의 물풍선 무늬예요. 안 가진 것은 누르면 먼저 볼 수 있어요.`
            : '광장·방·판에서 이름 뒤에 깔려요. 안 가진 것은 누르면 먼저 볼 수 있어요.'),
      grid);
    if (!online) pick.append(el('p', { class: 'notice' }, '서버에 연결된 뒤에 사고 입을 수 있습니다'));
    box.append(card);
    if (pick !== card) box.append(pick);
    return box;
  }

  private wear(kind: DecoKind, id: DecoId | null, char: CharId): void {
    if (!this.host.online) { toast('서버에 연결된 뒤에 입을 수 있습니다'); return; }
    sfx('card');
    this.host.send(isCharKind(kind) ? { t: 'wearDeco', kind, id, char } : { t: 'wearDeco', kind, id });
  }

  private gemPill(gems: number): HTMLElement {
    const b = el('button', { type: 'button', class: 'l-coins l-gems', 'aria-label': '다이아 충전' }, gemIcon(16), el('b', {}, String(gems)), el('span', { class: 'gem-plus' }, '+'));
    b.addEventListener('click', () => { sfx('click'); this.host.topUp(); });
    return b;
  }

  /** 사기: 코인이나 다이아로(가진 것으로 살 수 있는 쪽만 버튼). 둘 다 모자라면 다이아 충전으로 */
  private buy(p: Profile, id: DecoId, char: CharId): void {
    const def = DECOS[id];
    const gems = decoGems(id);
    const after = isCharKind(def.kind) ? `사면 ${CHARACTERS[char].name}에게 바로 ${isPart(def.kind) ? '입혀요' : '줘요'}. 다른 캐릭터는 따로 사야 해요.` : '사면 바로 써요.';
    const send = (pay: 'coins' | 'gems') => {
      sfx('star');
      this.host.send(isCharKind(def.kind) ? { t: 'buyDeco', id, char, pay } : { t: 'buyDeco', id, pay });
    };
    const canCoins = p.coins >= def.price;
    const canGems = p.gems >= gems;
    const body = el('div', { class: 'buy-body' },
      el('div', { class: 'buy-item' }, decoIcon(id, 48), el('div', {}, el('b', {}, def.name), el('small', { class: 'muted' }, KIND_NAMES[def.kind]))),
      el('p', {}, canCoins || canGems ? `무엇으로 살까요? ${after}` : '코인과 다이아가 모자라요. 코인은 판을 마치면 얻고, 다이아는 충전할 수 있어요.'),
      el('div', { class: 'buy-have' }, '가진 것', el('span', {}, icon('coin', '₩', 16), String(p.coins)), el('span', {}, gemIcon(16), String(p.gems))));
    const actions: Parameters<typeof showModal>[2] = [{ label: '그만두기', back: true }];
    if (canCoins) actions.push({ label: `${def.price} 코인`, primary: true, onClick: () => send('coins') });
    if (canGems) actions.push({ label: `다이아 ${gems}`, primary: !canCoins, onClick: () => send('gems') });
    if (!canGems) actions.push({ label: '다이아 충전', onClick: () => this.host.topUp() });
    showModal(`'${def.name}' 사기`, body, actions);
  }

  /**
   * 미리 보기: 걷는 캐릭터와 그 옆의 물풍선(die 를 주면 물풍선 대신 가끔 구르는 주사위, skin 이 null 이면 기본 주사위).
   * 캔버스가 화면에서 빠지면 멈춘다
   */
  private animate(canvas: HTMLCanvasElement, char: CharId, wear: CharWear, bomb: DecoId | null, die: { skin: DecoId | null } | null): void {
    const g = canvas.getContext('2d');
    if (!g || !hasArt()) return;
    g.imageSmoothingEnabled = false;
    const dir = this.dir;
    let body: { sheet: Sheet; meta: SpriteMeta } | null = null;
    let ball: { sheet: Sheet; meta: { frame_w: number; frame_h: number; columns: number; offset: { x: number; y: number }; animations: Record<string, Anim> } } | null = null;
    void dressedChar(char, wear).then((x) => { body = x; });
    // 주사위 장면들(기본 주사위는 꾸미기 주사위의 반 크기라 2배로 그린다)
    let faces: Map<string, HTMLImageElement> | null = null;
    if (die) {
      const load = (skin: DecoId | null) => Promise.all(DIE_CYCLE.map((f) => new Promise<[string, HTMLImageElement]>((ok, no) => {
        const img = new Image();
        img.onload = () => ok([f, img]);
        img.onerror = no;
        img.src = dieSrc(f, skin);
      })));
      void load(die.skin).catch(() => load(null)).then((list) => { faces = new Map(list); }, () => {});
    }
    if (!die) void (async () => {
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
      if (faces) {
        // 쉬다가 한 번 통통 튀며 구른다
        const k = t % (DIE_REST_MS + DIE_ROLL_MS);
        const rolling = k >= DIE_REST_MS;
        const step = Math.floor((k - DIE_REST_MS) / 80);
        const img = faces.get(rolling ? DIE_CYCLE[step % DIE_CYCLE.length] : DIE_REST);
        if (img) {
          const s = img.width < 32 ? 2 : 1;
          const w = img.width * s, h = img.height * s;
          const hop = rolling ? Math.sin(((k - DIE_REST_MS) / DIE_ROLL_MS) * Math.PI) * 12 : 0;
          g.fillStyle = 'rgba(20,40,15,.28)';
          g.beginPath(); g.ellipse(BALL_X, FEET - 2, 15, 4, 0, 0, Math.PI * 2); g.fill();
          g.drawImage(img, Math.round(BALL_X - w / 2), Math.round(FEET - 2 - h - hop), w, h);
        }
      }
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
