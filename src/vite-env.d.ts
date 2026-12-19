/// <reference types="vite/client" />

/**
 * ビルド時に vite.config.ts から注入される spots-index.json のコンテンツハッシュ。
 * モバイル Safari 等の強い HTTP キャッシュを確実に回避するキャッシュバスティングに用いる。
 */
declare const __SPOT_INDEX_HASH__: string;
