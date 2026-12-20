import { describe, expect, it } from 'vitest';
import {
  extractOpeningHoursFromHtmlJsonLd,
  isOfficialJsonLdCandidateUrl,
} from '../../scripts/lib/jsonld-opening-hours.js';
import { evaluateOsmOpeningHours } from '../../src/shared/utils/opening-hours.js';

describe('jsonld-opening-hours', () => {
  it('公式サイト URL と第三者まとめ・SNS URL を適切に判定する', () => {
    expect(isOfficialJsonLdCandidateUrl('https://www.kua-aina.com/')).toBe(true);
    expect(isOfficialJsonLdCandidateUrl('https://garb.jp/')).toBe(true);
    expect(isOfficialJsonLdCandidateUrl('https://tabelog.com/tokyo/A1301/')).toBe(false);
    expect(isOfficialJsonLdCandidateUrl('https://loca.ash.jp/show/2016/d201610_nigehaji.htm')).toBe(
      false,
    );
    expect(isOfficialJsonLdCandidateUrl('https://www.instagram.com/tea_ruhe/')).toBe(false);
    expect(isOfficialJsonLdCandidateUrl('javascript:alert(1)')).toBe(false);
  });

  it('openingHoursSpecification のランチ・ディナー中休みと曜日グループを OSM 構文へ変換する', () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Restaurant",
              "name": "テスト食堂",
              "openingHoursSpecification": [
                {
                  "@type": "OpeningHoursSpecification",
                  "dayOfWeek": ["https://schema.org/Monday", "https://schema.org/Tuesday", "https://schema.org/Wednesday", "https://schema.org/Thursday", "https://schema.org/Friday"],
                  "opens": "11:30:00",
                  "closes": "14:30:00"
                },
                {
                  "@type": "OpeningHoursSpecification",
                  "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
                  "opens": "17:30",
                  "closes": "22:00"
                },
                {
                  "@type": "OpeningHoursSpecification",
                  "dayOfWeek": ["Saturday", "Sunday"],
                  "opens": "11:00",
                  "closes": "21:00"
                }
              ]
            }
          </script>
        </head>
      </html>
    `;

    const result = extractOpeningHoursFromHtmlJsonLd(html);
    expect(result).not.toBeNull();
    expect(result?.sourceType).toBe('openingHoursSpecification');
    expect(result?.osmHours).toBe('Mo-Fr 11:30-14:30,17:30-22:00; Sa,Su 11:00-21:00');
    expect(evaluateOsmOpeningHours(result?.osmHours ?? '')).not.toBeNull();
  });

  it('@graph 配下の openingHours 配列からも営業時間を抽出できる', () => {
    const html = `
      <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "WebSite", "name": "Example" },
            {
              "@type": "LocalBusiness",
              "openingHours": ["Mo-Fr 09:00-18:00", "Sa 10:00-17:00"]
            }
          ]
        }
      </script>
    `;

    const result = extractOpeningHoursFromHtmlJsonLd(html);
    expect(result).not.toBeNull();
    expect(result?.sourceType).toBe('openingHours');
    expect(result?.osmHours).toBe('Mo-Fr 09:00-18:00; Sa 10:00-17:00');
  });

  it('壊れた JSON やパース不能な文字列の場合は安全に null を返す', () => {
    const brokenHtml = `
      <script type="application/ld+json">{ invalid json </script>
      <script type="application/ld+json">{"@type":"Restaurant","openingHours":"不定休・要確認"}</script>
    `;
    expect(extractOpeningHoursFromHtmlJsonLd(brokenHtml)).toBeNull();
  });
});
