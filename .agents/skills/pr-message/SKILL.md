---
name: pr-message
description: >-
  「PRメッセージを提示して」「PRを作成して」「プルリクの文章を作って」などの簡易プロンプトを受けて、
  main ブランチとの差分をコミットメッセージ優先で確認し、work/ 配下のエビデンスを PR 添付用 ZIP に
  アーカイブしたうえで、PR タイトルと本文をコードブロックのみで提示するスキル。
---

# PR メッセージ提示スキル（PR Message）

## 事前参照する YAML

- `.agents/rules-yml/git-and-github-rules.yml`
- `.agents/rules-yml/workflow-and-interaction.yml`（エビデンス ZIP 化ルール）

## 実行手順

1. **リモート `origin/main` ブランチとの差分確認（コミットメッセージ優先）**:
   - 現在のブランチ名を確認する（`git branch --show-current`）。
   - 必要に応じて `git fetch origin main` でリモート `main` の最新状態を取得したうえで、`git log origin/main..HEAD --format=fuller` でリモート `origin/main` との差分コミットメッセージ一覧を確認する（未コミット差分がある場合は `git status` も適宜確認する）。
   - コミットメッセージだけでは変更内容や背景を十分に判断できない場合のみ、`git diff origin/main...HEAD` 等のソース差分を追加確認する。
2. **動作確認結果・エビデンスの ZIP アーカイブ化（同時実行）**:
   - `work/evidence/` 配下に対象ブランチまたは直近作業の動作確認結果・エビデンスが存在するか確認する。
   - 存在する場合は、`work/archives/` ディレクトリを作成し、`zip -r work/archives/<ブランチ名>-evidence.zip <対象ディレクトリ>` で PR 添付用 ZIP ファイルを生成する（ブランチ名に `/` が含まれる場合は `-` に置換する）。
3. **PR タイトルおよび本文の作成**:
   - タイトル: `<プレフィックス>: <PR全体の簡潔な要約>`
   - 本文: 概要・背景、主な変更内容、動作確認結果（ZIP を作成した場合は添付予定のファイル名 `work/archives/<ブランチ名>-evidence.zip` や確認概要を記載）、レビュー時の注意点・手動設定事項などを分かりやすく構成する。
4. **出力ルール（厳守）**:
   - PR タイトルと PR 本文を**コードブロック内だけに記載**して出力する。
   - コードブロックの外には挨拶・解説・補足・ZIP 作成報告など一切のテキストを表示しない。
