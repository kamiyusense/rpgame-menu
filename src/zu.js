// 全体図の読み取り：orca コマンドの返事から「あなた → キュー → ボット → 作業員 → PR」の形を作る。
// ここは読むだけ。書く操作（send・add・remove など）のコマンドは持たない。見た目はまだ決めない（データの形だけ）。
// 手本：Regia（MIT, cryptosecco）
//   src/norma.ts の normaCli・normaSchede・normaOperai・figliDi・orchestratoreTra・componiCoda・leggiTitolo・statoAgente・botUnici、
//   src/fonti.ts の COMANDI（読む分だけ）・leggiCliAGiri・comandiARotazione・memoriaCli・stessoPosto、
//   panel/viste.js の statoBot・flusso・disegno（線の種類の決め方）。

import { BOT_ID, COMMANDS, PAGE_CURSOR, readOpenItems } from './orca.js'
import { compareText } from '../public/i18n/index.js'

// ---------- 読むコマンド（決まった形だけ。{bot} は bot list の id） ----------

export const ZU_COMMANDS = Object.freeze({
  bots: Object.freeze(['bot', 'list']),
  items: Object.freeze(['bot', 'item', 'list', '--bot', '{bot}']),
  // 開いている Item が1ページに収まらないボットの、ユーザー待ちの分（答えのカードと同じコマンド）。
  itemsWaiting: COMMANDS.itemsWaiting,
  work: Object.freeze(['bot', 'work', 'list', '--bot', '{bot}']),
  chats: Object.freeze(['bot', 'chats', '--bot', '{bot}']),
  desks: Object.freeze(['worktree', 'ps', '--limit', '300']),
  workers: Object.freeze(['orchestration', 'worker-list']),
  inbox: Object.freeze(['orchestration', 'inbox', '--limit', '40', '--full'])
})

/** worker-list の追い読みのページ上限。 */
export const WORKER_LIST_MAX_PAGES = 10
/**
 * worker-list の続きの印（--cursor に渡す値）として受けてよい形。
 * 英数字と、印によく使われる記号（. _ ~ + / = : -）だけ・512字まで。頭が - のもの（別の引数に読まれる）・空白・引用符・制御文字などは受けない。
 */
export const ZU_CURSOR = PAGE_CURSOR
/** 続きの印を確かめる。受けてよい形ならそのまま、違えば ''（続きは読まない）。 */
export const cursorOf = (x) => (typeof x === 'string' && ZU_CURSOR.test(x) ? x : '')

/** 読むコマンドの引数。形に合わない id・続きの印は投げる。最後に --json。 */
export function zuArgs(name, bot, { cursor } = {}) {
  const model = Object.prototype.hasOwnProperty.call(ZU_COMMANDS, name) ? ZU_COMMANDS[name] : null
  if (!model) throw new Error(`unknown read command: ${String(name)}`)
  if (model.includes('{bot}') && !(typeof bot === 'string' && BOT_ID.test(bot))) throw new Error(`invalid bot id for ${name}`)
  // 続きの印は Orca の答えから来る文字。安全な文字だけのときに限り、引数に入れる。
  const paged = name === 'workers' || name === 'itemsWaiting'
  if (paged && typeof cursor === 'string' && cursor && !ZU_CURSOR.test(cursor)) throw new Error(`invalid cursor for ${name}`)
  const extra = paged && typeof cursor === 'string' && cursor ? ['--cursor', cursor] : []
  return [...model.map((a) => (a === '{bot}' ? bot : a)), ...extra, '--json']
}

// ---------- 小さい道具 ----------

