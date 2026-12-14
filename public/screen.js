// 大きい画面（custom editor。Orca が party.rpgparty を開くと出る）。左の窓だけが切り替わる。
// 右の棚と「えらんだ仲間・ページ」をそろえる（裏方の rpg.nav）。
import { createApp } from './party-app.js'
import { askTalk, PAIR_LEFT, syncOfficeLodge, TALK_SHELF_HINT } from './party-ui.js'
import { mpInput, pickBot } from './party-core.js'
import { renderScreen } from './screen-render.js'
import { createSideHint } from './side-hint.js'
import { detectLang, note, orcaLang, setLang, t, tx } from './i18n/index.js'
import { createTyping } from './typing.js'
import { copyNote, copyText, createPhoneReveal, pairAnnounce, pairSecondsLeft, pairUsedBy, trapTabTarget, withoutSecrets } from './phone-reveal.js'

const api = globalThis.orca
const $ = (id) => document.getElementById(id)
// データが届く前の文も、Orca（このページ）の言葉で出す。届いたら選んだ言葉。
document.documentElement.lang = setLang(orcaLang(api.locale) || detectLang(navigator.languages?.length ? navigator.languages : [navigator.language]))
for (const el of document.querySelectorAll('#title, #page p.dim')) el.textContent = t(el.textContent)
let logFor = null
let logLoadedFor = null
// 読み込みに失敗したボット。すぐ後の描き直し（loadLog 自身の draw）では読み直さず、その次の描き直しで読み直す。
let logFailedFor = null
let logSeq = 0
let phoneLoaded = false
let phoneRequest = 0
let phonePending = 0
let typing = null

// QR と鍵つき URL は「スマホでつなぐ」「表示する」を押したときだけ出し、隠す・せっていを離れる・1分たつ で消す。
const phoneReveal = createPhoneReveal({
  onHide: (why) => {
    app.ui.phoneReveal = false
    app.ui.phone = withoutSecrets(app.ui.phone)
    if (why === 'timeout' || why === 'close') app.draw()
    // 隠す・Esc・背景で閉じたら、開く前に押したボタンへ戻す。1分たって消えたときは、フォーカスが迷子のときだけ戻す。
    if (why === 'close' || (why === 'timeout' && (!document.activeElement || document.activeElement === document.body))) restorePhoneFocus()
  }
})

// 注意・QR のポップアップを開く前にフォーカスのあったボタンを覚え、閉じたらそこへ戻す。
//   描き直しでボタンが作り直されていたら、同じ data-act のボタン（ポップアップの外の、いちばん上のもの）を探す。
let phoneFocusBack = null
function rememberPhoneFocus(el) {
  const act = el instanceof Element ? String(el.dataset?.act ?? '') : ''
  phoneFocusBack = el instanceof Element ? { el, act: /^\w+$/.test(act) ? act : '' } : null
}
function restorePhoneFocus() {
  const back = phoneFocusBack
  phoneFocusBack = null
  if (!back) return
  const el = back.el?.isConnected ? back.el : back.act ? document.querySelector(`[data-act="${back.act}"]`) : null
  el?.focus?.()
}
function closePhoneWarn() {
  app.ui.phoneWarn = null
  app.draw()
  restorePhoneFocus()
}

