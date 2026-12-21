import { getSprite, resolveAssetUrl, type AssetManifest, type MercId } from '../assets/manifest';
import { createButton, createElement } from './domKit';
import { buildSquadDraft, MERC_ROSTER, SQUAD_SIZE, type MercProfile, type SquadDraft } from './roster';
import { SILENT_SOUND_ENGINE, type SoundEngine } from './sound';

export type HireStatus = 'available' | 'hired' | 'rival';

export interface StatBar {
  label: 'AP' | 'DRY' | 'RNG' | 'ACC' | 'DMG';
  valueText: string;
  percent: number;
}

export interface HireScreenOptions {
  manifest: AssetManifest;
  baseUrl: string;
  sound?: SoundEngine;
  extraHeaderActions?: readonly Node[];
  onDeploy: (draft: SquadDraft) => void;
  onBack: () => void;
}

interface HireCard {
  element: HTMLButtonElement;
  update: (status: HireStatus) => void;
}

const PORTRAIT_DISPLAY_SIZE = 128;
const MAX_ACCURACY = 100;
const UNHIRED_COUNT = MERC_ROSTER.length - SQUAD_SIZE;

export const HIRE_SUBTITLE = `공용 ${MERC_ROSTER.length}인 풀에서 ${SQUAD_SIZE}명 고용 · 미고용 ${UNHIRED_COUNT}명 중 ${SQUAD_SIZE}명 랜덤 라이벌`;

export const STATUS_LABELS: Readonly<Record<HireStatus, string>> = {
  available: 'AVAILABLE',
  hired: 'HIRED (YOUR SQUAD)',
  rival: 'RIVAL POOL',
};

export function isSquadComplete(selectedIds: readonly MercId[]): boolean {
  return new Set(selectedIds).size === SQUAD_SIZE && selectedIds.length === SQUAD_SIZE;
}

export function toggleHire(selectedIds: readonly MercId[], mercId: MercId): readonly MercId[] {
  if (selectedIds.includes(mercId)) {
    return selectedIds.filter((id) => id !== mercId);
  }
  return selectedIds.length >= SQUAD_SIZE ? selectedIds : [...selectedIds, mercId];
}

export function getHireStatus(selectedIds: readonly MercId[], mercId: MercId): HireStatus {
  if (selectedIds.includes(mercId)) {
    return 'hired';
  }
  return isSquadComplete(selectedIds) ? 'rival' : 'available';
}

export function formatDeployLabel(selectedCount: number): string {
  return `[ DEPLOY SQUAD (${selectedCount}/${SQUAD_SIZE}) ]`;
}

export function describeSelection(selectedIds: readonly MercId[]): string {
  const remaining = SQUAD_SIZE - selectedIds.length;
  return remaining > 0
    ? `용병 ${remaining}명을 더 고용하세요.`
    : `편성 완료. 남은 ${UNHIRED_COUNT}명 중 ${SQUAD_SIZE}명이 무작위로 라이벌 출전합니다. 교체하려면 고용한 용병을 다시 누르세요.`;
}

function rosterMaximum(readStat: (profile: MercProfile) => number): number {
  return Math.max(...MERC_ROSTER.map(readStat));
}

function toPercent(value: number, maximum: number): number {
  return Math.round((value / maximum) * 100);
}

export function buildStatBars(profile: Readonly<MercProfile>): StatBar[] {
  return [
    {
      label: 'AP',
      valueText: String(profile.maxAp),
      percent: toPercent(profile.maxAp, rosterMaximum((merc) => merc.maxAp)),
    },
    {
      label: 'DRY',
      valueText: String(profile.maxDryness),
      percent: toPercent(profile.maxDryness, rosterMaximum((merc) => merc.maxDryness)),
    },
    {
      label: 'RNG',
      valueText: String(profile.maxRange),
      percent: toPercent(profile.maxRange, rosterMaximum((merc) => merc.maxRange)),
    },
    { label: 'ACC', valueText: `${profile.baseAcc}%`, percent: toPercent(profile.baseAcc, MAX_ACCURACY) },
    {
      label: 'DMG',
      valueText: String(profile.damage),
      percent: toPercent(profile.damage, rosterMaximum((merc) => merc.damage)),
    },
  ];
}

