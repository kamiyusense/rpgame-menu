// 大きい画面の描き直し。screen.js から呼ぶ。DOM の使い方を小さくして、node のテストでまねできるようにしてある。
// ・きめること で同じ質問（鍵＋版）の入力欄が出ているときは、入力欄（textarea）を作り直さず、まわりの部品だけ差し替える
//   （日本語の変換中に作り直すと「げ」が「gえ」になる）。
// ・右の列を描き直しても、「なかま」の小窓のスクロールの位置を保つ（8秒ごとの描き直しで先頭へ戻っていた）。
import { decideParts, DECIDE_PARTS, page, place, side, useLang } from './party-ui.js'
import { pageLabel, pickBot } from './party-core.js'
import { SIDE_HINT_TEXT } from './side-hint.js'
import { t } from './i18n/index.js'

/** 部品ごとに、最後に入れた HTML（同じなら差し替えない）。 */
const lastHtml = new WeakMap()
/** 前と同じ中身なら入れ直さない（8秒ごとの描き直しで、手元と乗せているミニカードを消さない）。 */
function put(el, html) {
  if (lastHtml.get(el) === html && el.innerHTML !== '') return
  el.innerHTML = html
  lastHtml.set(el, html)
}

/**
 * doc：document（か、getElementById・querySelector・activeElement を持つまね）。
 * 戻り値：{ kept }（入力欄をそのまま残したら true）。
 */
export function renderScreen(doc, st, nav, ui) {
  const $ = (id) => doc.getElementById(id)
  // 描く前に画面の言葉を決め、html の lang もそろえる（読み上げ・字の形のため）。
  const lang = useLang(st)
  if (doc.documentElement && doc.documentElement.lang !== lang) doc.documentElement.lang = lang
  const b = pickBot(nav, st.bots)
  // 上の帯の案内の文（出す・出さないは screen.js。ここでは言葉だけ合わせる）。
  const hint = $('sidehint')
  if (hint) hint.textContent = t(SIDE_HINT_TEXT)
  $('title').textContent = pageLabel(nav.page) + (['status', 'quest', 'log'].includes(nav.page) && b ? `\u2003${b.name}` : '')
  const pg = $('page')
  const old = $('free')
  const parts = nav.page === 'decide' ? decideParts(st, nav, ui) : null
  let kept = false
  if (old && old.isConnected !== false && parts?.dk && old.dataset?.dk === parts.dk) {
    // 同じ質問の入力欄：作り直さない（中の文字・変換中の文字・カーソルはそのまま）。まわりの部品だけ差し替える。
    // 中身が前と同じ部品は差し替えない（開いている送り先の選び欄を、描き直しで閉じない）。
    for (const n of DECIDE_PARTS) {
      const el = pg.querySelector(`[data-part="${n}"]`)
      if (el && lastHtml.get(el) !== parts[n]) {
        el.innerHTML = parts[n]
        lastHtml.set(el, parts[n])
      }
    }
    old.disabled = Boolean(parts.busy)
    kept = true
    // 部品を差し替えたので、ページ全体の「前の中身」はもう今の画面と同じではない（次は必ず描き直す）。
    lastHtml.delete(pg)
  } else {
    const focus = doc.activeElement?.id
    // せっていの「あなたの名前」（youname）も、描き直したあとに手元とカーソルを戻す（書きかけは ui.youDraft から出る）。
    // 「あなたの見た目」の選ぶ箱（youlook）も手元を戻す。言葉の選ぶ箱（langpick）・職業のなかまの選ぶ箱（matepick）も同じ。
    const keep = focus === 'free' || focus === 'youname' || focus === 'youlook' || focus === 'langpick' || focus === 'matepick' || focus === 'phoneHosts' || focus === 'phoneWarnChk'
    const caret = keep && typeof doc.activeElement.selectionStart === 'number' ? doc.activeElement.selectionStart : null
    const html = page(st, nav, ui)
    // 中身が前と同じなら差し替えない（8秒ごとの描き直しで、開いている選ぶ箱を閉じない。送り先の選び欄と同じ考え）。
    // 保存に失敗したあと（ui.forcePage）は、中身が同じでも作り直す（選ぶ箱を保存済みの値に戻す。同じ失敗が2回続いても）。
    const force = Boolean(ui?.forcePage)
    if (ui) ui.forcePage = false
    if (force || lastHtml.get(pg) !== html || pg.innerHTML === '') {
      pg.innerHTML = html
      lastHtml.set(pg, html)
      if (parts?.dk) {
        for (const n of DECIDE_PARTS) {
          const el = pg.querySelector(`[data-part="${n}"]`)
          if (el && el.innerHTML) lastHtml.set(el, parts[n])
        }
      }
      const nf = keep ? $(focus) : null
      if (nf) {
        nf.focus()
        if (caret !== null && typeof nf.setSelectionRange === 'function') nf.setSelectionRange(caret, caret)
      }
    }
  }
  // なかまの小窓：描き直しの前の位置を覚えて、あとで戻す。
  const top = doc.querySelector('.mates-list')?.scrollTop ?? 0
  put($('side'), side(st, nav, st.prefs?.column === 'closed'))
  const list = doc.querySelector('.mates-list')
  if (list && top) list.scrollTop = top
  $('screen').classList.toggle('folded', st.prefs?.column === 'closed')
  put($('place'), place(st, nav, ui.note))
  return { kept }
}
