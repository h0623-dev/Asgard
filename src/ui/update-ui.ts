/**
 * 자동 업데이트 화면(절대 규칙, CLAUDE.md). 판단과 받기는 platform/updater.ts.
 *  - 켤 때: 시작 화면 막대로 새 묶음 받기 → 바로 다시 켜짐 / 앱 자체가 낡았으면 스토어로
 *  - 실행 중: "업데이트가 필요합니다" → 확인 → 게임 종료(다음에 켜면 자동 업데이트)
 * 이 대화상자들은 닫을 수 없다(바깥 누르기 없음, 뒤로가기는 확인과 같음).
 */
import { applyBundle, openStore, quitForUpdate, type UpdatePlan } from '../platform/updater.ts';
import { showModal } from './modal.ts';
import type { TitleScreen } from './title-screen.ts';

const QUIT = { label: '확인', primary: true, back: true, keepOpen: true, onClick: () => void quitForUpdate() };

/** 실행 중에 새 버전이 나왔다 */
export function showUpdateRequired(): void {
  showModal('업데이트가 필요합니다',
    '새 버전이 나왔습니다. 확인을 누르면 게임이 종료됩니다. 다시 실행하면 자동으로 업데이트됩니다.',
    [QUIT], { top: true, cls: 'update-modal' });
}

/** 앱(APK) 자체를 스토어에서 새로 받아야 하는 버전 */
function showStoreRequired(): Promise<never> {
  showModal('업데이트가 필요합니다',
    '새 버전은 스토어에서 받아야 합니다. 확인을 누르면 스토어가 열리고 게임이 종료됩니다.',
    [{ ...QUIT, onClick: () => void openStore().then(quitForUpdate) }],
    { top: true, cls: 'update-modal' });
  return new Promise<never>(() => {});
}

/** 새 묶음을 받아 바꾼다. 성공하면 앱이 다시 켜지므로 돌아오지 않는다. 실패하면 다시 시도하거나 끝낸다 */
function updateBundle(title: TitleScreen, plan: Extract<UpdatePlan, { kind: 'bundle' }>): Promise<never> {
  return new Promise<never>(() => {
    const attempt = () => {
      title.showUpdate(null);
      applyBundle(plan, (r) => title.showUpdate(r)).catch(() => {
        showModal('업데이트하지 못했습니다',
          '새 버전을 받지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.',
          [{ label: '다시 시도', primary: true, onClick: attempt }, { ...QUIT, label: '끝내기', primary: false }],
          { top: true, cls: 'update-modal' });
      });
    };
    if (plan.failedBefore) {
      showModal('업데이트가 필요합니다',
        '지난번에 새 버전으로 바꾸지 못했습니다. 다시 받아 볼까요?',
        [{ label: '다시 받기', primary: true, onClick: attempt }, { ...QUIT, label: '끝내기', primary: false }],
        { top: true, cls: 'update-modal' });
    } else {
      attempt();
    }
  });
}

/**
 * 시작 화면에서 켤 때 확인한 결과대로 한다. 할 일이 없으면 바로 끝나고(게임 시작),
 * 업데이트하면 돌아오지 않는다(앱이 새 버전으로 다시 켜지거나 종료된다)
 */
export function runStartupUpdate(title: TitleScreen, plan: UpdatePlan): Promise<void> {
  if (plan.kind === 'store') return showStoreRequired();
  if (plan.kind === 'bundle') return updateBundle(title, plan);
  return Promise.resolve();
}
