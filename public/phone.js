// スマホから RPGameMenu の画面を見るためのスクリプト。
//   - PC の右の棚・大きい画面と同じ中身（party-ui.js）を、スマホの幅（360〜430px）で崩れずに表示する。
//   - PC でできることのうち、スマホでできるものは最初から全部できる（答え・「つぎ」・せっていの変更・地図の形と並び）。
//     せっていに、スマホで見るの設定（合言葉・QR・ペアリングコード）は出さない。
//   - チャットへ飛ぶ・端末を開く（仕組みの上でできない）操作は行わない。名前・答えの送り先も PC と同じに変えられる。
// 下に固定した4つのタブ（マップ・きめること・パーティ・ほか）、書きかけの保護、ペアリングコードでの入り直し。
// 詰所・作業員・上の数からの移動、打っている最中に質問が入れ替わったときの守り、
//   「届いたかもしれない」の知らせ、日本語の変換中の描き直し、会話ログの読み直し、通信の時間切れ。
// 送った結果の知らせを質問に結びつける（どの質問への返事か）、読み込みで質問が替わったら答えの部品へ手元を戻さない、
//   書きかけの引き継ぎは新しい文を優先して古い版を片づける、送ったあとは読み直しを待たずにボタンを戻す。
import { decideParts, DECIDE_PARTS, page, counts, staleBar } from './party-ui.js'
// 8秒ごとの読み込みで同じ中身なら描き直さない（入力中のコード・スクロール・読み上げを保つ）。つながらない回が続いたら知らせる。
//   「ほか」を開いている間は後ろを inert にし、閉じたら「ほか」へ手元を戻す。入力欄で打っている間は下のタブを隠す。
import { mpInput, pickBot, e } from './party-core.js'
import { swapCheck, swapOrder, SWAP_WHY } from './party-map.js'
import { BG_OK } from './try-art.js'
import { addDict, detectLang, getLang, hasDict, langOf, langOfState, localeOf, setLang, t } from './i18n/core.js'
import { dictLoader } from './phone-dict.js'
import { addStartupImages, barColor, keyboardIsUp } from './phone-ios.js'

const POLL_MS = 8000
const PHONE_PAGES = [
  // 画面の名前だけ（マップ・隊列・パーティ・ギルド）。中の id は変えない。
  { id: 'map', label: 'マップ' },
  { id: 'row', label: '隊列' },
  { id: 'all', label: 'パーティ' },
  { id: 'status', label: 'ステータス' },
  { id: 'quest', label: 'クエスト' },
  { id: 'zu', label: 'ギルド' },
  { id: 'decide', label: 'きめること' },
  { id: 'log', label: '会話ログ' },
  { id: 'settings', label: 'せってい' }
]

// ---- pure:start ----
// ここから pure:end までは、DOM・通信・辞書に触らない部品だけを書く（ここだけ切り出してテストできる）。
/** 文で答えるときの長さの上限（裏方の MAX_TEXT と同じ）。 */
const MAX_ANSWER_CHARS = 2000
/** 下に固定するタブ（親指で押す3つ）と、「ほか」の中に入れるページ。合わせると PHONE_PAGES の全部。 */
const PHONE_MAIN_TABS = ['map', 'decide', 'all']
/** 下のタブの名前が1行に入らないとき（画面を大きくした人など）に、折ってよい所（頭から何文字か。言葉ごと・ページごと）。ここに無い名前は折らない。 */
const TAB_BREAK_AT = { ja: { decide: 3, all: 2 }, en: { decide: 4 }, es: { decide: 4 }, pt: { decide: 4 }, fr: { decide: 4, all: 4 }, de: { decide: 3 } }
const PHONE_MORE_TABS = ['row', 'status', 'quest', 'zu', 'log', 'settings']
const NOTE_RECONNECT = 'つなぎ直してください（鍵が切れました）。'
const NOTE_TOO_LONG = '文字が長すぎます（2000字まで）。'
// 読み込み直しは自動で済んでいるので、「読み込み直してください」は外した。
const NOTE_CHANGED = '質問が新しくなりました。'
const NOTE_FAILED = '送信できませんでした。'
// せっていなど（/api/act）を変えられなかったとき。覚えは前のまま。
const NOTE_ACT_FAILED = '変えられませんでした。もう一度ためしてください。'
// 裏方の maybe（Orca が時間内に答えない・途中で止まった）と、こちらの時間切れ。送れたかもしれないので「送信できませんでした」とは言わない。
const NOTE_MAYBE = '届いたかもしれません。PC の Orca のチャットで確かめてください。'
const NOTE_ALREADY = 'この質問にはもう送ってあります。'
// 打っている最中に、読み込みで質問が入れ替わった・中身（版）が変わったときの知らせ。
const NOTE_Q_SWAPPED = '質問が替わりました。前の書きかけは前の質問のものです。'
const NOTE_Q_EDITED = '質問の中身が変わりました。読み直してから送ってください。'
// 書きかけのある質問が、ほかで閉じられて、質問が1つもなくなったとき。
const NOTE_Q_CLOSED = '質問が閉じられました。書きかけはこのスマホに残してあります。'
// 送った結果の知らせを、いま出している質問とは別の質問について出すとき（どの質問への返事かを頭に付ける）。
const NOTE_FOR = '「{q}」への返事：{msg}'
/** 知らせの頭に付ける質問の文の長さ（これより長ければ「…」で切る）。 */
const LABEL_MAX = 24
// 「▶ つぎ」が、読み取りの途中・一部失敗で進めなかったとき（HTTP 200 の { ok: false }）。
const NOTE_NEXT_WAIT = 'いまは進めません。少し待ってから、もう一度押してください。'
// PC が Orca・送った記録を読めていないとき（上の見出しの中に出す）。
const NOTE_ORCA_ERR = 'PC で Orca を読めていません。表示が古いことがあります。'
const NOTE_RECORD_ERR = 'PC で送った記録を読めていません。いまは返事を送れません。'
const NOTE_TIMEOUT = '時間切れ'
/** 入力欄の字数を出し始める長さ（これを超えたら「1850/2000」と出す）。 */
const COUNT_FROM = 1800
/** 読み込みがこの回数続けて失敗したら「つながっていない」と出す。 */
const OFFLINE_AFTER = 2
const NOTE_OFFLINE = 'つながっていません。電波や Tailscale のつながりを確かめてください。'
const NOTE_OFFLINE_SINCE = 'つながっていません（最後に読めた時刻 {time}）。電波や Tailscale のつながりを確かめてください。'

/** つながらない知らせの形。失敗が OFFLINE_AFTER 回に届くまでは出さない。最後に読めた時刻があれば添える。 */
function offlineModel(fails, lastOkAt) {
  const n = Number.isFinite(Number(fails)) ? Math.max(0, Math.floor(Number(fails))) : 0
  if (n < OFFLINE_AFTER) return { show: false, key: '', at: 0 }
  const at = Number.isFinite(Number(lastOkAt)) && Number(lastOkAt) > 0 ? Number(lastOkAt) : 0
  return { show: true, key: at ? NOTE_OFFLINE_SINCE : NOTE_OFFLINE, at }
}

/** 下のタブの形（どれが押された形か・きめることの件数・「ほか」の中身）。 */
function tabModel(pages, page, moreOpen, waiting) {
  const label = (id) => pages.find((p) => p.id === id)?.label ?? ''
  const n = Number.isFinite(Number(waiting)) ? Math.max(0, Math.floor(Number(waiting))) : 0
  const inMore = PHONE_MORE_TABS.includes(page)
  return {
    main: PHONE_MAIN_TABS.map((id) => ({ id, label: label(id), on: page === id, badge: id === 'decide' ? n : 0 })),
    more: { label: 'ほか', on: inMore, open: moreOpen === true, sub: inMore ? label(page) : '' },
    sheet: PHONE_MORE_TABS.map((id) => ({ id, label: label(id), on: page === id }))
  }
}

/** 下のタブの名前の HTML。折ってよい所に、日本語は <wbr>、ほかの言葉は見えないハイフン（折れたときだけ「-」が出る）を入れる。 */
function tabName(name, lang, id, esc) {
  const at = TAB_BREAK_AT[lang]?.[id]
  return at ? esc(name.slice(0, at)) + (lang === 'ja' ? '<wbr>' : '&shy;') + esc(name.slice(at)) : esc(name)
}

/**
 * 答えを送ったあとの知らせを、裏方が本当に返す形から決める。
 *   401 → つなぎ直し。413・payload_too_large・2000字より長い文 → 長すぎ。changed → 質問が新しくなった。
 *   sent だけが「送れた」。
 *   already → もう送ってある（質問は新しくなっていない）。maybe → 届いたかもしれない（PC で確かめる）。
 *     revoked（送る直前に待ち受けが止まった・鍵が変わった。HTTP 200 で返る）→ 送れなかった。
 *   already は、記録の様子（state）が sent（届いたと確かめてある）のときだけ「もう送ってあります」。
 *     maybe・sending・分からないときは、届いたかどうか確かめられていないので「届いたかもしれません（PC で確かめて）」。
 */
function answerOutcome(status, data, textLength) {
  if (status === 401) return { sent: false, note: NOTE_RECONNECT }
  if (status === 413 || data?.error === 'payload_too_large' || Number(textLength) > MAX_ANSWER_CHARS) return { sent: false, note: NOTE_TOO_LONG }
  if (data?.status === 'changed') return { sent: false, note: NOTE_CHANGED }
  if (data?.status === 'already') return { sent: false, note: data.state === 'sent' ? NOTE_ALREADY : NOTE_MAYBE }
  if (status >= 200 && status < 300 && data?.status === 'maybe') return { sent: false, note: NOTE_MAYBE }
  if (status >= 200 && status < 300 && data?.status === 'sent') return { sent: true, note: '' }
  return { sent: false, note: NOTE_FAILED }
}
/**
 * 「▶ つぎ」のあとの知らせ。古い完了表示（stale: true）は HTTP 200 で返るので、本文を見る。
 * 読み取りの途中・一部失敗で進めなかったとき（HTTP 200 の { ok: false }）も、だまらずに知らせる。
 */
function nextNote(status, data) {
  if (status === 401) return NOTE_RECONNECT
  if (data?.stale === true) return NOTE_CHANGED
  if (!(status >= 200 && status < 300)) return NOTE_FAILED
  if (data?.ok === false) return NOTE_NEXT_WAIT
  return ''
}

