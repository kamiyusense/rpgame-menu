// Orca の中の2画面（右の棚のパネル・真ん中の大きい画面）に渡す「パーティの様子」を作る所。
// ここは読むだけ。書く操作のコマンドは持たない（答えを送るのは src/desk.js だけ）。
// 材料：全体図（src/zu.js の buildZu）・きめることのカード（src/desk.js の view）・終えたクエストの数・ボットのアイコン。
// 手本：Regia（MIT, cryptosecco）の「大きい画面は専用の小さいフォルダの1ファイルを custom editor で開く」考え方
//   （src/fonti.ts の cartellaLavagna・FILE_LAVAGNA・argomentiCartella、src/worker.ts の postoLavagna・apriLavagna）、
//   ボットのアイコンを家のフォルダ（~/.orca/bots/<名前>/avatar.png）から読む考え方（leggiFoto）。

import { posix, win32 } from 'node:path'
import { BOT_ID } from './orca.js'
import { userDataDir } from './mpbook.js'
import { short } from './zu.js'
import { compareText, langOf } from '../public/i18n/index.js'

const str = (x) => (typeof x === 'string' ? x : x === null || x === undefined ? '' : String(x))
const list = (x) => (Array.isArray(x) ? x : [])
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)

/** 仕事の場所の名前。空と「Bots」は捨て、道は最後の名前だけ。画面側の party-office.js と同じ決め方（裏方は public を読まない）。 */
function repoLabel(raw) {
  const s = str(raw).trim().replace(/\\/g, '/')
  if (!s || s === 'Bots') return ''
  const name = s.split('/').filter(Boolean).at(-1) ?? ''
  if (/^[A-Za-z]:$/.test(name)) return ''
  return name.slice(0, 80)
}
function modeLabel(values) {
  const counts = new Map()
  for (const v of values) {
    if (!v) continue
    counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  let best = ''
  let n = 0
  for (const [k, c] of counts) {
    if (c > n || (c === n && k.localeCompare(best, 'ja') < 0)) {
      best = k
      n = c
    }
  }
  return best
}

// ---------- 読むコマンド（決まった形だけ） ----------

/** 終えたクエスト（Item が済み）の数を読む。100 件まで（それより多ければ「100+」）。 */
export const DONE_LIMIT = 100
/** 会話ログの行の数（最後の数行）。 */
export const LOG_LIMIT = 12
const CHAT_ID = /^[A-Za-z0-9_:-]{1,120}$/

/** 読むコマンドの引数。id の形に合わなければ投げる。最後に --json。 */
export function partyArgs(name, value) {
  if (name === 'done') {
    if (!(typeof value === 'string' && BOT_ID.test(value))) throw new Error('invalid bot id for done')
    return ['bot', 'item', 'list', '--bot', value, '--status', 'done', '--limit', String(DONE_LIMIT), '--json']
  }
  if (name === 'log') {
    if (!(typeof value === 'string' && CHAT_ID.test(value))) throw new Error('invalid chat id for log')
    const id = value.replace(/^chat:/, '').replace(/^orca_session_id:/, '')
    return ['agent', 'read', `orca_session_id:${id}`, '--limit', String(LOG_LIMIT), '--json']
  }
  if (name === 'agents') return ['agent', 'list', '--json']
  throw new Error(`unknown read command: ${String(name)}`)
}

/** 本物のチャットを開く（Orca の画面を切り替えるだけ。中身は変えない）。`bot chats open` に渡す引数。 */
export function chatOpenArgs(chatId, botId) {
  if (!(typeof chatId === 'string' && CHAT_ID.test(chatId))) throw new Error('invalid chat id')
  if (!(typeof botId === 'string' && BOT_ID.test(botId))) throw new Error('invalid bot id')
  return ['bot', 'chats', 'open', chatId, '--bot', botId, '--focus', '--json']
}

const TERMINAL_ID = /^[A-Za-z0-9_:-]{1,120}$/
/** 作業員の端末タブを開く（見るだけ。中身は変えない・許可は送らない）。`terminal switch` に渡す引数。 */
export function terminalSwitchArgs(terminal) {
  if (!(typeof terminal === 'string' && TERMINAL_ID.test(terminal))) throw new Error('invalid terminal handle')
  return ['terminal', 'switch', '--terminal', terminal, '--json']
}

// ---------- 会話ログ ----------

/**
 * `agent read --json` の返事から、せりふの行だけ（だれ・文）。道具の呼び出しは「（道具を使った）」1行にまとめる。
 * 文は1行あたり 400 文字まで、制御文字はけす。
 */
export function logLines(result, n = LOG_LIMIT) {
  const out = []
  for (const e of list(result?.entries)) {
    if (!isObject(e)) continue
    if (e.kind === 'message' && (e.role === 'assistant' || e.role === 'user')) {
      const text = short(e.text, 400)
      if (text) out.push({ who: e.role === 'user' ? 'you' : 'bot', text })
    } else if (e.kind === 'tool') {
      if (out.at(-1)?.who !== 'tool') out.push({ who: 'tool', text: '（道具を使った）' })
    }
  }
  const state = typeof result?.state === 'string' ? result.state : typeof result?.turn?.state === 'string' ? result.turn.state : null
  return { lines: out.slice(-n), state: state === 'working' ? 'working' : null }
}

// ---------- 終えたクエストの数（LV） ----------

/** `bot item list --status done` の返事から数。読めなければ null。100 件で止まっていれば「100+」の印をつける。 */
export function doneCount(result) {
  if (!isObject(result)) return null
  const n = list(result.items).length
  return { n, more: n >= DONE_LIMIT }
}

/**
 * 終えたクエストの数を、ボット1体ずつ少しずつ読む係（一度にたくさん叩かない）。
 * next(ids)：まだ読んでいない・いちばん古いボットを1体だけ読む。
 */
export function createDoneReader(run, { now = () => Date.now(), maxAgeMs = 5 * 60_000 } = {}) {
  const got = new Map()
  return {
    get: (id) => got.get(str(id).toLowerCase())?.v ?? null,
    async next(ids) {
      const want = ids.map((i) => str(i).toLowerCase()).filter((i) => BOT_ID.test(i))
      const pick = want.filter((i) => !got.has(i))[0] ?? want.filter((i) => now() - got.get(i).at >= maxAgeMs).sort((a, b) => got.get(a).at - got.get(b).at)[0]
      if (!pick) return false
      try {
        const data = JSON.parse(await run(partyArgs('done', pick)))
        got.set(pick, { at: now(), v: data?.ok ? doneCount(data.result) : got.get(pick)?.v ?? null })
      } catch {
        got.set(pick, { at: now(), v: got.get(pick)?.v ?? null })
      }
      return true
    }
  }
}

// ---------- 人ごとの覚え（storage:own。どの作業机でも同じ） ----------

export const SHELF_MODES = Object.freeze(['auto', 'row', 'map'])
/** 地図の4つの形。public/party-map.js の MAP_FORMS と同じ id。最初は A・横。 */
export const MAP_FORMS = Object.freeze(['a-yoko', 'a-aida', 'b-yoko', 'b-aida'])
/** 地図の作業員の段のそろえ方（左寄せ＝今／中央）。最初は左寄せ。 */
export const WORKER_ALIGNS = Object.freeze(['left', 'center'])
/** ボットなし作業員の許可待ちの扱い（分ける＝Regia 風・最初／まとめる＝きめること に一緒に並べる）。 */
export const WORKER_WAIT_MODES = Object.freeze(['split', 'merge'])
/**
 * 小さい絵（地図・全体図・行）の切り替えは「ためし／立ち絵」の2択。最初は「ためし」。前の「いま」は「ためし」にする。
 * 大きい絵（ぜんいん・ステータス）はいつもカード（切り替えはない。前に覚えた bigArt は読み捨てる）。
 */
export const SMALL_ARTS = Object.freeze(['try', 'stand'])
/** 「あなた」の名前の上限（字の数）。空なら「あなた」。 */
export const YOU_NAME_MAX = 12
/** 地図の並び（入れ替えた順）の覚えは、ボット200体まで。 */
export const MAP_ORDER_MAX = 200
export const MP_DEFAULT = 400_000
export const MP_MIN = 10_000
export const MP_MAX = 2_000_000
/** じどうの境目：この数より多いと地図。 */
export const AUTO_MAP_OVER = 9

/** 覚えの形をそろえる（知らない値は最初の値）。jobs は { ボット id: 職業の呼び名 }（形だけ見る。職業の表は画面の側）。 */
export function prefsOf(x) {
  const p = isObject(x) ? x : {}
  const mp = Number(p.mpMax)
  const jobs = {}
  if (isObject(p.jobs)) {
    for (const [k, v] of Object.entries(p.jobs).slice(0, 200)) if (BOT_ID.test(k) && typeof v === 'string' && /^[a-z]{2,20}$/.test(v)) jobs[k.toLowerCase()] = v
  }
  return {
    shelf: SHELF_MODES.includes(p.shelf) ? p.shelf : 'auto',
    column: p.column === 'closed' ? 'closed' : 'open',
    askTalk: p.askTalk !== false,
    plainFont: p.plainFont === true,
    matchFrameColor: p.matchFrameColor === true,
    onlyWaiting: p.onlyWaiting === true,
    mpMax: Number.isFinite(mp) ? Math.min(MP_MAX, Math.max(MP_MIN, Math.round(mp))) : MP_DEFAULT,
    // 「次回から確認を省略」：true なら、きめることで選択肢を押しただけで送る。false に戻せば元どおり（値1つ）。
    quickSend: p.quickSend === true,
    // 答えの送り先（Regia の「選んだ答えの送り先」と同じ）：null なら、その Item の持ち主（ふだん）。
    // 選んだら { id（ボットの id・小文字）, name（選んだときの名前。いなくなったときに出す） }。選ぶだけでは何も送らない。
    sendTo: sendToOf(p.sendTo),
    // 地図の形と、入れ替えた並び（ボットの id の列。並びは人ごとに覚える）。
    mapForm: MAP_FORMS.includes(p.mapForm) ? p.mapForm : MAP_FORMS[0],
    mapOrder: mapOrderOf(p.mapOrder),
    // 地図の作業員の段のそろえ方（左寄せ／中央）。
    workerAlign: WORKER_ALIGNS.includes(p.workerAlign) ? p.workerAlign : 'left',
    // 作業員の許可待ちの扱い（分ける／まとめる）。最初は「分ける」。
    workerWait: WORKER_WAIT_MODES.includes(p.workerWait) ? p.workerWait : 'split',
    // 小さい絵の切り替え（見本の絵がない PC・職業では、画面の側で今の絵を出す）。
    smallArt: SMALL_ARTS.includes(p.smallArt) ? p.smallArt : 'try',
    // 「あなた」の駒の名前（'' なら「あなた」）と見た目（職業の呼び名。'' なら今の「あなた」の絵）。名前は Orca の外へ送らない。
    youName: youNameOf(p.youName),
    youLook: typeof p.youLook === 'string' && /^[a-z]{2,20}$/.test(p.youLook) ? p.youLook : '',
    // 画面の言葉（'ja'・'en'・'zh-CN'・'zh-TW'）。'' はまだ選んでいない（Orca か OS の言葉に合わせる）。ボットへ送る答えの文も同じ言葉。
    lang: langOf(p.lang),
    jobs
  }
}

/** 「あなた」の名前の形をそろえる：改行などの見えない字を消し、前後の空白を消して、YOU_NAME_MAX 字まで（字は文字の数で数える）。 */
export function youNameOf(x) {
  if (typeof x !== 'string') return ''
  const t = x.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, '').trim()
  return [...t].slice(0, YOU_NAME_MAX).join('').trim()
}

