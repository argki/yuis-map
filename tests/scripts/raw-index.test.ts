import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeSha256,
  loadRawIndex,
  type RawFileRecord,
  saveRawIndex,
  upsertRawFileRecords,
} from '../../scripts/lib/raw-index.js';

describe('原本管理台帳（data/raw/index.yml）の読み書きと冪等マージ', () => {
  const sampleRecordA: RawFileRecord = {
    ソースID: 'loca-ash',
    作品ID: 'd201610_nigehaji',
    作品タイトル: '逃げるは恥だが役に立つ',
    作品種別: 'ドラマ',
    制作年: '2016年',
    ファイルパス: 'data/raw/loca-ash/d201610_nigehaji.geojson',
    形式: 'geojson',
    地点数: 74,
    ファイルサイズ: 12345,
    SHA256: computeSha256('sample-a'),
    取得元ページURL: 'https://loca.ash.jp/info/2016/d201610_nigehaji.htm',
    ロケ地マップURL: 'https://loca.ash.jp/cgi/locamap.cgi?id=d201610_nigehaji',
    取得日時: '2026-12-20T02:00:00.000Z',
    備考: null,
  };

  const sampleRecordB: RawFileRecord = {
    ...sampleRecordA,
    作品ID: 'd202304_kyojo0',
    作品タイトル: '教場0',
    制作年: '2023年',
    ファイルパス: 'data/raw/loca-ash/d202304_kyojo0.geojson',
    地点数: 30,
    SHA256: computeSha256('sample-b'),
    取得元ページURL: 'https://loca.ash.jp/info/2023/d202304_kyojo0.htm',
    ロケ地マップURL: 'https://loca.ash.jp/cgi/locamap.cgi?id=d202304_kyojo0',
  };

  it('新規保存・再読込・同一ファイルパスの上書き更新が冪等に動作する', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'yuis-map-raw-index-'));
    try {
      const indexPath = path.join(tempDir, 'index.yml');

      // 未作成時は空台帳として読み込める
      const initial = await loadRawIndex(indexPath);
      expect(initial.保管ファイル一覧).toEqual([]);

      // 逆順で投入してもファイルパス昇順に安定ソートされる
      const merged = upsertRawFileRecords(initial, [sampleRecordB, sampleRecordA]);
      await saveRawIndex(indexPath, merged);

      const reloaded = await loadRawIndex(indexPath);
      expect(reloaded.保管ファイル一覧.map((r) => r.作品ID)).toEqual([
        'd201610_nigehaji',
        'd202304_kyojo0',
      ]);

      // 同一ファイルパスを更新してもレコード数が増えず最新値で上書きされる
      const updatedA: RawFileRecord = { ...sampleRecordA, 地点数: 75 };
      const reMerged = upsertRawFileRecords(reloaded, [updatedA]);
      expect(reMerged.保管ファイル一覧).toHaveLength(2);
      expect(reMerged.保管ファイル一覧[0]?.地点数).toBe(75);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
