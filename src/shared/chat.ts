/**
 * 채팅 글 다듬기: 서버(server/game-server.ts)가 보내기 전에 쓰고, 앱도 이름을 고를 때 같은 검사를 한다.
 *
 * - 욕설·비하 낱말은 '*'로 가린다. 띄어쓰기·기호·숫자를 끼워 넣어도 잡는다(시 발, 시.발, 시1발).
 * - 주소(링크)와 휴대폰 번호는 가린다(광고·개인정보가 퍼지지 않게).
 * - 줄바꿈·제어 문자는 빼고, 길이는 CHAT_MAX 자까지.
 * 완벽한 걸러내기는 아니다. 그래서 앱에는 차단이 있고, 출시 전에는 신고 기능을 더한다(docs/03).
 */

/** 채팅 한 줄 최대 글자 수 */
export const CHAT_MAX = 80;

/**
 * 가릴 낱말(띄어쓰기 없이, 소문자). 뜻이 겹치는 흔한 말(보지 마, 자지 마, 걸레, 껌을 씹다, 불이 꺼져)은 넣지 않았다.
 * 고칠 때는 tests/chat.test.ts 의 예도 함께 고친다
 */
const BAD_WORDS = [
  // 욕설
  '시발', '씨발', '씨바', '씨빨', '시빨', '쉬발', '쓰발', '씨팔', '시팔', '씨벌', 'ㅅㅂ', 'ㅆㅂ', 'ㅅㅃ',
  '병신', '븅신', '빙신', '병쉰', 'ㅂㅅ', 'ㅄ',
  '개새끼', '개새기', '개색기', '개색끼', '개세끼', '개쌔끼', '새끼', '쌔끼', '색끼', '섀끼',
  '좆', '존나', '존내', 'ㅈㄴ', '지랄', 'ㅈㄹ', '염병', '엿먹', '닥쳐', 'ㄷㅊ',
  '씹새', '씹할', '씹년', '씹놈', '씹창', '좆같', '좃같', '젓같',
  '미친놈', '미친년', '미친새', '미친x', 'ㅁㅊ',
  '니애미', '니엄마', '느금', '느개비', '니미', '애미', '애비', '엠창', '앰창', '니기미',
  // 비하·혐오
  '한남충', '김치녀', '메갈', '일베', '틀딱', '급식충', '맘충', '장애충', '애자', '정신병자',
  // 성적인 말
  '섹스', '섹shi', '야동', '자위',
  // 영어
  'fuck', 'fuk', 'fxck', 'shit', 'bitch', 'asshole', 'dick', 'pussy', 'porn', 'sex', 'nigger', 'nigga', 'retard',
];

const isHangul = (c: string) => /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(c);
const isWordChar = (c: string) => /[가-힣ㄱ-ㅎㅏ-ㅣa-z0-9]/i.test(c);
/** 낱말 사이에 끼워 넣는 숫자(시1발)는 한글 사이에 있을 때만 건너뛴다 */
const SKIP_DIGIT = /[0-9]/;

/**
 * 맞춰 볼 글: 글자(한글·영문)만 남기고 소문자로. map[i] 는 원래 글의 자리.
 * 한글 사이의 숫자·기호·띄어쓰기는 건너뛴다(시 발 → 시발, 시1발 → 시발)
 */
function normalize(text: string): { norm: string; map: number[] } {
  let norm = '';
  const map: number[] = [];
  const chars = [...text];
  let pos = 0;
  const offsets = chars.map((c) => { const at = pos; pos += c.length; return at; });
  chars.forEach((c, i) => {
    if (!isWordChar(c)) return;
    if (SKIP_DIGIT.test(c)) {
      // 한글 사이의 숫자는 건너뛴다. 영어·숫자 섞인 말(abc123)은 그대로
      const prev = norm.at(-1);
      const next = chars.slice(i + 1).find(isWordChar);
      if (prev && next && isHangul(prev) && isHangul(next)) return;
    }
    norm += c.toLowerCase();
    map.push(offsets[i]);
  });
  return { norm, map };
}

/** 글 안의 가릴 곳(원래 글의 [시작, 끝) 자리) */
function badRanges(text: string): [number, number][] {
  const { norm, map } = normalize(text);
  const out: [number, number][] = [];
  for (const w of BAD_WORDS) {
    let i = norm.indexOf(w);
    while (i >= 0) {
      // 맞춰 보는 글자(한글·영문·숫자)는 모두 한 칸짜리(UTF-16 하나)
      out.push([map[i], map[i + w.length - 1] + 1]);
      i = norm.indexOf(w, i + 1);
    }
  }
  // 주소와 휴대폰 번호
  const patterns = [
    /https?:\/\/\S+/gi,
    /www\.\S+/gi,
    /\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|kr|io|gg|me|co|xyz|link|app|site|shop|tv)\b\S*/gi,
    /01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}/g,
  ];
  for (const re of patterns) for (const m of text.matchAll(re)) out.push([m.index, m.index + m[0].length]);
  return out;
}

/** 가릴 낱말이 들어 있나(이름 검사) */
export function hasBadWord(text: string): boolean {
  return badRanges(text).length > 0;
}

/**
 * 보낼 채팅 글: 제어 문자·줄바꿈을 빼고, 띄어쓰기를 하나로, 앞뒤 공백을 자르고, CHAT_MAX 자까지,
 * 가릴 곳은 '*'(띄어쓰기는 그대로). 남는 글이 없으면 ''
 */
export function cleanChat(raw: string): string {
  // eslint-disable-next-line no-control-regex
  let text = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  text = [...text].slice(0, CHAT_MAX).join('');
  const ranges = badRanges(text);
  if (!ranges.length) return text;
  const hide = new Uint8Array(text.length);
  for (const [a, b] of ranges) hide.fill(1, a, b);
  let out = '';
  let at = 0;
  for (const c of text) {
    out += hide[at] && !/\s/.test(c) ? '*' : c; // 이모지처럼 두 칸짜리 글자도 '*' 하나
    at += c.length;
  }
  return out;
}
