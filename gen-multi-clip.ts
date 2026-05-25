import { mkdir, access } from "node:fs/promises";
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config({ path: ".env.local" });

const MODEL = "veo-3.1-lite-generate-preview";
const CLIP_LENGTH = "4" as const;
const CONFIG = { aspectRatio: "16:9", resolution: "720p", numberOfSeconds: CLIP_LENGTH } as const;

const SCENES = [
  {
    name: "scene1-sunrise",
    prompt: `Cinematic aerial drone shot of a misty Japanese mountain coffee plantation at sunrise. Rows of coffee plants stretch across rolling hills as golden light breaks through the clouds. Warm color grading, slow camera movement, 35mm film grain. Peaceful ambient nature sounds.`,
  },
  {
    name: "scene2-hands",
    prompt: `Extreme close-up of weathered hands carefully picking ripe red coffee cherries from a branch. Morning dew glistens on the fruit. Shallow depth of field, warm golden backlight, cinematic slow motion. Soft rustling sounds.`,
  },
  {
    name: "scene3-roast",
    prompt: `Cinematic close-up of coffee beans tumbling inside a rotating drum roaster, slowly turning from green to rich dark brown. Wisps of aromatic smoke curl upward. Dramatic warm lighting from below, shallow depth of field, 35mm film texture. Gentle crackling sounds.`,
  },
  {
    name: "scene4-pour",
    prompt: `Cinematic slow motion close-up of dark espresso being poured into a delicate white ceramic cup. Steam rises and swirls beautifully in warm golden morning light streaming through a window. Anamorphic lens flare, warm tones, shallow depth of field. Soft piano note.`,
  },
  {
    name: "scene5-cafe",
    prompt: `Cinematic medium shot of a young woman in a cream knit sweater sitting in a minimalist Japanese cafe by a large window. She holds the coffee cup with both hands, closes her eyes and takes a sip, then smiles peacefully. Warm golden light, shallow depth of field, 35mm film grain. Gentle piano music.`,
  },
  {
    name: "scene6-logo",
    prompt: `Cinematic shot of a white ceramic coffee cup sitting on a wooden table in soft morning light. Steam rises gently. The elegant serif text "KOMOREBI COFFEE" and the tagline "from mountain to cup" fade in over the image. Warm color grading, shallow depth of field, black vignette at edges. Piano music resolving to a final chord.`,
  },
];

const OUTPUT_DIR = "output";
const FINAL_OUTPUT = `${OUTPUT_DIR}/komorebi-coffee-full-cm.mp4`;
const POLL_INTERVAL_MS = 10_000;

async function fileExists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

async function generateClip(
  ai: GoogleGenAI,
  scene: (typeof SCENES)[number],
  index: number,
): Promise<string> {
  const outputPath = `${OUTPUT_DIR}/${scene.name}.mp4`;

  if (await fileExists(outputPath)) {
    console.log(`\n⏭️  [${index + 1}/${SCENES.length}] ${scene.name} 既に生成済み、スキップ`);
    return outputPath;
  }

  console.log(`\n🎬 [${index + 1}/${SCENES.length}] ${scene.name} 生成開始...`);

  let operation;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      operation = await ai.models.generateVideos({
        model: MODEL,
        prompt: scene.prompt,
        config: CONFIG,
      });
      break;
    } catch (e: any) {
      if (e?.status === 429 && attempt < 4) {
        const wait = 60 * (attempt + 1);
        console.log(`   ⚠️ レート制限。${wait}秒待ってリトライ... (${attempt + 1}/5)`);
        await new Promise((r) => setTimeout(r, wait * 1000));
      } else {
        throw e;
      }
    }
  }
  if (!operation) throw new Error("生成リクエスト失敗");

  const startedAt = Date.now();
  while (!operation.done) {
    const elapsed = Math.round((Date.now() - startedAt) / 1000);
    console.log(`   ⏳ [${scene.name}] 経過 ${elapsed}s...`);
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    operation = await ai.operations.getVideosOperation({ operation });
  }

  const video = operation.response?.generatedVideos?.[0]?.video;
  if (!video) {
    const reasons = operation.response?.raiMediaFilteredReasons;
    throw new Error(
      `${scene.name}: 動画が返ってきませんでした。${reasons ? reasons.join("; ") : ""}`,
    );
  }

  await ai.files.download({ file: video, downloadPath: outputPath });
  const elapsed = Math.round((Date.now() - startedAt) / 1000);
  console.log(`   ✅ [${scene.name}] 保存完了 (${elapsed}s)`);
  return outputPath;
}

async function concat(clips: string[]) {
  const listFile = `${OUTPUT_DIR}/concat-list.txt`;
  const content = clips.map((c) => `file '${c.replace(`${OUTPUT_DIR}/`, "")}'`).join("\n");
  writeFileSync(listFile, content);

  console.log(`\n🔗 ${clips.length} クリップを結合中...`);
  execSync(
    `ffmpeg -y -f concat -safe 0 -i ${listFile} -c copy ${FINAL_OUTPUT}`,
    { stdio: "inherit" },
  );
  console.log(`✅ 結合完了: ${FINAL_OUTPUT}`);
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("❌ GEMINI_API_KEY が設定されていません。");
    process.exit(1);
  }

  const ai = new GoogleGenAI({ apiKey });
  await mkdir(OUTPUT_DIR, { recursive: true });

  const startedAt = Date.now();

  // 1本ずつ順番に生成（レート制限回避）
  const results: string[] = [];
  for (let i = 0; i < SCENES.length; i++) {
    const path = await generateClip(ai, SCENES[i], i);
    results.push(path);
  }

  await concat(results);

  const totalSec = Math.round((Date.now() - startedAt) / 1000);
  console.log(`\n🎉 完成！ ${FINAL_OUTPUT} (${SCENES.length * Number(CLIP_LENGTH)}秒, 所要時間 ${totalSec}s)`);
  console.log(`▶️  open ${FINAL_OUTPUT}`);
}

main().catch((err) => {
  console.error("❌ 失敗:\n", err);
  process.exit(1);
});
