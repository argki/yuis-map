/**
 * CLI 引数の数値検証やリスト展開など、再利用可能スクリプト間で共有する補助関数群。
 */

/**
 * 文字列を正の整数として検証し、必要に応じて最小値制約を適用する。
 * サーバー負荷防止のための待機ミリ秒下限チェックなどに使用する。
 */
export function parsePositiveIntOption(
  rawValue: string | undefined,
  optionName: string,
  defaultValue: number,
  minValue = 1,
): number {
  if (rawValue === undefined) {
    return defaultValue;
  }
  if (!/^\d+$/.test(rawValue.trim())) {
    throw new Error(`オプション ${optionName} には整数を指定してください（指定値: ${rawValue}）`);
  }
  const parsed = Number.parseInt(rawValue.trim(), 10);
  if (parsed < minValue) {
    throw new Error(
      `オプション ${optionName} は ${minValue} 以上を指定してください（指定値: ${parsed}）`,
    );
  }
  return parsed;
}

/**
 * カンマ区切りまたは複数回指定された文字列オプションを重複なしの配列へ正規化する。
 */
export function parseStringListOption(rawValues: readonly string[] | undefined): string[] {
  if (!rawValues || rawValues.length === 0) {
    return [];
  }
  const result = new Set<string>();
  for (const raw of rawValues) {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        result.add(trimmed);
      }
    }
  }
  return Array.from(result);
}

/**
 * 指定ミリ秒だけ非同期に待機する（サーバー負荷配慮のインターバル用）。
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
