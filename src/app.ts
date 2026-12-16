/**
 * 앱 상태와 메시지 길잡이: 서버 연결 ↔ 로비 ↔ 판 화면.
 * 서버에 붙지 못하면 기기 안에서 연습 판(LocalMatch)을 돌린다.
 */
import { STORAGE_KEYS, serverUrl } from './config.ts';
import { Connection } from './net/connection.ts';
import { LocalMatch } from './net/local-match.ts';
import { exitApp } from './platform/native.ts';
import { localSaveStorage as storage } from './platform/storage.ts';
import { newProfile, repairProfile, type Profile } from './shared/progression.ts';
import type { ModeId } from './shared/data.ts';
import type { BoardPick, ClientMsg, ServerMsg } from './shared/protocol.ts';
import { Lobby, type LobbyHost, type LobbyState } from './ui/lobby.ts';
import { MatchView, type MatchHost } from './ui/match-view.ts';
import { modalBack, showModal, toast } from './ui/modal.ts';
import { showUpdateRequired } from './ui/update-ui.ts';
import { playBgm } from './audio/sound.ts';

function loadCachedProfile(): Profile | null {
  try {
    const raw = storage.load(STORAGE_KEYS.profile);
    return raw ? repairProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export class App implements LobbyHost, MatchHost {
  readonly state: LobbyState;
  private readonly conn: Connection;
  private readonly lobby: Lobby;
  private readonly matchRoot: HTMLElement;
  private match: MatchView | null = null;
  private local: LocalMatch | null = null;
  private kicked = false;
  /** 새 버전이 나와 끝내기만 남았다(자동 업데이트) */
  private outdated = false;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(lobbyRoot: HTMLElement, matchRoot: HTMLElement) {
    this.matchRoot = matchRoot;
    this.state = { profile: loadCachedProfile(), net: 'offline', queue: null, room: null };
    this.conn = new Connection(serverUrl(), () => storage.load(STORAGE_KEYS.token));
    this.conn.onMessage = (m) => this.onServer(m, false);
    this.conn.onStatus = (s) => {
      this.state.net = s;
      if (s !== 'online') { this.state.queue = null; this.state.room = null; }
      if (this.match && !this.match.local) this.match.setNet(s);
      this.lobby.render();
    };
    this.lobby = new Lobby(lobbyRoot, this);
  }

  start(): void {
    playBgm('lobby');
    this.lobby.show();
    this.lobby.render();
    if (!new URLSearchParams(location.search).has('offline')) this.conn.start();
    // 앱이 다시 앞으로 오면 바로 다시 연결
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !this.kicked && this.state.net === 'offline') this.conn.reconnectNow();
    });
  }

  /**
   * 안드로이드 뒤로가기: 대화상자 닫기 → (판) 전체 지도 닫기·나가기 확인 → (로비) 대전 탭으로 → 게임 끝내기 확인.
   * 시작 화면에서도 같은 순서(끝내기 확인이 시작 화면 위에 뜬다)
   */
  back(): void {
    if (modalBack()) return;
    if (this.match) { this.match.back(); return; }
    if (this.lobby.back()) return;
    showModal('게임을 끝낼까요?', '언제든 다시 와서 주사위를 굴려 주세요!', [
      { label: '계속하기', primary: true, back: true },
      { label: '끝내기', danger: true, onClick: exitApp },
    ], { top: true });
  }

  send(msg: ClientMsg): boolean {
    if (this.local && (msg.t === 'act' || msg.t === 'leave' || msg.t === 'emote')) {
      this.local.handle(msg);
      return true;
    }
    if (this.conn.send(msg)) return true;
    toast('서버에 연결되어 있지 않습니다');
    return false;
  }

  practice(mode: ModeId, board: BoardPick): void {
    if (this.match) return;
    if (this.state.net === 'online') { this.send({ t: 'practice', mode, board }); return; }
    const profile = this.state.profile ?? newProfile('local', '나', Date.now());
    this.local = new LocalMatch(profile, (m) => this.onServer(m, true), mode, board);
  }

  reconnect(): void {
    if (this.outdated) return;
    this.kicked = false;
    this.conn.reconnectNow();
  }

  /**
   * 새 버전이 나왔다(게임 서버의 {t:'update'} 또는 updater 의 확인): 연결을 끊고 "업데이트가 필요합니다" →
   * 확인하면 게임 종료. 다음에 켜면 자동으로 업데이트된다(절대 규칙, CLAUDE.md)
   */
  updateRequired(): void {
    if (this.outdated) return;
    this.outdated = true;
    this.kicked = true;
    this.conn.stop();
    showUpdateRequired();
  }

  /** 판 화면을 닫고 로비로 */
  endMatch(): void {
    this.match?.destroy();
    this.match = null;
    this.local?.stop();
    this.local = null;
    playBgm('lobby');
    this.lobby.show();
    this.lobby.render();
  }

  private setProfile(p: Profile): void {
    this.state.profile = repairProfile(p);
    storage.save(STORAGE_KEYS.profile, JSON.stringify(this.state.profile));
  }

  private onServer(m: ServerMsg, fromLocal: boolean): void {
    switch (m.t) {
      case 'welcome':
        storage.save(STORAGE_KEYS.token, m.token);
        this.setProfile(m.profile);
        // 판 도중 끊겼다 붙었는데 판이 돌아오지 않으면 그 사이 끝난 것
        if (this.match && !this.match.local) {
          if (this.resumeTimer) clearTimeout(this.resumeTimer);
          this.resumeTimer = setTimeout(() => {
            if (this.match && !this.match.local) { toast('연결이 끊긴 사이 판이 끝났습니다'); this.endMatch(); }
          }, 2500);
        }
        this.lobby.render();
        break;
      case 'profile':
        this.setProfile(m.profile);
        if (m.summoned) this.lobby.showSummon(m.summoned);
        else { if (m.note) toast(m.note); this.lobby.render(); }
        break;
      case 'error':
        if (m.message.includes('다른 기기')) {
          this.kicked = true;
          this.conn.stop();
          showModal('접속이 끊겼습니다', '다른 기기에서 같은 계정으로 접속했습니다.', [{ label: '다시 연결', primary: true, onClick: () => this.reconnect() }]);
        } else {
          this.match?.onError();
          toast(m.message);
        }
        break;
      case 'queue':
        this.state.queue = { mode: m.mode, waiting: m.waiting, need: m.need, seconds: m.seconds, at: Date.now() };
        this.lobby.render();
        break;
      case 'room':
        this.state.room = { code: m.code, host: m.host, mode: m.mode, board: m.board, members: m.members, me: m.me };
        this.lobby.render();
        break;
      case 'start':
        this.state.queue = null;
        this.state.room = null;
        if (this.resumeTimer) { clearTimeout(this.resumeTimer); this.resumeTimer = null; }
        if (this.match && this.match.id === m.matchId) { this.match.resume(m); break; }
        this.match?.destroy();
        this.lobby.hide();
        playBgm('board');
        this.match = new MatchView(this.matchRoot, this, m, fromLocal);
        break;
      case 'events':
        this.match?.onEvents(m);
        break;
      case 'seats':
        this.match?.onSeats(m.seats);
        break;
      case 'emote':
        this.match?.onEmote(m.seat, m.id);
        break;
      case 'result':
        if (!fromLocal) this.setProfile(m.profile);
        this.match?.onResult(m);
        break;
      case 'deleted':
        // 서버에서 지웠다: 기기의 열쇠와 프로필도 지우고, 바로 새 계정을 만들지 않게 연결을 멈춘다
        storage.remove(STORAGE_KEYS.token);
        storage.remove(STORAGE_KEYS.profile);
        this.state.profile = null;
        this.kicked = true;
        this.conn.stop();
        this.lobby.render();
        showModal('계정을 지웠습니다', '서버와 이 기기에서 내 정보를 모두 지웠습니다. 다시 접속하면 새 손님 계정으로 시작합니다.', [
          { label: '닫기', back: true },
          { label: '새로 시작', primary: true, onClick: () => this.reconnect() },
        ]);
        break;
      case 'update':
        this.updateRequired();
        break;
      case 'left':
        if (this.match) this.endMatch();
        else { this.state.room = null; this.state.queue = null; this.lobby.render(); }
        break;
      default:
        break;
    }
  }
}
