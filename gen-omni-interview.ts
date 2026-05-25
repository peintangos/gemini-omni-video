import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config({ path: ".env.local" });

// ===== 編集ポイント（ここを変えて色々試す）=====
const MODEL = "veo-3.1-fast-generate-preview";
const CONFIG = { aspectRatio: "16:9", resolution: "720p" } as const;
const PROMPT = `Cinematic coffee brand commercial. Early morning golden hour light streams through a large window. A close-up of dark espresso being poured in slow motion into a white ceramic cup, steam rising elegantly. The camera slowly pulls back to reveal a cozy minimalist Japanese cafe, a young woman in a knit sweater closes her eyes and takes a sip, smiling peacefully. Cut to an extreme close-up of roasted coffee beans glistening. The text "KOMOREBI COFFEE" fades in with elegant serif typography. Warm color grading, anamorphic lens flares, 35mm film grain texture. Ambient cafe sounds with soft piano music.`;
const OUTPUT = "output/komorebi-coffee-cm.mp4";
// ================================================

const POLL_INTERVAL_MS = 10_000;

async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error(
      "❌ GEMINI_API_KEY が設定されていません。\n" +
        "   .env.local に GEMINI_API_KEY=... を記入してください。\n" +
        "   キー取得: https://aistudio.google.com/apikey",
    );
    process.exit(1);
  }

  const ai = new GoogleGenAI({ apiKey });

  console.log(`🎬 Veo 動画生成を開始します`);
  console.log(`   model: ${MODEL}`);
  console.log(`   config: ${JSON.stringify(CONFIG)}`);
  console.log(`   prompt: ${PROMPT.replace(/\n/g, " ")}`);

  const startedAt = Date.now();

  let operation = await ai.models.generateVideos({
    model: MODEL,
    prompt: PROMPT,
    config: CONFIG,
  });

  // 完了まで 10 秒間隔でポーリング
  while (!operation.done) {
    const elapsed = Math.round((Date.now() - startedAt) / 1000);
    console.log(`⏳ 生成中... 経過 ${elapsed}s（${POLL_INTERVAL_MS / 1000}s ごとに確認）`);
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    operation = await ai.operations.getVideosOperation({ operation });
  }

  console.log("📋 operation:", JSON.stringify(operation, null, 2));

  const generated = operation.response?.generatedVideos?.[0]?.video;
  if (!generated) {
    console.error("❌ 生成は完了しましたが、動画が返ってきませんでした。");
    process.exit(1);
  }

  await mkdir(dirname(OUTPUT), { recursive: true });
  await ai.files.download({ file: generated, downloadPath: OUTPUT });

  const totalSec = Math.round((Date.now() - startedAt) / 1000);
  console.log(`✅ 保存しました: ${OUTPUT}`);
  console.log(`⌛ 所要時間: ${totalSec}s`);
  console.log(`▶️  再生して、(a) 実写級の面接官映像 (b) 日本語セリフ音声 を確認してください。`);
}

main().catch((err) => {
  console.error("❌ 生成に失敗しました:\n", err);
  const msg = String(err?.message ?? err);
  if (/403|PERMISSION_DENIED|429|quota|RESOURCE_EXHAUSTED/i.test(msg)) {
    console.error(
      "\n💡 403/429 系のエラーです。API キーが無料枠/未課金の可能性が高いです。\n" +
        "   → https://aistudio.google.com で課金を有効化、または課金済みキーに差し替えてください。",
    );
  } else if (/not found|NOT_FOUND|model/i.test(msg)) {
    console.error(
      "\n💡 モデルIDが見つからない可能性があります。veo-3.1-* のプレビュー名が変わったかもしれません。\n" +
        "   → 最新: https://ai.google.dev/gemini-api/docs/video",
    );
  }
  process.exit(1);
});