/** 地図の並びの覚えの形をそろえる：ボットの id（小文字）の列。同じ id は1回、形の違うものは捨てる。 */
export function mapOrderOf(x) {
  const out = []
  for (const v of Array.isArray(x) ? x.slice(0, MAP_ORDER_MAX * 2) : []) {
    const id = str(v).toLowerCase()
    if (BOT_ID.test(id) && !out.includes(id)) out.push(id)
  }
  return out.slice(0, MAP_ORDER_MAX)
}

/** 答えの送り先の覚えの形をそろえる。ボットの id（UUID）でなければ null（持ち主へ）。 */
export function sendToOf(x) {
  if (!isObject(x) || !BOT_ID.test(str(x.id))) return null
  return { id: str(x.id).toLowerCase(), name: short(str(x.name), 80) }
}

/** 画面から来た「覚えを変える」頼みを、前の覚えに重ねる。知らない鍵は捨てる。jobs は1体ずつ（job: '' でおまかせに戻す）。 */
export function mergePrefs(prev, change) {
  const p = prefsOf(prev)
  if (!isObject(change)) return p
  const next = { ...p, jobs: { ...p.jobs } }
  for (const k of ['shelf', 'column', 'askTalk', 'plainFont', 'matchFrameColor', 'onlyWaiting', 'mpMax', 'quickSend', 'sendTo', 'mapForm', 'mapOrder', 'workerAlign', 'workerWait', 'smallArt', 'youName', 'youLook', 'lang']) if (k in change) next[k] = change[k]
  if (isObject(change.job) && BOT_ID.test(str(change.job.bot))) {
    const id = str(change.job.bot).toLowerCase()
    if (typeof change.job.file === 'string' && /^[a-z]{2,20}$/.test(change.job.file)) next.jobs[id] = change.job.file
    else delete next.jobs[id]
  }
  return prefsOf(next)
}

