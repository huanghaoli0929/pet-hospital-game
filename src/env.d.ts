declare const __BUILD_MODE__: 'static' | 'single' | 'dev';

interface Window {
  __game?: unknown;
}

declare module '*.css';
