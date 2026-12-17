/**
 * 튜토리얼 판: 기기 안에서 도는 정해진 흐름의 판(src/shared/tutorial.ts 의 판과 주사위 맞추기).
 * LocalMatch 처럼 서버와 같은 메시지를 내보내서 판 화면(match-view.ts)을 그대로 쓰고,
 * 안내 말풍선(ui/coach.ts)에는 지금 단계(CoachStep)를 알린다.
 *
 * 단계: say(설명, '다음'을 누르면 넘어감) · do(정해진 행동을 해야 넘어감) · bot(AI 차례) · end(끝).
 * 행동이나 AI 차례가 끝나면 판 화면이 연출을 마칠 때(idle)까지 기다렸다가 다음 단계로 간다.
 */
import { lookOf, type Look } from '../shared/deco.ts';
import { CHARACTERS, type CharId } from '../shared/data.ts';
import type { ClientMsg, SeatInfo, ServerMsg } from '../shared/protocol.ts';
import type { Profile } from '../shared/progression.ts';
import { GAUGE_PER_STEP, eventFor, viewFor, type Action, type GameEvent, type GameState } from '../shared/rules.ts';
import { TUTORIAL_FOE, TUTORIAL_FOE_NAME, TUTORIAL_TEAM, rigAct, tutorialGame, type RigCheck } from '../shared/tutorial.ts';

/** 강조할 곳: 판 화면 안의 CSS 선택자(text 가 있으면 그 글이 들어 있는 것) */
export interface Target { sel: string; text?: string }

/** 안내 말풍선에 보이는 단계 */
export interface CoachStep {
  k: 'say' | 'do' | 'end';
  text: string;
  /** 앞의 것부터 보이는 첫 곳을 강조한다. 없으면 가운데 말풍선만 */
  target?: Target[];
  /** 몇 번째 안내인지(1부터)와 모두 몇 개인지 */
  n: number;
  total: number;
}

type ScriptStep =
  | { k: 'say'; text: string; target?: Target[] }
  | { k: 'do'; text: string; target: Target[]; expect: (a: Action, s: GameState) => boolean; play: (s: GameState) => Action; rig?: RigCheck }
  | { k: 'bot'; play: (s: GameState) => Action; rig?: RigCheck }
  | { k: 'end'; text: string };

const ME = 0;
const FOE = 1;
const slotOf = (s: GameState, item: string) => s.players[ME].hand.indexOf(item as never);
const rolled = (total: number): RigCheck => (ev) => ev.some((e) => e.e === 'roll' && e.total === total);
/** AI 가 나를 건드리지 않고 조용히 움직이는 차례 */
const quietTurn: RigCheck = (ev, s) =>
  !ev.some((e) => ['meet', 'clash', 'battle', 'boost', 'jump', 'fate', 'jail', 'push', 'trap', 'end'].includes(e.e)) && s.turn === ME;