// ---------- 2つの画面でそろえる「いま見ているもの」 ----------

export const PAGES = Object.freeze(['all', 'status', 'quest', 'zu', 'decide', 'log', 'settings'])
/** ページ・えらんだ仲間・えらんだ質問。talking は「本物のチャットで話し中」のボット（右の棚に「話し中」を出す）。 */
/** 「✓ 送った」で止まっている印（2つの画面で共有）。{ key, qv, bot, line } か null。 */
function doneOf(d) {
  if (!isObject(d) || typeof d.key !== 'string' || !d.key || d.key.length > 300) return null
  const done = { key: d.key, qv: str(d.qv).slice(0, 100), bot: BOT_ID.test(str(d.bot)) ? str(d.bot).toLowerCase() : null, line: str(d.line).slice(0, 200) }
  // 送り先の名前と答えをそのまま持つ（画面は「✓ …と送った」の形だけを訳し、名前と答えは訳さない）。
  if (typeof d.to === 'string' && typeof d.a === 'string') Object.assign(done, { to: d.to.slice(0, 200), a: d.a.slice(0, 200) })
  return done
}

/** 送ったあとの文：「✓ ○○に『…』と送った」（長い答えは切る）。public/party-core.js の sentLine と同じ。 */
export function sentLine(botName, answer) {
  const a = [...str(answer).replace(/\s+/g, ' ').trim()]
  return `✓ ${str(botName)}に『${a.length > 24 ? a.slice(0, 23).join('') + '…' : a.join('')}』と送った`
}

/**
 * 質問の並び：全ボットを通して古い順。
 * 古さは Orca の出来事の番号（seq）→ Item の日時（created）→ 来た順。数がないものは後ろ。
 */
export function oldestFirst(cards) {
  const big = Number.POSITIVE_INFINITY
  const num = (x) => (Number.isFinite(x) ? x : big)
  return list(cards)
    .map((c, i) => ({ c, i }))
    .sort((a, b) => num(a.c.seq) - num(b.c.seq) || num(a.c.created) - num(b.c.created) || a.i - b.i)
    .map((x) => x.c)
}

/**
 * いま出す質問を1つに決める（2つの画面で共通）。
 * 止まっている（done）間は変えない。nav.q がいまの質問にあればそのまま。なければいちばん古い質問。
 */
