export type BotCommand =
  | { type: "import"; body: string }
  | { type: "candidates" }
  | { type: "status" }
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

  if (new RegExp(`^(ヘルプ|help|使い方)${CMD_END}`, "i").test(text)) {
    return { type: "help" };
  }

  return { type: "none", text };
}

export const HELP_TEXT = `日程調整ボットの使い方

・取り込み
  「取り込み」のあとに、各メンバーの空き文面を貼り付けてください。
  ※書いていない日は「不可」です（行ける日だけ書けばOK）。
  ※PM・夜・○時以降も、その日は空きとして数え、候補に時間の注釈を付けます。

・候補
  現在の候補日を再表示します。

・状況
  誰が何件提出済みかを表示します。

・通常メッセージ
  空きの変更（例: 「4/12は厳しいかも」）を送ると、案を再構成して返信します。`;
