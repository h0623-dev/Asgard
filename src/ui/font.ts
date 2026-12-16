/**
 * 게임 글씨체: 넥슨 배찌체(Bazzi).
 *
 * 넥슨코리아가 무료로 공개한 서체입니다(넥슨 브랜드 가이드 '서체'). 개인·기업 모두 무료, 상업적 사용 가능,
 * 출처 표기 권장, 폰트 파일을 고쳐서 다시 배포하거나 폰트 자체를 파는 것은 금지입니다.
 * 그래서 npm 의 @kfonts/nexon-bazzi 에 든 원본 TTF 를 고치지 않고(웹 글꼴 변환·글자 줄이기 없이) 그대로 씁니다.
 * 앱 안에 함께 묶이므로 인터넷이 없어도 보입니다. 문서: docs/01 '글꼴'.
 */
import bazziTtf from '@kfonts/nexon-bazzi/src/Bazzi.ttf?url';

export const GAME_FONT = 'Bazzi';
/** 배찌체가 아직 안 왔거나 못 불렀을 때 쓰는 기본 글씨체 */
export const BASE_FONTS = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
/** 캔버스(Phaser·마당)에서 쓰는 글씨체 목록 — CSS 의 body 글씨체와 같다 */
export const FONT_STACK = `"${GAME_FONT}", ${BASE_FONTS}`;

let loading: Promise<boolean> | null = null;

/**
 * 배찌체를 불러 문서에 등록한다. 화면(DOM) 글씨는 불러지는 대로 저절로 바뀌지만, 캔버스 글씨는
 * 그릴 때의 글씨체로 굳으므로 판을 열기 전에 이것을 기다린다. 늦으면 waitMs 뒤에 기본 글씨체로 넘어간다.
 */
export function loadGameFont(waitMs = 2500): Promise<boolean> {
  if (!loading) {
    loading = (async () => {
      if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return false;
      const face = new FontFace(GAME_FONT, `url("${bazziTtf}") format("truetype")`, { display: 'swap' });
      document.fonts.add(face);
      await face.load();
      return true;
    })().catch(() => false);
  }
  return Promise.race([loading, new Promise<boolean>((done) => setTimeout(() => done(false), waitMs))]);
}
