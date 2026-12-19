/**
 * 이야기 판 밸런스 재기: 단계마다 봇 혼자 여러 판을 두고 깨는 비율·쓴 턴·별 받는 비율을 센다.
 *   node scripts/story-balance.ts            # 처음 팀(디지니·다오·배찌 1레벨), 단계마다 3000판
 *   node scripts/story-balance.ts 5000 5     # 판 수, 캐릭터 레벨
 *   node scripts/story-balance.ts 3000 1 2   # 2장만
 * 봇은 사람보다 단순하므로(src/shared/ai.ts) 숫자는 대략의 난이도로만 본다.
 * 목표(2026-12-19): 1-1 은 거의 다 깨고(95% 안팎), 1-5 보스는 처음 팀으로 60~70%.
 *   2장은 1장보다 조금 어렵게: 처음 팀으로 2-1 은 90% 안팎, 2-5 대왕골렘은 45~55%(레벨을 올리면 더 쉬워진다).
 */
import { botAction } from '../src/shared/ai.ts';
import { STARTER_TEAM } from '../src/shared/progression.ts';
import { act, createGame, waitingSeats, type GameState } from '../src/shared/rules.ts';
import { STAGES, stageBoard, starsOf, storySetup } from '../src/shared/story.ts';

const games = Number(process.argv[2] ?? 3000);
const level = Number(process.argv[3] ?? 1);
const chapter = process.argv[4] ? Number(process.argv[4]) : null;
const team = STARTER_TEAM.map((id) => ({ id, level }));

function play(stageIdx: number, seed: number): GameState {
  const st = STAGES[stageIdx];
  const s = createGame([{ name: '나', bot: true, team }], seed, stageBoard(st), 'solo', { story: storySetup(st) });
  for (let guard = 0; s.phase !== 'ended'; guard++) {
    if (guard > 3000) throw new Error('판이 끝나지 않음');
    const seat = waitingSeats(s)[0];
    const r = act(s, seat, botAction(s, seat));
    if (!r.ok) throw new Error(r.error);
  }
  return s;
}

console.log(`팀: ${team.map((m) => `${m.id} Lv${m.level}`).join(', ')} · 단계마다 ${games}판`);
console.log('단계            깸     턴(평균)  ★2     ★3     ★3개   체력실패 턴실패 처치(평균) 물폭탄(평균) 진수(평균)');
STAGES.forEach((st, i) => {
  if (chapter !== null && st.chapter !== chapter) return;
  let clear = 0, turns = 0, s2 = 0, s3 = 0, all = 0, ko = 0, out = 0, kills = 0, bombs = 0, losses = 0;
  for (let g = 0; g < games; g++) {
    const s = play(i, 1000 + g * 7919);
    const r = s.story!.result!;
    const stars = starsOf(st, r);
    if (r.clear) { clear++; turns += r.turns; }
    if (stars[1]) s2++;
    if (stars[2]) s3++;
    if (stars.every(Boolean)) all++;
    if (!r.clear && s.players[0].out) ko++;
    if (!r.clear && !s.players[0].out) out++;
    kills += r.kills;
    bombs += r.bombHits;
    losses += r.losses;
  }
  const pct = (n: number) => `${((n / games) * 100).toFixed(1)}%`.padEnd(7);
  console.log(`${`${st.id} ${st.name}`.padEnd(14)} ${pct(clear)}${(turns / Math.max(1, clear)).toFixed(1).padEnd(10)}${pct(s2)}${pct(s3)}${pct(all)}${pct(ko)}  ${pct(out)}${(kills / games).toFixed(1).padEnd(11)}${(bombs / games).toFixed(1).padEnd(13)}${(losses / games).toFixed(1)}`);
});
