// 見張りの中身：数秒ごとに全ボットの Item を読み、ユーザー待ちのカードを持つ。答えは確かめてから1回だけ送る。
// 手本：Regia（src/worker.ts の scegli・invia・dimenticaChiuse）。

import * as realFs from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { BOT_ID } from './orca.js'
import { runPool } from './zu.js'
import { KEY, RECORD_KEY, VERSION, answerMessage, cardsFrom, cleanAnswerText, cleanLine, isLegacyRecord, keyOfRecord, lowerBot, openPrefix, questionsOf, recordKey } from './norma.js'

const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const copy = (o) => JSON.parse(JSON.stringify(o))

/**
 * （いまの保存は patch：触るキーだけ。これは前の保存のしかたで、窓はもう使わない。）
 * 3つを見比べてまとめる：theirs（いまのファイル）に、mine（この窓の記録）のうち base（この窓が前に見たファイル）から
 * 変えた所だけを重ねる。ほかの窓（プラグイン版・単独版）が書いた記録は消さない。
 */
export function mergeRecord(theirs, mine, base) {
  const out = { ...theirs }
  for (const k of new Set([...Object.keys(mine), ...Object.keys(base)])) {
    if (same(mine[k], base[k])) continue
    if (k in mine) out[k] = mine[k]
    else delete out[k]
  }
  return out
}

/** ほかの窓がもう送った・送っている（save の claim で見つけた）。 */
export class AlreadyClaimed extends Error {
  constructor(entry) {
    super('ほかの画面がこの質問にもう送った（送っている）')
    this.code = 'ALREADY'
    this.entry = entry
  }
}

/**
 * 記録への変更（キーごと）を当てる。edits は { key, value, expect?, ifAbsent? } の並び。
 *   - value が null なら消す。ほかは置く。
 *   - expect があれば、いまの値がそれと同じときだけ（ほかの窓が変えていたら触らない）。
 *   - ifAbsent なら、まだないときだけ置く。
 * 当てたら true（何か変わった）。
 */
export function applyEdits(record, edits) {
  let changed = false
  for (const e of edits) {
    if (e.ifAbsent && e.key in record) continue
    if (e.expect !== undefined && !same(record[e.key], e.expect)) continue
    if (e.value === null) {
      if (!(e.key in record)) continue
      delete record[e.key]
    } else {
      if (same(record[e.key], e.value)) continue
      record[e.key] = copy(e.value)
    }
    changed = true
  }
  return changed
}

/** そのプロセスが生きているか。分からないときは「生きている」（ロックを奪わない側）。 */
export function pidAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e?.code !== 'ESRCH'
  }
}

// このプロセスがいま持っているロックの印（同じプロセスの番号で残ったロックが、いまのものか前のプロセスのものかを見分ける）。
const heldTokens = new Set()

/**
 * これより古いロックは、残されたものとみなして回収する（10分）。
 * ロックを持つのは、記録を1回書きかえる間だけ（ふつう1秒もかからない）。10分たっても残っているロックは、
 * 持ち主が終わったあと、同じ番号を別のプロセスが使っている（番号の使い回し）か、書いている途中で落ちて中身が空のまま残ったもの。
 * どちらも前は外せず、Orca を立て直しても答えを送れないままになっていた。
 */
export const LOCK_STALE_MS = 10 * 60 * 1000
/** 記録の置き場は自分だけが読める形で作る（フォルダ 0o700・ファイル 0o600。Windows では OS が無視する）。 */
export const RECORD_DIR_MODE = 0o700
export const RECORD_FILE_MODE = 0o600
/**
 * 記録の置き場を、あとからでも本人だけにそろえる（前の版が作ったフォルダ・途中で落ちて残った一時ファイルは、広い権限のままのことがある）。
 * できなくても止めない（権限を持たない置き場もある）。Windows では何もしない（OS が無視する）。
 */
async function tighten(fs, p, mode, platform) {
  if (platform === 'win32' || typeof fs.chmod !== 'function') return
  await fs.chmod(p, mode).catch(() => {})
}
/** 記録のフォルダの名前（このプラグインの専用フォルダ。権限をそろえるのはこの名前のときだけ）。 */
const RECORD_DIR_NAME = 'rpg-party-menu'

/** link（名前をもう1つ付ける）が使えない置き場（exFAT・一部のネットワークの置き場など）で返るエラー。 */
const NO_LINK = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK'])
/** 送信の許可が取り消されたときの文。画面の辞書（public/i18n）の鍵と同じ文にしておく（辞書に無い言葉では、この文のまま出る）。 */
export const REVOKED_MESSAGE = '送信の許可が取り消された。何も送っていない。'

/**
 * 送った答えの記録をファイルに置く（窓を立て直しても2回送らない）。
 * プラグイン版と単独版は同じファイルを使う（どちらから送っても、もう片方は2回送らない）。
 *   - 書くのは patch(edits, { claim }) だけ：ロックを取る → いまのファイルを読む → 触るキー（edits）だけ照らして変える → 書く → ロックを返す。
 *     手元の記録を丸ごと書かないので、ほかの窓の記録を消したり巻き戻したりしない。
 *     返すのは書いたあとのファイルの記録（ボット id は小文字にそろえたもの）。窓はそれを自分の記録にする。
 *   - claim(いまのファイルの記録) が記録を返したら、ほかの窓がもう送った（送っている）：書かずに AlreadyClaimed を投げる。
 *     ロックの中で見て書くので、2つの窓が同時に送ろうとしても、片方だけが「送っている」を置ける。
 *   - ロックは `<path>.lock`。中身は持ち主のプロセスの番号・印・作った時刻。中身ごと一度に作る（中身のないロックはできない）。
 *     持ち主のプロセスが生きている間・持ち主が分からない間は、時間が少したっただけでは奪わない。
 *     取れなければ投げる（送らない）。持ち主のプロセスが終わっていたら外す。
 *     作ってから staleMs（10分）を過ぎたロックは、残されたものとして回収する（番号の使い回し・中身が空のまま残ったロック）。
 *     このプロセスがいま持っているロックは、どれだけ古くても外さない。
 *     link が使えない置き場では、名前を「無ければ作る」（wx）で取る（中身は作ったすぐあとに入る。空に見える間は奪われない）。
 *   - フォルダは 0o700、記録・ロック・取り込みの印のファイルは 0o600 で作る（ほかの人から読めない形）。
 * imports：前の保存先（ファイルのパス、または { id, read }）。送る前に1回だけ、まだないキーを取り込む。
 *   取り込んだ印は `<path>.imported.json` に残す（片づけた記録を毎回戻さない）。読めない・壊れていれば投げる（送らない）。
 * `legacy` は imports と同じ（前の名前）。
 * 保存は1つずつ順に行う。
 * `fs` はテストで差し替える（link のないまねは、ロックなし：1つの窓の中だけのテスト用）。
 */
