/**
 * 게임 글씨체 두 가지(둘 다 넥슨코리아가 무료로 공개한 서체, 넥슨 브랜드 가이드 '서체').
 * - 넥슨 배찌체(Bazzi): 제목·버튼·큰 숫자처럼 '게임 글씨'로 보여야 하는 곳. 굵기 한 가지.
 * - 넥슨 Lv.1 고딕(보통·굵게): 설명·작은 글씨처럼 읽혀야 하는 곳. 배찌체는 12px 아래 문단에서 뭉개진다.
 *
 * 개인·기업 모두 무료, 상업적 사용 가능, 출처 표기 권장, 폰트 파일을 고쳐서 다시 배포하거나 폰트 자체를 파는 것은 금지입니다.
 * 그래서 npm 의 @kfonts/nexon-bazzi, @kfonts/nexon-lv1-gothic 에 든 원본 TTF 를 고치지 않고(웹 글꼴 변환·글자 줄이기 없이) 그대로 씁니다.
 * 앱 안에 함께 묶이므로 인터넷이 없어도 보입니다. 문서: docs/01 '글꼴'.
 */
import bazziTtf from '@kfonts/nexon-bazzi/src/Bazzi.ttf?url';
import lv1Regular from '@kfonts/nexon-lv1-gothic/src/NEXONLv1GothicRegular.ttf?url';
import lv1Bold from '@kfonts/nexon-lv1-gothic/src/NEXONLv1GothicBold.ttf?url';

export const GAME_FONT = 'Bazzi';
export const BODY_FONT = 'NexonLv1Gothic';
/** 글씨체가 아직 안 왔거나 못 불렀을 때 쓰는 기본 글씨체 */
export const BASE_FONTS = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
/** 캔버스(Phaser·마당)의 게임 글씨(이름·큰 글자) — CSS 의 .disp 와 같다 */
export const FONT_STACK = `"${GAME_FONT}", ${BASE_FONTS}`;
/** 캔버스의 작은 설명 글씨 — CSS 의 body 글씨체와 같다 */
export const TEXT_STACK = `"${BODY_FONT}", ${BASE_FONTS}`;

let loading: Promise<boolean> | null = null;

/**
 * 두 글씨체를 불러 문서에 등록한다. 화면(DOM) 글씨는 불러지는 대로 저절로 바뀌지만, 캔버스 글씨는
 * 그릴 때의 글씨체로 굳으므로 판을 열기 전에 이것을 기다린다. 늦으면 waitMs 뒤에 기본 글씨체로 넘어간다.
 */
export function loadGameFont(waitMs = 2500): Promise<boolean> {
  if (!loading) {
    loading = (async () => {
      if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return false;
      const faces = [
        new FontFace(GAME_FONT, `url("${bazziTtf}") format("truetype")`, { display: 'swap' }),
        new FontFace(BODY_FONT, `url("${lv1Regular}") format("truetype")`, { display: 'swap', weight: '400' }),
        new FontFace(BODY_FONT, `url("${lv1Bold}") format("truetype")`, { display: 'swap', weight: '700' }),
      ];
      for (const f of faces) document.fonts.add(f);
      await Promise.all(faces.map((f) => f.load()));
      return true;
    })().catch(() => false);
  }
  return Promise.race([loading, new Promise<boolean>((done) => setTimeout(() => done(false), waitMs))]);
}