/** 書きかけの鍵（質問の鍵＋「|」＋版）から、質問の鍵だけを取る。 */
function questionOf(dk) {
  const s = String(dk ?? '')
  const cut = s.lastIndexOf('|')
  return cut > 0 ? s.slice(0, cut) : ''
}
/** 2つの書きかけの鍵が、同じ質問（版だけ違う）のものか。 */
function sameQuestion(a, b) {
  const k = questionOf(a)
  return Boolean(k) && k === questionOf(b)
}
/**
 * いまの一覧にある質問について、前の版（質問の鍵は同じで版 qv が違う）の書きかけを片づける。
 *   戻り値：[{ from, to, drop }, ...]。to＝いまの版の鍵。drop＝捨てる前の版の鍵（全部）。
 *   from＝文を引き継ぐ元（drop の中の1つ）。引き継がないときは null。
 *   引き継ぐのは文だけ（選んだ番号は引き継がない）。いまの版にもう文があるときは引き継がない。
 * 前の版がいくつもあるときは、直前に出していた版（prefer）、なければ最後に書いた版（at が新しい）の文を引き継ぐ。
 *   前の版は全部捨てる（残すと、いまの版の文を消したときに、もっと古い文が戻ってくる）。
 */
function draftMoves(drafts, questions, prefer = '') {
  const live = new Map()
  for (const q of Array.isArray(questions) ? questions : []) {
    if (typeof q?.key !== 'string' || !q.key) continue
    live.set(q.key, `${q.key}|${q.qv ?? ''}`)
  }
  const stale = new Map()
  for (const [dk] of drafts) {
    const to = live.get(questionOf(dk))
    if (!to || to === dk) continue
    if (!stale.has(to)) stale.set(to, [])
    stale.get(to).push(dk)
  }
  const out = []
  const textOf = (dk) => String(drafts.get(dk)?.text ?? '')
  for (const [to, drop] of stale) {
    let from = null
    if (!textOf(to).trim()) {
      const withText = drop.filter((dk) => textOf(dk).trim())
      if (withText.includes(prefer)) from = prefer
      else {
        for (const dk of withText) {
          const at = Number(drafts.get(dk)?.at) || 0
          if (from === null || at >= (Number(drafts.get(from)?.at) || 0)) from = dk
        }
      }
    }
    out.push({ from, to, drop })
  }
  return out
}
/** 知らせの頭に付ける、質問の短い文（長ければ「…」で切る）。 */
function shortLabel(text) {
  const chars = [...String(text ?? '').replace(/\s+/g, ' ').trim()]
  return chars.length > LABEL_MAX ? chars.slice(0, LABEL_MAX - 1).join('') + '…' : chars.join('')
}

/** 書きかけをこのタブの間だけ覚える形（sessionStorage 用）。20件まで・1日まで。質問の文は入れない（鍵と自分の書いた文だけ）。 */
const DRAFT_STORE_KEY = 'rpg.phone.drafts.v1'
const DRAFT_MAX = 20
const DRAFT_KEEP_MS = 24 * 60 * 60 * 1000
function packDrafts(map, now) {
  const rows = []
  for (const [dk, d] of map) {
    const text = String(d?.text ?? '').slice(0, MAX_ANSWER_CHARS)
    const picked = Number.isInteger(d?.picked) ? d.picked : null
    if (!text && picked === null) continue
    rows.push([String(dk).slice(0, 300), text, picked, Number.isFinite(d?.at) ? d.at : now])
  }
  return JSON.stringify(rows.slice(-DRAFT_MAX))
}
function unpackDrafts(raw, now) {
  const out = new Map()
  let rows = null
  try {
    rows = JSON.parse(String(raw ?? ''))
  } catch {}
  if (!Array.isArray(rows)) return out
  for (const r of rows.slice(-DRAFT_MAX)) {
    if (!Array.isArray(r) || typeof r[0] !== 'string' || !r[0] || r[0].length > 300 || typeof r[1] !== 'string') continue
    const at = Number(r[3])
    if (!Number.isFinite(at) || at > now + 60_000 || now - at > DRAFT_KEEP_MS) continue
    const picked = Number.isInteger(r[2]) && r[2] >= 0 && r[2] < 64 ? r[2] : null
    const text = r[1].slice(0, MAX_ANSWER_CHARS)
    if (!text && picked === null) continue
    out.set(r[0], { text, picked, at })
  }
  return out
}
// ---- pure:end ----

const $ = (id) => document.getElementById(id)
const icons = new Map()
// 読めなかったアイコンを、次に頼んでよい時刻と、その間（1分から、読めないたびに倍。15分まで。アイコンの無いボットに頼み続けない）。
const iconWait = new Map()
const ICON_WAIT_MS = 60_000
const ICON_WAIT_MAX_MS = 15 * 60_000
const iconDue = (id) => !icons.has(id) && !((iconWait.get(id)?.at ?? 0) > Date.now())
// 下のタブは、中身が変わったときだけ作り直す（読み込みのたびに作り直して、押している指・手元を外さない）。
let lastTabs = ''
// 最後に #page へ丸ごと入れた中身（同じなら入れ直さない。PC の screen-render.js の lastHtml と同じ考え）。
//   鍵が切れた・読めなかったなどで #page をほかの物に替えたら '' に戻して、次は必ず描く。
let lastPage = ''
let lastStale = ''
// 上の数の小窓（返事待ち・許可待ちは押せる）も、中身が前と同じなら入れ直さない（押している最中に消さない）。
let lastCounts = ''
/** きめることの部品ごとに、最後に入れた HTML。 */
const lastPart = new WeakMap()
// 続けて読めなかった回数と、最後に読めた時刻。
let failCount = 0
let lastOkAt = 0
// 「ほか」が開いていたか（開いた・閉じた瞬間に手元を動かすため）。
let sheetWasOpen = false
/** いま押した下のタブ・「ほか」の中のボタンの目印（{ key, from: 'tabs' | 'sheet' }）。 */
let tapTab = null

// 指で押して開いた HP・MP の内訳（.gbox の id）。
const tipsOpen = new Set()

// phone.js が動いたので、古い端末向けの「画面を出せませんでした」の案内を消す（動かない端末では CSS が12秒後に出す）。
try {
  document.getElementById('phone-boot-fail')?.remove()
} catch {}

// 鍵つき URL で開いた直後にアドレス欄から ?k=... を消す（以降は HttpOnly Cookie で通信）。
try {
  const u = new URL(location.href)
  if (u.searchParams.has('k')) {
    u.searchParams.delete('k')
    history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + u.hash)
  }
} catch {}

let st = null
let nav = { page: 'map', bot: null, q: null, talking: null, done: null, seq: 0, zuRoom: null }
// 書きかけは、読み込み直し・スリープからの復帰でも消えないよう、このタブの間だけ sessionStorage にも置く（使えなければ今までどおり画面の中だけ）。
const draftStore = (() => {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
})()
function loadDrafts() {
  try {
    return unpackDrafts(draftStore?.getItem(DRAFT_STORE_KEY), Date.now())
  } catch {
    return new Map()
  }
}
function saveDrafts() {
  try {
    if (!draftStore) return
    if (ui.drafts.size) draftStore.setItem(DRAFT_STORE_KEY, packDrafts(ui.drafts, Date.now()))
    else draftStore.removeItem(DRAFT_STORE_KEY)
  } catch {}
}
function setDraft(dk, patch) {
  const cur = ui.drafts.get(dk) ?? { text: '', picked: null }
  // 入れ直して、新しく触ったものを後ろに（あふれたときは古い書きかけから捨てる）。
  ui.drafts.delete(dk)
  ui.drafts.set(dk, { ...cur, ...patch, at: Date.now() })
  saveDrafts()
}
function dropDraft(dk) {
  if (ui.drafts.delete(dk)) saveDrafts()
}
// showSolo＝設定が「分ける」でも、きめることに作業員の許可待ちカードを出す（スマホでは、何を待っているかを読める所がここだけ）。
// noTerminal＝端末タブを開けない（地図の許可待ちの説明を、押した先の「ギルドの詰所を開く」にする）。
const ui = { busy: null, note: '', drafts: loadDrafts(), mode: null, log: null, officeFilter: 'all', mapW: 340, more: false, showSolo: true, noTerminal: true, onPhone: true }
/**
 * きめることに出す知らせ（ui.note）の中身。描くたびに、いま出している質問に合わせて文を組み立てる。
 *   result＝送った結果 { dk, label, key, seen, own }。いま出している質問が dk と違えば、どの質問への返事かを頭に付ける。
 *   swap＝読み込みで質問が入れ替わった知らせ（NOTE_Q_*）。plain＝そのほか（訳す前の文＝辞書の鍵。出すときに訳すので、言葉を切り替えても前の言葉が残らない）。
 */
const say = { result: null, swap: '', plain: '' }
/** そのほかの知らせを置く（空なら全部消す）。 */
function setNote(text = '') {
  say.result = null
  say.swap = ''
  say.plain = text
  ui.note = text
}
/** 送った結果の知らせを置く（dk＝送った質問の書きかけの鍵。label＝その質問の短い文）。 */
function setResult(dk, label, key) {
  say.result = { dk: dk || '', label: label || '', key, seen: false, own: false }
  say.swap = ''
  say.plain = ''
}
/** 質問を替えた・ページを移ったとき：前の知らせを消す。まだ一度も画面に出していない送った結果だけは残す（見ないまま消さない）。 */
function forgetNote() {
  if (say.result && !say.result.seen) {
    say.swap = ''
    say.plain = ''
  } else setNote('')
}
/** いま出している質問（shownDk）に合わせた、知らせの文。 */
function noteText(shownDk) {
  const out = []
  const r = say.result
  if (r) {
    const msg = t(r.key)
    out.push(r.dk && r.label && r.dk !== shownDk ? t(NOTE_FOR, { q: r.label, msg }) : msg)
  }
  if (say.swap) out.push(t(say.swap))
  if (say.plain) out.push(t(say.plain))
  return out.join(' ')
}
let logFor = null
// 会話ログの読み込みの通し番号（ページを離れたら進めて、途中の読み込みの結果は捨てる）と、定期の読み直しの回数。
let logSeq = 0
let logTick = 0
/** 会話ログは、ボットが書いている間だけ、定期の読み込みの何回かに1回読み直す。 */
const LOG_EVERY = 2
// 出している中身（ui.log）とは別に、「次の回に読み直す」の印を持つ（読み直しに失敗しても前の中身を出したままにするので、
//   出している中身だけでは失敗したことが分からない）。ボットが書き終わった（working → ほか）ときも、最後の中身を読み直す。
let logRetry = false
let logBot = null
let logBotLive = false
/** 送る・つぎ・ペアリング・会話ログの通信は、20秒で切り上げる（読み込みは PARTY_TIMEOUT_MS）。 */
const SEND_TIMEOUT_MS = 20_000
// 押して描き直している間だけ true（自分で質問を切り替えたのか、読み込みで入れ替わったのかを見分ける）。
let byUser = false
// 自分が送った（送っている・届いたかもしれない）質問の書きかけの鍵（鍵＋版）。
//   この質問が自分の送信で画面から消えたときは、「質問が替わりました」を出さない。
//   はっきり断られた（何も送っていない）とき・そのあと書き直したときは外す（そのあとで消えたら、ほかで閉じられたということ）。
let ownDk = ''
// 版が変わって文だけ引き継いだ書きかけの鍵（その質問を出したときに1回、読み直しを促す）。
const carried = new Set()
// 最後に見た「✓ 送った」の印（新しく付いたら、前の知らせを消す）。
let lastDone = ''
// 日本語の変換中か（変換中は、打つたびの描き直しをしない）。
let composing = false
// 描いている途中か（描いている最中に起きた手元の移動から、入れ子でもう一度描き始めない）。
let drawing = false
// 描いている最中に「描いて」が来たか（描き終わってから描き直す）。DRAW_PASSES＝1回の draw() で描く回数の上限。
let redraw = false
const DRAW_PASSES = 3

