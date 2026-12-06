import Phaser from 'phaser';
import '@fontsource/varela-round/latin-400.css';
import '@fontsource/nunito-sans/latin-400.css';
import '@fontsource/nunito-sans/latin-700.css';
import { Boot } from './scenes/Boot.ts';
import { Title } from './scenes/Title.ts';
import { WorldMap } from './scenes/WorldMap.ts';
import { Clinic } from './scenes/Clinic.ts';
import { Result } from './scenes/Result.ts';
import { t } from './i18n.ts';

document.title = t('DOC_TITLE');

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  transparent: false,
  backgroundColor: '#1b1b2f',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  input: { touch: true, activePointers: 2 },
  scene: [Boot, Title, WorldMap, Clinic, Result],
});

if (location.search.includes('debug')) window.__game = game;
