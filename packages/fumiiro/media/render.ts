// README のヘッダー画像と紹介動画を docs/assets に書き出す。
// 必要なもの: Google Chrome、ffmpeg、Google Fonts への接続。
// node media/render.ts [--fps 30] [--only header|film]
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { chromium, type Page } from "@playwright/test";
import { score } from "./score.ts";

const { values } = parseArgs({
  options: {
    fps: { type: "string", default: "60" },
    only: { type: "string" },
  },
});
const fps = Number(values.fps);
const here = import.meta.dirname;
const assets = join(here, "../../../docs/assets");
await mkdir(assets, { recursive: true });
const url = (file: string) => pathToFileURL(join(here, file)).href;
const ready = (page: Page) => page.evaluate("ready");
const seek = (page: Page, t: number) => page.evaluate(`seek(${t})`);
const browser = await chromium.launch({ channel: "chrome" });

if (values.only !== "film") {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 640 },
    deviceScaleFactor: 2,
  });
  for (const lang of ["ja", "en"]) {
    await page.goto(url("header.html") + "?lang=" + lang);
    await ready(page);
    await page.screenshot({ path: join(assets, `header.${lang}.png`) });
  }
  await page.close();
}

if (values.only !== "header") {
  const work = await mkdtemp(join(tmpdir(), "fumiiro-film-"));
  const viewport = { width: 1920, height: 1080 };
  const open = async () => {
    const page = await browser.newPage({ viewport });
    await page.goto(url("film.html"));
    await ready(page);
    return page;
  };
  const pages = await Promise.all(Array.from({ length: 6 }, open));
  const duration = (await pages[0].evaluate("DURATION")) as number;
  const total = Math.round(duration * fps);
  const wav = join(work, "score.wav");
  await writeFile(wav, score(duration));

  // 時刻だけで決まるフレームを並列に描き、順番どおりに ffmpeg へ渡す。
  const out = join(assets, "fumiiro-intro.ja.mp4");
  const encoder = spawn(
    "ffmpeg",
    [
      ..."-y -v error -f image2pipe -c:v mjpeg -framerate".split(" "),
      String(fps),
      ..."-i - -i".split(" "),
      wav,
      ..."-vf scale=out_color_matrix=bt709:out_range=tv,format=yuv420p".split(
        " ",
      ),
      ..."-colorspace bt709 -color_primaries bt709 -color_trc bt709".split(" "),
      ..."-c:v libx264 -preset slow -crf 20 -c:a aac -b:a 160k".split(" "),
      ..."-movflags +faststart -shortest".split(" "),
      out,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  for (let i = 0; i < total; i += pages.length) {
    const frames = await Promise.all(
      pages.slice(0, total - i).map(async (page, j) => {
        await seek(page, (i + j) / fps);
        return page.screenshot({ type: "jpeg", quality: 96 });
      }),
    );
    for (const frame of frames)
      if (!encoder.stdin.write(frame)) await once(encoder.stdin, "drain");
  }
  encoder.stdin.end();
  const [code] = await once(encoder, "close");
  if (code !== 0) throw Error("ffmpeg exited with " + code);

  await seek(pages[0], 26.5);
  await pages[0].evaluate("play.style.display='block'");
  await pages[0].screenshot({ path: join(assets, "fumiiro-intro.ja.png") });
  await rm(work, { recursive: true });
  console.log(execFileSync("ls", ["-lh", assets], { encoding: "utf8" }));
}
await browser.close();