const list = (x) => (Array.isArray(x) ? x : [])
const str = (x) => (typeof x === 'string' ? x : x === null || x === undefined ? '' : String(x))
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
/** 1行に：制御文字と向きを変える文字を消し、長さを切る。 */
export function short(text, n) {
  const t = str(text)
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length <= n ? t : t.slice(0, n - 1).trimEnd() + '…'
}
/** 時刻（数か ISO の文字）を ms に。読めなければ null。 */
export function ms(x) {
  if (typeof x === 'number' && Number.isFinite(x)) return x < 1e12 ? x * 1000 : x
  if (typeof x === 'string' && x) {
    const t = Date.parse(x)
    return Number.isFinite(t) ? t : null
  }
  return null
}
/** 名前を比べる形：小文字、文字と数字だけ（「👑 Atlas」も Atlas）。 */
const plain = (t) => str(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/**
 * 2つの hostId が同じホストか。書いていない（undefined）ほうがあれば、分からないので同じとみなす（今までの動き）。
 * null・''・'local' はこの PC。大文字小文字と前後の空白は見ない。
 */
const hostKey = (h) => {
  const v = typeof h === 'string' ? h.trim().toLowerCase() : h === null ? '' : isObject(h) ? str(h.id ?? h.hostId ?? h.kind ?? 'remote').trim().toLowerCase() : String(h)
  return v === '' || v === 'local' ? 'local' : v
}
const sameHost = (a, b) => a === undefined || b === undefined || hostKey(a) === hostKey(b)
/** ちょうど1つのときだけそれ。0 か 2つ以上（同じ名前のボットがいる）なら undefined（取り違えるより選ばない）。 */
const onlyOne = (xs) => (xs.length === 1 ? xs[0] : undefined)
/** その机の道の比べ方。この PC（ホスト不明を含む）は OS の決まり、ほかのホストは決まりが分からないので大文字・小文字を区別する。 */
/** 端末の書き方の種類：「:」があればその前（orca_session_id など）。無ければ最後の「-」「_」より前（struct_1 → struct、term-gone → term）。 */
const termKind = (t) => {
  const v = str(t)
  if (v.includes(':')) return v.slice(0, v.indexOf(':'))
  const i = Math.max(v.lastIndexOf('-'), v.lastIndexOf('_'))
  return i > 0 ? v.slice(0, i) : v
}
const placeRule = (x) => (x.hostId === undefined || hostKey(x.hostId) === 'local' ? process.platform : 'linux')

/**
 * 道を比べる：`\` と `/` のずれをそろえる（Regia stessoPosto）。
 * 大文字・小文字は Windows・Mac では同じ場所、Linux では別の場所（party.js の sameFolder と同じ OS 別の比べ方）。
 */
export function samePlace(a, b, platform = process.platform) {
  const fold = platform === 'win32' || platform === 'darwin'
  const norm = (p) => {
    const v = str(p).replace(/\\/g, '/').replace(/\/+$/, '')
    return platform === 'darwin' ? v.normalize('NFC').toLowerCase() : fold ? v.toLowerCase() : v
  }
  return norm(a) !== '' && norm(a) === norm(b)
}
/** ボットの家（`.orca/bots/<名前>`）の名前。`\` でも `/` でも読む。 */
export const homeOf = (path) => /\.orca[\\/]bots[\\/]([A-Za-z0-9][A-Za-z0-9._-]{0,63})[\\/]?$/.exec(str(path))?.[1] ?? null

// ---------- 状態と線 ----------

/** ボットの状態。 */
export const BOT_STATES = Object.freeze({ working: '作業中', waiting: 'あなた待ち', listening: '待ち受け', paused: '休み' })
/** 作業員の状態。 */
export const WORKER_STATES = Object.freeze({ working: '作業中', waiting: 'あなた待ち', done: '済み', error: 'しくじり', idle: '静か' })
/**
 * 線の種類。5つ（ユーザー待ち／今動いている／済み／静か／準備中）。
 * しくじり（error）は Regia の赤い線にあたる。図の色を決めるときに使えるよう、6つ目として持っておく。
 */
export const LINES = Object.freeze({ waiting: 'あなた待ち', active: '今動いている', done: '済み', quiet: '静か', soon: '準備中', error: 'しくじり' })

/** Orca の作業員（エージェント）の状態を4つに（Regia statoAgente）。 */
const AGENT_STATE = { working: 'working', blocked: 'waiting', waiting: 'waiting', permission: 'waiting', done: 'done' }
export const agentState = (s) => AGENT_STATE[str(s)] ?? 'idle'
/** programStatus による許可待ち判定は、ボットなしの作業員だけに使う（ボットの家・ボット配下には影響させない）。 */
function isProgramWaiting(g) {
  const ps = isObject(g?.programStatus) ? g.programStatus : null
  const psKind = str(ps?.state ?? ps?.status ?? ps?.kind ?? (typeof g?.programStatus === 'string' ? g.programStatus : '')).toLowerCase()
  return Boolean(psKind && /(blocked|permission|waiting|approval|question|escalation|needs)/.test(psKind))
}
function agentMessageOf(g) {
  const ps = isObject(g?.programStatus) ? g.programStatus : null
  return short(ps?.message ?? ps?.reason ?? ps?.text ?? '', 140)
}

/** いま動いているとみなす手紙の新しさ（Regia RECENTE_MS）。 */
export const RECENT_MS = 15 * 60_000

const WORKER_WEIGHT = { waiting: 0, error: 1, working: 2, done: 3, idle: 4 }
/**
 * ボットのチャットたち（Home Chat も、ほかのチャットも）から、ボットのチャットの状態を1つ。
 * 1つでも処理中なら 'working'。処理中がなく、許可待ちなどで止まっているものがあれば 'waiting'。ほかは 'done'・'idle'。チャットがなければ null。
 */
const CHAT_WEIGHT = { working: 0, waiting: 1, done: 2, idle: 3 }
export function chatStateOf(agents) {
  const s = list(agents).map((g) => (isObject(g) ? g.state : null)).filter((x) => x in CHAT_WEIGHT)
  return s.sort((a, b) => CHAT_WEIGHT[a] - CHAT_WEIGHT[b])[0] ?? null
}
const lineForWorker = (state) => (state === 'working' ? 'active' : state === 'waiting' ? 'waiting' : state === 'done' ? 'done' : state === 'error' ? 'error' : 'quiet')
/**
 * PR の線。マージ済みは「済み」、閉じたものは「静か」。開いているものは確かめ（checks）の結果で（Regia controlli）。
 * （Regia は checks だけを見る。本物の Orca で、マージ済みなのに古い checks の失敗で赤くなるものがあったので足した。）
 */
export function lineForPr(state, checks) {
  const s = str(state).toLowerCase()
  if (s === 'merged') return 'done'
  if (s === 'closed') return 'quiet'
  return lineForChecks(checks)
}
/** PR の確かめ（checks）の結果を線に（Regia controlli）。 */
export function lineForChecks(checks) {
  const c = str(checks)
  if (!c) return 'quiet'
  if (/fail|error|red/i.test(c)) return 'error'
  if (/pass|success|green/i.test(c)) return 'done'
  return 'active'
}

// ---------- 題の読み取り（Regia leggiTitolo を短く） ----------

const DOTS = [
  [/^(?:\u{1F534}|\u{1F7E5}|\u{2B55}|\u{1F6A8}|\u{2757}|\u{203C})/u, 0],
  [/^(?:\u{1F7E0}|\u{1F7E7}|\u{1F536}|\u{1F538})/u, 1],
  [/^(?:\u{1F7E1}|\u{1F7E8})/u, 2],
  [/^(?:\u{26AA}|\u{2B1C}|\u{25CB}|\u{25EF}|\u{26AC}|\u{1F518}|\u{25FB}|\u{25FD}|\u{1F7E2}|\u{1F535}|\u{1F7E3}|\u{26AB})/u, 3]
]
const AROUND = /^[\s\u00A0\u200B-\u200D\u2060\uFE0E\uFE0F]+/u
const MIDDOT = /\s*[\u00B7\u2022\u2027\u2219\u22C5\u30FB\u2E31]\s*/u
const ALARM = /[\u23F0\u23F1\u23F2\u{1F514}\u{1F550}-\u{1F567}][\uFE0E\uFE0F]?/u
const AFTER_ALARM = /^[\s:]*(?:期限\s*)?(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2}|\d{4}))?(?:[\s,]*(\d{1,2})[:.](\d{2}))?\s*$/u

function nearDate(day, month, year, hour, minute, now) {
  if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return null
  if (hour !== null && !(hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59)) return null
  const make = (y) => {
    const d = hour === null ? new Date(y, month - 1, day, 23, 59, 59) : new Date(y, month - 1, day, hour, minute, 0)
    return d.getMonth() === month - 1 && d.getDate() === day ? d.getTime() : null
  }
  if (year !== null) return make(year < 100 ? 2000 + year : year)
  const y = new Date(now).getFullYear()
  return [y - 1, y, y + 1].map(make).filter((t) => t !== null).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0] ?? null
}

/**
 * Item の題：`<🔴など> <案件> · <中身> · ⏰ <日/月 時:分>` を読む。読めないところは文に残す。
 * priority：0 🔴 今日・過ぎた／1 🟠 3日以内／2 🟡 今週／3 ⚪ いつでも（印なしも 3）。
 */
