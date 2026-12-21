/**
 * スポット出典 URL の死活・閉業兆候判定、およびホットペッパーグルメ API 照合結果の
 * GitHub Issue レポート整形を担う純粋関数群。
 */

export type UrlHealthSeverity = 'ok' | 'broken' | 'closure-signal' | 'warning';

export interface UrlCheckFinding {
  readonly url: string;
  readonly severity: UrlHealthSeverity;
  readonly httpStatus: number | null;
  readonly pageTitle: string | null;
  readonly reason: string;
  readonly matchedKeyword: string | null;
  readonly spotIds: readonly string[];
  readonly spotNames: readonly string[];
}

export interface HotpepperDiffFinding {
  readonly spotId: string;
  readonly spotName: string;
  readonly kind: 'missing-hours-candidate' | 'hours-diff-candidate' | 'unlisted-warning';
  readonly currentDisplayText: string | null;
  readonly hotpepperShopName: string | null;
  readonly hotpepperOpen: string | null;
  readonly hotpepperClose: string | null;
  readonly hotpepperUrl: string | null;
  readonly note: string;
}

export interface HealthCheckReport {
  readonly generatedAt: string;
  readonly checkedUrlCount: number;
  readonly checkedSpotCount: number;
  readonly brokenUrls: readonly UrlCheckFinding[];
  readonly closureSignals: readonly UrlCheckFinding[];
  readonly warningUrls: readonly UrlCheckFinding[];
  readonly hotpepperEnabled: boolean;
  readonly hotpepperCheckedCount: number;
  readonly hotpepperFindings: readonly HotpepperDiffFinding[];
}

/**
 * ページタイトルまたは本文冒頭に現れた場合に閉業・移転・営業終了の兆候とみなすパターン。
 * 誤検知（ニュース記事や「閉店時間のご案内」等）を抑えるため、明確な終了告知表現に絞る。
 */
const CLOSURE_TITLE_PATTERNS: readonly { readonly label: string; readonly regex: RegExp }[] = [
  { label: '閉店のお知らせ', regex: /閉店(?:いたしました|しました|のお知らせ|のご案内|済み)/ },
  { label: '閉業のお知らせ', regex: /閉業(?:いたしました|しました|のお知らせ|済み)/ },
  { label: '営業終了', regex: /(?:営業|サービス|運営)を?終了(?:いたしました|しました|のお知らせ)/ },
  { label: '閉館のお知らせ', regex: /閉館(?:いたしました|しました|のお知らせ|済み)/ },
  { label: '移転のお知らせ', regex: /移転(?:いたしました|しました|のお知らせ)/ },
];

const SOFT_404_TITLE_PATTERNS: readonly RegExp[] = [
  /\b404\b/i,
  /page\s+not\s+found/i,
  /お探しのページ(?:は|が)見つかりません/,
  /ページが見つかりません/,
];

/**
 * HTML 文字列から <title> テキストを安全に抽出する。
 */
export function extractHtmlTitle(html: string): string | null {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) {
    return null;
  }
  const cleaned = match[1].replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 140) : null;
}

/**
 * HTML からタグ・スクリプト・スタイルを除去した先頭テキストを抜粋する（閉業兆候の本文検査用）。
 */
export function extractVisibleTextExcerpt(html: string, maxLength = 2400): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * HTTP ステータス・エラー・HTML 内容からリンク切れおよび閉業兆候を分類する。
 */
