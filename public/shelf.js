// 右の棚のパネル（ui: html）。メニューや仲間を押すと、大きい画面がそのページを開く。
// ひとこと窓の選択肢は押すとすぐ送る（送る前の確かめは出さない）。送ったら「✓」で止まり、「▶ つぎ」で次へ。
import { createApp } from './party-app.js'
import { shelf } from './party-ui.js'
import { cardFor, miniPlace, viewBox, WIDE_SHELF } from './party-core.js'
import { swapCheck, swapOrder, SWAP_WHY } from './party-map.js'
import { detectLang, getLang, note, orcaLang, setLang, t } from './i18n/index.js'
import { SHELF_BEAT_MS } from './side-hint.js'

const api = globalThis.orca
const root = document.getElementById('shelf')
// データが届く前の「読んでいる…」も、Orca（このページ）の言葉で出す。届いたら選んだ言葉。
setLang(orcaLang(api.locale) || detectLang(navigator.languages?.length ? navigator.languages : [navigator.language]))
document.documentElement.lang = getLang()
for (const p of root.querySelectorAll('p.dim')) p.textContent = t(p.textContent)
/** 地図の中の幅（パーティの窓の中。スクロールの通り道はのぞく）。まだ描いていなければ null。 */
const mapWidth = () => root.querySelector('.party-body')?.clientWidth || null
// ドラッグで入れかえている間は、描き直しを待たせる（8秒ごとの読み直しで駒が消えると、ドラッグが切れる）。
let dragId = null
// 最後に入れた HTML。同じなら入れ直さない（手元・乗せているミニカードを消さない）。ボタンを手で押せなくしたら '' に戻す。
let shown = ''
const put = (html) => {
  if (html === shown && root.innerHTML !== '') return
  root.innerHTML = html
  shown = html
}
const app = createApp({
  api,
  hold: () => dragId !== null,
  render: (st, nav, ui) => {
    ui.mapW = mapWidth() ?? ui.mapW
    // パーティの窓のスクロールの位置は、隊列でもマップでも保つ（前は隊列だけ。マップは8秒ごとの読み直しで先頭へ戻っていた）。
    //   ならび（隊列／マップ）を切り替えたときは、別の中身なので戻さない。
    const oldBody = root.querySelector('.party-body')
    const bodyTop = oldBody?.scrollTop ?? 0
    const bodyMode = oldBody?.closest('.party')?.className ?? ''
    const keepScroll = () => {
      const body = root.querySelector('.party-body')
      if (body && bodyTop && (body.closest('.party')?.className ?? '') === bodyMode) body.scrollTop = bodyTop
    }
    put(shelf(st, nav, ui))
    keepScroll()
    // 地図は幅で置き場所が決まる。描いたあとの幅が前と違えば（はじめて描いたとき・スクロールの通り道が出たとき）、もう1回だけ描く。
    const w = mapWidth()
    if (w && root.querySelector('.map2') && Math.abs(w - (ui.mapW ?? 0)) > 1) {
      ui.mapW = w
      put(shelf(st, nav, ui))
      keepScroll()
    }
    root.classList.toggle('wide', root.clientWidth >= WIDE_SHELF)
    // html の lang を画面の言葉にそろえる（shelf() が言葉を決めたあと）。
    if (document.documentElement.lang !== getLang()) document.documentElement.lang = getLang()
  },
  // 端の駒ではミニカードの出る向きを変える。駒の置き場所（data-px）を当てたあとで測る。
  after: () => {
    for (const p of root.querySelectorAll('.pin')) cardEdge(p)
  }
})
/** 1つの駒のミニカードの向きを、いまの見え方（窓の中の位置・スクロール）で決める。 */
function cardEdge(p) {
  const body = root.querySelector('.party-body')
  if (!body) return
  // 見える中（スクロールバーをのぞく clientWidth）に収める。
  const side = cardFor(p, body)
  p.classList.toggle('edge-b', side.up)
  // ミニカードは地図の窓（スクロールの枠）に縦で切られていた。画面に対して置き（position: fixed）、
  // 横は地図の窓の見える中、縦は右の棚の見える所（画面の高さ）に収める。幅はもとの 220px（窓がそれより狭ければ窓の幅）。CSSOM で当てる（style 属性は使わない）。
  const m = p.querySelector('.mini')
  if (!m) return
  const b = viewBox(body)
  const area = { left: b.left, right: b.left + b.width, top: 0, bottom: document.documentElement.clientHeight || window.innerHeight }
  m.style.position = 'fixed'
  m.style.right = 'auto'
  m.style.bottom = 'auto'
  m.style.maxWidth = `${Math.max(0, Math.floor(b.width - 8))}px`
  // 大きさを測る（見えていなければ、見えない形で一度だけ出す）
  const shown = getComputedStyle(m).display !== 'none'
  if (!shown) {
    m.style.visibility = 'hidden'
    m.style.display = 'flex'
  }
  const size = { w: m.offsetWidth, h: m.offsetHeight }
  if (!shown) {
    m.style.display = ''
    m.style.visibility = ''
  }
  const at = miniPlace(p.getBoundingClientRect(), size, area)
  m.style.left = `${at.left}px`
  m.style.top = `${at.top}px`
}
// 地図を送ったあとも正しい向きにするため、乗せた・選んだとき・地図を送ったときにも測り直す。
root.addEventListener('scroll', () => {
  const p = root.querySelector('.pin:hover, .pin:focus-within')
  if (p) cardEdge(p)
}, true)
for (const ev of ['mouseover', 'focusin']) {
  root.addEventListener(ev, (e) => {
    const p = e.target instanceof Element ? e.target.closest('.pin') : null
    if (p) cardEdge(p)
  })
}
new ResizeObserver(() => {
  root.classList.toggle('wide', root.clientWidth >= WIDE_SHELF)
  // 右の棚の幅が変わったら、地図を描き直す（置き場所は幅で決まる）。
  const w = mapWidth()
  if (w && root.querySelector('.map2') && Math.abs(w - (app.ui.mapW ?? 0)) > 1) app.draw()
}).observe(root)

