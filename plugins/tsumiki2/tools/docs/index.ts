/**
 * ADR・仕様・躓きの索引(index.md)をまとめて生成する。
 *
 * mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts
 *
 * cwd は利用側リポジトリで、各 build-index.ts が cwd の docs/adr・docs/spec・docs/pitfalls を対象にする。
 * スクリプトの場所はこのファイルの位置(プラグイン内)から求める。
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";

export const PLUGIN_ROOT = join(import.meta.dir, "..", "..");

export const INDEX_SCRIPTS = [
  join(PLUGIN_ROOT, "skills/ADR/adr/build-index.ts"),
  join(PLUGIN_ROOT, "skills/spec/spec/build-index.ts"),
  join(PLUGIN_ROOT, "skills/pitfall/pitfall/build-index.ts"),
] as const;

if (import.meta.main) {
  let failed = false;
  for (const script of INDEX_SCRIPTS) {
    const r = spawnSync(process.execPath, [script], { stdio: "inherit" });
    if (r.status !== 0) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
