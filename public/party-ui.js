// 右の棚と大きい画面の描き方（HTML の文字を作るだけ。押したときの動きは shelf.js・screen.js）。
// 文字はぜんぶ e() を通す。style 属性は使わない（Orca の画面の決まり）。棒の長さは data-w を画面の側で当てる。
// キャラ・ロボット・オーラ・動きは全体図の部品（public/zu.js）をそのまま使う。

import { assignJobs, charaClass, charaFile, initialOf, JOBS, robotClass, workerFile, workerName as nameOf, findJob } from './zu.js'
import {
  aiName,
  allOrder,
  decideButton,
  e,
  errand,
  tidyText,
  gauge,
  hitokoto,
  hpGauge,
  hpLines,
  hpNotes,
  mpGauge,
  mpLines,
  lvText,
  pageLabel,
  PAGES,
  pickBot,
  questBoard,
  recommendFor,
  recommendLabel,
  sentLine,
  shelfMode,
  sideMates,
  staleLine,
  stepBot,
  waitingText
} from './party-core.js'
import { THEMES } from './link.js'
import { getLang, LANGS, langOfState, localeOf, setLang, t, tx } from './i18n/core.js'
import { isWaitingForYou, layoutMap, MAP_FORM_DEFAULT, MAP_FORMS, orderBots, SWAP_RULE, SWAP_WHY, TREE_WORKER_WIDTH } from './party-map.js'
import { officePlan } from './party-office.js'
import { qrSvg } from './qr.js'
import { cardSrc, looks, smallSrc, YOU_DEFAULT, YOU_NAME_MAX, youJob, youName, youSrc } from './try-art.js'

const SP = './sprites/'
const list = (x) => (Array.isArray(x) ? x : [])

/**
 * ボットみんなの職業（選んだ職業か、おまかせ）。
 * おまかせの割り当ては、選んだ職業を数に入れずに先に決め、選んだ子だけ上書きする
 * （1体の職業を変えても、ほかの子の職業は変わらない。全体図の createZu と同じやり方）。
 */
export function jobsOf(st) {
  const bots = list(st?.bots)
  const auto = assignJobs(bots.map((b) => ({ ...b, job: '' })))
  for (const b of bots) {
    const j = findJob(b.job)
    if (j) auto.set(String(b.id), j)
  }
  return auto
}

/** 質問の答えの下書きの鍵：質問の鍵＋質問の版（同じ鍵で中身が変わったら別の下書き）。 */
export const draftKey = (q) => `${q?.key ?? ''}|${q?.qv ?? ''}`
/** 答えを送るボタンにつける「どの質問のどの版か」と送り先。送る直前にこれを裏方へそのまま渡す（画面の今の質問から取り直さない）。 */
const qAttrs = (q, d = null) => `data-q="${e(q.key)}" data-v="${e(q.v)}" data-qv="${e(q.qv)}"${d?.to ? ` data-to="${e(d.to)}"` : ''}`

/**
 * 答えの送り先（Regia の「選んだ答えの送り先」と同じ形）。
 * ふだんは、その Item の持ち主（to: null）。自分の覚え（prefs.sendTo）にほかのボットがあれば、そのボット（to: その id）。
 * 選んだボットが今のボットの一覧にいなければ missing（送らない。持ち主へ勝手に切り替えない）。
 */
export function destOf(st, q) {
  const bots = list(st?.bots)
  const ownerId = String(q?.bot ?? '').toLowerCase()
  const owner = bots.find((x) => x.id === ownerId) ?? { id: ownerId, name: q?.botName ?? '' }
  const pick = st?.prefs?.sendTo
  if (!pick?.id || pick.id === ownerId) return { owner, to: null, name: owner.name, missing: false }
  const b = bots.find((x) => x.id === pick.id)
  if (!b) return { owner, to: pick.id, name: pick.name || t('？'), missing: true }
  return { owner, to: b.id, name: b.name, missing: false }
}

/** 送り先の一行（送る前の画面にはっきり出す）。 */
function destLine(d) {
  if (d.missing) return `<p class="dest-now bad" role="alert">${e(t('えらんだ答えの送り先「{name}」が、いまのボットの一覧にいない。送らない。送り先を選び直してね。', { name: d.name }))}</p>`
  if (!d.to) return `<p class="dest-now">${e(t('▶ 送り先：'))}<b>${e(d.name)}</b> <small class="dim">${e(t('（この Item の持ち主）'))}</small></p>`
  return `<p class="dest-now other">${e(t('▶ 送り先：'))}<b>${e(d.name)}</b> <small>${e(t('（えらんだ送り先。Item の持ち主は {owner}。{name}のホームのチャットに届く）', { owner: d.owner.name, name: d.name }))}</small></p>`
}

/** 送り先を選ぶ欄（大きい画面のきめること）。選ぶだけでは何も送らない。自分の覚えに置き、右の棚も同じ送り先になる。 */
export function destPicker(st, q) {
  const d = destOf(st, q)
  const cur = st?.prefs?.sendTo?.id ?? ''
  const bots = list(st?.bots)
  const opts = [`<option value=""${cur ? '' : ' selected'}>${e(t('その Item の持ち主（ふだん）'))}</option>`, ...bots.map((b) => `<option value="${e(b.id)}"${b.id === cur ? ' selected' : ''}>${e(b.name)}</option>`)]
  if (cur && !bots.some((b) => b.id === cur)) opts.push(`<option value="${e(cur)}" selected>${e(t('{name}（いない）', { name: st.prefs.sendTo.name || t('？') }))}</option>`)
  return `<p class="dest-pick"><label for="sendto">${e(t('答えの送り先'))}</label><select id="sendto" data-act="sendto" title="${e(t('選択肢や書いたことばを送るときの、答えを受け取るボット。ここを変えても何も送らない。'))}">${opts.join('')}</select></p>${destLine(d)}`
}

