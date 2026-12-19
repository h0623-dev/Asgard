/**
 * 이야기 판 화면: 로비의 '이야기' 지도(장·단계·별·별 상자), 단계 시작 창, 대사 창, 판 위 목표 칸, 결과 창 내용.
 * 규칙·보상 값은 src/shared/story.ts, 판은 서버가 연다({ t: 'story', stage }), 별 상자는 { t: 'storyBox', n }.
 * 그림은 붐힐 캐릭터 얼굴과 몬스터 그림(public/boomhill/mon/)만 쓴다.
 */
import { sfx } from '../audio/sound.ts';
import { CHARACTERS, type CharId } from '../shared/data.ts';
import type { Profile } from '../shared/progression.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import type { GameView, StoryResult } from '../shared/rules.ts';
import {
  CHAPTERS, MONSTERS, STAGES, STAGE_IDS, STAR_BOXES, monName, stageOf, stageOpen, starText, starTotal,
  type MonKind, type StageDef, type StarRule, type StoryOutcome, type TalkLine,
} from '../shared/story.ts';
import { el, setText } from './dom.ts';
import { setBack, showModal, toast } from './modal.ts';
import { icon, monPic, portrait, uiPic } from './pics.ts';

export interface StoryHost {
  profile(): Profile | null;
  send(msg: ClientMsg): boolean;
}

const isChar = (who: string): who is CharId => who in CHARACTERS;
const whoName = (who: CharId | MonKind) => (isChar(who) ? CHARACTERS[who].name : monName(who));
const face = (who: CharId | MonKind, size: number) => (isChar(who) ? portrait(who, size) : monPic(who, monName(who), size));

/** 별 n 개(3칸) */
function starRow(n: number, cls = ''): HTMLElement {
  return el('span', { class: `st-stars ${cls}` }, ...[0, 1, 2].map((i) => el('i', { class: i < n ? 'on' : '' }, '★')));
}

/** 단계의 얼굴 몬스터: 보스가 있으면 보스, 아니면 가장 센 졸개 */
function leadOf(st: StageDef): MonKind {
  const boss = st.mons.find((m) => MONSTERS[m.kind].boss);
  if (boss) return boss.kind;
  return [...st.mons].sort((a, b) => MONSTERS[b.kind].power - MONSTERS[a.kind].power)[0]?.kind ?? 'red';
}

/** 장 머리 바탕 그림(붐힐 매칭 배경): 1장 마을 꽃밭, 2장 숲 덩굴 */
const CHAPTER_SCENE: Record<number, string> = { 1: 'scene2', 2: 'scene4' };

