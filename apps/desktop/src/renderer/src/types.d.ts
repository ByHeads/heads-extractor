import type { ExtractorApi } from '../../preload/index.js';

declare global {
  interface Window {
    extractor: ExtractorApi;
  }
}

export {};
