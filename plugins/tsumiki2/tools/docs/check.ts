/**
 * ADR・仕様・躓きの実 docs/ をまとめて検査する。結果は種別ごとの JSON を順に stdout へ出す。
 * どれか 1 つでも失敗(非 0 終了)なら、残りも検査したうえで非 0 で終わる。
 *
 * mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts
 *
 * cwd は利用側リポジトリで、各 check.ts が cwd の docs/adr・docs/spec・docs/pitfalls を対象にする。
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const PLUGIN_ROOT = join(import.meta.dir, "..", "..");

export const CHECK_SCRIPTS = [
  join(PLUGIN_ROOT, "skills/ADR/adr/check.ts"),
  join(PLUGIN_ROOT, "skills/spec/spec/check.ts"),
  join(PLUGIN_ROOT, "skills/pitfall/pitfall/check.ts"),
] as const;

if (import.meta.main) {
  let failed = false;
  for (const script of CHECK_SCRIPTS) {
    const r = spawnSync(process.execPath, [script], { stdio: "inherit" });
    if (r.status !== 0) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