export function readTitle(title, now) {
  let t = str(title).replace(AROUND, '')
  let priority = 3
  let marked = false
  for (const [re, p] of DOTS) {
    const m = re.exec(t)
    if (!m) continue
    priority = p
    marked = true
    t = t.slice(m[0].length).replace(AROUND, '')
    break
  }
  const tag = /^\[?P([0-3])\]?(?=$|[\s:\u00B7\u2022-])[\s:\u00B7\u2022-]*/iu.exec(t)
  if (tag) {
    if (!marked) priority = Number(tag[1])
    marked = true
    t = t.slice(tag[0].length)
  }
  let due = null
  let withTime = false
  const alarm = ALARM.exec(t)
  if (alarm) {
    const m = AFTER_ALARM.exec(t.slice(alarm.index + alarm[0].length))
    const when = m ? nearDate(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null, m[4] ? Number(m[4]) : null, Number(m[5] ?? 0), now) : null
    if (when !== null) {
      due = when
      withTime = Boolean(m[4])
      t = t.slice(0, alarm.index).replace(new RegExp(MIDDOT.source + '$', 'u'), '').trimEnd()
    }
  }
  let project = ''
  const cut = MIDDOT.exec(t)
  if (marked && cut && cut.index > 0) {
    const first = t.slice(0, cut.index).trim()
    const rest = t.slice(cut.index + cut[0].length).trim()
    if (rest && first.length <= 32) {
      project = first
      t = rest
    }
  }
  return { priority, marked, project, text: t.replace(/\s+/g, ' ').trim() || str(title).trim(), due, withTime }
}

const endOfDay = (now) => {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime()
}

// ---------- 返事の形をそろえる ----------

/** 同じ id のボットは1つ（Regia botUnici：この PC のものを残す）。 */
export function uniqueBots(bots) {
  const byId = new Map()
  for (const b of list(bots)) {
    if (!isObject(b)) continue
    const id = str(b.id)
    const had = byId.get(id.toLowerCase())
    if (!had || (had.server && !b.server)) byId.set(id.toLowerCase(), b)
  }
  return [...byId.values()]
}

/** worktree ps の1件（Regia normaSchede を必要な分だけ）。 */
function deskOf(w) {
  const pr = isObject(w.linkedPR) ? w.linkedPR : null
  return {
    id: str(w.worktreeId),
    repo: str(w.repo),
    name: short(w.displayName, 80),
    nameFull: short(w.displayName, Infinity),
    path: str(w.path),
    // どのホストの机か（書いていなければ分からない＝undefined）。
    hostId: w.hostId,
    branch: str(w.branch).replace('refs/heads/', ''),
    // 空文字・空白だけの bot 欄は「書いていない」（null）にそろえる。
    bot: typeof w.bot === 'string' && w.bot.trim() ? w.bot.trim() : null,
    pr: pr && Number.isInteger(Number(pr.number)) && pr.number !== null
      ? { number: Number(pr.number), state: str(pr.state), checks: str(pr.checksStatus ?? pr.checks) }
      : null,
    agents: list(w.agents)
      .filter(isObject)
      .map((g) => ({
        kind: str(g.agentType),
        state: agentState(g.state),
        programWaiting: isProgramWaiting(g),
        task: short(g.taskTitle || g.conversationName || '', 70),
        taskFull: short(g.taskTitle || g.conversationName || '', Infinity),
        taskId: str(g.taskId ?? g.task_id ?? ''),
        dispatchId: str(g.dispatchId ?? g.dispatch_id ?? ''),
        message: agentMessageOf(g),
        terminal: typeof g.address === 'string' ? g.address : null,
        since: ms(g.stateStartedAt),
        worker: Boolean(g.taskTitle)
      }))
  }
}

/** worker-list：端末ごとの頼まれ仕事の結果（Regia normaOperai）。 */
export function workerOutcomes(workers) {
  const seen = new Map()
  for (const w of list(workers)) {
    const terminal = typeof w?.terminal === 'string' ? w.terminal : ''
    if (!terminal || seen.has(terminal)) continue
    const attention = list(w.attention).map(String)
    const failed = w.outcome === 'failed' || w.state === 'failed' || w.state === 'abandoned' || attention.includes('failure')
    const asks = attention.some((x) => /question|blocked|escalation|permission|needs/i.test(x))
    seen.set(terminal, failed ? 'error' : w.state === 'succeeded' ? 'done' : asks ? 'waiting' : 'working')
  }
  return seen
}

/**
 * 端末タブを開く相手（ボットの作業員も）。
 * 端末があるときは端末だけで探す（作業机では代用しない）。
 * 端末がない駒は、同じ作業机の別の作業員の端末を借りない。作業机だけを返す。
 */
export function workerTarget(zu, { terminal = '', worktreeId = '' } = {}) {
  const pools = [
    ...list(zu?.soloWorkers),
    ...list(zu?.lead?.workers),
    ...list(zu?.bots).flatMap((b) => list(b?.workers))
  ]
  if (terminal) return pools.find((w) => w?.terminal === terminal) ?? null
  if (!worktreeId) return null
  const same = pools.filter((w) => w?.worktreeId === worktreeId)
  if (!same.length) return null
  const bare = same.find((w) => !w?.terminal)
  return bare ? { ...bare, terminal: null } : { worktreeId, terminal: null }
}

/** エージェント1人の状態（頼まれ仕事の結果を重ねる）。 */
function agentStateOf(g, outcomes) {
  const out = g.terminal ? outcomes.get(g.terminal) : undefined
  let s = g.state
  if (out === 'error') s = 'error'
  else if (out === 'done' && s !== 'working' && s !== 'waiting') s = 'done'
  else if (out === 'waiting' && s !== 'working') s = 'waiting'
  return s
}