export function fileStore(path, fs = realFs, { imports = [], legacy = [], waitMs = 5000, alive = pidAlive, staleMs = LOCK_STALE_MS, now = () => Date.now(), platform = process.platform } = {}) {
  let chain = Promise.resolve()
  const sources = [...legacy, ...imports]
    .map((x) => (typeof x === 'string' ? { id: 'file:' + x, read: () => readOne(x) } : x))
    .filter((x) => x.id !== 'file:' + path)
  let imported = sources.length === 0
  const marker = path + '.imported.json'
  // 1つのファイルを読む。ないときは null。読めない・壊れている・形がちがうときは投げる（空とみなすと2回送ってしまう）。
  async function readOne(p) {
    let raw
    try {
      raw = await fs.readFile(p, 'utf8')
    } catch (e) {
      if (e?.code === 'ENOENT') return null
      throw new Error(`送った記録を読めない（${e?.code ?? e?.message ?? e}）`)
    }
    let data
    try {
      data = JSON.parse(raw)
    } catch {
      throw new Error('送った記録が壊れている（JSON として読めない）')
    }
    return checkRecord(data)
  }
  const current = async () => (await readOne(path)) ?? {}
  /** 置き場のフォルダを作る。専用フォルダなら、本人だけにそろえる（1回だけ）。 */
  let tightened = false
  const ensureDir = async (p) => {
    await fs.mkdir(dirname(p), { recursive: true, mode: RECORD_DIR_MODE })
    if (tightened || basename(dirname(p)) !== RECORD_DIR_NAME) return
    tightened = true
    await tighten(fs, dirname(p), RECORD_DIR_MODE, platform)
  }
  /**
   * 途中で落ちた画面が残した、ロック用の一時ファイル（<記録>.lock.<番号>.<印>・<記録>.lock.dead.<番号>.<印>）を片づける。
   * ロックの中で、1回だけ。staleMs より古いものだけ。記録・ロック・取り込みの印には触らない。失敗しても止めない。
   */
  let swept = false
  const sweep = async () => {
    if (swept) return
    swept = true
    if (typeof fs.readdir !== 'function') return
    try {
      const head = basename(path) + '.lock.'
      for (const name of await fs.readdir(dirname(path))) {
        if (!name.startsWith(head) || !/^(?:dead\.)?\d{1,10}\.[a-z0-9-]{1,40}$/.test(name.slice(head.length))) continue
        const p = join(dirname(path), name)
        if (tooOld(await fileTime(p))) await fs.unlink(p).catch(() => {})
      }
    } catch {}
  }

  // ---- ロック ----
  /** ロックの中身から持ち主を読む。形がちがえば null（分からない）。at は作った時刻（読めなければ null）。 */
  const ownerOf = (text) => {
    const m = /^(\d{1,10}) (\S+)(?: (\S+))?/.exec(String(text))
    if (!m) return null
    const at = m[3] ? Date.parse(m[3]) : NaN
    return { pid: Number(m[1]), token: m[2], at: Number.isFinite(at) ? at : null }
  }
  /** 古すぎる（作ってから staleMs を過ぎた）か。時刻が分からない・これから先の時刻なら「古くない」（奪わない側）。 */
  const tooOld = (at) => typeof at === 'number' && Number.isFinite(at) && now() - at > staleMs
  /**
   * 残っているロックを外してよいか。fileAt はロックのファイルが最後に書かれた時刻（分からなければ null）。
   *   - このプロセスの番号：このプロセスがいま持っていなければ外す（持っていれば、どれだけ古くても外さない）。
   *   - 持ち主のプロセスが終わっている：外す。
   *   - 持ち主のプロセスは生きているが、作ってから staleMs を過ぎた：残されたものとして外す（番号の使い回し）。
   *   - 持ち主が分からない（中身が空・形がちがう）：ファイルが staleMs より古いときだけ外す（書いている途中かもしれないので、新しい間は待つ）。
   */
  const abandoned = (text, fileAt = null) => {
    const o = ownerOf(text)
    if (!o || o.pid <= 0) return tooOld(fileAt)
    if (o.pid === process.pid) return !heldTokens.has(o.token)
    if (!alive(o.pid)) return true
    return tooOld(o.at ?? fileAt)
  }
  /** ロックのファイルが最後に書かれた時刻。分からなければ null。 */
  const fileTime = async (p) => {
    if (typeof fs.stat !== 'function') return null
    try {
      const t = (await fs.stat(p)).mtimeMs
      return Number.isFinite(t) ? t : null
    } catch {
      return null
    }
  }
  async function withLock(fn) {
    if (typeof fs.link !== 'function') return fn()
    await ensureDir(path)
    const lock = path + '.lock'
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    // 中身：持ち主のプロセスの番号・印・作った時刻（古いロックを回収するときに見る）。
    const text = `${process.pid} ${token} ${new Date(now()).toISOString()}`
    // 中身を書いた一時ファイルを作り、ロックの名前へ link する（名前があれば EEXIST）。中身ごと一度に現れる。
    const tmp = `${lock}.${process.pid}.${token}`
    await fs.writeFile(tmp, text, { encoding: 'utf8', mode: RECORD_FILE_MODE })
    const start = Date.now()
    try {
      for (;;) {
        let got = false
        try {
          await fs.link(tmp, lock)
          got = true
        } catch (e) {
          if (e?.code !== 'EEXIST' && !NO_LINK.has(e?.code)) throw new Error(`送った記録のロックを作れない（${e?.code ?? e?.message ?? e}）`)
          // EPERM など：link が使えない置き場かもしれない（Windows で、消している途中のロックを作ろうとしたときも EPERM）。
          // 名前を「無ければ作る」（wx）で取ってみる。もうあれば EEXIST（ほかの画面が持っている）。
          if (e?.code !== 'EEXIST') {
            try {
              await fs.writeFile(lock, text, { encoding: 'utf8', flag: 'wx', mode: RECORD_FILE_MODE })
              got = true
            } catch (e2) {
              // EEXIST：もうある。EPERM・EBUSY・EACCES：Windows で消している途中。どれも待ってからもう一度。
              if (!['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(e2?.code)) throw new Error(`送った記録のロックを作れない（${e2?.code ?? e2?.message ?? e2}）`)
            }
          }
        }
        if (got) {
          heldTokens.add(token)
          break
        }
        let seen = null
        try {
          seen = await fs.readFile(lock, 'utf8')
        } catch (e) {
          if (e?.code !== 'ENOENT') seen = null // 読めない：持ち主が分からない（奪わない）
        }
        if (seen !== null && abandoned(seen, await fileTime(lock))) await takeOver(lock, seen)
        if (Date.now() - start > waitMs) throw new Error(`送った記録のロックを取れない（ほかの画面が使っている：${lock}）`)
        await pause(15)
      }
    } finally {
      await fs.unlink(tmp).catch(() => {})
    }
    try {
      await sweep()
      return await fn()
    } finally {
      heldTokens.delete(token)
      // 自分のロックのときだけ返す（ほかの窓のロックは消さない）。Windows では一瞬消せないことがあるので、何回か試す
      // （残ると、この窓が生きている間ほかの窓が送れない）。
      for (let i = 0; i < 20; i++) {
        try {
          if ((await fs.readFile(lock, 'utf8')) === text) await fs.unlink(lock)
          break
        } catch (e) {
          if (e?.code === 'ENOENT') break
          await pause(15)
        }
      }
    }
  }
  /**
   * 持ち主のいないロックを外す。名前を変えてから中身を見直し、見ていたものと違えば（その間にほかの窓が取り直した）元へ戻す。
   */
  async function takeOver(lock, seen) {
    const aside = `${lock}.dead.${process.pid}.${Math.random().toString(36).slice(2, 10)}`
    try {
      await fs.rename(lock, aside)
    } catch {
      return // ちょうど消えた・ほかの窓が外した
    }
    let got = null
    try {
      got = await fs.readFile(aside, 'utf8')
    } catch {}
    if (got !== seen) {
      // 生きているかもしれないロックを外してしまった：元の名前へ戻す（戻せなければ、もう新しいロックがある）。
      // link が使えない置き場では、同じ中身で「無ければ作る」（新しいロックがあれば何もしない）。
      await fs.link(aside, lock).catch(async (e) => {
        if (e?.code === 'EEXIST' || got === null) return
        await fs.writeFile(lock, got, { encoding: 'utf8', flag: 'wx', mode: RECORD_FILE_MODE }).catch(() => {})
      })
    }
    await fs.unlink(aside).catch(() => {})
  }

  // ---- 書く ----
  // いつも一時ファイル（<to>.tmp）に書いてから置き換える（書いている途中で落ちても、元のファイルは壊れない）。
  async function write(text, to = path) {
    await ensureDir(to)
    const tmp = to + '.tmp'
    // flush＝中身がディスクに届いてから名前を替える（替えた直後に電源が落ちても、空の記録にならない）。
    //   残っていた一時ファイルに書いたときは mode が効かないので、名前を替える前に権限をそろえる。
    await fs.writeFile(tmp, text, { encoding: 'utf8', mode: RECORD_FILE_MODE, flush: true })
    await tighten(fs, tmp, RECORD_FILE_MODE, platform)
    // Windows では、ほかの窓が読んでいる一瞬だけ置き換えに失敗することがある。少し待って何回か。
    for (let i = 0; ; i++) {
      try {
        return await fs.rename(tmp, to)
      } catch (e) {
        if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e?.code)) throw e
        await pause(15)
      }
    }
  }
  /** 前の保存先を、まだ取り込んでいなければ取り込む（ロックの中で呼ぶ）。 */
  async function importOnce() {
    if (imported) return
    let done = []
    try {
      done = JSON.parse(await fs.readFile(marker, 'utf8'))
    } catch (e) {
      if (e?.code !== 'ENOENT') throw new Error(`送った記録の取り込みの印を読めない（${e?.code ?? e?.message ?? e}）`)
    }
    if (!Array.isArray(done)) throw new Error('送った記録の取り込みの印の形がおかしい')
    const todo = sources.filter((s) => !done.includes(s.id))
    if (todo.length) {
      const now = await current()
      const have = new Set(Object.keys(lowerRecord(now).record))
      for (const s of todo) {
        let got
        try {
          got = await s.read()
        } catch (e) {
          throw new Error(`前の送った記録（${s.id}）を読めない（${String(e?.message ?? e).slice(0, 120)}）`)
        }
        for (const [k, v] of Object.entries(lowerRecord(checkRecord(got ?? {})).record)) {
          if (have.has(k)) continue
          now[k] = v
          have.add(k)
        }
      }
      await write(JSON.stringify(now, null, 2))
      // 取り込みの印も一時ファイル経由で（書いている途中で落ちて印が壊れると、次から送れなくなる）。
      await write(JSON.stringify([...done, ...todo.map((s) => s.id)]), marker)
    }
    imported = true
  }
  const queue = (fn) => {
    const p = chain.then(fn)
    chain = p.catch(() => {})
    return p
  }
  /** 前の保存先をまだ取り込んでいなければ、ロックの中で取り込む。 */
  const ready = () => (imported ? Promise.resolve() : withLock(importOnce))
  return {
    // ファイルがまだないときだけ空の記録。読めない・壊れている・形がちがうときは投げる（空とみなすと2回送ってしまう）。
    load() {
      return queue(async () => {
        await ready()
        return current()
      })
    },
    /** 触るキーだけ変える（上の説明）。書いたあとのファイルの記録（小文字にそろえたもの）を返す。 */
    patch(edits, { claim } = {}) {
      const list = copy(edits)
      return queue(() =>
        withLock(async () => {
          await importOnce()
          const theirs = await current()
          if (claim) {
            const taken = claim(lowerRecord(theirs).record)
            if (taken) throw new AlreadyClaimed(taken)
          }
          if (applyEdits(theirs, list)) await write(JSON.stringify(theirs, null, 2))
          return lowerRecord(theirs).record
        })
      )
    },
    /** いまのファイルの記録を、この窓の記録（obj）にする（obj をその場で書きかえる）。 */
    pull(obj) {
      return queue(async () => {
        await ready()
        replaceRecord(obj, lowerRecord(await current()).record)
      })
    }
  }
}

