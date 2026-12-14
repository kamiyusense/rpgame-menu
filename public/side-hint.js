// 大きい画面の上の帯に出す案内「※右上のサイドバーを展開で画面が開きます」。
// 右の棚（右サイドバーの RPGameMenu）が出ていないときだけ出す。出ていると分かったら、すぐ消す。
// 出ていないと分かっても、すぐには出さない（SIDE_HINT_DELAY_MS 待つ）。開け閉めの途中や、立ち上がってすぐに、ちらちら出たり消えたりしない。

/** 案内の文。9言語の辞書に訳がある。 */
export const SIDE_HINT_TEXT = '※右上のサイドバーを展開で画面が開きます'
/** 右の棚が「いる」と裏方へ知らせる間（ms）。裏方の src/shelf-seen.js も使う。 */
export const SHELF_BEAT_MS = 4000

/** 出ていないと分かってから案内を出すまでの待ち（ms）。 */
export const SIDE_HINT_DELAY_MS = 3000

/**
 * show() / hide()：案内を出す・消す。
 * 戻り値：{ set(open)（右の棚が出ているか）, pause()（窓が隠れた）, resume()（窓が見えた）, stop() }。はじめは消えたまま。
 *
 * 窓が隠れている間（最小化など）は、案内を消して出さない。Orca は窓の backgroundThrottling を切っていないので、
 * 隠れて5分ほどたつとタイマーが1分に1回ほどに間引かれ、右の棚の「いる」が裏方へ届かず「いない」になることがある。
 * そのまま見えるようにすると、右の棚が知らせ直すまでの一瞬だけ案内が出てしまう。
 * 見えたら（resume）待ち直す：最後に分かっているのが「いない」なら、そこから SIDE_HINT_DELAY_MS 待ってから出す。
 * その間に右の棚の「いる」が届けば出さない。
 */
export function createSideHint({ show, hide, delayMs = SIDE_HINT_DELAY_MS, wait = (f, ms) => setTimeout(f, ms), clear = (t) => clearTimeout(t) }) {
  let timer = null
  let shown = false
  let paused = false
  let lastOpen = true // まだ何も分からないうちは、出ているとみなす（案内を出さない）
  const stopTimer = () => {
    if (timer !== null) clear(timer)
    timer = null
  }
  const hideNow = () => {
    stopTimer()
    if (shown) {
      shown = false
      hide()
    }
  }
  const startWait = () => {
    if (paused || shown || timer !== null) return
    timer = wait(() => {
      timer = null
      shown = true
      show()
    }, delayMs)
  }
  return {
    set(open) {
      lastOpen = Boolean(open)
      if (lastOpen) hideNow()
      else startWait()
    },
    pause() {
      paused = true
      hideNow()
    },
    resume() {
      if (!paused) return
      paused = false
      if (!lastOpen) startWait()
    },
    stop: stopTimer
  }
}