/** 로비 '이야기' 버튼: 장 지도(단계 5개, 별, 잠김)와 별 상자 */
export function openStoryMap(h: StoryHost): void {
  const p = h.profile();
  if (!p) { toast('서버에 연결한 뒤 할 수 있어요'); return; }
  const prog = p.story;
  const total = starTotal(prog.stars);
  let close = () => {};
  const body = el('div', { class: 'story-map' });
  for (const ch of CHAPTERS) {
    const stages = STAGES.filter((s) => s.chapter === ch.n);
    const got = stages.reduce((a, s) => a + (prog.stars[s.id] ?? 0), 0);
    const bg = uiPic(CHAPTER_SCENE[ch.n] ?? 'scene2');
    // 장이 아직 잠겼으면(첫 단계가 안 열림) 앞 장 보스를 물리치면 열린다고만
    const shut = stages.length > 0 && !stageOpen(prog.stars, stages[0].id);
    body.append(el('div', { class: `sm-chapter${shut ? ' locked' : ''}`, style: bg ? `--scene:url("${bg}")` : '' },
      el('b', { class: 'disp' }, `${ch.n}장 ${ch.name}`), el('span', {}, shut ? `${ch.n - 1}장 보스를 물리치면 열려요` : ch.desc), el('em', {}, `★ ${got}/${stages.length * 3}`)));
    const path = el('div', { class: 'sm-path' });
    for (const st of stages) {
      const open = stageOpen(prog.stars, st.id);
      const n = prog.stars[st.id] ?? 0;
      const boss = st.mons.some((m) => MONSTERS[m.kind].boss);
      const lead = leadOf(st);
      const attrs: Record<string, string> = { type: 'button', class: `sm-node${open ? '' : ' locked'}${n ? ' clear' : open ? ' now' : ''}${boss ? ' boss' : ''}` };
      if (!open) attrs.disabled = '';
      const node = el('button', attrs,
        el('span', { class: 'sm-num disp' }, st.id),
        monPic(lead, monName(lead), boss ? 50 : 42, 'sm-face'),
        el('span', { class: 'sm-text' }, el('b', {}, st.name), el('small', {}, open ? st.goal : '앞 단계를 깨면 열려요')),
        open ? starRow(n) : el('span', { class: 'sm-lock' }, '잠김'));
      node.addEventListener('click', () => { if (!open) return; sfx('click'); close(); openStage(h, st.id); });
      path.append(node);
    }
    body.append(path);
  }
  const boxes = el('div', { class: 'sm-boxes' });
  for (const b of STAR_BOXES) {
    const opened = prog.boxes.includes(b.n);
    const ready = !opened && total >= b.n;
    const gift = [`${b.coins}코인`, ...(b.sparks ? [`반짝 조각 ${b.sparks}`] : [])].join(' + ');
    const attrs: Record<string, string> = { type: 'button', class: `sm-box${opened ? ' done' : ready ? ' ready' : ''}` };
    if (!ready) attrs.disabled = '';
    const note = el('small', {}, opened ? '받았어요' : ready ? '열기!' : gift);
    const btn = el('button', attrs, icon('tile_item', '상자', 34), el('b', {}, `★ ${b.n}`), note) as HTMLButtonElement;
    btn.addEventListener('click', () => {
      if (!ready || btn.disabled) return;
      if (!h.send({ t: 'storyBox', n: b.n })) { toast('서버에 연결되어 있지 않아요'); return; }
      sfx('good');
      // 지도는 연 채로 두고, 서버가 상자를 열어 준 프로필이 오면 이 상자만 '받았어요'로 바꾼다
      btn.disabled = true;
      setText(note, '여는 중…');
      const t0 = Date.now();
      const tick = () => {
        if (!btn.isConnected) return;
        if (h.profile()?.story.boxes.includes(b.n)) { btn.className = 'sm-box done'; setText(note, '받았어요'); return; }
        if (Date.now() - t0 < 6000) { setTimeout(tick, 150); return; }
        btn.disabled = false;
        setText(note, '열기!');
      };
      tick();
    });
    boxes.append(btn);
  }
  body.append(el('div', { class: 'sm-boxes-head' }, el('b', { class: 'disp' }, '별 상자'), el('span', {}, `모은 별 ★ ${total}/${STAGE_IDS.length * 3}`)), boxes);
  close = showModal('이야기', body, [{ label: '닫기', back: true }], { cls: 'sheet story-sheet', dismissable: true });
  // 지금 할 단계가 보이게(2장부터는 아래쪽이라 열자마자 그 자리로)
  requestAnimationFrame(() => body.querySelector('.sm-node.now')?.scrollIntoView({ block: 'center' }));
}

/** 단계 시작 창: 목표, 나오는 몬스터, 별 조건, 보상, 내 팀 → 시작하면 대사 → 판 */
export function openStage(h: StoryHost, id: string): void {
  const st = stageOf(id);
  const p = h.profile();
  if (!st || !p) return;
  if (!stageOpen(p.story.stars, st.id)) { toast('앞 단계를 먼저 깨 주세요'); return; }
  const best = p.story.stars[st.id] ?? 0;
  const counts = new Map<MonKind, number>();
  for (const m of st.mons) counts.set(m.kind, (counts.get(m.kind) ?? 0) + 1);
  const mons = el('div', { class: 'ss-mons' }, ...[...counts].map(([k, n]) => {
    const d = MONSTERS[k];
    const hp = d.form2 ? `체력 ${d.hp} → 변신 ${d.form2.hp}` : `체력 ${d.hp}`;
    return el('div', { class: `ss-mon${d.boss ? ' boss' : ''}` }, monPic(k, d.name, d.boss ? 56 : 44), el('b', {}, d.name), el('small', {}, d.boss ? `보스 · ${hp}` : `${n}마리`));
  }));
  const rules: string[] = ['골까지 가서 깨기', starText(st.stars[0]), starText(st.stars[1])];
  const stars = el('div', { class: 'ss-stars' }, ...rules.map((t, i) => el('div', { class: `ss-star${i < best ? ' on' : ''}` }, el('i', {}, '★'), el('span', {}, t))));
  const reward = best
    ? `다시 깨면 ${st.again}코인`
    : `처음 깨면 ${st.first.coins}코인${st.first.sparks ? ` + 반짝 조각 ${st.first.sparks}개` : ''}`;
  const team = el('div', { class: 'ss-team' }, el('small', {}, '내 팀'), ...p.team.map((c) => portrait(c, 34)), el('small', { class: 'muted' }, '캐릭터 탭에서 바꿔요'));
  const body = el('div', { class: 'story-stage' },
    el('p', { class: 'ss-goal' }, st.goal),
    el('p', { class: 'ss-rule' }, `${st.rounds}턴 안에 · 혼자 하는 판 · 몬스터가 선 칸을 지나가거나 멈추면 꼭 싸워요`),
    mons, stars,
    st.tip ? el('p', { class: 'ss-tip' }, st.tip) : '',
    el('div', { class: 'ss-reward' }, icon('coin', '₩', 20), el('span', {}, reward)),
    team);
  showModal(`${st.id} ${st.name}`, body, [
    { label: '닫기', back: true },
    { label: '시작!', primary: true, onClick: () => void begin(h, st) },
  ], { cls: 'story-stage-modal', dismissable: true });
}