/** obj の中身を next と同じにする（同じオブジェクトのまま）。 */
export function replaceRecord(obj, next) {
  for (const k of Object.keys(obj)) if (!(k in next)) delete obj[k]
  for (const [k, v] of Object.entries(next)) obj[k] = v
  return obj
}

/**
 * 送った答えの記録を、プラグインの保存場所（Orca の storage:own）に置く。`fileStore` と同じ形（load・save）。
 * `storage` は裏方の `orca.storage`（get・set）。値は JSON のまま1つの鍵に置く。
 * 読めない・形がちがうときは投げる（空とみなすと2回送ってしまう）。まだ何も置いていない（null）ときだけ空。
 * 保存は1つずつ順に行う。中身は呼ばれたときの形で書く（あとで変えられても、書くのは呼んだときのもの）。
 */
export function orcaStore(storage, key = 'sent') {
  let chain = Promise.resolve()
  return {
    async load() {
      let data
      try {
        data = await storage.get(key)
      } catch (e) {
        throw new Error(`送った記録を読めない（${e?.code ?? e?.message ?? e}）`)
      }
      if (data === null || data === undefined) return {}
      return checkRecord(JSON.parse(JSON.stringify(data)))
    },
    save(obj) {
      const value = JSON.parse(JSON.stringify(obj))
      const p = chain.then(() => storage.set(key, value))
      chain = p.catch(() => {})
      return p
    }
  }
}

