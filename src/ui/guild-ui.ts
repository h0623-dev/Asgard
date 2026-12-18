/**
 * 길드 화면(친구 탭 위쪽 '길드'): 길드가 없으면 만들기·찾기, 있으면 길드 정보·공지·길드원과 길드 채팅.
 * 규칙은 src/shared/guild.ts, 처리는 서버(server/game-server.ts 길드)가 한다. 이 화면은 요청만 보낸다.
 */
import { sfx } from '../audio/sound.ts';
import { GUILD_COST, GUILD_KICK_MS, GUILD_MAX, GUILD_NAME_MAX, GUILD_NOTICE_MAX, guildNameError } from '../shared/guild.ts';
import type { Profile } from '../shared/progression.ts';
import type { ClientMsg, GuildInfo, GuildMember, GuildRow } from '../shared/protocol.ts';
import { STATE_LABEL, cardHead, helpButton, paras } from './card-bits.ts';
import { el } from './dom.ts';
import { showModal, toast } from './modal.ts';
import { toRight } from './panes.ts';
import { icon, portrait } from './pics.ts';
import { tierPill } from './tier.ts';

export interface GuildHost {
  readonly guild: GuildInfo | null;
  readonly guilds: GuildRow[] | null;
  readonly uid: string;
  readonly profile: Profile | null;
  readonly online: boolean;
  send(msg: ClientMsg): boolean;
  render(): void;
  /** 길드원 이름을 눌렀을 때(사람 보기: 친구 신청·차단·신고) */
  person(m: GuildMember): void;
}

const coins = (n: number) => n.toLocaleString('ko-KR');
/** 길드 목록을 다시 물을 때까지(ms) */
const LIST_ASK_MS = 15_000;

export class GuildPage {
  private readonly host: GuildHost;
  /** 만들 이름·찾는 이름(다시 그려도 남는다) */
  private makeName = '';
  private query = '';
  private listAsked = 0;

  constructor(host: GuildHost) { this.host = host; }

  /** 길드 화면을 열었다: 내 길드(채팅 지난 글 포함)를 묻고, 길드가 없으면 목록도 */
  open(): void {
    if (!this.host.online) return;
    this.host.send({ t: 'guild' });
    if (!this.host.guild) this.askList(true);
  }

  private askList(force = false): void {
    if (!force && Date.now() - this.listAsked < LIST_ASK_MS) return;
    this.listAsked = Date.now();
    this.host.send({ t: 'guildList', ...(this.query ? { q: this.query } : {}) });
  }

  /** 화면. chat: 오른쪽(넓은 화면)·아래에 붙일 채팅 카드 */
  view(chat: HTMLElement): HTMLElement {
    const box = el('div', { class: 'tab-guild' });
    if (!this.host.online) {
      box.append(el('section', { class: 'card' }, el('p', { class: 'notice' }, '길드는 서버에 연결되어 있을 때 볼 수 있습니다.')));
      return box;
    }
    const g = this.host.guild;
    if (g) box.append(this.infoCard(g), this.membersCard(g));
    else { this.askList(); box.append(this.makeCard(), this.findCard()); }
    box.append(toRight(chat));
    return box;
  }

