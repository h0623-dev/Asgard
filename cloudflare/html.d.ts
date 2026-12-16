/** deploy/site/*.html 을 글(Text 모듈)로 읽는다(wrangler.jsonc rules) */
declare module '*.html' {
  const text: string;
  export default text;
}
