import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadLocalEnvFile, parseEnvFileContent } from '../../scripts/lib/load-local-env.js';

describe('load-local-env', () => {
  it('コメント・空行・export接頭辞・クォートを適切に解析できる', () => {
    const parsed = parseEnvFileContent(`
      # コメント行
      TAVILY_API_KEY=tvly-abc123
      export FIRECRAWL_API_KEY="fc-xyz789"
      YOUTUBE_API_KEY='AIza-test'
      EMPTY_KEY=
    `);
    expect(parsed).toEqual({
      TAVILY_API_KEY: 'tvly-abc123',
      FIRECRAWL_API_KEY: 'fc-xyz789',
      YOUTUBE_API_KEY: 'AIza-test',
      EMPTY_KEY: '',
    });
  });

  it('既存の環境変数を上書きせず未設定のキーのみ .env.local から読み込む', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'yuis-map-env-'));
    try {
      const envPath = path.join(tmpDir, '.env.local');
      await writeFile(
        envPath,
        'TAVILY_API_KEY=from-file\nFIRECRAWL_API_KEY=from-file-fc\nEMPTY_KEY=\n',
        'utf-8',
      );
      const envObj: NodeJS.ProcessEnv = { TAVILY_API_KEY: 'from-ci-secret' };
      const loaded = await loadLocalEnvFile(envPath, envObj);
      expect(loaded).toBe(1);
      expect(envObj.TAVILY_API_KEY).toBe('from-ci-secret');
      expect(envObj.FIRECRAWL_API_KEY).toBe('from-file-fc');
      expect(envObj.EMPTY_KEY).toBeUndefined();
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('存在しないファイルでもエラーにならず0を返す', async () => {
    const loaded = await loadLocalEnvFile('/non-existent-path/.env.local', {});
    expect(loaded).toBe(0);
  });
});
