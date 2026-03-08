# セキュリティ観点 設計メモ（2026-03-04）

## 構成と信頼境界
- ブラウザ同士の実データ通信: WebRTC DataChannel（P2P）。
- 接続仲介: WebSocket（`/ws`）→ Durable Object（`/connect`）。
- 信頼境界:
  - `client <-> ws signaling server`
  - `client <-> client (P2P)`
  - `user input -> DOM描画（innerHTML）`

## 確認結果サマリ
1. Critical: ホストなりすまし可能
- 根拠: `src/index.tsx` の `handleSocket()` で `role=host` をクエリだけで受け入れ、既存ホストを切断して置換する実装。
- 影響: ルームIDを知る第三者がホスト乗っ取り可能。

2. High: WebSocket 接続に認証/Origin 検証なし
- 根拠: `src/index.tsx` の `/connect` で token 検証・`Origin` チェックなし。
- 影響: クロスサイト WebSocket 接続や不正クライアントからの接続を防げない。

3. Medium: ルーム探索・接続濫用対策不足
- 根拠: `room` / `peerId` に強い制約なし、レート制限なし、メッセージサイズ制限なし。
- 影響: ブルートフォース・メモリ/CPU消費型DoSのリスク。

4. Info: ユーザー由来スクリプト混入は現状確認できず
- 根拠:
  - `eval` / `Function` / 動的script読込なし。
  - ユーザー表示文字列は `escapeHtml()` を通して描画（`src/main.ts`）。
  - ファイルアップロード機能やユーザー提供JSの実行経路なし。
- 補足: `innerHTML` を多用する設計のため、将来の変更でエスケープ漏れが出るとXSS化しやすい。

## 推奨対策（優先順）
1. ホスト接続を署名付きトークンで認証（最低でもホスト専用 secret を導入）。
2. `/connect` で `Origin` 検証 + 期限付き接続トークン検証を実施。
3. `room` / `peerId` の文字種・長さ制約を追加（例: room=6桁固定、peerId<=64）。
4. WebSocket受信メッセージにサイズ上限・型検証（zod等）・レート制限を追加。
5. 可能なら CSP 導入、`innerHTML` 利用箇所を段階的に `textContent`/DOM API に置換。
