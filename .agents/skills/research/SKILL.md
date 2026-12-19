---
name: research
description: >-
  「〜について調査して」「調査して」「リサーチして」などの依頼を受けて調査工程を実施するスキル。
  調査対象・技術・ライブラリ最新安定版・外部データソースを調査し、
  分かりやすい日本語キーの構造化 YAML として docs/research/ に適切な単位で分割保存する。
---

# 調査スキル（Research）

## 事前参照する YAML（必要なものだけ読む）

1. `.agents/rules-yml/project-overview.yml`（プロジェクト方針の確認が必要な場合）
2. `.agents/rules-yml/yaml-and-token-efficiency.yml`（YAML 記述・分割規約）
3. `.agents/rules-yml/workflow-and-interaction.yml`（判断確認・進捗・出力ルール）
4. `docs/research/index.yml`（既存調査の確認・重複防止）
5. 技術やライブラリ調査を含む場合のみ `.agents/rules-yml/coding-and-tech-policy.yml`

## 実行手順

1. **既存調査の確認**: `docs/research/index.yml` を確認し、関連する既存調査があれば必要なファイルだけ参照する。
2. **時間のかかる調査の進捗管理**: 調査項目が多く時間がかかる場合は、着手前に `work/tasks/<作業識別子>.yml` を作成し作業一覧を記載する。
3. **調査の実施**:
   - ライブラリ・フレームワーク・Action を調べる際は、必ず公式情報や Web 検索で**最新安定バージョン**を確認する。
   - フレームワーク選定では「モダンで安定・人気」「標準パーツでカスタム CSS を極小化できるか」も評価軸に含める。
   - コマンドを実行する場合は事前に `.agents/rules-yml/command-and-environment.yml` と `.agents/knowledge/command-failures.yml` を確認し、軽量仮想環境を使用する。
4. **判断事項の確認**: 調査結果から作業者に意思決定を委ねるべき事項（方針選定・制約への対処・候補比較など）が生じた場合は、必ず選択肢と推奨案を用意して作業者に質問する。
5. **構造化 YAML での保存**:
   - 調査結果は分かりやすい日本語キーの構造化 YAML として `docs/research/<topic>.yml` に適切な責務単位で分割保存する。
   - 作成・更新したファイルを `docs/research/index.yml` へ必ず登録する。
6. **完了出力**:
   - チャットには「完了しました」とだけ表示する。
   - ただし作業者への注意事項（手動対応が必要な点や未解決の制約など）がある場合のみ、その注意事項だけを表示する。
