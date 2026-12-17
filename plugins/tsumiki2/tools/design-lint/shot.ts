/**
 * Playwright で stylebook と画面を 3 つの幅 × ブラウザで開き、画面写しを dist/shots/ に撮る。
 * 横はみ出し・コンソールのエラー・画面の状態の切り替え(#state=<名前>)を確かめる。
 */
import { mkdirSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { listHtml } from "./files";
import { SCREEN_STATES } from "./lint";

export const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
] as const;
export const BROWSERS = ["chromium", "webkit", "firefox"] as const;
export type BrowserName = (typeof BROWSERS)[number];
/** 既定で撮るブラウザ。Firefox は macOS で起動しない事例があるため --browsers で明示したときだけ。 */
export const DEFAULT_BROWSERS: BrowserName[] = ["chromium", "webkit"];
export const SKIPPED_NOTE = "firefox は既定で撮らない。--browsers chromium,webkit,firefox で試せる";

export interface ShotIssue {
  file: string;
  browser: string;
  viewport: string;
  state?: string;
  rule: "overflow-x" | "console-error" | "state-switch" | "browser-launch";
  message: string;
}

export interface ShotResult {
  ok: boolean;
  browsers: BrowserName[];
  skipped: string[];
  shots: string[];
  issues: ShotIssue[];
}

export async function shotDir(dir: string, browsers: BrowserName[] = DEFAULT_BROWSERS): Promise<ShotResult> {
  const pw = await import("playwright");
  const outDir = join(dir, "dist", "shots");
  mkdirSync(outDir, { recursive: true });
  const shots: string[] = [];
  const issues: ShotIssue[] = [];
  const pages = listHtml(dir);
  for (const b of browsers) {
    let browser;
    try {
      browser = await pw[b].launch();
    } catch (e) {
      issues.push({ file: "-", browser: b, viewport: "-", rule: "browser-launch", message: `起動できない: ${(e as Error).message.split("\n")[0]}` });
      continue;
    }
    try {
      for (const file of pages) {
        const rel = relative(dir, file);
        const isScreen = rel.startsWith("screens/");
        const states: (string | undefined)[] = isScreen ? [...SCREEN_STATES] : [undefined];
        for (const vp of VIEWPORTS) {
          for (const state of states) {
            const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
            const errors: string[] = [];
            page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
            page.on("pageerror", (e) => errors.push(e.message));
            const url = pathToFileURL(file).href + (state ? `#state=${state}` : "");
            await page.goto(url, { waitUntil: "load" });
            await page.waitForTimeout(50);
            const where = { file: rel, browser: b, viewport: vp.name, ...(state ? { state } : {}) };
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            if (overflow > 0) issues.push({ ...where, rule: "overflow-x", message: `横に ${overflow}px はみ出している` });
            if (state) {
              const shown = await page.evaluate(() =>
                [...document.querySelectorAll<HTMLElement>("[data-screen-state]")]
                  .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === "fixed")
                  .map((el) => el.dataset.screenState),
              );
              if (!shown.includes(state) || shown.some((s) => s !== state)) {
                issues.push({ ...where, rule: "state-switch", message: `#state=${state} で見えている状態が [${shown.join(", ")}]` });
              }
            }
            for (const e of errors) issues.push({ ...where, rule: "console-error", message: e });
            const name = `${basename(rel, ".html")}${state ? `.${state}` : ""}.${vp.name}.${b}.png`;
            await page.screenshot({ path: join(outDir, name), fullPage: true });
            shots.push(relative(dir, join(outDir, name)));
            await page.close();
          }
        }
      }
    } finally {
      await browser.close();
    }
  }
  const skipped = browsers.includes("firefox") ? [] : [SKIPPED_NOTE];
  return { ok: issues.length === 0, browsers, skipped, shots, issues };
}