export function classifyUrlCheckResult(params: {
  readonly url: string;
  readonly httpStatus: number | null;
  readonly html: string | null;
  readonly errorMessage: string | null;
  readonly spotIds: readonly string[];
  readonly spotNames: readonly string[];
  readonly checkClosureSignals: boolean;
}): UrlCheckFinding {
  const { url, httpStatus, html, errorMessage, spotIds, spotNames, checkClosureSignals } = params;

  if (errorMessage !== null || httpStatus === null) {
    const rawReason = errorMessage ?? '応答なし';
    // タイムアウトや fetch failed は海外クラウド IP 遮断（Geo-block/WAF）や一時的な接続断で多発するため警告へ分離する
    const isLikelyTransientOrBlocked = /timeout|abort|fetch failed|econnreset|etimedout/i.test(
      rawReason,
    );
    return {
      url,
      severity: isLikelyTransientOrBlocked ? 'warning' : 'broken',
      httpStatus: null,
      pageTitle: null,
      reason: isLikelyTransientOrBlocked
        ? `接続失敗（海外IP遮断または一時エラーの可能性・要目視確認）: ${rawReason}`
        : `接続失敗: ${rawReason}`,
      matchedKeyword: null,
      spotIds,
      spotNames,
    };
  }

  if (httpStatus === 404 || httpStatus === 410) {
    return {
      url,
      severity: 'broken',
      httpStatus,
      pageTitle: html ? extractHtmlTitle(html) : null,
      reason: `HTTP ${httpStatus}（ページ消失・削除）`,
      matchedKeyword: null,
      spotIds,
      spotNames,
    };
  }

  // 403 / 405 / 406 / 429 / 5xx はボット対策・ヘッダ拒否・一時障害の可能性があるため確定リンク切れと分けて警告扱いとする
  if (
    httpStatus === 403 ||
    httpStatus === 405 ||
    httpStatus === 406 ||
    httpStatus === 429 ||
    httpStatus >= 500
  ) {
    const isBotOrHeaderBlock =
      httpStatus === 403 || httpStatus === 405 || httpStatus === 406 || httpStatus === 429;
    return {
      url,
      severity: 'warning',
      httpStatus,
      pageTitle: html ? extractHtmlTitle(html) : null,
      reason: isBotOrHeaderBlock
        ? `HTTP ${httpStatus}（ボット制御またはレート制限の可能性・要目視確認）`
        : `HTTP ${httpStatus}（サーバーエラー・一時障害の可能性）`,
      matchedKeyword: null,
      spotIds,
      spotNames,
    };
  }

  if (httpStatus >= 400) {
    return {
      url,
      severity: 'broken',
      httpStatus,
      pageTitle: html ? extractHtmlTitle(html) : null,
      reason: `HTTP ${httpStatus}`,
      matchedKeyword: null,
      spotIds,
      spotNames,
    };
  }

  const title = html ? extractHtmlTitle(html) : null;
  if (title && SOFT_404_TITLE_PATTERNS.some((p) => p.test(title))) {
    return {
      url,
      severity: 'broken',
      httpStatus,
      pageTitle: title,
      reason: 'ソフト 404（ページが見つかりません等のタイトル検出）',
      matchedKeyword: title,
      spotIds,
      spotNames,
    };
  }

  if (checkClosureSignals && html) {
    const targetText = `${title ?? ''} ${extractVisibleTextExcerpt(html, 1800)}`;
    for (const pattern of CLOSURE_TITLE_PATTERNS) {
      if (pattern.regex.test(targetText)) {
        return {
          url,
          severity: 'closure-signal',
          httpStatus,
          pageTitle: title,
          reason: `閉業・移転兆候キーワード検出（${pattern.label}）`,
          matchedKeyword: pattern.label,
          spotIds,
          spotNames,
        };
      }
    }
  }

  return {
    url,
    severity: 'ok',
    httpStatus,
    pageTitle: title,
    reason: '正常',
    matchedKeyword: null,
    spotIds,
    spotNames,
  };
}

/**
 * 営業時間の時刻表記を大まかに比較し、大きな変更がありそうか判定する。
 * 厳密な書式差（"11:00〜21:00" vs "11:00～21:00"）による誤報を防ぐため、HH:MM トークンの集合で比較する。
 */
export function extractHourTokens(text: string): string[] {
  const matches = text.match(/\b\d{1,2}:\d{2}\b/g) ?? [];
  const normalized = new Set(
    matches.map((m) => {
      const [h, min] = m.split(':');
      return `${String(Number.parseInt(h ?? '0', 10)).padStart(2, '0')}:${min}`;
    }),
  );
  return Array.from(normalized).sort();
}

export function hasSignificantHoursDifference(
  currentDisplayText: string,
  hotpepperOpenText: string,
): boolean {
  const currentTokens = extractHourTokens(currentDisplayText);
  const nextTokens = extractHourTokens(hotpepperOpenText);
  if (currentTokens.length === 0 || nextTokens.length === 0) {
    return false;
  }
  const currentSet = new Set(currentTokens);
  // ホットペッパー側の開始・終了時刻のうち既存に含まれない時刻がある場合に差分候補とする
  return nextTokens.some((token) => !currentSet.has(token));
}

const HOTPEPPER_CREDIT_MARKDOWN =
  'Powered by [ホットペッパーグルメ Webサービス](https://webservice.recruit.co.jp/)';

/**
 * GitHub Issue 投稿用の日本語 Markdown レポートを生成する。
 * 規約遵守のため、ホットペッパー API 利用時は差分候補の有無にかかわらず公式指定のリンク付きクレジットを必ず記載し、
 * API 応答値はリポジトリ YAML へ永続保存しない方針を明記する。
 */