async function begin(h: StoryHost, st: StageDef): Promise<void> {
  await playTalk(st.before);
  if (!h.send({ t: 'story', stage: st.id })) toast('서버에 연결되어 있지 않아요');
}

/**
 * 대사 창: 아래쪽에 얼굴·이름·말. 글자가 한 자씩 나오고, 누르면 다 보이거나 다음 말로. 건너뛰기·뒤로가기는 끝까지.
 * 캐릭터는 왼쪽, 몬스터는 오른쪽에서 말한다
 */
export function playTalk(lines: TalkLine[]): Promise<void> {
  if (!lines.length) return Promise.resolve();
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root')!;
    let i = 0;
    let typing: ReturnType<typeof setInterval> | null = null;
    const faceBox = el('div', { class: 'tk-face' });
    const name = el('b', { class: 'tk-name disp' });
    const text = el('p', { class: 'tk-text' });
    const skip = el('button', { type: 'button', class: 'btn small tk-skip' }, '건너뛰기');
    const box = el('div', { class: 'tk-box' }, faceBox, el('div', { class: 'tk-body' }, name, text, el('small', { class: 'tk-next' }, '눌러서 넘기기')));
    const layer = el('div', { class: 'talk' }, skip, box);
    const stop = () => { if (typing) clearInterval(typing); typing = null; };
    const done = () => { stop(); layer.remove(); resolve(); };
    const show = () => {
      const l = lines[i];
      layer.classList.toggle('mon', !isChar(l.who));
      faceBox.replaceChildren(face(l.who, 76));
      name.textContent = whoName(l.who);
      text.textContent = '';
      box.classList.remove('pop');
      void box.offsetWidth;
      box.classList.add('pop');
      const chars = [...l.text];
      let k = 0;
      stop();
      typing = setInterval(() => {
        k++;
        text.textContent = chars.slice(0, k).join('');
        if (k >= chars.length) stop();
      }, 32);
    };
    layer.addEventListener('click', (e) => {
      if (e.target === skip) return;
      if (typing) { stop(); text.textContent = lines[i].text; return; }
      sfx('click');
      i++;
      if (i >= lines.length) done();
      else show();
    });
    skip.addEventListener('click', (e) => { e.stopPropagation(); done(); });
    setBack(layer, done);
    root.append(layer);
    show();
  });
}

/** 지금 별 조건을 채우고 있는지(판 위 목표 칸): [채움, 글] */
function liveStar(rule: StarRule, v: GameView): [boolean, string] {
  const st = v.story;
  const p = v.players[0];
  if (!st || !p) return [false, starText(rule)];
  switch (rule.k) {
    case 'turns': return [v.round <= rule.n, `${rule.n}턴 안에`];
    case 'hp': return [p.hp * 2 > p.maxHp, '체력 절반 넘게'];
    case 'kills': return [st.kills >= rule.n, `졸개 ${Math.min(st.kills, rule.n)}/${rule.n}`];
    case 'bomb': return [st.bombHits <= rule.n, `물폭탄 맞음 ${st.bombHits}/${rule.n}`];
    case 'lose': return [(st.losses ?? 0) <= rule.n, rule.n === 0 ? '몬스터에게 지지 않기' : `진 횟수 ${st.losses ?? 0}/${rule.n}`];
  }
}