export const TUTORIAL_SCRIPT: ScriptStep[] = [
  { k: 'say', text: '풍선마블에 온 걸 환영해요! 한 판을 같이 해 보면서 하는 법을 알려 줄게요.' },
  { k: 'say', target: [{ sel: '.m-field-wrap' }], text: '차례대로 주사위를 굴려 말을 옮겨요. 골에 먼저 들어가거나, 상대 팀을 탈락시키면 이겨요.' },
  { k: 'say', target: [{ sel: '.chip.me' }], text: '여기는 우리 팀이에요. 위 막대는 팀 체력, 아래 막대는 기술 게이지, 맨 아래는 골까지 남은 칸이에요.' },
  { k: 'say', target: [{ sel: '.chip:not(.me)' }], text: '이쪽은 상대 팀(AI)이에요. 싸움에서 져서 체력이 0이 되면 탈락해요.' },
  {
    k: 'do', target: [{ sel: '.btn.roll' }], text: '내 차례예요! \'주사위 굴리기\'를 눌러 보세요.',
    expect: (a) => a.t === 'roll', play: () => ({ t: 'roll' }), rig: rolled(2),
  },
  { k: 'say', target: [{ sel: '.m-hand' }], text: '\'선물 상자\' 칸에 멈춰서 카드를 1장 받았어요! 카드는 아래에 모이고, 5장까지 들 수 있어요.' },
  { k: 'bot', play: () => ({ t: 'roll' }), rig: rolled(2) },
  {
    k: 'do', target: [{ sel: '.card-pop .btn.primary' }, { sel: '.card-btn', text: '신발' }],
    text: '상대가 앞서가요. \'신발\' 카드를 누르고 \'사용\'해 보세요. 이번 차례에 주사위를 1개 더 굴려요.',
    expect: (a, s) => a.t === 'item' && s.players[ME].hand[a.slot] === 'shoe', play: (s) => ({ t: 'item', slot: slotOf(s, 'shoe') }),
  },
  {
    k: 'do', target: [{ sel: '.btn.roll' }], text: '이제 주사위 2개를 굴려요!',
    expect: (a) => a.t === 'roll', play: () => ({ t: 'roll' }),
    rig: (ev) => ev.some((e) => e.e === 'roll' && e.total === 5) && ev.some((e) => e.e === 'meet'),
  },
  {
    k: 'do', target: [{ sel: '.m-prompt .btn.primary' }],
    text: '가는 길에 상대가 있어요! \'덤비기\'를 누르면 싸우고, \'지나가기\'를 누르면 그냥 가요. 덤벼 볼까요?',
    expect: (a) => a.t === 'challenge' && a.fight, play: () => ({ t: 'challenge', fight: true }),
  },
  {
    k: 'do', target: [{ sel: '.m-prompt .btn.prep', text: '슈퍼스타' }],
    text: '전투 준비! 전투 카드나 기술을 하나 골라요. 이길 확률이 낮아 보여도 \'슈퍼스타\'면 내 주사위 가운데 작은 2개가 6이 돼요!',
    expect: (a, s) => a.t === 'battle' && a.pick.k === 'card' && s.players[ME].hand[a.pick.slot] === 'star',
    play: (s) => ({ t: 'battle', pick: { k: 'card', slot: slotOf(s, 'star') } }),
    // 이기고, 상대는 탈락하지 않고 2칸 넘게 밀려나고, 나는 남은 2칸을 가서 선물 상자에 선다
    rig: (ev, s) => ev.some((e) => e.e === 'battle' && e.winner === 'a' && e.b.push >= 2) && !s.players[FOE].out && s.players[ME].tile === 7,
  },
  { k: 'say', target: [{ sel: '.chip:not(.me)' }], text: '이겼어요! 진 팀은 체력이 깎이고, 주사위 차이만큼 뒤로 밀려나요. 이긴 팀은 남은 칸을 마저 가요.' },
  { k: 'say', target: [{ sel: '.m-skills' }], text: `말이 한 칸 갈 때마다 기술 게이지가 ${GAUGE_PER_STEP}%씩 차요. 게이지가 모이면 캐릭터 기술을 쓸 수 있어요. 배찌의 '날쌘 발'은 ${CHARACTERS.bazzi.skill.cost}%부터예요.` },
  { k: 'bot', play: () => ({ t: 'roll' }), rig: quietTurn },
  { k: 'say', target: [{ sel: '.m-mapbtn' }], text: '\'전체 지도\'로 판 전체를 볼 수 있어요. 칸마다 효과가 다르고, 칸을 누르면 설명이 나와요. 오른쪽 위 정보 버튼의 \'게임 방법\'에도 모두 있어요.' },
  { k: 'end', text: '튜토리얼 끝! 이제 진짜 판에서 실력을 보여 주세요.' },
];

/** 안내 개수(말풍선에 보이는 단계) */
const SHOWN = TUTORIAL_SCRIPT.filter((x) => x.k !== 'bot').length;

