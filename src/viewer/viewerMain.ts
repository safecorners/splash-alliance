import './viewer.css';
import { createAnimInspector } from './animInspector';
import { createCompareInspector } from './compareInspector';
import { createPropInspector } from './propInspector';
import { createTileInspector } from './tileInspector';
import { buttonControl, element, loadViewerData, type Inspector, type ViewerData } from './viewerKit';

export interface InspectorTab {
  id: string;
  label: string;
  create: (data: ViewerData) => Inspector;
}

export const INSPECTOR_TABS: InspectorTab[] = [
  { id: 'anim', label: '용병 애니메이션', create: createAnimInspector },
  { id: 'tiles', label: '타일 이음새', create: createTileInspector },
  { id: 'props', label: '프롭 Y-정렬', create: createPropInspector },
  { id: 'compare', label: 'NB3 vs GPT 비교', create: createCompareInspector },
];

function mountTabs(container: HTMLElement, data: ViewerData, tabs: InspectorTab[]): void {
  const inspectors = new Map<string, Inspector>();
  const panel = element('div', { class: 'panel' });
  const tabBar = element('nav', { class: 'tabs' });
  let activeId = '';

  const activate = (tabId: string) => {
    if (tabId === activeId) {
      return;
    }
    inspectors.get(activeId)?.deactivate();
    let inspector = inspectors.get(tabId);
    const tab = tabs.find((candidate) => candidate.id === tabId);
    if (!inspector && tab) {
      inspector = tab.create(data);
      inspectors.set(tabId, inspector);
    }
    if (!inspector) {
      return;
    }
    panel.replaceChildren(inspector.root);
    inspector.activate();
    activeId = tabId;
    for (const button of tabBar.querySelectorAll('button')) {
      button.classList.toggle('active', button.dataset.tab === tabId);
    }
    window.location.hash = tabId;
  };

  for (const tab of tabs) {
    const button = buttonControl(tab.label, () => activate(tab.id));
    button.dataset.tab = tab.id;
    tabBar.append(button);
  }
  container.append(tabBar, panel);
  const requested = window.location.hash.replace('#', '');
  activate(tabs.some((tab) => tab.id === requested) ? requested : (tabs[0]?.id ?? ''));
}

async function bootViewer(): Promise<void> {
  const container = document.querySelector<HTMLElement>('#viewer');
  if (!container) {
    return;
  }
  try {
    const data = await loadViewerData(import.meta.env.BASE_URL);
    const candidateSlots = Object.keys(data.candidates.slots).length;
    container.append(
      element('p', { class: 'summary' }, [
        `매니페스트 슬롯 ${Object.keys(data.manifest.sprites).length}개 · 후보 슬롯 ${candidateSlots}개 (npm run assets:process로 갱신)`,
      ]),
    );
    mountTabs(container, data, INSPECTOR_TABS);
    container.dataset.ready = 'true';
  } catch (error) {
    container.append(element('p', { class: 'error' }, [`뷰어 초기화 실패: ${String(error)}`]));
    throw error;
  }
}

void bootViewer();
