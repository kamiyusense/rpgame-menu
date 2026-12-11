// スマホの画面を読み始めた直後に、アドレス欄と履歴から鍵（?k=...）を消す。
//   head に置くふつうのスクリプト（module ではない）。画面の部品を読み終える前・phone.js が動かない古い端末でも消えるように、
//   古い書き方だけで書く（鍵は HttpOnly の Cookie に入っているので、消しても入れる）。
// 日本語でないスマホでは、言葉の辞書が届くまで、始めから書いてある日本語の文を隠す（party.css の .lang-wait。phone.js が外す）。
;(function () {
  try {
    var lang = (navigator.languages && navigator.languages[0]) || navigator.language || ''
    if (lang && !/^ja/i.test(lang)) document.documentElement.className += ' lang-wait'
  } catch (e) {}
})()
;(function () {
  try {
    if (!/[?&]k=/.test(location.search)) return
    var rest = location.search.replace(/^\?/, '').split('&').filter(function (p) {
      return p && p.split('=')[0] !== 'k'
    })
    history.replaceState(null, '', location.pathname + (rest.length ? '?' + rest.join('&') : '') + location.hash)
  } catch (e) {}
})()