export function syncQ(nav, questions) {
  if (nav.done) return nav
  const qs = list(questions)
  if (nav.q && qs.some((q) => q.key === nav.q)) return nav
  const q = qs[0]?.key ?? null
  return q === nav.q ? nav : { ...nav, q }
}

export function navOf(x) {
  const n = isObject(x) ? x : {}
  return {
    page: PAGES.includes(n.page) ? n.page : 'all',
    bot: typeof n.bot === 'string' && BOT_ID.test(n.bot) ? n.bot.toLowerCase() : null,
    q: typeof n.q === 'string' && n.q.length <= 300 ? n.q : null,
    talking: typeof n.talking === 'string' && BOT_ID.test(n.talking) ? n.talking.toLowerCase() : null,
    done: doneOf(n.done),
    zuRoom: n.page === 'zu' && n.zuRoom === 'tsumesho' ? 'tsumesho' : null,
    // 詰所を開いた回数。質問の更新（seq）では増えない。
    lodgeOpen: Number.isInteger(n.lodgeOpen) && n.lodgeOpen >= 0 ? n.lodgeOpen : 0,
    seq: Number.isInteger(n.seq) ? n.seq : 0
  }
}

// ---------- クエストボードの列 ----------

export const QUEST_COLUMNS = Object.freeze([
  { id: 'doing', label: '実装中' },
  { id: 'checking', label: '検証中' },
  { id: 'review', label: 'レビュー中' },
  { id: 'ready', label: '準備完了' }
])
/**
 * 作業員1人の列（Orchestrator 風）：
 *   PR がマージ済み、または作業員が済み → 準備完了。
 *   PR が開いていて確かめ（checks）が通った → レビュー中。開いていて確かめ中・しくじり → 検証中。
 *   PR がない → 実装中。
 */
export function questColumn(w) {
  const pr = isObject(w?.pr) ? w.pr : null
  const prState = str(pr?.state).toLowerCase()
  if (prState === 'merged' || w?.state === 'done') return 'ready'
  if (pr && prState !== 'closed') return pr.line === 'done' ? 'review' : 'checking'
  return 'doing'
}

// ---------- パーティの様子（2つの画面が同じものを読む） ----------

/** 短い名前（4〜5文字）：記号をのぞいて頭から5文字。 */
export function shortName(name) {
  const t = str(name).replace(/[\s\p{Extended_Pictographic}️]/gu, '')
  const a = [...t]
  return a.length <= 5 ? t : a.slice(0, 5).join('')
}

const STATE_ORDER = { waiting: 0, working: 1, listening: 2, paused: 3 }

/**
 * 数の小窓の数。いつも今のボットの一覧と質問（＋ボットなしの作業員）から数える（前の様子を重ねたあとも数え直す）。
 *   waiting：workerWait === 'merge' なら質問の件数＋ボットなしの許可待ち作業員の数、'split'（既定）なら質問の件数だけ。
 *   working：動いているボットの数＋動いている作業員の数（ボットなし含む）。
 */
export function countsOf(bots, questions, soloWorkers = [], workerWait = 'split') {
  const bs = list(bots)
  const sw = list(soloWorkers)
  const soloWaiting = sw.filter((w) => w?.state === 'waiting').length
  const soloWorking = sw.filter((w) => w?.state === 'working').length
  return {
    waiting: list(questions).length + (workerWait === 'merge' ? soloWaiting : 0),
    working: bs.filter((b) => b?.state === 'working').length + bs.reduce((n, b) => n + list(b?.workers).filter((w) => w?.state === 'working').length, 0) + soloWorking,
    bots: bs.length,
    waitingBots: bs.filter((b) => b?.waiting).length
  }
}

/**
 * 全体図（zu）とカード（deck）から、パーティの様子を作る。
 *   - 返事待ちの数は「質問の件数」（送っていないカードの数）でそろえる。
 *   - HP（使用量）はここでは null。裏方が src/usage.js の withHp で、orca account list の数から付ける。
 *     MP（会話の長さ）は読めないので null（画面は「？」）。
 *   - LV＝終えたクエストの数（読めていなければ null）。
 * extra.done(id)：終えたクエストの数 { n, more } か null。extra.jobs：{ ボット id: 職業 }。
 */