const initParams = new URLSearchParams(location.search)
const initPage = initParams.get('page')
if (PHONE_PAGES.some((p) => p.id === initPage)) nav.page = initPage
const initBot = initParams.get('bot')
if (initBot) nav.bot = initBot

// 辞書は、使う言葉の1つだけを読む（前は開くたびに9つ全部）。日本語は辞書がいらない。
//   読めなかったとき（回線が悪い）は今の言葉のまま動かし、次の読み込みでまた試す。印（?r=）は、失敗を覚えるブラウザで読み直すため。
const loadDict = dictLoader({
  load: (lang, n) => import(`./i18n/${lang}.js${n ? `?r=${n}` : ''}`).then((m) => m.default),
  has: hasDict,
  add: addDict,
  late: (lang) => (st ? draw() : applyLang(lang))
})
const ensureDict = (id) => loadDict(langOf(id))

function titleOf(id) {
  return t(PHONE_PAGES.find((p) => p.id === id)?.label ?? 'マップ')
}

// 言葉。データが届く前（鍵が違うときの知らせなど）は、スマホのブラウザの言葉。届いたら PC で選んだ言葉。
function applyLang(lang) {
  setLang(lang)
  document.documentElement.lang = getLang()
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t)
  const nav = $('phone-tabs')
  if (nav) nav.setAttribute('aria-label', t('ページ切替'))
  const sheet = $('phone-sheet')
  if (sheet) sheet.setAttribute('aria-label', t('ほか'))
  document.title = t('RPGameMenu（スマホ）')
  lastTabs = ''
  lastPage = ''
  lastCounts = ''
  drawOffline()
}

