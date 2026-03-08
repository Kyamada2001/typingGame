# TASKS（2026-03-04）

- [x] セキュリティ監査の目的・範囲を定義（P2P通信 / スクリプト混入）
- [x] 対象コード（`src/index.tsx` / `src/main.ts`）を静的レビュー
- [x] 依存ライブラリの既知脆弱性を `npm audit` で確認
- [x] 監査結果を `docs/requirements.md` / `docs/design.md` / `docs/testplan.md` に記録
- [ ] 対策実装: ホスト接続認証（token/secret）
- [ ] 対策実装: `/connect` の `Origin` 検証
- [ ] 対策実装: `room` / `peerId` / message サイズ・形式バリデーション
- [ ] 対策実装: レート制限・DoS緩和
- [ ] 対策実装後の Playwright E2E 証跡取得（`artifacts/screenshots/`）
- [ ] 親エージェント最終レビューで「問題なし」判定へ更新
