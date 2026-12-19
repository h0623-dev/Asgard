import { describe, expect, it } from 'vitest';
import { botAction } from '../src/shared/ai.ts';
import { BOARDS } from '../src/shared/data.ts';
import { animMs } from '../src/shared/protocol.ts';
import {
  BOSS_BOUNCE, act, createGame, roundsOf, viewFor, waitingSeats,
  type GameEvent, type GameState, type StorySetup,
} from '../src/shared/rules.ts';
import { applyEvent } from '../src/game/view-state.ts';
import { newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';
import {
  CHAPTERS, MONSTERS, STAGES, STAR_BOXES, applyStory, monName, openStarBox, repairStory, stageBoard, stageOf, stageOpen, starText, starTotal, starsOf, storySetup,
} from '../src/shared/story.ts';
import { team } from './helpers/sim.ts';

const me = team(['dizni', 'dao', 'bazzi']);
const V = BOARDS.village;

function game(story: StorySetup, seed = 7): GameState {
  const s = createGame([{ name: '나', bot: false, team: me }], seed, 'village', 'solo', { story });
  // 전투 때 무작위 카드·기술이 나오지 않게(늘 '안 씀')
  s.players[0].hand = [];
  s.players[0].gauge = 0;
  return s;
}

/** 다음 이동 주사위를 n 으로(난수 값을 찾아 넣는다) */
function rollTo(s: GameState, n: number): GameEvent[] {
  const base = structuredClone(s);
  for (let seed = 0; seed < 5000; seed++) {
    const t = structuredClone(base);
    t.rng = seed;
    const r = act(t, 0, { t: 'roll' });
    if (!r.ok) throw new Error(r.error);
    const roll = r.events.find((e) => e.e === 'roll');
    if (roll && roll.e === 'roll' && roll.total === n) {
      s.rng = seed;
      const r2 = act(s, 0, { t: 'roll' });
      if (!r2.ok) throw new Error(r2.error);
      return r2.events;
    }
  }
  throw new Error(`주사위 ${n} 을 찾지 못함`);
}

const weak = { kind: 'red', dice: 1, add: -100, power: 3 } as const;
const strong = { kind: 'skull', dice: 1, add: 30, power: 0 } as const;

describe('이야기 판 규칙', () => {
  it('혼자 하는 판만 연다', () => {
    expect(() => createGame([{ name: 'a', bot: false, team: me }, { name: 'b', bot: true, team: me }], 1, 'village', 'solo', { story: { stage: 't', rounds: 10, mons: [] } })).toThrow();
    const s = game({ stage: 't', rounds: 12, mons: [{ ...weak, tile: 5 }] });
    expect(s.players).toHaveLength(1);
    expect(s.players[0].tile).toBe(V.start);
    expect(s.story!.mons[0]).toMatchObject({ id: 1, tile: 5 });
    expect(roundsOf(s)).toBe(12);
  });

  it('출발 칸을 바꿀 수 있다(밀려날 길도 그 칸까지)', () => {
    const s = game({ stage: 't', rounds: 12, from: 30, mons: [] });
    expect(s.players[0].tile).toBe(30);
    expect(s.players[0].trail).toEqual(V.route[30]);
  });

  it('졸개를 지나가면 꼭 싸우고, 이기면 졸개가 사라지고 남은 칸을 계속 간다', () => {
    const s = game({ stage: 't', rounds: 12, mons: [{ ...weak, tile: 2, drop: 'gauge' }] });
    const ev = rollTo(s, 4);
    const kinds = ev.map((e) => e.e);
    expect(kinds).toContain('mclash');
    const fight = ev.find((e) => e.e === 'mfight');
    expect(fight && fight.e === 'mfight' && fight.winner).toBe('me');
    const down = ev.find((e) => e.e === 'mdown');
    expect(down && down.e === 'mdown' && down.drop).toBe('gauge');
    expect(s.story!.mons).toHaveLength(0);
    expect(s.story!.kills).toBe(1);
    expect(s.players[0].tile).toBe(4);
  });

  it('졸개에게 지면 피해를 입고 밀려나며 차례가 끝난다', () => {
    const s = game({ stage: 't', rounds: 12, mons: [{ ...strong, tile: 3 }] });
    const hp = s.players[0].hp;
    const ev = rollTo(s, 5);
    const fight = ev.find((e) => e.e === 'mfight');
    expect(fight && fight.e === 'mfight' && fight.winner).toBe('mon');
    expect(s.players[0].hp).toBeLessThan(hp);
    expect(s.players[0].tile).toBeLessThan(3);
    expect(s.story!.mons).toHaveLength(1);
    expect(ev.some((e) => e.e === 'turn')).toBe(true);
  });

  it('부엉이가 지켜 주면 졸개를 그냥 지나간다', () => {
    const s = game({ stage: 't', rounds: 12, mons: [{ ...strong, tile: 2 }] });
    s.players[0].peace = 2;
    const ev = rollTo(s, 4);
    expect(ev.some((e) => e.e === 'mfight')).toBe(false);
    expect(s.players[0].tile).toBe(4);
  });

  it('보스가 골을 지키면 골에 닿아도 싸워야 하고, 버티면 튕겨 나간다', () => {
    const s = game({ stage: 't', rounds: 30, from: 64, mons: [{ kind: 'seal', tile: V.goal, dice: 1, add: -100, power: 7, boss: true, hp: 100, maxHp: 100 }] });
    const ev = rollTo(s, 4);
    const fight = ev.find((e) => e.e === 'mfight');
    expect(fight && fight.e === 'mfight' && fight.boss && fight.winner).toBe('me');
    expect(fight && fight.e === 'mfight' && fight.foe.damage).toBeGreaterThan(0);
    expect(s.story!.mons[0].hp).toBeLessThan(100);
    expect(s.phase).not.toBe('ended');
    const push = ev.find((e) => e.e === 'push');
    expect(push && push.e === 'push' && push.reason).toBe('boss');
    expect(V.dist[s.players[0].tile]).toBe(BOSS_BOUNCE);
  });

  it('보스 체력이 0 이 되면 골인해서 깬다', () => {
    const s = game({ stage: 't', rounds: 30, from: 64, mons: [{ kind: 'seal', tile: V.goal, dice: 1, add: -100, power: 7, boss: true, hp: 1, maxHp: 40 }] });
    const ev = rollTo(s, 4);
    expect(ev.map((e) => e.e)).toEqual(expect.arrayContaining(['mfight', 'mdown', 'finish', 'end']));
    expect(s.phase).toBe('ended');
    const end = ev.find((e) => e.e === 'end');
    expect(end && end.e === 'end' && end.story?.clear).toBe(true);
    expect(s.story!.result).toMatchObject({ clear: true, turns: 1 });
  });

  it('두 번째 모습이 있는 보스는 처음 0 이 되면 변신해 다시 일어나고, 두 번째로 0 이 되면 깬다', () => {
    const golem = { kind: 'golem', tile: V.goal, dice: 1, add: -100, power: 7, boss: true, hp: 1, maxHp: 30, next: { hp: 2, dice: 2, add: -100, power: 9 } } as const;
    const s = game({ stage: 't', rounds: 30, from: 64, mons: [{ ...golem, next: { ...golem.next } }] });
    const ev = rollTo(s, 4);
    const fight = ev.find((e) => e.e === 'mfight');
    expect(fight && fight.e === 'mfight' && fight.foe.hpAfter).toBe(0);
    const form = ev.find((e) => e.e === 'mform');
    expect(form).toMatchObject({ e: 'mform', form: 2, hp: 2, dice: 2, power: 9 });
    expect(ev.some((e) => e.e === 'mdown')).toBe(false);
    expect(s.story!.mons[0]).toMatchObject({ form: 2, hp: 2, maxHp: 2, dice: 2, power: 9 });
    expect(s.story!.mons[0].next).toBeUndefined();
    expect(s.phase).not.toBe('ended');
    const push = ev.find((e) => e.e === 'push');
    expect(push && push.e === 'push' && push.reason).toBe('boss');
    // 화면 상태도 같이 바뀐다
    const v = viewFor(game({ stage: 't', rounds: 30, from: 64, mons: [{ ...golem, next: { ...golem.next } }] }), 0);
    for (const e of ev) applyEvent(v, e);
    expect(v.story!.mons[0]).toMatchObject({ form: 2, hp: 2, maxHp: 2 });
    // 다시 골까지 가서 이기면(피해 2 이상) 쓰러지고 골인
    const ev2 = rollTo(s, BOSS_BOUNCE);
    expect(ev2.map((e) => e.e)).toEqual(expect.arrayContaining(['mfight', 'mdown', 'end']));
    expect(ev2.some((e) => e.e === 'mform')).toBe(false);
    expect(s.story!.result?.clear).toBe(true);
  });

  it('몬스터에게 진 횟수를 센다', () => {
    const s = game({ stage: 't', rounds: 12, mons: [{ ...strong, tile: 3 }] });
    rollTo(s, 5);
    expect(s.story!.losses).toBe(1);
    rollTo(s, 6);
    expect(s.story!.losses).toBe(2);
    const v = viewFor(s, 0);
    expect(v.story!.losses).toBe(2);
  });

  it('보스 앞 골 칸에 그대로 서 있으면 다음 차례에 다시 싸운다', () => {
    const s = game({ stage: 't', rounds: 30, from: 64, mons: [{ kind: 'seal', tile: V.goal, dice: 1, add: -100, power: 7, boss: true, hp: 100, maxHp: 100 }] });
    s.players[0].tile = V.goal;
    s.players[0].trail = [...V.route[V.goal]];
    const ev = rollTo(s, 3);
    expect(ev.some((e) => e.e === 'mfight')).toBe(true);
  });

  it('보스가 없으면 골에 닿아 깬다', () => {
    const s = game({ stage: 't', rounds: 30, from: 64, mons: [] });
    rollTo(s, 4);
    expect(s.story!.result?.clear).toBe(true);
  });

  it('체력이 0 이 되면 실패', () => {
    const s = game({ stage: 't', rounds: 12, mons: [{ ...strong, tile: 1, power: 999 }] });
    const ev = rollTo(s, 3);
    expect(ev.some((e) => e.e === 'out' && e.by === -1)).toBe(true);
    expect(s.phase).toBe('ended');
    expect(s.story!.result?.clear).toBe(false);
  });

  it('턴 제한이 지나면 실패', () => {
    const s = game({ stage: 't', rounds: 2, mons: [] });
    rollTo(s, 1);
    rollTo(s, 1);
    expect(s.phase).toBe('ended');
    expect(s.story!.result).toMatchObject({ clear: false, turns: 2 });
  });

  it('물폭탄은 앞 2~7칸에 놓이고, 차례가 끝날 때 그 칸에 서 있으면 맞는다', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = game({ stage: 't', rounds: 20, mons: [], bomb: 4 }, seed);
      const t = s.story!.bomb!.tile!;
      expect(V.dist[V.start] - V.dist[t]).toBeGreaterThanOrEqual(2);
      expect(V.dist[V.start] - V.dist[t]).toBeLessThanOrEqual(7);
      expect(V.tiles[t].type).not.toBe('goal');
    }
    // 아무 효과 없는 칸에 놓인 판을 골라 딱 그만큼 굴린다
    let seed = 1;
    let s = game({ stage: 't', rounds: 20, mons: [], bomb: 4 }, seed);
    while (V.tiles[s.story!.bomb!.tile!].type !== 'plain' || V.dist[V.start] - V.dist[s.story!.bomb!.tile!] > 6) s = game({ stage: 't', rounds: 20, mons: [], bomb: 4 }, ++seed);
    const at = s.story!.bomb!.tile!;
    const before = s.players[0].hp;
    const ev = rollTo(s, V.dist[V.start] - V.dist[at]);
    expect(s.players[0].tile).toBe(at);
    const boom = ev.find((e) => e.e === 'boom');
    expect(boom && boom.e === 'boom' && boom).toMatchObject({ tile: at, seat: 0, damage: 4 });
    expect(s.players[0].hp).toBe(before - 4);
    expect(s.story!.bombHits).toBe(1);
    expect(ev.some((e) => e.e === 'bomb')).toBe(true);
  });

  it('물폭탄을 피하면 피해가 없다', () => {
    const s = game({ stage: 't', rounds: 20, mons: [], bomb: 4 }, 3);
    const at = s.story!.bomb!.tile!;
    const gap = V.dist[V.start] - V.dist[at];
    const ev = rollTo(s, gap === 1 ? 2 : 1);
    const boom = ev.find((e) => e.e === 'boom');
    expect(boom && boom.e === 'boom' && boom.seat).toBe(null);
    expect(s.story!.bombHits).toBe(0);
  });

  it('물풍선 카드는 쓸 수 없다', () => {
    const s = game({ stage: 't', rounds: 20, mons: [] });
    s.players[0].hand = ['balloon'];
    const r = act(s, 0, { t: 'item', slot: 0 });
    expect(r.ok).toBe(false);
  });

  it('보기(view)에 몬스터와 물폭탄이 들어 있고, 화면 상태 갱신이 서버 상태와 맞는다', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const st = STAGES[seed % STAGES.length];
      const s = createGame([{ name: '나', bot: false, team: me }], seed, stageBoard(st), 'solo', { story: storySetup(st) });
      for (let guard = 0; s.phase !== 'ended' && guard < 400; guard++) {
        const v = viewFor(s, 0);
        const r = act(s, 0, botAction(s, 0));
        if (!r.ok) throw new Error(r.error);
        for (const e of r.events) applyEvent(v, e);
        expect(v.story?.mons.map((m) => [m.id, m.hp])).toEqual(s.story!.mons.map((m) => [m.id, m.hp]));
        if ((s.phase as string) !== 'ended') expect(v.story?.bomb?.tile ?? null).toBe(s.story!.bomb?.tile ?? null);
        expect(v.players[0].hp).toBe(s.players[0].hp);
        expect(v.story?.kills).toBe(s.story!.kills);
        expect(v.story?.losses).toBe(s.story!.losses);
        expect(v.story?.mons.map((m) => [m.form ?? 1, m.maxHp ?? 0, m.dice])).toEqual(s.story!.mons.map((m) => [m.form ?? 1, m.maxHp ?? 0, m.dice]));
        expect(animMs(r.events)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('모든 단계를 봇이 끝까지 둘 수 있고, 대왕골렘은 변신한 뒤에야 쓰러진다', () => {
    let changed = 0;
    for (const st of STAGES) {
      for (let seed = 1; seed <= 20; seed++) {
        const s = createGame([{ name: '나', bot: true, team: me }], seed * 31, stageBoard(st), 'solo', { story: storySetup(st) });
        const seen: GameEvent[] = [];
        let guard = 0;
        while (s.phase !== 'ended') {
          const seat = waitingSeats(s)[0];
          const r = act(s, seat, botAction(s, seat));
          if (!r.ok) throw new Error(`${st.id}: ${r.error}`);
          seen.push(...r.events);
          if (++guard > 2000) throw new Error('끝나지 않음');
        }
        expect(s.story!.result).toBeDefined();
        expect(s.story!.result!.turns).toBeLessThanOrEqual(st.rounds);
        const forms = seen.filter((e) => e.e === 'mform');
        changed += forms.length;
        if (st.id === '2-5' && s.story!.result!.clear) expect(forms).toHaveLength(1);
        if (st.id !== '2-5') expect(forms).toHaveLength(0);
      }
    }
    expect(changed).toBeGreaterThan(0);
  });
});

describe('이야기 판 단계 정보', () => {
  it('장마다 다섯 단계: 몬스터는 출발·골이 아닌 그 장의 판 칸에, 보스는 마지막 단계의 골에만', () => {
    expect(STAGES.map((st) => st.id)).toEqual(['1-1', '1-2', '1-3', '1-4', '1-5', '2-1', '2-2', '2-3', '2-4', '2-5']);
    expect(CHAPTERS.map((c) => c.board)).toEqual(['village', 'forest']);
    for (const st of STAGES) {
      const B = BOARDS[stageBoard(st)];
      const tiles = new Set<number>();
      for (const m of st.mons) {
        expect(B.tiles[m.tile], `${st.id} ${m.kind}@${m.tile}`).toBeDefined();
        const boss = !!MONSTERS[m.kind].boss;
        expect(B.tiles[m.tile].type === 'goal').toBe(boss);
        expect(B.tiles[m.tile].type).not.toBe('start');
        expect(tiles.has(m.tile)).toBe(false);
        tiles.add(m.tile);
      }
      expect(st.mons.some((m) => MONSTERS[m.kind].boss)).toBe(st.n === 5);
      expect(st.before.length).toBeGreaterThan(0);
      expect(st.after.length).toBeGreaterThan(0);
      // 별 조건 글이 비어 있지 않다
      for (const r of st.stars) expect(starText(r).length).toBeGreaterThan(3);
    }
    expect(stageOf('2-5')!.mons.at(-1)!.kind).toBe('golem');
    expect(MONSTERS.golem.form2).toBeDefined();
  });

  it('2장 숲 갈림길(2-3): 오른쪽 본길엔 센 몬스터, 왼쪽 샛길엔 약한 몬스터', () => {
    const F = BOARDS.forest;
    const st = stageOf('2-3')!;
    const right = st.mons.filter((m) => m.tile >= 21 && m.tile <= 33);
    const left = st.mons.filter((m) => m.tile >= 67 && m.tile <= 79);
    expect(right.length).toBeGreaterThan(0);
    expect(left.length).toBeGreaterThan(0);
    const power = (xs: typeof right) => xs.reduce((a, m) => a + MONSTERS[m.kind].dice * 3.5 + MONSTERS[m.kind].add, 0);
    expect(power(left)).toBeLessThan(power(right));
    // 두 길은 길이가 같다(20 → 34)
    expect(F.dist[21] - F.dist[34]).toBe(F.dist[67] - F.dist[34]);
  });

  it('몬스터 이름: 대왕골렘은 변신하면 이름이 바뀐다', () => {
    expect(monName('golem')).toBe('대왕골렘');
    expect(monName('golem', 2)).toBe('대왕골렘(돌 몸)');
    expect(monName('seal', 2)).toBe('황제물개');
    expect(monName('nope')).toBe('몬스터');
  });

  it('별: 깨기 + 조건 두 개', () => {
    const st = stageOf('1-1')!;
    const ok = { clear: true, turns: 10, kills: 3, hp: 20, maxHp: 28, bombHits: 0, losses: 0 };
    expect(starsOf(st, ok)).toEqual([true, true, true]);
    expect(starsOf(st, { ...ok, turns: 30 })).toEqual([true, false, true]);
    expect(starsOf(st, { ...ok, hp: 14 })).toEqual([true, true, false]);
    expect(starsOf(st, { ...ok, clear: false })).toEqual([false, false, false]);
    expect(starsOf(stageOf('1-4')!, { ...ok, bombHits: 2 })[1]).toBe(false);
    expect(starsOf(stageOf('1-2')!, { ...ok, kills: 6 })[1]).toBe(true);
    // 몬스터에게 진 횟수
    expect(starsOf(stageOf('2-3')!, { ...ok, turns: 12, losses: 1 })).toEqual([true, true, true]);
    expect(starsOf(stageOf('2-3')!, { ...ok, turns: 12, losses: 2 })).toEqual([true, true, false]);
    expect(starText({ k: 'lose', n: 0 })).toBe('몬스터에게 한 번도 지지 않기');
    expect(starText({ k: 'lose', n: 2 })).toBe('몬스터에게 2번 이하로 지기');
  });

  it('앞 단계를 깨야 다음 단계가 열린다', () => {
    expect(stageOpen({}, '1-1')).toBe(true);
    expect(stageOpen({}, '1-2')).toBe(false);
    expect(stageOpen({ '1-1': 1 }, '1-2')).toBe(true);
    expect(stageOpen({ '1-1': 3 }, '9-9')).toBe(false);
    // 2장은 1장 보스를 깨야 열린다
    expect(stageOpen({ '1-1': 3, '1-2': 3, '1-3': 3, '1-4': 3 }, '2-1')).toBe(false);
    expect(stageOpen({ '1-5': 1 }, '2-1')).toBe(true);
    expect(starTotal({ '1-1': 3, '2-5': 3 })).toBe(6);
    expect(starTotal({ '1-1': 3, '1-2': 2, x: 3 })).toBe(5);
    expect(STAR_BOXES.at(-1)!.n).toBeLessThanOrEqual(STAGES.length * 3);
  });
});

describe('이야기 판 진행 저장', () => {
  const base = () => newProfile('p1', '나', 0);
  const won = { clear: true, turns: 10, kills: 3, hp: 20, maxHp: 28, bombHits: 0, losses: 0 };

  it('처음 깨면 처음 보상, 다시 깨면 작은 보상, 못 깨면 없음. 별은 가장 많은 수만 남는다', () => {
    const st = stageOf('1-5')!;
    const a = applyStory(base(), st, { ...won, turns: 30 });
    expect(a.outcome).toMatchObject({ first: true, coins: 500, sparks: 3, best: 2 });
    expect(a.profile.coins).toBe(base().coins + 500);
    expect(a.profile.sparks).toBe(3);
    expect(a.profile.story.stars['1-5']).toBe(2);
    const b = applyStory(a.profile, st, won);
    expect(b.outcome).toMatchObject({ first: false, coins: st.again, sparks: 0, best: 3 });
    const c = applyStory(b.profile, st, { ...won, clear: false });
    expect(c.outcome).toMatchObject({ coins: 0, best: 3 });
    expect(c.profile.story.stars['1-5']).toBe(3);
  });

  it('별 상자는 별을 모아야 열고, 한 번만 연다', () => {
    let p = base();
    expect(openStarBox(p, 5).ok).toBe(false);
    p = { ...p, story: { stars: { '1-1': 3, '1-2': 2 }, boxes: [] } };
    const r = openStarBox(p, 5);
    expect(r.ok && r.profile.coins).toBe(p.coins + STAR_BOXES[0].coins);
    expect(r.ok && openStarBox(r.profile, 5).ok).toBe(false);
    expect(openStarBox(p, 10).ok).toBe(false);
    expect(openStarBox(p, 7).ok).toBe(false);
  });

  it('저장된 값을 바로잡는다', () => {
    expect(repairStory(undefined)).toEqual({ stars: {}, boxes: [] });
    expect(repairStory({ stars: { '1-1': 9, '1-2': 0, x: 3 }, boxes: [5, 5, 7] })).toEqual({ stars: { '1-1': 3 }, boxes: [5] });
    expect(repairProfile({ ...base(), story: undefined } as unknown as Profile).story).toEqual({ stars: {}, boxes: [] });
  });
});
