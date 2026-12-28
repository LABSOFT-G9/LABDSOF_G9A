/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ADAPTERS?: string;
  readonly VITE_SITE_MODE?: string;
  readonly VITE_MOCK_LATENCY_MS?: string;
  readonly VITE_LOGIN_URI?: string;
  readonly VITE_LOGOUT_URI?: string;
  readonly VITE_DEV_SIGN_IN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
