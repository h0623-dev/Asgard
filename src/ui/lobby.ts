/**
 * 로비: 대전(빠른 대전·방·연습) / 캐릭터(팀·레벨업) / 뽑기(확률 공개) / 정보(게임 방법·필수 표기).
 * 프로필은 서버가 바꾸고(요청만 보낸다), 받은 프로필로 다시 그린다.
 */
import {
  CONTENT_ID_LABEL, COPYRIGHT_TEXT, GAME_TITLE, GAME_VERSION, SOURCE_NOTICE_EN, SOURCE_NOTICE_KO, privacyUrl, serverUrl,
} from '../config.ts';
import type { NetStatus } from '../net/connection.ts';
import { CHARACTERS, CHAR_IDS, ELEMENT_NAMES, HAND_MAX, ITEMS, ITEM_IDS, MAX_LEVEL, POSITIONS, TILE_NAMES, charStats, levelGain, type CharId, type TileType } from '../shared/data.ts';
import {
  DUPLICATE_REFUND, PLACE_COINS, RARITY_NAMES, RARITY_RATES, SUMMON_COST, levelCost, summonRates, validName, type Profile,
} from '../shared/progression.ts';
import { QUEUE_SECONDS, type ClientMsg, type SeatInfo } from '../shared/protocol.ts';
import { el } from './dom.ts';
import { showModal, toast } from './modal.ts';
import { soundToggles } from './sound-ui.ts';
import { LobbyYard } from './lobby-yard.ts';
import { cardIcon, icon, portrait } from './pics.ts';
import { ELEMENT_COLOR, HOW_TO_PLAY, TILE_HELP, TILE_LOOK, hex } from './texts.ts';

export interface LobbyState {
  profile: Profile | null;
  net: NetStatus;
  queue: { waiting: number; seconds: number; at: number } | null;
  room: { code: string; host: boolean; seats: SeatInfo[] } | null;
}

export interface LobbyHost {
  readonly state: LobbyState;
  send(msg: ClientMsg): boolean;
  practice(): void;
  reconnect(): void;
}

type Tab = 'play' | 'chars' | 'summon' | 'info';
const TABS: [Tab, string][] = [['play', '대전'], ['chars', '캐릭터'], ['summon', '뽑기'], ['info', '정보']];
const TILE_ORDER: TileType[] = ['item', 'bless', 'curse', 'boost', 'jail', 'warp', 'fate', 'gauge', 'lucky', 'unlucky', 'weather', 'arena', 'joker', 'goal'];
const pct = (r: number) => `${(r * 100).toFixed(r * 100 < 10 ? 1 : 0)}%`;

export class Lobby {
  private readonly root: HTMLElement;
  private readonly host: LobbyHost;
  private tab: Tab = 'play';
  private selected: CharId = 'dao';
  private head!: HTMLElement;
  private body!: HTMLElement;
  private nav!: HTMLElement;
  private queueTimer: ReturnType<typeof setInterval> | null = null;
  private roomCode = '';
  /** 대전 탭 위쪽 마을 마당(한 번 만들어 계속 쓴다: 다시 그려도 걷던 자리 그대로) */
  private yard: LobbyYard | null = null;

  constructor(root: HTMLElement, host: LobbyHost) {
    this.root = root;
    this.host = host;
    this.head = el('header', { class: 'l-head' });
    this.body = el('main', { class: 'l-body' });
    this.nav = el('nav', { class: 'l-tabs' });
    for (const [id, label] of TABS) {
      const b = el('button', { type: 'button', class: 'l-tab', 'data-tab': id }, label);
      b.addEventListener('click', () => { this.tab = id; this.body.scrollTop = 0; this.render(); });
      this.nav.append(b);
    }
    root.append(this.head, this.body, this.nav);
  }

  show(): void { this.root.hidden = false; }

  /** 안드로이드 뒤로가기: 다른 탭이면 '대전' 탭으로 돌아가고 true */
  back(): boolean {
    if (this.root.hidden || this.tab === 'play') return false;
    this.tab = 'play';
    this.body.scrollTop = 0;
    this.render();
    return true;
  }
  hide(): void { this.root.hidden = true; }

