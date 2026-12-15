/** 자리별 색(보드의 말 받침, HUD, 배틀). styles.css 의 --seat0~3 과 같게 */
export const SEAT_COLORS = [0xff5d5d, 0x4f8cff, 0x3fbf5a, 0xffb020];
export const SEAT_CSS = SEAT_COLORS.map((c) => `#${c.toString(16).padStart(6, '0')}`);

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));