export function buildParty(zu, deck, { done = () => null, jobs = {}, icons = new Set(), now = Date.now(), workerWait = 'split', lang = 'ja' } = {}) {
  const cards = oldestFirst(list(deck?.cards).filter((c) => isObject(c) && !c.sent))
  const byBot = new Map()
  for (const c of cards) {
    const id = str(c.bot?.id).toLowerCase()
    if (!byBot.has(id)) byBot.set(id, [])
    byBot.get(id).push(c)
  }
  let zuBots = [...(isObject(zu?.lead) ? [{ ...zu.lead, lead: true }] : []), ...list(zu?.bots)]
  // 全体図をまだ読み終わっていないときは、答えのカードを読んだときのボットの一覧（名前だけ）で先に出す。
  if (!zuBots.length) zuBots = list(deck?.bots).map((b) => ({ id: b?.id, name: b?.name, state: 'listening', label: '' }))
  const bots = zuBots.filter((b) => isObject(b) && BOT_ID.test(str(b.id))).map((b) => {
    const id = str(b.id).toLowerCase()
    const qs = byBot.get(id) ?? []
    const state = qs.length ? 'waiting' : b.state === 'waiting' ? 'listening' : str(b.state) || 'listening'
    const workers = list(b.workers).map((w) => {
      const repo = repoLabel(w.repo)
      const row = {
        key: str(w.key),
        kind: str(w.kind),
        name: short(w.name, 60),
        full: short(w.full || w.name, Infinity),
        state: str(w.state),
        label: str(w.label),
        column: questColumn(w),
        pr: isObject(w.pr) ? { number: w.pr.number, state: str(w.pr.state), line: str(w.pr.line) } : null
      }
      if (Number.isInteger(w.no)) row.no = w.no
      if (repo) row.repo = repo
      if (typeof w.terminal === 'string' && w.terminal) row.terminal = w.terminal
      if (typeof w.worktreeId === 'string' && w.worktreeId) row.worktreeId = w.worktreeId
      return row
    })
    const project = modeLabel(workers.map((w) => w.repo))
    const d = done(id)
    const first = qs[0]
    return {
      id,
      name: str(b.fullName ?? b.name),
      short: shortName(b.fullName ?? b.name),
      lead: Boolean(b.lead),
      job: str(jobs[id] ?? b.job ?? ''),
      // 覚え（prefs.jobs）で選んでいないときの職業。画面は覚えが届いたらすぐ、これと覚えから職業を決め直す（見回りを待たない）。
      jobBase: str(b.job ?? ''),
      agent: str(b.agent),
      state,
      label: qs.length ? '返事待ち' : str(b.label),
      waiting: qs.length,
      ask: first ? short(first.question || first.title, 80) : '',
      line: qs.length ? short(first.question || first.title, 80) : b.chat?.said ? short(b.chat.said, 80) : '',
      chat: b.chat?.id ?? null,
      icon: icons.has(id),
      lv: d ? d.n : null,
      lvMore: Boolean(d?.more),
      hp: null,
      mp: null,
      open: Number(b.open) || 0,
      workers,
      idle: Number(b.idleDesks) || 0,
      ...(project ? { project } : {})
    }
  })
  bots.sort((x, y) => Number(y.lead) - Number(x.lead) || STATE_ORDER[x.state] - STATE_ORDER[y.state] || compareText(x.name, y.name, lang))
  const questions = cards.map((c) => ({
    key: c.key,
    v: c.v,
    qv: c.qv,
    bot: str(c.bot?.id).toLowerCase(),
    botName: str(c.bot?.name),
    item: c.item,
    title: str(c.title),
    context: str(c.context),
    question: str(c.question),
    options: list(c.options).map((o) => ({ label: str(o.label), detail: str(o.detail) })),
    recommended: Number.isInteger(c.recommended) ? c.recommended : null,
    qIndex: c.qIndex,
    qCount: c.qCount,
    seq: Number.isFinite(c.seq) ? c.seq : null,
    created: Number.isFinite(c.created) ? c.created : null
  }))
  const sentCards = list(deck?.cards).filter((c) => isObject(c) && c.sent).map((c) => ({ key: c.key, state: str(c.sent.state) }))
  const soloLabel = (w) => str(w.label) || (w.state === 'waiting' ? '許可待ち' : w.state === 'working' ? '作業中' : w.state === 'done' ? '済み' : w.state === 'error' ? 'しくじり' : '静か')
  const soloWorkers = list(zu?.soloWorkers)
    .filter(isObject)
    .map((w) => ({
      key: str(w.key),
      kind: str(w.kind),
      name: short(w.name || w.desk, 60),
      full: short(w.full || w.name || w.desk, Infinity),
      short: shortName(w.name || w.desk),
      desk: short(w.desk || w.name, 60),
      worktreeId: str(w.worktreeId),
      terminal: typeof w.terminal === 'string' && w.terminal ? w.terminal : null,
      state: str(w.state),
      label: soloLabel(w),
      message: short(w.message, 140),
      since: Number.isFinite(w.since) ? w.since : null,
      hp: null
    }))
  return {
    at: now,
    readAt: zu?.readAt ?? null,
    error: zu?.error ?? deck?.error ?? null,
    recordError: deck?.recordError ?? null,
    counts: countsOf(bots, questions, soloWorkers, workerWait),
    // 地図の上の「あなた → みんなのキュー」に出す数。全体図をまだ読めていなければ null（数を作らない）。
    queue: isObject(zu?.queue) ? { open: Number(zu.queue.open) || 0, found: zu.queue.found !== false } : null,
    bots,
    soloWorkers,
    questions,
    sent: sentCards
  }
}

// ---------- 前に読めた結果（storage:own の 'last'） ----------
// 裏方は Orca を何度も読む（1回 0.7〜1.3 秒）。立ち上がったばかりで読み終わる前でも、前に読めた結果を先に出す。
// 置くのは画面に出すものだけ（秘密や本文は増やさない。会話の id・アイコンの有無は置かない）。作り話は出さない。

const CACHE_BOT = ['id', 'name', 'short', 'lead', 'job', 'agent', 'state', 'label', 'waiting', 'ask', 'line', 'lv', 'lvMore', 'open', 'idle', 'project']
const CACHE_WORKER = ['key', 'kind', 'name', 'full', 'no', 'state', 'label', 'column', 'repo', 'terminal', 'worktreeId']
const CACHE_SOLO = ['key', 'kind', 'name', 'full', 'desk', 'state', 'label', 'terminal', 'worktreeId', 'since']
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]))

