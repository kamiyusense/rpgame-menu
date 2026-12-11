// スマホでつなぐ QR と URL を「出しっぱなしにしない」ための小さな部品と、URL を写す手助け。
//   - 出すのは「スマホでつなぐ」「表示する」を押したときだけ。
//   - 「隠す」を押す・せっていを離れる・1分たつ、のどれかで隠す（鍵つき URL を画面と覚えから消す）。

export const PHONE_REVEAL_MS = 60_000

/**
 * 表示の見張り。onHide(reason) は隠れたときに1回呼ばれる（reason：'close'・'leave'・'timeout'・'off'）。
 * setTimer・clearTimer はテストで差し替えられる。
 */
export function createPhoneReveal({ ms = PHONE_REVEAL_MS, setTimer = setTimeout, clearTimer = clearTimeout, onHide = () => {} } = {}) {
  let shown = false
  let timer = null
  const stopTimer = () => {
    if (timer !== null) clearTimer(timer)
    timer = null
  }
  const hide = (reason = 'close') => {
    stopTimer()
    if (!shown) return false
    shown = false
    onHide(reason)
    return true
  }
  return {
    /** 出す（出ていれば1分を数え直す）。 */
    show() {
      stopTimer()
      shown = true
      timer = setTimer(() => {
        timer = null
        hide('timeout')
      }, ms)
    },
    hide,
    /** 画面のページが変わった。せってい以外なら隠す。 */
    page(name) {
      if (name !== 'settings') return hide('leave')
      return false
    },
    get shown() {
      return shown
    }
  }
}

/** 画面の覚え（ui.phone）から鍵つき URL を消した写しを返す。 */
export function withoutSecrets(status) {
  if (!status || typeof status !== 'object') return status
  const { localUrl: _l, remoteUrl: _r, ...rest } = status
  return rest
}

/**
 * 文字を写す。Orca の画面の中では navigator.clipboard が断られることがあるので、
 *   1) navigator.clipboard.writeText → 2) 見えない入れ物を選んで document.execCommand('copy') → 3) 画面の URL の文字を選んだ状態にする
 * の順で試す。返すもの：'copied'（写せた）・'selected'（選んだので Ctrl+C で写せる）・'failed'。
 */
export async function copyText(text, { doc = globalThis.document, nav = globalThis.navigator, selectId = 'phoneUrl' } = {}) {
  const s = String(text ?? '')
  if (!s) return 'failed'
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(s)
      return 'copied'
    }
  } catch {}
  try {
    if (doc?.createElement && typeof doc.execCommand === 'function') {
      const box = doc.createElement('textarea')
      box.value = s
      box.setAttribute('readonly', '')
      box.setAttribute('aria-hidden', 'true')
      box.className = 'phone-copy-box'
      doc.body.appendChild(box)
      box.select()
      let ok = false
      try {
        ok = doc.execCommand('copy') === true
      } finally {
        box.remove()
      }
      if (ok) return 'copied'
    }
  } catch {}
  try {
    const field = doc?.getElementById?.(selectId)
    if (field && typeof field.select === 'function') {
      field.focus?.()
      field.select()
      return 'selected'
    }
  } catch {}
  return 'failed'
}

/** 写した結果を、だれでも分かる短い言葉にする。 */
export function copyNote(result, what = 'URL') {
  if (what === 'コマンド') {
    if (result === 'copied') return 'コマンドをコピーしました。'
    if (result === 'selected') return 'コマンドを選びました。Ctrl+C（Mac は ⌘+C）で写せます。'
    return 'コピーできませんでした。コマンドの文字を選んで写してください。'
  }
  if (result === 'copied') return 'URL をコピーしました。'
  if (result === 'selected') return 'URL を選びました。Ctrl+C（Mac は ⌘+C）で写せます。'
  return 'コピーできませんでした。URL の文字を選んで写してください。'
}

/**
 * aria-modal="true" の窓の中で Tab を回す（窓の外へ手元を出さない）。
 *   items：窓の中の押せる部品（並び順）。active：いまの手元。shift：Shift+Tab か。
 *   戻り値：手元を移す先（移さなくてよいとき＝ふつうの Tab に任せるときは null）。
 */
export function trapTabTarget(items, active, shift = false) {
  const list = Array.isArray(items) ? items.filter(Boolean) : []
  if (!list.length) return null
  const i = list.indexOf(active)
  if (i === -1) return shift ? list[list.length - 1] : list[0]
  if (!shift && i === list.length - 1) return list[0]
  if (shift && i === 0) return list[list.length - 1]
  return null
}

/** ペアリングコードの残り秒数（1秒より下にはしない。切れていれば 0）。 */
export function pairSecondsLeft(expiresAt, now = Date.now()) {
  const ms = Number(expiresAt) - Number(now)
  return Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.ceil(ms / 1000)) : 0
}

/**
 * 残り秒数のうち、読み上げで知らせる区切り（出た直後・残り30秒・残り10秒）。それ以外は ''（毎秒は読ませない）。
 *   said：前に知らせた区切り。同じ区切りは2回知らせない。
 */
export function pairAnnounce(sec, ttl, said = '') {
  const s = Number(sec)
  if (!(s > 0)) return ''
  const mark = s <= 10 ? '10' : s <= 30 ? '30' : s >= Number(ttl) - 1 ? 'start' : ''
  return mark && mark !== said ? mark : ''
}

/**
 * 届いたスマホ設定の知らせから、出しているペアリングコードが使われたかを見る。
 *   裏方が pairUsed: true を返す、または、つながっている機器の数（sessionCount）がコードを出したときより増えたら「使われた」。
 */
export function pairUsedBy(status, pair) {
  if (!pair || typeof pair !== 'object' || !pair.code) return false
  if (status?.pairUsed === true) return true
  const now = Number(status?.sessionCount)
  const then = Number(pair.sessions)
  return Number.isInteger(now) && Number.isInteger(then) && pair.sessions !== null && now > then
}
