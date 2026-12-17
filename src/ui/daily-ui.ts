/**
 * 로비 머리줄의 '미션'·'우편' 버튼과 그 창: 오늘의 미션(출석 도장 포함), 우편함, 출석 도장 알림.
 * 규칙은 src/shared/daily.ts. 받기는 서버에 요청만 하고, 서버가 보낸 프로필로 창을 다시 그린다
 */
import { sfx } from '../audio/sound.ts';
import {
  ATTEND_REWARDS, DAILY_BONUS, MAIL_DAYS, claimableMissions, dayEnd, dayOf, mailCount, missionText, type Mail, type Mission,
} from '../shared/daily.ts';
import type { Profile } from '../shared/progression.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { el } from './dom.ts';
import { askGiftCode } from './gift-ui.ts';
import { showModal, toast } from './modal.ts';
import { icon, uiIcon } from './pics.ts';

export interface DailyHost {
  readonly profile: Profile | null;
  readonly online: boolean;
  send(msg: ClientMsg): boolean;
}

/** 날이 바뀐 것 같을 때 서버에 다시 묻는 간격 */
const ASK_MS = 60_000;
const DAY_MS = 86400_000;

/** '3시간 12분' / '12분' */
function leftText(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`;
}

function coins(n: number, size = 16): HTMLElement {
  return el('span', { class: 'd-coins' }, icon('coin', '₩', size), el('b', {}, `+${n}`));
}

export class DailyUi {
  private readonly host: DailyHost;
  /** 열려 있는 창(프로필이 바뀌면 다시 그린다) */
  private open: { kind: 'missions' | 'mail'; body: HTMLElement; close: () => void } | null = null;
  private asked = 0;

  constructor(host: DailyHost) { this.host = host; }

  /** 홈 마당 옆 아이콘 버튼 두 개(받을 것이 있으면 숫자) */
  buttons(): HTMLElement[] {
    const p = this.host.profile;
    const now = Date.now();
    return [
      sideButton(uiIcon('check_on', '✓'), '미션', () => this.showMissions(), p ? claimableMissions(p, now) : 0, 'd-missions'),
      sideButton(icon('tile_joker', '우', 30), '우편', () => this.showMail(), p ? mailCount(p, now) : 0, 'd-mail'),
    ];
  }

  refresh(): void {
    const p = this.host.profile;
    if (this.open && !this.open.body.isConnected) this.open = null;
    if (!p) return;
    const today = dayOf(Date.now());
    if (this.host.online && (p.daily.day !== today || p.attend.day !== today)) this.ask(ASK_MS); // 판 도중·접속한 채로 날이 바뀌었다
    if (this.open) this.open.body.replaceChildren(this.open.kind === 'missions' ? this.missionBody(p) : this.mailBody(p));
  }

  private ask(gap: number): void {
    if (!this.host.online || Date.now() - this.asked < gap) return;
    this.asked = Date.now();
    this.host.send({ t: 'daily' });
  }

  private openModal(kind: 'missions' | 'mail'): void {
    const p = this.host.profile;
    if (!p) { toast('서버에 연결된 뒤에 볼 수 있습니다'); return; }
    this.open?.close();
    this.ask(5000); // 날이 바뀌었으면 출석·새 미션
    const body = el('div', { class: 'daily' }, kind === 'missions' ? this.missionBody(p) : this.mailBody(p));
    const close = showModal(kind === 'missions' ? '오늘의 미션' : '우편함', body, [{ label: '닫기', back: true }], { cls: 'daily-modal', dismissable: true });
    this.open = { kind, body, close };
  }

  showMissions(): void { this.openModal('missions'); }
  showMail(): void { this.openModal('mail'); }

  /** 오늘 처음 접속해 출석 도장을 찍었다(서버 attend). 선물은 우편함에 있다 */
  showAttend(a: { count: number; coins: number; total: number }): void {
    const p = this.host.profile;
    sfx('goal');
    const body = el('div', { class: 'daily attend-pop' },
      p ? this.attendBoard(p) : '',
      el('p', {}, `${a.total}번째 출석이에요.`),
      el('p', {}, '선물 ', el('b', { class: 'gold' }, `${a.coins}코인`), '을 우편함에 넣었어요.'),
      el('p', { class: 'muted' }, a.count >= ATTEND_REWARDS.length ? '7일 도장을 다 찍었어요! 내일부터 다시 1일째예요.' : `7일째 선물은 ${ATTEND_REWARDS[ATTEND_REWARDS.length - 1]}코인이에요.`),
    );
    showModal(`출석 ${a.count}일째!`, body, [
      { label: '닫기', back: true },
      { label: '우편함 열기', primary: true, onClick: () => this.showMail() },
    ], { cls: 'result' });
  }

  /** 7칸 출석판: 이번 판에서 찍은 날까지 도장 */
  private attendBoard(p: Profile): HTMLElement {
    const today = p.attend.day === dayOf(Date.now());
    return el('div', { class: 'attend-board' }, ...ATTEND_REWARDS.map((c, i) => {
      const day = i + 1;
      const done = day <= p.attend.count;
      const cls = `attend-cell${done ? ' done' : ''}${today && day === p.attend.count ? ' today' : ''}${day === ATTEND_REWARDS.length ? ' last' : ''}`;
      return el('div', { class: cls },
        el('span', { class: 'attend-day' }, `${day}일`),
        icon('coin', '₩', 18),
        el('b', {}, String(c)),
        done ? el('span', { class: 'attend-stamp' }, '출석') : '',
      );
    }));
  }

  private missionBody(p: Profile): HTMLElement {
    const now = Date.now();
    const box = el('div', { class: 'daily-in' });
    box.append(
      el('div', { class: 'daily-h' }, el('b', {}, '출석 도장'), el('span', { class: 'muted' }, `모두 ${p.attend.total}번`)),
      this.attendBoard(p),
      el('p', { class: 'daily-note muted' }, '날마다 처음 접속하면 도장을 찍고, 그날 선물이 우편함으로 와요. 7일째 선물을 받으면 1일째부터 다시 시작해요.'),
    );
    const d = p.daily;
    const today = dayOf(now);
    box.append(el('div', { class: 'daily-h' }, el('b', {}, '오늘의 미션'), el('span', { class: 'muted' }, `${leftText(dayEnd(today) - now)} 뒤 새 미션`)));
    if (d.day !== today || !d.missions.length) {
      box.append(el('p', { class: 'muted' }, this.host.online ? '오늘의 미션을 받는 중이에요…' : '서버에 연결되면 오늘의 미션을 받아요'));
      return box;
    }
    d.missions.forEach((m, i) => box.append(this.missionRow(m, i)));
    const all = d.missions.every((m) => m.claimed);
    const bonus = el('div', { class: `mission bonus${d.bonus ? ' claimed' : all ? ' done' : ''}` },
      el('div', { class: 'mission-main' },
        el('div', { class: 'mission-text' }, '오늘 미션 보상 모두 받기'),
        el('div', { class: 'muted' }, `받은 보상 ${d.missions.filter((m) => m.claimed).length}/${d.missions.length}`)),
      coins(DAILY_BONUS),
      this.claimBtn(d.bonus, all, () => this.host.send({ t: 'missionClaim', idx: 'bonus' })),
    );
    box.append(bonus);
    return box;
  }

  private missionRow(m: Mission, idx: number): HTMLElement {
    const done = m.progress >= m.target;
    return el('div', { class: `mission${m.claimed ? ' claimed' : done ? ' done' : ''}` },
      el('div', { class: 'mission-main' },
        el('div', { class: 'mission-text' }, missionText(m)),
        el('div', { class: 'mission-bar' }, el('i', { style: `width:${Math.round((m.progress / m.target) * 100)}%` })),
        el('div', { class: 'muted' }, `${m.progress}/${m.target}`)),
      coins(m.reward),
      this.claimBtn(m.claimed, done, () => this.host.send({ t: 'missionClaim', idx })),
    );
  }

  /** 받기 버튼: 받았으면 '받음', 아직이면 누를 수 없는 '받기' */
  private claimBtn(claimed: boolean, ready: boolean, onClick: () => void): HTMLElement {
    const b = el('button', { type: 'button', class: `btn small${ready && !claimed ? ' primary' : ''}` }, claimed ? '받음' : '받기') as HTMLButtonElement;
    b.disabled = claimed || !ready || !this.host.online;
    b.addEventListener('click', () => { sfx('star'); onClick(); });
    return b;
  }

  private mailBody(p: Profile): HTMLElement {
    const now = Date.now();
    const live = p.mail.filter((m) => m.until > now);
    const box = el('div', { class: 'daily-in' });
    const code = el('button', { type: 'button', class: 'btn small gift-open' }, '선물 코드 넣기');
    code.addEventListener('click', () => askGiftCode(this.host));
    if (!live.length) {
      box.append(el('p', { class: 'mail-empty' }, '우편이 없어요.'), el('p', { class: 'muted' }, '출석 선물과 기념 선물이 여기로 와요.'), code);
      return box;
    }
    const total = live.reduce((a, m) => a + m.coins, 0);
    const all = el('button', { type: 'button', class: 'btn primary mail-all' }, `모두 받기 · ${live.length}통`, el('small', {}, `${total}코인`)) as HTMLButtonElement;
    all.disabled = !this.host.online;
    all.addEventListener('click', () => { sfx('star'); this.host.send({ t: 'mailClaim' }); });
    box.append(all);
    for (const m of live) box.append(this.mailRow(m, now));
    box.append(el('p', { class: 'daily-note muted' }, `받은 우편은 사라져요. 받지 않은 우편도 ${MAIL_DAYS}일이 지나면 사라져요.`), code);
    return box;
  }

  private mailRow(m: Mail, now: number): HTMLElement {
    const days = Math.ceil((m.until - now) / DAY_MS);
    const b = el('button', { type: 'button', class: 'btn small primary' }, '받기') as HTMLButtonElement;
    b.disabled = !this.host.online;
    b.addEventListener('click', () => { sfx('star'); this.host.send({ t: 'mailClaim', id: m.id }); });
    return el('div', { class: 'mail' },
      el('div', { class: 'mail-main' },
        el('div', { class: 'mail-title' }, m.title),
        m.body ? el('div', { class: 'mail-body' }, m.body) : '',
        el('div', { class: `muted${days <= 3 ? ' soon' : ''}` }, days <= 1 ? `${leftText(m.until - now)} 남음` : `${days}일 남음`)),
      m.coins ? coins(m.coins) : '',
      b,
    );
  }
}

/** 홈 마당 옆 동그란 아이콘 버튼(그림 + 아래 이름 + 숫자 배지) */
export function sideButton(pic: HTMLElement, label: string, onClick: () => void, badge = 0, cls = ''): HTMLButtonElement {
  const b = el('button', { type: 'button', class: `side-btn ${cls}` }, el('i', { class: 'side-pic' }, pic), el('span', {}, label),
    el('i', { class: 'tab-badge' }, badge > 99 ? '99+' : String(badge)));
  (b.querySelector('.tab-badge') as HTMLElement).hidden = badge === 0;
  b.addEventListener('click', () => { sfx('click'); onClick(); });
  return b;
}