  // ── 길드가 없을 때 ──
  private makeCard(): HTMLElement {
    const input = el('input', { class: 'chat-input guild-input', maxlength: String(GUILD_NAME_MAX), placeholder: '길드 이름', autocomplete: 'off', value: this.makeName });
    input.addEventListener('input', () => { this.makeName = input.value; });
    const make = el('button', { type: 'button', class: 'btn primary' }, icon('coin', '₩', 18), ` ${coins(GUILD_COST)}`);
    const submit = () => {
      const name = this.makeName.trim();
      const bad = guildNameError(name);
      if (bad) { toast(bad); return; }
      if ((this.host.profile?.coins ?? 0) < GUILD_COST) { toast(`길드를 만들려면 ${coins(GUILD_COST)}코인이 있어야 해요`); return; }
      showModal(`'${name}' 길드를 만들까요?`, `${coins(GUILD_COST)}코인을 쓰고, 내가 길드장이 됩니다.`, [
        { label: '취소', back: true },
        { label: '만들기', primary: true, onClick: () => { sfx('click'); this.host.send({ t: 'guildCreate', name }); this.makeName = ''; } },
      ]);
    };
    make.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) submit(); });
    return el('section', { class: 'card guild-make' },
      cardHead('길드 만들기', helpButton('길드', () => this.rules())),
      el('p', { class: 'muted' }, `이름 ${GUILD_NAME_MAX}자까지 · 한글·영문·숫자`),
      el('div', { class: 'row' }, input, make));
  }

  private findCard(): HTMLElement {
    const input = el('input', { class: 'chat-input guild-input', maxlength: String(GUILD_NAME_MAX), placeholder: '이름으로 찾기', autocomplete: 'off', value: this.query });
    input.addEventListener('input', () => { this.query = input.value.trim(); });
    const find = el('button', { type: 'button', class: 'btn' }, '찾기');
    const submit = () => this.askList(true);
    find.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) submit(); });
    const list = this.host.guilds;
    const rows = el('div', { class: 'guild-list' });
    for (const r of list ?? []) {
      const full = r.members >= r.max;
      const join = el('button', { type: 'button', class: 'btn small primary' }, full ? '꽉 참' : '들어가기');
      join.disabled = full;
      join.addEventListener('click', () => {
        showModal(`'${r.name}' 길드에 들어갈까요?`, r.notice ? `공지: ${r.notice}` : '들어가면 길드원과 길드 채팅을 할 수 있어요.', [
          { label: '취소', back: true },
          { label: '들어가기', primary: true, onClick: () => this.host.send({ t: 'guildJoin', id: r.id }) },
        ]);
      });
      rows.append(el('div', { class: 'guild-row' },
        el('div', { class: 'grow' }, el('b', {}, r.name), el('small', { class: 'muted' }, ` ${r.members}/${r.max}명 · 길드장 ${r.master}`),
          r.notice ? el('p', { class: 'guild-notice-line' }, r.notice) : ''),
        join));
    }
    const empty = list === null ? '길드 목록을 받는 중…' : this.query ? `'${this.query}'이(가) 든 길드가 없어요` : '아직 길드가 없어요. 처음으로 만들어 보세요!';
    return el('section', { class: 'card guild-find' },
      cardHead('길드 찾기'),
      el('div', { class: 'row' }, input, find),
      list?.length ? rows : el('p', { class: 'muted' }, empty));
  }

  // ── 내 길드 ──
  private isMaster(g: GuildInfo): boolean { return g.members.some((m) => m.uid === this.host.uid && m.master); }

  private infoCard(g: GuildInfo): HTMLElement {
    const on = g.members.filter((m) => m.state !== 'off').length;
    const master = this.isMaster(g);
    const notice = g.notice ? el('p', { class: 'guild-notice' }, el('b', {}, '공지 '), g.notice) : el('p', { class: 'guild-notice muted' }, '공지가 없어요');
    const right: HTMLElement[] = [];
    if (master) {
      const edit = el('button', { type: 'button', class: 'btn small' }, '공지 쓰기');
      edit.addEventListener('click', () => this.editNotice(g));
      right.push(edit);
    }
    const leave = el('button', { type: 'button', class: 'btn small' }, '길드 나가기');
    leave.addEventListener('click', () => this.confirmLeave(g));
    return el('section', { class: 'card guild-info' },
      cardHead(g.name, el('small', { class: 'muted' }, `${g.members.length}/${g.max}명 · 접속 ${on}명`), helpButton('길드', () => this.rules())),
      notice,
      el('div', { class: 'row guild-acts' }, ...right, el('div', { class: 'grow' }), leave));
  }

  private membersCard(g: GuildInfo): HTMLElement {
    const master = this.isMaster(g);
    const list = el('div', { class: 'friend-list guild-members' });
    const order = [...g.members].sort((a, b) => Number(b.master) - Number(a.master) || Number(a.state === 'off') - Number(b.state === 'off') || a.at - b.at);
    for (const m of order) {
      const me = m.uid === this.host.uid;
      const who = el('button', { type: 'button', class: 'fr-who' }, portrait(m.lead, 40),
        el('div', { class: 'fr-info' },
          el('b', {}, m.name, me ? el('small', { class: 'muted' }, ' (나)') : '', m.points !== undefined ? tierPill(m.points, 'mini') : ''),
          el('small', {}, `${m.master ? '길드장 · ' : ''}${m.state === 'off' ? '접속 안 함' : STATE_LABEL[m.state]}`)));
      if (!me) who.addEventListener('click', () => this.host.person(m));
      const acts = el('div', { class: 'fr-act' });
      if (master && !me) {
        const manage = el('button', { type: 'button', class: 'btn small' }, '관리');
        manage.addEventListener('click', () => this.manage(m));
        acts.append(manage);
      }
      list.append(el('div', { class: `friend-row s-${m.state}${m.master ? ' master' : ''}` }, who, acts));
    }
    return el('section', { class: 'card' }, el('h3', {}, `길드원 ${g.members.length}/${g.max}`), list);
  }

  /** 길드장: 길드원 한 명 관리(길드장 넘기기·내보내기) */
  private manage(m: GuildMember): void {
    showModal(m.name, '길드장을 넘기면 나는 길드원이 됩니다. 내보낸 사람은 하루 동안 이 길드에 다시 들어올 수 없어요.', [
      { label: '닫기', back: true },
      { label: '내보내기', danger: true, onClick: () => this.confirm(`${m.name}님을 내보낼까요?`, `${Math.round(GUILD_KICK_MS / 3600_000)}시간 동안 이 길드에 다시 들어올 수 없어요.`, '내보내기', { t: 'guildKick', uid: m.uid }, true) },
      { label: '길드장 넘기기', primary: true, onClick: () => this.confirm(`${m.name}님에게 길드장을 넘길까요?`, '공지 쓰기·내보내기는 새 길드장이 하게 됩니다.', '넘기기', { t: 'guildMaster', uid: m.uid }, false) },
    ], { dismissable: true });
  }

  private confirm(title: string, body: string, label: string, msg: ClientMsg, danger: boolean): void {
    showModal(title, body, [
      { label: '취소', back: true },
      { label, ...(danger ? { danger: true } : { primary: true }), onClick: () => this.host.send(msg) },
    ]);
  }

  private editNotice(g: GuildInfo): void {
    const input = el('input', { class: 'chat-input', maxlength: String(GUILD_NOTICE_MAX), placeholder: '길드원에게 알릴 말', value: g.notice, autocomplete: 'off' });
    const body = el('div', {}, input, el('p', { class: 'muted' }, `${GUILD_NOTICE_MAX}자까지. 비우고 저장하면 공지를 지워요.`));
    showModal('길드 공지', body, [
      { label: '취소', back: true },
      { label: '저장', primary: true, onClick: () => this.host.send({ t: 'guildNotice', text: input.value }) },
    ], { dismissable: true });
    requestAnimationFrame(() => input.focus());
  }

  private confirmLeave(g: GuildInfo): void {
    const others = g.members.filter((m) => m.uid !== this.host.uid);
    const next = [...others].sort((a, b) => a.at - b.at)[0];
    const body = !others.length ? '마지막 길드원이라 나가면 길드가 없어져요. 길드를 만들 때 쓴 코인은 돌려받지 못해요.'
      : this.isMaster(g) && next ? `길드장은 가장 먼저 들어온 ${next.name}님에게 넘어가요.` : '언제든 다시 다른 길드에 들어갈 수 있어요.';
    showModal(`'${g.name}' 길드를 나갈까요?`, body, [
      { label: '취소', back: true },
      { label: '나가기', danger: true, onClick: () => this.host.send({ t: 'guildLeave' }) },
    ]);
  }

  private rules(): HTMLElement {
    return paras(
      `길드는 ${coins(GUILD_COST)}코인으로 만들 수 있고, 만든 사람이 길드장이 됩니다. 한 사람은 길드 하나에만 들 수 있어요.`,
      `길드 찾기에서 골라 바로 들어갈 수 있어요(${GUILD_MAX}명까지).`,
      '길드 채팅은 접속한 길드원 모두에게 보여요. 채팅 칸의 \'길드\'에서 쓸 수 있고, 판 도중에도 됩니다.',
      '길드장은 공지를 쓰고, 길드장을 넘기고, 길드원을 내보낼 수 있어요. 길드장이 나가면 가장 먼저 들어온 길드원이 길드장이 됩니다.',
      '마지막 한 명이 나가면 길드는 없어져요.');
  }
}