/** 時刻を、選んだ言葉の書き方で（時:分）。 */
function clockText(ms) {
  try {
    return new Date(ms).toLocaleTimeString(localeOf(getLang()), { hour: '2-digit', minute: '2-digit' })
  } catch {
    const d = new Date(ms)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
}
/** つながらない知らせ（上の見出しの中）。変わったときだけ書きかえる（読み上げを繰り返さない）。 */
function drawOffline() {
  const el = $('phone-offline')
  if (!el) return
  const m = offlineModel(failCount, lastOkAt)
  const text = m.show ? t(m.key, m.at ? { time: clockText(m.at) } : undefined) : ''
  if (el.textContent !== text) el.textContent = text
  if (el.hidden !== !m.show) el.hidden = !m.show
}
/** PC が Orca・送った記録を読めていない知らせ（上の見出しの中）。変わったときだけ書きかえる。 */
function drawErrors() {
  const el = $('phone-error')
  if (!el) return
  const text = [st?.error ? t(NOTE_ORCA_ERR) : '', st?.recordError ? t(NOTE_RECORD_ERR) : ''].filter(Boolean).join(' ')
  if (el.textContent !== text) el.textContent = text
  if (el.hidden !== !text) el.hidden = !text
}
/** 上の数の小窓。「返事待ち」はきめることへ、「許可待ち」はギルドの詰所へ飛べる。前と同じ中身なら入れ直さない。 */
function drawCounts() {
  const el = $('phone-counts')
  if (!el) return
  const html = counts(st)
  if (html === lastCounts) return
  lastCounts = html
  const back = focusKey(el)
  el.innerHTML = html
  restoreFocus(el, back)
}
function markOnline() {
  failCount = 0
  lastOkAt = Date.now()
  drawOffline()
}
function markOffline() {
  failCount++
  drawOffline()
}
/** 文を入れ、もとの鍵も付ける（辞書があとから届いたとき、applyLang がその言葉に替える）。 */
function sayIn(el, key) {
  el.dataset.t = key
  el.textContent = t(key)
}
/** 日本語でないスマホで、辞書が届くまで隠していた始めの文（phone-boot.js・party.css の .lang-wait）を出す。 */
function showWords() {
  document.documentElement?.classList?.remove?.('lang-wait')
}
const firstLang = detectLang(navigator.languages?.length ? navigator.languages : [navigator.language])
applyLang(firstLang)
const firstDict = ensureDict(firstLang).then(() => {
  if (!st) applyLang(firstLang)
  showWords()
})

function applyAssets(root) {
  for (const s of root.querySelectorAll('[data-bg]')) {
    const raw = String(s.dataset.bg ?? '')
    if (BG_OK.test(raw)) {
      const normalized = raw.startsWith('./') ? `/public/${raw.slice(2)}` : raw
      s.style.backgroundImage = `url(${normalized})`
    }
  }
  for (const b of root.querySelectorAll('[data-w]')) {
    b.style.width = `${Math.max(0, Math.min(100, Number(b.dataset.w) || 0))}%`
  }
  const px = (v) => `${Math.max(0, Math.min(20000, Math.round(Number(v) || 0)))}px`
  for (const s of root.querySelectorAll('[data-px]')) {
    s.style.left = px(s.dataset.px)
    s.style.top = px(s.dataset.py)
  }
  for (const s of root.querySelectorAll('[data-ph]')) s.style.height = px(s.dataset.ph)
  for (const s of root.querySelectorAll('[data-pw]')) s.style.width = px(s.dataset.pw)
  for (const s of root.querySelectorAll('[data-icon]')) {
    const id = s.dataset.icon
    if (iconDue(id)) {
      icons.set(id, null)
      timed(PARTY_TIMEOUT_MS, async (sig) => {
        const r = await fetch(`/api/icon?bot=${encodeURIComponent(id)}`, { credentials: 'same-origin', ...sig })
        return r.ok ? r.json() : null
      })
        .catch(() => null)
        .then((r) => {
          if (r && typeof r.url === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(r.url)) {
            icons.set(id, r.url)
            iconWait.delete(id)
            draw()
            return
          }
          icons.delete(id)
          const ms = Math.min(ICON_WAIT_MAX_MS, (iconWait.get(id)?.ms ?? ICON_WAIT_MS / 2) * 2)
          iconWait.set(id, { ms, at: Date.now() + ms })
        })
    } else if (icons.get(id) && !s.querySelector('img')) {
      const img = document.createElement('img')
      img.src = icons.get(id)
      img.alt = ''
      s.replaceChildren(img)
    }
  }
}

/**
 * スマホで押してよいものだけを残す。PC でできることのうち、スマホでできるものは最初から全部押せる
 *   （きめることの選択肢・入力・送信・つぎ・確認の省略、せっていの各項目、地図の形・❗だけ・入れかえ）。
 * 仕組みの上でできないもの（チャットを開く・端末タブを開く）は押せない。
 * 地図の「作業員の詰所」（open-lodge）・作業員の駒（open-worker）・許可待ちだけのときの「あなた」「みんなのキュー」
 *   （warp-decide の mode="worker"）は、スマホではギルドの詰所へ飛ぶ（端末タブは開かない。押しても無反応、をなくす）。
 */
export const PHONE_ACTIONS = Object.freeze(['page', 'status', 'mate', 'decide', 'pickq', 'jump-quest', 'jump-rec', 'office-filter', 'warp-decide', 'open-lodge', 'open-worker',
  'pick', 'quickpick', 'submit', 'next', 'quick',
  'theme', 'matchFrameColor', 'shelf', 'workerAlign', 'workerWait', 'askTalk', 'plainFont', 'smallArt', 'mpMax', 'job', 'youName',
  'mapform', 'only', 'swap', 'swappick', 'swapno'
])
/** スマホで選べる選ぶ箱（言葉・あなたの見た目・せっていのなかま・きめることの答えの送り先）。 */
export const PHONE_SELECTS = Object.freeze(['langPick', 'youLook', 'matePick', 'sendto'])
function enforcePhone(root) {
  for (const el of root.querySelectorAll('button[data-act], select')) {
    const act = el.dataset.act
    if (el.tagName === 'SELECT') {
      if (!PHONE_SELECTS.includes(act)) el.disabled = true
      continue
    }
    // ギルドの中の作業員（open-worker）は、もうギルドにいるので押せないまま（飛ぶ先がない）。
    if (!PHONE_ACTIONS.includes(act) || el.dataset.go === 'chat' || (act === 'open-worker' && nav.page === 'zu')) el.disabled = true
  }
}

/** 手元（フォーカス）のある部品の目印。描き直したあと、同じ目印の部品へ戻す。 */
function focusKey(root) {
  const a = document.activeElement
  if (!a || !root || typeof root.contains !== 'function' || !root.contains(a) || a === root) return null
  if (a.id) return `#${a.id}`
  const d = a.dataset ?? {}
  if (!d.act) return null
  const pick = (k) => (d[k] ? `[data-${k}="${String(d[k]).replace(/["\\]/g, '\\$&')}"]` : '')
  return `[data-act="${String(d.act).replace(/["\\]/g, '\\$&')}"]${pick('page')}${pick('bot')}${pick('q')}${pick('o')}${pick('filter')}${pick('mode')}`
}
/** 部品そのものから目印を作る（iPhone の Safari は押したボタンに手元を移さないので、activeElement を当てにしない）。 */
function keyOf(el) {
  const d = el?.dataset ?? {}
  if (el?.id) return `#${el.id}`
  if (!d.act) return null
  const q = (v) => String(v).replace(/["\\]/g, '\\$&')
  return `[data-act="${q(d.act)}"]${d.page ? `[data-page="${q(d.page)}"]` : ''}`
}
function restoreFocus(root, key) {
  if (!key || !root) return
  try {
    const el = root.querySelector(key)
    if (el && typeof el.focus === 'function' && !el.disabled) el.focus({ preventScroll: true })
  } catch {}
}
/** 「ほか」を開いている間は、後ろ（上の見出しと本文）を inert にして、手元・読み上げが後ろへ行かないようにする。 */
function setBackInert(on) {
  const shell = $('phone')
  if (!shell) return
  if (on) {
    shell.setAttribute('inert', '')
    shell.setAttribute('aria-hidden', 'true')
  } else if (shell.getAttribute('inert') !== null || shell.getAttribute('aria-hidden') !== null) {
    shell.removeAttribute('inert')
    shell.removeAttribute('aria-hidden')
  }
  if ('inert' in shell) shell.inert = on
}
/** 下のタブの本当の高さを CSS（--phone-tabs-h）へ。2行に折れたタブでも本文が隠れないように。 */
function measureTabs() {
  const tEl = $('phone-tabs')
  const h = Math.round(Number(tEl?.offsetHeight) || 0)
  const style = document.documentElement?.style
  if (h > 0 && style && typeof style.setProperty === 'function') style.setProperty('--phone-tabs-h', `${h}px`)
}

/** 下に固定したタブと「ほか」の中身を描く。 */
function drawTabs() {
  const tEl = $('phone-tabs')
  const sEl = $('phone-sheet')
  if (!tEl) return
  // きめることのタブには、返事待ちの質問の数を出す（上の数と同じ一覧から数える）。
  const m = tabModel(PHONE_PAGES, nav.page, ui.more, Array.isArray(st?.questions) ? st.questions.length : 0)
  // 数の読み上げは、画面に出さない字（.sr-only）で持つ。見える数字（<b>）は読み上げから外す（下の aria-hidden）。
  //   <b> の aria-label は前の形の名残。aria-hidden の中なので読み上げには使われない。
  const badge = (n) => (n > 0 ? `<b class="phone-badge" aria-label="${e(t('返事待ち'))} ${n}">${n > 99 ? '99+' : n}</b><span class="sr-only"> ${e(t('返事待ち'))} ${n}</span>` : '')
  const html =
    m.main
      .map((p) => `<button class="tog phone-tab${p.badge > 0 ? ' has-badge' : ''}" data-act="page" data-page="${e(p.id)}" aria-pressed="${p.on}"><span>${tabName(t(p.label), getLang(), p.id, e)}</span>${badge(p.badge)}</button>`)
      .join('') +
    `<button class="tog phone-tab phone-tab-more" data-act="more" aria-pressed="${m.more.on}" aria-expanded="${m.more.open}" aria-controls="phone-sheet"><span>${e(t(m.more.label))}</span>${m.more.sub ? `<small>${e(t(m.more.sub))}</small>` : ''}</button>`
  const sheet = m.more.open
    ? `<div class="phone-sheet-win win">${m.sheet.map((p) => `<button class="tog phone-sheet-btn" data-act="page" data-page="${e(p.id)}" aria-pressed="${p.on}">${e(t(p.label))}</button>`).join('')}</div>`
    : ''
  const all = html + '\n' + sheet
  if (all === lastTabs) return
  lastTabs = all
  // 作り直す前に、手元がタブ・「ほか」の中にあったかを覚える（作り直すと押したボタンが消えて、手元が迷子になる）。
  const active = document.activeElement
  const inTabs = Boolean(active && typeof tEl.contains === 'function' && tEl.contains(active))
  const inSheet = Boolean(active && sEl && typeof sEl.contains === 'function' && sEl.contains(active))
  // iPhone の Safari は、押したボタンに手元を移さない。押したタブの目印（tapTab）も使う（VoiceOver で押したときも迷子にしない）。
  const hint = tapTab
  tapTab = null
  const tabKey = inTabs ? focusKey(tEl) : hint?.from === 'tabs' ? hint.key : null
  tEl.innerHTML = html
  for (const b of tEl.querySelectorAll('.phone-badge')) b.setAttribute('aria-hidden', 'true')
  if (sEl) {
    sEl.innerHTML = sheet
    sEl.hidden = !m.more.open
  }
  setBackInert(m.more.open)
  const opened = m.more.open && !sheetWasOpen
  const closed = !m.more.open && sheetWasOpen
  sheetWasOpen = m.more.open
  if (opened && sEl) {
    // 開いたら、中の今のページ（なければ最初のボタン）へ手元を移す。
    const first = sEl.querySelector('[aria-pressed="true"]') ?? sEl.querySelector('button')
    if (first && typeof first.focus === 'function') first.focus({ preventScroll: true })
  } else if (tabKey) {
    // 下のタブを押した（ページを替えた・「ほか」を閉じた）：押したタブへ手元を戻す。
    restoreFocus(tEl, tabKey)
  } else if (closed && (inSheet || hint || !active || active === document.body)) {
    // 閉じたら「ほか」へ戻す（中のページを選んで閉じたときも、Esc・外側で閉じたときも）。
    const more = tEl.querySelector('[data-act="more"]')
    if (more && typeof more.focus === 'function') more.focus({ preventScroll: true })
  }
  measureTabs()
}

function draw() {
  if (!st) return
  // 描いている最中に来た「描いて」は捨てずに覚えておき、描き終わってから描き直す（最新の中身を取りこぼさない）。
  //   入れ子では描かない。描き直しがまた「描いて」を呼んでも、DRAW_PASSES 回で止める（終わらない描き直しにしない）。
  if (drawing) {
    redraw = true
    return
  }
  drawing = true
  try {
    for (let pass = 0; pass < DRAW_PASSES; pass++) {
      redraw = false
      drawNow()
      if (!redraw) break
    }
  } finally {
    drawing = false
    redraw = false
  }
}
/** 答えを決められる部品（選択肢・送るボタン）か。 */
const isAnswerPart = (el) => ['pick', 'quickpick', 'submit'].includes(el?.dataset?.act)
/** いま出ている「✓ 送った」が、その書きかけの鍵（鍵＋版）の質問のものか。 */
const doneIs = (dk) => Boolean(dk && nav.done) && `${nav.done.key ?? ''}|${nav.done.qv ?? ''}` === dk
/**
 * 出していた質問（oldDk）が画面から消えたのは、自分の送信のせいか。
 *   自分が送った質問で、版が変わったのではなく（版が変わったのは、ほかで書きかえられた）、
 *   「✓ 送った」が出ているなら、それが同じ鍵＋版のものであること。
 */
function ownSwap(oldDk, newDk) {
  if (!ownDk || ownDk !== oldDk || sameQuestion(oldDk, newDk)) return false
  if (!newDk && nav.done) return doneIs(oldDk)
  return true
}
function drawNow() {
  const lang = langOfState(st)
  if (lang !== getLang() && hasDict(lang)) applyLang(lang)
  showWords()
  document.documentElement.dataset.theme = st.theme ?? 'yozora'
  document.body.dataset.theme = st.theme ?? 'yozora'
  // 画面の上の帯（時計・電池）の色も、選んだテーマに合わせる。
  const bar = document.querySelector('meta[name="theme-color"]')
  const color = barColor(st.theme)
  if (bar && bar.getAttribute('content') !== color) bar.setAttribute('content', color)
  document.documentElement.classList.toggle('plain', Boolean(st.prefs?.plainFont))

  nav = { ...nav, done: st.done ?? null }
  // 「✓ 送った」が新しく付いたら、前の知らせ（送信できませんでした など）は消す（食い違う2つを並べない）。
  const doneMark = nav.done ? `${nav.done.key ?? ''}|${nav.done.qv ?? ''}` : ''
  // 「✓ 送った」から次の質問へ進んだときも、前の知らせは消す（前の質問についての知らせを、次の質問の下に残さない）。
  if ((doneMark && doneMark !== lastDone) || (lastDone && !doneMark)) setNote('')
  lastDone = doneMark

  drawCounts()
  drawErrors()

  drawTabs()

  const h = $('title')
  if (h) h.textContent = titleOf(nav.page)

  const b = pickBot(nav, st.bots)
  if (b && !nav.bot) nav.bot = b.id

  const pageEl = $('page')
  // いま出している質問の入力欄（描き直す前）。打っていたか・書きかけがあったかを、書きかけを片づける前に見ておく。
  const old = $('free')
  const oldDk = old && old.isConnected ? String(old.dataset?.dk ?? '') : ''
  const active = document.activeElement
  // 入力欄だけでなく、選択肢・送るボタンに手元があったときも「答えようとしていた」と数える。
  const onAnswer = Boolean(oldDk && active && (active === old || (isAnswerPart(active) && pageEl?.contains?.(active))))
  const oldDraft = oldDk ? ui.drafts.get(oldDk) : null
  const hadDraft = Boolean(String(oldDraft?.text ?? '').trim()) || Number.isInteger(oldDraft?.picked)

  // 質問の鍵は同じで版だけ変わった書きかけは、文だけ新しい版へ引き継ぐ（選んだ番号は引き継がない）。
  // 前の版の書きかけは全部片づける（引き継いだ印 carried も）。
  let tidied = false
  for (const m of draftMoves(ui.drafts, st.questions, oldDk)) {
    const text = m.from ? String(ui.drafts.get(m.from)?.text ?? '') : ''
    for (const dk of m.drop) {
      ui.drafts.delete(dk)
      carried.delete(dk)
    }
    tidied = true
    if (m.from) {
      setDraft(m.to, { text })
      carried.add(m.to)
    }
  }
  if (tidied) saveDrafts()

  if (pageEl) {
    let parts = nav.page === 'decide' ? decideParts(st, nav, ui) : null
    // 打っている最中に、読み込みで質問が入れ替わった（別の質問になった・版が変わった・閉じられた）か。
    //   自分で切り替えた（byUser）・自分の送信で替わった（ownSwap）ときは数えない。
    const newDk = parts?.dk ?? ''
    const swapped = Boolean(oldDk) && nav.page === 'decide' && oldDk !== newDk && !byUser
    let warn = ''
    if (swapped && !ownSwap(oldDk, newDk)) {
      if (sameQuestion(oldDk, newDk)) {
        if (onAnswer || hadDraft || carried.has(newDk)) warn = NOTE_Q_EDITED
      } else if (newDk || nav.done) {
        if (onAnswer || hadDraft) warn = NOTE_Q_SWAPPED
      } else if (hadDraft) {
        // 質問が1つもなくなった（ほかで閉じられた）。書きかけは残してあることを知らせる。
        warn = NOTE_Q_CLOSED
      }
    }
    // ほかのページにいる間に版が変わって文を引き継いだ質問は、出したときに1回だけ読み直しを促す。
    if (!warn && newDk && carried.has(newDk)) warn = NOTE_Q_EDITED
    if (newDk) carried.delete(newDk)
    // 「質問が閉じられました」は、質問が1つもない間だけの知らせ。新しい質問が出たら消す（新しい質問の下に残さない）。
    if (newDk && say.swap === NOTE_Q_CLOSED) say.swap = ''
    // 自分の質問の下に一度出した「もう送ってあります」は、出している質問がその質問でなくなったら消す
    //   （一覧から消えた・別の質問に替わった。「✓ 送った」を通らずに替わっても、前の質問についての知らせを別の質問の下に残さない）。
    //   ほかのページにいる間は、戻ったとき（go の forgetNote）に消える。
    //   まだ自分の質問の下に出していない結果（別の質問を出している間に返った返事）は、頭を付けて出す。
    const res = say.result
    if (res?.key === NOTE_ALREADY && res.own && nav.page === 'decide' && res.dk !== newDk) say.result = null
    if (warn) {
      // 送った結果の知らせ（届いたかもしれません など）は消さずに、並べて出す。
      say.swap = warn
      say.plain = ''
    }
    // 知らせの文は、いま出している質問に合わせて組み立てる（別の質問への返事なら、どの質問かを頭に付ける）。
    const noteNow = noteText(newDk)
    if (noteNow !== ui.note) {
      ui.note = noteNow
      if (parts) parts = decideParts(st, nav, ui)
    }
    if (nav.page === 'decide' && say.result) {
      say.result.seen = true
      // own＝その質問そのものの下に出した。
      if (say.result.dk && say.result.dk === newDk) say.result.own = true
    }
    const partSig = (n) => parts?.[n] ?? ''
    if (old && old.isConnected && parts?.dk && old.dataset?.dk === parts.dk) {
      // 同じ質問の入力欄は作り直さず、選択肢・ボタン・古いデータ警告だけを一か所で更新する。
      // どれも、中身が前と同じなら入れ直さない（押している指・読み上げの位置を外さない）。
      const staleHtml = staleBar(st)
      if (staleHtml !== lastStale) {
        for (const s of pageEl.querySelectorAll('.stale')) s.remove()
        if (staleHtml) pageEl.insertAdjacentHTML('afterbegin', staleHtml)
        lastStale = staleHtml
      }
      for (const n of DECIDE_PARTS) {
        const el = pageEl.querySelector(`[data-part="${n}"]`)
        if (el && lastPart.get(el) !== partSig(n)) {
          const back = focusKey(el)
          el.innerHTML = parts[n]
          lastPart.set(el, partSig(n))
          restoreFocus(el, back)
        }
      }
      // 部品を差し替えたので、ページ全体の「前の中身」はもう今の画面と同じではない（次に丸ごと描くときは必ず描く）。
      lastPage = ''
      old.disabled = Boolean(parts.busy)
      // 送っている間など入力欄が止まっている間に、欄の中身が覚えている書きかけとずれたら、書きかけに合わせ直す。打っている最中は触らない。
      if (document.activeElement !== old || old.disabled) {
        const kept = String(ui.drafts.get(parts.dk)?.text ?? '')
        if (old.value !== kept) old.value = kept
      }
      applyAssets(pageEl)
      enforcePhone(pageEl)
    } else {
      if (nav.page === 'map') {
        const w = Math.floor(pageEl.clientWidth || window.innerWidth - 36)
        ui.mapW = Math.max(280, Math.min(480, w))
      }
      // 304 や中身が同じ読み込みでは、#page を丸ごと入れ直さない（スクロール位置・手元・読み上げを保つ）。
      //   待ち時間（N分待ち）など時間で変わる字が変わったときだけ描き直す。
      const staleHtml = staleBar(st)
      // せっていなどを変えられなかったときの知らせ（きめることは、答えの知らせの所に出す）。
      const actHtml = ui.actNote ? `<p class="note bad act-note" role="alert">${e(t(ui.actNote))}</p>` : ''
      const html = staleHtml + actHtml + page(st, nav, ui)
      const sig = `${nav.page}\n${html}`
      // 名前の欄で打っている間は丸ごと描き直さない（打った字・カーソルを消さない。手元が離れたら描き直す）。
      if (sig !== lastPage && !typingName()) {
        const back = focusKey(pageEl)
        pageEl.innerHTML = html
        lastPage = sig
        lastStale = staleHtml
        if (parts?.dk) {
          for (const n of DECIDE_PARTS) {
            const el = pageEl.querySelector(`[data-part="${n}"]`)
            if (el) lastPart.set(el, partSig(n))
          }
        }
        applyAssets(pageEl)
        enforcePhone(pageEl)
        // 読み込みで質問が入れ替わったときは、新しい質問の入力欄へ手元を戻さない
        //   （キーボードが出たまま、前の質問のつもりで次の質問に打ち続けない。送信は取り消せない）。
        // 選択肢・送るボタンへも戻さない（同じ番号の選択肢に手元が移ると、決定キー1つで新しい版に送ってしまう）。
        //   手元は質問の文へ移す（読み上げ・キーボードの人が、変わった質問から読み直せる）。
        if (swapped && (back === '#free' || /^\[data-act="(pick|quickpick|submit)"\]/.test(String(back ?? '')))) {
          composing = false
          focusQuestion(pageEl)
        } else restoreFocus(pageEl, back)
      } else {
        // 中身は同じ：届いたアイコンだけ当てる（作り直さない）。
        applyAssets(pageEl)
      }
    }
    if (nav.page === 'decide') drawCount()
    // 開いていた HP・MP の内訳は、描き直しても開いたままにする。
    for (const id of tipsOpen) $(id)?.classList.add('tip-on')
  }
  // 送った結果などの知らせだけを読み上げる（変わったときだけ）。
  const sayEl = $('phone-say')
  const sayNow = nav.page === 'decide' ? ui.note : ''
  if (sayEl && sayEl.textContent !== sayNow) sayEl.textContent = sayNow

  if (nav.page === 'log' && b && logFor !== b.id && ui.log?.bot !== b.id) {
    void loadLog(b.id)
  }
}

/** 質問の文へ手元を移す（押せる部品ではないので、決定キーを押しても何も送らない）。質問が出ていなければ何もしない。 */
function focusQuestion(root) {
  try {
    const el = root?.querySelector?.('p.q')
    if (!el || typeof el.focus !== 'function') return
    el.setAttribute('tabindex', '-1')
    el.focus({ preventScroll: true })
  } catch {}
}

/**
 * 書いた分だけ伸びる入力欄（field-sizing）が無い iOS では、高さをこちらで伸ばす（上限は party.css の max-height）。
 *   伸ばすだけで縮めない（縮めると打つたびに画面が跳ねる）。
 */
const NEEDS_GROW = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && !CSS.supports('field-sizing', 'content')
function growFree(el) {
  if (NEEDS_GROW && el && el.scrollHeight > el.clientHeight) el.style.height = `${el.scrollHeight + 6}px`
}

/** 入力欄の字数。1800字を超えたら「1850/2000」と出す（2000字で黙って止まる・貼り付けが黙って切れる、に気づけるように）。 */
function drawCount(el = $('free')) {
  growFree(el)
  const c = $('free-count')
  if (!c) return
  const n = el ? String(el.value ?? '').length : 0
  const text = n > COUNT_FROM ? `${n}/${MAX_ANSWER_CHARS}` : ''
  if (c.textContent !== text) c.textContent = text
  if (c.hidden !== !text) c.hidden = !text
}

/**
 * 通信を時間で切り上げる（電波が悪いとき、ボタンが止まったまま何十秒も待たせない）。
 *   run には { signal } と、時間切れになったかを見る late() を渡す。時間切れで失敗したら、timeout: true の付いた失敗を投げる。
 */
async function timed(ms, run) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  let isLate = false
  const timer = ctl
    ? setTimeout(() => {
        isLate = true
        ctl.abort()
      }, ms)
    : 0
  try {
    return await run(ctl ? { signal: ctl.signal } : {}, () => isLate)
  } catch (err) {
    throw isLate ? Object.assign(new Error('timeout'), { timeout: true }) : err
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 会話ログを読む。keep＝読み直し（前の中身を出したまま読み、読めなかったら前に読めた中身を残す）。
 * ページを離れたら結果は捨てる（logSeq）。20秒で切り上げる。
 */
async function loadLog(bot, keep = false) {
  const seq = ++logSeq
  logFor = bot
  // 読み始めたら「読み直す」の印を下ろす（読んでいる間にボットが書き終わったら、refreshLog がまた立てる）。
  logRetry = false
  let failed = false
  const prev = keep ? ui.log : null
  if (!keep) ui.log = null
  let next
  try {
    next = await timed(SEND_TIMEOUT_MS, async (sig) => {
      const res = await fetch(`/api/log?bot=${encodeURIComponent(bot)}`, { credentials: 'same-origin', ...sig })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return { ...(await res.json()), bot }
    })
  } catch (err) {
    failed = true
    next = prev && prev.ok !== false && prev.bot === bot ? prev : { ok: false, bot, reason: err?.timeout ? NOTE_TIMEOUT : String(err?.message ?? err) }
  }
  if (seq !== logSeq) return
  logFor = null
  // 読めなかったら、前の中身を出したままでも、次の回にもう一度読む。
  if (failed) logRetry = true
  ui.log = next
  draw()
}
/**
 * 定期の読み込みのたびに呼ぶ。会話ログを開いている間、
 *   読めなかったログは次の回に読み直し、ボットが書いている間は LOG_EVERY 回に1回読み直す（最初に開いた中身で止めない）。
 */
function refreshLog() {
  if (!st || nav.page !== 'log') return
  const b = pickBot(nav, st.bots)
  if (!b) return
  // ボットが書き終わった（working → ほか）ら、最後の中身を読み直す（読んでいる途中でも、終わったあとにもう一度）。
  const botLive = b.state === 'working'
  if (logBot === b.id && logBotLive && !botLive) logRetry = true
  logBot = b.id
  logBotLive = botLive
  if (logFor || !ui.log || ui.log.bot !== b.id) return
  logTick++
  const live = ui.log.state === 'working' || botLive
  if (ui.log.ok === false || logRetry || (live && logTick % LOG_EVERY === 0)) void loadLog(b.id, true)
}

let pullSeq = 0
let appliedSeq = 0
// スマホの読み込みを軽くする決まり：
//   ・前に受け取った中身の印（ETag）を送り、同じなら 304（本文なし）で済ませる。時計（st.at）だけ x-rpg-at で進める。
//   ・定期の読み込みは1本ずつ（前のがまだ終わっていなければ、その回は飛ばす）。
//   ・画面が隠れている（別のアプリ・タブ・画面オフ）間は定期の読み込みを止め、見えたらすぐ1回読む。
let partyTag = ''
let pulling = 0
const PARTY_TIMEOUT_MS = 15_000

// 読み込みは1本ずつ。読んでいる途中に「つぎ」・答えの送信が終わったら、重ねずに、終わったあとにもう1回だけ読む。
let pullJob = null
let pullAgain = false
function reload() {
  if (pullJob) {
    pullAgain = true
    return pullJob
  }
  pullJob = (async () => {
    do {
      pullAgain = false
      await pullOnce()
    } while (pullAgain)
  })().finally(() => {
    pullJob = null
  })
  return pullJob
}

// 画面を閉じて（ほかのアプリへ移って）戻ったときのための覚え。
//   napAt＝最後に隠れた時刻。wokeAt＝最後に戻った時刻。pullNow＝いまの読み込み（始めた時刻・切り上げる手・捨てた印）。
let napAt = 0
let wokeAt = 0
let pullNow = null
/** 戻ってからこの間は、つながり直す途中（回線・Tailscale の切り替え）とみなし、失敗を「つながっていない」に数えず早く読み直す。 */
const WAKE_GRACE_MS = 10_000
const WAKE_RETRY_MS = 2000
let wakeTimer = 0

async function pullOnce() {
  const seq = ++pullSeq
  pulling++
  const mine = { at: Date.now(), ctl: null, dropped: false }
  pullNow = mine
  let timer = 0
  try {
    const headers = partyTag && st ? { 'if-none-match': partyTag } : {}
    // 答え（本文の読み終わりまで）が来ないまま止まっても、15秒で切り上げる。
    //   切り上げたら pulling が戻るので、次の定期の読み込み・見えたときの読み込みで取り直す。
    const ctl = typeof AbortController === 'function' ? new AbortController() : null
    mine.ctl = ctl
    if (ctl) timer = setTimeout(() => ctl.abort(), PARTY_TIMEOUT_MS)
    const res = await fetch('/api/party', { credentials: 'same-origin', cache: 'no-store', headers, ...(ctl ? { signal: ctl.signal } : {}) })
    if (seq < appliedSeq) return
    if (res.status === 304 && st) {
      appliedSeq = seq
      markOnline()
      // 前に辞書を読めなかったときは、ここでまた試す（届いたら次の描き直しで言葉が変わる）。
      void ensureDict(langOfState(st))
      // 会話ログを開いている間は、ここで読み直すかを決める（読めなかった・ボットが書いている途中）。
      refreshLog()
      const at = Number(res.headers.get('x-rpg-at'))
      if (Number.isFinite(at) && at > 0) st = { ...st, at }
      // 中身は同じ（通信は省けた）。待ち時間（N分待ち）や時計は時間とともに進むので、draw() は呼ぶ。
      //   draw() は描いた中身を前と比べ、字が本当に変わったときだけ入れ直す。
      draw()
      return
    }
    if (res.status === 401 || res.status === 403) {
      // 鍵が無い画面の案内も、スマホの言葉で出す（辞書が届くまで少しだけ待つ）。
      await firstDict
      if (seq < appliedSeq) return
      appliedSeq = seq
      partyTag = ''
      st = null
      ui.log = null
      logFor = null
      logSeq++
      icons.clear()
      iconWait.clear()
      // 書きかけ（ui.drafts）は消さない。つなぎ直して同じ質問が出たら、続きから書ける。
      ui.more = false
      lastTabs = ''
      lastPage = ''
      lastStale = ''
      lastCounts = ''
      sheetWasOpen = false
      setBackInert(false)
      // PC までは届いている（鍵だけの問題）ので、「つながっていない」は出さない。
      markOnline()
      drawErrors()
      // 見出しを、つながる前の形に戻す（古いまま残さない）。
      const head = $('title')
      if (head) head.textContent = t('パーティ')
      const voice = $('phone-say')
      if (voice) voice.textContent = ''
      $('phone-counts').replaceChildren()
      $('phone-tabs').replaceChildren()
      const sheet = $('phone-sheet')
      if (sheet) {
        sheet.replaceChildren()
        sheet.hidden = true
      }
      // 401 でコードの欄をもう出しているなら、8秒ごとの読み込みで作り直さない
      //   （打ちかけの数字・「コードが合いません」などの知らせを消さない。知らせの読み上げも繰り返さない）。
      if (res.status === 401 && $('pair-code')) return
      // 403 の案内も、もう出ていれば作り直さない（8秒ごとに同じ文を読み上げない）。
      if (res.status === 403 && $('phone-denied')) return
      const p = document.createElement('p')
      if (res.status === 403) p.id = 'phone-denied'
      p.className = 'bad'
      p.setAttribute('role', 'alert')
      sayIn(p, '鍵が違うか、つなぎ直しが必要です。PC の設定画面で最新の URL を確認してください。')
      // 鍵が切れたとき（401）だけ、ペアリングコードで入り直す欄を出す。許されていないアドレス・公開（403）では出さない。
      if (res.status === 401) $('page').replaceChildren(p, pairForm())
      else $('page').replaceChildren(p)
      return
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    await ensureDict(langOfState(data))
    if (seq < appliedSeq) return
    appliedSeq = seq
    partyTag = res.headers.get('etag') ?? ''
    st = data
    markOnline()
    draw()
    refreshLog()
  } catch (err) {
    if (seq < appliedSeq) return
    // 戻ったときに捨てた読み込み（すぐ後ろで読み直している）は、失敗に数えない。
    if (mine.dropped) return
    if (wokeAt && Date.now() - wokeAt < WAKE_GRACE_MS) {
      clearTimeout(wakeTimer)
      wakeTimer = setTimeout(poll, WAKE_RETRY_MS)
      if (st) return
    }
    // 続けて読めなかったら（OFFLINE_AFTER 回）、上に「つながっていません（最後に読めた時刻）」を出す。前の画面はそのまま。
    markOffline()
    if (!st) {
      if ($('pair-code')) return
      lastPage = ''
      $('page').textContent = t('読み込みに失敗しました。接続を確認してください。')
    }
  } finally {
    clearTimeout(timer)
    pulling--
    if (pullNow === mine) pullNow = null
  }
}

const hidden = () => typeof document.visibilityState === 'string' && document.visibilityState === 'hidden'
let lastPoll = 0
function poll() {
  if (hidden() || pulling > 0) return
  lastPoll = Date.now()
  void reload()
}

/**
 * 押してページ・なかま・質問を替える所は、ここを通す。
 *   ・ギルドの詰所の光（zuRoom）は、詰所を開く操作のときだけ付け、ほかの移動では消す。
 *   ・ページが替わったら、前の知らせを消し、会話ログを離れたら中身を捨て（戻ったら読み直す）、上から見せる。
 */
function go(change) {
  const from = nav.page
  nav = { ...nav, zuRoom: null, ...change }
  const moved = nav.page !== from
  if (moved) {
    forgetNote()
    // せっていなどを変えられなかった知らせ・地図の入れかえ中は、ページを替えたら閉じる。
    ui.actNote = ''
    ui.swap = false
    ui.swapPick = null
    ui.swapWhy = ''
    if (from === 'log') {
      ui.log = null
      logFor = null
      logSeq++
      logRetry = false
      logBot = null
    }
  }
  draw()
  // タブは下に固定なので、ページを替えたら（詰所を開いたら）上から見せる。
  if ((moved || nav.zuRoom) && typeof window.scrollTo === 'function') window.scrollTo(0, 0)
}
/** ギルドの詰所を開く（詰所の部屋を光らせ、絞り込みは「ぜんぶ」に戻す。PC の右の棚の open-lodge と同じ）。 */
function goLodge() {
  ui.officeFilter = 'all'
  go({ page: 'zu', zuRoom: 'tsumesho' })
}

document.addEventListener('click', (ev) => {
  const el = ev.target instanceof Element ? ev.target.closest('[data-act]') : null
  if (!el || el.disabled) return
  const d = el.dataset
  // 下のタブ・「ほか」の中を押したら、その目印を覚える（作り直したあと、手元をそこへ戻す）。
  const from = $('phone-tabs')?.contains?.(el) ? 'tabs' : $('phone-sheet')?.contains?.(el) ? 'sheet' : ''
  tapTab = from ? { key: keyOf(el), from } : null
  // 「ほか」の中身は、何かを押したら閉じる（「ほか」自身は開け閉め）。
  const wasMore = ui.more
  if (d.act !== 'more') ui.more = false
  // ここから下の描き直しは「自分で押した」もの（読み込みで質問が入れ替わったのとは分ける）。
  byUser = true
  try {
    doAct(d)
  } finally {
    byUser = false
  }
  // 「ほか」を開いたままページの中のボタンを押したときも、閉じた形に描き直す（描き直さない操作のとき）。
  if (wasMore && !ui.more && $('phone-sheet')?.hidden === false) draw()
  // 使わなかった目印は捨てる（あとの定期の描き直しで、手元を勝手に動かさない）。
  tapTab = null
})

/** 押した部品（data-act）ごとの動き。 */
function doAct(d) {
  switch (d.act) {
    case 'more':
      ui.more = !ui.more
      draw()
      break
    case 'more-close':
      // 外側（暗い所）を押した：下の描き直しで閉じる。
      break
    case 'pair':
      void postPair()
      break
    case 'page':
      if (PHONE_PAGES.some((p) => p.id === d.page)) go({ page: d.page, ...(d.bot ? { bot: d.bot } : {}) })
      break
    case 'status':
      go({ page: 'status', bot: d.bot || nav.bot })
      break
    case 'mate':
      go({ bot: d.bot || nav.bot })
      break
    case 'decide':
      go({ page: 'decide', ...(d.bot ? { bot: d.bot } : {}), ...(d.q ? { q: d.q } : {}) })
      break
    case 'pickq':
      // 質問を替えたら、前の質問についての知らせは消す。
      forgetNote()
      go({ q: d.q || null })
      break
    case 'jump-quest':
      go({ page: 'quest', bot: d.bot || nav.bot })
      break
    case 'jump-rec':
      if (d.go && d.go !== 'chat' && PHONE_PAGES.some((p) => p.id === d.go)) go({ page: d.go, bot: d.bot || nav.bot, ...(d.q ? { q: d.q } : {}) })
      break
    case 'office-filter':
      ui.officeFilter = d.filter === 'wait' || d.filter === 'lodge' ? d.filter : 'all'
      draw()
      break
    // 地図の「作業員の詰所」。作業員の駒：スマホでは端末を開けないので、同じくギルドの詰所へ。
    case 'open-lodge':
    case 'open-worker':
      goLodge()
      break
    case 'warp-decide':
      // 質問がなく許可待ちだけ（mode="worker"）のときは、ギルドの詰所へ（PC は作業員の端末タブを開く）。
      if (d.mode === 'worker') goLodge()
      else if (d.mode === 'decide') go({ page: 'decide', ...(d.q ? { q: d.q } : {}) })
      break
    case 'pick': {
      if (!st || !d.dk) break
      const cur = ui.drafts.get(d.dk) ?? { text: '', picked: null }
      const o = Number(d.o)
      // 送ったあとで選び直したら、もう「自分が送った質問」とは数えない。
      if (d.dk === ownDk && !ui.busy) ownDk = ''
      setDraft(d.dk, { picked: cur.picked === o ? null : o })
      draw()
      break
    }
    case 'quickpick': {
      if (!st || !d.q || !d.v || !d.qv || ui.busy) break
      if (d.dk && String(ui.drafts.get(d.dk)?.text ?? '').trim()) break
      void postAnswer(d.dk, { key: d.q, v: d.v, qv: d.qv, ...toOf(d), o: Number(d.o) })
      break
    }
    case 'submit': {
      if (!st || !d.q || !d.v || !d.qv || !d.dk || ui.busy) break
      const draft = ui.drafts.get(d.dk) ?? { text: '', picked: null }
      const txt = String(draft.text ?? '').trim()
      if (txt) void postAnswer(d.dk, { key: d.q, v: d.v, qv: d.qv, ...toOf(d), text: txt })
      else if (Number.isInteger(draft.picked)) void postAnswer(d.dk, { key: d.q, v: d.v, qv: d.qv, ...toOf(d), o: draft.picked })
      break
    }
    case 'next': {
      if (!st || ui.busy) break
      void postNext()
      break
    }
    // ここから下は、PC と同じ覚え（せってい・確認の省略・地図）を変える操作。送るのは /api/act（決まった名前だけ）。
    case 'quick':
      void postAct({ op: 'prefs', change: { quickSend: st?.prefs?.quickSend !== true } })
      break
    case 'theme':
      void postAct({ op: 'theme', theme: String(d.v ?? '') })
      break
    case 'askTalk':
    case 'plainFont':
    case 'matchFrameColor':
      void postAct({ op: 'prefs', change: { [d.act]: d.v === 'true' } })
      break
    case 'shelf':
    case 'workerAlign':
    case 'workerWait':
    case 'smallArt':
      void postAct({ op: 'prefs', change: { [d.act]: String(d.v ?? '') } })
      break
    case 'mpMax': {
      const n = mpInput($('mpmax')?.value)
      if (n === null) {
        ui.actNote = 'MP の上限は数で書いてね（例：400000 か 40万）。'
        draw()
      } else void postAct({ op: 'prefs', change: { mpMax: n } })
      break
    }
    case 'youName':
      saveYouName()
      break
    case 'job':
      if (d.bot) void postAct({ op: 'prefs', change: { job: { bot: d.bot, file: String(d.v ?? '') } } })
      break
    case 'only':
      void postAct({ op: 'prefs', change: { onlyWaiting: !st?.prefs?.onlyWaiting } })
      break
    case 'mapform':
      ui.mapForm = d.form
      draw()
      void postAct({ op: 'prefs', change: { mapForm: String(d.form ?? '') } })
      break
    // 位置の入れかえ（PC の右の棚と同じ決まり：同じ組どうしだけ・指揮ボットは動かせない）。押してから、2体を順に押す。
    case 'swap':
      ui.swap = !ui.swap
      ui.swapPick = null
      ui.swapWhy = ''
      draw()
      break
    case 'swapno':
      ui.swapPick = null
      ui.swapWhy = SWAP_WHY.lead
      draw()
      break
    case 'swappick':
      if (!ui.swapPick || ui.swapPick === d.bot) {
        ui.swapWhy = ''
        ui.swapPick = ui.swapPick === d.bot ? null : d.bot
        draw()
      } else swapBots(ui.swapPick, d.bot)
      break
  }
}

/** 2体の位置を入れかえ、PC と同じ覚え（mapOrder）に置く。だめなときは、わけを地図の上に出す。 */
function swapBots(a, b) {
  const ok = swapCheck(st?.bots, a, b)
  ui.swapPick = null
  if (!ok.ok) {
    ui.swapWhy = ok.why
    draw()
    return
  }
  const next = swapOrder(st?.bots, ui.mapOrder ?? st?.prefs?.mapOrder, a, b)
  ui.swapWhy = ''
  if (!next) {
    draw()
    return
  }
  ui.mapOrder = next
  draw()
  void postAct({ op: 'prefs', change: { mapOrder: next } })
}

// 選ぶ箱：言葉・あなたの見た目は覚えを変える。せっていのなかまは、見る子を替えるだけ（PC と同じ）。
document.addEventListener('change', (ev) => {
  const el = ev.target
  const act = el?.dataset?.act
  if (!act || el.disabled || !PHONE_SELECTS.includes(act)) return
  if (act === 'matePick') {
    if (el.value) go({ bot: String(el.value) })
  } else if (act === 'langPick') void postAct({ op: 'prefs', change: { lang: String(el.value ?? '') } })
  else if (act === 'youLook') void postAct({ op: 'prefs', change: { youLook: String(el.value ?? '') } })
  else if (act === 'sendto') {
    // 答えの送り先（PC と同じ覚え）。選ぶだけでは何も送らない。
    const b = (Array.isArray(st?.bots) ? st.bots : []).find((x) => x.id === el.value)
    void postAct({ op: 'prefs', change: { sendTo: b ? { id: b.id, name: b.name } : null } })
  }
})

/** ボタンに付いていた送り先（data-to）。無ければ持ち主へ（何も付けない）。 */
const toOf = (d) => (d?.to ? { to: String(d.to) } : {})

/** 「あなた」の名前をきめる（空なら「あなた」に戻る。形をそろえるのは裏方）。PC と同じ覚え。 */
function saveYouName() {
  const field = $('youname')
  // 名前の欄が無い（せってい を開いていない）ときは何もしない（空の名前を送らない）。
  if (!field && typeof ui.youDraft !== 'string') return
  const v = typeof ui.youDraft === 'string' ? ui.youDraft : String(field?.value ?? '')
  ui.youDraft = undefined
  void postAct({ op: 'prefs', change: { youName: v } })
}
// 名前の書きかけは覚えるだけ（描き直さない）。打っている間（手元が名前の欄にある間）は、ページを丸ごと描き直さない。
document.addEventListener('input', (ev) => {
  if (ev.target?.id === 'youname') ui.youDraft = String(ev.target.value ?? '')
})
document.addEventListener('keydown', (ev) => {
  if (ev.target?.id === 'youname' && ev.key === 'Enter' && ev.isComposing !== true && ev.keyCode !== 229) {
    ev.preventDefault()
    saveYouName()
  }
})
document.addEventListener('focusout', (ev) => {
  if (ev?.target?.id === 'youname') setTimeout(() => draw(), 0)
})
const typingName = () => document.activeElement?.id === 'youname'

/**
 * 覚え（せっていなど）を変える頼みを送る。守りは答えと同じ（鍵かセッション・同じオリジン・JSON だけ）。
 * 送っている間は重ねて送らない。変えられなかったら、ページの上に知らせを出す（書いていた覚えは PC と同じく元のまま）。
 */
let acting = false
async function postAct(body) {
  if (!st || acting) return false
  acting = true
  ui.actNote = ''
  let ok = false
  try {
    await timed(SEND_TIMEOUT_MS, async (sig, late) => {
      const res = await fetch('/api/act', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        ...sig
      })
      const data = await res.json().catch(() => null)
      if (late()) throw new Error('timeout')
      if (res.status === 401) setNote(NOTE_RECONNECT)
      ok = res.ok && data?.ok === true
    })
  } catch {
    ok = false
  } finally {
    acting = false
  }
  if (!ok) {
    // きめること（確認の省略）は答えの知らせの所に、ほかのページはページの上に出す。
    if (nav.page === 'decide') setNote(NOTE_ACT_FAILED)
    else ui.actNote = NOTE_ACT_FAILED
    // 先に替えておいた地図の形・並びは、覚えに合わせて戻す。
    ui.mapForm = undefined
    ui.mapOrder = undefined
  }
  appliedSeq = ++pullSeq
  await reload()
  if (ok) {
    ui.mapForm = undefined
    ui.mapOrder = undefined
  }
  draw()
  return ok
}

/**
 * 入力欄の中身を書きかけに入れる。settle＝確定した入力（変換中でない）。
 * 日本語の変換中の守り：変換中は、打つたびの描き直しをしない（書きかけには入れる：途中で閉じても残る）。
 *   「空 ↔ 何か書いた」が切り替わったときだけ描き直す（送るボタンと選択肢の形を合わせる。入力欄そのものは作り直さない）。
 *   変換が終わったら（compositionend）、確定した文で書きかけと画面を合わせる。
 */
function takeFree(el, settle) {
  if (!(el instanceof HTMLTextAreaElement) || !st) return
  const dk = el.dataset.dk || el.closest('[data-dk]')?.dataset?.dk
  if (!dk) return
  const had = Boolean(String(ui.drafts.get(dk)?.text ?? '').trim())
  // 送ったあとで書き直したら、もう「自分が送った質問」とは数えない。
  if (dk === ownDk && !ui.busy && String(ui.drafts.get(dk)?.text ?? '') !== el.value) ownDk = ''
  setDraft(dk, { text: el.value })
  drawCount(el)
  if (settle || had !== Boolean(String(el.value ?? '').trim())) draw()
}
document.addEventListener('input', (ev) => takeFree(ev.target, !(ev.isComposing === true || composing)))
document.addEventListener('compositionstart', (ev) => {
  if (ev.target?.id === 'free') composing = true
})
document.addEventListener('compositionend', (ev) => {
  if (ev.target?.id !== 'free') return
  composing = false
  takeFree(ev.target, true)
})

// 指では「重ねる」ができないので、HP・MP のゲージは押すと内訳が開く（もう一度押すと閉じる）。
document.addEventListener('click', (ev) => {
  const box = ev.target instanceof Element && !ev.target.closest('[data-act]') ? ev.target.closest('.gbox') : null
  if (!box?.id) return
  const on = !tipsOpen.has(box.id)
  if (on) tipsOpen.add(box.id)
  else tipsOpen.delete(box.id)
  box.classList.toggle('tip-on', on)
})
// iOS は touchstart の聞き手が無いと、押している間の見た目（:active）を出さない。
document.addEventListener('touchstart', () => {}, { passive: true })

// 入力欄で打っている間（iPhone のキーボードが出ている間）は、下のタブを隠す。
//   キーボードが出ているかは visualViewport の高さで見る（無いブラウザでは、入力欄に手元があれば隠す）。
const isField = (el) => {
  if (!el || typeof el.tagName !== 'string') return false
  const tag = el.tagName.toUpperCase()
  if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true) return true
  return tag === 'INPUT' && !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(String(el.type ?? '').toLowerCase())
}
const viewport = typeof window !== 'undefined' ? window.visualViewport ?? null : null
// 指で拡大しているのをキーボードと間違えない（phone-ios.js）。
function keyboardUp() {
  return keyboardIsUp(viewport, window.innerHeight, document.documentElement?.clientHeight)
}
/** キーボードを除いた見えている高さを CSS（--phone-vvh）へ（iOS の dvh はキーボードで縮まない）。 */
function measureView() {
  const h = Math.round(Number(viewport?.height) * (Number(viewport?.scale) || 1))
  if (h > 0) document.documentElement?.style?.setProperty?.('--phone-vvh', `${h}px`)
}
function syncTyping(focused = document.activeElement) {
  const on = isField(focused) && keyboardUp() !== false
  const body = document.body
  if (!body?.classList) return
  const was = typeof body.classList.contains === 'function' ? body.classList.contains('phone-typing') : null
  if (was === on) return
  body.classList.toggle('phone-typing', on)
  // 打ち始めたら「ほか」は閉じる（キーボードの上に残さない）。
  if (on && ui.more) {
    ui.more = false
    draw()
  }
}
document.addEventListener('focusin', (ev) => syncTyping(ev.target))
// 手元が離れた直後は、次の欄へ移る途中のこともある。少し待ってから見る。
document.addEventListener('focusout', (ev) => {
  // 入力欄から手元が離れたら、変換中の印は必ず下ろす（compositionend が来ない端末でも、描き直しを止めたままにしない）。
  // 変換の途中で離れたときは、欄に残った文（確定の知らせが来ないまま入った字）を書きかけへ入れ、画面も合わせる。
  if (ev?.target?.id === 'free') {
    const was = composing
    composing = false
    if (was && ev.target.isConnected !== false) takeFree(ev.target, true)
  }
  setTimeout(() => syncTyping(), 0)
})
viewport?.addEventListener?.('resize', () => {
  measureView()
  syncTyping()
})
measureView()

document.addEventListener('keydown', (ev) => {
  // Esc で「ほか」を閉じる。コードの欄では Enter で送る。
  if (ev.key === 'Escape' && ui.more) {
    ui.more = false
    draw()
  } else if (ev.key === 'Enter' && ev.isComposing !== true && ev.keyCode !== 229 && ev.target instanceof Element && ev.target.id === 'pair-code') {
    ev.preventDefault()
    void postPair()
  }
})

/** 鍵が切れたとき、PC に出したペアリングコード（8桁・90秒・1回だけ）で入り直す欄。ホーム画面のアプリのままで入れる。 */
function pairForm(noteText = '') {
  const box = document.createElement('div')
  box.className = 'phone-pair'
  const label = document.createElement('label')
  label.setAttribute('for', 'pair-code')
  sayIn(label, 'PC に出したペアリングコード（8桁）を入れてください。')
  const input = document.createElement('input')
  input.id = 'pair-code'
  // PC の設定に出すコード（.set-pair-code）と名前を分けた。
  input.className = 'phone-pair-input'
  input.setAttribute('inputmode', 'numeric')
  input.setAttribute('autocomplete', 'one-time-code')
  input.setAttribute('maxlength', '12')
  // コードを PC のどこで出すか（ホーム画面のアプリは、はじめの1回もここから入る）。
  const where = document.createElement('p')
  where.className = 'dim phone-pair-where'
  sayIn(where, 'コードは PC の「せってい → スマホで見る → くわしい設定 → ペアリングコード」で出せます。')
  const btn = document.createElement('button')
  btn.className = 'act hot'
  btn.dataset.act = 'pair'
  sayIn(btn, '▶ つなぐ')
  const note = document.createElement('p')
  note.id = 'pair-note'
  note.className = 'note'
  note.setAttribute('role', 'status')
  note.textContent = noteText
  box.append(label, where, input, btn, note)
  return box
}
let pairing = false
async function postPair() {
  const input = $('pair-code')
  const note = $('pair-note')
  if (!input || pairing) return
  const say = (key) => {
    if (note) sayIn(note, key)
  }
  const code = String(input.value ?? '').trim()
  if (!code) return say('コードが合いません。PC で新しいコードを出して、入れ直してください。')
  pairing = true
  try {
    // 20秒で切り上げる（切り上げたら下の「読み込みに失敗しました」）。
    const res = await timed(SEND_TIMEOUT_MS, (sig) =>
      fetch('/api/pair', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
        ...sig
      })
    )
    if (res.ok) {
      // 入れた。中身を読み直す（書きかけは残っている）。
      // 鍵が切れていた間の知らせ（つなぎ直してください など）は、入り直せたので消す。
      setNote('')
      say('読んでいる…')
      appliedSeq = ++pullSeq
      await reload()
    } else if (res.status === 429) {
      say('まちがいが続いたので、しばらく受け付けません。1分ほど待ってから、PC で新しいコードを出してください。')
    } else if (res.status === 403) {
      // コードのせいではない失敗を「コードが合いません」と言わない。
      say('このアドレスからは入れません。PC で QR を出し直してください。')
    } else if (res.status === 405 || res.status === 415 || res.status >= 500) {
      say('読み込みに失敗しました。接続を確認してください。')
    } else {
      say('コードが合いません。PC で新しいコードを出して、入れ直してください。')
    }
  } catch {
    say('読み込みに失敗しました。接続を確認してください。')
  } finally {
    pairing = false
  }
}

/**
 * 送った結果の知らせを置く。lost＝返事を受け取れなかった（時間切れ・通信の失敗。届いたかどうか分からない）。
 *   ・はっきり断られた（何も送っていない）ときは、「自分が送った質問」から外す。
 *   ・届いたか分からない知らせは、もうその質問に「✓ 送った」が付いているなら出さない（届いたと分かっている）。
 */
function report(dk, label, key, sent, lost = false) {
  const unsure = sent || lost || key === NOTE_MAYBE || key === NOTE_ALREADY
  if (!unsure && ownDk === dk) ownDk = ''
  if (!sent && unsure && doneIs(dk)) return setNote('')
  if (key) setResult(dk, label, key)
  else setNote('')
}
/** その書きかけの鍵（鍵＋版）の質問が、いまの一覧にまだあるか。 */
const listed = (dk) => Boolean(dk) && (Array.isArray(st?.questions) ? st.questions : []).some((q) => `${q?.key ?? ''}|${q?.qv ?? ''}` === dk)

async function postAnswer(dk, payload) {
  // 2000字より長い文は送る前に止める（裏方は長すぎる文を理由なしで断るので、ここで言う）。書きかけは消さない。
  const textLength = typeof payload?.text === 'string' ? payload.text.length : 0
  if (textLength > MAX_ANSWER_CHARS) {
    setNote(answerOutcome(0, null, textLength).note)
    draw()
    return
  }
  // 送り始めたときの質問を覚える（結果が返ったときに別の質問を出していても、どの質問への返事かを言える）。
  const asked = (Array.isArray(st?.questions) ? st.questions : []).find((q) => q?.key === payload?.key && q?.qv === payload?.qv)
  const label = shortLabel(asked?.question || asked?.title)
  const busy = dk || 'sending'
  ui.busy = busy
  setNote('')
  ownDk = dk || ''
  draw()
  let sent = false
  // 送り始める前から、スマホがどこにもつながっていないと分かっているか。
  const offline = navigator.onLine === false
  let started = false
  const startedAt = Date.now()
  try {
    // 20秒で切り上げる。切り上げたときは、届いたかもしれない（裏方は同じ質問に2回は送らない）。
    await timed(SEND_TIMEOUT_MS, async (sig, late) => {
      started = true
      const res = await fetch('/api/answer', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        ...sig
      })
      const data = await res.json().catch(() => null)
      if (late()) throw new Error('timeout')
      // 裏方が本当に返す形（401・413 payload_too_large・status: changed / already（＋state）/ maybe / revoked / sent）で分ける。
      const out = answerOutcome(res.status, data, textLength)
      if (out.sent && dk) dropDraft(dk)
      sent = out.sent
      report(dk, label, out.note, out.sent)
    })
  } catch (err) {
    // 送り始めたあとの失敗（切り上げた・画面を閉じて iPhone が通信を切った・電波が切れた）は、届いたかもしれない。
    //   届いていないと言えるのは、送り始めていないときと、始めからどこにもつながっていなかったときだけ。
    report(dk, label, err?.timeout || napAt >= startedAt || (started && !offline) ? NOTE_MAYBE : NOTE_FAILED, false, true)
  } finally {
    // 送れなかった・分からないときは、読み直しを待たずに、ボタンを戻して知らせを出す
    //   （読み直しも失敗する電波のとき、「送っている…」のまま固まらせない）。
    //   送れたときだけは、読み直して「✓ 送った」に替わるまでボタンを止めておく（同じ質問をもう一度押させない）。
    if (!sent) {
      ui.busy = null
      draw()
    }
    appliedSeq = ++pullSeq
    await reload()
    if (ui.busy === busy) {
      ui.busy = null
      // 送れたのに、読み直してもまだ同じ質問が出ている（読み直せなかった・読み直せたが中身が古かった）ときは、
      //   もう送ってあることを知らせる（だまったまま、もう一度送れる形に戻さない）。
      if (sent && !nav.done && listed(dk)) setResult(dk, label, NOTE_ALREADY)
      draw()
    }
  }
}

async function postNext() {
  if (!nav.done?.key || !nav.done?.qv) return
  ui.busy = 'next'
  setNote('')
  draw()
  let moved = false
  try {
    const body = JSON.stringify({ key: nav.done.key, qv: nav.done.qv })
    // 20秒で切り上げる（切り上げたら「送信できませんでした」。もう一度押せる）。
    await timed(SEND_TIMEOUT_MS, async (sig, late) => {
      const res = await fetch('/api/next', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body,
        ...sig
      })
      // 古い完了表示は HTTP 200 の { ok: false, stale: true } で返るので、本文も読む。
      // 進めなかった（HTTP 200 の { ok: false }）ときも、だまらずに知らせる（nextNote）。
      const data = await res.json().catch(() => null)
      const key = nextNote(res.status, data)
      if (late()) throw new Error('timeout')
      setNote(key || '')
      moved = !key
    })
  } catch {
    setNote(NOTE_FAILED)
  }
  // 進めなかったときは、読み直しを待たずに、ボタンを戻して知らせを出す。
  //   進めたときだけは、読み直して次の質問に替わるまでボタンを止めておく。
  if (!moved) {
    ui.busy = null
    draw()
  }
  appliedSeq = ++pullSeq
  await reload()
  if (ui.busy === 'next') {
    ui.busy = null
    draw()
  }
}