/** 置く形：{ v: 1, at（読んだ時刻）, bots, soloWorkers, questions, counts }。読み取りに成功して0件でも空の一覧を置く。時刻が無ければ置かない。ボットが0体で単独作業員だけでも置く。 */
export function partyCache(out, at) {
  const bots = list(out?.bots)
  const soloWorkers = list(out?.soloWorkers)
  if (!Number.isFinite(at)) return null
  return {
    v: 1,
    at,
    bots: bots.map((b) => ({ ...pick(b, CACHE_BOT), workers: list(b.workers).map((w) => ({ ...pick(w, CACHE_WORKER), pr: isObject(w.pr) ? pick(w.pr, ['number', 'state', 'line']) : null })) })),
    soloWorkers: soloWorkers.map((w) => pick(w, CACHE_SOLO)),
    questions: list(out.questions).map((q) => pick(q, ['key', 'v', 'qv', 'bot', 'botName', 'item', 'title', 'context', 'question', 'options', 'recommended', 'qIndex', 'qCount', 'seq', 'created'])),
    counts: isObject(out.counts) ? out.counts : {}
  }
}

/** 読んだ形が置いたものとして正しいか（形が違えば使わない）。 */
export function cacheOk(c) {
  return isObject(c) && c.v === 1 && Number.isFinite(c.at) && Array.isArray(c.bots) && c.bots.every((b) => isObject(b) && BOT_ID.test(str(b.id))) && Array.isArray(c.questions) && (c.soloWorkers === undefined || Array.isArray(c.soloWorkers))
}

/**
 * まだ何も読めていないとき：置いてあった結果をそのまま出す（質問も前のもの。送るのは読み終わってから）。
 * error：今の読み取りのエラー（読めなかったことを隠さない）。
 */
export function fromCache(c, now = Date.now(), error = null) {
  return {
    at: now,
    readAt: c.at,
    error: error ?? null,
    recordError: null,
    counts: c.counts ?? {},
    bots: c.bots.map((b) => ({ ...b, chat: null, icon: false, hp: null, mp: null, workers: list(b.workers) })),
    soloWorkers: list(c.soloWorkers).filter(isObject),
    questions: c.questions,
    sent: [],
    stale: { at: c.at, questions: true }
  }
}

/**
 * 答えのカードは読めたが、全体図（なかまの様子）をまだ読み終わっていないとき：
 * 質問・返事待ちは今のもの、ほかの様子（状態・作業員・LV）は置いてあったものを重ね、いつのものかを付ける。
 */
export function withCachedBots(out, c, workerWait = 'split', lang = 'ja') {
  const old = new Map(list(c?.bots).map((b) => [str(b.id).toLowerCase(), b]))
  let used = false
  const bots = out.bots.map((b) => {
    const o = old.get(b.id)
    if (!o) return b
    used = true
    return {
      ...b,
      lead: Boolean(o.lead),
      job: b.job || str(o.job),
      agent: str(o.agent),
      state: b.waiting ? 'waiting' : o.state === 'waiting' ? 'listening' : str(o.state) || b.state,
      label: b.waiting ? b.label : str(o.label),
      line: b.waiting ? b.line : str(o.line),
      lv: b.lv ?? (Number.isInteger(o.lv) ? o.lv : null),
      lvMore: b.lv === null ? Boolean(o.lvMore) : b.lvMore,
      open: Number(o.open) || 0,
      idle: Number(o.idle) || 0,
      workers: list(o.workers)
    }
  })
  if (!used) return out
  bots.sort((x, y) => Number(y.lead) - Number(x.lead) || (STATE_ORDER[x.state] ?? 9) - (STATE_ORDER[y.state] ?? 9) || compareText(x.name, y.name, lang))
  return { ...out, bots, counts: countsOf(bots, out.questions, out.soloWorkers, workerWait), stale: { at: c.at, questions: false } }
}

/**
 * 全体図が読み終わっているときは、今の作業員をそのまま出す。
 * まだ読み終わっていないときだけ、置いてあった作業員と詰所を重ねる。
 */
export function applyWorkerCache(out, { full, cache, workerWait = 'split', lang = 'ja' } = {}) {
  if (full || !cache) return out
  let next = withCachedBots(out, cache, workerWait, lang)
  const cachedSolos = list(cache.soloWorkers).filter(isObject)
  if (cachedSolos.length && !list(next.soloWorkers).length) {
    next = { ...next, soloWorkers: cachedSolos, counts: countsOf(next.bots, next.questions, cachedSolos, workerWait) }
  }
  return next
}

// ---------- アイコン（ボットの家の avatar.png を読むだけ） ----------