export function buildHealthReportMarkdown(report: HealthCheckReport): string {
  const totalIssues =
    report.brokenUrls.length + report.closureSignals.length + report.hotpepperFindings.length;
  const lines: string[] = [
    '# スポット情報 定期ヘルスチェックレポート',
    '',
    `- 実行日時: \`${report.generatedAt}\``,
    `- 検査対象 URL 数: **${report.checkedUrlCount} 件**（関連スポット数: ${report.checkedSpotCount} 件）`,
    `- リンク切れ確定: **${report.brokenUrls.length} 件**`,
    `- 閉業・移転兆候: **${report.closureSignals.length} 件**`,
    `- 接続警告（ボット制御・タイムアウト・一時エラー等）: **${report.warningUrls.length} 件**`,
    `- ホットペッパーグルメ API 照合: ${
      report.hotpepperEnabled
        ? `有効（検査 ${report.hotpepperCheckedCount} 件 / 要確認候補 ${report.hotpepperFindings.length} 件）`
        : '未設定のためスキップ（`HOTPEPPER_API_KEY` を GitHub Secrets へ登録すると有効化）'
    }`,
    '',
  ];

  if (totalIssues === 0 && report.warningUrls.length === 0) {
    lines.push('すべての検査項目で異常は検出されませんでした。');
    if (report.hotpepperEnabled) {
      lines.push('', '---', HOTPEPPER_CREDIT_MARKDOWN);
    }
    return lines.join('\n');
  }

  if (report.closureSignals.length > 0) {
    lines.push('## 1. 閉業・移転・営業終了の兆候（要優先確認）', '');
    lines.push('| スポット名 | 検出内容 | 対象 URL |');
    lines.push('| :--- | :--- | :--- |');
    for (const item of report.closureSignals.slice(0, 50)) {
      lines.push(`| ${item.spotNames.join(' / ')} | ${item.reason} | ${item.url} |`);
    }
    lines.push('');
  }

  if (report.brokenUrls.length > 0) {
    lines.push('## 2. 出典・公式 URL のリンク切れ候補', '');
    lines.push('| スポット名 | ステータス / 理由 | 対象 URL |');
    lines.push('| :--- | :--- | :--- |');
    for (const item of report.brokenUrls.slice(0, 50)) {
      lines.push(`| ${item.spotNames.join(' / ')} | ${item.reason} | ${item.url} |`);
    }
    if (report.brokenUrls.length > 50) {
      lines.push(
        '',
        `※ 他 ${report.brokenUrls.length - 50} 件はワークフロー実行ログ・アーティファクトを参照してください。`,
      );
    }
    lines.push('');
  }

  if (report.hotpepperFindings.length > 0) {
    lines.push('## 3. ホットペッパーグルメ API 照合（営業時間差分・要確認候補）', '');
    lines.push(
      '> ※ リクルートWEBサービス利用規約（24時間キャッシュ制限）を遵守するため、API 取得値はリポジトリ YAML へ自動転載せず確認通知のみ出力しています。',
      '',
    );
    lines.push('| スポット名 | 種別 | 現在登録 | API 参照メモ |');
    lines.push('| :--- | :--- | :--- | :--- |');
    for (const item of report.hotpepperFindings.slice(0, 50)) {
      const kindLabel =
        item.kind === 'missing-hours-candidate'
          ? '時間未登録候補'
          : item.kind === 'hours-diff-candidate'
            ? '営業時間変更候補'
            : '掲載未検出（要確認）';
      lines.push(
        `| ${item.spotName} | ${kindLabel} | ${item.currentDisplayText ?? '未登録'} | ${item.note} |`,
      );
    }
    lines.push('');
  }

  if (report.warningUrls.length > 0) {
    lines.push(
      '<details>',
      `<summary>接続警告（ボット制御・タイムアウト・一時エラー等: ${report.warningUrls.length} 件）</summary>`,
      '',
    );
    lines.push('| スポット名 | 理由 | 対象 URL |');
    lines.push('| :--- | :--- | :--- |');
    for (const item of report.warningUrls.slice(0, 50)) {
      lines.push(`| ${item.spotNames.join(' / ')} | ${item.reason} | ${item.url} |`);
    }
    lines.push('', '</details>', '');
  }

  lines.push(
    '---',
    '※ 本 Issue は `.github/workflows/periodic-data-sync.yml` により週次で自動更新されます。',
  );
  if (report.hotpepperEnabled) {
    lines.push(HOTPEPPER_CREDIT_MARKDOWN);
  }
  return lines.join('\n');
}
