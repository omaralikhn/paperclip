/// <reference types="vite/client" />

declare const __PAPERCLIP_BUILD_COMMIT__: string | null;

interface Window {
  /** URL prefix the server serves the board under, set by the served index.html when PAPERCLIP_BASE_PATH is set. */
  __PAPERCLIP_BASE_PATH__?: string;
}