const STATES = new Set(['sent', 'maybe', 'sending'])

/** 送った記録の形を確かめる。1つでもおかしければ投げる（記録が信用できないときは送らない）。 */
export function checkRecord(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('送った記録の形がおかしい')
  for (const [k, v] of Object.entries(data)) {
    const ok =
      RECORD_KEY.test(k) &&
      v !== null &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      STATES.has(v.state) &&
      (v.kind === 'choice' || v.kind === 'text') &&
      Number.isFinite(v.at)
    if (!ok) throw new Error('送った記録の形がおかしい')
  }
  return data
}

/**
 * その質問の版のカードへの記録。質問の版つきの記録（`<鍵>#<質問の版>`）を見る。
 * 質問の版のない古い形の記録（`<鍵>`・`<鍵>@<表示の版>`）がまだあれば、どの版にも効かせる（送らない側）。
 * 古い形の記録は、窓が Item を読んだときに、いま開いている質問の版へ結びつけ直す（readAll）。
 */
export function markFor(s, key, qv) {
  if (!s) return undefined
  key = lowerBot(key)
  const m = s[recordKey(key, qv)]
  if (m) return m
  for (const [k, v] of Object.entries(s)) if (isLegacyRecord(k) && keyOfRecord(k) === key) return v
  return undefined
}

/**
 * 記録の鍵のボット id を小文字にそろえる。前のコードが大文字の id で書いた記録も、小文字の鍵で効かせる。
 * 小文字の鍵と大文字の鍵が両方あれば、小文字の鍵のものを残す（どちらも送らない側の記録）。
 */
export function lowerRecord(data) {
  const record = {}
  let moved = false
  for (const [k, v] of Object.entries(data)) if (lowerBot(k) === k) record[k] = v
  for (const [k, v] of Object.entries(data)) {
    if (lowerBot(k) === k) continue
    moved = true
    if (!(lowerBot(k) in record)) record[lowerBot(k)] = v
  }
  return { record, moved }
}

export function memoryStore(init = {}) {
  let data = { ...init }
  return { load: async () => ({ ...data }), save: async (o) => void (data = { ...o }), peek: () => data }
}

/**
 * @param {{ orca: ReturnType<import('./orca.js').createOrca>, store?: ReturnType<typeof memoryStore>, now?: () => number, log?: (s: string) => void }} x
 */