/** ボットの家の名前（buildZu の home）として受けてよい形。 */
export const HOME_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
export const ICON_FILES = Object.freeze(['avatar.png', 'pfp.png'])
export const ICON_MAX_BYTES = 400_000
/** アイコンの場所の候補（~/.orca/bots/<家>/avatar.png → pfp.png）。家の名前の形が違えば空。 */
export function iconPaths(home, homeDir, platform = process.platform) {
  if (typeof home !== 'string' || !HOME_NAME.test(home) || home.includes('..')) return []
  const p = platform === 'win32' ? win32 : posix
  return ICON_FILES.map((f) => p.join(homeDir, '.orca', 'bots', home, f))
}
/** PNG の頭（8バイト）を見てから data URL に。違えば null。 */
export function pngDataUrl(buf) {
  if (!buf || buf.length < 8 || buf.length > ICON_MAX_BYTES) return null
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (!sig.every((b, i) => buf[i] === b)) return null
  return 'data:image/png;base64,' + Buffer.from(buf).toString('base64')
}

// ---------- 大きい画面のフォルダ（Regia と同じ考え方） ----------

/** 大きい画面を開くための、専用の小さいフォルダの名前とファイル。 */
export const SCREEN_DIR = 'rpg-party-menu-screen'
export const SCREEN_FILE = 'party.rpgparty'
export const SCREEN_TEXT = '{"kind":"rpg-party-menu","note":"Opens the RPGameMenu big screen in Orca. Its contents are not read. You can delete it; it is made again the next time you open the screen."}\n'

/**
 * プラグイン ID を変えると、Orca の storage:own と settings:own は新しい ID の空から始まる。
 * 開発中の前の ID（local.rpg-party-menu）の保存フォルダが残っていれば、prefs と色だけ読み継ぐ。
 * 送った記録のファイルと、大きい画面のフォルダの名前は変えない。
 */
export const OLD_PLUGIN_DIR = 'local.rpg-party-menu'

/** このプラグインの ID（orca-plugin.json の id）。配る人（publisher）の名前はここに書かない。 */
export const PLUGIN_ID = 'rpgame-menu'
/** 開発フォルダ（plugins/ の下でないところ）から動かしたときの plugins-data のフォルダ名。Orca は publisher の無い開発版を local.<id> に置く。 */
export const DEV_PLUGIN_DIR = `local.${PLUGIN_ID}`

/**
 * 実行中のファイルの場所から、今の ID の plugins-data のフォルダ名を決める。
 * Orca はインストールしたプラグインを plugins/<publisher>.<id>/ に置き、plugins-data も同じ名前を使う。
 * publisher はだれが配ったかで変わるので、決まった名前の一覧ではなく、実際に置かれたフォルダ名（<何か>.rpgame-menu か rpgame-menu）を読む。
 * 前の ID（local.rpg-party-menu）のフォルダや、形の違う名前は今の ID とみなさない（開発フォルダと同じ local.rpgame-menu）。
 */
export function ownPluginDir(filePath, id = PLUGIN_ID) {
  const parts = String(filePath).split(/[\\/]+/)
  const tail = '.' + id
  const ok = (name) => typeof name === 'string' && (name === id || (name.endsWith(tail) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name.slice(0, -tail.length))))
  for (let i = parts.length - 2; i >= 0; i--) {
    if (parts[i] === 'plugins' && ok(parts[i + 1])) return parts[i + 1]
  }
  return `local.${id}`
}

/**
 * 前の ID（local.rpg-party-menu）から覚えと色を引き継ぐのは、同じ配り手（local＝開発版）の今の ID だけ。
 * ほかの配り手から新しく入れた版（<だれか>.rpgame-menu・rpgame-menu）は、同じ PC に前の開発版が残っていても引き継がない（新しく入れた人の設定を勝手に変えない）。
 */
export function inheritsOldId(ownDir) {
  const publisher = (name) => (String(name).includes('.') ? String(name).split('.')[0] : '')
  return publisher(ownDir) !== '' && publisher(ownDir) === publisher(OLD_PLUGIN_DIR)
}

/**
 * plugins-data の中のファイルの候補（前から順に見る）。個人のフォルダ名は書かない。
 * Orca のデータフォルダ（Electron の userData）の名前は、小文字の orca と大文字の Orca の両方を見る
 * （Mac・Linux には大文字小文字を区別するファイルシステムがある。MP の記録帳 bookCandidates と同じ考え方）。
 * Windows は区別しないので1つだけ。
 * Orca が教えたデータフォルダ（ORCA_USER_DATA_PATH）があれば、それを先に見る。
 */
export function pluginDataFiles(dir, name, platform, env, homeDir) {
  const base = platform === 'win32'
    ? (str(env?.APPDATA).trim() || win32.join(homeDir, 'AppData', 'Roaming'))
    : platform === 'darwin'
      ? posix.join(homeDir, 'Library', 'Application Support')
      : (str(env?.XDG_CONFIG_HOME).trim() || posix.join(homeDir, '.config'))
  const path = platform === 'win32' ? win32 : posix
  const apps = platform === 'win32' ? ['orca'] : ['orca', 'Orca']
  const told = userDataDir(env, platform)
  return [...new Set([...(told ? [told] : []), ...apps.map((app) => path.join(base, app))].map((d) => path.join(d, 'plugins-data', dir, name)))]
}

/** plugins-data の中のファイル（候補の最初。小文字の orca）。 */
export function pluginDataFile(dir, name, platform, env, homeDir) {
  return pluginDataFiles(dir, name, platform, env, homeDir)[0]
}

/** 候補のうち、あるものの最初。どれも無ければ最初の候補（まだ作られていないとみなす）。exists が投げたら「無い」。 */
export function firstExisting(candidates, exists) {
  const has = (p) => {
    try {
      return exists(p) === true
    } catch {
      return false
    }
  }
  return candidates.find(has) ?? candidates[0]
}

