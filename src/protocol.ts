// パネル・画面と裏方の約束ごと（public/shelf.js・public/screen.js・public/party-app.js・src/worker.ts が使う）。
export {}

export type PartyState = {
  /** ユーザー待ち（まだ送っていない）の数。読めていなければ null。 */
  waiting: number | null
  theme: string
  /** Orca を読めなかったときの理由。 */
  error: string | null
  /** 送った記録を読めないとき（送らない）の理由。 */
  recordError: string | null
}

type Json = import('orca').JsonValue
type Obj = { [key: string]: Json }

declare module 'orca' {
  interface PluginRequests {
    /** 小さい様子（状態バー用）。 */
    'rpg.state': { output: import('./protocol').PartyState }
    /** カード（答えのカード。desk.view の形）。 */
    'rpg.view': { output: Obj }
    /** 全体図（読むだけ）。 */
    'rpg.zu': { output: Obj }
    /** パーティの様子（右の棚と大きい画面が同じものを読む。src/party.js の buildParty）。 */
    'rpg.party': { input?: Obj; output: Obj }
    /** いま見ているもの（ページ・仲間・質問・話し中）。input があれば変えて、2つの画面へ rpg.nav を送る。 */
    'rpg.nav': { input?: Obj; output: Obj }
    /** 大きい画面を開いて（前に出して）、そのページへ。 */
    'rpg.open': { input?: Obj; output: Obj }
    'rpg.next': { input?: Obj; output: Obj }
    /** 人ごとの覚え。input があれば重ねて保存する。 */
    'rpg.prefs': { input?: Obj; output: Obj }
    /** 会話ログ（最後の数行。読むだけ）。 */
    'rpg.log': { input: { bot: string }; output: Obj }
    /** 本物の Orca のチャットへ画面を切り替える。 */
    'rpg.talk': { input: { bot: string }; output: Obj }
    /** ボットなしの作業員の端末タブを開く（見るだけ）。 */
    'rpg.openWorker': { input: { terminal?: string; worktreeId?: string }; output: Obj }
    /** ボットのアイコン（Orca のボットの家の avatar.png）。 */
    'rpg.icon': { input: { bot: string }; output: Obj }
    /** 答えを送る（読み直してから1回だけ）。 */
    'rpg.answer': { input: Obj; output: Obj }
    /** 色を変える（設定の theme）。 */
    'rpg.setTheme': { input: { theme: string }; output: { theme: string } }
    /** スマホで見る設定の取得・変更・鍵の表示／作り直し。 */
    'rpg.phone': { input?: Obj; output: Obj }
    /** 右の棚が出ている（右の棚の画面から SHELF_BEAT_MS ごと）。{ gone: true } は消えるとき。 */
    'rpg.shelfHere': { input?: Obj; output: Obj }
    /** 右の棚が今出ているか（大きい画面が開いたときに読む）。 */
    'rpg.shelfOpen': { output: { open: boolean } }
  }
  interface PluginPanelEvents {
    /** 読み直した・色が変わったときに、開いている画面へ。 */
    'rpg.changed': import('./protocol').PartyState
    /** いま見ているものが変わった（2つの画面でそろえる）。 */
    'rpg.nav': Obj
    /** 覚えが変わった。 */
    'rpg.prefs': Obj
    /** スマホで見る設定が変わった（鍵は含めない）。 */
    'rpg.phone': Obj
    /** 右の棚が出ている・いないが変わった（大きい画面の上の帯の案内）。 */
    'rpg.shelf': { open: boolean }
  }
}