/** 手紙（inbox）の送り主・宛先がだれか（Regia normaCli の chi を短く）。 */
function makeWho({ chatOwner, dispatchOwner, runOwner }) {
  return (handle, payload) => {
    const h = str(handle)
    if (h.startsWith('orca:')) return { name: 'Orca', role: 'system' }
    // ボットは名前ではなく id で見分ける（同じ名前のボットが2体いても線を取り違えない）。
    if (h.startsWith('orca_session_id:')) {
      const n = chatOwner.get(h.slice(16))
      return n ? { name: n.name, id: n.id, role: 'bot' } : { name: '', role: 'unknown' }
    }
    if (h.startsWith('run:')) {
      const n = runOwner.get(h.slice(4))
      return n ? { name: n.name, id: n.id, role: 'bot' } : { name: '', role: 'coordinator' }
    }
    if (h.startsWith('bot:')) {
      const n = chatOwner.get('bot:' + h.slice(4).toLowerCase())
      return n ? { name: n.name, id: n.id, role: 'bot' } : { name: '', role: 'unknown' }
    }
    const d = dispatchOwner.get(str(payload?.dispatchId)) ?? dispatchOwner.get(h.replace('dispatch:', ''))
    return { name: d?.title ?? '', role: 'worker', bot: d?.bot ?? null, botId: d?.botId ?? null }
  }
}

// ---------- 全体図 ----------

/**
 * orca の返事（raw）から全体図の形を作る。
 * raw = { bots: [...] (bot list の bots), perBot: { [id]: { items, work, chats } }, desks: [...], workers: [...], inbox: [...], partial? }
 * options.queueBot：キューを持つボット（id か名前）。空なら「みんなのキュー」（全ボットの Item）。
 * options.jobs：{ [ボット id か名前]: 職業 }（キャラの割り当て。なければ空）。
 */
