import Phaser from 'phaser';
import { restReady, whenRestReady } from './assets/loader.ts';
import { t } from './i18n.ts';

export type LoadingDest = 'Clinic' | 'WorldMap' | 'Result' | string;

/**
 * Player-facing loading copy. Clinic uses Daily's keys; World Map and Result
 * show only the progress bar (no text, and the clinic line is never reused).
 */
export function loadingPresentation(dest: LoadingDest): { text: string; aria: string } {
  if (dest === 'Clinic') return { text: t('LOADING_CLINIC'), aria: t('A11Y_LOADING') };
  return { text: '', aria: '' };
}

let overlay: Phaser.GameObjects.Container | null = null;

export function showLoading(scene: Phaser.Scene, dest: LoadingDest = 'Clinic'): void {
  if (overlay && overlay.scene) return;
  const { width, height } = scene.scale;
  const root = scene.add.container(0, 0).setDepth(4000).setScrollFactor(0);
  const dim = scene.add.rectangle(width / 2, height / 2, width, height, 0x20223c, 0.72);
  const barW = Math.min(280, width * 0.7);
  const frame = scene.add.rectangle(width / 2, height / 2 + 18, barW, 14).setStrokeStyle(2, 0xf6efdc);
  const bar = scene.add.rectangle(width / 2 - barW / 2, height / 2 + 18, 8, 14, 0x45a999).setOrigin(0, 0.5);
  const copy = loadingPresentation(dest);
  const parts: Phaser.GameObjects.GameObject[] = [dim, frame, bar];
  if (copy.text) {
    const label = scene.add.text(width / 2, height / 2 - 22, copy.text, {
      fontFamily: '"Nunito Sans", system-ui, sans-serif',
      fontSize: '20px',
      color: '#F6EFDC',
    }).setOrigin(0.5);
    parts.push(label);
  }
  root.add(parts);
  const onProg = (p: number) => { bar.width = Math.max(8, barW * p); };
  scene.load.on('progress', onProg);
  root.once(Phaser.GameObjects.Events.DESTROY, () => scene.load.off('progress', onProg));
  overlay = root;
  if (copy.aria) {
    const aria = document.getElementById('aria');
    if (aria) aria.textContent = copy.aria;
  }
}

export function hideLoading(): void {
  overlay?.destroy();
  overlay = null;
}

/** Run `go` once map/clinic assets are ready. Shows progress if they are still loading. */
export function whenPlayable(scene: Phaser.Scene, go: () => void, dest: LoadingDest = 'Clinic'): void {
  if (restReady()) {
    go();
    return;
  }
  showLoading(scene, dest);
  void whenRestReady().then(() => {
    hideLoading();
    go();
  });
}

if (typeof window !== 'undefined' && new URLSearchParams(location.search).has('debug')) {
  const w = window as Window & { __showLoading?: typeof showLoading; __hideLoading?: typeof hideLoading };
  w.__showLoading = showLoading;
  w.__hideLoading = hideLoading;
}