/** 前の ID の plugins-data の中のファイル。 */
export function oldPluginFile(name, platform, env, homeDir) {
  return pluginDataFile(OLD_PLUGIN_DIR, name, platform, env, homeDir)
}

/** 前の ID の plugins-data の中のファイルの候補（orca と Orca）。 */
export function oldPluginFiles(name, platform, env, homeDir) {
  return pluginDataFiles(OLD_PLUGIN_DIR, name, platform, env, homeDir)
}

/** storage.json の prefs。無ければ null（最初の値にはしない。呼び出し側が決める）。 */
export function prefsInStorage(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(data) || !isObject(data.prefs)) return null
  return prefsOf(data.prefs)
}

/** settings.json の theme。文字列でなければ null。 */
export function themeInSettings(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  return isObject(data) && typeof data.theme === 'string' ? data.theme : null
}

/**
 * 前の ID の storage.json にある送った記録。
 * sent が無い・null のときは空。JSON として読めなければ投げる（空とみなすと、同じ質問に二度送ってしまう）。
 * 一番外側がオブジェクトでない（配列・null など）ときも投げる。空にすると取り込み済みになり、あとから直しても読み直さない。
 */
export function sentInStorage(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('送った記録が壊れている（JSON として読めない）')
  }
  if (!isObject(data)) throw new Error('送った記録の形がおかしい')
  if (!Object.prototype.hasOwnProperty.call(data, 'sent') || data.sent == null) return {}
  return data.sent
}

/**
 * settings.json に theme のキーが保存してあるか。
 * Orca の settings.get() はマニフェストの既定（夜空）を足すので、値だけでは「選んだ」と区別できない。
 * 読めない・オブジェクトでないときは null（未設定とは分からない）。
 */
export function themeKeyInSettings(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(data)) return null
  return Object.prototype.hasOwnProperty.call(data, 'theme')
}

/**
 * prefs は、新しい ID の読み取りが成功し、まだ無いと分かったときだけ、前の値を書く。
 * 読み取りの失敗は空とみなさない（前の値で上書きしない）。すでに値があればそのまま。
 */
export function inheritPrefs(readOk, saved, old) {
  if (!readOk) return { value: null, write: false }
  if (saved != null) return { value: saved, write: false }
  if (!old) return { value: null, write: false }
  return { value: old, write: true }
}

/**
 * 色は prefs とは別に、新しい ID でまだ選んでいないときだけ、前の正しい色を書く。
 * 選んである色は上書きしない。正しくない前の色では既定色に戻さない。読み取りに失敗したときも書かない。
 * known は、その文字列が着せ替えの色か。
 */
export function inheritTheme(readOk, chosen, old, known) {
  if (!readOk || chosen || !known(old)) return { value: null, write: false }
  return { value: old, write: true }
}

/** フォルダの場所：Windows %LOCALAPPDATA%、macOS ~/Library/Application Support、Linux ${XDG_DATA_HOME:-~/.local/share}。 */
export function screenFolder(platform, env, homeDir) {
  if (platform === 'win32') return win32.join(str(env?.LOCALAPPDATA).trim() || win32.join(homeDir, 'AppData', 'Local'), SCREEN_DIR)
  if (platform === 'darwin') return posix.join(homeDir, 'Library', 'Application Support', SCREEN_DIR)
  return posix.join(str(env?.XDG_DATA_HOME).trim() || posix.join(homeDir, '.local', 'share'), SCREEN_DIR)
}
/** フォルダを Orca に「フォルダの作業場」として足す `repo add` の引数。このフォルダだけ受ける。 */
export function folderAddArgs(folder) {
  const abs = posix.isAbsolute(folder) || win32.isAbsolute(folder)
  const name = str(folder).replace(/[\\/]+$/, '').split(/[\\/]/).pop()
  if (!abs || name !== SCREEN_DIR || /[\r\n\0]/.test(folder)) throw new Error('invalid folder for the big screen')
  return ['repo', 'add', '--path', folder, '--kind', 'folder', '--json']
}
/**
 * Orca の作業場・プロジェクトの hostId が「この PC」か。
 * 書いていない（null・undefined・''）と 'local'（大文字小文字・前後の空白は見ない）はこの PC。{ id: 'local' } の形も読む。
 * ほかの名前（SSH・リモートの Orca など）はこの PC ではない。
 */
export function isLocalHost(h) {
  if (h === null || h === undefined) return true
  if (typeof h === 'string') return h.trim() === '' || h.trim().toLowerCase() === 'local'
  if (isObject(h)) return isLocalHost(h.id ?? h.hostId ?? h.kind ?? 'remote')
  return false
}
/** 2つの道が同じフォルダか（Windows・macOS は大文字小文字を見ない。macOS は「が」の1字と2字（NFC・NFD）の書き方の違いも見ない）。 */
export function sameFolder(a, b, platform = process.platform) {
  const n = (p) => {
    const v = str(p).replace(/\\/g, '/').replace(/\/+$/, '')
    return platform === 'darwin' ? v.normalize('NFC').toLowerCase() : platform === 'win32' ? v.toLowerCase() : v
  }
  return n(a) !== '' && n(a) === n(b)
}
