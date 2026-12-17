# スクリーンショット取得ワークフロー

マニュアル生成時のスクリーンショット取得・埋め込みガイド。
dev-webtest を利用した自動撮影と、手動配置の両対応。

## 撮影モードの切り替え

`docs/manuals/.conf/config.md` の `screenshot_mode` で切り替える:

| モード | 説明 |
|-------|------|
| `webtest` | dev-webtest（Playwright）経由で自動撮影 |
| `manual` | ユーザーが手動で配置した画像を参照 |
| `none` | スクリーンショットを含めない |

## 撮影対象（埋め込み範囲）

画面・ステップの節目のみ撮影する（細かい1ステップごとは撮らない）:

| ステップ | 撮影対象例 |
|---------|----------|
| 初期画面 | 対象画面に遷移した直後の画面 |
| 入力完了 | フォーム入力が全て完了した状態 |
| 完了画面 | 登録・更新・削除の完了後に表示される画面 |

画面遷移が少ない場合は1枚だけでも可。

## 保存場所

```
docs/manuals/images/
└── [機能名]/
    ├── initial.png              # 初期画面
    ├── input-completed.png      # 入力完了
    └── completed.png            # 完了画面
```

- git 管理（差分確認のため）
- デフォルトパス `docs/manuals/images/` は `config.md` の `screenshot_dir` で上書き可能

## webtest モード: 自動撮影フロー

### 前提

- dev-webtest の環境（Playwright CLI または MCP）が動作していること
- 対象画面の webtest 計画が存在すれば、そのシナリオを流用する

### シナリオ決定

1. **webtest 計画の流用**:
   - `docs/dev/webtests/` 配下に対象機能の plan が存在するかを確認
   - 存在する場合、計画内のログイン手順・操作手順を流用して撮影
2. **計画がない場合**:
   - コード分析結果から操作手順を組み立てる
   - ログイン情報などは環境変数または config.md から取得

### 撮影コマンド例

CLI モード:
```bash
docker compose exec playwright playwright-cli screenshot \
  --url=http://localhost:3000/[機能パス] \
  --filename=/work/[screenshot_dir][機能名]/initial.png \
  --viewport-size=1280,800
```

MCP モード:
- `browser_navigate` で対象画面に遷移
- `browser_take_screenshot` で base64 取得
- 取得した base64 を `[screenshot_dir][機能名]/[ステップ名].png` に保存

### 撮影中のエラーハンドリング

- ログイン失敗 → 担当者に報告（config.md の認証情報確認を促す）
- 画面遷移失敗 → 該当ステップをスキップし、手動配置への切り替えを提案
- Playwright 環境未構築 → dev-webtest を先に実行するよう案内

## manual モード: 手動配置フロー

### 手順

1. マニュアル生成前、または生成後に、対象画面のスクリーンショットを手動で撮影
2. `[screenshot_dir][機能名]/` に所定のファイル名で配置:
   - `initial.png` / `input-completed.png` / `completed.png`
3. dev-manual-generate 実行時、存在するファイルのみマニュアルに埋め込む
4. 存在しないファイルは埋め込みスキップ（エラーにしない）

### マニュアル再生成時

- 既存画像は削除しない（手動配置を尊重）
- 差分更新モードでも、画像は上書きしない

## 埋め込み方式

生成される md の画像参照は、md の置き場所から `[screenshot_dir][機能名]/` への相対パスで書く。既定（`output_dir: docs/manuals/`・`screenshot_dir: docs/manuals/images/`）では次のようになる:

```markdown
![初期画面](./images/[機能名]/initial.png)
```

`output_dir` や `screenshot_dir` を変えたプロジェクトでは、この 2 つの位置関係から相対パスを組む（例: `output_dir: docs/manuals/ops/` なら `../images/[機能名]/initial.png`）。

## none モード

スクリーンショット関連の処理を全てスキップ。
テンプレート内の画像埋め込みマーカーも出力しない。

## webtest 計画との連携

- 既存の webtest 計画が更新された場合、差分更新モードでもスクリーンショットの再撮影が必要かを判定
- config.md の `screenshot_auto_update: true` の場合、webtest 計画の更新に応じて自動再撮影
- `false` の場合、担当者に再撮影の必要性を通知のみ
