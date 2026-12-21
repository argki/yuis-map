import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * `.env` / `.env.local` 形式のテキストをキーと値のペアへ解析する純粋関数。
 * 空行・コメント行（#）を無視し、任意の `export ` 接頭辞および前後クォートを取り除く。
 */
export function parseEnvFileContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = withoutExport.slice(0, eqIndex).trim();
    let value = withoutExport.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    if (key.length > 0) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * ローカル開発用の `.env.local` を読み込み、未設定の環境変数のみ `targetEnv` へ反映する。
 * GitHub Actions Secrets やシェルから明示指定された既存の非空環境変数は絶対に上書きしない。
 * `.env.local` が存在しない環境（CI 等）ではエラーにせず静かにスキップする。
 */
export async function loadLocalEnvFile(
  filePath: string = path.resolve(process.cwd(), '.env.local'),
  targetEnv: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  let content: string;
  try {
    content = await readFile(filePath, 'utf-8');
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return 0;
    }
    throw error;
  }

  const parsed = parseEnvFileContent(content);
  let loadedCount = 0;
  for (const [key, value] of Object.entries(parsed)) {
    const current = targetEnv[key];
    if ((current === undefined || current.trim().length === 0) && value.length > 0) {
      targetEnv[key] = value;
      loadedCount += 1;
    }
  }
  return loadedCount;
}
