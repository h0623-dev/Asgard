/**
 * 판 만들기 도우미: 빈자리 봇 팀·이름, 자리 섞기.
 * 서버(온라인 판)와 클라이언트(오프라인 연습)가 같이 쓴다. 난수 함수는 부르는 쪽이 넘긴다.
 */
import { BOT_DECKS, CHARACTERS, CHAR_IDS, deckList, type CharId, type ItemId } from './data.ts';
import type { TeamMember } from './rules.ts';

/** 0 이상 n 미만 정수 */
export type RandInt = (n: number) => number;

export function shuffle<T>(xs: T[], randInt: RandInt): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/** 사람 팀들의 평균 레벨(봇 레벨로 쓴다) */
export function averageLevel(teams: TeamMember[][]): number {
  if (!teams.length) return 1;
  const avg = teams.reduce((sum, t) => sum + t.reduce((a, m) => a + m.level, 0) / t.length, 0) / teams.length;
  return Math.max(1, Math.round(avg));
}

/**
 * 서로 다른 캐릭터 3명으로 된 봇 팀.
 * leads: 이미 다른 팀의 공격 자리(말)인 캐릭터. 겹치지 않게 고르고, 고른 것을 더한다.
 */
export function botTeam(level: number, randInt: RandInt, leads?: Set<CharId>): TeamMember[] {
  const pool: CharId[] = [...CHAR_IDS];
  const free = pool.filter((id) => !leads?.has(id));
  const lead = (free.length ? free : pool)[randInt((free.length ? free : pool).length)];
  pool.splice(pool.indexOf(lead), 1);
  const team: TeamMember[] = [{ id: lead, level }];
  while (team.length < 3) team.push({ id: pool.splice(randInt(pool.length), 1)[0], level });
  leads?.add(lead);
  return team;
}

/** AI 카드 덱: 고르게·전투형·달리기형 가운데 하나 */
export function botDeck(randInt: RandInt): ItemId[] {
  return deckList(BOT_DECKS[randInt(BOT_DECKS.length)]);
}

/** 'AI 다오' 같은 이름. 겹치면 숫자를 붙인다 */
export function botName(team: TeamMember[], used: Set<string>): string {
  const base = `AI ${CHARACTERS[team[0].id].name}`;
  let name = base;
  for (let i = 2; used.has(name); i++) name = `${base}${i}`;
  used.add(name);
  return name;
}