export function createPortrait(
  manifest: AssetManifest,
  baseUrl: string,
  profile: Readonly<MercProfile>,
  displaySize: number,
): HTMLImageElement {
  const portrait = createElement('img', { className: 'portrait' });
  portrait.src = resolveAssetUrl(baseUrl, getSprite(manifest, profile.portraitSlotId).src);
  portrait.alt = `${profile.callsign} 초상화`;
  portrait.width = displaySize;
  portrait.height = displaySize;
  portrait.draggable = false;
  return portrait;
}

function createStatRow(stat: StatBar): HTMLElement {
  const fill = createElement('span', { className: 'stat-fill' });
  fill.style.width = `${stat.percent}%`;
  return createElement('span', { className: 'stat-row' }, [
    createElement('span', { className: 'stat-label', text: stat.label }),
    createElement('span', { className: 'stat-track' }, [fill]),
    createElement('span', { className: 'stat-value', text: stat.valueText }),
  ]);
}

function createHireCard(
  profile: Readonly<MercProfile>,
  options: HireScreenOptions,
  onToggle: (mercId: MercId) => void,
): HireCard {
  const badge = createElement('span', { className: 'status-badge' });
  const element = createButton('merc-card bevel', '', () => onToggle(profile.id));
  element.dataset.mercId = profile.id;
  element.append(
    createElement('span', { className: 'card-header' }, [
      createElement('span', { className: 'callsign', text: profile.callsign }),
      badge,
    ]),
    createElement('span', { className: 'card-body' }, [
      createElement('span', { className: 'portrait-frame' }, [
        createPortrait(options.manifest, options.baseUrl, profile, PORTRAIT_DISPLAY_SIZE),
      ]),
      createElement('span', { className: 'card-dossier' }, [
        createElement('span', { className: 'merc-role', text: profile.role }),
        createElement('span', { className: 'merc-weapon', text: profile.weaponName }),
        createElement('span', { className: 'merc-tagline', text: `“${profile.tagline}”` }),
      ]),
      createElement('span', { className: 'card-stats' }, buildStatBars(profile).map(createStatRow)),
    ]),
  );
  return {
    element,
    update: (status) => {
      element.dataset.status = status;
      element.disabled = status === 'rival';
      element.setAttribute('aria-pressed', String(status === 'hired'));
      badge.textContent = STATUS_LABELS[status];
    },
  };
}

export function createHireScreen(options: HireScreenOptions): HTMLElement {
  const sound = options.sound ?? SILENT_SOUND_ENGINE;
  let selectedIds: readonly MercId[] = [];

  const guidance = createElement('p', { className: 'hire-guidance' });
  guidance.setAttribute('role', 'status');
  const deployButton = createButton('command-button command-primary', '', () => {
    if (isSquadComplete(selectedIds)) {
      sound.play('uiDeploy');
      options.onDeploy(buildSquadDraft(selectedIds));
    }
  });

  const cards = MERC_ROSTER.map((profile) => ({
    mercId: profile.id,
    card: createHireCard(profile, options, (mercId) => {
      const wasSelected = selectedIds.includes(mercId);
      const next = toggleHire(selectedIds, mercId);
      if (next !== selectedIds) {
        sound.play(wasSelected ? 'uiRelease' : 'uiHire');
        selectedIds = next;
        refresh();
      }
    }),
  }));

  function refresh(): void {
    for (const { mercId, card } of cards) {
      card.update(getHireStatus(selectedIds, mercId));
    }
    guidance.textContent = describeSelection(selectedIds);
    deployButton.textContent = formatDeployLabel(selectedIds.length);
    deployButton.disabled = !isSquadComplete(selectedIds);
  }

  refresh();

  return createElement('main', { className: 'screen hire-screen' }, [
    createElement('header', { className: 'terminal-bar bevel' }, [
      createElement('h1', { className: 'terminal-title', text: 'A.I.M. 용병 고용 터미널' }),
      createElement('p', { className: 'hire-subtitle', text: HIRE_SUBTITLE }),
      createElement('div', { className: 'battle-actions' }, [
        ...(options.extraHeaderActions ?? []),
        createButton('command-button', '[ TITLE ]', () => {
          sound.play('uiClick');
          options.onBack();
        }),
      ]),
    ]),
    createElement(
      'section',
      { className: 'merc-grid' },
      cards.map(({ card }) => card.element),
    ),
    createElement('footer', { className: 'terminal-bar bevel' }, [guidance, deployButton]),
  ]);
}