// lang（呼ぶたびに今の言葉を返す）。ボットへ送る答えの文を、その言葉で書く。
export function createDesk({ orca, store = memoryStore(), now = () => Date.now(), log = () => {}, parallel = 1, lang = () => 'ja' }) {
  let cards = []
  // 最後に読めたボットの一覧（id と名前だけ。全体図を読み終わる前に、画面へ先に出す）。
  let botList = []
  // 小文字の id → 一覧が返したままの id（送り先に選んだボットへ送るとき）。
  let botIds = new Map()
  // カード → そのカードを作ったときの、画面で切る前のボット名。送る直前の照合で、版を全文から作り直すのに使う。
  // カードごとに持ち、読み直しても前のカードの分は消さない（送る途中で持っているカードにも効く）。カードがあるのに名前が無いことはない（画面で切った名前へは戻さない）。
  const fullNames = new WeakMap()
  let readAt = null
  let error = null
  let partial = false
  let sent = null // 記録の鍵（<カードの鍵>#<質問の版>）→ { kind, o?, at, state: 'sent' | 'maybe' | 'sending' }
  const inFlight = new Map() // 記録の鍵（質問の版つき）→ 送っている途中の Promise
  let reading = null
  let loading = null // 記録を読んでいる途中の Promise（重なった読み込みは同じものを待つ）
  let recordError = null

  /**
   * 送った記録。最初の1回だけ読む（重なって呼ばれても読むのは1回。遅れた読み込みが新しい記録を上書きしない）。
   * 読めなかったら投げる。記録は持たないので、何も保存しない（ファイルの記録を空で上書きしない）。次に呼ばれたら読み直す。
   */
  function sentMap() {
    if (sent) return Promise.resolve(sent)
    if (!loading) {
      loading = Promise.resolve()
        .then(() => store.load())
        .then(async (data) => {
          const { record, moved } = lowerRecord(checkRecord(data))
          sent = record
          recordError = null
          if (moved) {
            // ファイルに大文字のボット id の鍵が残っていた：小文字の鍵へ付け替えたものを書く（送らないまま）。
            // 書けなくても、窓の中では付け替えてあり、次に読むときもまた付け替える。
            const edits = []
            for (const [k, v] of Object.entries(data)) {
              if (lowerBot(k) === k) continue
              edits.push({ key: lowerBot(k), value: v, ifAbsent: true }, { key: k, value: null, expect: v })
            }
            try {
              await put(edits)
            } catch (e) {
              log('save after lowercasing: ' + String(e?.message ?? e).slice(0, 200))
            }
          }
          return sent
        })
        .catch((e) => {
          recordError = String(e?.message ?? e).slice(0, 200)
          log('record: ' + recordError)
          throw new Error(recordError)
        })
        .finally(() => (loading = null))
    }
    return loading
  }

  /**
   * 記録を変える：触るキーと変更（edits、applyEdits の形）だけを置き場へ渡す。
   *   - 置き場が patch を持つ（記録ファイルを分け合う fileStore）：置き場がロックの中で、いまのファイルのそのキーだけ変える。
   *     書いたあとのファイルの記録を、この窓の記録にする。失敗したら投げる（窓の記録は変えない）。
   *   - patch のない置き場（1つの窓だけのもの）：窓の記録に当ててから、窓の記録を保存する。失敗したら投げる（当てたまま）。
   */
  async function put(edits, opts) {
    const s = sent
    if (store.patch) {
      replaceRecord(s, await store.patch(edits, opts))
      return
    }
    if (opts?.claim) {
      const taken = opts.claim(s)
      if (taken) throw new AlreadyClaimed(taken)
    }
    applyEdits(s, edits)
    await store.save(s)
  }

  const untrusted = () =>({ status: 'error', message: `送った記録を読めない。2回送らないように、いまは何も送らない。（${recordError ?? '?'}）` })

  async function readAll() {
    const started = now()
    const bots = await orca.listBots()
    const itemsByBot = {}
    // 一覧が1ページに収まらなかったボット（送った記録を片づけない）と、あなた待ちを全部は読めなかったか。
    const long = new Set()
    let cut = false
    // ボットごとの Item は同時に parallel 個まで読む（ふだんは1つずつ。プラグインは並べて読む）。
    await runPool(
      bots.map((b) => async () => {
        try {
          const r = orca.readItems ? await orca.readItems(b.id) : { items: await orca.listItems(b.id) }
          itemsByBot[b.id] = r.items
          if (r.more) long.add(String(b.id).toLowerCase())
          if (r.complete === false) {
            cut = true
            log(`items ${b?.name ?? b?.id}: 一部しか読めない`)
          }
        } catch (e) {
          // 1つのボットが読めなくても、ほかは出す。
          log(`items ${b?.name ?? b?.id}: ${e?.message ?? e}`)
          itemsByBot[b.id] = null
        }
      }),
      parallel
    )
    const next = cardsFrom(bots, itemsByBot)
    botList = bots.filter((b) => BOT_ID.test(String(b?.id ?? ''))).map((b) => ({ id: String(b.id).toLowerCase(), name: String(b?.name ?? '') }))
    botIds = new Map(bots.filter((b) => BOT_ID.test(String(b?.id ?? ''))).map((b) => [String(b.id).toLowerCase(), String(b.id)]))
    // もう開いていない質問の記録は忘れる（読めなかったボットの分は残す）。読み始める前に送ったものだけ。
    cards = next
    const names = new Map(bots.map((b) => [String(b?.id ?? '').toLowerCase(), b?.name]))
    for (const c of next) fullNames.set(c, names.get(c.bot.id.toLowerCase()))
    readAt = now()
    error = null
    partial = cut || Object.values(itemsByBot).some((v) => v === null)
    // 記録が読めないときは、古い記録の片づけをしない（何も保存しない）。カードは出す。
    let s
    try {
      s = await sentMap()
    } catch {
      return cards
    }
    // ほかの窓（プラグイン版・単独版）が同じ記録ファイルに書いた「送った」を取り込む（画面に出すため。送る直前はロックの中でもう一度見る）。
    if (store.pull) {
      try {
        await store.pull(s)
      } catch (e) {
        log('pull: ' + String(e?.message ?? e).slice(0, 200))
        return cards
      }
    }
    const open =new Set(next.map((c) => openPrefix(c.key).toLowerCase()))
    const nowQv = new Map(next.map((c) => [c.key, c.qv]))
    const unread = new Set(Object.keys(itemsByBot).filter((id) => itemsByBot[id] === null).map((id) => id.toLowerCase()))
    // id の形がおかしいボットが一覧にいたら、どの記録がそのボットのものか分からない。今回は記録を片づけない。
    if (bots.some((b) => !BOT_ID.test(String(b?.id ?? '')))) return cards
    // 片づけは触るキーだけ渡す。ほかの窓がその間に変えた記録には触らない（expect：見たときと同じときだけ消す）。
    const edits = []
    for (const [k, v] of Object.entries(s)) {
      if (inFlight.has(k) || !(v?.at < started)) continue
      const owner = k.slice(0, 36).toLowerCase()
      if (unread.has(owner)) continue
      // 一覧が1ページに収まらなかったボットは、ページを読む間に Item の順が動いて見落とすことがある。
      //   見えないだけの質問を「閉じた」と取り違えると2回送れてしまうので、片づけない。
      if (long.has(owner) && !open.has(openPrefix(k).toLowerCase())) continue
      if (!open.has(openPrefix(k).toLowerCase())) {
        // 質問が閉じた：どの版の記録も忘れる。
        edits.push({ key: k, value: null, expect: v })
        continue
      }
      const key = keyOfRecord(k)
      const qv = nowQv.get(key)
      if (qv === undefined) continue
      if (isLegacyRecord(k)) {
        // 古い形の記録（質問の版が分からない）：いま開いている質問の版へ結びつけ直す（送らない側）。
        // 前のコードは、そのとき画面に出ていた版へしか送らないので、たいていは今の版。以後、質問が変わったら新しい版へは送れる。
        edits.push({ key: recordKey(key, qv), value: v, ifAbsent: true }, { key: k, value: null, expect: v })
      } else if (k !== recordKey(key, qv)) {
        // 同じ質問の古い版の記録：質問が新しい版に変わったので、もう要らない（ボットが聞き直したものには答えてよい）。
        edits.push({ key: k, value: null, expect: v })
      }
    }
    if (edits.length) await put(edits)
    return cards
  }

  /** 1回ずつ読む。読んでいる途中に呼ばれたら、その読み終わりを待つ。 */
  function refresh() {
    if (!reading) {
      reading = readAll()
        .catch((e) => {
          error = String(e?.message ?? e).slice(0, 200)
          log('read: ' + error)
          return cards
        })
        .finally(() => (reading = null))
    }
    return reading
  }

  async function view() {
    let s = null
    try {
      s = await sentMap()
    } catch {}
    return {
      readAt,
      error,
      partial,
      bots: botList,
      // 記録が読めないとき：カードは出すが、どれも送らない（画面にも知らせる）。
      ...(s ? {} : { recordError: recordError ?? '送った記録を読めない' }),
      cards: cards.map((c) => {
        // この質問の版への記録だけ（古い版への「送った」「届いたかもしれない」は、新しい版には出さない）。
        // 表示だけ変わった（ボット名・題など）なら、質問の版は同じなので「送った」のまま。
        const m = markFor(s, c.key, c.qv)
        if (!m) return c
        // 「送っている」のまま記録が残っていて、いま送っていないなら、窓が途中で止まった。届いたかもしれない。
        const state = m.state === 'sending' && !inFlight.has(recordKey(c.key, c.qv)) ? 'maybe' : m.state
        return { ...c, sent: { kind: m.kind, o: m.o, at: m.at, state } }
      })
    }
  }

  /**
   * 画面から来た頼みを確かめる。鍵と、画面に出したカードの表示の版（v）・質問の版（qv）と、番号か文だけ。
   * to：画面に出ていた送り先のボットの id（持ち主でないボットを選んだときだけ）。持ち主と同じなら無いのと同じ。
   */
  function parseRequest(x) {
    if (!x || typeof x !== 'object') return null
    let { key } = x
    const { v, qv, o, text, to } = x
    if (typeof key !== 'string' || !KEY.test(key)) return null
    // 鍵のボット id は小文字にそろえる（カードの鍵・送った記録の鍵・送っている途中の印は、どれも小文字）。
    key = lowerBot(key)
    if (typeof v !== 'string' || !VERSION.test(v)) return null
    if (typeof qv !== 'string' || !VERSION.test(qv)) return null
    if (to !== undefined && to !== null && to !== '' && (typeof to !== 'string' || !BOT_ID.test(to))) return null
    const dest = typeof to === 'string' && to && to.toLowerCase() !== key.slice(0, 36) ? { to: to.toLowerCase() } : {}
    if (o !== undefined && text !== undefined) return null
    if (o !== undefined) return Number.isInteger(o) && o >= 0 && o < 8 ? { key, v, qv, answer: { o }, ...dest } : null
    const t = cleanAnswerText(text)
    return t ? { key, v, qv, answer: { text: t }, ...dest } : null
  }

  /**
   * 「もう送ってある」の返事に、記録の様子（state）を付ける。2回送らないのは今までどおり。
   *   sent＝届いたと確かめてある。maybe＝届いたかもしれない（Orca が答えなかった・窓が途中で止まった）。sending＝いま送っている途中。
   *   画面は、sent のときだけ「もう送ってあります」と言い切り、ほかは「PC のチャットで確かめて」と案内する。
   */
  const already = (state, message = 'この質問にはもう送ってある。2回は送らない。') => ({ status: 'already', state, message })
  /** 記録の様子。「送っている」のまま残っていて、いま送っていないなら、窓が途中で止まった（届いたかもしれない。view() と同じ見方）。 */
  const stateOf = (m, rk) => (m?.state === 'sent' ? 'sent' : m?.state === 'sending' && inFlight.has(rk) ? 'sending' : 'maybe')

  async function answer(raw, opts = null) {
    const r = parseRequest(raw)
    if (!r) return { status: 'error', message: '画面から変な頼みが来た。何も送っていない。' }
    let s
    try {
      s = await sentMap()
    } catch {
      return untrusted()
    }
    // ここから inFlight.set までは待たない：同時に2回押されても、片方だけが送る。
    // 重複は質問の版ごとに見る：同じ eventId でも質問が変わった（質問の版が違う）なら、別の質問として送れる。
    // 表示だけ変わった（ボット名など）ときは同じ質問なので、2回は送らない。
    const rk = recordKey(r.key, r.qv)
    const flying = inFlight.get(rk)
    if (flying) return flying.then((x) => (x.status === 'sent' ? already('sent') : x))
    const before = markFor(s, r.key, r.qv)
    if (before) return already(stateOf(before, rk))
    const p = send(r, opts).finally(() => inFlight.delete(rk))
    inFlight.set(rk, p)
    return p
  }

  /**
   * 送る順番：
   *   1. 窓が持っているカードと画面のカードを見比べる（待たない）。
   *   2. 「送っている」の印を置いて保存する（待つ）。保存できなければ送らない。
   *   3. Item を読み直す（待つ）。
   *   4. 窓のいまのカードと、読み直した Item を、画面のカードと見比べる（表示の版・質問の版・持ち主・ユーザー待ち）。
   *   5. 同じときだけ、本文を作って、すぐ送る。4 と 5 の間には待ちを入れない（待っている間に質問が変わらないように）。
   *   違えば送らず、印を片づける。
   * 待ちはすべて 4 より前に置く。4 のあとで待つのは、送ったあとの記録の保存だけ。
   */
  async function send(r, opts = null) {
    const local = checkLocal(r)
    if (local) return local
    const card = cards.find((c) => c.key === r.key)
    // answer() で記録を読めている（sent は一度持ったら手放さない）。
    const s = sent
    if (!s) return untrusted()
    const rk = recordKey(r.key, r.qv)
    // answer() からここまで待っていないので、印がないのは確かめたまま。
    const before = markFor(s, r.key, r.qv)
    if (before) return already(stateOf(before, rk))
    const at = now()
    const mark = { kind: r.answer.o !== undefined ? 'choice' : 'text', ...(r.answer.o !== undefined ? { o: r.answer.o } : {}), at }
    // 送る前に「送っている」を保存する。送ったあと保存する前に窓が止まっても、立て直したあと2回送らない。
    // 保存できなければ送らない。
    // 記録ファイルを分け合う置き場（fileStore）は、ロックの中で、ほかの窓がもう送った・送っているかを見てから印を置く。
    // 置き場へ渡すのは、このキーの変更だけ（手元の記録を丸ごと書かない）。
    const pending = { ...mark, state: 'sending' }
    try {
      await put([{ key: rk, value: pending }], { claim: (now) => markFor(now, r.key, r.qv) })
    } catch (e) {
      if (same(s[rk], pending)) delete s[rk]
      if (e?.code === 'ALREADY') {
        // ほかの窓の記録を、この窓の記録にも入れる（次からは画面にも「送った」が出る）。
        // 記録ファイルを分け合う置き場（pull がある）は、ファイルから取り込む。pull のない置き場だけ、受け取った記録をそのまま入れる。
        if (store.pull) {
          try {
            await store.pull(s)
          } catch (err) {
            log('pull after already: ' + String(err?.message ?? err).slice(0, 200))
          }
        } else if (!markFor(s, r.key, r.qv) && e.entry) s[rk] = e.entry
        // ほかの窓の記録の様子も返す（ほかの窓が送っている途中なら、この窓からは「送っている」＝まだ分からない）。
        const other = markFor(s, r.key, r.qv) ?? e.entry
        return already(other?.state === 'sent' ? 'sent' : other?.state === 'sending' ? 'sending' : 'maybe', 'この質問にはもう送ってある（もう1つの画面から）。2回は送らない。')
      }
      log('save before send: ' + String(e?.message ?? e).slice(0, 200))
      return { status: 'error', message: '送った記録を保存できなかった。何も送っていない。' }
    }
    // 送らないと決めたら、印を片づける（保存に失敗しても、ファイルの「送っている」は送らない側に倒れる）。
    // ファイルの印が、この窓が置いたままのときだけ消す（ほかの窓が変えた記録には触らない）。
    const drop = async (res) => {
      try {
        await put([{ key: rk, value: null, expect: pending }])
      } catch (e) {
        log('save after drop: ' + String(e?.message ?? e).slice(0, 200))
      }
      return res
    }
    // 保存のあとに Item を読み直す：保存を待つ間に質問が変わっていても、ここで気づく。
    let item
    try {
      item = await orca.showItem(card.item)
    } catch (e) {
      return drop({ status: 'error', message: `Item を読めなかった（${String(e?.message ?? e).slice(0, 120)}）。何も送っていない。` })
    }
    // ---- ここから orca.sendAnswer を呼ぶまで、待ち（await）を入れない ----
    // 待っている間に窓が読み直したかもしれないので、窓のいまのカードももう一度見る。
    const stillLocal = checkLocal(r)
    if (stillLocal) return drop(stillLocal)
    const verdict = checkItem(r, card, item)
    if (!verdict.same) {
      refresh()
      return drop({ status: 'changed', message: 'Orca ではこの質問が変わったか、もう答えが出ている。何も送っていない。' })
    }
    // 送り先：ふだんは持ち主（その Item のチャット）。選んだボットがいれば、そのボットのホームのチャットへ（本文に持ち主の名前）。
    const dest = r.to ? { id: botIds.get(r.to), name: botList.find((b) => b.id === r.to)?.name ?? '' } : null
    const m = answerMessage({ item: card.item, title: String(item.title ?? card.title), questions: verdict.questions, q: card.qIndex, answer: r.answer, at, owner: dest ? fullNames.get(card) ?? card.bot.name : '', lang: lang() })
    if (!m) return drop({ status: 'changed', message: 'Orca ではこの質問が変わった。何も送っていない。' })
    // Orca へ送る直前に呼び出し元の権限（スマホの allowAnswer・鍵・許可ホスト等）を再確認し、失効していれば送らず印を片づける。
    if (typeof opts?.canSend === 'function' && !opts.canSend()) return drop({ status: 'revoked', message: REVOKED_MESSAGE })
    let sending
    try {
      sending = dest ? orca.sendAnswer({ bot: dest.id, item: card.item, subject: m.subject, body: m.body, home: true }) : orca.sendAnswer({ bot: verdict.botId, item: card.item, subject: m.subject, body: m.body })
    } catch (e) {
      sending = Promise.reject(e)
    }
    // ---- ここまで ----
    return finish(s, rk, pending, card, sending, dest)
  }

  /** 窓がいま持っているカードと、画面のカード（表示の版・質問の版・選択肢）を見比べる。違えば返事、同じなら null。 */
  function checkLocal(r) {
    const card = cards.find((c) => c.key === r.key)
    if (!card) return { status: 'changed', message: 'この質問はもう開いていない。何も送っていない。' }
    // ユーザーが見ていた画面のカードと、窓がいま持っているカードが同じ中身か（表示の版と質問の版の両方）。
    if (card.v !== r.v || card.qv !== r.qv) return { status: 'changed', message: 'この質問は画面を出したあとに変わった。何も送っていない。新しい質問を見てから答えてね。' }
    if (r.answer.o !== undefined && !card.options[r.answer.o]) return { status: 'error', message: 'その選択肢はない。何も送っていない。' }
    // 選んだ送り先が、いまの Orca のボットの一覧にいなければ送らない（Regia と同じ。持ち主へ勝手に切り替えない）。
    if (r.to && !botIds.has(r.to)) return { status: 'error', message: 'えらんだ答えの送り先は、いまの Orca のボットの一覧にいない。何も送っていない。送り先を選び直してね。' }
    return null
  }

  /** 読み直した Item が、画面に出したカードと同じボットの同じ Item・同じ質問で、まだユーザー待ちか（待たない）。 */
  function checkItem(r, card, item) {
    const [botId, uid, event] = r.key.split(':')
    const questions = questionsOf(item?.question)
    const quest = questions[card.qIndex]
    // 質問の形がないカードも、質問の文を見比べる（eventId が同じでも文が変わっていたら送らない）。
    const sameQuestion =
      questions.length === 0
        ? card.options.length === 0 && card.qIndex === 0 && cleanLine(item?.question?.text ?? item?.title, 500) === card.question
        : quest !== undefined && cleanLine(quest.prompt, 500) === card.question
    const sameOption = r.answer.o === undefined || (quest?.options[r.answer.o] !== undefined && cleanLine(quest.options[r.answer.o].label, 150) === card.options[r.answer.o]?.label)
    // 読み直した Item から同じカードを作り、画面に出した版と見比べる（題・質問・選択肢・おすすめが1つでも違えば送らない）。
    // ボット名は画面で切ったもの（card.bot.name）でなく、読んだときの全文を使う（60文字を超える名前だと版が合わず送れなかった）。
    // 名前はカードを作ったときのもの（カードごとに持つ）。無ければ照合を合わせない（送らない側）。
    const name = fullNames.get(card)
    const again = item && fullNames.has(card) ? cardsFrom([{ id: card.bot.id, name }], { [card.bot.id]: [item] }).find((c) => c.key === r.key) : undefined
    const same =
      Boolean(item) &&
      again?.v === r.v &&
      again?.qv === r.qv &&
      String(item.owner?.botId ?? '').toLowerCase() === botId.toLowerCase() &&
      Number(item.number) === card.item &&
      String(item.uid ?? item.number) === uid &&
      item.status === 'needs_you' &&
      String(item.question?.eventId ?? '') === event &&
      sameQuestion &&
      sameOption
    // 送り先は一覧が返したままの id（鍵の id は小文字にそろえたもの）。
    return { same, questions, botId: card.bot.id }
  }

  /** 送ったあと：結果を記録に残す（ここで待つのは、もう送ったあとだけ）。 */
  async function finish(s, rk, pending, card, sending, dest = null) {
    let result
    try {
      result = await sending
    } catch (e) {
      // sendAnswer が投げるのは、コマンドを作る前に形を断ったときだけ（orca は動いていない）。
      result = { ok: false, maybe: false, message: `送れなかった（${String(e?.message ?? e).slice(0, 120)}）。何も届いていない。` }
    }
    // 置き場へ渡すのは、このキーの変更だけ。
    //   - 送った・届いたかもしれない：置く（送らない側なので、ほかの窓が変えていても置く）。
    //   - 届いていない：ファイルの印が、この窓が置いた「送っている」のままのときだけ消す。
    const keep = async (value) => {
      try {
        await put([value === null ? { key: rk, value: null, expect: pending } : { key: rk, value }])
      } catch (e) {
        // 保存に失敗しても、ファイルには「送っている」が残る。立て直したあとも送らない側に倒れる。
        if (value !== null) s[rk] = value
        log('save after send: ' + String(e?.message ?? e).slice(0, 200))
      }
    }
    const { state: _, ...mark } = pending
    if (result.ok) {
      await keep({ ...mark, state: 'sent' })
      log(`sent: ${card.bot.name} item ${card.item} q${card.qIndex + 1}${dest ? ` → ${dest.name}` : ''}`)
      return { status: 'sent', message: '送った。', ...(dest ? { to: { id: String(dest.id).toLowerCase(), name: dest.name } } : {}) }
    }
    if (result.maybe) {
      // 届いたかもしれない答えは、もう一度は送らない。
      await keep({ ...mark, state: 'maybe' })
      return { status: 'maybe', message: result.message }
    }
    await keep(null)
    return { status: 'error', message: result.message }
  }

  return { refresh, settled: () => reading ?? Promise.resolve(), view, answer, parseRequest }
}