export function buildZu(raw, { queueBot = '', jobs = {}, now = Date.now(), lang = 'ja' } = {}) {
  const bots = uniqueBots(raw?.bots).filter((b) => BOT_ID.test(str(b.id)))
  const desks = list(raw?.desks).filter(isObject).map(deskOf)
  const outcomes = workerOutcomes(raw?.workers)
  const perBot = isObject(raw?.perBot) ? raw.perBot : {}
  const dataOf = (id) => perBot[id] ?? perBot[id.toLowerCase()] ?? {}

  // 手紙の名前を解くための表：チャット id → ボット、頼まれ仕事 id → (ボット, 題)、run → ボット。
  const chatOwner = new Map()
  const dispatchOwner = new Map()
  // 同じ名前（記号ぬき・小文字）のボットが何体いるか。2体以上なら、名前だけでは作業机・家・キューを結ばない。
  const nameCount = new Map()
  for (const b of bots) {
    const k = plain(b.name)
    if (k) nameCount.set(k, (nameCount.get(k) ?? 0) + 1)
  }
  const nameUnique = (name) => Boolean(plain(name)) && nameCount.get(plain(name)) === 1
  for (const b of bots) {
    const name = str(b.name)
    const owner = { name, id: str(b.id).toLowerCase() }
    chatOwner.set('bot:' + str(b.id).toLowerCase(), owner)
    for (const c of list(dataOf(str(b.id)).chats?.chats)) if (c?.id) chatOwner.set(str(c.id), owner)
    for (const it of list(dataOf(str(b.id)).items?.items)) for (const l of list(it?.links)) if (l?.ref) dispatchOwner.set(str(l.ref), { bot: name, botId: owner.id, title: short(l.title, 60) })
  }
  const inbox = list(raw?.inbox).filter(isObject)
  const payloads = inbox.map((m) => {
    let p = m.payload
    if (typeof p === 'string') {
      try {
        p = JSON.parse(p)
      } catch {
        p = {}
      }
    }
    return isObject(p) ? p : {}
  })
  const runOwner = new Map()
  inbox.forEach((m, i) => {
    const d = dispatchOwner.get(str(payloads[i].dispatchId))
    if (d?.botId && m.run_id) runOwner.set(str(m.run_id), { name: d.bot, id: d.botId })
  })
  const who = makeWho({ chatOwner, dispatchOwner, runOwner })
  const today = new Date(now).toDateString()
  const letters = inbox
    .map((m, i) => ({ from: who(m.from_handle ?? m.from, payloads[i]), to: who(m.to_handle ?? m.to, payloads[i]), at: ms(m.created_at) }))
    .filter((m) => m.at !== null && new Date(m.at).toDateString() === today)

  // キューを持つボット（Regia orchestratoreTra：id → 名前（記号ぬき）→ 家のフォルダ名）。
  // 作業机の bot 欄が id のときも結ぶ。名前で結ぶのは、その名前のボットが1体だけのとき。
  //   bot 欄がどれかのボットの id の家は、そのボットだけの家（表示名が同じでもほかのボットの家にしない）。
  const botIds = new Set(bots.map((b) => str(b.id)))
  const homesOf = (b) => {
    const id = str(b.id)
    const name = str(b.name)
    return desks.filter((d) => d.repo === 'Bots' && (d.bot !== null && botIds.has(d.bot) ? d.bot === id : nameUnique(name) && (d.bot === name || d.name === name)))
  }
  const homeDesk = (b) => homesOf(b)[0]
  const chosen = str(queueBot).trim().toLowerCase()
  const lead = chosen
    ? bots.find((b) => str(b.id).toLowerCase() === chosen) ??
      onlyOne(bots.filter((b) => plain(b.name) && plain(b.name) === plain(chosen))) ??
      // 家のフォルダ名で補うときも、1体に決まるときだけ（ほかのホストに同じ名前の家があれば選ばない）。
      //   家が複数あっても全部を調べる（並び順で変わらない）。
      onlyOne(bots.filter((b) => homesOf(b).some((d) => homeOf(d.path)?.toLowerCase() === chosen)))
    : undefined

  const between = (x, y) => letters.filter((m) => (m.from.id === x && m.to.id === y) || (m.from.id === y && m.to.id === x))
  const isRecent = (ls) => ls.some((m) => now - m.at < RECENT_MS)
  const jobOf = (b) => str(jobs[str(b.id)] ?? jobs[str(b.id).toLowerCase()] ?? jobs[str(b.name)] ?? '')

  // ボットの印：bot work list の作業机の一覧（id・名前・場所。道は `\` と `/` をそろえて比べる）か、worktree ps の bot 欄。
  const pickedSets = []
  const markedBy = (b) => {
    const name = str(b.name)
    const id = str(b.id)
    const byName = nameUnique(name)
    const ws = list(dataOf(str(b.id)).work?.workspaces).filter(isObject)
    // 作業机の id が一覧にあれば id だけで結ぶ（同じ道の別ホストの机を取らない）。
    //   id が無い・一覧のどれとも合わないときだけ名前や道で補う。道で補うのは、同じホストでその道の机がちょうど1つのときだけ。
    //   作業机の情報1件から結ぶ机は多くても1つ。名前か道で合う机をまとめて数え、ちょうど1つのときだけ結ぶ。
    //   情報にホストが書いてあれば、ホストが書いてあって同じと確かめられる机だけを候補にする（ホスト不明の机は採らない）。
    //   ホストが書いていない古い形では、全部のホストの机の中で1つに決まるときだけ。
    const hostOk = (w, x) => (w.hostId === undefined ? true : x.hostId !== undefined && sameHost(w.hostId, x.hostId))
    //   id があるのにどの机とも合わないときは、道でも補わずに保留する（机が消えて同じ道に別の机ができた・
    //   形の違う古い id のどちらか見分けられないため、別の机を誤って結ばない）。道・名前で補うのは id が書いていない情報だけ。
    const picked = new Set()
    for (const w of ws) {
      // id で合うときもホストの条件を当てはめ、ちょうど1つのときだけ結ぶ（id の合う机があれば、名前・道では補わない）。
      if (w.id && desks.some((x) => x.id === str(w.id))) {
        const byId = desks.filter((x) => x.repo !== 'Bots' && x.id === str(w.id) && hostOk(w, x))
        if (byId.length === 1) picked.add(byId[0])
        continue
      }
      if (w.id) continue
      const cands = desks.filter((x) => x.repo !== 'Bots' && hostOk(w, x) && ((!w.id && str(w.name) && str(w.name) === x.name) || (w.path && samePlace(w.path, x.path, placeRule(x)))))
      if (cands.length === 1) picked.add(cands[0])
    }
    pickedSets.push(picked)
    // 一覧から補うのは、机の bot 欄が空で、補うボットがちょうど1体のときだけ（bot 欄のボットを優先し、2体の下に出さない）。
    const pickers = (d) => pickedSets.reduce((n, s) => n + (s.has(d) ? 1 : 0), 0)
    return (d) =>
      // bot 欄がどれかのボットの id なら、その時点で所属を決める（表示名での照合は id に合わないときだけ）。
      d.repo !== 'Bots' && ((d.bot !== null && (botIds.has(d.bot) ? d.bot === id : byName && d.bot === name)) || (d.bot === null && picked.has(d) && pickers(d) === 1))
  }
  // ボットの印が無い作業机でも、そのボットが頼んだ仕事（bot work list の items の dispatchId）が、
  // worker-list の同じ dispatchId の workspace（作業机の id）でその作業机に結びつけば、そのボットの作業机にする。
  // 名前（items の workspace は表示名）や PR 番号では結ばない。印のある作業机・bot 欄のある作業机はそのまま（ここでは取らない）。
  // 2体以上のボットの仕事が同じ作業机に結びつくときは、いちばん新しく頼んだ（startedAt）ボットの下に1回だけ出す。
  const dispatchWorker = new Map()
  for (const w of list(raw?.workers)) {
    if (!isObject(w)) continue
    const dispatch = str(w.dispatchId)
    const desk = str(w.workspace)
    if (dispatch && desk && !dispatchWorker.has(dispatch)) {
      dispatchWorker.set(dispatch, { desk, terminal: str(w.terminal), taskId: str(w.taskId), hostId: w.hostId })
    }
  }
  const marks = new Map(bots.map((b) => [str(b.id), markedBy(b)]))
  const markedDesks = new Set(desks.filter((d) => d.bot || bots.some((b) => marks.get(str(b.id))(d))))
  // 同じ印なし作業机に複数の作業員がいるときは、机ごと移さず、
  // terminal / taskId / dispatchId で所属を確かめられた作業員だけを移し、残りは詰所に残す。
  const deskClaims = new Map()
  for (const b of bots) {
    for (const it of list(dataOf(str(b.id)).work?.items)) {
      const dispatch = str(it?.dispatchId)
      const info = dispatchWorker.get(dispatch)
      if (!info) continue
      // 同じ作業机 id の机がいくつもある（別のホスト）ときは、ホスト・端末で1つに決まるときだけ結ぶ。
      //   印のある机も含めて同じ id の机を全部集め、ホスト・端末で1つに決めてから、その机を補ってよいか（印がないか）を見る。
      //   作業机 id の比べ方も机のホストの決まり（ほかのホストは大文字・小文字を区別）。
      let cands = desks.filter((x) => x.repo !== 'Bots' && samePlace(x.id, info.desk, placeRule(x)))
      //   依頼にホストが書いてあれば、候補が1つでもホストを確かめる（ほかのホストの机を採らない）。
      if (info.hostId !== undefined) cands = cands.filter((x) => x.hostId !== undefined && sameHost(info.hostId, x.hostId))
      if (cands.length > 1 && info.terminal) cands = cands.filter((x) => x.agents.some((g) => g.terminal === info.terminal))
      if (cands.length !== 1 || markedDesks.has(cands[0])) continue
      const d = cands[0]
      const at = ms(it.startedAt) ?? 0
      const arr = deskClaims.get(d) ?? []
      arr.push({ bot: str(b.id), at, dispatchId: dispatch, terminal: info.terminal, taskId: info.taskId })
      deskClaims.set(d, arr)
    }
  }
  const newestClaim = (arr) => arr.reduce((best, cur) => (!best || cur.at > best.at ? cur : best), null)
  const agentOwner = new Map()
  const botDispatched = new Map()
  for (const [d, claims] of deskClaims) {
    for (const g of d.agents) {
      // 1人だけの机に任せるのは、端末・タスクの印が食い違わない（どちらかに印が無い）依頼だけ。
      //   端末は同じ書き方（「orca_session_id:」などの頭が同じ）どうしのときだけ比べる（worker-list と机とで書き方が違うのは食い違いではない）。
      //   端末かタスクのどちらかが合っても、もう片方が食い違う依頼は採らない（先に除く）。
      const differs = (c) => (c.terminal && g.terminal && termKind(c.terminal) === termKind(g.terminal) && c.terminal !== g.terminal) || (c.taskId && g.taskId && c.taskId !== g.taskId) ||
        // 作業員が別の依頼（dispatchId）を処理中なら、端末が同じでもその依頼には結ばない。
        (c.dispatchId && g.dispatchId && c.dispatchId !== g.dispatchId)
      const direct = claims.filter((c) => !differs(c) && (
        (c.terminal && g.terminal && c.terminal === g.terminal) ||
        (c.taskId && g.taskId && c.taskId === g.taskId) ||
        (c.dispatchId && g.dispatchId && c.dispatchId === g.dispatchId)
      ))
      const loose = claims.filter((c) => !differs(c))
      const win = direct.length ? newestClaim(direct) : (d.agents.length === 1 && loose.length ? newestClaim(loose) : null)
      if (!win) continue
      agentOwner.set(g, win.bot)
      const byDesk = botDispatched.get(win.bot) ?? new Map()
      const listForDesk = byDesk.get(d) ?? []
      listForDesk.push(g)
      byDesk.set(d, listForDesk)
      botDispatched.set(win.bot, byDesk)
    }
  }

  const ownedDesks = new Set()
  const shaped = bots.map((b) => {
    const id = str(b.id)
    const name = str(b.name)
    const data = dataOf(id)
    const items = list(data.items?.items).filter(isObject)
    const open = items.filter((i) => i.status !== 'done' && i.status !== 'closed')
    const waiting = items.filter((i) => i.status === 'needs_you').length
    const marked = marks.get(id)
    const home = homeDesk(b)
    // ボットのチャットの状態：ボットの家の作業場（repo 'Bots'）にいるチャットの、いちばん強い状態。
    // 前は agents[0]（一覧の最初のチャット）だけを見ていた。最初のチャットは Home とは限らず（古い相談のチャットのこともある）、
    // Home Chat や2つ目以降のチャットが処理中でも「静か」になっていた。
    const session = chatStateOf(home?.agents)
    const myDesks = desks.filter(marked)
    for (const d of myDesks) ownedDesks.add(d)
    const extraEntries = [...(botDispatched.get(id) ?? new Map()).entries()]
    const busy = [
      ...myDesks.filter((d) => d.agents.length).map((d) => [d, d.agents]),
      ...extraEntries
    ]
    // 同じ作業机のエージェントは1人ずつ出す。押した人の端末が開く。PR の宝箱は代表（頼まれ仕事がある人、いなければ最初）だけ。
    const workers = busy
      .flatMap(([d, agents]) => {
        const primary = agents.find((g) => g.worker) ?? agents[0]
        const seen = new Map()
        return agents.map((g, idx) => {
          const state = agentStateOf(g, outcomes)
          // 名前が無ければ空のまま渡す（画面が、その言葉の「作業員」を出す）。かっこは、どの言葉でも読める半角。
          const named = (n) => (d.agents.length > 1 && g.kind ? (n ? `${n} (${g.kind})` : g.kind) : n)
          const base = g.task || named(d.name || '')
          const baseFull = g.taskFull || g.task || named(d.nameFull || d.name || '')
          const n = (seen.get(base) ?? 0) + 1
          seen.set(base, n)
          return {
            key: g.terminal ? `${d.id || d.path}:${g.terminal}` : `${d.id || d.path}:${idx}`,
            kind: g.kind ?? '',
            name: n === 1 || !base ? base : `${base} ${n}`,
            full: n === 1 || !baseFull ? baseFull : `${baseFull} ${n}`,
            // 名前の無い作業員の2人目から：番号（画面が「作業員 2」のように足す）。
            ...(!base && n > 1 ? { no: n } : {}),
            desk: d.name,
            path: d.path,
            repo: d.repo,
            worktreeId: d.id,
            terminal: g.terminal || null,
            branch: d.branch,
            state,
            label: WORKER_STATES[state],
            line: lineForWorker(state),
            since: g.since ?? null,
            pr: g === primary && d.pr ? { ...d.pr, line: lineForPr(d.pr.state, d.pr.checks) } : null
          }
        })
      })
      .sort((x, y) => WORKER_WEIGHT[x.state] - WORKER_WEIGHT[y.state])
    // ボットの状態（Regia statoBot）。
    const state = b.paused ? 'paused' : waiting ? 'waiting' : session === 'working' || workers.some((w) => w.state === 'working') ? 'working' : 'listening'
    // ホームのチャット（会話ログを読む・本物のチャットへ切り替える・今の一行に使う）。読むだけ。
    const homeChat = list(data.chats?.chats).find((c) => isObject(c) && c.home === true && !c.closed && /^[A-Za-z0-9_:-]{1,120}$/.test(str(c.id)))
    const withLead = lead && str(lead.id) !== id ? between(id.toLowerCase(), str(lead.id).toLowerCase()) : []
    const withWorkers = letters.filter((m) => (m.from.id === id.toLowerCase() && m.to.role === 'worker') || (m.to.id === id.toLowerCase() && m.from.role === 'worker'))
    return {
      id,
      name: short(name, 60),
      // 全部の名前：全体図は上の60文字のまま。右の棚・大きい画面はこちらを出す。切らずに、見えない記号と空白だけ掃除する（HTML にするときは画面の側で記号を逃がす）。
      fullName: short(name, Infinity),
      job: jobOf(b),
      agent: str(b.agent),
      home: homeOf(home?.path),
      state,
      label: BOT_STATES[state],
      waiting,
      open: open.length,
      // キューのボットからこのボットへの線：今日の手紙が15分以内にあれば「今動いている」。
      line: withLead.length ? (isRecent(withLead) ? 'active' : 'quiet') : 'quiet',
      lettersToday: withLead.length,
      lettersWithWorkers: withWorkers.length,
      chat: homeChat ? { id: str(homeChat.id), said: short(homeChat.lastSaid, 140), at: ms(homeChat.lastActivityAt) } : null,
      workers,
      idleDesks: myDesks.filter((d) => !d.agents.length).length,
      _items: items.map((i) => ({ i, bot: b }))
    }
  })

  // キュー（Regia componiCoda を短く）。ボットを選んでいればそのボットの Item、なければ全ボットの開いている Item。
  const all = !chosen
  const source = all ? shaped : shaped.filter((b) => lead && b.id === str(lead.id))
  const tonight = endOfDay(now)
  const STATE_WEIGHT = { needs_you: 0, in_progress: 1, planned: 2 }
  const entries = source
    .flatMap((b) => b._items)
    .filter(({ i }) => i.status !== 'done' && i.status !== 'closed')
    .map(({ i, bot }) => {
      const t = readTitle(i.title, now)
      const today = t.priority === 0 || (t.due !== null && t.due <= tonight)
      return { bot: short(bot.name, 60), number: Number(i.number), status: str(i.status), priority: today ? 0 : t.priority, marked: t.marked, project: t.project, text: short(t.text, 140), due: t.due, withTime: t.withTime, today }
    })
    .sort((x, y) => x.priority - y.priority || (STATE_WEIGHT[x.status] ?? 3) - (STATE_WEIGHT[y.status] ?? 3) || (x.due ?? Infinity) - (y.due ?? Infinity) || x.number - y.number)
  const queueWaiting = entries.filter((e) => e.status === 'needs_you').length
  const leadShaped = lead ? shaped.find((b) => b.id === str(lead.id)) : null
  const queue = {
    all,
    botId: leadShaped?.id ?? null,
    name: all ? 'みんなのキュー' : leadShaped?.name ?? short(queueBot, 60),
    // 選んだボットが見つからないときは「準備中」（Regia の previsto）。
    found: all ? shaped.length > 0 : Boolean(leadShaped),
    state: leadShaped?.state ?? (queueWaiting ? 'waiting' : 'listening'),
    waiting: queueWaiting,
    open: entries.length,
    today: entries.filter((e) => e.today).length,
    entries
  }
  // ユーザーとキューのあいだの線（Regia disegno）：どのボットでもユーザー待ちがあれば「ユーザー待ち」（「あなた」の札の数 you.waiting と同じもので決める）、
  // 選んだボットがいなければ「準備中」。
  const youWaiting = shaped.reduce((n, b) => n + b.waiting, 0)
  const youLine = youWaiting ? 'waiting' : !queue.found ? 'soon' : leadShaped?.state === 'working' ? 'active' : 'quiet'

  // どのボットにもつながっていない作業員（ボットの家 repo 'Bots' でもなく、どのボットの作業机でもない worktree ps の agents）。
  // 休み・済み・しくじりも全体図へ渡す。右の棚の人数と駒は画面側で待ち・作業中だけに絞る。ボットの下の作業員と二重にしない（ownedDesks）。
  const soloWorkers = []
  for (const d of desks) {
    // bot 欄が同じ名前の2体以上のどれか分からない机は、どのボットの下にも出さないので、ここ（詰所）に出す（消さない）。
    const unsure = d.bot !== null && !bots.some((b) => str(b.id) === d.bot) && (nameCount.get(plain(d.bot)) ?? 0) > 1
    if (d.repo === 'Bots' || ownedDesks.has(d) || (d.bot && !unsure)) continue
    d.agents.forEach((g, idx) => {
      if (agentOwner.has(g)) return
      const out = g.terminal ? outcomes.get(g.terminal) : undefined
      let s = g.programWaiting ? 'waiting' : g.state
      if (out === 'error') s = 'error'
      else if (out === 'done' && s !== 'working' && s !== 'waiting') s = 'done'
      else if (out === 'waiting' && s !== 'working') s = 'waiting'
      soloWorkers.push({
        key: g.terminal ? `${d.id || d.path}:${g.terminal}` : `${d.id || d.path}:${idx}`,
        kind: g.kind,
        name: d.name || g.task || '',
        full: d.nameFull || g.taskFull || d.name || g.task || '',
        desk: d.name,
        worktreeId: d.id,
        terminal: g.terminal,
        state: s,
        label: s === 'waiting' ? '許可待ち' : WORKER_STATES[s],
        message: g.message || g.task || '',
        since: g.since
      })
    })
  }
  soloWorkers.sort((x, y) => WORKER_WEIGHT[x.state] - WORKER_WEIGHT[y.state] || compareText(x.name, y.name, lang))

  return {
    at: now,
    desksOk: raw?.desksOk === true,
    ...(raw?.partial ? { partial: raw.partial } : {}),
    you: { waiting: youWaiting, line: youLine },
    queue,
    bots: shaped.filter((b) => !leadShaped || b.id !== leadShaped.id).map(({ _items, ...b }) => b),
    ...(leadShaped ? { lead: (({ _items, ...b }) => b)(leadShaped) } : {}),
    soloWorkers,
    lettersToday: letters.length,
    lines: LINES
  }
}

