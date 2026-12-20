import type { CompiledSpot } from '../../shared/types/spot-index.js';

function normalizeInlineText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * スポット詳細シートに独立した「スポット概要」を表示すべきか判定し、表示用テキストを返す。
 *
 * データ変換仕様上、単一作品スポットは description と appearances[0].scene が完全一致し、
 * 複数作品スポットも「【作品名】シーン概要」の連結文字列になるため、
 * 登場作品カード側と内容が重複する場合は null を返して二重表示を防ぐ。
 * 手動オーバーライド等で作品シーンとは独立した施設説明が記載されている場合のみ表示する。
 */
export function getStandaloneSpotDescription(
  spot: Pick<CompiledSpot, 'description' | 'appearances'>,
): string | null {
  const trimmed = spot.description.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const normalizedDesc = normalizeInlineText(trimmed);
  const normalizedScenes = new Set(
    spot.appearances
      .map((app) => (app.scene ? normalizeInlineText(app.scene) : ''))
      .filter((scene) => scene.length > 0),
  );

  // 単一・複数いずれでも、登場作品のシーン概要と同一文なら重複表示しない
  if (normalizedScenes.has(normalizedDesc)) {
    return null;
  }

  // 複数作品自動統合で生成された「【作品タイトル】シーン概要」の連結サマリーのみで構成される場合も重複表示しない
  if (spot.appearances.length > 1) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const allLinesCoveredByAppearances =
      lines.length > 0 &&
      lines.every((line) => {
        const match = /^【[^】]+】(.+)$/.exec(line);
        if (!match?.[1]) {
          return false;
        }
        return normalizedScenes.has(normalizeInlineText(match[1]));
      });
    if (allLinesCoveredByAppearances) {
      return null;
    }
  }

  return trimmed;
}
