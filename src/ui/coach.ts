/**
 * 튜토리얼 안내: 판 화면을 어둡게 덮고 볼 곳·누를 곳만 밝게 비추는 구멍(.coach-hole)과 말풍선(.coach-bubble).
 * 안내(src/net/tutorial-match.ts)가 단계를 알려 주면 띄우고, 연출 중(null)에는 내린다.
 * 안내 중에는 판 화면에서 비춘 곳(행동 단계)과 말풍선, 위쪽 단추(나가기·소리 등)만 눌린다.
 */
import type { CoachStep, Target } from '../net/tutorial-match.ts';
import { el } from './dom.ts';
import { portrait } from './pics.ts';

export interface CoachLink {
  onStep: ((step: CoachStep | null) => void) | null;
  current(): CoachStep | null;
  ack(): void;
}

const PAD = 6;
const GAP = 12;
/** 막는 입력(포인터·터치·클릭). Phaser 보드는 pointerdown 을 쓴다 */
const BLOCKED = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click'] as const;

const visible = (e: Element) => e.getClientRects().length > 0;

export class Coach {
  private readonly root: HTMLElement;
  private readonly link: CoachLink;
  private readonly layer: HTMLElement;
  private readonly hole: HTMLElement;
  private readonly bubble: HTMLElement;
  private step: CoachStep | null = null;
  private readonly tick: ReturnType<typeof setInterval>;
  private readonly guard = (e: Event) => this.onInput(e);

  constructor(root: HTMLElement, link: CoachLink) {
    this.root = root;
    this.link = link;
    this.hole = el('div', { class: 'coach-hole' });
    this.bubble = el('div', { class: 'coach-bubble' });
    this.layer = el('div', { class: 'coach' }, this.hole, this.bubble);
    this.layer.hidden = true;
    root.append(this.layer);
    for (const t of BLOCKED) document.addEventListener(t, this.guard, { capture: true, passive: false });
    link.onStep = (s) => this.show(s);
    this.tick = setInterval(() => this.place(), 150);
    window.addEventListener('resize', this.onResize);
    this.show(link.current());
  }

  destroy(): void {
    clearInterval(this.tick);
    window.removeEventListener('resize', this.onResize);
    for (const t of BLOCKED) document.removeEventListener(t, this.guard, { capture: true });
    this.link.onStep = null;
    this.layer.remove();
  }

  private readonly onResize = () => this.place();

  private show(step: CoachStep | null): void {
    // 끝 단계는 앱이 완료 창을 띄운다
    this.step = step && step.k !== 'end' ? step : null;
    this.layer.hidden = !this.step;
    if (!this.step) return;
    const s = this.step;
    const foot = el('div', { class: 'coach-foot' }, el('span', { class: 'coach-n' }, `${s.n} / ${s.total}`), el('div', { class: 'grow' }));
    if (s.k === 'say') {
      const next = el('button', { type: 'button', class: 'btn primary small' }, '다음');
      next.addEventListener('click', () => this.link.ack());
      foot.append(next);
    } else {
      foot.append(el('span', { class: 'coach-hint' }, '빛나는 곳을 눌러 보세요'));
    }
    this.bubble.replaceChildren(el('div', { class: 'coach-body' }, portrait('bazzi', 44, 'coach-face'), el('p', {}, s.text)), foot);
    this.layer.classList.toggle('act', s.k === 'do');
    // 새 말풍선마다 톡 튀어나오게
    this.bubble.style.animation = 'none';
    void this.bubble.offsetWidth;
    this.bubble.style.animation = '';
    this.place();
  }

  /** 단계의 강조할 곳들(보이는 것만, 앞의 것부터) */
  private targets(): HTMLElement[] {
    const out: HTMLElement[] = [];
    for (const t of this.step?.target ?? []) {
      for (const e of this.root.querySelectorAll<HTMLElement>(t.sel)) {
        if (e.closest('.coach') || !visible(e) || !matches(e, t)) continue;
        out.push(e);
      }
    }
    return out;
  }

  /** 구멍과 말풍선 자리(다시 그려진 단추·움직인 화면을 따라간다) */
  private place(): void {
    if (!this.step) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const target = this.targets()[0];
    const r = target?.getBoundingClientRect();
    const hs = this.hole.style;
    if (r) {
      hs.left = `${r.left - PAD}px`;
      hs.top = `${r.top - PAD}px`;
      hs.width = `${r.width + PAD * 2}px`;
      hs.height = `${r.height + PAD * 2}px`;
    } else {
      hs.left = `${W / 2}px`;
      hs.top = `${H / 2}px`;
      hs.width = '0px';
      hs.height = '0px';
    }
    this.hole.classList.toggle('none', !r);
    const bw = this.bubble.offsetWidth;
    const bh = this.bubble.offsetHeight;
    const bs = this.bubble.style;
    if (!r) {
      bs.left = `${(W - bw) / 2}px`;
      bs.top = `${(H - bh) / 2}px`;
      return;
    }
    const left = Math.min(Math.max(8, r.left + r.width / 2 - bw / 2), W - bw - 8);
    let top: number;
    if (H - r.bottom - PAD >= bh + GAP + 8) top = r.bottom + PAD + GAP;
    else if (r.top - PAD >= bh + GAP + 8) top = r.top - PAD - GAP - bh;
    else top = Math.max(8, Math.min(r.bottom - bh - GAP, H - bh - 8)); // 큰 곳: 그 안 아래쪽
    bs.left = `${left}px`;
    bs.top = `${top}px`;
  }

  /** 안내 중에 판 화면을 누르면: 말풍선·위쪽 단추·(행동 단계의) 비춘 곳만 통과 */
  private onInput(e: Event): void {
    const t = e.target;
    if (!(t instanceof Node) || !this.root.contains(t)) return;
    const elt = t instanceof Element ? t : t.parentElement;
    if (!elt) return;
    if (elt.closest('.coach-bubble, .m-head')) return;
    if (this.step?.k === 'do' && this.targets().some((x) => x.contains(elt))) return;
    // 행동 단계에서 카드를 눌러 연 창(사용 단추)은 통과
    if (this.step?.k === 'do' && elt.closest('.card-pop') && this.step.target?.some((x) => x.sel.startsWith('.card-pop'))) return;
    e.preventDefault();
    e.stopPropagation();
  }
}

function matches(e: HTMLElement, t: Target): boolean {
  return !t.text || (e.textContent ?? '').includes(t.text);
}