/** 2体の位置を入れかえ、人ごとに覚える（どの作業机でも同じ）。 */
// 入れかえは同じ組どうしだけ（動いている子どうし・静かな子どうし。指揮ボットは動かせない）。だめなときは、わけを出す。
function swapBots(a, b) {
  const ok = swapCheck(app.st?.bots, a, b)
  app.ui.swapPick = null
  if (!ok.ok) return tellWhy(ok.why)
  const next = swapOrder(app.st?.bots, app.ui.mapOrder ?? app.st?.prefs?.mapOrder, a, b)
  app.ui.swapWhy = ''
  app.ui.shelfNote = ''
  if (!next) return app.draw()
  app.ui.mapOrder = next
  void app.prefs({ mapOrder: next })
}
/** 入れかえられなかったわけ：入れかえ中は地図の上、ドラッグのときは右の棚の下に出す（字は12以上）。 */
function tellWhy(why) {
  if (app.ui.swap) app.ui.swapWhy = why
  else app.ui.shelfNote = why
  app.draw()
}
// ドラッグ＆ドロップ（駒を、入れかえたい駒の上に落とす）。落とせるのは同じ組の駒の上だけ（指揮ボットはドラッグも落とすこともできない）。
let dragGroup = null
let dragWhy = ''
root.addEventListener('dragstart', (ev) => {
  const p = ev.target instanceof Element ? ev.target.closest('[draggable="true"][data-bot]') : null
  if (!p) return
  dragId = p.dataset.bot
  dragGroup = p.dataset.group ?? null
  dragWhy = ''
  ev.dataTransfer?.setData('text/plain', dragId)
  if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move'
})
root.addEventListener('dragover', (ev) => {
  if (!dragId || !(ev.target instanceof Element)) return
  const t = ev.target.closest('[data-drop]')
  if (t && t.dataset.group === dragGroup) {
    ev.preventDefault()
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move'
    dragWhy = ''
  } else if (t || ev.target.closest('.m-lead')) dragWhy = ev.target.closest('.m-lead') ? SWAP_WHY.lead : SWAP_WHY.group
})
root.addEventListener('drop', (ev) => {
  const t = ev.target instanceof Element ? ev.target.closest('[data-drop]') : null
  const a = dragId
  dragId = null
  if (!a || !t) return app.flush()
  ev.preventDefault()
  if (a !== t.dataset.drop) swapBots(a, t.dataset.drop)
  else app.flush()
})
root.addEventListener('dragend', () => {
  const why = dragId ? dragWhy : ''
  dragId = null
  dragGroup = null
  dragWhy = ''
  // 落とせない駒の上で離したとき（drop が来ない）は、わけを出す。
  if (why) tellWhy(why)
  else app.flush()
})

