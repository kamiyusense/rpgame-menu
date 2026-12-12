// はじめて使う人に、大きい画面を開いて見せる（開けるまで、起動ごとに1回・全部で FIRST_RUN_TRIES 回まで）。
// 印はこのプラグインの保存場所（orca.storage）の FIRST_RUN_KEY：
//   { v, opened: true }（開けた。もう開かない。人が閉じたら閉じたまま）・{ v, opened: false, tries }（試している途中）・
//   { v, opened: false, earlier: true }（前から使っている人）。
// 「はじめてか」を決めたら、すぐに「試している」印を書く。起動中に裏方が prefs・last などを保存しても、
// 次の起動で「前から使っている人」と取り違えない（開けなかったときに、次の起動でもう一度試せる）。
// 前の版から使っている人（保存場所に前からの覚えがある人）には開かない。印だけ付ける。
// 右の棚は開かない：プラグインが Orca に頼めるのは「右の棚の開け閉めの切り替え」だけで、今開いているか・どのタブかは分からない。
//   押すと、開いている人の棚を閉じてしまうことがあり、開いても出るのは最後に見たタブなので。

/** 出した印の鍵。 */
export const FIRST_RUN_KEY = 'firstRun'
/** 前の版から使っている人の保存場所にある鍵（どれかがあれば、はじめてではない）。 */
export const EARLIER_KEYS = Object.freeze(['prefs', 'last', 'orcaLang', 'phone'])
/** 起動してから開くまでの待ち（Orca の画面が立ち上がるのを待つ）。 */
export const FIRST_RUN_DELAY_MS = 3000
/** 開けなかったときに試す回数（起動ごとに1回）。これを超えたら、もう試さない。 */
export const FIRST_RUN_TRIES = 2

/**
 * 作る道具（orca plugin test・check）やテストの中では動かさない（本物の場所にフォルダを作らない・何も開かない）。
 * forced：テストが、この動きそのものを試すとき。
 */
export function firstRunAllowed(env = process.env, forced = false) {
  if (forced) return true
  return !env.ORCA_PLUGIN_TEST_ROOT && !env.NODE_TEST_CONTEXT
}

/**
 * 今回の起動で開くか：'first'（開く。試している印を書いた）・'done'（開けた・試し終えた）・
 * 'earlier'（前から使っている。印だけ付ける）・'unreadable'（保存場所が読めない・書けない）。
 * 裏方が保存場所に何か書く前、パネルの頼みを受け付ける前（起動のいちばん初め）に呼ぶ。
 */
export async function firstRunCheck({ get, set, now = () => Date.now() }) {
  try {
    const mark = await get(FIRST_RUN_KEY)
    if (mark) {
      const tries = Number(mark.tries)
      // 回数の無い印（開けた・前から使っている・形が分からない）は、もう試さない。
      if (mark.opened || mark.earlier || !Number.isInteger(tries) || tries >= FIRST_RUN_TRIES) return 'done'
      await set(FIRST_RUN_KEY, { v: 1, at: now(), opened: false, tries: tries + 1 })
      return 'first'
    }
    let earlier = false
    for (const k of EARLIER_KEYS) if ((await get(k)) != null) earlier = true
    if (earlier) {
      await set(FIRST_RUN_KEY, { v: 1, at: now(), opened: false, earlier: true })
      return 'earlier'
    }
    await set(FIRST_RUN_KEY, { v: 1, at: now(), opened: false, tries: 1 })
    return 'first'
  } catch {
    return 'unreadable'
  }
}

/** 大きい画面を開けたときの印（もう開かない）。 */
export const openedMark = (now = Date.now()) => ({ v: 1, at: now, opened: true })
