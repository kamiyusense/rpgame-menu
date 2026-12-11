// MP（会話の長さ）の正確な数を、Orca が PC の中に残している会話の記録帳から読む。
//
// 記録帳：Orca のデータフォルダ（Electron の userData）の agent-session-domain.db（SQLite・WAL つき）。
//   Windows：%APPDATA%/orca/   Mac：~/Library/Application Support/orca/   Linux：$XDG_CONFIG_HOME/orca/（なければ ~/.config/orca/）
// 読む所：journal_items の kind='turn' かつ context_window=1 の行の payload_json → body.contextUsage
//   （無ければ context_window=0 の kind='turn'・hidden=0 の行の新しい順で最初の有効な数。Codex 系のボットはこちらにだけ書く）
//   { used: { kind: 'report', usedTokens, windowTokens, ... } | { kind: 'estimate', usage: { inputTokens, cacheReadInputTokens, cacheCreationInputTokens, outputTokens } } | { kind: 'unknown' },
//     window: { tokens } }
// 会話の id（session_id）は、ボットの家の会話の id（orca bot chats の chats[].id。全体図の b.chat.id）と同じ。
// いまの会話の区切り（epoch）は journal_chat_state にある。その区切りのいちばん新しい turn の数を使う。
//
// 決まり：
//   - 読むだけ（readOnly で開き、1回読んだらすぐ閉じる）。書き込み・形の変更はしない。WAL の読み手は Orca の書き込みを止めない。
//   - Orca が開いている（-wal と -shm がある）記録帳だけを開く。無いときに開くと横のファイルを作ってしまうので「？」にする。
//   - 会話の中身（文・名前・パス）は読まない・残さない。取り出すのは数（使った量・窓の大きさ）だけ。
//   - 見つからない・開けない・形が違う・数がおかしいときは null（画面は「？」）。エラーは外に投げない。
//   - 読むのは MP_EVERY_MS に1回まで（Orca を遅くしない）。

import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)

/** 記録帳のファイルの名前。 */
export const BOOK_FILE = 'agent-session-domain.db'
/** 読み直す間（30秒）。 */
export const MP_EVERY_MS = 30_000
/** 一度に読む会話の数の上限（ボットの数より十分大きい）。 */
export const MP_SESSIONS_MAX = 200
/** これを超える数は「おかしい」とみなす（トークン）。 */
const TOKENS_MAX = 100_000_000
const SESSION_ID = /^[A-Za-z0-9_:-]{1,120}$/

/** いまの区切りの、いちばん新しい「会話の長さ」が入った turn（Orca の索引 journal_items_context_window に乗る形）。 */
export const MP_SQL = `SELECT i.payload_json AS p FROM journal_chat_state s
JOIN journal_items i ON i.session_id = s.session_id AND i.epoch = s.epoch
WHERE s.session_id = ? AND i.hidden = 0 AND i.context_window = 1 AND i.kind = 'turn'
ORDER BY i.sequence DESC, i.sequence_index DESC LIMIT 1`

/** 一度に見る context_window=0 の turn の数（新しい順。壊れた行・数の無い行を飛ばして探す）。 */
export const MP_TURNS_MAX = 20
/**
 * Codex 系のボットは、会話の長さを context_window=0 の turn にだけ書く。
 * context_window=1 の行が無い（または読めない）ときは、こちらの新しい順から最初の有効な数を使う。
 */
export const MP_SQL_TURNS = `SELECT i.payload_json AS p FROM journal_chat_state s
JOIN journal_items i ON i.session_id = s.session_id AND i.epoch = s.epoch
WHERE s.session_id = ? AND i.hidden = 0 AND i.context_window = 0 AND i.kind = 'turn'
ORDER BY i.sequence DESC, i.sequence_index DESC LIMIT ${MP_TURNS_MAX}`

