/**
 * 주사위 그림(DOM): 붐힐 에셋의 빨간 주사위(풍선 장식에서 오린 것, kit/icons/die*.png).
 * 꾸미기 주사위(skin, src/shared/deco.ts 'dice')는 같은 이름의 네 장(deco/dice/{id}_{장면}.png). 받지 못하면 기본 주사위.
 * 그림 속 눈은 늘 같으므로 나온 수는 숫자 딱지로 붙인다. 에셋이 없으면 숫자 칸만 보인다.
 */
import { ART_BASE } from '../config.ts';
import type { DecoId } from '../shared/deco.ts';
import { el } from './dom.ts';
import { hasArt } from './pics.ts';

/** 멈춘 모습 */
export const DIE_REST = 'die';
/** 구르는 모습. 원본 애니메이션처럼 멈춘 모습 → 1 → 2 → 3 → 멈춘 모습 차례로 돌면 한 바퀴 */
export const DIE_ROLL = ['die_roll1', 'die_roll2', 'die_roll3'] as const;
export const DIE_CYCLE = [...DIE_ROLL, DIE_REST];
export const dieSrc = (frame: string, skin?: DecoId | null) => (skin ? `${ART_BASE}deco/dice/${skin}_${frame}.png` : `${ART_BASE}kit/icons/${frame}.png`);

const warmed = new Set<string>();
/** 굴릴 때 그림이 늦게 떠서 깜빡이지 않게 미리 받아 둔다 */
export function preloadDice(skin?: DecoId | null): void {
  const key = skin ?? '';
  if (warmed.has(key)) return;
  warmed.add(key);
  for (const f of DIE_CYCLE) new Image().src = dieSrc(f, skin);
}

/** 주사위 하나: 굴리다가(roll) 나온 수를 보여 준다(show) */
export class DieView {
  readonly el: HTMLElement;
  private img: HTMLImageElement | null = null;
  private readonly num = el('b', { class: 'die-n' });

  /** 꾸미기 주사위(그림을 받지 못하면 null 로 바꿔 기본 주사위) */
  private skin: DecoId | null;

  constructor(cls = '', skin: DecoId | null = null) {
    this.el = el('div', { class: `die ${cls}${skin ? ' skin' : ''}` });
    this.skin = skin;
    if (hasArt()) {
      preloadDice(skin);
      const img = el('img', { src: dieSrc(DIE_REST, skin), alt: '', draggable: 'false' });
      img.onerror = () => {
        if (this.skin) { this.skin = null; this.el.classList.remove('skin'); img.src = dieSrc(DIE_REST); return; }
        img.remove(); this.img = null; this.el.classList.add('plain');
      };
      this.img = img;
      this.el.append(img);
    } else {
      this.el.classList.add('plain');
    }
    this.el.append(this.num);
  }

  /** 구르는 중 step 번째 장면(그림이 없으면 아무 수나 번갈아 보인다) */
  roll(step: number): void {
    if (this.img) {
      this.img.src = dieSrc(DIE_CYCLE[step % DIE_CYCLE.length], this.skin);
      this.num.textContent = '';
    } else {
      this.num.textContent = String(1 + Math.floor(Math.random() * 6));
    }
  }

  /** 멈춤: 나온 수 */
  show(n: number): this {
    if (this.img) this.img.src = dieSrc(DIE_REST, this.skin);
    this.num.textContent = String(n);
    return this;
  }
}
