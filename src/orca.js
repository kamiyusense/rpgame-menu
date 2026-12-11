// orca コマンドの呼び方。ここにあるのは、質問を読むものと、答えを送るもの。
// （ほかに動かす orca コマンド：全体図を読むもの＝zu.js、使用枠を読むもの＝usage.js、大きい画面のフォルダを足すもの＝party.js の folderAddArgs。）
// 読むのが 3 つ（bot list・bot item list・bot item show）、書くのは答えを送る 1 つ（answer）。
// 答えを送る形は2つ：ふだんは Item の持ち主へその Item のチャットに（answer）。送り先にほかのボットを選んだときは、
// そのボットのホームのチャットに（answerHome。--item なし）。どちらも同じ「ボットへの答えを送る」1つの操作（Regia の scelta・sceltaChat と同じ）。
// コマンドの文字は下の決まった形からしか作らない。id と番号は形を確かめてから入れる。シェルは通さない。
// 手本：Regia（src/fonti.ts の COMANDI・argomentiCon・mandaScelta）。

import { execFile } from 'node:child_process'
import { LANGS, tl } from '../public/i18n/index.js'

/** 送り主の名前（相手のボットに見える名前）。固定。 */
export const FROM = 'rpgame-menu'

export const COMMANDS = Object.freeze({
  bots: Object.freeze(['bot', 'list']),
  items: Object.freeze(['bot', 'item', 'list', '--bot', '{bot}']),
  // 開いている Item が1ページ（50件）に収まらないボットだけ、ユーザー待ちの Item を別に読む。
  itemsWaiting: Object.freeze(['bot', 'item', 'list', '--bot', '{bot}', '--status', 'needs_you', '--limit', '100']),
  item: Object.freeze(['bot', 'item', 'show', '{item}']),
  // 書くのはこれだけ：Item の持ち主のボットへ、その Item のチャットに。本文は標準入力（--body-file -）。
  answer: Object.freeze(['orchestration', 'send', '--from', FROM, '--to', 'bot:{bot}', '--item', '{item}', '--type', 'status', '--subject', '{subject}', '--body-file', '-']),
  // 送り先に、Item の持ち主でないボットを選んだとき：そのボットのホームのチャットに。題には Item の番号が入る（本文に持ち主の名前）。
  answerHome: Object.freeze(['orchestration', 'send', '--from', FROM, '--to', 'bot:{bot}', '--type', 'status', '--subject', '{subject}', '--body-file', '-'])
})

/** ボットの id は UUID だけ。 */
export const BOT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Item の番号は正の整数だけ。 */
export const ITEM_NUMBER = /^[1-9][0-9]{0,8}$/

/** 続きの印（--cursor に渡す値）として受けてよい形：安全な文字だけ・512字まで。頭が - のものは受けない。 */
export const PAGE_CURSOR = /^[A-Za-z0-9._~+/=:][A-Za-z0-9._~+/=:-]{0,511}$/
/** ユーザー待ちの Item を読むページの上限（1ページ100件）。 */
export const WAITING_MAX_PAGES = 10

/**
 * 1体のボットの開いている Item を読む。一覧は変わったのが新しい順に50件で切れるので、続きがあるとき（nextCursor）は、
 * 切れた先に残った「あなた待ち」を落とさないように、ユーザー待ちの Item だけを読み直して足す。
 * readPage(name, { cursor })：1ページ読んで result を返す（name は 'items' か 'itemsWaiting'）。1ページ目の失敗は投げる。
 * 戻り値：{ result（items を足した1ページ目）, more（1ページに収まらなかった）, complete（あなた待ちを全部読めた） }。
 */
export async function readOpenItems(readPage) {
  const first = await readPage('items', {})
  if (!first?.nextCursor || !Array.isArray(first.items)) return { result: first, more: false, complete: true }
  const idOf = (it) => String(it?.uid ?? it?.number)
  const items = new Map(first.items.map((it) => [idOf(it), it]))
  let complete = false
  try {
    const seen = new Set()
    let cursor = ''
    for (let i = 0; i < WAITING_MAX_PAGES; i++) {
      const r = await readPage('itemsWaiting', cursor ? { cursor } : {})
      if (!Array.isArray(r?.items)) break
      for (const it of r.items) items.set(idOf(it), it)
      if (!r.nextCursor) {
        complete = true
        break
      }
      cursor = r.nextCursor
      if (typeof cursor !== 'string' || !PAGE_CURSOR.test(cursor) || seen.has(cursor)) break
      seen.add(cursor)
    }
  } catch {
    // 2ページ目からの失敗：読めた分だけ出す（complete は false）。
  }
  return { result: { ...first, items: [...items.values()] }, more: true, complete }
}

/** 答えの題。Item の番号だけが入る決まった文。言葉（lang）ごとに決まった形（最初は日本語）。 */
export const subjectFor = (item, lang = 'ja') => tl(lang, 'RPGameMenu · 答え · item {item}', { item })
/** その番号の題として決まった形か（どの言葉の題でもよい）。 */
export const isSubjectFor = (subject, item) => LANGS.some((l) => subject === subjectFor(item, l.id))