// 日本語は今までどおり「09:05」。ほかの言葉はその地域の時刻の書き方（英語 09:05 AM など）。
const clock = (ms) => {
  const d = new Date(ms)
  if (localeOf(getLang()) !== 'ja') {
    try {
      return new Intl.DateTimeFormat(localeOf(getLang()), { hour: '2-digit', minute: '2-digit' }).format(d)
    } catch {
      // 地域の書き方が使えない所では、下の形にする。
    }
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 元のアイコン（名前の左に小さく）。絵は画面の側で rpg.icon から入れる。なければ頭の1文字。 */
export const icon = (b) => `<span class="ico" data-icon="${e(b.id)}" aria-hidden="true">${e(initialOf(b.name))}</span>`
/**
 * 大きく見せる所の絵：その職業のカード（./sprites-try/card/）。カードがない・まだ読めていないときは、ドット絵を大きく出す。
 */
const bigBg = (job, state, look = null) => {
  const card = cardSrc(job, look)
  if (card) return { bg: card, cls: ' art card' }
  return { bg: `${SP}${charaFile(job, state)}`, cls: '' }
}
/**
 * キャラの絵。size が 'xl'（大きい画面のステータス）のときだけ大きい絵にする。オーラ・動き・札は同じ。
 * look（try-art.js の looks）を渡した所だけ、見た目の切り替えが効く。
 *   'l'（ぜんいん）・'xl'（ステータス）＝大きい絵（いつもカード）、's'・'xs'（地図・全体図・なかま）・'m'（右の棚の行）＝小さい絵（ためし／立ち絵）。
 */
export function chara(b, jobs, size = 'm', look = null) {
  const job = jobs.get(b.id) ?? JOBS[0]
  const w = Number(b.waiting) || 0
  const call = w ? `<b class="call" aria-label="${e(t('返事待ち {n}件', { n: w }))}">❗${w}</b>` : ''
  const zzz = b.state === 'paused' ? '<b class="zzz" aria-hidden="true">Zzz</b>' : ''
  const card = size === 'l' ? cardSrc(job, look) : null
  // 小さい絵（ためし）は地図・全体図の大きさ（'s'・'xs'）だけ。「ぜんいん」（'l'）は大きい絵の切り替えだけで決まる。
  // 右の棚の「行」（'m'）も小さい絵の切り替えに従う（ためしの絵は背景なし・枠なし。「いま」で元に戻る）。
  const small = look && (size === 's' || size === 'xs' || size === 'm')
  const p = size === 'xl' ? bigBg(job, b.state, look) : card ? { bg: card, cls: ' art card' } : { bg: small ? smallSrc(job, b.state, look) : `${SP}${charaFile(job, b.state)}`, cls: '' }
  return `<span class="ch ch-${size}${p.cls}"><span class="${e(charaClass(b.state))}" data-bg="${e(p.bg)}"></span>${call}${zzz}</span>`
}
/** 作業員の見出し：「名前（状態）」。HP が読めていれば「・HP 残り○%（Claude 共通）」を足す（作業員の agent のメーカーの枠）。 */
/** 作業員の名前（無ければ、その言葉の「作業員」）。 */
const workerName = (w) => tidyText(nameOf(w))
const workerFull = (w) => tidyText(nameOf(w, true))
const robotTitle = (w) => `${t('{name}（{state}）', { name: workerFull(w), state: t(w.label) })}${w.hp && Number.isFinite(w.hp.left) ? t('・HP 残り{n}', { n: hpGauge(w.hp).text }) + hpNotes(w.hp).shared : ''}`
export const robot = (w) => `<span class="${e(robotClass(w))}" data-bg="${SP}${e(workerFile(w))}" role="img" aria-label="${e(robotTitle(w))}" title="${e(robotTitle(w))}"></span>`
const jobName = (b, jobs) => t((jobs.get(b.id) ?? JOBS[0]).name)

/**
 * 短い名前（頭の5文字）と、マウスを合わせたとき・キーボードで選んだときに出す全部の名前。
 * 切れているときだけ「…」を付け、全部の名前を隠しておく（CSS の .nm-full）。title でも全部の名前が出る。
 */
export function shortWithFull(b) {
  const full = String(b?.name ?? '').trim()
  const s = String(b?.short ?? '') || full
  if (!full || s === full) return `<span class="nm-short">${e(s)}</span>`
  return `<span class="nm-short">${e(s)}…</span><span class="nm-full">${e(full)}</span>`
}
/**
 * キャラの左の小さいアイコン2つ（たてに並べる）。キャラを押したらステータス（今のまま）。
 *   1つ目：そのボットのクエストボードへ。2つ目：おすすめ（party-core.js の RECOMMEND。いまは 返事待ちの質問があれば きめること、なければチャット）。
 * 名前はマウスを合わせたとき（title）と読み上げ（aria-label）に出す。キャラのボタンの外に置く（ボタンの中にボタンを入れない）。
 */
export function jumps(b, st) {
  const r = recommendFor(b, st?.questions)
  const rec = recommendLabel(r, b.name)
  const glyph = r.kind === 'decide' ? '❗' : r.kind === 'chat' ? '💬' : '⭐'
  const quest = t('クエストボードへ（{name}）', { name: b.name })
  return `<span class="jumps" role="group" aria-label="${e(t('{name}へ飛ぶ', { name: b.name }))}"><button class="jump" data-act="jump-quest" data-bot="${e(b.id)}" title="${e(quest)}" aria-label="${e(quest)}">📋</button><button class="jump${r.kind === 'decide' ? ' hot' : ''}" data-act="jump-rec" data-bot="${e(b.id)}"${r.kind === 'decide' ? ` data-q="${e(r.q)}"` : ''} data-go="${e(r.kind === 'page' ? r.page : r.kind)}" title="${e(rec)}" aria-label="${e(rec)}">${glyph}</button></span>`
}
/** キャラを押せる所に、左のアイコンを付けて包む。 */
const withJumps = (b, st, inner, cls = '') => `<div class="jwrap${cls}">${jumps(b, st)}${inner}</div>`

/** 全部の名前を出す title（マウスを合わせたとき）。 */
const fullTitle = (b) => ` title="${e(b.name)}"`

function bar(kind, g) {
  return `<span class="gl ${kind}">${kind.toUpperCase()}</span><i class="bar ${kind}${g.known ? '' : ' unknown'}"><b data-w="${g.left}"></b></i><span class="gv">${e(g.text)}</span>`
}
// 地図のミニカードは今までの数とバーを使う。
const hp = (b) => hpGauge(b.hp)
/** ミニカードの HP の下に添える小さい字：「5時間：残り○%（Claude 共通）」。読めなければ ''。 */
const hpSmall = (b) => {
  const n = hpNotes(b.hp)
  const t = `${n.other}${n.shared}`
  return t ? `<small class="hp-note">${e(t)}</small>` : ''
}
/** MP の上限。記録帳に上限があればそれ（b.mpMax）、なければ せってい の値（最初40万）。 */
const mpLimit = (b, prefs) => (Number.isFinite(b?.mpMax) && b.mpMax > 0 ? b.mpMax : prefs?.mpMax ?? 400_000)
const mp = (b, prefs) => mpGauge(b.mp, mpLimit(b, prefs))

/** 行・ぜんいん・ステータスで、同じバーと内訳を出す。 */
function detailGauge(kind, b, prefs, view) {
  const limit = mpLimit(b, prefs)
  const isHp = kind === 'hp'
  const g = isHp ? hp(b) : mpGauge(b.mp, limit)
  const text = isHp && g.known ? `${g.left}/100` : g.text
  const lines = isHp ? hpLines(b.hp) : mpLines(b.mp, limit)
  const label = kind.toUpperCase()
  const id = e(`gauge-${view}-${kind}-${b.id}`)
  return `<span id="${id}" class="gbox" role="group" tabindex="0" aria-label="${label} ${e(text)}" aria-describedby="${id}-tip">` +
    `<span class="gl ${kind}" aria-hidden="true">${label}</span>` +
    `<span class="bar ${kind}${g.known ? '' : ' unknown'}" aria-hidden="true"><b data-w="${g.left}"></b><span class="gvalue">${e(text)}</span>` +
    `${g.known ? `<span class="gpct">${g.left}%</span>` : ''}</span>` +
    `${g.known ? `<span class="gexact" aria-hidden="true">${e(text)}</span>` : ''}` +
    `<span class="gtip" id="${id}-tip" role="tooltip">${lines.map((line) => `<span>${e(line)}</span>`).join('')}</span></span>`
}

// カードを開くボタンと、Tab で選べる HP・MP を同じカードの中で別々に置く。
const statusButton = (b) => `<button type="button" class="card-open" aria-label="${e(t('{name}のステータス', { name: b.name }))}"></button>`

// ---------- 右の棚 ----------

/**
 * 右の棚の地図の「あなた」の数。
 * 分ける：質問の件数＋詰所の許可待ち。まとめる：counts.waiting（質問＋許可待ちを足し済み）。
 */
export function youWaitCount(st) {
  const mode = st?.prefs?.workerWait === 'merge' ? 'merge' : 'split'
  const n = Number(st?.counts?.waiting) || 0
  return mode === 'merge' ? n : n + soloWaitingOf(st).length
}
/**
 * 詰所を開く操作（lodgeOpen が増えたとき）は絞り込みを「ぜんぶ」に戻す。
 * 質問の更新で seq だけが進んでも、絞り込みは残す。
 */
export function syncOfficeLodge(ui, nav) {
  const open = nav?.page === 'zu' && nav?.zuRoom === 'tsumesho'
  const mark = Number.isInteger(nav?.lodgeOpen) ? nav.lodgeOpen : 0
  if (open) {
    if (!ui.lodgeOn || ui.lodgeSeq !== mark) ui.officeFilter = 'all'
    ui.lodgeOn = true
    ui.lodgeSeq = mark
  } else ui.lodgeOn = false
  return ui
}
/** ボットなし作業員の許可待ち（waiting）の一覧（長く待っている順：since が小さい順）。 */
export function soloWaitingOf(st) {
  return list(st?.soloWorkers)
    .filter((w) => w && w.state === 'waiting')
    .sort((a, b) => (Number.isFinite(a.since) ? a.since : Infinity) - (Number.isFinite(b.since) ? b.since : Infinity))
}
/** 作業員の待ち時間（「12分待ち」など。読めなければ「待ち時間 ？」。）。 */
export function waitMinutesText(since, now = Date.now()) {
  if (!Number.isFinite(since)) return t('待ち時間 ？')
  const mins = Math.max(0, Math.floor((now - since) / 60_000))
  return t('{n}分待ち', { n: mins })
}

/**
 * 数の小窓。「分ける」ときは作業員の許可待ちを別の数「許可待ち ○」（0 のときは出さない）として出す。
 * 「返事待ち ○件」は押すと きめること へ（0件でも開ける）、「許可待ち ○」は押すとギルドの詰所へ。
 *   右の棚もスマホも同じボタン（data-act="page"・"open-lodge"。押したときの動きは shelf.js・phone.js に前からある）。
 */
export function counts(st) {
  const c = st?.counts ?? {}
  const mode = st?.prefs?.workerWait === 'merge' ? 'merge' : 'split'
  const soloW = soloWaitingOf(st).length
  const soloBadge = mode === 'split' && soloW > 0 ? `<button type="button" class="cnt hot solo-cnt" data-act="open-lodge" title="${e(t('ギルド'))}">⚠ ${e(t('許可待ち {n}', { n: soloW }))}</button>` : ''
  return `<section class="win count" aria-label="${e(t('数'))}"><button type="button" class="cnt${c.waiting ? ' hot' : ''}" data-act="page" data-page="decide" title="${e(t('きめることを開く'))}">❗ ${e(waitingText(c.waiting))}</button>${soloBadge}<span class="cnt">⚔ ${e(t('動いている {n}', { n: c.working ?? 0 }))}</span><span class="cnt dim">🕘 ${e(clock(st?.at ?? Date.now()))}</span></section>`
}

function rowOne(b, jobs, prefs, look = null) {
  const robots = b.workers.length ? `<span class="robots">${b.workers.slice(0, 6).map(robot).join('')}${b.workers.length > 6 ? `<span class="more">+${b.workers.length - 6}</span>` : ''}</span>` : ''
  return `<div class="mate${b.waiting ? ' waiting' : ''}" data-act="status" data-bot="${e(b.id)}">
${chara(b, jobs, 'm', look)}${statusButton(b)}<span class="who"><span class="nm">${icon(b)}<b>${e(b.name)}</b><small>${e(jobName(b, jobs))}</small><span class="lv">LV${e(lvText(b))}</span></span>
<span class="gauges">${detailGauge('hp', b, prefs, 'row')}${detailGauge('mp', b, prefs, 'row')}</span>
<span class="line${b.waiting ? ' call-text' : ''}">${e(errand(b))}</span>${robots}<small class="dim">${e(t('部隊 {n}', { n: b.workers.length }))}</small></span></div>`
}

/** ミニカード（見るだけ。ボタンなし）：元のアイコン・HP・MP・今の一行。 */
function mini(b, prefs) {
  return `<span class="mini" role="tooltip"><span class="nm">${icon(b)}<b>${e(b.name)}</b><span class="lv">LV${e(lvText(b))}</span></span>${bar('hp', hp(b))}${hpSmall(b)}${bar('mp', mp(b, prefs))}<span class="line">${e(errand(b))}</span></span>`
}

// ---------- 右の棚の地図（4つの形。置き場所と線は party-map.js） ----------

/** 置き場所（左・上）。画面の側（party-app.js の draw）で CSSOM から当てる（style 属性は使わない）。 */
const at = (x, y) => ` data-px="${Math.round(x)}" data-py="${Math.round(y)}"`
const BOARD = '<svg class="board" width="40" height="30" viewBox="0 0 20 15" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="0" width="18" height="11" fill="#8a5016"/><rect x="2" y="1" width="16" height="9" fill="#d9b77a"/><rect x="3" y="2" width="5" height="3" fill="#fff6dc"/><rect x="9" y="2" width="5" height="3" fill="#ffb066"/><rect x="4" y="6" width="5" height="3" fill="#fff6dc"/><rect x="11" y="6" width="5" height="3" fill="#fff6dc"/><rect x="3" y="11" width="2" height="4" fill="#5a3008"/><rect x="15" y="11" width="2" height="4" fill="#5a3008"/></svg>'
const CHEST = '<svg class="chest" width="26" height="22" viewBox="0 0 13 11" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="1" width="11" height="4" fill="#b8742a"/><rect x="0" y="2" width="13" height="2" fill="#8a5016"/><rect x="1" y="5" width="11" height="6" fill="#a8641f"/><rect x="0" y="5" width="13" height="1" fill="#ffd36b"/><rect x="5" y="4" width="3" height="3" fill="#ffd36b"/><rect x="6" y="5" width="1" height="1" fill="#5a3008"/><rect x="0" y="10" width="13" height="1" fill="#5a3008"/></svg>'
const W_LABEL = { waiting: '❗待ち', working: '作業中', done: '済み', error: 'しくじり', idle: '静か' }
/** 駒の下の状態の一言（地図）。 */
const pinState = (b) => (b.waiting ? { t: t('あなた待ち'), c: 'wait' } : b.state === 'working' ? { t: t(b.label || '作業中'), c: 'work' } : { t: t(b.label || '待ち受け'), c: 'quiet' })

/** 地図の駒（ボット）。左にアイコン2つ・キャラ・短い名前・状態。乗せたらミニカード、押したらステータス（入れかえ中は選ぶ）。元のアイコンは出さない。 */
function mapUnit(u, jobs, prefs, st, ui, lead = false, look = null) {
  const b = u.b
  const s = pinState(b)
  const quiet = u.kind === 'quiet'
  const swap = Boolean(ui?.swap)
  // 入れかえの組：同じ組どうしだけ入れかえられる。指揮ボットは選べない・ドラッグできない・落とせない。
  const group = lead ? 'lead' : quiet ? 'quiet' : 'moving'
  const act = !swap ? 'data-act="status"' : lead ? `data-act="swapno" aria-disabled="true"` : `data-act="swappick" aria-pressed="${ui?.swapPick === b.id}"`
  const label = `${t('{a}：{b}', { a: b.name, b: s.t })}${b.waiting ? t(' {n}件', { n: b.waiting }) : ''}${swap ? (lead ? t('（{a}）', { a: t(SWAP_WHY.lead) }) : t('（入れかえ）')) : ''}`
  const drag = lead ? '' : ' draggable="true"'
  const drop = lead ? '' : ` data-drop="${e(b.id)}"`
  return `<div class="mu ${quiet ? 'm-quiet' : 'm-bot'}${b.waiting ? ' m-wait' : ''}${lead ? ' m-lead' : ''}"${at(u.x, u.y)}${drop} data-group="${group}"><div class="jwrap j-map">${jumps(b, st)}<button class="pin ${quiet ? 'small' : 'mid'}" ${act} data-bot="${e(b.id)}" data-group="${group}"${drag}${fullTitle(b)} aria-label="${e(label)}">${chara(b, jobs, quiet ? 'xs' : 's', look)}<span class="pin-n">${e(b.short)}</span><span class="pin-s s-${s.c}">${e(s.t)}</span>${mini(b, prefs)}</button></div></div>`
}

/** 作業員（ロボット・親の短い名前・状態）と、PR のたからばこ。見るだけ。 */
function mapWorker(o, tree) {
  const cls = o.w.state === 'waiting' ? 'wait' : o.w.state === 'working' ? 'work' : o.w.state === 'done' ? 'done' : o.w.state === 'error' ? 'err' : 'quiet'
  const parent = tree ? ` data-parent="${e(o.b.id)}" data-worker="${e(o.w.key)}"` : ''
  return `<div class="mw"${at(o.x - (tree ? TREE_WORKER_WIDTH / 2 : 26), o.y)}${parent}>${robot(o.w)}<span class="nm">${e(o.b.short)}</span><span class="pin-s s-${cls}">${e(t(W_LABEL[o.w.state] ?? o.w.label))}</span></div>`
}
/** ボットなしの作業員の一行（何を待っているか・作業中。ファイルパスはファイル名だけにして個人のフォルダ名は出さない）。 */
export function soloLine(w) {
  const raw = tidyText(w?.message ?? '').trim()
  const msg = [...raw].length > 100 ? [...raw].slice(0, 99).join('') + '…' : raw
  if (w?.state === 'waiting') return msg ? t('許可待ち｜{msg}', { msg }) : t('許可待ち（端末で確認してね）')
  return msg ? t('作業中｜{msg}', { msg }) : t('作業中')
}
/** ボットなしの作業員のミニカード（見るだけ。ボタンなし）。 */
function soloMini(w, lodge = false) {
  const name = workerName(w)
  const hpRow = w.hp && Number.isFinite(w.hp.left) ? `${bar('hp', hp(w))}${hpSmall(w)}` : ''
  return `<span class="mini" role="tooltip"><span class="nm"><b>${e(name)}</b><small>${e(aiName(w.kind))}</small></span>${hpRow}<span class="line${w.state === 'waiting' ? ' call-text' : ''}">${e(soloLine(w))}</span><small class="dim">${e(lodge ? t('押すとギルドの詰所を開く') : t('押すと端末タブを開く（見るだけ）'))}</small></span>`
}
/** ボットなしの作業員の駒（状態の段に置く）。ロボット（種類の色）・作業机の名前・状態。押すと端末タブを開く（許可ボタンは作らない）。 */
// lodge＝スマホ（端末は開けない。押すとギルドの詰所へ飛ぶ）。読み上げ・ミニカードの説明も、押した先に合わせる。
function mapSolo(o, lodge = false) {
  const w = o.w
  const wait = w.state === 'waiting'
  const full = workerFull(w)
  const s = wait ? t('❗許可待ち') : t('作業中')
  const label = lodge
    ? t('{name}（{ai}）：{line}。押すとギルドの詰所を開く', { name: full, ai: aiName(w.kind), line: soloLine(w) })
    : t('{name}（{ai}）：{line}。押すと端末タブを開く', { name: full, ai: aiName(w.kind), line: soloLine(w) })
  return `<div class="msolo m-solo-${wait ? 'wait' : 'work'}"${at(o.x, o.y)}><button class="pin solo-pin" data-act="open-worker" data-terminal="${e(w.terminal ?? '')}" data-wt="${e(w.worktreeId ?? '')}" title="${e(full)}" aria-label="${e(label)}"><span class="solo-ico">${robot(w)}${wait ? '<b class="call" aria-hidden="true">❗</b>' : ''}</span><span class="pin-n">${e(w.short || full)}</span><span class="pin-s s-${wait ? 'wait' : 'work'}">${e(s)}</span>${soloMini(w, lodge)}</button></div>`
}
const mapChest = (c, tree) => `<div class="mc${c.done ? ' done' : ''}"${at(c.x - (tree ? TREE_WORKER_WIDTH / 2 : 26), c.y)}${tree ? ` data-worker="${e(c.w.key)}"` : ''} title="${e(`PR #${c.w.pr.number}${t('（{a}）', { a: c.w.pr.state })}`)}">${CHEST}<span class="pin-s s-done">PR#${e(c.w.pr.number)}</span></div>`
/** 中央の地図の「作業員の詰所」。人数で箱の大きさは変えない。押すと全体図の詰所を開く。 */
function mapLodge(lodge) {
  if (!lodge) return ''
  const faces = lodge.faces.map((w) => robot(w)).join('')
  const rest = lodge.rest > 0 ? `<span class="mlodge-rest">${e(t('ほか{n}人', { n: lodge.rest }))}</span>` : '<span class="mlodge-rest"></span>'
  const label = t('作業員の詰所 {n}人。押すとギルド', { n: lodge.n })
  return `<button type="button" class="mlodge" data-act="open-lodge"${at(lodge.x, lodge.y)} data-pw="${e(lodge.w)}" data-ph="${e(lodge.h)}" title="${e(label)}" aria-label="${e(label)}"><b class="mlodge-t">${e(t('作業員の詰所'))}</b><b class="mlodge-n">${e(t('{n}人', { n: lodge.n }))}</b><span class="mlodge-faces">${faces}</span>${rest}<span class="mlodge-meta"><span>${e(t('作業中 {n}', { n: lodge.working }))}</span><span>❗ ${e(lodge.waiting)}</span></span></button>`
}

/**
 * 右の棚の地図。
 * 上に「あなた → みんなのキュー」、指揮ボット、動いているボット、作業員（A：すぐ下／B：いちばん下）、静かな子。
 * 並びは人ごとに覚えた順（入れかえ・ドラッグ）。状態が変わったら、いったん Regia のまねで「動いている」と「静か」を行き来する。
 */
export function mapView(bots, jobs, prefs, st = null, ui = {}) {
  const form = ui?.mapForm ?? prefs?.mapForm ?? MAP_FORM_DEFAULT
  const ordered = orderBots(bots, ui?.mapOrder ?? prefs?.mapOrder)
  const nWait = Number(st?.counts?.waiting) || 0
  const soloWorkers = list(st?.soloWorkers)
  const soloWaitList = soloWaitingOf(st)
  const mode = prefs?.workerWait === 'merge' ? 'merge' : 'split'
  const totalWait = youWaitCount(st)
  const L = layoutMap({ bots: ordered, soloWorkers, width: ui?.mapW ?? 360, form, onlyWaiting: Boolean(prefs?.onlyWaiting), youWaiting: totalWait, workerAlign: prefs?.workerAlign ?? 'left' })
  const q = st?.queue
  // 小さい絵の切り替え（ためし）と、「あなた」の名前・見た目（せってい）。見出しの言葉（あなた待ち）は替えない。
  const look = looks(st)
  const me = youName(prefs)
  // 「あなた」と橙の線は、橙のときだけワープ。
  //   分ける（split）：質問があれば きめること、質問がなく許可待ちだけなら一番長く待っている作業員のタブを開く。
  //   まとめる（merge）：いつも きめること。
  // 「みんなのキュー」は橙でないとき（返事待ちも許可待ちも 0）も きめること を開く。橙のときの行き先は変えない。
  const qFirst = list(st?.questions)[0] ?? null
  const oldestSolo = soloWaitList[0] ?? null
  const warpWorker = mode === 'split' && nWait === 0 && Boolean(oldestSolo)
  // スマホ（ui.noTerminal）は端末タブを開けず、ギルドの詰所へ飛ぶ。title・aria-label も同じ行き先を言う。
  const toLodge = ui?.noTerminal === true
  const warpAttr = totalWait > 0
    ? warpWorker
      ? ` data-act="warp-decide" data-mode="worker" data-terminal="${e(oldestSolo.terminal ?? '')}" data-wt="${e(oldestSolo.worktreeId ?? '')}"`
      : ` data-act="warp-decide" data-mode="decide"${qFirst ? ` data-q="${e(qFirst.key)}"` : ''}`
    : ''
  const warpTip = totalWait > 0
    ? warpWorker
      ? toLodge
        ? t('ギルドの詰所を開く（許可待ち {n}人）', { n: soloWaitList.length })
        : t('いちばん長く待っている作業員の端末タブを開く（許可待ち {n}人）', { n: soloWaitList.length })
      : t('きめることへ（返事待ち {n}件）', { n: totalWait })
    : ''
  const youInner = `<span class="ch ch-s"><span class="${e(charaClass(totalWait ? 'waiting' : 'listening'))}" data-bg="${e(youSrc(prefs, look, totalWait > 0))}"></span></span><span class="nm">${e(me)}</span><span class="pin-s s-${totalWait ? 'wait' : 'quiet'}">${totalWait ? `❗ ${e(t('{n}件', { n: totalWait }))}` : e(t('待ちなし'))}</span>`
  const you = totalWait > 0
    ? `<button type="button" class="myou warp"${at(L.you.x - 30, L.you.y)}${warpAttr} title="${e(t('{a}：{b}', { a: me, b: warpTip }))}" aria-label="${e(t('{a}：{b}', { a: me, b: warpTip }))}">${youInner}</button>`
    : `<div class="myou"${at(L.you.x - 30, L.you.y)} title="${e(me)}">${youInner}</div>`
  const queueW = L.queue.w ?? 120
  const queueAt = at(L.queue.x - queueW / 2, L.queue.y)
  const queuePw = queueW === 120 ? '' : ` data-pw="${e(queueW)}"`
  const queueName = t('みんなのキュー')
  const queueInner = `${BOARD}<span class="nm">${e(queueName)}</span><span class="pin-s s-${totalWait ? 'wait' : 'quiet'}">${e(t('開いている {n}', { n: q ? q.open : t('？') }))}</span>`
  const queueTip = totalWait > 0 ? warpTip : t('きめることを開く')
  const queueAct = totalWait > 0 ? warpAttr : ' data-act="warp-decide" data-mode="decide"'
  const queue = `<button type="button" class="mq${totalWait > 0 ? ' warp' : ''}"${queueAt}${queuePw}${queueAct} title="${e(t('{a}：{b}', { a: queueName, b: queueTip }))}" aria-label="${e(t('{a}：{b}', { a: queueName, b: queueTip }))}">${queueInner}</button>`
  // 橙の線のあたりを押しても同じワープができる透明ボタン（橙のときだけ）。キューは左にも右にも来る。
  const ax = Math.min(L.queue.x, L.you.x)
  const bx = Math.max(L.queue.x, L.you.x)
  const lineW = Math.max(0, bx - ax - 40)
  const lineHit = totalWait > 0 && lineW > 0
    ? `<button type="button" class="mline-hit"${at(ax + 20, 8)} data-pw="${lineW}"${warpAttr} title="${e(warpTip)}" aria-label="${e(warpTip)}"></button>`
    : ''
  const svg = `<svg class="mlines" width="${L.width}" height="${L.height}" viewBox="0 0 ${L.width} ${L.height}" aria-hidden="true">${L.lines.map((l) => `<path class="ln ${l.cls}" d="${l.d}"/>`).join('')}</svg>`
  const secs = L.secs.map((s) => `<p class="msec${s.cls ? ` ${s.cls}` : ''}"${at(s.x, s.y)}>${e(s.text)}</p>`).join('')
  const units = [...(L.lead ? [mapUnit(L.lead, jobs, prefs, st, ui, true, look)] : []), ...L.units.map((u) => mapUnit(u, jobs, prefs, st, ui, Boolean(L.tree && u.b.lead), look))].join('')
  const solos = L.soloWorkers.map((o) => mapSolo(o, toLodge)).join('')
  const lodge = mapLodge(L.lodge)
  // 地図に出すボットの見方（isWaitingForYou：返事待ちカードか、配下の許可待ちの作業員）と同じにして、見出しの「あなた待ち N体」と食い違わない。
  const none = prefs?.onlyWaiting && !L.units.some((u) => isWaitingForYou(u.b)) && !(L.lead && isWaitingForYou(L.lead.b)) && !(L.lodge?.waiting > 0) && !L.soloWorkers.some((o) => o.w.state === 'waiting') ? `<p class="dim">${e(t('いま返事待ちの子はいない。'))}</p>` : ''
  return `${none}<div class="map2 f-${e(L.form)}${L.tree ? ' map-tree' : ''}" data-ph="${L.height}" data-form="${e(L.form)}">${svg}${lineHit}${you}${queue}${lodge}${secs}${solos}${units}${L.workers.map((o) => mapWorker(o, L.tree)).join('')}${L.chests.map((o) => mapChest(o, L.tree)).join('')}</div>`
}

/** 地図の形の切り替え（4つ）と「⇄ 入れかえ」。字は12以上。 */
function mapTools(form, ui, tree = false) {
  const f = MAP_FORMS.map((x) => `<button class="tog" data-act="mapform" data-form="${x.id}" aria-pressed="${form === x.id}" title="${e(t(x.title))}">${e(t(x.label))}</button>`).join('')
  const swap = `<button class="tog" data-act="swap" aria-pressed="${Boolean(ui?.swap)}" title="${e(ui?.onPhone ? t('押してから、入れかえる2体を順に押す') : t('押してから、入れかえる2体を順に押す（ドラッグでも入れかえられる）'))}">${e(t('⇄ 入れかえ'))}</button>`
  const hint = ui?.swap ? `<p class="note swap-note" role="status">${e(ui?.swapPick ? t('入れかえる相手を押してね（もう一度同じ子を押すとやめる）。') : ui?.onPhone ? t('入れかえる1体目を押してね。') : t('入れかえる1体目を押してね。ドラッグでも入れかえられる。'))}${e(t(SWAP_RULE))}</p>` : ''
  // 入れかえられなかったわけ（指揮ボット・ちがう段）。字は12。
  const why = ui?.swapWhy ? `<p class="note swap-note swap-why" role="alert">⚠ ${e(tx(ui.swapWhy))}</p>` : ''
  return `<div class="map-tools" role="group" aria-label="${e(t('マップの形'))}">${tree ? '' : `<span class="dim">${e(t('形：'))}</span>${f}`}${swap}</div>${hint}${why}`
}

/** スマホの地図の上の道具：地図の形・入れかえ（mapTools と同じ）と「❗だけ」。どれも PC の右の棚と同じ覚えを変える。 */
export function phoneMapTools(st, ui) {
  const only = `<button class="tog" data-act="only" aria-pressed="${Boolean(st?.prefs?.onlyWaiting)}">${e(t('❗だけ'))}</button>`
  const tools = mapTools(ui?.mapForm ?? st?.prefs?.mapForm ?? MAP_FORM_DEFAULT, ui, st?.prefs?.workerAlign === 'center')
  return `<div class="phone-map-tools">${tools.replace('</div>', `${only}</div>`)}</div>`
}

/** パーティの窓（見出しはいつも「パーティ」。右上で「ならび：行／地図」）。 */
export function partyWin(st, ui) {
  const bots = list(st?.bots)
  const jobs = jobsOf(st)
  const mode = ui.mode ?? shelfMode(st?.prefs?.shelf, bots.length)
  const tg = (m, label) => `<button class="tog" data-act="mode" data-mode="${m}" aria-pressed="${mode === m}">${e(t(label))}</button>`
  const only = mode === 'map' ? `<button class="tog" data-act="only" aria-pressed="${Boolean(st?.prefs?.onlyWaiting)}">${e(t('❗だけ'))}</button>` : ''
  // 右の棚の駒は待ち・作業中だけ。休み・済みだけなら、ボットがいないときの文のまま。
  const shelfSolo = list(st?.soloWorkers).filter((w) => w && (w.state === 'waiting' || w.state === 'working'))
  const empty = `<p class="dim">${e(t(st?.pending ? '読んでいる…' : st?.error ? 'Orca を読めない' : 'ボットがいない'))}</p>`
  // 地図は駒が0人でも「みんなのキュー」を出す。行は今までどおり空の文。
  const body = mode === 'map' ? mapView(bots, jobs, st.prefs, st, ui) : !bots.length && !shelfSolo.length ? empty : `<div class="rows">${bots.map((b) => rowOne(b, jobs, st.prefs, looks(st))).join('')}</div>`
  const tools = mode === 'map' ? mapTools(ui?.mapForm ?? st?.prefs?.mapForm ?? MAP_FORM_DEFAULT, ui, st?.prefs?.workerAlign === 'center') : ''
  return `<section class="win party ${mode}" aria-label="${e(t('パーティ'))}"><header class="wh"><h2>${e(t('パーティ'))}</h2><span class="tools"><span class="dim">${e(t('ならび：'))}</span>${tg('row', '隊列')}${tg('map', 'マップ')}${only}</span></header>${tools}<div class="party-body">${body}</div></section>`
}

/** メニュー（押すと大きい画面がそのページを開く）。 */
export function menuWin(st, nav, where = "in-shelf") {
  const n = Number(st?.counts?.waiting) || 0
  return `<nav class="win menu m-${where}" aria-label="${e(t('メニュー'))}">${PAGES.map(
    (p) => `<button class="mi" data-act="page" data-page="${p.id}" aria-current="${nav?.page === p.id ? 'page' : 'false'}">${nav?.page === p.id ? '▶' : ''}${e(t(p.label))}${p.id === 'decide' && n ? ` <b class="call">❗${n}</b>` : ''}</button>`
  ).join('')}</nav>`
}

/**
 * ひとこと窓（右の棚）：宛先「顔＋○○へ返事」、1/3件 ◀ ▶、選択肢を押すとすぐ送る、送ったら「✓」で止まる。
 * どの質問を出すか（nav.q）と「✓ 送った」の止まり（nav.done）は裏方の共通の状態。大きい画面と同じものを見る。
 * ui.busy：送っている途中の下書きの鍵。
 */
export function hitokotoWin(st, nav, ui) {
  const bots = list(st?.bots)
  if (nav?.talking) {
    const b = bots.find((x) => x.id === nav.talking)
    return `<section class="win hito" aria-label="${e(t('ひとこと'))}"><p>💬 ${e(t('話し中：'))}<b>${e(b?.name ?? t('なかま'))}</b></p><button class="act" data-act="back">${e(t('▶ メニューへ戻る'))}</button></section>`
  }
  if (nav?.done) {
    return `<section class="win hito" aria-label="${e(t('ひとこと'))}"><p class="ok">${e(doneText(nav.done))}</p><button class="act" data-act="next">${e(t('▶ つぎ'))}</button>${ui?.note ? `<p class="note">${e(tx(ui.note))}</p>` : ''}</section>`
  }
  const h = hitokoto(st?.questions, nav)
  if (!h.q) return `<section class="win hito" aria-label="${e(t('ひとこと'))}"><p class="dim">${e(t('しつもんはない。ただのAIのようだ'))}</p></section>`
  const q = h.q
  // 送り先：ふだんは持ち主。大きい画面で選んだボットがいれば、そのボット。見出しにも一行にも出す。
  const d = destOf(st, q)
  const b = d.to && !d.missing ? bots.find((x) => x.id === d.to) : d.owner
  // 前に読めた質問を出している間は送らない（読み終わってから）。選んだ送り先がいないときも送らない。
  const busy = ui.busy === draftKey(q) || Boolean(st?.stale?.questions) || d.missing
  const opts = q.options
    .map((o, i) => `<button class="opt" data-act="send" ${qAttrs(q, d)} data-o="${i}"${busy ? ' disabled' : ''}>▶ ${e(o.label)}${q.recommended === i ? `<small>${e(t('（おすすめ）'))}</small>` : ''}</button>`)
    .join('')
  const prev = h.list[(h.at - 1 + h.n) % h.n]
  const next = h.list[(h.at + 1) % h.n]
  const nav3 = h.n > 1 ? `<span class="pager"><button class="tog" data-act="pickq" data-q="${e(prev.key)}" aria-label="${e(t('前の質問'))}">◀</button>${e(t('{at}/{n}件', { at: h.at + 1, n: h.n }))}<button class="tog" data-act="pickq" data-q="${e(next.key)}" aria-label="${e(t('次の質問'))}">▶</button></span>` : `<span class="pager">${e(t('{at}/{n}件', { at: 1, n: 1 }))}</span>`
  return `<section class="win hito" aria-label="${e(t('ひとこと'))}"><header class="wh">${icon(b)}<b>${e(t('{name}へ返事', { name: b.name }))}</b>${nav3}</header>
${d.to ? destLine(d) : ''}<p class="q">${e(t('「{a}」', { a: q.question || q.title }))}</p><div class="opts">${opts}</div>
<button class="act" data-act="decide" data-q="${e(q.key)}" data-bot="${e(q.bot)}">${e(t('▶ ことばで返事（大きい画面へ）'))}</button>${ui.note ? `<p class="note">${e(tx(ui.note))}</p>` : ''}</section>`
}

/**
 * 右の棚で「おすすめ」がチャットのとき、話しかける前に1回だけ聞く窓（大きい画面の「話しかける」と同じ問い。せっていで聞かないにできる）。
 */
export function shelfAskTalk(st, ui) {
  const b = list(st?.bots).find((x) => x.id === ui?.askTalk)
  if (!b) return ''
  return `<section class="win hito ask-talk" role="dialog" aria-label="${e(t('話しかけますか'))}"><p>${e(t('{name}に話しかけますか？', { name: b.name }))}</p><p class="dim">${e(t('真ん中が Orca のチャットに切り替わる。'))}</p><p class="acts"><button class="act hot" data-act="talk-yes" data-bot="${e(b.id)}">${e(t('▶ はい'))}</button><button class="act" data-act="talk-no">${e(t('いいえ'))}</button></p></section>`
}

/** 描く前に、画面の言葉を状態に合わせる（せっていで選んだ言葉 → 裏方が決めた言葉 → 日本語）。 */
export const useLang = (st) => setLang(langOfState(st))

export function shelf(st, nav, ui) {
  useLang(st)
  const errs = [st?.error ? `<p class="warn">${e(t('Orca を読めなかった：{why}', { why: tx(st.error) }))}</p>` : '', st?.recordError ? `<p class="bad">${e(t('送った記録を読めない。2回送らないように、いまは送れない：{why}', { why: tx(st.recordError) }))}</p>` : ''].join('')
  const note = ui?.shelfNote ? `<p class="note" role="status">${e(tx(ui.shelfNote))}</p>` : ''
  return `${staleBar(st)}${counts(st)}${partyWin(st, ui)}${menuWin(st, nav)}${shelfAskTalk(st, ui) || hitokotoWin(st, nav, ui)}${note}${errs}`
}

// ---------- 大きい画面 ----------

function pageAll(st, jobs) {
  const bots = allOrder(st.bots)
  const look = looks(st)
  if (!bots.length) return `<p class="dim">${e(t(st?.pending ? '読んでいる…' : 'ボットがいない。'))}</p>`
  return `<div class="all">${bots
    .map(
      (b) => withJumps(b, st, `<div class="card${b.waiting ? ' waiting' : ''}" data-act="status" data-bot="${e(b.id)}">${statusButton(b)}${chara(b, jobs, 'l', look)}<span class="who"><span class="nm">${icon(b)}<b>${e(b.name)}</b><small>${e(jobName(b, jobs))}</small></span>
<span class="errand${b.waiting ? ' call-text' : ''}">${e(errand(b))}</span>
<span class="stats"><span class="lv">LV ${e(lvText(b))}</span>${detailGauge('hp', b, st.prefs, 'all')}${detailGauge('mp', b, st.prefs, 'all')}</span>
<span class="robots">${b.workers.slice(0, 8).map(robot).join('')}<small class="dim">${e(t('部隊 {n}', { n: b.workers.length }))}</small></span></span></div>`)
    )
    .join('')}</div>`
}

function gaugeRow(kind, b, prefs, label) {
  return `<p class="st-row st-gauge">${detailGauge(kind, b, prefs, 'status')}<span class="dim">${e(label)}</span></p>`
}

function pageStatus(st, b, jobs) {
  if (!b) return `<p class="dim">${e(t('なかまがいない。'))}</p>`
  const bots = list(st?.bots)
  const prev = bots.length > 1 ? stepBot(bots, b.id, -1) : null
  const next = bots.length > 1 ? stepBot(bots, b.id, 1) : null
  const idx = bots.findIndex((x) => x.id === b.id)
  const stepNav = prev && next && idx >= 0
    ? `<div class="st-nav" role="navigation" aria-label="${e(t('なかまのステータス移動'))}"><button type="button" class="tog st-step" data-act="status" data-bot="${e(prev.id)}" title="${e(t('前のなかま（{name}）', { name: prev.name }))}" aria-label="${e(t('前のなかま（{name}）', { name: prev.name }))}">◁</button><span class="dim st-pos">${idx + 1} / ${bots.length}</span><button type="button" class="tog st-step" data-act="status" data-bot="${e(next.id)}" title="${e(t('次のなかま（{name}）', { name: next.name }))}" aria-label="${e(t('次のなかま（{name}）', { name: next.name }))}">▷</button></div>`
    : ''
  const qs = list(st.questions).filter((q) => q.bot === b.id)
  return `<div class="status">${stepNav}<div class="st-top">${chara(b, jobs, 'xl', looks(st))}<div class="st-main">
<h3>${icon(b)}${e(b.name)} <small>${e(jobName(b, jobs))}</small> <span class="lv">LV ${e(lvText(b))}</span></h3>
${gaugeRow('hp', b, st.prefs, `${t('使用量（残り）')}${hpNotes(b.hp).shared}`)}
${gaugeRow('mp', b, st.prefs, t('会話の長さ（残り）'))}
<p class="st-row"><span class="gl">${e(t('そうび'))}</span> ${e(t('あたま：'))}${e(aiName(b.agent))}</p>
<p class="st-row st-now"><span class="gl">${e(t('いま'))}</span> <span class="${b.waiting ? 'call-text' : ''}">${e(errand(b))}</span></p></div></div>
<h4>${e(b.idle ? t('部隊（作業員 {n}人・休み {idle}）', { n: b.workers.length, idle: b.idle }) : t('部隊（作業員 {n}人）', { n: b.workers.length }))}</h4>
<div class="squad">${b.workers.map((w) => `<span class="unit">${robot(w)}<small class="wname" title="${e(workerFull(w))}">${e(workerName(w))}</small><small class="dim">${e(t(w.label))}</small></span>`).join('') || `<span class="dim">${e(t('いまはいない。'))}</span>`}</div>
${qs.length ? `<p class="ask">${icon(b)}${e(b.name)}${e(t('「{a}」', { a: qs[0].question || qs[0].title }))}</p>` : ''}
<div class="acts"><button class="act" data-act="page" data-page="quest" data-bot="${e(b.id)}">${e(t('▶ 部隊を見る（クエストボード）'))}</button><button class="act" data-act="page" data-page="log" data-bot="${e(b.id)}">${e(t('▶ 会話ログ'))}</button><button class="act" data-act="talk" data-bot="${e(b.id)}">${e(t('▶ 話しかける'))}</button>${
    qs.length ? `<button class="act hot" data-act="decide" data-bot="${e(b.id)}" data-q="${e(qs[0].key)}">${e(t('▶ ❗ 返事をする'))}</button>` : ''
  }</div></div>`
}

function pageQuest(st, b) {
  if (!b) return `<p class="dim">${e(t('なかまがいない。'))}</p>`
  const cols = questBoard(b)
  const qs = list(st.questions).filter((q) => q.bot === b.id)
  return `<div class="quest"><p class="acts right"><button class="act" data-act="talk" data-bot="${e(b.id)}">${e(t('▶ {name}に話しかける', { name: b.name }))}</button><button class="act" data-act="page" data-page="zu">${e(t('▶ ギルドへ'))}</button></p>
<div class="cols">${cols
    .map(
      (c) => `<section class="col"><h4>${e(t(c.label))} <small>${c.workers.length}</small></h4>${c.workers
        .map((w) => `<div class="qcard ${w.state === 'waiting' ? 'waiting' : ''}" title="${e(workerFull(w))}">${robot(w)}<b class="qt">${e(workerName(w))}</b><small>${e(t(w.label))}</small>${w.pr ? `<small class="pr">PR #${e(w.pr.number)}</small>` : ''}${
          w.state === 'waiting' && qs.length ? `<button class="tog" data-act="decide" data-bot="${e(b.id)}" data-q="${e(qs[0].key)}">${e(t('❗ きめることへ'))}</button>` : ''
        }</div>`)
        .join('') || `<p class="dim">${e(t('なし'))}</p>`}</section>`
    )
    .join('')}</div></div>`
}

/** 全体図の部屋の中の1人。ボットはステータス、作業員は端末。 */
function officePerson(p, jobs, look) {
  const eng = p.engine ? `<small class="eng">${e(p.engine)}</small>` : ''
  const title = ` title="${e(p.full || p.name)}"`
  if (p.role === 'bot') {
    const b = p.bot
    return `<button type="button" class="office-p${p.rest ? ' rest' : ''}" data-act="status" data-bot="${e(b.id)}"${title}>${chara(b, jobs, 's', look)}<b class="nm">${e(p.name)}</b>${eng}</button>`
  }
  const w = p.worker
  return `<button type="button" class="office-p${p.rest ? ' rest' : ''}" data-act="open-worker" data-terminal="${e(w?.terminal ?? '')}" data-wt="${e(w?.worktreeId ?? '')}"${title}>${robot(w)}<b class="nm">${e(p.name)}</b>${eng}</button>`
}
/** 全体図：仕事の場所ごとの部屋（机・❗の床・長いす）。詰所はどのボットにもつながっていない作業員。 */
function pageZu(st, jobs, ui, nav) {
  const bots = list(st.bots)
  const look = looks(st)
  const prefs = st?.prefs ?? {}
  const me = youName(prefs)
  const nWait = youWaitCount(st)
  const you = `<span class="tnode you" data-role="tree-you" title="${e(me)}"><span class="ch ch-s"><span class="${e(charaClass(nWait ? 'waiting' : 'listening'))}" data-bg="${e(youSrc(prefs, look, nWait > 0))}"></span></span><b class="nm">${e(me)}</b><small class="${nWait ? 'you-call' : 'dim'}">${nWait ? `❗ ${e(t('{n}件 あなた待ち', { n: nWait }))}` : e(t('待っているものなし'))}</small></span>`
  const plan = officePlan(st, { filter: ui?.officeFilter, highlight: nav?.zuRoom === 'tsumesho' })
  const chip = (id, label) => `<button type="button" class="tog" data-act="office-filter" data-filter="${id}" aria-pressed="${plan.filter === id}">${e(t(label))}</button>`
  const counts = `❗ ${e(t('あなた待ち {a}・作業中 {b}・ぜんぶ {c}', { a: nWait, b: plan.counts.working, c: plan.counts.all }))}`
  const renderRoom = (room) => {
    const zones = room.zones.map((z) => `<div class="office-zone" data-zone="${e(z.id)}"><p class="office-zl">${e(z.label)}</p><div class="office-people">${z.people.map((p) => officePerson(p, jobs, look)).join('')}</div></div>`).join('')
    return `<section class="office-room${room.hl ? ' hl' : ''}" data-room="${e(room.id)}"><header><b>${e(room.name)}</b>${room.subtitle ? `<small>${e(room.subtitle)}</small>` : ''}</header>${zones}</section>`
  }
  // 詰所が縦に長いとき、右隣の箱が詰所の高さまで伸びてほかのボットが下に押し出されないよう、詰所とほかの部屋を分ける。
  const split = plan.rooms.length > 1 && plan.rooms[0]?.id === 'lodge'
  const rooms = split
    ? `${renderRoom(plan.rooms[0])}<div class="office-others">${plan.rooms.slice(1).map(renderRoom).join('')}</div>`
    : plan.rooms.map(renderRoom).join('')
  return `<div class="office">${you}<div class="office-bar" role="group" aria-label="${e(t('ギルドの絞り込み'))}">${chip('all', 'ぜんぶ')}${chip('wait', 'あなた待ちだけ')}${chip('lodge', '詰所だけ')}<span class="office-counts">${counts}</span></div><div class="office-rooms${split ? ' office-split' : ''}">${rooms}</div></div>`
}

/**
 * きめること の部品。入力欄（textarea）のまわりを部品に分け、描き直すときは部品だけを差し替えて、
 * 入力欄そのものは作り直さない（日本語の変換中に作り直すと、書きかけがこわれる）。
 * 戻り値：入力欄がある形なら { dk, busy, text, top, opts, acts, others }。止まり・質問なしなら { dk: null, html }。
 * quick（prefs.quickSend）：「次回から確認を省略」を押したあと。選択肢を押しただけで送る（data-act="quickpick"）。
 */
/**
 * 「まとめる」のとき、きめること に並べる作業員の許可待ちカード一覧（見るだけ・タブを開くボタンだけ。許可を出すボタンは作らない）。
 * always＝設定が「分ける」でも出す（スマホ。端末を開けないので、何を待っているかを読める所がここだけ。「▶ タブを開く」は CSS で隠す）。
 */
export function soloDecideCards(st, always = false) {
  if (!always && st?.prefs?.workerWait !== 'merge') return ''
  const sw = soloWaitingOf(st)
  if (!sw.length) return ''
  const now = st?.at ?? Date.now()
  return `<section class="solo-decide" aria-label="${e(t('作業員の許可待ち'))}"><h4>⚠ ${e(t('作業員の許可待ち'))} <small>${e(t('{n}人', { n: sw.length }))}</small></h4>${sw
    .map((w) => {
      const name = workerName(w)
      const full = workerFull(w)
      return `<div class="solo-card">${robot(w)}<div class="solo-info"><span class="nm"><b title="${e(full)}">${e(name)}</b><small class="dim">${e(aiName(w.kind))}${e(t('・'))}${e(waitMinutesText(w.since, now))}</small></span><span class="line call-text">${e(soloLine(w))}</span></div><button type="button" class="act" data-act="open-worker" data-terminal="${e(w.terminal ?? '')}" data-wt="${e(w.worktreeId ?? '')}">${e(t('▶ タブを開く'))}</button></div>`
    })
    .join('')}</section>`
}

export function decideParts(st, nav, ui) {
  const qs = list(st?.questions)
  const soloCards = soloDecideCards(st, ui?.showSolo === true)
  const note = ui?.note ? `<p class="note">${e(tx(ui.note))}</p>` : ''
  // 「つぎ」を送っている間（スマホの ui.busy === 'next'）は、ボタンを止める（二度押しで迷わせない）。
  if (nav?.done) return { dk: null, html: `<div class="decide"><p class="ok">${e(doneText(nav.done))}</p><button class="act" data-act="next"${ui?.busy === 'next' ? ' disabled' : ''}>${e(t('▶ つぎ'))}</button>${note}${soloCards}</div>` }
  // 出す質問は右の棚と同じ（裏方の nav.q。なければいちばん古い質問）。
  const q = hitokoto(qs, nav).q
  if (!q) {
    if (soloCards) return { dk: null, html: `<div class="decide">${soloCards}${note}</div>` }
    // 質問が1つもなくなっても、知らせ（届いたかもしれない・質問が閉じられた など）は出す。
    return { dk: null, html: `<p class="dim">${e(t('いま返事待ちの質問はない。'))}</p>${note}` }
  }
  const b = list(st.bots).find((x) => x.id === q.bot) ?? { id: q.bot, name: q.botName }
  // 下書き（選んだ番号・書きかけの文）は質問の鍵＋版ごと。ほかの質問の下書きは出さない。
  const dk = draftKey(q)
  const d = ui?.drafts?.get(dk) ?? { text: '', picked: null }
  const btn = decideButton(d.text, d.picked)
  // 送り先。選んだ送り先がいないときは送らない。
  const to = destOf(st, q)
  const busy = ui?.busy === dk || Boolean(st?.stale?.questions) || to.missing
  const quick = st?.prefs?.quickSend === true
  const mark = (i) => (quick ? '▶' : d.picked === i ? '▶' : '\u2003')
  // ことばを書いている間も、選択肢の見出しは消さない（▶ と押せるボタンだけ消す）。
  // 前は書いたら選択肢を丸ごと消していたので、打っている間に答えの中身（見出し）が見えなくなった。
  const tail = (o, i) => `${e(o.label)}${q.recommended === i ? `<small>${e(t('（おすすめ）'))}</small>` : ''}${o.detail ? `<small class="dim"> ${e(o.detail)}</small>` : ''}`
  const opts = btn.options
    ? q.options
        .map((o, i) => `<button class="opt" data-act="${quick ? 'quickpick' : 'pick'}" ${quick ? `${qAttrs(q, to)} ` : ''}data-dk="${e(dk)}" data-o="${i}" aria-pressed="${!quick && d.picked === i}"${busy ? ' disabled' : ''}>${mark(i)} ${tail(o, i)}</button>`)
        .join('')
    : `<p class="dim opt-note">${e(t('選択肢（ことばで返事するときは押さない）：'))}</p>${q.options.map((o, i) => `<p class="opt-head" data-o="${i}">${tail(o, i)}</p>`).join('')}`
  // 「次回から確認を省略」のオン／オフ：「▶ えらんだ答えを送る」と同じ欄の右はし。
  // 押すたびにオン／オフが切り替わり、今どちらかを字（オン・オフ）と aria-pressed で見せる。元に戻すのも同じ所。
  // オンのときは、選択肢を押しただけで送る（自分の覚え quickSend の値1つ）。書いている間も、同じ所に出したまま。
  const skip = quickToggle(quick)
  const quickNote = btn.options && quick ? `<small class="dim">${e(t('選択肢を押すと、すぐ送る（確認を省略中）'))}</small>` : ''
  return {
    dk,
    busy,
    text: d.text,
    top: `<p class="from">${icon(b)}<b>${e(b.name)}</b> <small class="dim">Item #${e(q.item)}${q.qCount > 1 ? e(t('・{i}/{n}問', { i: q.qIndex + 1, n: q.qCount })) : ''}</small></p>
<p class="q">${e(t('「{a}」', { a: q.question || q.title }))}</p>${q.context ? `<div class="ctx" tabindex="0" aria-label="${e(t('説明文（長いときはスクロールできる）'))}">${e(tidyText(q.context))}</div>` : ''}`,
    opts,
    dest: destPicker(st, q),
    // 送っている間は、ボタンの字を「送っている…」に替える（止まって見えるだけ、にしない）。
    acts: `<button class="act hot" data-act="submit" ${qAttrs(q, to)} data-dk="${e(dk)}"${btn.ready && !busy ? '' : ' disabled'}>${e(ui?.busy === dk ? t('送っている…') : btn.label)}</button><button class="act" data-act="talk" data-bot="${e(b.id)}">${e(t('▶ 話しかける'))}</button>${quickNote}${skip}`,
    others: `${note}${qs.length > 1 ? `<p class="dim">${e(t('ほかの質問：'))}${qs.map((x, i) => `<button class="tog" data-act="pickq" data-q="${e(x.key)}" aria-pressed="${x.key === q.key}">${i + 1}</button>`).join('')}</p>` : ''}${soloCards}`
  }
}
/** 「次回から確認を省略」のオン／オフのボタン（送るボタンと同じ欄の右はし）。 */
export function quickToggle(on) {
  return `<button class="tog quick-tog" data-act="quick" aria-pressed="${on ? 'true' : 'false'}" title="${e(t('押すたびにオン／オフ。オンのときは、選択肢を押すとすぐ送る'))}">${e(t('次回から確認を省略：'))}<b>${e(t(on ? 'オン' : 'オフ'))}</b></button>`
}
/** 部品を差し替える場所の名前（大きい画面の描き直しで使う）。 */
export const DECIDE_PARTS = Object.freeze(['top', 'opts', 'dest', 'acts', 'others'])

function pageDecide(st, nav, ui) {
  const p = decideParts(st, nav, ui)
  if (!p.dk) return p.html
  return `<div class="decide" data-dk="${e(p.dk)}"><div class="talkwin" data-part="top">${p.top}</div>
<div class="opts" data-part="opts">${p.opts}</div>
<label class="lbl" for="free">${e(t('ことばで返事'))}<small id="free-count" class="free-count" hidden></small></label><textarea id="free" data-dk="${e(p.dk)}" rows="3" maxlength="2000"${p.busy ? ' disabled' : ''}>${e(p.text)}</textarea>
<div class="dest" data-part="dest">${p.dest}</div>
<p class="acts" data-part="acts">${p.acts}</p>
<div data-part="others">${p.others}</div></div>`
}

/** 会話ログの「だれ」（決まった3つだけ。ほかの値を class に入れない）。 */
const SAY_WHO = new Set(['you', 'bot', 'tool'])
function pageLog(st, b, ui) {
  if (!b) return `<p class="dim">${e(t('なかまがいない。'))}</p>`
  const log = ui.log?.bot === b.id ? ui.log : null
  const lines = !log
    ? `<p class="dim">${e(t('読んでいる…'))}</p>`
    : !log.ok
      ? `<p class="dim">${e(t('会話ログを読めない：{why}', { why: tx(log.reason) }))}</p>`
      : list(log.lines).map((l) => `<p class="say ${SAY_WHO.has(l.who) ? l.who : 'bot'}"><b>${l.who === 'you' ? e(t('あなた')) : l.who === 'tool' ? '' : e(b.name)}</b>${e(l.who === 'tool' ? tx(l.text) : t('「{a}」', { a: l.text }))}</p>`).join('') || `<p class="dim">${e(t('まだ会話がない。'))}</p>`
  return `<div class="log"><div class="talkwin">${lines}${log?.state === 'working' ? `<p class="dim">${e(t('（いま書いているところ）'))}</p>` : ''}</div><p class="acts"><button class="act" data-act="talk" data-bot="${e(b.id)}">${e(t('▶ 話しかける'))}</button></p></div>`
}

/** ON/OFF などの切り替えボタン。設定の各所で同じ形を使う（label は e() するだけ。訳すのは呼ぶ側）。 */
function togBtn(act, val, cur, label) {
  return `<button class="tog" data-act="${act}" data-v="${e(val)}" aria-pressed="${String(cur) === String(val)}">${e(label)}</button>`
}

/**
 * 小さい絵の切り替え（ためし／立ち絵の2択）と、「あなた」の名前・見た目。大きい絵はいつもカード（選択肢はない）。
 * 絵はプラグインに入れて配る（public/sprites-try）。その種類の絵がないときは、その選択肢を出さない（押せないボタンは出さない）。
 * 名前の入力欄は id="youname"。日本語の変換中は描き直さない（screen.js）。書きかけは ui.youDraft に持ち、描き直しでも消さない。
 */
export function artSettings(st, look = looks(st), ui = {}) {
  const p = st?.prefs ?? {}
  const tog = togBtn
  const nameNow = typeof ui?.youDraft === 'string' ? ui.youDraft : p.youName ?? ''
  const me = youJob(p)
  // 絵の一覧（長い）をやめ、選ぶ箱（プルダウン）にする。中身は今までと同じ（いまの絵（王様）＋職業の名前）。
  // 見本の絵は出さない（下の「職業」の並びで見られる）。描き直しで閉じないよう、screen-render.js は中身が同じなら差し替えない。
  const cur = me?.file ?? ''
  const lookOpt = (file, label) => `<option value="${e(file)}"${cur === file ? ' selected' : ''}>${e(label)}</option>`
  const lookOpts = [lookOpt('', t('いまの絵（王様）')), ...JOBS.map((j) => lookOpt(j.file, t(j.name)))].join('')
  // 覚えられなかったら、選ぶ箱は保存済みの値で出し、失敗を出す（字は12以上）。
  const fail = ui?.prefsError?.keys?.includes('youLook') ? ui.prefsError : null
  const lookFail = fail ? `<small class="bad look-fail" role="alert">${e(t('見た目を覚えられなかった。いまの「{now}」のまま：{why}', { now: me ? t(me.name) : t('いまの絵（王様）'), why: tx(fail.msg) }))}</small>` : ''
  const you0 = t(YOU_DEFAULT)
  // 絵はプラグインに入っているので、だれの PC でも同じ選択肢。使えない選択肢は出さない（押せないボタン・わけは出さない）。
  // 表示の名前は A（中の値 try：いつものドット絵）・B（中の値 stand：立ち絵）。9言語とも同じ字なので訳さない。中の値と絵は前のまま。
  const choices = [look.haveSmall ? tog('smallArt', 'try', look.mode, 'A') : '', look.haveStand ? tog('smallArt', 'stand', look.mode, 'B') : ''].join('')
  // 名前の行は PC とスマホで同じ（ボットへは送らない）。
  const nameRow = `<p class="set"><span class="gl">${e(t('あなたの名前'))}</span><input id="youname" maxlength="${YOU_NAME_MAX}" value="${e(nameNow)}" placeholder="${e(you0)}" aria-label="${e(t('あなたの名前（{n}字まで。空なら「{you}」）', { n: YOU_NAME_MAX, you: you0 }))}"><button class="tog" data-act="youName">${e(t('きめる'))}</button><small class="dim">${e(t('（{n}字まで。空なら「{you}」。マップとギルドの駒に出る。ボットへは送らない）', { n: YOU_NAME_MAX, you: you0 }))}</small></p>
`
  return `${choices ? `<p class="set"><span class="gl">${e(t('小さい絵（マップ・ギルド・隊列）'))}</span>${choices}</p>
` : ''}${nameRow}<p class="set"><label class="gl" for="youlook">${e(t('あなたの見た目'))}</label><select id="youlook" data-act="youLook" title="${e(t('マップ・ギルドの「あなた」の駒の見た目。見本は下の「職業」の並びで見られる'))}">${lookOpts}</select>${lookFail}</p>`
}

/** Tailscale を探した結果を、だれでも分かる短い言葉（1〜2行）と、打つコマンド1行にする。 */
export const PHONE_ROUTE_HELP = {
  none: 'この PC に Tailscale が見つかりません。PC とスマホの両方に Tailscale を入れて同じアカウントでログインし、もう一度押してください。',
  stopped: 'Tailscale が動いていません。PC で Tailscale を開いてログインしてから、もう一度押してください。',
  noname: 'Tailscale の名前が見つかりません。Tailscale の管理ページで MagicDNS と HTTPS をオンにしてから、もう一度押してください。',
  noserve: 'スマホ用の入口がまだありません。PC のターミナルで下の1行を打ってから、もう一度押してください。',
  funnel: 'この入口はインターネットのだれにでも開いています。安全のため QR は出しません。下の1行で止めてから、もう一度押してください。',
  // --bg なし（Foreground）で立てた公開は、コマンドでなく、立てたターミナルで止める。
  funnelFg: 'この入口はインターネットのだれにでも開いています。安全のため QR は出しません。funnel を動かしているターミナルで Ctrl+C を押して止めてから、もう一度押してください。',
  error: 'Tailscale の様子を読めませんでした。もう一度押してください。'
}

/**
 * スマホのせっていで、「スマホで見る」の欄の代わりに出す文（ほかの項目はスマホでも変えられる）。
 * 合言葉（k=）・QR・ペアリングコードはスマホの画面に出さない（秘密を出してよいのは PC のせっていだけ）。
 */
export const PHONE_SET_PC_ONLY = 'スマホで見るの設定（合言葉・QR・ペアリングコード）は、PC の せってい にあります。'

/** 鍵つき URL を出すので、ボタンの横に赤い字で出す注意書き。 */
export const PHONE_SECRET_WARN = 'QR と URL にはスマホで見るための合言葉が入ります。人に見せたり、写真や配信に映したりしないでください。'

/** ホーム画面に追加するときのアイコン（値・見出し）。値はサーバーの PHONE_ICONS と同じ。 */
export const PHONE_ICON_CHOICES = Object.freeze([
  ['real-face', 'リアル顔'],
  ['real-bust', 'リアル上半身'],
  ['chibi-face', 'ちび顔'],
  ['chibi-bust', 'ちび全身'],
  ['dot-face', 'ドット顔'],
  ['dot', 'ドット全身']
])

/**
 * アイコンを選ぶ行。icons は裏方が確かめた、実際に入っている絵の名前（渡されなければ6つ全部）。
 * 6つのどれも入っていないときは、予備のドット絵を見せるだけ（押しても変わらないので、ボタンにしない）。
 */
function phoneIconRow(ph) {
  const icons = Array.isArray(ph.icons) ? ph.icons : PHONE_ICON_CHOICES.map(([v]) => v)
  const choices = PHONE_ICON_CHOICES.filter(([v]) => icons.includes(v))
  const img = (v) => `<img class="phone-icon-img" src="./pwa/${e(v)}-192.png" alt="" width="48" height="48">`
  const cur = [ph.icon, 'dot', choices[0]?.[0]].find((v) => choices.some(([x]) => x === v))
  const body = choices.length
    ? choices.map(([v, label]) => `<button class="tog phone-icon-btn" data-act="phoneIcon" data-v="${e(v)}" aria-pressed="${cur === v}">${img(v)}<span>${e(t(label))}</span></button>`).join('') + `<small class="dim">${e(t('（ホーム画面に追加するときのアイコンです。変えたあとは、スマホでページを読み込み直してから、ホーム画面に追加し直してください）'))}</small>`
    : img('pixel')
  return `<p class="set" role="group" aria-label="${e(t('スマホアイコン'))}"><span class="gl">${e(t('スマホアイコン'))}</span>${body}</p>`
}

export function phoneSettings(ui = {}) {
  const ph = ui?.phone ?? {}
  const on = ph.enabled === true
  const opt = togBtn
  const hostsVal = typeof ui?.phoneHostsDraft === 'string' ? ui.phoneHostsDraft : (Array.isArray(ph.allowedHosts) ? ph.allowedHosts.join(', ') : '')
  const statusText = ph.error ? e(t('{state}（{why}）', { state: t(ph.running ? '操作できない' : '停止中'), why: tx(ph.error) })) : on
    ? ph.running
      ? e(t('待機中（{host}:{port}・返事も送れる）', { host: ph.listenHost ?? '127.0.0.1', port: ph.port ?? 19865 }))
      : e(t('準備中…'))
    : e(t('停止中（ポートは開いていません）'))
  const route = ph.route && typeof ph.route === 'object' ? ph.route : null
  const showUrl = Boolean(on && ph.running && ui?.phoneReveal && (ph.localUrl || route))
  // QR を出すのは、スマホから届く URL があり、Tailscale を探した結果が「だめ」でないときだけ。
  //   Tailscale で見つからなくても、手で入れたホスト（manual）の URL は出す。公開（funnel）のときは何も出さない。
  const routeOk = !route || route.state === 'ok'
  const manual = ph.urlFrom === 'manual'
  const shareUrl = ph.remoteUrl && route?.state !== 'funnel' && (routeOk || manual) ? ph.remoteUrl : ''
  let manualHost = ''
  try {
    manualHost = manual && shareUrl ? new URL(shareUrl).hostname : ''
  } catch {}
  const busy = ui?.phoneBusy === true
  const short = busy
    ? e(t('さがしています…'))
    : ph.error
      ? e(t('つなげませんでした（{why}）', { why: tx(ph.error) }))
      : on && ph.running
        ? showUrl ? '' : e(t('つなぐ準備ができています。'))
        : e(t('いまは止まっています。'))
  const connectLabel = e(t(on && ph.running ? 'もう一度さがす' : 'スマホでつなぐ'))
  const head = `<p class="set" role="group" aria-label="${e(t('スマホで見る'))}"><span class="gl">${e(t('スマホで見る'))}</span><button class="tog phone-connect" data-act="phoneConnect"${busy ? ' disabled' : ''}>${connectLabel}</button>${on ? `<button class="tog" data-act="phoneReveal" aria-pressed="${showUrl}">${e(t(showUrl ? '隠す' : '表示する'))}</button><button class="tog" data-act="phoneEnabled" data-v="false" aria-pressed="false">${e(t('止める'))}</button>` : ''}<small class="bad phone-warn">${e(t(PHONE_SECRET_WARN))}</small>${short ? `<small class="dim">${short}</small>` : ''}</p>`
  const body = ui?.phoneWarn?.open === true
    ? phoneWarnDialog(ui?.phoneWarn?.checked === true)
    : showUrl && shareUrl
      ? phoneQrDialog(shareUrl, manualHost)
      : showUrl
        ? phoneMissBox(route, ph.localUrl)
        : ''
  const more = ui?.phoneMore === true
  return `<section class="phone-set" aria-label="${e(t('スマホで見る設定'))}">
${head}
${body}
<p class="set"><button class="tog phone-more-tog" data-act="phoneMore" aria-expanded="${more}">${e(t('くわしい設定'))} ${more ? '▾' : '▸'}</button></p>
<div class="phone-more"${more ? '' : ' hidden'}>
<p class="set" role="group" aria-label="${e(t('待ち受け'))}"><span class="gl">${e(t('待ち受け'))}</span>${opt('phoneEnabled', 'true', on, 'ON')}${opt('phoneEnabled', 'false', on, 'OFF')}<small class="dim">${statusText}</small></p>
<p class="set"><label class="gl" for="phoneHosts">${e(t('許すホスト'))}</label><input id="phoneHosts" value="${e(hostsVal)}" placeholder="${e(t('例：my-pc.example.ts.net'))}" aria-label="${e(t('許すホスト（カンマ区切り）'))}"><button class="tog" data-act="phoneHosts">${e(t('きめる'))}</button><small class="dim">${e(t('（「スマホでつなぐ」で自動で入ります。127.0.0.1 と localhost はいつも許可）'))}</small></p>
<p class="set"><span class="gl">${e(t('つなぐ鍵'))}</span>${on || ph.hasToken === true ? `<button class="tog" data-act="phoneRotate">${e(t('鍵を作り直す'))}</button><small class="dim">${e(t('（前の QR と URL は使えなくなります）'))}</small>` : `<small class="dim">${e(t('（オンにすると鍵が作られます）'))}</small>`}</p>
${on && ph.running ? phonePairRow(ui) : ''}
${phoneIconRow(ph)}
<p class="dim phone-guide">${e(t(PHONE_GUIDE)).replaceAll('{cmd}', '<code>tailscale serve</code>')}</p>
</div>
</section>`
}

/**
 * くわしい設定の最後の案内。スマホからも PC と同じことができる（Merge の質問にも答えられる。RPGameMenu は自分で Merge しない）・Tailscale の中だけで見る、を書く。
 */
export const PHONE_GUIDE = 'この PC の中だけ（127.0.0.1）でスマホ用の入口を開きます。スマホからも、きめることへの返事や せってい の変更など、PC でできることを最初からできます（チャットを開くことはできません。Merge の質問にもスマホから答えられます。RPGameMenu が自分で Merge することはありません）。スマホからは、自分の Tailscale（tailnet）の中だけで届く通り道（{cmd}）を通して見ます。Funnel などだれでも届く公開にはしないでください。'
export const PAIR_FAILED = 'ペアリングコードを出せませんでした。スマホで見るが動いているか確かめて、もう一度押してください。'
export const PAIR_EXPIRED = 'ペアリングコードの期限が切れました。使うときは、もう一度出してください。'
export const PAIR_USED = 'スマホがつながったので、ペアリングコードを消しました。'
export const PAIR_WARN = 'このコードは自分のスマホにだけ入れてください。人に見せたり、チャットやメールで送ったりしないでください。'
export const PAIR_LEFT = '残り {sec} 秒'

/**
 * ペアリングコードの行（PC の設定）。
 *   ui.phonePair：{ code, expiresAt, ttl }（出ている）・{ error: true }（出せなかった）・{ expired: true }・{ used: true }・null。
 *   残り秒数は screen.js が1秒ごとに .set-pair-left に書く（ここでは時刻で中身を変えない：8秒ごとの描き直しで行を作り直さない）。
 *   読み上げは .set-pair-live（aria-live="polite"）。出たとき・残り30秒・10秒だけ知らせる（毎秒は読ませない）。
 */
export function phonePairRow(ui = {}) {
  const pp = ui?.phonePair && typeof ui.phonePair === 'object' ? ui.phonePair : null
  const pc = pp && typeof pp.code === 'string' && /^\d{8}$/.test(pp.code) && Number(pp.expiresAt) > Date.now() ? pp : null
  const ttl = pc ? Math.max(1, Math.round(Number(pc.ttl) || 90)) : 0
  const fmt = pc ? pc.code.replace(/^(\d{4})(\d{4})$/, '$1-$2') : ''
  const busy = ui?.phonePairBusy === true
  const state = pc
    ? `<strong class="set-pair-code">${e(fmt)}</strong><span class="set-pair-left" aria-hidden="true"></span><small class="dim">${e(t('スマホの「つなぎ直してください」の画面に、このコードを入れてください（{sec}秒・1回だけ使えます）。', { sec: ttl }))}</small><small class="bad set-pair-warn">${e(t(PAIR_WARN))}</small>`
    : pp?.error === true
      ? `<small class="bad set-pair-err" role="alert">${e(t(PAIR_FAILED))}</small>`
      : pp?.used === true
        ? `<small class="dim set-pair-done" role="status">${e(t(PAIR_USED))}</small>`
        : pp?.expired === true || (pp && pp.code)
          ? `<small class="dim set-pair-done" role="status">${e(t(PAIR_EXPIRED))}</small>`
          : ''
  return `<p class="set set-pair" role="group" aria-label="${e(t('ペアリングコード'))}"><span class="gl">${e(t('ペアリングコード'))}</span><button class="tog" data-act="phonePair"${busy ? ' disabled' : ''}>${e(t('▶ ペアリングコードを出す'))}</button>${state}<span class="sr-only set-pair-live" aria-live="polite" aria-atomic="true"></span></p>`
}

/** 表示する前の注意ポップアップ。チェックを入れるまで「表示する」は押せない。 */
function phoneWarnDialog(warnChecked) {
  return `<div class="modal phone-qr-modal" role="dialog" aria-modal="true" aria-label="${e(t('開く前の注意'))}" data-backdrop="phoneWarnCancel">
<div class="win phone-qr-win">
<header class="wh phone-qr-head"><h3>${e(t('開く前の注意'))}</h3><button class="tog" data-act="phoneWarnCancel" aria-label="${e(t('キャンセル'))}">×</button></header>
<div class="phone-qr-box">
<p class="phone-qr-alert">${e(t(PHONE_SECRET_WARN))}</p>
<p class="phone-qr-alert">${e(t('※ 標準のカメラで読み、次に出る URL と同じアドレスであることを確かめてから開いてください（QR アプリや検索画面の広告・ダウンロード案内は押さないでください）。'))}</p>
<label class="phone-warn-chk"><input id="phoneWarnChk" type="checkbox" data-act="phoneWarnCheck"${warnChecked ? ' checked' : ''}><span>${e(t('理解したうえで自己責任で使用する'))}</span></label>
<p class="acts phone-warn-acts"><button class="act hot phone-warn-go" data-act="phoneWarnGo"${warnChecked ? '' : ' disabled'}>${e(t('表示する'))}</button><button class="act" data-act="phoneWarnCancel">${e(t('キャンセル'))}</button></p>
</div>
</div>
</div>`
}

/** QR と URL のポップアップ。手で入れた *.ts.net 以外のホストなら注意を足す。 */
function phoneQrDialog(shareUrl, manualHost) {
  const svg = qrSvg(shareUrl, { label: t('スマホのカメラで読む QR コード') })
  const nonTsManual = manualHost && !manualHost.toLowerCase().endsWith('.ts.net') && !['127.0.0.1', 'localhost'].includes(manualHost.toLowerCase())
  return `<div class="modal phone-qr-modal" role="dialog" aria-modal="true" aria-label="${e(t('スマホで見る'))}" data-backdrop="phoneReveal">
<div class="win phone-qr-win">
<header class="wh phone-qr-head"><h3>${e(t('スマホで見る'))}</h3><button class="tog" data-act="phoneReveal">${e(t('隠す'))}</button></header>
<div class="phone-qr-box">
${svg ? `<div class="phone-qr">${svg}</div>` : ''}
${svg ? `<p class="phone-qr-alert">${e(t('※ 標準のカメラで読み、下の URL と同じアドレスであることを確かめてから開いてください（QR アプリや検索画面の広告・ダウンロード案内は押さないでください）。'))}</p>` : ''}
${nonTsManual ? `<p class="phone-qr-alert">${e(t('※ Tailscale 以外のホスト（{host}）です。自分の端末だけが届く非公開の経路か確かめてから開いてください。', { host: manualHost }))}</p>` : ''}
<p class="phone-qr-note">${e(t(svg ? 'スマホのカメラで読むと開きます。' : 'この URL をスマホのブラウザで開いてください。'))}${manualHost ? e(t('「くわしい設定」で入れたホスト（{host}）の URL です。', { host: manualHost })) : e(t('スマホにも Tailscale を入れて、同じアカウントでつないでおいてください。'))}<small class="dim">${e(t('（1分たつと隠れます）'))}</small></p>
<p class="set phone-url-row"><input id="phoneUrl" class="phone-url" readonly value="${e(shareUrl)}" aria-label="${e(t('スマホで開く URL'))}"><button class="tog" data-act="phoneCopy">${e(t('URL をコピー'))}</button></p>
</div>
</div>
</div>`
}

/** スマホから届く入口が見つからないときの案内（打つコマンドと、この PC の中だけの URL）。 */
function phoneMissBox(route, localUrl) {
  const key = route?.state === 'funnel' && route.foreground && !route.command ? 'funnelFg' : route?.state
  const help = route && PHONE_ROUTE_HELP[key] ? t(PHONE_ROUTE_HELP[key]) : t('スマホから届く入口がまだ見つかりません。「もう一度さがす」を押してください。')
  // 公開の入口が複数あれば、止める1行もその数だけ出す。
  const cmds = Array.isArray(route?.commands) && route.commands.length ? route.commands : route?.command ? [route.command] : []
  const cmdRows = cmds.map((c, i) => {
    const id = i === 0 ? 'phoneCmd' : `phoneCmd${i + 1}`
    return `<p class="set phone-url-row"><input id="${id}" class="phone-url" readonly value="${e(c)}" aria-label="${e(t('打つコマンド'))}"><button class="tog" data-act="phoneCopyCmd" data-v="${id}">${e(t('コマンドをコピー'))}</button></p>`
  }).join('\n')
  return `<div class="phone-qr-box phone-qr-miss">
<p class="phone-help" role="status">${e(help)}</p>
${cmdRows}
${localUrl ? `<p class="set phone-url-row"><small class="dim">${e(t('この PC の中だけで開く URL：'))}</small><input id="phoneUrl" class="phone-url" readonly value="${e(localUrl)}" aria-label="${e(t('この PC の中だけで開く URL'))}"><button class="tog" data-act="phoneCopy">${e(t('URL をコピー'))}</button></p>` : ''}
</div>`
}

/** 職業を覚えられなかったとき：職業の並びの下に、わけを出す（並びは保存済みの職業にもどっている）。 */
const jobFail = (ui) => (ui?.prefsError?.keys?.includes('job') ? `<p class="bad" role="alert">${e(t('覚えられなかった：{why}', { why: tx(ui.prefsError.msg) }))}</p>` : '')

function pageSettings(st, b, jobs, ui = {}) {
  const p = st.prefs ?? {}
  const look = looks(st)
  const opt = togBtn
  const job = b ? jobs.get(b.id) : null
  const chosen = b?.job ? findJob(b.job) : null
  const prev = b ? stepBot(st.bots, b.id, -1) : null
  const next = b ? stepBot(st.bots, b.id, 1) : null
  // なかまは ◀ ▶ で1人ずつ送るほか、選ぶ箱（#matepick）で全員から選べる。どちらも nav.bot を変えるだけ（screen.js）。
  const mateOpts = b ? list(st.bots).map((x) => `<option value="${e(x.id)}"${x.id === b.id ? ' selected' : ''}>${e(x.name)}</option>`).join('') : ''
  return `<div class="settings">
${langSettings(st)}
<p class="set"><span class="gl">${e(t('色'))}</span>${THEMES.map((th) => opt('theme', th.id, st.theme, t(th.label))).join('')}</p>
<p class="set" role="group" aria-label="${e(t('外枠も色を合わせる'))}"><span class="gl">${e(t('外枠も色を合わせる'))}</span>${opt('matchFrameColor', 'true', Boolean(p.matchFrameColor), 'ON')}${opt('matchFrameColor', 'false', Boolean(p.matchFrameColor), 'OFF')}${p.matchFrameColor && p.frameColorFailed ? `<small class="bad" role="alert">${e(t('外枠の色を変えられなかった'))}</small>` : ''}</p>
<p class="set"><span class="gl">${e(t('右の棚の最初の形'))}</span>${opt('shelf', 'auto', p.shelf, t('じどう'))}${opt('shelf', 'row', p.shelf, t('隊列'))}${opt('shelf', 'map', p.shelf, t('マップ'))}</p>
<p class="set"><span class="gl">${e(t('マップの作業員'))}</span>${opt('workerAlign', 'left', p.workerAlign ?? 'left', t('左寄せ'))}${opt('workerAlign', 'center', p.workerAlign ?? 'left', t('中央'))}</p>
<p class="set"><span class="gl">${e(t('作業員の許可待ち'))}</span>${opt('workerWait', 'split', p.workerWait ?? 'split', t('分ける'))}${opt('workerWait', 'merge', p.workerWait ?? 'split', t('まとめる'))}</p>
<p class="set"><span class="gl">${e(t('話しかける前に聞く'))}</span>${opt('askTalk', 'true', p.askTalk, t('聞く'))}${opt('askTalk', 'false', p.askTalk, t('聞かない'))}</p>
<p class="set"><span class="gl">${e(t('文字'))}</span>${opt('plainFont', 'false', p.plainFont, t('ドット風'))}${opt('plainFont', 'true', p.plainFont, t('ふつうの文字'))}</p>
${artSettings(st, look, ui)}
<p class="set"><span class="gl">${e(t('MP の上限'))}</span><input id="mpmax" inputmode="numeric" value="${e(p.mpMax ?? 400000)}" aria-label="${e(t('MP の上限'))}"><button class="tog" data-act="mpMax">${e(t('きめる'))}</button><small class="dim">${e(t('（最初は40万）'))}</small></p>
${b ? `<p class="set"><span class="gl">${e(t('職業'))}</span><span class="mate-pick"><button class="tog" data-act="mate" data-bot="${e(prev.id)}" aria-label="${e(t('前のなかま'))}">◀</button><label class="mate-l" for="matepick">${e(t('なかま：'))}</label><select id="matepick" data-act="matePick" title="${e(b.name)}">${mateOpts}</select><button class="tog" data-act="mate" data-bot="${e(next.id)}" aria-label="${e(t('次のなかま'))}">▶</button></span></p>
<div class="jobs"><button class="job" data-act="job" data-bot="${e(b.id)}" data-v="" aria-pressed="${!chosen}">${e(t('おまかせ'))}${!chosen && job ? e(t('（{a}）', { a: t(job.name) })) : ''}</button>${JOBS.map(
    (j) => {
      const p = bigBg(j, 'listening', look)
      return `<button class="job" data-act="job" data-bot="${e(b.id)}" data-v="${e(j.file)}" aria-pressed="${chosen?.file === j.file}"><span class="zu-chara${p.cls}" data-bg="${e(p.bg)}"></span>${e(t(j.name))}</button>`
    }
  ).join('')}</div>${jobFail(ui)}` : ''}
${ui?.onPhone ? `<p class="dim phone-set-note">${e(t(PHONE_SET_PC_ONLY))}</p>` : `${phoneSettings(ui)}
<p class="dim">${e(t('ここで変えられるのは見た目とスマホ閲覧用の設定だけ。ボットの動きや指示は変えない。'))}</p>`}</div>`
}

/**
 * 画面の言葉。選んだ言葉は人ごとの覚え（prefs.lang）に置き、ボットへ送る答えの文も同じ言葉になる。
 * まだ選んでいないときは、裏方が決めた言葉（Orca か OS の言葉）を選んだ形で出す。言葉の名前はその言葉自身で書く（訳さない）。
 * 9つの言葉になったので、ボタンの並びをやめて選ぶ箱（select #langpick）にする。選んだら screen.js の change で覚える。
 */
export function langSettings(st) {
  const cur = langOfState(st)
  const o = (l) => `<option value="${e(l.id)}" lang="${e(l.id)}"${cur === l.id ? ' selected' : ''}>${e(l.label)}</option>`
  return `<p class="set lang-set"><label class="gl" for="langpick">${e(t('言葉'))}</label><select id="langpick" data-act="langPick" aria-label="${e(t('言葉'))} / Language">${LANGS.map(o).join('')}</select><small class="dim">${e(t('（ボットへ送る答えの文もこの言葉になる）'))}</small></p>`
}

/** 大きい画面の左の窓（ページ）。 */
export function page(st, nav, ui) {
  useLang(st)
  const jobs = jobsOf(st)
  const b = pickBot(nav, st?.bots)
  switch (nav?.page) {
    case 'map':
      // スマホには右の棚が無いので、地図の形・❗だけ・入れかえを地図の上に出す（PC の右の棚と同じ覚えを変える）。
      return `${ui?.onPhone ? phoneMapTools(st, ui) : ''}${mapView(list(st?.bots), jobs, st?.prefs ?? {}, st, ui)}`
    case 'row': {
      const bots = list(st?.bots)
      return bots.length
        ? `<div class="rows">${bots.map((x) => rowOne(x, jobs, st?.prefs ?? {}, looks(st))).join('')}</div>`
        : `<p class="dim">${e(t(st?.pending ? '読んでいる…' : st?.error ? 'Orca を読めない' : 'ボットがいない'))}</p>`
    }
    case 'status':
      return pageStatus(st, b, jobs)
    case 'quest':
      return pageQuest(st, b)
    case 'zu':
      return pageZu(st, jobs, ui, nav)
    case 'decide':
      return pageDecide(st, nav, ui)
    case 'log':
      return pageLog(st, b, ui)
    case 'settings':
      return pageSettings(st, b, jobs, ui)
    default:
      return pageAll(st, jobs)
  }
}

/**
 * 大きい画面の右の列（メニュー・なかま・数）。たためる。
 * なかまは全員を 返事待ち → 動いている → 静か の順に並べ、小窓の中だけ縦にスクロールする。
 */
export function side(st, nav, closed) {
  useLang(st)
  if (closed) return `<aside class="side closed"><button class="tog" data-act="column" aria-label="${e(t('右の列を出す'))}">${e(t('◀ 出す'))}</button></aside>`
  const m = sideMates(st?.bots, Infinity)
  const jobs = jobsOf(st)
  const c = st?.counts ?? {}
  return `<aside class="side">${menuWin(st, nav, 'side')}<section class="win mates" aria-label="${e(t('なかま'))}"><p class="wt">${e(t('なかま'))} <small class="dim">${e(t('{n}体', { n: m.shown.length }))}</small></p><div class="mates-list" tabindex="0" aria-label="${e(t('なかまの一覧（スクロールできる）'))}">${m.shown
    .map((b) => {
      const w = Number(b.waiting) || 0
      return withJumps(b, st, `<button class="mi${nav?.bot === b.id ? ' on' : ''}" data-act="status" data-bot="${e(b.id)}"${fullTitle(b)} aria-label="${e(b.name)}${w ? e(t('（返事待ち {n}件）', { n: w })) : ''}">${nav?.bot === b.id ? '▶' : ''}${chara(b, jobs, 'xs', looks(st))}<span class="nm-s">${shortWithFull(b)}</span>${w ? `<b class="call">❗${w}</b>` : ''}</button>`, ' j-mate')
    })
    .join('')}</div></section>
<section class="win nums" aria-label="${e(t('数'))}"><p>❗ ${e(waitingText(c.waiting))}</p>${st?.prefs?.workerWait !== 'merge' && soloWaitingOf(st).length > 0 ? `<p class="call-text">⚠ ${e(t('許可待ち {n}', { n: soloWaitingOf(st).length }))}</p>` : ''}<p>⚔ ${e(t('動いている {n}', { n: c.working ?? 0 }))}</p><p class="dim">🕘 ${e(clock(st?.at ?? Date.now()))}</p><button class="tog" data-act="column">${e(t('たたむ ▶'))}</button></section></aside>`
}

/** いつの結果かの一行（字は13）。出すものがなければ空。 */
export function staleBar(st) {
  const line = staleLine(st)
  return line ? `<p class="stale" role="status">🕒 ${e(line)}</p>` : ''
}

/**
 * 「✓ ○○に『…』と送った」：送り先の名前と答えを持っていれば、形だけを訳して名前と答えはそのまま入れる。
 * 持っていなければ（前の版の裏方など）、届いた文を tx で（名前と答えは訳さない）。
 */
export function doneText(done) {
  return typeof done?.to === 'string' && typeof done?.a === 'string' ? sentLine(done.to, done.a) : tx(done?.line ?? '')
}

/** 下の場所の窓。 */
export function place(st, nav, note = "") {
  useLang(st)
  const b = pickBot(nav, st?.bots)
  const who = ['status', 'quest', 'log'].includes(nav?.page) && b ? t(' ＞ {a}', { a: b.name }) : ''
  const hint = { all: 'なかまを押すと、その子のステータスが出る。', status: '「部隊を見る」でクエストボードへ。❗があれば返事ができる。', decide: '選ぶか、ことばを書いて送る。送る前の確かめは出ない。', log: '読むだけ。話すときは「話しかける」。', zu: 'なかまを押すとステータスへ。' }[nav?.page] ?? ''
  return `<footer class="win place">${staleBar(st)}<span>📍 ${e(pageLabel(nav?.page))}${e(who)}</span><span class="${note ? "note" : "dim"}">${e(note ? tx(note) : hint ? t(hint) : '')}</span></footer>`
}

/** 「○○に話しかけますか？ ▶はい いいえ」（1回だけ聞く）。 */
/**
 * 話しかけたあとの右の棚：Orca はボットの画面に切り替えると、右の棚に「そのボットの画面で最後に見たタブ」を出し、
 * まだ無ければ先頭の「ホーム」を出す（Orca の決まり。プラグインからタブは選べない）。覚えはボットごとで、Orca を立て直すと消える。
 */
export const TALK_SHELF_HINT = '右の棚が「ホーム」に替わったら、右上の RPG のタブを1回押してね。Orca はなかまごとに覚えるので、次からは RPG のまま（Orca を立て直すと忘れる）。'
export function askTalk(name) {
  return `<div class="modal" role="dialog" aria-modal="true" aria-label="${e(t('話しかけますか'))}"><div class="win"><p>${e(t('{name}に話しかけますか？', { name }))}</p><p class="dim">${e(t('真ん中が Orca のチャットに切り替わる。'))}</p><p class="dim">${e(t(TALK_SHELF_HINT))}</p><p class="acts"><button class="act hot" data-act="talk-yes">${e(t('▶ はい'))}</button><button class="act" data-act="talk-no">${e(t('いいえ'))}</button></p></div></div>`
}

export { sentLine }
