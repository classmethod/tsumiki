/**
 * 文書の集合(ADR / 仕様 / 躓き)に共通する検査。**ファイル系を触らない純粋関数**である。
 *
 * 各 skill の `check.ts` がディレクトリを読んで `DocRecord` の並びを作り、ここに渡す。
 * 統合の精査(試しマージした一時 worktree の検査)も同じ関数を使う。
 *
 * 見るもの:
 *
 * 1. front matter が在り、各種の規則(`validate*Meta`)を満たす
 * 2. ファイル名が規則どおりで、ファイル名の ID と front matter の ID が一致する
 * 3. 同じ種別の中で ID が重複しない(新形式なら同日・同 slug、旧形式なら同じ番号)
 * 4. 関係リストの参照先が同じ種別に実在し、自分自身を指さない
 * 5. 参照が逆向きにも書かれている(片側だけの申告を許さない)
 * 6. `from: user` の文書が既存の文書を変えるときは amended ではなく superseded で書く
 *
 * ## 限界(先に書く)
 *
 * **申告どうしの整合しか見ていない。** `status: accepted` が正しいか、要約が本文と合っているかは
 * 1バイトも見ていない。申告そのものが嘘なら、この検査は全部緑のままである。
 */

/** 検査・統合の精査に渡す1文書分の情報。ID と関係リストは `normalizeId` の正規形。 */
export interface DocRecord {
  /** 種別(`adr` / `pitfall` / 仕様の種別名)。関係リストは同じ種別の中だけを指す。 */
  kind: string;
  /** 検査したディレクトリからの相対パス。 */
  file: string;
  /** ファイル名から読んだ ID(正規形)。ファイル名がどちらの形にも合わなければ `null`。 */
  fileId: string | null;
  /** front matter の ID(正規形)。front matter が無い・壊れていれば `null`。 */
  id: string | null;
  /** 表示用の ID(旧番号は4桁ゼロ埋め)。 */
  displayId: string | null;
  hasFrontmatter: boolean;
  title: string | null;
  status: string | null;
  /** ADR と仕様だけが持つ。躓きは `null`。 */
  from: string | null;
  supersedes: string[];
  superseded_by: string[];
  amended_by: string[];
  topic: string[];
  summary: string | null;
  /** front matter の誤り(日本語の文。ファイル名は付いていない)。 */
  errors: string[];
}

export interface CheckOptions {
  /** 正規形の ID から、誤りの文に出す名前(`ADR-0012` / `model-20261031-x`)を作る。 */
  label: (kind: string, id: string) => string;
  /** ファイル名の規則の説明(誤りの文に出す)。 */
  fileRule: (kind: string) => string;
  /** front matter が無いときに案内する見本の場所。 */
  sampleHint: string;
}

const RELATION_KEYS = ["superseded_by", "amended_by", "supersedes"] as const;

/** 文書の集合を検査し、問題の一覧(日本語の文。先頭はファイルのパス)を返す。 */
export function checkRecords(records: readonly DocRecord[], options: CheckOptions): string[] {
  const errors: string[] = [];
  const { label } = options;

  for (const record of records) {
    if (!record.hasFrontmatter) {
      errors.push(`${record.file}: front matter が無い。形は ${options.sampleHint} に倣うこと`);
    }
    for (const error of record.errors) errors.push(`${record.file}: ${error}`);
    if (record.fileId === null) {
      errors.push(`${record.file}: ファイル名は ${options.fileRule(record.kind)} にすること`);
    } else if (record.id !== null && record.id !== record.fileId) {
      errors.push(
        `${record.file}: front matter の ID は ${record.displayId ?? record.id} だが、ファイル名の ID は ${label(record.kind, record.fileId)} である。どちらかが間違っている(ファイル名を変えると外からのリンクが切れるので、通常は front matter を直す)`,
      );
    }
  }

  const kinds = [...new Set(records.map((record) => record.kind))];
  for (const kind of kinds) {
    const withId = records.filter(
      (record): record is DocRecord & { id: string } => record.kind === kind && record.id !== null,
    );

    const byId = new Map<string, (DocRecord & { id: string })[]>();
    for (const record of withId) byId.set(record.id, [...(byId.get(record.id) ?? []), record]);
    for (const [id, same] of byId) {
      if (same.length < 2) continue;
      errors.push(
        `${label(kind, id)} が ${String(same.length)} 件ある(${same.map((record) => record.file).join(", ")})。ID は種別の中で一意にすること(新形式なら slug を変える)`,
      );
    }

    const find = (id: string): (DocRecord & { id: string }) | undefined => byId.get(id)?.[0];

    for (const record of withId) {
      const here = record.id;
      for (const key of RELATION_KEYS) {
        for (const other of record[key]) {
          if (other === here) {
            errors.push(`${record.file}: ${key} が自分自身(${label(kind, here)})を指している`);
            continue;
          }
          if (find(other) === undefined) {
            errors.push(`${record.file}: ${key} が ${label(kind, other)} を指しているが、そんな文書は無い`);
          }
        }
      }

      for (const key of ["superseded_by", "amended_by"] as const) {
        for (const other of record[key]) {
          const found = find(other);
          if (found === undefined || other === here || found.supersedes.includes(here)) continue;
          errors.push(
            `${label(kind, here)} は ${key} に ${label(kind, other)} を挙げているのに、${label(kind, other)} の supersedes に ${label(kind, here)} が無い。相手側の supersedes に足すこと`,
          );
        }
      }
      for (const other of record.supersedes) {
        const found = find(other);
        if (found === undefined || other === here) continue;
        if (found.superseded_by.includes(here) || found.amended_by.includes(here)) continue;
        errors.push(
          `${label(kind, here)} は supersedes に ${label(kind, other)} を挙げているのに、${label(kind, other)} の superseded_by / amended_by のどちらにも ${label(kind, here)} が無い。置き換えたなら相手の superseded_by に、一部を引き直しただけなら相手の amended_by に足すこと`,
        );
      }

      // `from: user` の文書が既存の文書を変えるときは、一部の変更でも丸ごと置き換える。
      // (却下・否認の文書が後に覆された記録は amended_by に書くので、amended のときだけ見る。)
      if (record.status === "amended") {
        for (const other of record.amended_by) {
          if (find(other)?.from !== "user") continue;
          errors.push(
            `${label(kind, here)} は amended_by に ${label(kind, other)}(from: user)を挙げている。ユーザの要求による変更は丸ごと置き換えるので、${label(kind, here)} を status: superseded にし、${label(kind, other)} を superseded_by へ移すこと`,
          );
        }
      }
    }
  }

  return errors;
}
