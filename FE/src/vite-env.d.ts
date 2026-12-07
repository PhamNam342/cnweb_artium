/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** 'true' => dùng dữ liệu giả cho social (bình luận...), không cần social service. */
  readonly VITE_SOCIAL_MOCK?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
