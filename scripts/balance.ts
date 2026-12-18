/**
 * 밸런스 재기: 봇끼리 많은 판을 두고 캐릭터·자리·판·판 방식·레벨별로 결과를 센다.
 *   npm run balance                 # 전부(판 수는 기본값)
 *   npm run balance -- chars 4000   # 한 부분만, 판 수 지정
 * 부분: chars(캐릭터별 1등 비율) · seats(자리 이점) · teams(팀전 편 승률) · levels(레벨 차이) · duel(1:1 대결) · bonds(인연)
 * 봇 판단(src/shared/ai.ts)은 사람보다 단순해서, 숫자는 '봇끼리'의 경향으로만 본다.
 * 팀은 무작위 3명을 '맞는 자리'에 놓는다(공격: 공격 주사위·공격력, 수비: 방어 주사위, 작전: 작전 보너스).
 * 고치기 전에 숫자를 시험해 보려면(파일은 그대로):
 *   BALANCE_TRY='{"bazzi":{"skill":{"cost":50}},"marid":{"hp":11}}' npm run balance -- chars
 *   BALANCE_SECOND=2 npm run balance -- teams    (팀전 나중에 굴리는 편 출발 칸 시험, '{"village":2}' 처럼 판마다도)
 */
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { botAction } from '../src/shared/ai.ts';
import { BOND_IDS, BONDS, bondFxText, bondsOf, type BondId } from '../src/shared/bonds.ts';
import { BOARDS, CHAR_IDS, CHARACTERS, boardsFor, type CharId, type ModeId } from '../src/shared/data.ts';
import { act, createGame, waitingSeats, type GameEvent, type GameState, type PlayerSetup, type TeamMember } from '../src/shared/rules.ts';

// 시험 숫자: 캐릭터 데이터에 덮어쓴다(일꾼 스레드도 이 파일을 다시 읽으므로 똑같이 적용된다)
const TRY = JSON.parse(process.env.BALANCE_TRY ?? '{}') as Record<string, Record<string, unknown>>;
for (const [id, patch] of Object.entries(TRY)) {
  const c = CHARACTERS[id as CharId] as unknown as Record<string, unknown>;
  if (!c) throw new Error(`없는 캐릭터: ${id}`);
  for (const [k, v] of Object.entries(patch)) c[k] = v && typeof v === 'object' ? { ...(c[k] as object), ...v } : v;
}

// 시험 출발 칸: 팀전에서 나중에 굴리는 편이 더 앞에서 출발하는 칸 수(Board.secondHead). 숫자 하나면 모든 판, {"village":2} 처럼 판마다
const SECOND = JSON.parse(process.env.BALANCE_SECOND ?? 'null') as number | Record<string, number> | null;
if (SECOND !== null) for (const b of Object.values(BOARDS)) {
  const n = typeof SECOND === 'number' ? SECOND : SECOND[b.id];
  if (n !== undefined) b.secondHead = n;
}

type Team = TeamMember[];
interface Job { board: string; mode: ModeId; teams: Team[]; seed: number; noBonds?: boolean }
interface Result {
  ranking: number[]; winner: number; side: number; reason: string; rounds: number;
  /** 팀전: 선공 주사위로 먼저 굴린 편 */
  first: number;
  battles: number; outs: number; challenges: number; skills: number; items: number;
  /** 팀전 밀어주기 횟수 */
  helps: number;
}

// ── 한 판 ──
function play(job: Job): Result {
  const setups: PlayerSetup[] = job.teams.map((team, i) => ({ name: `P${i}`, bot: true, team }));
  const s: GameState = createGame(setups, job.seed, job.board, job.mode, { bonds: !job.noBonds });
  let battles = 0, outs = 0, challenges = 0, skills = 0, items = 0, helps = 0, guard = 0;
  let end: Extract<GameEvent, { e: 'end' }> | null = null;
  while (s.phase !== 'ended') {
    const seat = waitingSeats(s)[0];
    const a = botAction(s, seat);
    if (a.t === 'challenge' && a.fight) challenges++;
    const r = act(s, seat, a);
    if (!r.ok) throw new Error(`봇 행동 실패: ${r.error}`);
    for (const e of r.events) {
      if (e.e === 'battle') {
        battles++;
        for (const side of [e.a, e.b]) { if (side.pick?.skill) skills++; else if (side.pick?.card) items++; }
      }
      else if (e.e === 'out') outs++;
      else if (e.e === 'skill') skills++;
      else if (e.e === 'item') items++;
      else if (e.e === 'help') helps++;
      else if (e.e === 'end') end = e;
    }
    if (++guard > 6000) throw new Error('판이 끝나지 않음');
  }
  return {
    ranking: s.ranking!, winner: s.winner!, side: s.players[s.winner!].side, reason: end?.reason ?? '?', first: s.firstRoll?.side ?? 0,
    rounds: s.round, battles, outs, challenges, skills, items, helps,
  };
}