root.addEventListener('click', (ev) => {
  const el = ev.target instanceof Element ? ev.target.closest('[data-act]') : null
  if (!el || el.disabled) return
  const d = el.dataset
  const ui = app.ui
  switch (d.act) {
    case 'status':
      void app.open({ page: 'status', bot: d.bot })
      break
    case 'page':
      void app.open({ page: d.page })
      break
    case 'mode':
      // その場で切り替え、人ごとに1つ覚える（どの作業机でも同じ）。
      ui.mode = d.mode
      void app.prefs({ shelf: d.mode })
      break
    case 'only':
      void app.prefs({ onlyWaiting: !app.st?.prefs?.onlyWaiting })
      break
    // 地図の4つの形。その場で切り替え、人ごとに1つ覚える（行／地図と同じ）。
    case 'mapform':
      ui.mapForm = d.form
      void app.prefs({ mapForm: d.form })
      break
    // 位置の入れかえ（ドラッグができないときも使える）。押してから、2体を順に押す。
    case 'swap':
      ui.swap = !ui.swap
      ui.swapPick = null
      ui.swapWhy = ''
      app.draw()
      break
    // 指揮ボット（いちばん上）は選べない。わけを出す。
    case 'swapno':
      ui.swapPick = null
      tellWhy(SWAP_WHY.lead)
      break
    case 'swappick':
      if (!ui.swapPick || ui.swapPick === d.bot) {
        ui.swapWhy = ''
        ui.swapPick = ui.swapPick === d.bot ? null : d.bot
        app.draw()
      } else swapBots(ui.swapPick, d.bot)
      break
    case 'pickq':
      // どの質問を出すかは裏方の共通の状態（大きい画面も同じ質問になる）。
      void app.pickQ(d.q)
      break
    case 'send':
      // 押したボタンはその場で押せなくする（二重に送らない）。送るのは、画面に出ていた質問（鍵＋版）への答えだけ。
      for (const b of root.querySelectorAll('.opt')) b.disabled = true
      shown = ''
      void app.send({ key: d.q, v: d.v, qv: d.qv, to: d.to }, { o: Number(d.o) })
      break
    case 'decide':
      void app.open({ page: 'decide', bot: d.bot, q: d.q })
      break
    case 'next':
      void app.next()
      break
    case 'back':
      void app.open({ page: app.nav.page })
      break
    // キャラの左の小さいアイコン2つ。1つ目＝クエストボードへ、2つ目＝おすすめ（party-core.js の RECOMMEND）。
    case 'jump-quest':
      ui.shelfNote = ''
      void app.open({ page: 'quest', bot: d.bot })
      break
    case 'jump-rec':
      ui.shelfNote = ''
      if (d.go === 'decide') void app.open({ page: 'decide', bot: d.bot, q: d.q })
      else if (d.go === 'chat') {
        // 話しかける前に1回だけ聞く（せっていで聞かないにしていれば、すぐ）。
        if (app.st?.prefs?.askTalk !== false) {
          ui.askTalk = d.bot
          app.draw()
        } else void talk(d.bot)
      } else void app.open({ page: d.go, bot: d.bot })
      break
    case 'talk-yes':
      ui.askTalk = null
      void talk(d.bot)
      break
    case 'talk-no':
      ui.askTalk = null
      app.draw()
      break
    // ボットなしの作業員の端末タブを開く（見るだけ。許可を出すボタンは作らない）。
    case 'open-worker':
      ui.shelfNote = ''
      void openWorker(d.terminal, d.wt)
      break
    // 作業員の詰所を押すと、大きい画面の全体図で詰所の部屋を光らせる。
    case 'open-lodge':
      void app.open({ page: 'zu', zuRoom: 'tsumesho' })
      break
    // 橙のとき。「あなた」と橙の線、および橙の「みんなのキュー」。
    //   分ける＋質問0＋許可待ちあり（mode=worker）なら一番長く待っている作業員のタブを開く。
    //   それ以外は きめること を開く。「✓ 送った」の止まり（done）を解除して先頭の未回答質問を出す。
    // 橙でない「みんなのキュー」も mode=decide で きめること を開く。
    case 'warp-decide':
      ui.shelfNote = ''
      if (d.mode === 'worker') void openWorker(d.terminal, d.wt)
      else void app.open({ page: 'decide', done: null, q: d.q || null })
      break
  }
})
/** 本物の Orca のチャットへ切り替える（裏方の rpg.talk。開けたら右の棚は「話し中」になる）。 */
async function talk(bot) {
  const r = await api.plugin.request('rpg.talk', { bot }).catch((err) => ({ opened: false, reason: String(err?.message ?? err) }))
  app.ui.shelfNote = r?.opened ? '' : note('チャットを開けなかった：{why}', { why: r?.reason ?? '' })
  app.draw()
}
/** ボットなしの作業員の端末タブを開く（裏方の rpg.openWorker。見るだけ）。 */
async function openWorker(terminal, worktreeId) {
  const r = await api.plugin.request('rpg.openWorker', { terminal, worktreeId }).catch((err) => ({ opened: false, reason: String(err?.message ?? err) }))
  app.ui.shelfNote = r?.opened ? '' : note('端末を開けなかった：{why}', { why: r?.reason ?? '' })
  app.draw()
}
// 右の棚が出ていることを、出ている間だけ裏方へ知らせる（大きい画面の上の帯の案内。src/shelf-seen.js）。
// Orca は右サイドバーを閉じたとき・ほかのタブにしたとき、この画面を消す。消えるときは「いない」を知らせる。
// 窓が隠れている間はタイマーが遅れるので、見えるようになったらすぐ知らせ直す。
// 読み込み（app.reload）を待たずに始める。読み込みが遅いと、その間だけ大きい画面に案内が出てしまう。
// 開くたびに印（shelfId）を作って添える。前に開いていた画面の「いない」が遅れて届いても、今の画面の「いる」を消さない。
const shelfId = Math.random().toString(36).slice(2, 12) + Date.now().toString(36)
const shelfHere = (gone = false) => api.plugin.request('rpg.shelfHere', gone ? { gone: true, id: shelfId } : { id: shelfId }).catch(() => undefined)
void shelfHere()
setInterval(() => void shelfHere(), SHELF_BEAT_MS)
addEventListener('pagehide', () => void shelfHere(true))
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void shelfHere()
})
await app.reload()
