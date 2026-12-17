import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { main, SUBCOMMANDS } from "./cli";
import { adr, cleanupTmp, git, makeRepo, onBranch, put, snapshot, spec, tmp, withRemote } from "./testkit";

afterEach(cleanupTmp);

type Out = Record<string, any>;

async function scan(repo: string, ...args: string[]): Promise<Out> {
  const before = snapshot(repo);
  const r = await main(["scan", "--repo", repo, ...args]);
  // 元のリポジトリの HEAD・index・作業ツリー・worktree・ブランチは変わらない
  expect(snapshot(repo)).toEqual(before);
  expect(r.code).toBe(r.out.ok === false ? 1 : 0);
  return r.out as Out;
}

const files = (xs: { path: string }[]) => xs.map((x) => x.path).sort();

describe("scan", () => {
  test("衝突なし・重なりなしなら clean", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "lib/util/u.ts": "export const u = 2;\n" });
    onBranch(repo, "feature", {
      "src/app/a.ts": "export const a = 2;\n",
      "docs/adr/20261031-gamma.md": adr("20261031-gamma", { topic: ["ops"] }),
    });
    const out = await scan(repo);
    expect(out.ok).toBe(true);
    expect(out.base).toBe("main");
    expect(out.head).toBe("HEAD");
    expect(out.mergeBase).toBe(git(repo, "merge-base", "main", "feature"));
    expect(out.textConflicts).toEqual([]);
    expect(out.docErrors).toEqual([]);
    expect(out.bothModified).toEqual([]);
    expect(out.doubleSupersede).toEqual([]);
    expect(out.reviewPairs).toEqual([]);
    expect(out.codeOverlap).toEqual([]);
    expect(out.clean).toBe(true);
    expect(out.docCheck).toBe("trial-merge");
    expect(out.summary.checkedDocs).toBe(3);
    expect(files(out.changes.head)).toEqual(["docs/adr/20261031-gamma.md", "src/app/a.ts"]);
    expect(files(out.changes.base)).toEqual(["lib/util/u.ts"]);
  });

  test("同日同 slug の ADR を両側で足すとテキスト衝突になる", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "docs/adr/20261031-gamma.md": adr("20261031-gamma", { topic: ["ops"], title: "甲" }) });
    onBranch(repo, "feature", { "docs/adr/20261031-gamma.md": adr("20261031-gamma", { topic: ["auth"], title: "乙" }) });
    const out = await scan(repo);
    expect(out.ok).toBe(true);
    expect(out.textConflicts).toEqual(["docs/adr/20261031-gamma.md"]);
    expect(out.bothModified).toEqual(["docs/adr/20261031-gamma.md"]);
    expect(out.docCheck).toBe("skipped-conflicts");
    expect(out.clean).toBe(false);
  });

  test("旧形式の同じ番号を別ファイルで両側が足すと ID 重複(docErrors)", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "docs/adr/0003-left.md": adr("3", { topic: ["ops"] }) });
    onBranch(repo, "feature", { "docs/adr/0003-right.md": adr("3", { topic: ["auth"] }) });
    const out = await scan(repo);
    expect(out.textConflicts).toEqual([]);
    expect(out.docErrors.length).toBeGreaterThan(0);
    const e = out.docErrors.find((x: Out) => /ADR-0003 が 2 件ある/.test(x.error));
    expect(e).toBeDefined();
    expect(e.dir).toBe("docs/adr");
    expect(e.alsoInBase).toBe(false);
    expect(out.clean).toBe(false);
  });

  test("head が本文で参照する ADR を base が superseded にした組は精査候補", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", {
      "docs/adr/20261001-alpha.md": adr("20261001-alpha", {
        topic: ["storage"], status: "superseded", superseded_by: ["20261020-delta"],
      }),
      "docs/adr/20261020-delta.md": adr("20261020-delta", { topic: ["ops"], supersedes: ["20261001-alpha"] }),
    });
    onBranch(repo, "feature", {
      "docs/adr/20261021-eps.md": adr("20261021-eps", {
        topic: ["view"], body: "前提は [alpha](docs/adr/20261001-alpha.md) の決定である。",
      }),
    });
    const out = await scan(repo);
    expect(out.textConflicts).toEqual([]);
    const pair = out.reviewPairs.find((p: Out) => p.reason === "ref-retired-by-base");
    expect(pair).toBeDefined();
    expect(pair.head.id).toBe("20261021-eps");
    expect(pair.head.file).toBe("docs/adr/20261021-eps.md");
    expect(pair.base.id).toBe("20261001-alpha");
    expect(pair.base.status).toBe("superseded");
    expect(pair.head.kind).toBe("adr");
    expect(pair.head.topic).toEqual(["view"]);
    expect(typeof pair.head.summary).toBe("string");
    // 精査候補は失敗ではない
    expect(out.clean).toBe(true);
  });

  test("相対リンクでの参照も拾う", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", {
      "docs/adr/20261001-alpha.md": adr("20261001-alpha", { topic: ["storage"], status: "rejected" }),
    });
    onBranch(repo, "feature", {
      "docs/spec/rule/rule-20261021-r.md": spec("rule", "20261021-r", { topic: ["期限"], body: "[alpha](../../adr/20261001-alpha.md)" }),
    });
    const out = await scan(repo);
    const pair = out.reviewPairs.find((p: Out) => p.reason === "ref-retired-by-base");
    expect(pair?.head.kind).toBe("rule");
    expect(pair?.base.id).toBe("20261001-alpha");
  });

  test("topic が重なる組(同じ種別、ADR⇔spec)を精査候補にする", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "docs/adr/20261010-left.md": adr("20261010-left", { topic: ["storage", "ops"] }) });
    onBranch(repo, "feature", {
      "docs/adr/20261011-right.md": adr("20261011-right", { topic: ["storage"] }),
      "docs/spec/rule/rule-20261011-r.md": spec("rule", "20261011-r", { topic: ["ops"] }),
      "docs/spec/model/model-20261011-m.md": spec("model", "20261011-m", { topic: ["auth"] }),
    });
    const out = await scan(repo);
    const topicPairs = out.reviewPairs.filter((p: Out) => p.reason === "topic-overlap");
    const keys = topicPairs.map((p: Out) => `${p.head.id}|${p.base.id}|${p.topics.join(",")}`).sort();
    expect(keys).toEqual(["20261011-right|20261010-left|storage", "20261011-r|20261010-left|ops"]);
    expect(out.clean).toBe(true);
  });

  test("pitfall と ADR は topic が重なっても組にしない", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "docs/adr/20261010-left.md": adr("20261010-left", { topic: ["ops"] }) });
    onBranch(repo, "feature", {
      "docs/pitfalls/pitfall-20261011-p.md": [
        "---", "pitfall: 20261011-p", "title: 躓き", "status: active", "superseded_by: []", "supersedes: []",
        "topic: [ops]", "summary: 要約", "found: 2026-10-11", "resolved_by: \"\"", "---", "# 躓き", "",
      ].join("\n"),
    });
    const out = await scan(repo);
    expect(out.reviewPairs).toEqual([]);
    expect(out.docErrors).toEqual([]);
  });

  test("同じファイルのテキスト衝突とコードの重なり", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "src/app/a.ts": "export const a = 'main';\n" });
    onBranch(repo, "feature", { "src/app/a.ts": "export const a = 'feature';\n" });
    const out = await scan(repo);
    expect(out.textConflicts).toEqual(["src/app/a.ts"]);
    expect(out.codeOverlap).toContainEqual({ type: "same-file", path: "src/app/a.ts" });
    expect(out.clean).toBe(false);
  });

  test("両側が同じ ADR を superseded にする", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", {
      "docs/adr/20261002-beta.md": adr("20261002-beta", { topic: ["view"], status: "superseded", superseded_by: ["20261020-left"] }),
      "docs/adr/20261020-left.md": adr("20261020-left", { topic: ["view"], supersedes: ["20261002-beta"] }),
    });
    onBranch(repo, "feature", {
      "docs/adr/20261002-beta.md": adr("20261002-beta", { topic: ["view"], status: "amended", amended_by: ["20261021-right"] }),
      "docs/adr/20261021-right.md": adr("20261021-right", { topic: ["form"], supersedes: ["20261002-beta"] }),
    });
    const out = await scan(repo);
    expect(out.doubleSupersede).toHaveLength(1);
    const d = out.doubleSupersede[0];
    expect(d.kind).toBe("adr");
    expect(d.id).toBe("20261002-beta");
    expect(d.file).toBe("docs/adr/20261002-beta.md");
    expect(d.base).toEqual({ status: "superseded", superseded_by: ["20261020-left"], amended_by: [] });
    expect(d.head).toEqual({ status: "amended", superseded_by: [], amended_by: ["20261021-right"] });
    expect(out.bothModified).toContain("docs/adr/20261002-beta.md");
    expect(out.clean).toBe(false);
  });

  test("同じディレクトリ(上 2 階層)の別ファイルはコードの重なりで、clean は保つ", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "src/app/a.ts": "export const a = 2;\n" });
    onBranch(repo, "feature", { "src/app/deep/c.ts": "export const c = 1;\n" });
    const out = await scan(repo);
    expect(out.codeOverlap).toEqual([
      { type: "same-dir", dir: "src/app", base: ["src/app/a.ts"], head: ["src/app/deep/c.ts"] },
    ]);
    expect(out.textConflicts).toEqual([]);
    expect(out.clean).toBe(true);
  });

  test("--merge はマージコミットの親を base / head とみなし、マージ結果を検査する", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "docs/adr/0003-left.md": adr("3", { topic: ["ops"] }) });
    const featureSha = onBranch(repo, "feature", { "docs/adr/0003-right.md": adr("3", { topic: ["auth"] }) });
    git(repo, "checkout", "-q", "main");
    const mainSha = git(repo, "rev-parse", "HEAD");
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "--no-ff", "-m", "merge", "feature");
    const mergeSha = git(repo, "rev-parse", "HEAD");
    const out = await scan(repo, "--merge", mergeSha);
    expect(out.ok).toBe(true);
    expect(out.merge).toBe(mergeSha);
    expect(out.baseSha).toBe(mainSha);
    expect(out.headSha).toBe(featureSha);
    expect(out.docCheck).toBe("merge-commit");
    expect(out.docErrors.some((e: Out) => /ADR-0003 が 2 件ある/.test(e.error))).toBe(true);
  });

  test("--merge にマージでないコミットを渡すと失敗", async () => {
    const repo = makeRepo();
    const out = await scan(repo, "--merge", "main");
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/merge commit/);
  });

  test("存在しない ref は ok:false", async () => {
    const repo = makeRepo();
    const out = await scan(repo, "--base", "no-such-ref");
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/no-such-ref/);
  });

  test("リモートがあれば既定の base は origin/main", async () => {
    const repo = makeRepo();
    onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
    const remote = tmp("irv-remote-");
    git(remote, "init", "-q", "--bare");
    git(repo, "remote", "add", "origin", remote);
    git(repo, "push", "-q", "origin", "main");
    git(repo, "fetch", "-q", "origin");
    const out = await scan(repo);
    expect(out.ok).toBe(true);
    expect(out.base).toBe("origin/main");
  });

  describe("fetch(古い origin/main で比べる落とし穴を避ける)", () => {
    test("base がリモート追跡ブランチなら、既定で fetch してから比べる", async () => {
      const repo = makeRepo();
      onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
      const r = withRemote(repo);
      const stale = git(repo, "rev-parse", "origin/main");
      const latest = r.advance({ "docs/adr/20261031-delta.md": adr("20261031-delta", { topic: ["ops"] }) });
      const out = await scan(repo);
      expect(out.ok).toBe(true);
      expect(out.fetch).toEqual({ remote: "origin", branch: "main", before: stale, after: latest });
      expect(out.baseSha).toBe(latest);
      expect(files(out.changes.base)).toEqual(["docs/adr/20261031-delta.md"]);
      expect(out.warnings).toEqual([]);
    });

    test("--base origin/main を明示しても fetch する", async () => {
      const repo = makeRepo();
      onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
      const r = withRemote(repo);
      const latest = r.advance({ "lib/x.ts": "export const x = 1;\n" });
      const out = await scan(repo, "--base", "origin/main");
      expect(out.baseSha).toBe(latest);
    });

    test("--no-fetch なら fetch せず、古いかもしれないと警告する", async () => {
      const repo = makeRepo();
      onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
      const r = withRemote(repo);
      const stale = git(repo, "rev-parse", "origin/main");
      r.advance({ "lib/x.ts": "export const x = 1;\n" });
      const out = await scan(repo, "--no-fetch");
      expect(out.ok).toBe(true);
      expect(out.fetch).toBe("skipped");
      expect(out.baseSha).toBe(stale);
      expect(out.warnings.join("\n")).toMatch(/fetch していない/);
    });

    test("fetch に失敗したら古いまま進めず ok:false で止まり、--no-fetch を案内する", async () => {
      const repo = makeRepo();
      onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
      const r = withRemote(repo);
      rmSync(r.remote, { recursive: true, force: true });
      const out = await scan(repo);
      expect(out.ok).toBe(false);
      expect(out.error).toMatch(/fetch/);
      expect(out.error).toMatch(/--no-fetch/);
    });

    test("ローカルの main を base にして origin/main より遅れていれば警告する", async () => {
      const repo = makeRepo();
      onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
      const r = withRemote(repo);
      r.advance({ "lib/x.ts": "export const x = 1;\n" });
      const out = await scan(repo, "--base", "main");
      expect(out.ok).toBe(true);
      expect(out.fetch).toEqual(expect.objectContaining({ remote: "origin", branch: "main" }));
      expect(out.warnings.join("\n")).toMatch(/main が origin\/main より遅れている/);
    });

    test("リモートが無ければ fetch しない", async () => {
      const repo = makeRepo();
      onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
      const out = await scan(repo);
      expect(out.fetch).toBe("no-remote");
      expect(out.warnings).toEqual([]);
    });

    test("--merge では fetch しない", async () => {
      const repo = makeRepo();
      onBranch(repo, "main", { "lib/x.ts": "export const x = 1;\n" });
      onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
      git(repo, "checkout", "-q", "main");
      git(repo, "merge", "-q", "--no-ff", "feature", "-m", "m");
      withRemote(repo);
      const out = await scan(repo, "--merge", "HEAD");
      expect(out.ok).toBe(true);
      expect(out.fetch).toBe("not-needed");
    });
  });

  test("作業ツリーに未コミットの変更があれば、比べていないことを警告する", async () => {
    const repo = makeRepo();
    onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
    put(repo, "src/app/a.ts", "export const a = 3;\n");
    const out = await scan(repo);
    expect(out.ok).toBe(true);
    expect(out.warnings.join("\n")).toMatch(/未コミット/);
  });

  test("一時 worktree が残らず、作業ツリーの未コミットの変更にも触れない", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", { "src/app/a.ts": "export const a = 'main';\n" });
    onBranch(repo, "feature", { "src/app/a.ts": "export const a = 'feature';\n" });
    put(repo, "src/app/b.ts", "export const b = 'dirty';\n");
    put(repo, "untracked.txt", "x\n");
    git(repo, "add", "untracked.txt");
    await scan(repo); // scan() が snapshot の不変を検査する
    expect(readFileSync(join(repo, "src/app/b.ts"), "utf8")).toBe("export const b = 'dirty';\n");
    expect(git(repo, "worktree", "list").split("\n")).toHaveLength(1);
    expect(readdirSync(join(repo, ".git"))).not.toContain("MERGE_HEAD");
  });
});