// ── 여러 판을 일꾼(스레드)에 나눠 돌린다 ──
async function runAll(jobs: Job[]): Promise<Result[]> {
  const n = Math.max(1, Math.min(availableParallelism() - 1, 8, Math.ceil(jobs.length / 50)));
  const size = Math.ceil(jobs.length / n);
  const parts = Array.from({ length: n }, (_, i) => jobs.slice(i * size, (i + 1) * size)).filter((p) => p.length);
  const file = fileURLToPath(import.meta.url);
  const outs = await Promise.all(parts.map((part) => new Promise<Result[]>((res, rej) => {
    const w = new Worker(file, { workerData: part });
    w.once('message', res);
    w.once('error', rej);
  })));
  return outs.flat();
}

// ── 난수(작업 만들기용, 판 안의 난수와 따로) ──
function rngOf(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; };
}
function randomTeam(rnd: () => number, level = 1): Team {
  const pool: CharId[] = [...CHAR_IDS];
  const out: Team = [];
  while (out.length < 3) out.push({ id: pool.splice(Math.floor(rnd() * pool.length), 1)[0], level });
  return place(out);
}
/** 세 명을 맞는 자리에: 공격(주사위 절반 몫 + 공격력 조금) + 수비(주사위 절반 몫) + 작전(덤빌 때·막을 때 모두 더함) */
function place(t: Team): Team {
  const score = ([a, d, w]: Team) => {
    const A = CHARACTERS[a.id], D = CHARACTERS[d.id], W = CHARACTERS[w.id];
    return A.atk * 1.75 + A.power * 0.25 + D.def * 1.75 + W.wit;
  };
  const [x, y, z] = t;
  const all: Team[] = [[x, y, z], [x, z, y], [y, x, z], [y, z, x], [z, x, y], [z, y, x]];
  return all.reduce((best, o) => (score(o) > score(best) ? o : best));
}

const pct = (a: number, b: number): string => (b ? `${((a / b) * 100).toFixed(1)}%` : '-');
const pad = (x: string | number, n: number): string => String(x).padStart(n);
const name = (id: CharId): string => CHARACTERS[id].name;
function summary(rs: Result[]): string {
  const n = rs.length;
  const reasons: Record<string, number> = {};
  for (const r of rs) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  const avg = (f: (r: Result) => number) => (rs.reduce((x, r) => x + f(r), 0) / n).toFixed(1);
  const rn: Record<string, string> = { goal: '골인', ko: '탈락시키기', rounds: '라운드 끝', flags: '깃발' };
  return `끝난 방법 ${Object.entries(reasons).map(([k, v]) => `${rn[k] ?? k} ${pct(v, n)}`).join(' · ')}`
    + ` | 평균 ${avg((r) => r.rounds)}라운드, 전투 ${avg((r) => r.battles)}번(덤비기 ${avg((r) => r.challenges)}), 탈락 ${avg((r) => r.outs)}팀, 기술 ${avg((r) => r.skills)}번, 카드 ${avg((r) => r.items)}장`
    + (rs.some((r) => r.helps) ? `, 밀어주기 ${avg((r) => r.helps)}번` : '');
}