// ---------- 少しずつ読む（Regia leggiCliAGiri を短く） ----------

/** 1回の見回りで回すコマンドの数（Regia comandiARotazione）：ボット1つに items・work・chats の3つ。 */
export const rotationSize = (bots) => Math.max(1, bots * 3)

/**
 * 仕事（引数なしの async 関数）の列を、同時に n 個までで順に回す（読むのを速く）。
 * 1つの orca の読み取りは 0.7〜1.3 秒かかる。ボット12体で30回を超えるので、1つずつだと30秒を超える。
 * n が 1 なら今までどおり1つずつ。仕事の中で投げたものは投げ返す（読むほうは tryRead で前の答えを残す）。
 */
export async function runPool(tasks, n = 1) {
  const width = Math.max(1, Math.min(tasks.length, Math.floor(n) || 1))
  let next = 0
  const lane = async () => {
    while (next < tasks.length) await tasks[next++]()
  }
  await Promise.all(Array.from({ length: width }, lane))
}

/** 見回りの覚え（Regia memoriaCli）。 */
export const zuMemory = () => ({ turn: 0, raw: null })

/**
 * 1回の見回り。コマンドは同時に parallel 個まで（ふだんは1つずつ。プラグインは 4 個まで並べて読む）。
 *  - 毎回：bot list・キューのボットの Item（キューがみんなのなら全員の Item）・worktree ps・worker-list・inbox
 *  - 少しずつ：ほかのボットの Item・work・chats を perRound 個ずつ回す
 *  - 最初の1回と all: true のときは全部。新しく出てきたボットもその回に全部読む。
 * 読めなかったコマンドは前の答えを残す。bot list が読めないときは投げる（前の答えがあればそれを partial つきで返す）。
 * run(args) は orca の JSON 文字列を返す関数（本物は src/orca.js の realRunners().run を包む。テストはまね）。
 */