const app = createApp({
  api,
  // 日本語の変換中は描き直さない（public/typing.js）。
  hold: () => Boolean(typing?.composing),
  render: (st, nav, ui) => {
    const b = pickBot(nav, st.bots)
    // 詰所を開く操作（lodgeOpen）のたび、絞り込みを「ぜんぶ」に戻す。質問の更新では戻さない。
    syncOfficeLodge(ui, nav)
    // せっていを離れたら注意ポップアップの状態も閉じる。
    if (nav.page !== 'settings' && ui.phoneWarn) ui.phoneWarn = null
    // 入力欄は同じ質問なら作り直さない・なかまの小窓のスクロールは保つ（public/screen-render.js）。
    renderScreen(document, st, nav, ui)
    // 同じボットの会話ログは毎回の描き直しで読み込み直さない（ちらつき・スクロール戻りを防ぐ）。
    //   読み込みに失敗したときは覚えないので、次の描き直しでもう一度読む（失敗直後の1回だけは待つ＝読み直しが止まらなくならない）。
    if (nav.page === 'log' && b) {
      if (logFailedFor === b.id) logFailedFor = null
      else if (logFor !== b.id && logLoadedFor !== b.id) void loadLog(b.id)
    } else if (nav.page !== 'log') {
      logLoadedFor = null
      logFailedFor = null
    }
    if (nav.page === 'settings' && !phoneLoaded) void loadPhone(false)
    // せっていを離れたら、スマホでつなぐ QR と URL を隠す。
    phoneReveal.page(nav.page)
    // せっていを離れた・くわしい設定を閉じたら、ペアリングコード（と出せなかった知らせ）を消す。
    if (ui.phonePair && (nav.page !== 'settings' || ui.phoneMore !== true)) clearPair()
    paintPair()
  }
})

// ペアリングコードの残り秒数。行の中身（HTML）は時刻で変えず、ここで1秒ごとに数字だけ書きかえる。
let pairTimer = 0
function clearPair(next = null) {
  if (pairTimer) clearInterval(pairTimer)
  pairTimer = 0
  app.ui.phonePair = next
}
/** 残り秒数を書く・読み上げの区切りで知らせる。描き直しはしない。 */
function paintPair() {
  const pp = app.ui.phonePair
  const sec = pp?.code ? pairSecondsLeft(pp.expiresAt) : 0
  if (!sec) return 0
  const left = document.querySelector('.set-pair-left')
  const text = t(PAIR_LEFT, { sec })
  if (left && left.textContent !== text) left.textContent = text
  const say = document.querySelector('.set-pair-live')
  const mark = pairAnnounce(sec, pp.ttl, pp.said)
  if (say && mark) {
    pp.said = mark
    say.textContent = text
  }
  return sec
}
function tickPair() {
  if (paintPair()) return
  // 期限が切れた：コードを消して「期限が切れました」に替える。
  if (app.ui.phonePair?.code) {
    clearPair({ expired: true })
    app.draw()
  } else clearPair(app.ui.phonePair)
}

api.plugin.on('rpg.phone', (status) => {
  // 出しているコードが使われた（裏方が知らせた）ら、待っている頼みがあっても先に消す。
  if (pairUsedBy(status, app.ui.phonePair)) {
    clearPair({ used: true })
    app.draw()
  }
  // 自分の頼みの答えを待っているあいだの知らせと、答えより古い知らせは使わない（今出す QR を消さない。答えのほうが新しい）。
  // ほかの画面で変わった新しい知らせなら、隠して入れかえる。
  if (phonePending > 0) return
  const cur = Number(app.ui.phone?.rev ?? -1)
  if (Number.isInteger(status?.rev) && status.rev <= cur) return
  phoneReveal.hide('off')
  app.ui.phoneReveal = false
  app.ui.phone = status
  app.draw()
})

async function loadPhone(reveal = false) {
  phoneLoaded = true
  await updatePhone(reveal ? { reveal: true } : {})
}
async function updatePhone(change) {
  const seq = ++phoneRequest
  phonePending++
  const r = await api.plugin.request('rpg.phone', change)
    .catch(() => ({ ...withoutSecrets(app.ui.phone ?? {}), error: note('スマホ設定を読み込めない') }))
    .finally(() => { phonePending-- })
  if (seq === phoneRequest) {
    // 見せないときの答えに鍵つき URL は来ないが、念のため外してから覚える。
    app.ui.phone = phoneReveal.shown ? r : withoutSecrets(r)
    app.draw()
  }
  return r
}
/** スマホでつなぐ・表示する（Tailscale を読むだけで探して、QR を出す）。 */
async function showPhone(change) {
  app.ui.phoneBusy = true
  app.draw()
  phoneReveal.show()
  app.ui.phoneReveal = true
  try {
    await updatePhone(change)
  } finally {
    app.ui.phoneBusy = false
    if (!app.ui.phone?.enabled || !app.ui.phone?.running) phoneReveal.hide('off')
    app.draw()
    // QR が出たらその窓の「隠す」へ、出なかったら押したボタンへフォーカスを移す。
    const hideBtn = phoneReveal.shown ? document.querySelector('.phone-qr-head [data-act="phoneReveal"]') : null
    if (hideBtn) hideBtn.focus()
    else restorePhoneFocus()
  }
}

