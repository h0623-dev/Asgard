/**
 * 게임 글씨체 두 가지(사용자가 2026-12-19 글꼴 시안 다섯 가지 가운데 고름. 그 전에는 넥슨 배찌체·Lv.1 고딕).
 * - 배달의민족 주아(우아한형제들): 제목·버튼·큰 숫자처럼 '게임 글씨'로 보여야 하는 곳. 굵기 한 가지.
 * - 나눔스퀘어라운드(네이버, 보통·굵게): 설명·작은 글씨처럼 읽혀야 하는 곳.
 *
 * 둘 다 SIL Open Font License 1.1: 상업적 사용·앱에 담아 배포 가능, 글꼴 파일만 따로 팔기 금지, 고친 글꼴에 원래 이름(예약 글꼴 이름) 쓰기 금지.
 * 그래서 npm 의 @kfonts/bm-jua, @kfonts/nanum-square-round 에 든 원본 TTF 를 고치지 않고(웹 글꼴 변환·글자 줄이기 없이) 그대로 쓰고,
 * 저작권 표기와 라이선스 전문(src/ui/licenses/font-license.txt)을 정보 화면의 '글꼴 라이선스'에서 보여 준다.
 * 앱 안에 함께 묶이므로 인터넷이 없어도 보입니다. 문서: docs/01 '글꼴'.
 */
import juaTtf from '@kfonts/bm-jua/src/BMJUA_ttf.ttf?url';
import roundRegular from '@kfonts/nanum-square-round/src/NanumSquareRoundR.ttf?url';
import roundBold from '@kfonts/nanum-square-round/src/NanumSquareRoundB.ttf?url';

export const GAME_FONT = 'BMJua';
export const BODY_FONT = 'NanumSquareRound';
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
        new FontFace(GAME_FONT, `url("${juaTtf}") format("truetype")`, { display: 'swap' }),
        new FontFace(BODY_FONT, `url("${roundRegular}") format("truetype")`, { display: 'swap', weight: '400' }),
        new FontFace(BODY_FONT, `url("${roundBold}") format("truetype")`, { display: 'swap', weight: '700' }),
      ];
      for (const f of faces) document.fonts.add(f);
      await Promise.all(faces.map((f) => f.load()));
      return true;
    })().catch(() => false);
  }
  return Promise.race([loading, new Promise<boolean>((done) => setTimeout(() => done(false), waitMs))]);
}