export async function readZu(run, mem, { queueBot = '', perRound = 2, all = false, now = () => Date.now(), parallel = 1 } = {}) {
  const read = async (name, bot, opts) => {
    const data = JSON.parse(await run(zuArgs(name, bot, opts)))
    if (!data?.ok) throw new Error(short(data?.error?.message ?? data?.error?.code ?? 'orca: response not ok', 160))
    return data.result
  }
  const tryRead = async (name, bot, opts) => {
    try {
      if (name === 'items') return (await readOpenItems((n, o) => read(n, bot, o))).result
      return await read(name, bot, opts)
    } catch {
      return null
    }
  }
  const prev = mem.raw
  let bots
  let partial
  try {
    const r = await read('bots')
    if (!Array.isArray(r?.bots)) throw new Error('orca: bots is not a list')
    bots = uniqueBots(r.bots)
  } catch (e) {
    if (!prev) throw e
    bots = prev.bots
    partial = { since: prev.at }
  }
  const ids = bots.map((b) => str(b.id)).filter((id) => BOT_ID.test(id))
  const first = all || !prev
  const perBot = {}
  for (const id of ids) if (prev?.perBot[id]) perBot[id] = { ...prev.perBot[id] }
  const chosen = str(queueBot).trim().toLowerCase()
  const leadId = chosen ? (bots.find((b) => str(b.id).toLowerCase() === chosen) ?? onlyOne(bots.filter((b) => plain(b.name) && plain(b.name) === plain(chosen))))?.id : undefined
  const everyRound = (id) => !chosen || id === leadId
  const fresh = ids.filter((id) => !perBot[id])
  const step = (id, what) => async () => {
    const r = await tryRead(what, id)
    if (r !== null) perBot[id] = { ...perBot[id], [what]: r }
    else perBot[id] ??= {}
  }
  const now1 = []
  const rest = []
  for (const id of ids) {
    if (fresh.includes(id)) now1.push(step(id, 'items'), step(id, 'work'), step(id, 'chats'))
    else {
      if (everyRound(id)) now1.push(step(id, 'items'))
      else rest.push(step(id, 'items'))
      rest.push(step(id, 'work'), step(id, 'chats'))
    }
  }
  const count = first ? rest.length : Math.min(rest.length, Math.max(1, Math.floor(perRound)))
  const turn = Array.from({ length: count }, (_, i) => rest[(mem.turn + i) % rest.length])
  mem.turn = first ? 0 : (mem.turn + count) % Math.max(1, rest.length)
  const shared = {}
  const once = (name, field) => async () => {
    const r = await tryRead(name)
    const ok = Array.isArray(r?.[field])
    shared[name] = ok ? [...r[field]] : (prev?.[name] ?? [])
    if (name === 'desks') shared.desksOk = ok
    // 続きの印は、安全な文字だけのときに限り使う（違えば続きは読まない）。
    if (name === 'workers') shared.workersCursor = ok ? cursorOf(r.nextCursor) : ''
  }
  await runPool([...now1, ...turn, once('desks', 'worktrees'), once('workers', 'workers'), once('inbox', 'messages')], parallel)
  // 未照合の dispatchId がある間は --cursor で worker-list の2ページ目以降も読む（上限 WORKER_LIST_MAX_PAGES）。
  if (shared.workersCursor) {
    const wanted = new Set()
    for (const p of Object.values(perBot)) {
      for (const it of list(p?.work?.items)) {
        const d = str(it?.dispatchId)
        if (d) wanted.add(d)
      }
    }
    for (const w of shared.workers) {
      const d = str(w?.dispatchId)
      if (d) wanted.delete(d)
    }
    let cursor = shared.workersCursor
    let pages = 1
    const seenCursors = new Set()
    while (wanted.size > 0 && cursor && !seenCursors.has(cursor) && pages < WORKER_LIST_MAX_PAGES) {
      seenCursors.add(cursor)
      const r = await tryRead('workers', undefined, { cursor })
      if (!Array.isArray(r?.workers)) break
      pages += 1
      for (const w of r.workers) {
        shared.workers.push(w)
        const d = str(w?.dispatchId)
        if (d) wanted.delete(d)
      }
      cursor = cursorOf(r.nextCursor)
    }
  }
  const { desks, desksOk, workers, inbox } = shared
  const raw = { at: now(), bots, perBot, desks, desksOk, workers, inbox, ...(partial ? { partial } : {}) }
  mem.raw = raw
  return raw
}