  render(): void {
    if (this.root.hidden) return;
    const scroll = this.body.scrollTop;
    this.renderHead();
    for (const b of this.nav.children) b.classList.toggle('active', (b as HTMLElement).dataset.tab === this.tab);
    const content = this.tab === 'play' ? this.playTab() : this.tab === 'chars' ? this.charsTab() : this.tab === 'summon' ? this.summonTab() : this.infoTab();
    this.body.replaceChildren(content);
    this.body.scrollTop = scroll;
    this.yard?.wake();
    this.syncQueueTimer();
  }

  private get p(): Profile | null { return this.host.state.profile; }
  private get online(): boolean { return this.host.state.net === 'online'; }

  private renderHead(): void {
    const p = this.p;
    const net = this.host.state.net;
    const dot = el('span', { class: `net-dot ${net}`, title: net === 'online' ? '서버 연결됨' : net === 'connecting' ? '연결 중' : '오프라인' });
    const name = el('button', { type: 'button', class: 'l-name' }, p?.name ?? '손님');
    name.addEventListener('click', () => this.rename());
    this.head.replaceChildren(
      el('div', { class: 'l-title' }, GAME_TITLE),
      el('div', { class: 'l-me' }, dot, name, el('div', { class: 'l-coins' }, icon('coin', '₩', 18), el('b', {}, String(p?.coins ?? 0)))),
    );
  }