/** Orca が教えたデータフォルダ（ORCA_USER_DATA_PATH）。無い・絶対の道でないときは ''。 */
export function userDataDir(env = process.env, platform = process.platform) {
  const dir = typeof env?.ORCA_USER_DATA_PATH === 'string' ? env.ORCA_USER_DATA_PATH.trim() : ''
  return dir && (platform === 'win32' ? win32 : posix).isAbsolute(dir) ? dir : ''
}

/**
 * 記録帳のありそうな場所（OS ごと。人の名前・フォルダを決め打ちにしない）。
 * Orca のデータフォルダは Electron の userData（appData の下の orca）。大文字の Orca も見る（Mac・Linux は区別する）。
 * Orca は裏方に自分のデータフォルダを ORCA_USER_DATA_PATH で教える。あれば、それをいちばん先に見る。
 */
export function bookCandidates(platform = process.platform, env = process.env, home = homedir()) {
  const roots = []
  if (platform === 'win32') {
    if (env.APPDATA) roots.push(env.APPDATA)
    if (home) roots.push(join(home, 'AppData', 'Roaming'))
  } else if (platform === 'darwin') {
    if (home) roots.push(join(home, 'Library', 'Application Support'))
  } else {
    if (env.XDG_CONFIG_HOME) roots.push(env.XDG_CONFIG_HOME)
    if (home) roots.push(join(home, '.config'))
  }
  const told = userDataDir(env, platform)
  const out = told ? [join(told, BOOK_FILE)] : []
  for (const r of roots) for (const name of ['orca', 'Orca']) {
    const f = join(r, name, BOOK_FILE)
    if (!out.includes(f)) out.push(f)
  }
  return out
}

/**
 * 候補のうち、あるファイル（いちばん新しく変わったもの）。なければ null。
 * 横のファイル（-wal と -shm）がそろっているもの（Orca が開いている記録帳）だけを選ぶ。
 * 横のファイルが無いときに開くと、SQLite が読むだけでも -wal・-shm を作ってしまうので開かない。
 */
export function findBook(candidates, stat = statSync) {
  let best = null
  const isFile = (f) => {
    try { return stat(f).isFile() } catch { return false }
  }
  for (const f of candidates) {
    try {
      const s = stat(f)
      if (!s.isFile() || s.size <= 0 || !isFile(f + '-wal') || !isFile(f + '-shm')) continue
      if (!best || s.mtimeMs > best.at) best = { file: f, at: s.mtimeMs }
    } catch {}
  }
  return best ? best.file : null
}

const tokens = (x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= TOKENS_MAX ? Math.round(x) : null)

/**
 * payload_json の文字から { used, max } を取り出す。読めなければ null。
 *   used：report なら usedTokens。estimate なら入力＋キャッシュ読み＋キャッシュ作り＋出力の合計。
 *   max：window.tokens（なければ report の windowTokens）。なければ null（画面は せってい の値を使う）。
 */
export function mpOfPayload(text) {
  if (typeof text !== 'string' || text.length > 1_000_000) return null
  let j
  try { j = JSON.parse(text) } catch { return null }
  const c = j?.body?.contextUsage
  if (!isObject(c) || !isObject(c.used)) return null
  let used = null
  if (c.used.kind === 'report') used = tokens(c.used.usedTokens)
  else if (c.used.kind === 'estimate' && isObject(c.used.usage)) {
    const u = c.used.usage
    const parts = ['inputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens', 'outputTokens'].map((k) => (u[k] === undefined ? 0 : tokens(u[k])))
    used = parts.some((n) => n === null) ? null : tokens(parts.reduce((a, b) => a + b, 0))
  }
  if (used === null) return null
  const w = tokens(c.window?.tokens) ?? (c.used.kind === 'report' ? tokens(c.used.windowTokens) : null)
  const max = w !== null && w >= 1000 ? w : null
  // 上限があるのに使った量が上限の2倍を超えるのは、おかしい数。
  if (max !== null && used > max * 2) return null
  return { used, max }
}

/**
 * node:sqlite を開く係（なければ null。古い Orca・Node でも止まらない）。
 * load は node:sqlite を読み込む所（テストは「使えない環境」のまねを渡す）。読み込めない・DatabaseSync が無いときは null。
 */
