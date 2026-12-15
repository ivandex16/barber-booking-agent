/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USE_MOCKS?: string;
  readonly VITE_THEME?: string;
  readonly VITE_WHATSAPP_NUMBER?: string;
  readonly VITE_DEMO_CHAT_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