  // ── 대전 ──────────────────────────────────────────
  private playTab(): HTMLElement {
    const box = el('div', { class: 'tab-play' });
    const p = this.p;
    this.yard ??= new LobbyYard();
    this.yard.setChars((p?.team ?? ['dizni', 'dao', 'bazzi']) as CharId[], CHAR_IDS.filter((id) => p?.chars[id]), p?.name ?? '손님');
    box.append(this.yard.el, this.teamCard());
    const st = this.host.state;
    if (!this.online) {
      const retry = el('button', { type: 'button', class: 'btn' }, '다시 연결');
      retry.addEventListener('click', () => this.host.reconnect());
      const practice = el('button', { type: 'button', class: 'btn primary big' }, '오프라인 연습', el('small', {}, 'AI 3명과 · 보상 없음'));
      practice.addEventListener('click', () => this.host.practice());
      box.append(el('section', { class: 'card' },
        el('p', { class: 'notice' }, st.net === 'connecting' ? '서버에 연결하는 중…' : '서버에 연결할 수 없습니다. 온라인 대전은 연결된 뒤에 할 수 있습니다.'),
        el('div', { class: 'row' }, retry)), practice);
    } else if (st.queue) {
      const cancel = el('button', { type: 'button', class: 'btn' }, '취소');
      cancel.addEventListener('click', () => this.host.send({ t: 'cancel' }));
      box.append(el('section', { class: 'card queue' },
        el('div', { class: 'spinner' }), el('b', {}, `상대를 찾는 중… (${st.queue.waiting}/4명)`),
        el('p', { class: 'queue-left' }, this.queueText()), cancel));
    } else if (st.room) {
      box.append(this.roomCard(st.room));
    } else {
      const quick = el('button', { type: 'button', class: 'btn primary big' }, '빠른 대전', el('small', {}, `4명이 모이면 시작 · ${QUEUE_SECONDS}초가 지나면 빈자리는 AI`));
      quick.addEventListener('click', () => this.host.send({ t: 'quick' }));
      const create = el('button', { type: 'button', class: 'btn' }, '방 만들기');
      create.addEventListener('click', () => this.host.send({ t: 'createRoom' }));
      const code = el('input', { class: 'code-input', maxlength: '4', placeholder: '방 코드', autocapitalize: 'characters', autocomplete: 'off', value: this.roomCode });
      code.addEventListener('input', () => { this.roomCode = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); code.value = this.roomCode; });
      const join = el('button', { type: 'button', class: 'btn' }, '참가');
      join.addEventListener('click', () => {
        if (this.roomCode.length !== 4) { toast('방 코드 4글자를 넣어 주세요'); return; }
        this.host.send({ t: 'joinRoom', code: this.roomCode });
      });
      const practice = el('button', { type: 'button', class: 'btn big' }, '연습', el('small', {}, 'AI 3명과 바로 시작 · 보상 절반'));
      practice.addEventListener('click', () => this.host.practice());
      box.append(quick,
        el('section', { class: 'card' }, el('h3', {}, '친구와 대전'), el('div', { class: 'row' }, create, el('div', { class: 'grow' }), code, join)),
        practice);
    }
    box.append(el('section', { class: 'card' }, el('h3', {}, '보상'),
      el('p', { class: 'muted' }, `순위별 코인 ${PLACE_COINS.join(' / ')} · 몬스터 처치·배틀 승리마다 +5`)));
    return box;
  }

  private queueText(): string {
    const q = this.host.state.queue;
    if (!q) return '';
    const left = Math.max(0, Math.ceil((q.at + q.seconds * 1000 - Date.now()) / 1000));
    return left > 0 ? `${left}초 뒤에는 빈자리를 AI로 채워 시작합니다` : '곧 시작합니다';
  }

  private syncQueueTimer(): void {
    const need = !!this.host.state.queue && this.tab === 'play' && !this.root.hidden;
    if (need && !this.queueTimer) {
      this.queueTimer = setInterval(() => {
        const n = this.body.querySelector('.queue-left');
        if (n) n.textContent = this.queueText();
      }, 500);
    } else if (!need && this.queueTimer) {
      clearInterval(this.queueTimer);
      this.queueTimer = null;
    }
  }

  private roomCard(room: NonNullable<LobbyState['room']>): HTMLElement {
    const list = el('div', { class: 'room-seats' });
    for (let i = 0; i < 4; i++) {
      const s = room.seats[i];
      list.append(s
        ? el('div', { class: 'room-seat' }, portrait(s.team[0].id, 32, '', i), el('span', {}, s.name))
        : el('div', { class: 'room-seat empty' }, el('div', { class: 'pic empty', style: '--s:32px' }), el('span', {}, '빈자리 (AI)')));
    }
    const leave = el('button', { type: 'button', class: 'btn' }, '방 나가기');
    leave.addEventListener('click', () => this.host.send({ t: 'leave' }));
    const actions = el('div', { class: 'row' }, leave, el('div', { class: 'grow' }));
    if (room.host) {
      const start = el('button', { type: 'button', class: 'btn primary' }, '시작하기');
      start.addEventListener('click', () => this.host.send({ t: 'startRoom' }));
      actions.append(start);
    } else actions.append(el('span', { class: 'muted' }, '방장이 시작하기를 기다리는 중'));
    return el('section', { class: 'card room' },
      el('p', { class: 'muted' }, '친구에게 방 코드를 알려 주세요'),
      el('div', { class: 'room-code' }, room.code), list, actions);
  }

  private teamCard(): HTMLElement {
    const p = this.p;
    const team = (p?.team ?? ['dizni', 'dao', 'bazzi']) as CharId[];
    const slots = el('div', { class: 'team-row' });
    team.forEach((id, i) => {
      const st = charStats(id, p?.chars[id] ?? 1);
      const role = i === 0 ? `주사위 ${st.atk} · 공격력 ${st.power}` : i === 1 ? `방어 주사위 ${st.def}` : `작전 +${st.wit}`;
      slots.append(el('div', { class: 'team-slot' }, el('b', { class: 'pos' }, POSITIONS[i]), portrait(id, 44),
        el('span', {}, CHARACTERS[id].name), el('small', {}, `Lv.${p?.chars[id] ?? 1} · ${role}`)));
    });
    const edit = el('button', { type: 'button', class: 'btn small' }, '팀 바꾸기');
    edit.addEventListener('click', () => { this.tab = 'chars'; this.render(); });
    const hp = team.reduce((sum, id) => sum + charStats(id, p?.chars[id] ?? 1).hp, 0);
    return el('section', { class: 'card' }, el('div', { class: 'row' }, el('h3', {}, '내 팀'), el('div', { class: 'grow' }), edit),
      slots, el('p', { class: 'muted' }, `팀 체력 ${hp} · 공격 자리는 덤빌 때, 수비 자리는 막을 때 주사위를 굴리고, 작전 자리는 전투 값에 보너스를 더합니다.`));
  }

  // ── 캐릭터 ────────────────────────────────────────
  private charsTab(): HTMLElement {
    const p = this.p;
    const box = el('div', { class: 'tab-chars' });
    box.append(this.teamCard());
    const grid = el('div', { class: 'char-grid' });
    for (const id of CHAR_IDS) {
      const lv = p?.chars[id];
      const b = el('button', { type: 'button', class: `char-cell${lv ? '' : ' locked'}${this.selected === id ? ' sel' : ''}${p?.team.includes(id) ? ' inteam' : ''}` },
        portrait(id, 44), el('span', {}, CHARACTERS[id].name), el('small', {}, lv ? `Lv.${lv}` : '미보유'));
      b.addEventListener('click', () => { this.selected = id; this.render(); });
      grid.append(b);
    }
    box.append(el('section', { class: 'card' }, grid), this.charDetail(this.selected));
    return box;
  }

  private charDetail(id: CharId): HTMLElement {
    const p = this.p;
    const def = CHARACTERS[id];
    const lv = p?.chars[id] ?? 0;
    const stats = charStats(id, Math.max(1, lv));
    const statRow = el('div', { class: 'stat-grid' },
      el('div', {}, el('small', {}, '체력'), el('b', {}, String(stats.hp))),
      el('div', {}, el('small', {}, '공격력'), el('b', {}, String(stats.power))),
      el('div', {}, el('small', {}, '공격 주사위'), el('b', {}, `${stats.atk}개`)),
      el('div', {}, el('small', {}, '방어 주사위'), el('b', {}, `${stats.def}개`)),
      el('div', {}, el('small', {}, '작전'), el('b', {}, `+${stats.wit}`)),
      el('div', {}, el('small', {}, '속성'), el('b', { style: `color:${hex(ELEMENT_COLOR[def.el])}` }, ELEMENT_NAMES[def.el])));
    const box = el('section', { class: 'card char-detail' },
      el('div', { class: 'row' }, portrait(id, 64),
        el('div', { class: 'cd-title' }, el('b', {}, def.name), el('span', { class: `rarity r-${def.rarity}` }, RARITY_NAMES[def.rarity]),
          el('small', {}, lv ? `Lv.${lv}` : '미보유'))),
      el('p', { class: 'muted' }, def.bio),
      statRow,
      el('p', {}, el('b', {}, `기술 · ${def.skill.name} (게이지 ${def.skill.cost}%, ${def.skill.when === 'battle' ? '전투 준비 때' : '내 차례'})`), ` ${def.skill.desc}`),
    );
    if (!lv || !p) {
      box.append(el('p', { class: 'notice' }, '뽑기에서 얻을 수 있습니다'));
      return box;
    }
    // 팀 자리
    const slotRow = el('div', { class: 'row slots' });
    POSITIONS.forEach((label, i) => {
      const b = el('button', { type: 'button', class: `btn small${p.team[i] === id ? ' on' : ''}` }, label);
      b.addEventListener('click', () => {
        if (!this.online) { toast('서버에 연결된 뒤에 바꿀 수 있습니다'); return; }
        const team = [...p.team];
        const j = team.indexOf(id);
        if (j === i) return;
        if (j >= 0) [team[i], team[j]] = [team[j], team[i]];
        else team[i] = id;
        this.host.send({ t: 'setTeam', team });
      });
      slotRow.append(b);
    });
    box.append(el('h4', {}, '팀 자리'), slotRow);
    // 레벨업
    if (lv < MAX_LEVEL) {
      const cost = levelCost(lv);
      const next = lv + 1;
      const gain = levelGain(next);
      const up = el('button', { type: 'button', class: 'btn primary' }, `레벨업 Lv.${next}`, el('small', {}, `${cost} 코인 · ${gain}`));
      if (p.coins < cost) up.disabled = true;
      up.addEventListener('click', () => {
        if (!this.online) { toast('서버에 연결된 뒤에 할 수 있습니다'); return; }
        this.host.send({ t: 'levelUp', id });
      });
      box.append(up);
    } else box.append(el('p', { class: 'notice' }, '최고 레벨입니다'));
    return box;
  }

  // ── 뽑기 ──────────────────────────────────────────
  private summonTab(): HTMLElement {
    const p = this.p;
    const go = el('button', { type: 'button', class: 'btn primary big' }, '캐릭터 뽑기', el('small', {}, `${SUMMON_COST} 코인`));
    if (!p || p.coins < SUMMON_COST || !this.online) go.disabled = true;
    go.addEventListener('click', () => this.host.send({ t: 'summon' }));
    const rates = summonRates();
    const table = el('div', { class: 'rates' });
    for (const r of ['legend', 'rare', 'common'] as const) {
      table.append(el('div', { class: `rate-head r-${r}` }, `${RARITY_NAMES[r]} ${pct(RARITY_RATES[r])}`));
      for (const x of rates.filter((y) => CHARACTERS[y.id].rarity === r)) {
        table.append(el('div', { class: 'rate-row' }, portrait(x.id, 24), el('span', {}, CHARACTERS[x.id].name), el('b', {}, pct(x.rate))));
      }
    }
    return el('div', { class: 'tab-summon' },
      el('section', { class: 'card' }, el('h3', {}, '캐릭터 뽑기'),
        el('p', { class: 'muted' }, `이미 가진 캐릭터가 나오면 ${DUPLICATE_REFUND} 코인을 돌려받습니다. 코인은 판을 마치면 얻습니다(유료 판매 없음).`),
        go, this.online ? el('span') : el('p', { class: 'notice' }, '서버에 연결된 뒤에 뽑을 수 있습니다')),
      el('section', { class: 'card' }, el('h3', {}, '확률 정보'), el('p', { class: 'muted' }, '1회 뽑기에서 각 캐릭터가 나올 확률입니다.'), table));
  }

  showSummon(r: { id: CharId; duplicate: boolean }): void {
    this.selected = r.id;
    const def = CHARACTERS[r.id];
    const body = el('div', { class: 'summon-result' }, portrait(r.id, 96),
      el('b', {}, def.name), el('span', { class: `rarity r-${def.rarity}` }, RARITY_NAMES[def.rarity]),
      el('p', {}, r.duplicate ? `이미 있는 캐릭터라 ${DUPLICATE_REFUND} 코인을 돌려받았습니다` : '새 캐릭터를 얻었습니다!'));
    showModal(r.duplicate ? '중복' : '획득!', body, [{ label: '확인', primary: true, back: true }]);
    this.render();
  }

  // ── 정보 ──────────────────────────────────────────
  private infoTab(): HTMLElement {
    const p = this.p;
    const rename = el('button', { type: 'button', class: 'btn small' }, '이름 바꾸기');
    rename.addEventListener('click', () => this.rename());
    const remove = el('button', { type: 'button', class: 'btn small danger' }, '계정 지우기');
    remove.addEventListener('click', () => this.deleteAccount());
    const privacy = privacyUrl();
    const privacyLink = privacy
      ? el('a', { class: 'btn small', href: privacy, target: '_blank', rel: 'noopener' }, '개인정보처리방침')
      : el('span', { class: 'muted' }, '개인정보처리방침은 출시 빌드에서 열립니다');
    const tiles = el('div', { class: 'legend' });
    for (const t of TILE_ORDER) tiles.append(el('div', { class: 'legend-row' }, el('span', { class: `tile-chip t-${t}`, style: `--t:${hex(TILE_LOOK[t].color)}` }, TILE_LOOK[t].glyph === '골' ? '' : TILE_LOOK[t].glyph), el('b', {}, TILE_NAMES[t]), el('span', {}, TILE_HELP[t])));
    const items = el('div', { class: 'legend' });
    for (const id of ITEM_IDS) items.append(el('div', { class: 'legend-row' }, cardIcon(id, 26), el('b', {}, ITEMS[id].name), el('span', {}, ITEMS[id].desc)));
    return el('div', { class: 'tab-info' },
      el('section', { class: 'card' }, el('div', { class: 'row' }, el('h3', {}, '내 정보'), el('div', { class: 'grow' }), rename),
        el('p', {}, `${p?.name ?? '손님'} · ${p?.stats.games ?? 0}판 · 1등 ${p?.stats.firsts ?? 0}번`),
        el('p', { class: 'muted' }, '손님 계정입니다. 기록은 이 기기에 저장된 열쇠로 서버에 보관됩니다. 앱을 지우면 다시 찾을 수 없고, 1년 동안 접속하지 않으면 서버에서 지워집니다.'),
        el('div', { class: 'row account-row' }, privacyLink, el('div', { class: 'grow' }), remove)),
      el('section', { class: 'card' }, el('h3', {}, '소리'), soundToggles(),
        el('p', { class: 'muted' }, '배경음과 효과음은 이 게임을 위해 새로 만든 소리입니다. 붐힐 공식 사운드가 나오면 바꿀 예정입니다.')),
      el('section', { class: 'card' }, el('h3', {}, '게임 방법'), el('ol', { class: 'howto' }, ...HOW_TO_PLAY.map((t) => el('li', {}, t)))),
      el('section', { class: 'card' }, el('h3', {}, '칸'), tiles),
      el('section', { class: 'card' }, el('h3', {}, '아이템 카드'), el('p', { class: 'muted' }, `선물 상자·요정의 축복·운명의 주사위에서 얻고, ${HAND_MAX}장까지 들 수 있습니다. 내 차례 카드는 굴리기 전에, 전투 카드는 전투 준비 때 씁니다.`), items),
      el('section', { class: 'card legal' },
        el('div', { class: 'content-id' }, CONTENT_ID_LABEL),
        el('p', {}, SOURCE_NOTICE_KO), el('p', {}, SOURCE_NOTICE_EN), el('p', {}, COPYRIGHT_TEXT),
        el('p', { class: 'muted' }, `버전 ${GAME_VERSION} · 서버 ${serverUrl()}`)));
  }

  /** 계정 지우기(서버의 프로필 삭제). 되돌릴 수 없어 한 번 더 묻는다 */
  private deleteAccount(): void {
    if (!this.online || !this.p) { toast('서버에 연결된 뒤에 지울 수 있습니다'); return; }
    showModal('계정을 지울까요?',
      `'${this.p.name}' 계정의 닉네임, 캐릭터, 코인, 전적이 서버에서 바로 지워지고 되돌릴 수 없습니다.`, [
        { label: '취소', primary: true, back: true },
        { label: '지우기', danger: true, onClick: () => { this.host.send({ t: 'deleteAccount' }); } },
      ]);
  }

  private rename(): void {
    if (!this.online) { toast('서버에 연결된 뒤에 바꿀 수 있습니다'); return; }
    const input = el('input', { class: 'name-input', maxlength: '10', value: this.p?.name ?? '' });
    const body = el('div', {}, input, el('p', { class: 'muted' }, '2~10자, 한글·영문·숫자·_'));
    const close = showModal('이름 바꾸기', body, [
      { label: '취소', back: true },
      {
        label: '바꾸기', primary: true, keepOpen: true, onClick: () => {
          const name = input.value.trim();
          if (!validName(name)) { toast('이름은 2~10자, 한글·영문·숫자·_만 쓸 수 있습니다'); return; }
          this.host.send({ t: 'rename', name });
          close();
        },
      },
    ]);
    setTimeout(() => input.focus(), 50);
  }
}
