import type { CompiledSpot } from '../../shared/types/spot-index.js';

/** スポット詳細のディープリンクに使う URL クエリパラメータ名 */
export const SPOT_QUERY_PARAM = 'spot';

export interface SpotSharePayload {
  readonly title: string;
  readonly text: string;
}

export type ShareSpotResult = 'shared' | 'copied' | 'cancelled' | 'failed';

export interface ShareSpotDependencies {
  readonly share?: ((data: ShareData) => Promise<void>) | undefined;
  readonly writeClipboard?: ((text: string) => Promise<void>) | undefined;
  readonly fallbackCopy?: ((text: string) => boolean) | undefined;
}

/**
 * 現在のアプリ URL（GitHub Pages のサブパス /yuis-map/ 等）を維持したまま、
 * 指定スポットを直接開くための共有用 URL を生成する。
 * 既存の不要なクエリやハッシュは除去し、相手に送る URL を簡潔に保つ。
 */
export function buildSpotShareUrl(spotId: string, currentHref: string): string {
  const url = new URL(currentHref);
  url.search = '';
  url.hash = '';
  url.searchParams.set(SPOT_QUERY_PARAM, spotId);
  return url.toString();
}

/**
 * URL の検索文字列（window.location.search）から共有対象のスポット ID を読み取る。
 * 未指定または空白のみのときは null を返す。
 */
export function readSpotIdFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const raw = params.get(SPOT_QUERY_PARAM)?.trim();
  return raw ? raw : null;
}

/**
 * ブラウザアドレスバー同期用に、他クエリパラメータを維持したまま spot パラメータだけを更新した URL を返す。
 * spotId が null の場合は spot パラメータを除去する。
 */
export function buildUrlWithSpotParam(currentHref: string, spotId: string | null): string {
  const url = new URL(currentHref);
  if (spotId) {
    url.searchParams.set(SPOT_QUERY_PARAM, spotId);
  } else {
    url.searchParams.delete(SPOT_QUERY_PARAM);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * OS 共有シート（Web Share API）へ渡すタイトルと本文を組み立てる。
 * iOS Safari では text と url を同時に渡して「コピー」を選ぶと url が欠落し
 * text のみ保存される既知の挙動があるため、url プロパティは分けず text に改行付きで含める。
 * これにより、コピー時も LINE / メッセージ等の共有先でも説明文と URL の両方が確実に渡る。
 */
export function buildSpotSharePayload(spot: CompiledSpot, shareUrl: string): SpotSharePayload {
  const firstWorkTitle = spot.appearances[0]?.workTitle;
  const title = `${spot.name} | Yui's Map`;
  const description = firstWorkTitle
    ? `${spot.name}（${firstWorkTitle}）- Yui's Map 聖地巡礼マップ`
    : `${spot.name} - Yui's Map 聖地巡礼マップ`;
  return { title, text: `${description}\n${shareUrl}` };
}

/**
 * Clipboard API が使えない環境向けに一時的な textarea 経由でコピーを試みる。
 */
function copyTextViaExecCommand(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

/**
 * スポットの共有を実行する。
 * スマホ等 Web Share API 対応環境では OS 標準の共有メニューを開き、
 * PC 等非対応環境（または非キャンセル失敗時）は共有 URL をクリップボードへコピーする。
 */
export async function shareSpot(
  spot: CompiledSpot,
  currentHref: string,
  deps?: ShareSpotDependencies,
): Promise<ShareSpotResult> {
  const shareUrl = buildSpotShareUrl(spot.id, currentHref);
  const payload = buildSpotSharePayload(spot, shareUrl);

  const shareFn =
    deps && 'share' in deps
      ? deps.share
      : typeof navigator !== 'undefined' && typeof navigator.share === 'function'
        ? (data: ShareData) => navigator.share(data)
        : undefined;

  if (shareFn) {
    try {
      await shareFn(payload);
      return 'shared';
    } catch (error: unknown) {
      // ユーザーが共有シートを自分で閉じた場合はエラー扱いにせず静かに終了する
      if (isAbortError(error)) {
        return 'cancelled';
      }
      // 共有 API が環境制約で失敗した場合はクリップボードコピーへフォールバックする
    }
  }

  const writeClipboardFn =
    deps && 'writeClipboard' in deps
      ? deps.writeClipboard
      : typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function'
        ? (text: string) => navigator.clipboard.writeText(text)
        : undefined;

  if (writeClipboardFn) {
    try {
      await writeClipboardFn(shareUrl);
      return 'copied';
    } catch {
      // 権限エラー等で失敗した場合は execCommand フォールバックを試みる
    }
  }

  const fallbackCopyFn = deps?.fallbackCopy ?? copyTextViaExecCommand;
  return fallbackCopyFn(shareUrl) ? 'copied' : 'failed';
}