// ── 1) 캐릭터별 1등 비율: 개인전 4명, 무작위 팀(같은 레벨), 길 판 전부 ──
async function chars(games: number): Promise<void> {
  const rnd = rngOf(7);
  const boards = boardsFor('solo');
  const jobs: Job[] = Array.from({ length: games }, (_, g) => ({
    board: boards[g % boards.length], mode: 'solo', seed: 10_000 + g, teams: [0, 1, 2, 3].map(() => randomTeam(rnd)),
  }));
  const rs = await runAll(jobs);
  const pos = ['공격', '수비', '작전'];
  const t: Record<string, { all: [number, number]; at: [number, number][] }> = {};
  for (const id of CHAR_IDS) t[id] = { all: [0, 0], at: [[0, 0], [0, 0], [0, 0]] };
  rs.forEach((r, g) => jobs[g].teams.forEach((team, seat) => team.forEach((m, k) => {
    const win = r.winner === seat ? 1 : 0;
    t[m.id].all[0] += win; t[m.id].all[1]++;
    t[m.id].at[k][0] += win; t[m.id].at[k][1]++;
  })));
  console.log(`\n■ 캐릭터별 1등 비율 — 개인전 4명, 무작위 팀, Lv.1, ${games}판(길 판 ${boards.length}개를 돌아가며). 고르게면 25%`);
  console.log(summary(rs));
  console.log(`${'캐릭터'.padEnd(6)}  등급    전체   ${pos.map((p) => `${p}자리`).join('  ')}`);
  for (const id of [...CHAR_IDS].sort((a, b) => t[b].all[0] / t[b].all[1] - t[a].all[0] / t[a].all[1])) {
    const c = t[id];
    console.log(`${name(id).padEnd(6)}  ${CHARACTERS[id].rarity.padEnd(6)} ${pad(pct(...c.all), 6)}  ${c.at.map((x) => pad(pct(...x), 7)).join(' ')}`);
  }
}

// ── 2) 자리 이점: 네 자리가 같은 팀, 판마다 ──
async function seats(games: number): Promise<void> {
  const same: Team = [{ id: 'dao', level: 1 }, { id: 'marid', level: 1 }, { id: 'kephi', level: 1 }];
  console.log(`\n■ 자리별 1등 비율 — 개인전, 네 자리 같은 팀, 판마다 ${games}판. 고르게면 25%`);
  for (const board of boardsFor('solo')) {
    const jobs: Job[] = Array.from({ length: games }, (_, g) => ({ board, mode: 'solo', seed: 20_000 + g, teams: [same, same, same, same] }));
    const rs = await runAll(jobs);
    const w = [0, 0, 0, 0];
    for (const r of rs) w[r.winner]++;
    console.log(`${BOARDS[board].name.padEnd(8)} ${w.map((x, i) => `${i + 1}번 ${pad(pct(x, games), 6)}`).join('  ')}  | ${summary(rs)}`);
  }
}

// ── 3) 팀전 편 승률: 무작위 팀, 판마다 ──
async function teams(games: number): Promise<void> {
  console.log(`\n■ 팀전 편 승률 — 무작위 팀, 판마다 ${games}판. 먼저 굴릴 편은 선공 주사위로 정한다. 고르게면 둘 다 50%`);
  for (const mode of ['duo', 'trio'] as const) {
    for (const board of boardsFor(mode)) {
      const rnd = rngOf(31);
      const seatsN = mode === 'duo' ? 4 : 6;
      const jobs: Job[] = Array.from({ length: games }, (_, g) => ({
        board, mode, seed: 30_000 + g, teams: Array.from({ length: seatsN }, () => randomTeam(rnd)),
      }));
      const rs = await runAll(jobs);
      const red = rs.filter((r) => r.side === 0).length;
      const firstWins = rs.filter((r) => r.side === r.first).length;
      const redFirst = rs.filter((r) => r.first === 0).length;
      console.log(`${mode === 'duo' ? '2:2' : '3:3'} ${BOARDS[board].name.padEnd(8)} 빨강 ${pad(pct(red, games), 6)} · 먼저 굴린 편 ${pad(pct(firstWins, games), 6)} (빨강 선공 ${pct(redFirst, games)})  | ${summary(rs)}`);
    }
  }
}

// ── 4) 레벨 차이: 한 자리만 높은 레벨(무작위 팀), 나머지는 Lv.1 ──
async function levels(games: number): Promise<void> {
  console.log(`\n■ 레벨 차이 — 개인전, 한 팀만 높은 레벨, 나머지 셋은 Lv.1, 레벨마다 ${games}판. 같은 레벨이면 25%`);
  for (const lv of [3, 5, 10]) {
    const rnd = rngOf(53 + lv);
    const boards = boardsFor('solo');
    const jobs: Job[] = Array.from({ length: games }, (_, g) => {
      const ts = [0, 1, 2, 3].map(() => randomTeam(rnd));
      const hi = g % 4;
      ts[hi] = ts[hi].map((m) => ({ ...m, level: lv }));
      return { board: boards[g % boards.length], mode: 'solo', seed: 40_000 + g, teams: ts };
    });
    const rs = await runAll(jobs);
    const win = rs.filter((r, g) => r.winner === g % 4).length;
    console.log(`Lv.${pad(lv, 2)} 팀 1등 ${pad(pct(win, games), 6)}`);
  }
}

