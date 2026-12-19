import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * public/generated/spots-index.json の内容から SHA-256 先頭 12 文字を算出する。
 * iPhone Safari 等が固定 URL の JSON を強くキャッシュして古いスポットデータを表示し続ける問題を防ぐ。
 */
function computeSpotIndexHash(): string {
  const indexPath = path.resolve(process.cwd(), 'public/generated/spots-index.json');
  if (!existsSync(indexPath)) {
    return String(Date.now());
  }
  const content = readFileSync(indexPath);
  return createHash('sha256').update(content).digest('hex').slice(0, 12);
}

/**
 * Vite ビルド設定。
 * GitHub Pages のサブパス公開（例: /yuis-map/）とローカル開発（/）の両方を
 * 環境変数 VITE_BASE_PATH で安全に切り替えられるようにする。
 */
export default defineConfig(() => {
  // dev / preview / GitHub Pages すべてでパス挙動を一致させ、サブパス起因の404を防ぐ
  const base = process.env.VITE_BASE_PATH ?? '/yuis-map/';
  const spotIndexHash = computeSpotIndexHash();

  return {
    base,
    define: {
      __SPOT_INDEX_HASH__: JSON.stringify(spotIndexHash),
    },
    plugins: [react()],
    build: {
      // 地図エンジン（MapLibre）や UI ライブラリを適切に分割してスマホ初回表示を高速化する
      rolldownOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('maplibre-gl') || id.includes('react-map-gl')) {
              return 'maplibre';
            }
            if (id.includes('@mui') || id.includes('@emotion')) {
              return 'mui';
            }
            if (id.includes('node_modules')) {
              return 'vendor';
            }
            return undefined;
          },
        },
      },
    },
  };
});