export async function sqliteOpener(load = () => import('node:sqlite')) {
  try {
    const { DatabaseSync } = await load()
    if (typeof DatabaseSync !== 'function') return null
    return (file) => new DatabaseSync(file, { readOnly: true })
  } catch {
    return null
  }
}

/**
 * 記録帳を1回だけ読む（読むだけで開き、読んだらすぐ閉じる）。
 * 戻り値：Map（会話の id → { used, max }）。記録帳が開けない・形が違うときは null（全部「？」）。
 * open(file)：{ prepare(sql) → { get(id) }, close() } を返す（テストは作り物を渡せる）。
 */
export function readBook(file, ids, open) {
  if (!file || typeof open !== 'function') return null
  let db = null
  try {
    db = open(file)
    const st = db.prepare(MP_SQL)
    let turns = null
    const fallback = (id) => {
      turns ??= db.prepare(MP_SQL_TURNS)
      const rows = typeof turns.all === 'function' ? turns.all(id) : [turns.get(id)]
      for (const row of (Array.isArray(rows) ? rows : []).slice(0, MP_TURNS_MAX)) {
        const v = mpOfPayload(row?.p)
        if (v) return v
      }
      return null
    }
    const out = new Map()
    for (const id of ids) {
      const v = mpOfPayload(st.get(id)?.p) ?? fallback(id)
      if (v) out.set(id, v)
    }
    return out
  } catch {
    return null
  } finally {
    try { db?.close() } catch {}
  }
}

/**
 * MP の読み係。get()：いま持っている Map（会話の id → { used, max }）か null。
 * refresh(ids)：MP_EVERY_MS たっていて、見る会話があれば読み直す。値が変わったら true。
 * 失敗したときは null（古い数を出したままにしない）。失敗のあとも間をあける。
 *   files：() => 候補の場所の列。open：開く係（なければ node:sqlite を読むだけで使う）。
 *   loadSqlite：node:sqlite を読み込む所（使えない環境では null の開く係になり、MP は「？」のまま。落ちない）。
 */
export function createMpBook({ files = () => bookCandidates(), open = null, stat = statSync, now = () => Date.now(), everyMs = MP_EVERY_MS, loadSqlite = undefined } = {}) {
  let value = null
  let text = 'null'
  let at = -Infinity
  let busy = null
  let opener = open
  const set = (next) => {
    const t = JSON.stringify(next ? [...next.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) : null)
    if (t === text) return false
    text = t
    value = next
    return true
  }
  const refresh = (ids) => {
    const want = [...new Set((Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string' && SESSION_ID.test(x)))].slice(0, MP_SESSIONS_MAX)
    if (busy) return busy
    if (!want.length) return Promise.resolve(now() - at < everyMs ? false : set(null))
    if (now() - at < everyMs) return Promise.resolve(false)
    at = now()
    const p = (async () => {
      try {
        const list = (() => { try { return files() } catch { return [] } })()
        const file = findBook(Array.isArray(list) ? list : [], stat)
        if (!file) return set(null)
        opener ??= await sqliteOpener(loadSqlite)
        return set(readBook(file, want, opener))
      } catch {
        return set(null)
      }
    })()
    busy = p
    void p.finally(() => { if (busy === p) busy = null })
    return p
  }
  return { get: () => value, refresh }
}

/**
 * パーティの様子のボットに MP（使った量 mp・記録帳の上限 mpMax）を付ける。
 * ボットの家の会話（chat）の数が読めなければ mp・mpMax は null（画面は「？」・上限は せってい）。
 */
export function withMp(out, book) {
  if (!Array.isArray(out?.bots)) return out
  return {
    ...out,
    bots: out.bots.map((b) => {
      const v = book && typeof b?.chat === 'string' ? book.get(b.chat) : null
      return { ...b, mp: v ? v.used : null, mpMax: v && v.max !== null ? v.max : null }
    })
  }
}