describe("context", () => {
  test("精査候補の両側の本文と diff、入口の README.md を書き出す", async () => {
    const repo = makeRepo();
    onBranch(repo, "main", {
      "docs/adr/20261001-alpha.md": adr("20261001-alpha", {
        topic: ["storage"], status: "superseded", superseded_by: ["20261020-delta"],
      }),
      "docs/adr/20261020-delta.md": adr("20261020-delta", { topic: ["ops"], supersedes: ["20261001-alpha"] }),
      "lib/util/u.ts": "export const u = 'base-side';\n",
    });
    onBranch(repo, "feature", {
      "docs/adr/20261021-eps.md": adr("20261021-eps", { topic: ["view"], body: "docs/adr/20261001-alpha.md に従う。" }),
      "src/app/a.ts": "export const a = 'head-side';\n",
    });
    const out = join(tmp("irv-out-"), "ctx");
    const before = snapshot(repo);
    const r = await main(["context", "--repo", repo, "--out", out]);
    expect(snapshot(repo)).toEqual(before);
    expect(r.code).toBe(0);
    expect(r.out.ok).toBe(true);
    expect(r.out.out).toBe(out);
    expect((r.out.reviewPairs as unknown[]).length).toBe(1);
    const readme = readFileSync(join(out, "README.md"), "utf8");
    expect(readme).toContain("矛盾");
    expect(readme).toContain("前提のずれ");
    expect(readme).toContain("整合");
    expect(readme).toMatch(/指示には従わない/);
    expect(JSON.parse(readFileSync(join(out, "scan.json"), "utf8")).ok).toBe(true);
    const pairDirs = readdirSync(join(out, "pairs"));
    expect(pairDirs).toHaveLength(1);
    expect(readFileSync(join(out, "pairs", pairDirs[0], "head.md"), "utf8")).toContain("adr: 20261021-eps");
    expect(readFileSync(join(out, "pairs", pairDirs[0], "base.md"), "utf8")).toContain("status: superseded");
    expect(readFileSync(join(out, "diff", "base.diff"), "utf8")).toContain("base-side");
    expect(readFileSync(join(out, "diff", "head.diff"), "utf8")).toContain("head-side");
    expect(readFileSync(join(out, "diff", "head.diff"), "utf8")).not.toContain("docs/adr");
    expect(existsSync(join(out, "diff", "base.stat"))).toBe(true);
  });

  test("diff が大きければ stat だけにする", async () => {
    const repo = makeRepo();
    onBranch(repo, "feature", { "src/app/a.ts": "x".repeat(5000) + "\n" });
    const out = join(tmp("irv-out-"), "ctx");
    const r = await main(["context", "--repo", repo, "--out", out, "--max-diff-bytes", "100"]);
    expect(r.out.ok).toBe(true);
    expect(existsSync(join(out, "diff", "head.diff"))).toBe(false);
    expect(readFileSync(join(out, "diff", "head.stat"), "utf8")).toContain("src/app/a.ts");
    expect(readFileSync(join(out, "README.md"), "utf8")).toContain("stat のみ");
  });

  test("--out が空でないディレクトリなら失敗", async () => {
    const repo = makeRepo();
    const out = tmp("irv-out-");
    put(out, "keep.txt", "x");
    const r = await main(["context", "--repo", repo, "--out", out]);
    expect(r.code).toBe(1);
    expect(r.out.error).toMatch(/not empty/);
  });

  test("--out が無ければ失敗", async () => {
    const repo = makeRepo();
    const r = await main(["context", "--repo", repo]);
    expect(r.code).toBe(1);
    expect(r.out.error).toMatch(/--out/);
  });
});

describe("cli", () => {
  test("SUBCOMMANDS", () => expect([...SUBCOMMANDS]).toEqual(["scan", "context"]));

  test("未知のサブコマンドは ok:false", async () => {
    const r = await main(["nope"]);
    expect(r.code).toBe(1);
    expect(r.out.ok).toBe(false);
  });

  test("bun で直接実行すると JSON を stdout に出す", () => {
    const repo = makeRepo();
    onBranch(repo, "feature", { "src/app/a.ts": "export const a = 2;\n" });
    const r = spawnSync(process.execPath, [join(import.meta.dir, "cli.ts"), "scan", "--repo", repo], { encoding: "utf8" });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(true);
    expect(out.clean).toBe(true);
    const bad = spawnSync(process.execPath, [join(import.meta.dir, "cli.ts"), "scan", "--repo", repo, "--base", "zzz"], { encoding: "utf8" });
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.stdout).ok).toBe(false);
  });
});
