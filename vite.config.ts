import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Vite ビルド設定。
 * GitHub Pages のサブパス公開（例: /yuis-map/）とローカル開発（/）の両方を
 * 環境変数 VITE_BASE_PATH で安全に切り替えられるようにする。
 */
export default defineConfig(() => {
  // dev / preview / GitHub Pages すべてでパス挙動を一致させ、サブパス起因の404を防ぐ
  const base = process.env.VITE_BASE_PATH ?? '/yuis-map/';

  return {
    base,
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