// 向きや幅が変わったら、地図の置き方を合わせ直す（通信はしない。続けて来たら最後の1回だけ）。
let resizeTimer = 0
let lastWidth = window.innerWidth
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    measureTabs()
    if (window.innerWidth === lastWidth) return
    lastWidth = window.innerWidth
    draw()
  }, 200)
})
/**
 * 見えたとき（戻ったとき）：前の読み込みから少したっていれば、待たずに1回読む（隠れている間は読んでいない）。
 * 隠れる前に始めた読み込みが残っていたら（回線が切れて、答えが来ないことがある）、捨てて読み直す。
 */
function wake() {
  if (hidden()) return
  wokeAt = Date.now()
  if (pullNow?.ctl && napAt && pullNow.at <= napAt) {
    pullNow.dropped = true
    pullAgain = true
    lastPoll = wokeAt
    pullNow.ctl.abort()
  } else if (Date.now() - lastPoll > 1500) poll()
}
document.addEventListener('visibilitychange', () => {
  if (hidden()) napAt = Date.now()
  else wake()
})
// 戻る・進むで前の画面がそのまま出たとき（bfcache）と、回線が戻ったとき。visibilitychange が来ないことがある。
window.addEventListener('pagehide', () => {
  napAt = Date.now()
})
window.addEventListener('pageshow', (ev) => {
  if (ev.persisted) wake()
})
window.addEventListener('online', wake)

// いちばん始めの読み込みは、上の聞き手を全部付けてから（始めの読み込みが遅い間に閉じて戻っても、読み直せる）。
await reload()
lastPoll = Date.now()
setInterval(poll, POLL_MS)
addStartupImages(window, document)
