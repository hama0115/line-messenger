export type BotCommand =
  | { type: "import"; body: string }
  | { type: "candidates" }
  | { type: "status" }
  | { type: "confirm" }
  | { type: "reset" }
  | { type: "help" }
  | { type: "none"; text: string };

const MENTION_PREFIX = /^(?:@[^\s　]+[\s　]+)+/;

/** Boundary after a command token (JS \b does not work after Japanese). */
const CMD_END = "(?=$|[\\s　:：])";

export function parseCommand(rawText: string): BotCommand {
  const text = rawText.replace(MENTION_PREFIX, "").trim();

  if (new RegExp(`^(取り込み|インポート|import)${CMD_END}`, "i").test(text)) {
    const body = text
      .replace(new RegExp(`^(取り込み|インポート|import)[:：\\s　]*`, "i"), "")
      .trim();
    return { type: "import", body };
  }

  if (new RegExp(`^(候補|候補日|candidates?)${CMD_END}`, "i").test(text)) {
    return { type: "candidates" };
  }

  if (new RegExp(`^(状況|ステータス|status)${CMD_END}`, "i").test(text)) {
    return { type: "status" };
  }

  if (
    new RegExp(
      `^(いったん確定|一旦確定|とりあえず確定|確定|confirm)${CMD_END}`,
      "i"
    ).test(text)
  ) {
    return { type: "confirm" };
  }

  if (new RegExp(`^(リセット|初期化|reset)${CMD_END}`, "i").test(text)) {
    return { type: "reset" };
  }

  if (new RegExp(`^(ヘルプ|help|使い方)${CMD_END}`, "i").test(text)) {
    return { type: "help" };
  }

  return { type: "none", text };
}

/** Short help for LINE group chat. Longer guide: docs/使い方.md */
export const HELP_TEXT = `日程調整ボットの使い方

【使い分け】
・大きく登録／作り直し →「取り込み」
・自分の1日だけ変更 → 普通にメッセージ
・他人の分を直す →「取り込み」（その人の行だけ・全日分）
・いまの案 →「候補」／提出状況 →「状況」
・うまくいった状態のバックアップ →「いったん確定」（取り込み用の文を返す）
・データ消し直し →「リセット」（このグループだけ）

【取り込み】
取り込み
名前: 1/4~1/10 OK
名前: 1/5は夜から、1/8は一日空いてる

※名前は LINE のプロフィール名で
※日付は必ず 月/日（NG:「5と6は夜から」／OK:「11/5~6は夜から」）
※その人は「書いた日だけ」が空き。書いてない日は不可
※取り込みはその人の空きを全部書き直し（1日だけ直す用途ではない）
※PM・夜・○時以降もその日は空き＋時間の注釈

【通常メッセージの例】
1/8はダメになった
1/5は仕事入ったから夜なら行ける
11/5~6は夜からなら行ける

詳しい説明はリポジトリの docs/使い方.md を見てください。`;