export class TutorialMatch {
  readonly id = `tutorial-${Date.now().toString(36)}`;
  private readonly state: GameState;
  private readonly seats: SeatInfo[];
  private readonly emit: (m: ServerMsg) => void;
  private idx = 0;
  /** busy: 판 화면의 연출을 기다림 · ack: '다음'을 기다림 · act: 정해진 행동을 기다림 · done: 끝 */
  private wait: 'busy' | 'ack' | 'act' | 'done' = 'busy';
  private ended = false;
  /** 안내 말풍선(ui/coach.ts)이 단계를 받는다. null 이면 말풍선을 내린다 */
  onStep: ((step: CoachStep | null) => void) | null = null;
  /** 끝까지 했다(보상 요청은 앱이 한다) */
  onDone: (() => void) | null = null;

  constructor(profile: Profile, emit: (m: ServerMsg) => void) {
    this.emit = emit;
    const withLook = (look: Look) => (Object.keys(look).length ? { look } : {});
    const mine = TUTORIAL_TEAM.map((m) => m.id as CharId);
    this.seats = [
      { seat: ME, name: profile.name, bot: false, connected: true, team: TUTORIAL_TEAM, ...withLook(lookOf(profile, mine)) },
      { seat: FOE, name: TUTORIAL_FOE_NAME, bot: true, connected: true, team: TUTORIAL_FOE },
    ];
    this.state = tutorialGame(profile.name);
    setTimeout(() => {
      if (this.ended) return;
      this.emit({ t: 'start', matchId: this.id, seat: ME, seats: this.seats, state: viewFor(this.state, ME), timeLeft: 0, practice: true, tutorial: true });
    }, 0);
  }

  /** 지금 보여 줄 단계(말풍선이 늦게 붙었을 때) */
  current(): CoachStep | null {
    const st = TUTORIAL_SCRIPT[this.idx];
    if (!st || st.k === 'bot' || this.wait === 'busy') return null;
    const n = TUTORIAL_SCRIPT.slice(0, this.idx + 1).filter((x) => x.k !== 'bot').length;
    return { k: st.k, text: st.text, target: st.k === 'end' ? undefined : st.target, n, total: SHOWN };
  }

  /** 지금 해야 하는 행동(시험과 화면 확인용) */
  hintAction(): Action | null {
    const st = TUTORIAL_SCRIPT[this.idx];
    return st?.k === 'do' && this.wait === 'act' ? st.play(this.state) : null;
  }

  handle(msg: ClientMsg): void {
    if (this.ended) return;
    if (msg.t === 'leave') { this.stop(); this.emit({ t: 'left' }); return; }
    if (msg.t === 'emote') { this.emit({ t: 'emote', seat: ME, id: msg.id }); return; }
    if (msg.t !== 'act') return;
    const st = TUTORIAL_SCRIPT[this.idx];
    if (this.wait !== 'act' || st?.k !== 'do' || !st.expect(msg.a, this.state)) {
      this.emit({ t: 'error', message: '지금은 안내를 따라 해 볼까요?' });
      return;
    }
    this.apply(ME, msg.a, st.rig);
  }

  /** 판 화면이 연출을 모두 마쳤다 */
  idle(): void {
    if (this.ended || this.wait !== 'busy') return;
    this.run();
  }

  /** 설명 단계에서 '다음' */
  ack(): void {
    if (this.ended || this.wait !== 'ack') return;
    this.idx++;
    this.run();
  }

  stop(): void {
    this.ended = true;
    this.onStep = null;
  }

  /** 지금 단계를 한다: 설명·행동은 말풍선에 띄우고, AI 차례는 바로 둔다 */
  private run(): void {
    const st = TUTORIAL_SCRIPT[this.idx];
    if (!st) return;
    if (st.k === 'bot') { this.apply(FOE, st.play(this.state), st.rig); return; }
    this.wait = st.k === 'say' ? 'ack' : st.k === 'do' ? 'act' : 'done';
    if (st.k === 'end') this.onDone?.();
    this.onStep?.(this.current());
  }

  private apply(seat: number, a: Action, rig?: RigCheck): void {
    const r = rigAct(this.state, seat, a, rig);
    if (!r.ok) { this.emit({ t: 'error', message: r.error }); return; }
    this.idx++;
    this.wait = 'busy';
    this.onStep?.(null);
    this.emit({ t: 'events', events: r.events.map((e: GameEvent) => eventFor(e, ME)), state: viewFor(this.state, ME), timeLeft: 0 });
  }
}
