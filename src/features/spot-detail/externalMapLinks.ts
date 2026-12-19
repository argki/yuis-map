/**
 * スポット概要シートからスマホの標準地図アプリ（Google マップ / Apple マップ）へ
 * 確実に遷移するための Universal URL 生成ユーティリティ。
 */

/**
 * Google マップ公式 Universal URL（場所表示）。
 * Android / iOS で Google マップアプリが導入済みならネイティブ起動し、未導入時はブラウザ表示へフォールバックする。
 */
export function buildGoogleMapsSearchUrl(lat: number, lng: number): string {
  const query = encodeURIComponent(`${lat},${lng}`);
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

/**
 * Google マップ公式 Universal URL（ルート案内）。
 */
export function buildGoogleMapsDirectionsUrl(lat: number, lng: number): string {
  const destination = encodeURIComponent(`${lat},${lng}`);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

/**
 * Apple マップ公式 URL（iOS / iPadOS で標準の Apple マップアプリを直接起動）。
 */
export function buildAppleMapsUrl(lat: number, lng: number, spotName: string): string {
  const encodedName = encodeURIComponent(spotName);
  return `https://maps.apple.com/?ll=${lat},${lng}&q=${encodedName}`;
}

/**
 * 実行端末が iOS / iPadOS かどうかを判定する。
 * iPadOS 13 以降は UA に MacIntel を返すため maxTouchPoints も併せて判定する。
 */
export function isAppleMobileDevice(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) {
    return true;
  }
  return platform === 'MacIntel' && maxTouchPoints > 1;
}