/**
 * コマンドの引数を作る。形に合わない id・番号・題は投げる（何も動かさない）。
 * 最後に必ず --json を付ける。
 */
export function argsFor(name, vals = {}) {
  const model = Object.prototype.hasOwnProperty.call(COMMANDS, name) ? COMMANDS[name] : null
  if (!model) throw new Error(`unknown command: ${String(name)}`)
  const needs = (k) => model.some((a) => a.includes(`{${k}}`))
  const out = {}
  if (needs('bot')) {
    if (typeof vals.bot !== 'string' || !BOT_ID.test(vals.bot)) throw new Error(`invalid bot id for ${name}`)
    out.bot = vals.bot
  }
  if (needs('item')) {
    const n = typeof vals.item === 'number' && Number.isInteger(vals.item) ? String(vals.item) : typeof vals.item === 'string' ? vals.item : ''
    if (!ITEM_NUMBER.test(n)) throw new Error(`invalid item number for ${name}`)
    out.item = n
  }
  if (needs('subject')) {
    // 題は決まった形だけ（answerHome は --item を持たないので、題の番号を Item の番号として確かめる）。
    if (!needs('item')) {
      const n = typeof vals.item === 'number' && Number.isInteger(vals.item) ? String(vals.item) : typeof vals.item === 'string' ? vals.item : ''
      if (!ITEM_NUMBER.test(n)) throw new Error(`invalid item number for ${name}`)
      out.item = n
    }
    if (!isSubjectFor(vals.subject, out.item)) throw new Error(`unexpected subject for ${name}`)
    out.subject = vals.subject
  }
  const more = []
  if (vals.cursor !== undefined) {
    if (name !== 'itemsWaiting' || typeof vals.cursor !== 'string' || !PAGE_CURSOR.test(vals.cursor)) throw new Error(`invalid cursor for ${name}`)
    more.push('--cursor', vals.cursor)
  }
  return [
    ...model.map((a) => (a === '{bot}' ? out.bot : a === 'bot:{bot}' ? `bot:${out.bot}` : a === '{item}' ? out.item : a === '{subject}' ? out.subject : a)),
    ...more,
    '--json'
  ]
}

/** 時間切れで止めたあと、終わりの知らせを待つ時間。これを過ぎたら、終わったことにする。 */
export const KILL_GRACE_MS = 2000
/**
 * コマンドを1つ動かし、必ずいつか終わる約束にする。start(ok, no) は動かしたコマンド（child）を返す。
 * execFile の時間切れは、止める合図を送るだけで、出口（stdout）が閉じるまで知らせが来ない。Mac・Linux の orca は台本で、
 * その先のコマンドが合図を受けずに出口を持ったまま残ると、ずっと終わらない（スリープから戻ったあとなどに、見回りが止まったままになる）。
 * timeoutMs ＋ graceMs たっても終わらなければ、強く止めて「時間切れ」（killed）の失敗にする。
 */
export function guarded(timeoutMs, start, graceMs = KILL_GRACE_MS) {
  return new Promise((ok, no) => {
    let child = null
    const timer = setTimeout(() => {
      for (const s of [child?.stdout, child?.stderr, child?.stdin]) {
        try { s?.destroy?.() } catch {}
      }
      try { child?.kill?.('SIGKILL') } catch {}
      no(Object.assign(new Error('時間切れ'), { killed: true, signal: 'SIGKILL', stdout: '', stderr: '' }))
    }, timeoutMs + graceMs)
    const end = (f) => (x) => {
      clearTimeout(timer)
      f(x)
    }
    try {
      child = start(end(ok), end(no))
    } catch (e) {
      end(no)(e)
    }
  })
}

/** 本物の orca を動かす部品（テストでは使わない。まねを渡す）。 */
export function realRunners({ timeoutMs = 20_000, env, graceMs = KILL_GRACE_MS, exec = execFile } = {}) {
  const opts = (t) => ({ timeout: t, maxBuffer: 16 * 1024 * 1024, windowsHide: true, shell: false, ...(env ? { env } : {}) })
  return {
    run: (exe, args) =>
      guarded(timeoutMs, (ok, no) => {
        // 断られたコマンドも JSON を出す。それは返して、読めないときだけ失敗にする。
        return exec(exe, args, opts(timeoutMs), (err, stdout) =>
          err && (err.killed || err.signal || !String(stdout ?? '').trimStart().startsWith('{')) ? no(err) : ok(String(stdout))
        )
      }, graceMs),
    runWithInput: (exe, args, input) =>
      guarded(timeoutMs, (ok, no) => {
        const child = exec(exe, args, opts(timeoutMs), (err, stdout) => (err && !String(stdout ?? '').trim() ? no(err) : ok(String(stdout))))
        child.stdin?.on('error', () => {})
        child.stdin?.end(input)
        return child
      }, graceMs)
  }
}

