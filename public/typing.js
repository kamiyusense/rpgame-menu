// 「ことばで返事」の入力の受け方。
// 日本語の変換中（composition）は、下書きにも入れず、画面も描き直さない。確定（compositionend）してから入れる。
// 変換中に描き直すと、入力欄が作り直されて書きかけがこわれる（「げ」が「gえ」になる）。
// 1文字でも書いたら選択肢の ▶ を消し「▶ 書いたことばを送る」に替える、は今までどおり（書き始めと消し終わりだけ描き直す）。

/**
 * app：createApp の戻り値（draft(dk)・draw()・flush() を使う）。
 * 戻り値：{ composing, hold, start, end(target), input(target, isComposing) }。
 */
export function createTyping(app) {
  let composing = false
  const take = (target) => {
    const dk = target?.dataset?.dk
    if (!dk) return
    const d = app.draft(dk)
    const had = Boolean(d.text.trim())
    d.text = String(target.value ?? '')
    if (had !== Boolean(d.text.trim())) app.draw()
  }
  return {
    get composing() {
      return composing
    },
    /** 画面の描き直しを待たせるか（変換中は待たせる）。 */
    hold: () => composing,
    start() {
      composing = true
    },
    end(target) {
      composing = false
      take(target)
      // 変換中に待たせた描き直し（8秒ごとの読み直しなど）を、ここでまとめて1回。
      app.flush()
    },
    input(target, isComposing = false) {
      if (isComposing || composing) return
      take(target)
    }
  }
}
