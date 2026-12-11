// 右の棚と大きい画面の「決まり」（DOM を使わない。node のテストで確かめる）。
// 画面の文は辞書（./i18n/）から引く（t）。日本語の文は今のまま。
import { getLang, localeOf, t } from './i18n/core.js'

export const MIN_FONT = 12
/** 右の棚：これより広ければパーティを2列に。 */
export const WIDE_SHELF = 560
/** じどうの境目：この数より多いと地図（仮に9体）。 */
export const AUTO_MAP_OVER = 9
/** 大きい画面の右の列の「なかま」小窓に出す数。 */
export const SIDE_MATES = 6
/** 全体図：この数を超えたら縦長のつながり図。 */
export const TALL_ZU_OVER = 6

const list = (x) => (Array.isArray(x) ? x : [])
const str = (x) => (typeof x === 'string' ? x : x === null || x === undefined ? '' : String(x))

/** HTML に入れる文字（< > & " ' を置きかえる）。画面に入る文字はぜんぶここを通す。 */
export const e = (x) => str(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export const PAGES = Object.freeze([
  // 画面の名前だけゲームらしく（パーティ・ギルド）。中の id（all・zu）は変えない。
  { id: 'all', label: 'パーティ' },
  { id: 'status', label: 'ステータス' },
  { id: 'quest', label: 'クエストボード' },
  { id: 'zu', label: 'ギルド' },
  { id: 'decide', label: 'きめること' },
  { id: 'log', label: '会話ログ' }, // 中身は会話ログ（読むだけ）。本物の Orca のチャットへは、このページの「▶ 話しかける」から移る。
  { id: 'settings', label: 'せってい' }
])
export const pageLabel = (id) => t(PAGES.find((p) => p.id === id)?.label ?? 'パーティ')

/** 右の棚のならび：じどう＝9体までは行、それより多いと地図。 */
export function shelfMode(pref, n) {
  if (pref === 'row' || pref === 'map') return pref
  return n > AUTO_MAP_OVER ? 'map' : 'row'
}

/** 地図（案A）：上から ユーザー待ち → 動いている → 静か。❗だけ表示ならユーザー待ちだけ。 */
export function mapGroups(bots, onlyWaiting = false) {
  const b = list(bots)
  const waiting = b.filter((x) => x.waiting > 0)
  const working = onlyWaiting ? [] : b.filter((x) => !x.waiting && x.state === 'working')
  const quiet = onlyWaiting ? [] : b.filter((x) => !x.waiting && x.state !== 'working')
  return { waiting, working, quiet }
}

/** 大きい画面の右の列の「なかま」：返事待ち → 動いている → ほか、の順に6体。残りは「ほか○体」。 */
export function sideMates(bots, n = SIDE_MATES) {
  const b = list(bots)
  const order = [...b.filter((x) => x.waiting > 0), ...b.filter((x) => !x.waiting && x.state === 'working'), ...b.filter((x) => !x.waiting && x.state !== 'working')]
  return { shown: order.slice(0, n), rest: Math.max(0, order.length - n) }
}

/** ぜんいん：返事待ちを上に（ほかは来た順のまま）。 */
export const allOrder = (bots) => [...list(bots).filter((x) => x.waiting > 0), ...list(bots).filter((x) => !x.waiting)]

/**
 * 数を短く：12345 → 「1.2万」、400000 → 「40万」。
 * 日本語のときは今までどおり。ほかの言葉はその地域の短い書き方（英語 400K・韓国語 40만 など）。
 */
export function man(n, lang = getLang()) {
  if (!Number.isFinite(n)) return t('？')
  if (n < 10_000) return String(Math.round(n))
  if (localeOf(lang) !== 'ja') {
    try {
      return new Intl.NumberFormat(localeOf(lang), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
    } catch {
      // 地域の書き方が使えない所では、下の日本語の形にする。
    }
  }
  const v = n / 10_000
  return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10}万`
}

/**
 * HP・MP の棒（「残り」で減る）。used が読めなければ「？」で、棒は空（でたらめの数を出さない）。
 * 戻り値：{ known, left（0〜100 の割合）, text }
 */
export function gauge(used, max, format = man) {
  if (!Number.isFinite(used) || !Number.isFinite(max) || max <= 0) return { known: false, left: 0, text: t('？') }
  const left = Math.max(0, Math.min(100, Math.round(((max - used) / max) * 100)))
  return { known: true, left, text: `${format(Math.max(0, max - used))}/${format(max)}` }
}

/**
 * HP の棒：b.hp は裏方（src/usage.js の hpFor）が付けた { left（残り％）, maker, window, other, resetsAt } か null。
 * 残り％をそのまま棒と数にする。読めなければ「？」で棒は空。
 */
export function hpGauge(h) {
  const left = h && typeof h.left === 'number' && Number.isFinite(h.left) ? Math.max(0, Math.min(100, Math.round(h.left))) : null
  return left === null ? { known: false, left: 0, text: t('？') } : { known: true, left, text: `${left}%` }
}

/** HP の枠の呼び名（週の枠・5時間の枠）。 */
const HP_WINDOW_NAME = { weekly: '週', session: '5時間' }

/**
 * HP の横に添える短い字：
 *   shared：「（Claude 共通）」（使用量はアカウント単位なので、同じメーカーのボットは同じ HP）
 *   other：もう一方の枠「5時間：残り○%」（読めなければ ''）
 *   reset：「リセット 12/7 20:00」（時刻がなければ ''）
 *   window：「週の枠」など
 */
export function hpNotes(h, now = Date.now()) {
  if (!h || !Number.isFinite(h.left)) return { shared: '', other: '', reset: '', window: '' }
  const otherKind = h.window === 'session' ? 'weekly' : 'session'
  return {
    shared: h.maker ? t('（{maker} 共通）', { maker: h.maker }) : '',
    other: Number.isFinite(h.other) ? t('{w}：残り{n}%', { w: t(HP_WINDOW_NAME[otherKind]), n: Math.max(0, Math.min(100, Math.round(h.other))) }) : '',
    reset: Number.isFinite(h.resetsAt) && h.resetsAt > 0 ? t('リセット {at}', { at: clockText(h.resetsAt, now) }) : '',
    window: t('{w}の枠', { w: t(HP_WINDOW_NAME[h.window] ?? '週') })
  }
}

/** HP の内訳。読み取れた枠と、その枠のリセット時刻を一緒に出す。 */
export function hpLines(h, now = Date.now()) {
  const heading = t('使用量の残り')
  const g = hpGauge(h)
  if (!g.known) return [heading, t('まだ読めない（？）')]
  const line = (kind, left, resetsAt) => {
    const window = HP_WINDOW_NAME[kind]
    const reset = Number.isFinite(resetsAt) && resetsAt > 0 ? t('・リセット {at}', { at: clockText(resetsAt, now) }) : ''
    return `${window ? t('{w}の枠：', { w: t(window) }) : ''}${t('残り {left} / 100（使った {used}%）', { left, used: 100 - left })}${reset}`
  }
  const other = hpGauge({ left: h.other })
  const otherKind = h.window === 'session' ? 'weekly' : 'session'
  return [
    `${heading}${hpNotes(h).shared}`,
    line(h.window, g.left, h.resetsAt),
    ...(other.known && Object.hasOwn(HP_WINDOW_NAME, h.window) ? [line(otherKind, other.left, h.otherResetsAt)] : [])
  ]
}

/** MP の字はカンマも「万」も付けない正確な整数（例：123456/450000）。 */
const mpDigits = (n) => String(Math.max(0, Math.round(n)))
export const mpGauge = (used, max) => gauge(used, max, mpDigits)

/** MP の内訳。残りと上限と使った数は、バーと同じ正確な整数。 */
export function mpLines(used, max) {
  const g = mpGauge(used, max)
  const heading = t('会話の長さ（コンテキスト）の残り')
  if (g.known) return [heading, t('残り {v}（{p}%）', { v: g.text.replace('/', ' / '), p: g.left }), t('使った {n}', { n: mpDigits(used) })]
  const limit = Number.isFinite(max) && max > 0 ? [t('上限 {n}（せっていで変えられる）', { n: mpDigits(max) })] : []
  return [heading, t('まだ読めない（？）'), ...limit]
}

/** LV（終えたクエストの数）。読めなければ「？」。 */
export const lvText = (b) => (b && Number.isInteger(b.lv) ? `${b.lv}${b.lvMore ? '+' : ''}` : t('？'))

/**
 * いま出す質問：右の棚と大きい画面で同じ（裏方の共通の状態 nav.q）。nav.q が無い・消えたときは、いちばん古い質問（questions の先頭）。
 * questions は裏方が全ボットを通して古い順に並べてある。
 * 戻り値：{ q（いま出す質問か null）, at（0 から）, n, list }
 */
export function hitokoto(questions, nav) {
  const qs = list(questions)
  if (!qs.length) return { q: null, at: 0, n: 0, list: qs }
  const k = nav?.q ? qs.findIndex((q) => q.key === nav.q) : -1
  const at = k >= 0 ? k : 0
  return { q: qs[at], at, n: qs.length, list: qs }
}

/** きめることのボタン：1文字でも書いたら「▶ 書いたことばを送る」（選択肢の ▶ は消す）。選んだら「▶ えらんだ答えを送る」。 */
export function decideButton(text, picked) {
  if (str(text).trim()) return { label: t('▶ 書いたことばを送る'), options: false, ready: true }
  return { label: t('▶ えらんだ答えを送る'), options: true, ready: Number.isInteger(picked) }
}

/** 送ったあとの文：「✓ ○○に『…』と送った」（長い答えは切る）。 */
export function sentLine(botName, answer) {
  const a = [...str(answer).replace(/\s+/g, ' ').trim()]
  return t('✓ {name}に『{a}』と送った', { name: str(botName), a: a.length > 24 ? a.slice(0, 23).join('') + '…' : a.join('') })
}

/**
 * 時刻を「12:34」（今日でなければ「12/3 12:34」）。
 * 日本語のときは今までどおり。ほかの言葉はその地域の時刻・日付の書き方（英語 9:05 AM・12/3、ドイツ語 3.12. など）。
 */
export function clockText(at, now = Date.now(), lang = getLang()) {
  const d = new Date(at)
  if (!Number.isFinite(d.getTime())) return t('？')
  const today = new Date(now).toDateString() === d.toDateString()
  if (localeOf(lang) !== 'ja') {
    try {
      const opts = today ? { hour: 'numeric', minute: '2-digit' } : { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }
      return new Intl.DateTimeFormat(localeOf(lang), opts).format(d)
    } catch {
      // 地域の書き方が使えない所では、下の形にする。
    }
  }
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  return today ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}

/**
 * 前に読めた結果を出しているとき・まだ読んでいるときの一行。いつの結果かを必ず書く。何もなければ ''。
 *   stale.questions：質問も前のもの（送るのは読み終わってから）。stale だけ：なかまの様子が前のもの。pending だけ：様子を読んでいる。
 */
export function staleLine(st, now = Date.now()) {
  if (st?.stale && Number.isFinite(st.stale.at)) {
    const t0 = clockText(st.stale.at, now)
    return st.stale.questions ? t('{at} に読んだ結果を出している。いま読み直している（送るのは読み終わってから）。', { at: t0 }) : t('なかまの様子は {at} に読んだもの。いま読み直している。', { at: t0 })
  }
  return st?.pending ? t('なかまの様子を読んでいる…') : ''
}

/** 返事待ちの言い方：数は質問の件数（地図の帯だけ「○体」）。 */
export const waitingText = (n) => t('返事待ち {n}件', { n: Number(n) || 0 })
export const bandText = (label, n) => t('{label} {n}体', { label, n: Number(n) || 0 })

/** ぜんいんの用件の一行：「返事待ち｜夜の役職、どっちにする？」・「作業中｜…」・状態だけ。状態の名前（裏方の日本語）は辞書で引く。 */
export function errand(b) {
  if (!b) return ''
  if (b.waiting > 0) return t('返事待ち｜{ask}', { ask: tidyText(b.ask) })
  const lab = t(str(b.label) || '待ち受け')
  return b.line ? t('{label}｜{line}', { label: lab, line: tidyText(b.line) }) : lab
}

/**
 * 画面に出す字をそろえる。ファイルの場所（C:/…・C:\…・\\サーバー\…・~/…・/Users/…・/home/… など）は、
 * 最後の名前（ファイルの名前）だけにする。個人のフォルダ名を画面に出し続けない。
 * 長い字そのものは CSS で折り返す・行で切る（party.css）。
 */
// URL（https://… の「s:/」や「…/home/…」）は場所として扱わない：前が英数字・「.」「:」「/」のときは当てない。
// 正規表現の後読み（lookbehind）は iOS 16.3 以下の Safari で文法エラーになり、スマホの画面が丸ごと出なくなる。
//   前の1字（か文の頭）を組 1 で受け取り、置きかえるときにそのまま戻す（当て方は前と同じ）。
const PATH_RE = /(^|[^\w.:/\\])((?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\/(?:Users|home|mnt|tmp|var|opt|private)\/)[^\s"'<>「」『』（）()、。，,｜|]*)/g
export function tidyText(x) {
  return str(x).replace(PATH_RE, (m, before, p) => {
    const name = p.split(/[\\/]/).filter(Boolean).pop() ?? ''
    return before + (/^[A-Za-z]:$/.test(name) || !name ? '…' : name)
  })
}

/** そうび：AI の名前（Orca の bot list の agent）。 */
const AI = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', grok: 'Grok', gemini: 'Gemini', opencode: 'OpenCode', cursor: 'Cursor', copilot: 'Copilot' }
export const aiName = (agent) => AI[str(agent).toLowerCase()] ?? (str(agent) || t('？'))

/** クエストボードの列。 */
export const QUEST_COLUMNS = Object.freeze([
  { id: 'doing', label: '実装中' },
  { id: 'checking', label: '検証中' },
  { id: 'review', label: 'レビュー中' },
  { id: 'ready', label: '準備完了' }
])
export function questBoard(bot) {
  const cols = Object.fromEntries(QUEST_COLUMNS.map((c) => [c.id, []]))
  for (const w of list(bot?.workers)) (cols[w.column] ?? cols.doing).push(w)
  return QUEST_COLUMNS.map((c) => ({ ...c, workers: cols[c.id] }))
}

/** ミニカードの大きさ（party.css の .mini。幅は box-sizing で 220、高さは見当）。 */
export const MINI_CARD = Object.freeze({ w: 220, h: 96 })
/**
 * ミニカードの出る向き（x・y は窓の中での駒の左上）。
 *   left：駒の左はしにそろえると窓の右へはみ出すなら、駒の右はしにそろえる（左へ出す）。どちらにそろえてもはみ出すなら、駒が右半分にあるとき左へ。
 *   up：駒の下に出すと窓の下へはみ出すなら、上に出す（上もはみ出すなら、駒が下半分にあるとき上へ）。
 *   dx：カードの左はしを、駒の左はしからどれだけずらすか（px）。カードが窓の中に入るように、左へずらす（0 か負の数）。
 *       幅400の右の棚（中の幅 約345）では、真ん中の列の駒は左にそろえても右にそろえても少しはみ出すので、dx でちょうど窓の右はしに合わせる。
 * 前は駒の真ん中だけで決めていたので、真ん中の列の駒でもカードが窓の右へはみ出した。
 */
export function cardSide(x, y, w, h, boxW, boxH, card = MINI_CARD) {
  const want = Math.max(0, Math.min(x, boxW - card.w))
  const dx = Math.floor(want - x)
  const up = y + h + card.h > boxH && (y - card.h >= 0 || y + h / 2 > boxH / 2)
  return { left: dx < 0, up, dx }
}

/**
 * 地図の窓（.party-body）の「見える中」の四角：ふちとスクロールバーをのぞく（clientLeft・clientTop・clientWidth・clientHeight）。
 * 前は getBoundingClientRect の外の幅（スクロールバー込み）で収めたので、カードがスクロールバーの分（約15px）はみ出した。
 */
export function viewBox(el) {
  const r = el.getBoundingClientRect()
  return { left: r.left + (el.clientLeft || 0), top: r.top + (el.clientTop || 0), width: el.clientWidth, height: el.clientHeight }
}
/** 駒（pin）のミニカードの向きとずらし：地図の窓の見える中に収める。 */
export function cardFor(pin, body) {
  const b = viewBox(body)
  const r = pin.getBoundingClientRect()
  return cardSide(r.left - b.left, r.top - b.top, r.width, r.height, b.width, b.height)
}

/**
 * ミニカードの置き場所（画面に対する left・top と、幅の上限 w）。
 * ミニカードは地図の窓（スクロールの枠）に切られないよう画面に対して置く。area（横は地図の窓の見える中、縦は右の棚の見える所）に収める。
 * 下に入れば駒の下、入らなければ上、どちらも入らなければ下のはしにそろえる（上ははみ出さない）。
 */
export function miniPlace(pin, card, area, pad = 4) {
  const w = Math.max(0, Math.min(card.w, area.right - area.left - pad * 2))
  const left = Math.max(area.left + pad, Math.min(pin.left, area.right - pad - w))
  let top
  if (pin.bottom + card.h <= area.bottom - pad) top = pin.bottom
  else if (pin.top - card.h >= area.top + pad) top = pin.top - card.h
  else top = Math.max(area.top + pad, area.bottom - pad - card.h)
  return { left: Math.round(left), top: Math.round(top), w: Math.floor(w), up: top < pin.top }
}

/** 2つの画面でいまのページの持ち主：そのページに仲間が要るのに選んでいなければ、返事待ちの子 → 先頭の子。 */
export function pickBot(nav, bots) {
  const b = list(bots)
  const want = nav?.bot ? b.find((x) => x.id === nav.bot) : null
  return want ?? b.find((x) => x.waiting > 0) ?? b[0] ?? null
}

/** 次・前の仲間（せっていの「◀ なかま：○○ ▶」）。 */
export function stepBot(bots, id, d) {
  const b = list(bots)
  if (!b.length) return null
  const i = Math.max(0, b.findIndex((x) => x.id === id))
  return b[(i + d + b.length) % b.length]
}

/** lang の小数点の字（「.」か「,」）。分からなければ「.」。 */
const decimals = new Map()
function decimalOf(lang) {
  const l = localeOf(lang)
  if (!decimals.has(l)) {
    let d = '.'
    try {
      d = new Intl.NumberFormat(l).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.'
    } catch {}
    decimals.set(l, d === ',' ? ',' : '.')
  }
  return decimals.get(l)
}
/**
 * lang の桁区切りの字（「.」か「,」）。空白で区切る言葉（フランス語など）は ''（空白は別に区切りとして読む）。
 * 小数点と同じ字にはしない。
 */
const groups = new Map()
function groupOf(lang) {
  const l = localeOf(lang)
  if (!groups.has(l)) {
    let g = ''
    try {
      g = new Intl.NumberFormat(l).formatToParts(12345678.5).find((p) => p.type === 'group')?.value ?? ''
    } catch {}
    groups.set(l, (g === '.' || g === ',') && g !== decimalOf(lang) ? g : '')
  }
  return groups.get(l)
}
/** 数の後ろの単位（万・萬・만・k・m）。大文字・全角も同じ。 */
const MP_UNITS = { '万': 10_000, '萬': 10_000, '만': 10_000, k: 1_000, m: 1_000_000 }

/**
 * MP の上限の入力をそろえる（1万〜200万）。読めなければ null。
 * 「40万」に加えて「400k」「0.4m」「1.5M」、桁の区切り（400,000・400 000・400'000）も読む。
 *   全角の数字（４０万）も読む。小数点と区切りは lang の書き方（ドイツ語なら 400.000＝40万、1,5M＝150万）。
 */
export function mpInput(x, lang = getLang()) {
  let s = str(x).normalize('NFKC').toLowerCase().trim()
  let unit = 1
  const last = s.slice(-1)
  if (Object.hasOwn(MP_UNITS, last)) {
    unit = MP_UNITS[last]
    s = s.slice(0, -1).trim()
  }
  // 小数点と桁の区切りは、選んだ言葉の書き方で決める。
  //   小数点が「,」の言葉（ドイツ語・フランス語・スペイン語・ポルトガル語）：「.」は桁の区切り、「,」は小数点（1.234k＝123万4千、1,5M＝150万）。
  //   小数点が「.」の言葉（日本語・英語・中国語・韓国語）：「,」は桁の区切り、「.」は小数点（今までどおり 400.000＝400）。
  //   区切り（その言葉の区切りの字・空白・「'」・「_」）は、消す前に3けたずつの正しい位置か確かめる。
  //   おかしければ別の数にせず読めない（null）。例：英語の「1,5M」「1 5M」「1'5M」、フランス語の「1 23 456」。
  const comma = decimalOf(lang) === ','
  s = s.replace(/[\s  '_]/g, 'G').split(groupOf(lang) || 'G').join('G')
  if (s.includes('G')) {
    const grouped = comma ? /^\d{1,3}(?:G\d{3})+(?:,\d+)?$/ : /^\d{1,3}(?:G\d{3})+(?:\.\d+)?$/
    if (!grouped.test(s)) return null
    s = s.replace(/G/g, '')
  }
  // 小数点が「,」の言葉で「.」が残っていれば、その言葉では使わない字なので読めない（フランス語の「1.234k」）。
  if (comma && s.includes('.')) return null
  if (comma) s = s.replace(',', '.')
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return null
  const n = Number(s) * unit
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.min(2_000_000, Math.max(10_000, Math.round(n)))
}

/**
 * 縦長のつながり図（7体以上）：リーダー → ボット → 作業員 → PR の親子の木。
 * リーダー（lead）がいれば、ほかのボットはその子。いなければボットが一番上。
 * 各ふしは { kind: 'bot'|'worker'|'pr', line（親からの線の状態）, children }。
 */
export function zuTree(bots) {
  const b = list(bots)
  const botNode = (x) => ({
    kind: 'bot',
    bot: x,
    line: x.waiting > 0 ? 'waiting' : str(x.state) || 'idle',
    children: list(x.workers).map((w) => ({
      kind: 'worker',
      bot: x,
      worker: w,
      line: str(w.state) || 'idle',
      children: w.pr ? [{ kind: 'pr', bot: x, worker: w, line: str(w.pr.state) === 'merged' ? 'done' : 'pr', children: [] }] : []
    }))
  })
  const leads = b.filter((x) => x.lead)
  const rest = b.filter((x) => !x.lead)
  if (!leads.length) return rest.map(botNode)
  const top = leads.map(botNode)
  top[0].children.push(...rest.map(botNode))
  return top
}

// ---------- キャラの左の小さいアイコン2つ ----------

/**
 * 2つ目のアイコン「おすすめ」の行き先（仮。ユーザーはまだ決めていないので、ここ1か所で替えられる）。
 *   'decide-or-chat'：そのボットに返事待ちの質問があれば きめること（その質問）、なければ Orca のそのボットのチャット（いま）。
 *   'decide'：いつも きめること（質問がなければ ステータス）。'chat'：いつもチャット。'status'：ステータス。'log'：会話ログ。
 */
export const RECOMMEND = 'decide-or-chat'

/**
 * そのボットの「おすすめ」の行き先。questions は全ボットの質問（古い順）。
 * 戻り値：{ kind: 'decide', q（質問の鍵）, n（そのボットの質問の数） } ／ { kind: 'chat' } ／ { kind: 'page', page }。
 */
export function recommendFor(bot, questions, how = RECOMMEND) {
  const mine = list(questions).filter((q) => q.bot === bot?.id)
  if ((how === 'decide-or-chat' || how === 'decide') && mine.length) return { kind: 'decide', q: mine[0].key, n: mine.length }
  if (how === 'decide-or-chat' || how === 'chat') return { kind: 'chat' }
  if (how === 'log') return { kind: 'page', page: 'log' }
  return { kind: 'page', page: 'status' }
}

/** おすすめの行き先の名前（アイコンの名前・読み上げ）。 */
export function recommendLabel(r, name) {
  if (r.kind === 'decide') return t('おすすめ：きめることへ（{name}の質問 {n}件）', { name: str(name), n: r.n })
  if (r.kind === 'chat') return t('おすすめ：{name}のチャットへ（話しかける）', { name: str(name) })
  return t('おすすめ：{page}へ（{name}）', { page: pageLabel(r.page), name: str(name) })
}