/** 판 위 목표 칸(자리 칸 옆): 단계 이름·남은 턴, 별 조건 2개(채우는 중이면 노란 별), 보스 체력 */
export function storyHud(stageId: string): { el: HTMLElement; update(v: GameView): void } | null {
  const st = stageOf(stageId);
  if (!st) return null;
  const turn = el('span', { class: 'sh-turn' });
  const stars = st.stars.map(() => el('span', { class: 'sh-star' }));
  const bossFill = el('i');
  const bossText = el('span');
  const bossName = el('b');
  const boss = el('div', { class: 'sh-boss' }, bossName, el('div', { class: 'sh-bar' }, bossFill, bossText));
  boss.hidden = true;
  const root = el('div', { class: 'm-story' },
    el('div', { class: 'sh-top' }, el('b', { class: 'disp' }, `${st.id} ${st.name}`), turn),
    el('div', { class: 'sh-stars' }, ...stars), boss);
  return {
    el: root,
    update(v: GameView) {
      const left = Math.max(0, st.rounds - v.round + 1);
      setText(turn, v.phase === 'ended' ? '끝' : `남은 ${left}턴`);
      turn.classList.toggle('low', left <= 3 && v.phase !== 'ended');
      st.stars.forEach((r, i) => {
        const [ok, t] = liveStar(r, v);
        setText(stars[i], `★ ${t}`);
        stars[i].classList.toggle('on', ok);
      });
      const b = v.story?.mons.find((m) => m.boss);
      boss.hidden = !b;
      if (b) {
        setText(bossName, monName(b.kind as MonKind, b.form));
        boss.classList.toggle('form2', (b.form ?? 1) >= 2);
        bossFill.style.width = `${Math.max(0, ((b.hp ?? 0) / Math.max(1, b.maxHp ?? 1)) * 100)}%`;
        setText(bossText, `${b.hp ?? 0}/${b.maxHp ?? 0}`);
      }
    },
  };
}

/** 판이 끝났을 때 알림 글(성공·실패 까닭) */
export function storyEndText(r: StoryResult): string {
  if (r.clear) return '이야기 판 성공!';
  return r.hp <= 0 ? '체력이 다 떨어졌다…' : '턴이 다 됐다…';
}

/** 결과 창: 별 3개(조건마다), 이번 판 기록, 받은 보상, 열린 단계. next = 다음 단계(깼고 있으면) */
export function storyResult(o: StoryOutcome, r: StoryResult | undefined): { title: string; body: HTMLElement; next: StageDef | null } {
  const st = stageOf(o.stage)!;
  const clear = o.stars[0];
  const rules = ['골까지 가서 깨기', starText(st.stars[0]), starText(st.stars[1])];
  const stars = el('div', { class: `sr-stars${clear ? '' : ' fail'}` }, ...o.stars.map((on, i) => el('i', { class: on ? 'on' : '', style: `--d:${i * 180}ms` }, '★')));
  const list = el('div', { class: 'ss-stars' }, ...rules.map((t, i) => el('div', { class: `ss-star${o.stars[i] ? ' on' : ''}` }, el('i', {}, '★'), el('span', {}, t))));
  const rec = r ? el('p', { class: 'sr-rec' }, `${r.turns}턴 · 졸개 ${r.kills}마리 · 체력 ${r.hp}/${r.maxHp}${st.bomb ? ` · 물폭탄 ${r.bombHits}번 맞음` : ''}${st.stars.some((x) => x.k === 'lose') ? ` · 진 횟수 ${r.losses ?? 0}` : ''}`) : '';
  const why = clear ? '' : el('p', { class: 'sr-why' }, r && r.hp <= 0 ? '체력이 다 떨어졌어요. 체력을 아끼며 다시 해 봐요!' : '턴이 다 됐어요. 빠른 길(물살·비밀 통로)을 써 봐요!');
  const idx = STAGE_IDS.indexOf(st.id);
  const nextId = STAGE_IDS[idx + 1];
  const next = clear && nextId ? stageOf(nextId) ?? null : null;
  const reward = clear
    ? el('div', { class: 'reward' },
      el('div', { class: 'reward-coins' }, icon('coin', '₩', 22), el('b', {}, `+${o.coins}`), o.sparks ? el('span', { class: 'sr-spark' }, icon('spark', '조각', 20), `+${o.sparks}`) : ''),
      el('small', {}, o.first ? '처음 깬 보상!' : '다시 깬 보상'))
    : el('p', { class: 'reward' }, '보상은 깨면 받아요');
  const unlock = !o.first || !clear ? ''
    : next && next.chapter !== st.chapter
      ? el('p', { class: 'sr-unlock' }, `${st.chapter}장을 모두 깼어요! ${next.chapter}장 ${CHAPTERS.find((c) => c.n === next.chapter)?.name ?? ''}이(가) 열렸어요`)
    : next ? el('p', { class: 'sr-unlock' }, `${next.id} ${next.name}이(가) 열렸어요!`)
      : el('p', { class: 'sr-unlock' }, `${st.chapter}장을 모두 깼어요! 지도에서 별 상자도 열어 보세요`);
  const body = el('div', { class: 'story-result' }, stars, why, list, rec, reward, unlock);
  return { title: clear ? `${st.id} 성공!` : `${st.id} 실패…`, body, next };
}
