// 넓은 화면(태블릿·폴더블을 편 화면·가로 화면)에서 탭 내용을 왼쪽·오른쪽 두 칸으로 나눈다.
// 폰(좁은 화면)에서는 아무것도 바꾸지 않는다. 오른쪽에 둘 카드에 toRight() 로 표시해 두면 된다.

/** 두 칸으로 나누는 폭(CSS px). styles.css 의 같은 값과 맞춘다 */
export const WIDE_QUERY = '(min-width: 720px)';

let mq: MediaQueryList | null = null;
const query = (): MediaQueryList | null => {
  if (!mq && typeof matchMedia === 'function') mq = matchMedia(WIDE_QUERY);
  return mq;
};

/** 지금 넓은 화면인지 */
export const isWide = (): boolean => query()?.matches ?? false;

/** 넓은 화면 ↔ 좁은 화면이 바뀔 때(접고 펴기·화면 돌리기) */
export function onWideChange(fn: () => void): void {
  query()?.addEventListener('change', fn);
}

/** 넓은 화면에서 오른쪽 칸에 둘 것 */
export function toRight<T extends HTMLElement>(node: T): T {
  node.classList.add('pane-r');
  return node;
}

/**
 * 넓은 화면이면 box 안의 카드들을 두 칸으로 나눈다. 오른쪽 표시(pane-r)가 붙은 것들의 부모에서
 * 맨 앞의 탭 버튼 줄(.tab-seg)은 두 칸 위에 그대로 두고, 나머지는 표시대로 왼쪽·오른쪽에 차례대로 놓는다.
 * 좁은 화면이거나 표시가 없으면 그대로 돌려준다.
 */
export function twoPane(box: HTMLElement): HTMLElement {
  if (!isWide()) return box;
  const first = box.querySelector('.pane-r');
  const host = first?.parentElement;
  if (!host) return box;
  const kids = [...host.children] as HTMLElement[];
  const top: HTMLElement[] = [];
  while (kids.length && kids[0].classList.contains('tab-seg')) top.push(kids.shift()!);
  const left = kids.filter((k) => !k.classList.contains('pane-r'));
  const right = kids.filter((k) => k.classList.contains('pane-r'));
  if (!left.length || !right.length) return box;
  const pane = (side: string, items: HTMLElement[]) => {
    const d = document.createElement('div');
    d.className = `pane pane-${side}`;
    d.append(...items);
    return d;
  };
  const panes = document.createElement('div');
  panes.className = 'panes';
  panes.append(pane('left', left), pane('right', right));
  host.replaceChildren(...top, panes);
  host.classList.add('has-panes');
  return box;
}
