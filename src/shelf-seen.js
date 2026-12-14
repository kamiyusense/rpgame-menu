// 右の棚（右サイドバーの RPGameMenu）が今出ているかを、裏方が覚える。
// Orca には「右サイドバーが開いているか」をきく道具がない。けれど Orca は、右サイドバーが閉じているとき・
// ほかのタブを出しているときは、右の棚の画面を消す（retainWhenHidden を付けていないパネルは残さない）。
// そこで、右の棚の画面は出ている間だけ SHELF_BEAT_MS ごとに「いる」と知らせ、消えるとき（pagehide）に「いない」と知らせる。
// 裏方は、知らせが SHELF_GONE_MS 来なければ「いない」にする（消えるときの知らせが届かなかったときのため）。
// 右の棚の画面は開くたびに印（id）を作って添える。「いない」は、いちばん新しく「いる」と言った画面のものだけきく。
// 閉じてすぐ開き直したとき、前の画面の「いない」が今の画面の「いる」より後に届いても、出ているままにする。

import { SHELF_BEAT_MS } from '../public/side-hint.js'

export { SHELF_BEAT_MS }
/** この間「いる」の知らせが来なければ、右の棚は出ていないとみなす（ms）。知らせの間の2回分より長く。 */
export const SHELF_GONE_MS = 10000
/** 印の長さの上限。これより長いもの・文字でないものは印なしとして扱う。 */
export const SHELF_ID_MAX = 64

/** 知らせに添えられた印を、使える形にする（文字で 1〜SHELF_ID_MAX 文字。ほかは null）。 */
export function shelfIdOf(v) {
  return typeof v === 'string' && v.length > 0 && v.length <= SHELF_ID_MAX ? v : null
}

/**
 * onChange(open)：出ている・いないが変わったときだけ呼ぶ。
 * 戻り値：{ beat(id)（いる）, gone(id)（いない）, open（いまの値）, stop()（待ちを消す） }。
 */
export function createShelfSeen({ onChange = () => {}, goneMs = SHELF_GONE_MS, wait = (f, ms) => setTimeout(f, ms), clear = (t) => clearTimeout(t) } = {}) {
  let open = false
  let timer = null
  let lastId = null
  const stopTimer = () => {
    if (timer !== null) clear(timer)
    timer = null
  }
  const set = (v) => {
    if (open === v) return
    open = v
    onChange(v)
  }
  return {
    beat(id = null) {
      lastId = shelfIdOf(id)
      stopTimer()
      timer = wait(() => {
        timer = null
        set(false)
      }, goneMs)
      set(true)
    },
    gone(id = null) {
      // ほかの画面（前に開いていた画面）の「いない」はきかない。
      if (open && lastId !== null && shelfIdOf(id) !== lastId) return
      stopTimer()
      set(false)
    },
    get open() {
      return open
    },
    stop: stopTimer
  }
}