async function loadLog(bot) {
  const seq = ++logSeq
  logFor = bot
  app.ui.log = null
  const r = await api.plugin.request('rpg.log', { bot }).catch((e) => ({ ok: false, reason: String(e?.message ?? e) }))
  if (seq !== logSeq) return
  logFor = null
  const failed = !r || r.ok === false
  logLoadedFor = failed ? null : bot
  logFailedFor = failed ? bot : null
  app.ui.log = { ...r, bot }
  app.draw()
}

// 話しかける：1回だけ聞く（せっていで消せる）。はい → 本物の Orca のチャットへ（右の棚は残る）。
async function talk(bot) {
  const b = (app.st?.bots ?? []).find((x) => x.id === bot)
  if (!b) return
  if (app.st?.prefs?.askTalk !== false) {
    app.pending = b.id
    $('modal').innerHTML = askTalk(b.name)
    document.querySelector('[data-act="talk-yes"]')?.focus()
    return
  }
  await doTalk(b.id)
}
async function doTalk(bot) {
  $('modal').innerHTML = ''
  const r = await api.plugin.request('rpg.talk', { bot }).catch((e) => ({ opened: false, reason: String(e?.message ?? e) }))
  // 開けたら、戻ってきたときのために右の棚の戻し方を出しておく（右の棚のタブは Orca が決める。プラグインからは選べない）。
  app.ui.note = r?.opened ? note(TALK_SHELF_HINT) : note('チャットを開けなかった：{why}', { why: r?.reason ?? '' })
  app.draw()
}

// 書きかけの文は、その質問（鍵＋版）の下書きに入れる。ほかの質問には混ざらない。
// 日本語の変換中は入れない・描き直さない。確定してから入れる（public/typing.js）。
typing = createTyping(app)
document.addEventListener('compositionstart', (ev) => {
  if (ev.target?.id === 'free' || ev.target?.id === 'youname') typing.start()
  else if (ev.target?.id === 'phoneHosts') typing.start()
})
document.addEventListener('compositionend', (ev) => {
  if (ev.target?.id === 'free') typing.end(ev.target)
  // 「あなた」の名前も、変換中は描き直さない。確定してから書きかけ（ui.youDraft）に入れる。
  if (ev.target?.id === 'youname') {
    app.ui.youDraft = String(ev.target.value ?? '')
    typing.end(ev.target)
  }
  if (ev.target?.id === 'phoneHosts') {
    app.ui.phoneHostsDraft = String(ev.target.value ?? '')
    typing.end(ev.target)
  }
})
document.addEventListener('input', (ev) => {
  if (ev.target?.id === 'free') typing.input(ev.target, Boolean(ev.isComposing))
  // 書きかけは覚えるだけ（描き直さない。8秒ごとの描き直しでも消えない）。
  if (ev.target?.id === 'youname' && !ev.isComposing && !typing.composing) app.ui.youDraft = String(ev.target.value ?? '')
  if (ev.target?.id === 'phoneHosts' && !ev.isComposing && !typing.composing) app.ui.phoneHostsDraft = String(ev.target.value ?? '')
})
/** 「あなた」の名前をきめる（空なら「あなた」に戻る。形をそろえるのは裏方の prefsOf）。 */
function saveYouName() {
  const v = typeof app.ui.youDraft === 'string' ? app.ui.youDraft : String($('youname')?.value ?? '')
  app.ui.youDraft = undefined
  void app.prefs({ youName: v })
}
document.addEventListener('keydown', (ev) => {
  if (ev.target?.id === 'youname' && ev.key === 'Enter' && !ev.isComposing && !typing.composing) {
    ev.preventDefault()
    saveYouName()
  }
})