// ---------- 見回り係（プラグインの rpg.zu から呼ぶ） ----------

/** 全体図を読み直す間（ms）の決まり。これより短い間には読み直さない（だれも見ていなければ読まない）。 */
export const ZU_MIN_MS = 8000

/**
 * 全体図の見回り係。読むのは頼まれたときだけ（画面が全体図を見ているときだけ頼む）。
 *   view()：いまの全体図（buildZu の形）を返す。前に読んでから minMs より古ければ、読み直してから返す。
 *            読み直しは同時に1本だけ（2つの画面から同時に頼まれても、orca コマンドは1回分しか回さない）。
 *            1回の読み直しの中でも、コマンドは1つずつ順に（readZu）、ほかのボットの分は少しずつ回す。
 *   読めなかったときは、前に読めた形に error を付けて返す。一度も読めていなければ { error } だけ。
 * run(args)：orca の JSON 文字列を返す関数（本物は realRunners().run を包む）。
 * queueBot()：キューを持つボット（設定。関数なので設定が変わればすぐ効く）。
 */
export function createZuWatcher({ run, queueBot = () => '', minMs = ZU_MIN_MS, perRound = 2, now = () => Date.now(), log = () => {}, parallel = 1, onRead = () => {}, lang = () => 'ja' }) {
  const mem = zuMemory()
  let readAt = null
  let error = null
  let reading = null
  const refresh = async () => {
    try {
      await readZu(run, mem, { queueBot: str(queueBot()), perRound, now, parallel })
      error = null
    } catch (e) {
      error = short(e?.message ?? e, 160)
      log(`全体図を読めない：${error}`)
    } finally {
      readAt = now()
    }
  }
  const stale = () => readAt === null || now() - readAt >= minMs
  return {
    /**
     * wait が false なら、読み直しを始めるだけで待たない（いまある形を返す。まだ一度も読めていなければ { error, pending: true }）。
     * 読み終わったら onRead() で知らせる（画面を先に出し、あとから埋める）。
     */
    async view({ wait = true } = {}) {
      if (stale()) {
        // 読み終わりの知らせ（onRead）は、読み込み中の印（reading）を外してから送る（知らせの中の view() に refreshing を付けない）。
        reading ??= refresh().finally(() => {
          reading = null
          try {
            onRead()
          } catch {}
        })
        if (wait) await reading
      }
      if (!mem.raw && reading) return { error: error ?? 'まだ読めていない', readAt, pending: true }
      if (!mem.raw) return { error: error ?? 'まだ読めていない', readAt }
      const zu = buildZu(mem.raw, { queueBot: str(queueBot()), now: now(), lang: str(lang()) || 'ja' })
      // 読み直しの途中で前の形を返すときは refreshing の印を付ける（スマホはこれを「最新」として扱わない）。
      return { ...zu, readAt, ...(error ? { error } : {}), ...(reading ? { refreshing: true } : {}) }
    }
  }
}
