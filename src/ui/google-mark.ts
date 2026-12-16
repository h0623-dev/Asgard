/**
 * Google 로그인 버튼의 Google 공식 마크(색 G). Google Identity 브랜드 가이드의 로그인 버튼 그림 그대로.
 * 절대 규칙 1(붐힐 그림만)의 유일한 예외(CLAUDE.md, 사용자 2026-12-16): 로그인 버튼에만, 가이드대로만 쓴다.
 */
const G_MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">'
  + '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>'
  + '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>'
  + '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>'
  + '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>'
  + '</svg>';

/**
 * 'Google 계정으로 로그인' 버튼(가이드의 어두운 테마: 바탕 #131314, 테두리 #8E918F, 글자 #E3E3E3, 높이 40, 왼쪽 마크 20).
 * 글은 Google 이 정한 한국어 문구.
 */
export function googleButton(label = 'Google 계정으로 로그인'): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'gsi-button';
  const mark = document.createElement('span');
  mark.className = 'gsi-mark';
  mark.innerHTML = G_MARK;
  const text = document.createElement('span');
  text.className = 'gsi-text';
  text.textContent = label;
  b.append(mark, text);
  return b;
}