document.addEventListener('click', (ev) => {
  // ポップアップの外側（背景）を押したときも閉じる。
  if (ev.target instanceof Element && ev.target.dataset?.backdrop) {
    const bd = ev.target.dataset.backdrop
    if (bd === 'phoneWarnCancel' && app.ui.phoneWarn?.open) {
      closePhoneWarn()
      return
    }
    if (bd === 'phoneReveal' && phoneReveal.shown) {
      phoneReveal.hide('close')
      return
    }
  }
  const el = ev.target instanceof Element ? ev.target.closest('[data-act]') : null
  if (!el || el.disabled) return
  const d = el.dataset
  const ui = app.ui
  const st = app.st
  switch (d.act) {
    case 'status':
      void app.go({ page: 'status', bot: d.bot })
      break
    case 'page':
      void app.go({ page: d.page, ...(d.bot ? { bot: d.bot } : {}) })
      break
    case 'decide':
      void app.go({ page: 'decide', ...(d.bot ? { bot: d.bot } : {}), ...(d.q ? { q: d.q } : {}) })
      break
    case 'pickq':
      void app.pickQ(d.q)
      break
    case 'pick':
      if (!d.dk) return
      app.draft(d.dk).picked = Number(d.o)
      app.draw()
      break
    case 'quick':
      // 「次回から確認を省略」のオン／オフ：押すたびに自分の覚え（quickSend の値1つ）を切り替える。戻すのも同じ所。
      void app.prefs({ quickSend: st?.prefs?.quickSend !== true })
      break
    case 'quickpick': {
      // 確認を省略中：選択肢を押しただけで送る。守り（画面に出ていた質問の鍵＋版・押したボタンはすぐ押せなくする・二重に送らない）は同じ。
      if (d.dk !== `${d.q}|${d.qv}`) return
      for (const o of document.querySelectorAll('.decide .opt')) o.disabled = true
      void app.send({ key: d.q, v: d.v, qv: d.qv, to: d.to }, { o: Number(d.o) })
      break
    }
    case 'submit': {
      // 送る直前に「この下書きは、画面に出ているこの質問（鍵＋版）のもの」かを確かめる。違えば送らない。
      const shown = { key: d.q, v: d.v, qv: d.qv, to: d.to }
      if (d.dk !== `${d.q}|${d.qv}`) return
      const dr = app.draft(d.dk)
      const answer = dr.text.trim() ? { text: dr.text } : Number.isInteger(dr.picked) ? { o: dr.picked } : null
      if (!answer) return
      el.disabled = true
      void app.send(shown, answer)
      break
    }
    case 'next':
      void app.next()
      break
    case 'talk':
      void talk(d.bot)
      break
    // キャラの左の小さいアイコン2つ。1つ目＝クエストボードへ、2つ目＝おすすめ（party-core.js の RECOMMEND）。
    case 'jump-quest':
      void app.go({ page: 'quest', bot: d.bot })
      break
    case 'jump-rec':
      if (d.go === 'decide') void app.go({ page: 'decide', bot: d.bot, q: d.q })
      else if (d.go === 'chat') void talk(d.bot)
      else void app.go({ page: d.go, bot: d.bot })
      break
    case 'talk-yes':
      void doTalk(app.pending)
      break
    case 'talk-no':
      $('modal').innerHTML = ''
      break
    case 'column':
      void app.prefs({ column: st?.prefs?.column === 'closed' ? 'open' : 'closed' })
      break
    case 'theme':
      void app.setTheme(d.v).then(() => app.reload()).catch(() => {
        ui.note = note('色を変えられなかった')
        app.draw()
      })
      break
    case 'shelf':
      void app.prefs({ shelf: d.v })
      break
    // 画面の言葉（ボットへ送る答えの文も同じ言葉になる）。
    case 'lang':
      void app.prefs({ lang: d.v })
      break
    case 'workerAlign':
      void app.prefs({ workerAlign: d.v })
      break
    case 'workerWait':
      void app.prefs({ workerWait: d.v })
      break
    // 「まとめる」のとき、きめること の作業員許可待ちカードから端末タブを開く（見るだけ）。
    case 'open-worker':
      void openWorker(d.terminal, d.wt)
      break
    case 'office-filter':
      ui.officeFilter = d.filter === 'wait' || d.filter === 'lodge' ? d.filter : 'all'
      app.draw()
      break
    case 'askTalk':
    case 'plainFont':
    case 'matchFrameColor':
      void app.prefs({ [d.act]: d.v === 'true' })
      break
    case 'mpMax': {
      const n = mpInput($('mpmax')?.value)
      if (n === null) {
        ui.note = note('MP の上限は数で書いてね（例：400000 か 40万）。')
        app.draw()
      } else void app.prefs({ mpMax: n })
      break
    }
    case 'mate':
      void app.go({ bot: d.bot })
      break
    // 押したらすぐ選んだ形と絵を出す（保存の返事を待たない。覚えられなかったら元にもどして知らせる。party-app.js の setJob）。
    case 'job':
      void app.setJob(d.bot, d.v)
      break
    // 小さい絵の切り替え（ためし／立ち絵）と、「あなた」の名前・見た目。大きい絵の切り替えはない（いつもカード）。
    case 'smallArt':
      void app.prefs({ smallArt: d.v })
      break
    // 「あなた」の見た目は選ぶ箱（select）。押しただけ（click）では何もしない。選んだら下の change で覚える。
    case 'youName':
      saveYouName()
      break
    case 'phoneEnabled':
      phoneReveal.hide('off')
      // 止める・つけ直すときは、出ていたペアリングコードも消す。
      clearPair()
      void updatePhone({ enabled: d.v === 'true' })
      break
    case 'phoneHosts': {
      const raw = typeof app.ui.phoneHostsDraft === 'string' ? app.ui.phoneHostsDraft : String($('phoneHosts')?.value ?? '')
      app.ui.phoneHostsDraft = undefined
      phoneReveal.hide('off')
      void updatePhone({ allowedHosts: raw })
      break
    }
    // 1つのボタンで「オン → Tailscale を読むだけで探す → QR を出す」（先に注意確認ポップアップを挟む）。
    case 'phoneConnect':
      if (!app.ui.phoneBusy) {
        rememberPhoneFocus(el)
        app.ui.phoneWarn = { open: true, checked: false, action: 'connect' }
        app.draw()
        $('phoneWarnChk')?.focus()
      }
      break
    case 'phoneReveal':
      if (phoneReveal.shown) phoneReveal.hide('close')
      else if (!app.ui.phoneBusy) {
        rememberPhoneFocus(el)
        app.ui.phoneWarn = { open: true, checked: false, action: 'reveal' }
        app.draw()
        $('phoneWarnChk')?.focus()
      }
      break
    case 'phoneWarnCancel':
      closePhoneWarn()
      break
    case 'phoneWarnGo': {
      if (!app.ui.phoneWarn?.open || !app.ui.phoneWarn.checked || app.ui.phoneBusy) break
      const act = app.ui.phoneWarn.action
      app.ui.phoneWarn = null
      app.draw()
      void showPhone(act === 'connect' ? { connect: true } : { reveal: true })
      break
    }
    case 'phoneMore':
      app.ui.phoneMore = !app.ui.phoneMore
      app.draw()
      break
    // ホーム画面に追加するときのアイコン（6つから選ぶ）。
    //   QR を出しているあいだは keepUrl を送り、今の URL を残す（Tailscale は探し直さない。答えが届く前に閉じたら updatePhone が URL を外す）。
    case 'phoneIcon':
      void updatePhone(phoneReveal.shown ? { icon: d.v, keepUrl: true } : { icon: d.v })
      break
    case 'phoneRotate': {
      // 鍵を作り直したら、出ている QR も新しい鍵のものに変わる（出ていなければ出さない）。
      clearPair()
      const wasShown = phoneReveal.shown
      if (wasShown) phoneReveal.show()
      void updatePhone(wasShown ? { rotate: true, reveal: true } : { rotate: true }).then((r) => {
        app.ui.note = r?.error ? String(r.error) : note('つなぐ鍵を作り直しました（前の QR と URL は使えません）。')
        app.draw()
      })
      break
    }
    case 'phonePair': {
      // 1回限り・90秒の8桁ペアリングコードを発行して画面に出す（期限切れで自動消去）。
      // 出せなかったら知らせる（前は黙って何も出なかった）。残り秒数を1秒ごとに数える。押している間は重ねて頼まない。
      if (app.ui.phonePairBusy) break
      app.ui.phonePairBusy = true
      clearPair(null)
      app.draw()
      void api.plugin.request('rpg.phone', { pair: true }).then((r) => {
        const code = String(r?.pairCode ?? '')
        const sec = pairSecondsLeft(r?.pairExpiresAt)
        if (/^\d{8}$/.test(code) && sec > 0) {
          clearPair({ code, expiresAt: Number(r.pairExpiresAt), ttl: sec, said: '', sessions: Number.isInteger(r?.sessionCount) ? r.sessionCount : null })
          pairTimer = setInterval(tickPair, 1000)
        } else {
          clearPair({ error: true })
        }
      }).catch(() => {
        clearPair({ error: true })
      }).finally(() => {
        app.ui.phonePairBusy = false
        app.draw()
        // 押したボタンは描き直しで作り直されるので、新しいボタンへ手元を戻す。
        document.querySelector('[data-act="phonePair"]')?.focus?.()
      })
      break
    }
    case 'phoneCopy':
    case 'phoneCopyCmd': {
      // Orca の画面ではクリップボードが断られることがある。別のやり方 → 文字を選ぶ、の順で試す。
      const id = d.act === 'phoneCopy' ? 'phoneUrl' : /^phoneCmd\d*$/.test(String(d.v ?? '')) ? String(d.v) : 'phoneCmd'
      const text = String($(id)?.value ?? '')
      if (!text || (d.act === 'phoneCopy' && !phoneReveal.shown)) break
      void copyText(text, { selectId: id }).then((res) => {
        app.ui.note = note(copyNote(res, d.act === 'phoneCopy' ? 'URL' : 'コマンド'))
        app.draw()
      })
      break
    }
  }
})
// 答えの送り先を選ぶ（Regia の「選んだ答えの送り先」と同じ）：自分の覚えに置くだけ。何も送らない。
document.addEventListener('change', (ev) => {
  const el = ev.target
  // 「あなた」の見た目（選ぶ箱）。値は職業の呼び名か ''（いまの絵）。形をそろえるのは裏方の prefsOf。
  if (el?.dataset?.act === 'youLook') {
    void app.prefs({ youLook: String(el.value ?? '') })
    return
  }
  // 画面の言葉（選ぶ箱）。押しただけ（click）では何もしない。選んだら覚える（知らない値は裏方の prefsOf が「じどう」に戻す）。
  // せっていの「職業」のなかま（選ぶ箱）。◀ ▶ と同じく、選んだ子を nav.bot にするだけ（その子の職業の選びに切りかわる）。
  if (el?.dataset?.act === 'matePick') {
    if (el.value) void app.go({ bot: String(el.value) })
    return
  }
  if (el?.dataset?.act === 'langPick') {
    void app.prefs({ lang: String(el.value ?? '') })
    return
  }
  // チェックを入れたときはページ全体を描き直さず、ボタンの disabled だけ切り替えてフォーカスを保つ。
  if (el?.dataset?.act === 'phoneWarnCheck') {
    if (app.ui.phoneWarn?.open) {
      app.ui.phoneWarn.checked = Boolean(el.checked)
      const goBtn = document.querySelector('.phone-warn-go')
      if (goBtn) goBtn.disabled = !app.ui.phoneWarn.checked
    }
    return
  }
  if (el?.dataset?.act !== 'sendto') return
  const b = (app.st?.bots ?? []).find((x) => x.id === el.value)
  void app.prefs({ sendTo: b ? { id: b.id, name: b.name } : null })
})
// aria-modal="true" の窓（注意・QR・話しかけの確認）が開いている間は、Tab で窓の外へ手元を出さない。
const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
function topDialog() {
  return $('modal')?.querySelector('[role="dialog"][aria-modal="true"]') ?? document.querySelector('.phone-qr-modal[role="dialog"][aria-modal="true"]')
}
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Tab' || ev.defaultPrevented) return
  const dlg = topDialog()
  if (!dlg) return
  const items = [...dlg.querySelectorAll(FOCUSABLE)].filter((el) => !el.disabled && !el.hidden && el.getAttribute('aria-hidden') !== 'true' && (typeof el.getClientRects !== 'function' || el.getClientRects().length > 0))
  const next = trapTabTarget(items, document.activeElement, ev.shiftKey)
  if (!items.length) {
    ev.preventDefault()
    return
  }
  if (next) {
    ev.preventDefault()
    next.focus()
  }
})
document.addEventListener('keydown', (ev) => {
  // Esc はいちばん上の開いている窓だけを1つ閉じる。
  if (ev.key === 'Escape') {
    if ($('modal').innerHTML) {
      $('modal').innerHTML = ''
    } else if (app.ui.phoneWarn?.open) {
      closePhoneWarn()
    } else if (phoneReveal.shown) {
      phoneReveal.hide('close')
    }
  }
})
async function openWorker(terminal, worktreeId) {
  const r = await api.plugin.request('rpg.openWorker', { terminal, worktreeId }).catch((err) => ({ opened: false, reason: String(err?.message ?? err) }))
  if (!r?.opened) {
    app.ui.note = note('端末を開けなかった：{why}', { why: r?.reason ?? '' })
    app.draw()
  }
}
const officeFilter = new URLSearchParams(location.search).get('of')
if (officeFilter === 'wait' || officeFilter === 'lodge') app.ui.officeFilter = officeFilter
await app.reload()
// 右の棚（右サイドバーの RPGameMenu）が出ていないときだけ、上の帯に案内を出す（public/side-hint.js）。
// 出ているかは裏方が覚えている（src/shelf-seen.js）。変わったら rpg.shelf が届く。開いたときと、窓が見えたときはきく。
const hintEl = document.getElementById('sidehint')
const sideHint = createSideHint({
  show: () => { if (hintEl) hintEl.hidden = false },
  hide: () => { if (hintEl) hintEl.hidden = true }
})
let shelfTold = 0 // rpg.shelf が届いた回数
api.plugin.on('rpg.shelf', (s) => {
  shelfTold += 1
  sideHint.set(Boolean(s?.open))
})
// 裏方にきく。きいている間に rpg.shelf が届いたら、そちらのほうが新しいので答えは使わない。
const askShelf = () => {
  const told = shelfTold
  void api.plugin.request('rpg.shelfOpen').then((r) => {
    if (shelfTold === told) sideHint.set(Boolean(r?.open))
  }).catch(() => undefined)
}
// 窓が隠れている間は案内を出さない。見えたら待ち直して、裏方にきき直す（隠れている間のタイマーの間引きのため。public/side-hint.js）。
const followVisibility = () => {
  if (document.visibilityState === 'hidden') {
    sideHint.pause()
    return
  }
  sideHint.resume()
  askShelf()
}
if (document.visibilityState === 'hidden') sideHint.pause()
askShelf()
document.addEventListener('visibilitychange', followVisibility)