// ── 5) 1:1 대결 ──
async function duel(games: number): Promise<void> {
  const rnd = rngOf(71);
  const jobs: Job[] = Array.from({ length: games }, (_, g) => ({
    board: boardsFor('duel')[0], mode: 'duel', seed: 50_000 + g, teams: [randomTeam(rnd), randomTeam(rnd)],
  }));
  const rs = await runAll(jobs);
  const first = rs.filter((r) => r.winner === 0).length;
  console.log(`\n■ 1:1 대결 — 무작위 팀, ${games}판`);
  console.log(`먼저 굴리는 자리 승률 ${pct(first, games)} | ${summary(rs)}`);
}

// ── 6) 인연: 같은 판들을 인연을 켜고·끄고 두어, 인연이 있는 팀이 얼마나 더 1등하는지 ──
async function bonds(games: number): Promise<void> {
  const rnd = rngOf(97);
  const boards = boardsFor('solo');
  const base: Job[] = Array.from({ length: games }, (_, g) => ({
    board: boards[g % boards.length], mode: 'solo', seed: 60_000 + g, teams: [0, 1, 2, 3].map(() => randomTeam(rnd)),
  }));
  const on = await runAll(base);
  const off = await runAll(base.map((j) => ({ ...j, noBonds: true })));
  console.log(`\n■ 인연 — 개인전 4명, 무작위 팀, Lv.1, ${games}판을 인연 켜고·끄고. 고르게면 25%`);
  console.log(`켜고: ${summary(on)}`);
  const row = (label: string, has: (t: Team) => boolean) => {
    let n = 0, wOn = 0, wOff = 0;
    base.forEach((j, g) => j.teams.forEach((t, seat) => {
      if (!has(t)) return;
      n++;
      if (on[g].winner === seat) wOn++;
      if (off[g].winner === seat) wOff++;
    }));
    console.log(`${label.padEnd(22)} 팀 ${pad(n, 6)}  켜고 ${pad(pct(wOn, n), 6)}  끄고 ${pad(pct(wOff, n), 6)}  차이 ${pad(n ? (((wOn - wOff) / n) * 100).toFixed(1) : '-', 5)}%p`);
  };
  for (const k of [0, 1, 2]) row(k === 2 ? '인연 2개 이상' : `인연 ${k}개`, (t) => (k === 2 ? bondsOf(t).length >= 2 : bondsOf(t).length === k));
  for (const b of BOND_IDS as readonly BondId[]) {
    const d = BONDS[b];
    row(`${d.name}(${bondFxText(d.fx)})`, (t) => bondsOf(t).includes(b));
  }
  // 캐릭터별(켜고): 인연이 많은 캐릭터가 너무 앞서지 않는지
  const t: Record<string, [number, number, number]> = {};
  for (const id of CHAR_IDS) t[id] = [0, 0, 0];
  base.forEach((j, g) => j.teams.forEach((team, seat) => team.forEach((m) => {
    t[m.id][0] += on[g].winner === seat ? 1 : 0;
    t[m.id][1] += off[g].winner === seat ? 1 : 0;
    t[m.id][2]++;
  })));
  console.log('캐릭터별 1등(켜고 / 끄고)');
  console.log([...CHAR_IDS].sort((a, b) => t[b][0] - t[a][0]).map((id) => `${name(id)} ${pct(t[id][0], t[id][2])}/${pct(t[id][1], t[id][2])}`).join(' · '));
}

async function main(): Promise<void> {
  const [part = 'all', nArg] = process.argv.slice(2);
  const n = (d: number) => Number(nArg ?? d);
  const t0 = Date.now();
  if (part === 'all' || part === 'chars') await chars(n(20000));
  if (part === 'all' || part === 'seats') await seats(n(4000));
  if (part === 'all' || part === 'teams') await teams(n(2000));
  if (part === 'all' || part === 'levels') await levels(n(4000));
  if (part === 'all' || part === 'duel') await duel(n(4000));
  if (part === 'all' || part === 'bonds') await bonds(n(20000));
  console.log(`\n(${((Date.now() - t0) / 1000).toFixed(0)}초)`);
}

// 일꾼이면 받은 판만 두고, 아니면 전체를 돌린다(맨 아래에 둬야 위의 값들이 준비된 뒤에 돈다)
if (!isMainThread) parentPort!.postMessage((workerData as Job[]).map(play));
else await main();