/**
 * orca が動き始めなかったと言い切れる失敗か（コマンドが見つからない・動かす許しがない）。
 * これだけが「何も届いていない」。ほかの失敗（途中で落ちた・変な終わり方）は、届いたかもしれない。
 */
export function neverStarted(e) {
  const code = typeof e?.code === 'string' ? e.code : ''
  const syscall = typeof e?.syscall === 'string' ? e.syscall : ''
  return syscall.startsWith('spawn') && ['ENOENT', 'EACCES', 'EPERM', 'ENOEXEC', 'EINVAL', 'E2BIG', 'ENAMETOOLONG'].includes(code)
}

const oneLine = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)

/** 一覧の答え（result.<name>）を取り出す。配列でない・中に物（object）でないものがあれば投げる（読めなかった扱い）。 */
function listOf(result, name) {
  const xs = isObject(result) ? result[name] : undefined
  if (!Array.isArray(xs)) throw new Error(`orca: ${name} is not a list`)
  if (!xs.every(isObject)) throw new Error(`orca: ${name} has a broken entry`)
  return xs
}

/**
 * orca を読む・答えを送る。`run` と `runWithInput` は差し替えられる（テストはまねを渡す）。
 */
export function createOrca({ exe, run, runWithInput }) {
  async function read(name, vals) {
    const data = JSON.parse(await run(exe, argsFor(name, vals)))
    if (!data?.ok) throw new Error(oneLine(data?.error?.message ?? data?.error?.code ?? 'orca: response not ok'))
    return data.result
  }
  async function readItems(bot) {
    const { result, more, complete } = await readOpenItems(async (name, opts) => {
      const r = await read(name, { bot, ...opts })
      listOf(r, 'items')
      return r
    })
    return { items: result.items, more, complete }
  }
  return {
    // 一覧は形を確かめる。`ok: true` でも bots・items が配列でない（{}・null など）なら、空の一覧ではなく「読めなかった」にする。
    // 空と取り違えると、窓は全部の質問が閉じたと思い、送った記録を消してしまう。
    listBots: async () => listOf(await read('bots'), 'bots'),
    listItems: async (bot) => (await readItems(bot)).items,
    /** listItems と同じ一覧に、1ページに収まらなかったか（more）・あなた待ちを全部読めたか（complete）を付けて返す。 */
    readItems: (bot) => readItems(bot),
    // Item が無い・形がおかしいときは null（送る前の照合で「変わった」になり、送らない）。
    showItem: async (item) => {
      const it = (await read('item', { item }))?.item
      return isObject(it) ? it : null
    },
    /**
     * 答えを1回だけ送る（失敗しても自分ではやり直さない。2回届くのを防ぐため）。
     * 返り値：{ ok: true } / { ok: false, maybe: false, message }（何も届いていない）/ { ok: false, maybe: true, message }（届いたかもしれない）。
     */
    sendAnswer: async ({ bot, item, subject, body, home = false }) => {
      // 呼ばれてから orca を動かすまでに待ち（await）を入れない（desk.js が確かめた直後に送るため）。
      // home：送り先に持ち主でないボットを選んだとき（そのボットのホームのチャットへ）。
      const args = argsFor(home ? 'answerHome' : 'answer', { bot, item, subject })
      let text
      try {
        text = await runWithInput(exe, args, body)
      } catch (e) {
        if (neverStarted(e)) return { ok: false, maybe: false, message: `orca を動かせなかった（${oneLine(e?.message ?? e)}）。何も届いていない。` }
        if (e?.killed || e?.signal) return { ok: false, maybe: true, message: 'Orca が時間内に答えなかった。届いたかもしれないので、チャットを見てから考えてね。' }
        // 途中で落ちたときは、Orca が受け取ったあとかもしれない。もう一度は送らない。
        return { ok: false, maybe: true, message: `Orca が途中で止まった（${oneLine(e?.message ?? e)}）。届いたかもしれないので、チャットを見てから考えてね。` }
      }
      try {
        const data = JSON.parse(text)
        // 届いたと言えるのは ok: true だけ。届いていないと言えるのは、Orca がはっきり ok: false と断ったときだけ。
        // それ以外（{}・null・ok のない形）は、届いたかもしれない。もう一度は送らない。
        if (data && typeof data === 'object' && data.ok === true) return { ok: true }
        if (data && typeof data === 'object' && data.ok === false)
          return { ok: false, maybe: false, message: `Orca が受け取らなかった（${oneLine(data?.error?.message ?? data?.error?.code ?? '')}）。何も届いていない。` }
        return { ok: false, maybe: true, message: 'Orca の返事の形がわからなかった。届いたかもしれないので、チャットを見てから考えてね。' }
      } catch {
        return { ok: false, maybe: true, message: 'Orca の返事が読めなかった。届いたかもしれないので、チャットを見てから考えてね。' }
      }
    }
  }
}
