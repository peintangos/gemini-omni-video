# Gemini Omni (Veo 3.1) で「面接官のリアル動画」を生成する — 実装仕様書

> このファイルだけ読めば別セッションでそのまま実装できる、自己完結した仕様書です。

## 0. 背景・ゴール

「Google omni」を試したい、という出発点から調査した結果、これは **Gemini Omni**
（Gemini アプリ上での動画生成・編集機能のブランド名）であり、**開発者向け Gemini API では
`Veo 3.1` モデル**として利用できることが分かった。

- Veo 3.1 は **8秒・720p/1080p/4k・ネイティブ音声（セリフ/効果音）込み**で実写級の動画を生成する。
- このプロジェクトのゴール: **面接官が日本語で質問しているリアルな動画(mp4)を1本生成して、Veo で何ができるか体感する**。
- 「アバターが面接官（質問する側）」という想定 → 生成動画には「質問する面接官」が映る。
- これは元々の面接アプリ `~/Projects/web-mensetsu`（OpenAI Realtime + VRM アバター）とは**完全に独立**。
  あちらには一切手を入れない。
- リアルタイム音声対話（Gemini Live API）とも別物。今回は**動画生成=Veo のみ**。

## 1. 前提

- Node.js（LTS）/ pnpm 環境。
- **Gemini API キー**が必要。https://aistudio.google.com/apikey で取得。
  - `.env.local` に `GEMINI_API_KEY=...` の形で記入する。
- ⚠️ **Veo はおそらく課金有効（billing 有効）なプロジェクトのキー前提**。
  無料枠キーだと `403` / `429`（PERMISSION_DENIED / quota）で弾かれる可能性が高い。
  → まず実行してエラーで判別する。失敗したらキーの課金状態を確認する。
- 生成は**非同期（long-running operation）**。1本あたり概ね **1〜3分**。
- 生成された動画は **Google 側で約2日後に削除**される。早めに保存する。

## 2. 使うモデル（Gemini API のモデルID）

| モデルID | 用途 |
| --- | --- |
| `veo-3.1-fast-generate-preview` | **推奨デフォルト**。安く速く試す |
| `veo-3.1-generate-preview` | 画質・品質重視 |
| `veo-3.1-lite-generate-preview` | 最安・大量生成向け |

（旧世代: `veo-3.0-generate-001`, `veo-3.0-fast-generate-001`, `veo-2.0-generate-001` も存在）

オプション:
- 長さ: 8秒（既定）/ 6秒 / 4秒
- アスペクト比: `"16:9"`（既定）/ `"9:16"`
- 解像度: `"720p"`（既定）/ `"1080p"` / `"4k"`
- 1リクエストにつき動画1本。

## 3. セットアップ手順

```bash
cd ~/Projects/gemini-omni-video
pnpm init
pnpm add @google/genai
pnpm add -D tsx dotenv typescript @types/node
# .env.local を作成し GEMINI_API_KEY=... を記入（.env.example をコピーすると楽）
cp .env.example .env.local   # その後エディタで実キーを記入
```

## 4. 実装するスクリプト: `gen-omni-interview.ts`

要件:
- 冒頭で `import "dotenv/config"`（または `dotenv.config({ path: ".env.local" })`）して `.env.local` を読む。
- `process.env.GEMINI_API_KEY` が無ければ、分かりやすいメッセージで `process.exit(1)`。
- `GoogleGenAI` を初期化（コンストラクタは env から自動でキーを拾うが、明示的に渡してもよい）。
- 編集しやすいよう、ファイル冒頭に定数を置く:
  - `MODEL`（既定 `"veo-3.1-fast-generate-preview"`）
  - `CONFIG = { aspectRatio: "16:9", resolution: "720p" }`
  - `PROMPT`（下記サンプル）
  - `OUTPUT = "output/omni-interview.mp4"`
- `ai.models.generateVideos(...)` を呼び、`operation.done` になるまで **10秒間隔でポーリング**。
- ポーリング中は経過秒数などを `console.log` で出す。
- 完了後 `output/` ディレクトリが無ければ作成し、`ai.files.download(...)` で mp4 を保存。
- 最後に保存先パスと所要時間を表示。
- 例外時（403/429含む）はエラー内容をそのまま表示し、「キーの課金状態を確認」案内を出す。

実行:
```bash
pnpm exec tsx gen-omni-interview.ts
```

### 公式リファレンスコード（これをベースにする）

```typescript
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({}); // GEMINI_API_KEY を env から自動取得

let operation = await ai.models.generateVideos({
  model: "veo-3.1-fast-generate-preview",
  prompt: PROMPT,
  config: { aspectRatio: "16:9", resolution: "720p" },
});

// 完了までポーリング
while (!operation.done) {
  await new Promise((r) => setTimeout(r, 10000));
  operation = await ai.operations.getVideosOperation({ operation });
}

// 生成動画をダウンロード
await ai.files.download({
  file: operation.response.generatedVideos[0].video,
  downloadPath: "output/omni-interview.mp4",
});
```

### サンプルプロンプト（面接官＝質問する側・日本語セリフ）

```
明るいオフィスの会議室。スーツを着た30代の日本人女性の面接官が、カメラ目線で柔らかく微笑む。
落ち着いた声で日本語でこう言う:「それでは、まず簡単に自己紹介をお願いできますか？」
自然光、浅い被写界深度、ドキュメンタリー風のリアルな実写映像。
```

プロンプトのバリエーション案（差し替えて「何ができるか」を試す）:
- 男性面接官／圧迫面接風／オンライン面接（Web会議画面風）／英語面接 など。
- セリフを変えれば別の質問の動画になる。

## 5. 検証手順（end-to-end）

1. `.env.local` に `GEMINI_API_KEY` が入っていることを確認。
2. `pnpm exec tsx gen-omni-interview.ts` を実行。
3. ポーリングログが流れ、1〜3分後に `output/omni-interview.mp4` が生成されることを確認。
4. mp4 を再生し、(a) 実写級の面接官映像、(b) 日本語のセリフ音声、が出ているか目視確認。
5. 失敗時:
   - `403 / PERMISSION_DENIED`、`429 / quota` → API キーが無料枠/未課金の可能性大。
     → https://aistudio.google.com で課金を有効化、または課金済みキーに差し替え。
   - モデルIDが見つからない系 → `veo-3.1-*` のプレビュー名が変わっている可能性。
     最新は https://ai.google.dev/gemini-api/docs/video を参照。
6. プロンプト・モデル・解像度を変えて再実行し、表現の幅を体感（任意）。

## 6. 参考リンク

- Veo 動画生成ガイド: https://ai.google.dev/gemini-api/docs/video
- 価格: https://ai.google.dev/gemini-api/docs/pricing#veo-3.1
- APIキー取得: https://aistudio.google.com/apikey

## 7. このプロジェクトのスコープ外（将来やるなら）

- プロンプト入力→生成→プレビューできる簡単な Web UI（Next.js の API ルート + ポーリング）。
- 画像→動画（image-to-video）や、参照画像での一貫性。
- リアルタイム会話（Gemini Live API）や VRM アバター連携（= `web-mensetsu` 側の世界）。
