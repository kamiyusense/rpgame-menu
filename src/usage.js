// HP（使用量）を、Orca がすでに持っている数から出す。
// 読むのは `orca account list --json` の result.rateLimits だけ（AI を動かさない。新しい許可も要らない）。
// 出力にはメールアドレスなどアカウントの情報が入るので、ここで要る数（使った％・枠の長さ・リセットの時刻）だけを抜く。
// 抜いたあとの形にはメール・名前・プラン・エラーの文を入れない（保存・ログ・画面・テストの見本に出さない）。
// 使用量はアカウント（メーカー）単位。ボットごとには取れないので、同じメーカーのボットは同じ HP になる。

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const str = (x) => (typeof x === 'string' ? x : '')

/** 読むコマンド（決まった形だけ）。 */
export const USAGE_ARGS = Object.freeze(['account', 'list', '--json'])
/** 呼ぶのは1分に1回まで（失敗したときも同じ。連打しない）。 */
export const USAGE_EVERY_MS = 60_000

/**
 * HP に出す枠。いまは週の枠（Orca の画面のいちばん下の帯と同じ数）。
 * 5時間の枠に替えるときは、ここを 'session' にするだけ（添える小さい字は、もう一方の枠になる）。
 */
export const HP_WINDOW = 'weekly'
const OTHER = { weekly: 'session', session: 'weekly' }
/** 枠の長さ（分）。buckets から枠を選ぶときに使う。 */
const WINDOW_MINUTES = { weekly: 10080, session: 300 }

/** ボットの agent（Orca の呼び名）→ rateLimits の鍵と、画面に出すメーカーの名前。 */
export const MAKERS = Object.freeze({
  claude: { key: 'claude', name: 'Claude' },
  codex: { key: 'codex', name: 'Codex' },
  antigravity: { key: 'antigravity', name: 'Antigravity' },
  grok: { key: 'grok', name: 'Grok' },
  cursor: { key: 'cursor', name: 'Cursor' },
  opencode: { key: 'opencodeGo', name: 'OpenCode' },
  kimi: { key: 'kimi', name: 'Kimi' },
  minimax: { key: 'minimax', name: 'MiniMax' },
  zcode: { key: 'zcode', name: 'ZCode' },
  muse: { key: 'muse', name: 'Muse' }
})

/** 使った％（0〜100）。数でなければ null。 */
const pct = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(100, x)) : null)
/** リセットの時刻（ミリ秒）。0 や数でないものは null。 */
const when = (x) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null)

/** 1つの枠 { usedPercent, windowMinutes, resetsAt } から { used, minutes, resetsAt } だけ。使った％が読めなければ null。 */
function windowOf(w) {
  if (!isObject(w)) return null
  const used = pct(w.usedPercent)
  if (used === null) return null
  return { used, minutes: typeof w.windowMinutes === 'number' && Number.isFinite(w.windowMinutes) ? w.windowMinutes : null, resetsAt: when(w.resetsAt) }
}

/**
 * Antigravity などの buckets（モデルの組ごとの枠）から、kind（weekly・session）の枠を1つ選ぶ。
 * ボットがどのモデルを使っているかは Orca の bot list に出ていないので、
 * その長さの枠のうち、いちばん使っている（残りの少ない）ものを使う。上の weekly・session も比べる。
 */
function fromBuckets(top, buckets, kind) {
  const all = [top, ...buckets.filter((b) => isObject(b) && b.windowMinutes === WINDOW_MINUTES[kind]).map(windowOf)].filter(Boolean)
  if (!all.length) return null
  return all.reduce((a, b) => (b.used > a.used ? b : a))
}

/**
 * `account list --json` の result から、メーカーごとの枠だけを抜く。
 * 戻り値：{ claude: { weekly, session }, ... }。status が ok でないメーカーは入れない。
 * メール・アカウント名・プラン・エラーの文などは入れない。
 */
export function usageOf(result) {
  const rl = isObject(result) && isObject(result.rateLimits) ? result.rateLimits : null
  const out = {}
  if (!rl) return out
  for (const { key } of Object.values(MAKERS)) {
    const m = rl[key]
    if (!isObject(m) || m.status !== 'ok') continue
    const buckets = Array.isArray(m.buckets) ? m.buckets : []
    const weekly = buckets.length ? fromBuckets(windowOf(m.weekly), buckets, 'weekly') : windowOf(m.weekly)
    const session = buckets.length ? fromBuckets(windowOf(m.session), buckets, 'session') : windowOf(m.session)
    if (weekly || session) out[key] = { weekly, session }
  }
  return out
}

/**
 * ボット・作業員の agent に合う HP。取れなければ null（画面は「？」のまま）。
 * 戻り値：{ left（残り％・HP の棒と数）, maker（「Claude」など。共通の印）, window（'weekly' か 'session'）,
 *          other（もう一方の枠の残り％か null。週のときは「5時間：残り○%」）, resetsAt（HP の枠のリセットの時刻か null）,
 *          otherResetsAt（もう一方の枠のリセットの時刻か null。どの枠のリセットかを書き分けるため） }
 */
export function hpFor(agent, usage, window = HP_WINDOW) {
  const maker = MAKERS[str(agent).toLowerCase()]
  const u = maker && isObject(usage) ? usage[maker.key] : null
  const w = u?.[window]
  if (!w) return null
  const o = u[OTHER[window]]
  return { left: Math.round(100 - w.used), maker: maker.name, window, other: o ? Math.round(100 - o.used) : null, resetsAt: w.resetsAt, otherResetsAt: o ? o.resetsAt : null }
}

/** パーティの様子（buildParty・fromCache の戻り値）のボットと作業員に HP を付ける。usage が null なら何も変えない。 */
export function withHp(out, usage) {
  if (!usage || !Array.isArray(out?.bots)) return out
  return {
    ...out,
    bots: out.bots.map((b) => ({
      ...b,
      hp: hpFor(b.agent, usage),
      workers: Array.isArray(b.workers) ? b.workers.map((w) => ({ ...w, hp: hpFor(w.kind, usage) })) : b.workers
    })),
    ...(Array.isArray(out.soloWorkers) ? { soloWorkers: out.soloWorkers.map((w) => ({ ...w, hp: hpFor(w.kind, usage) })) } : {})
  }
}

/**
 * 使用量を読む係。1分に1回まで（USAGE_EVERY_MS）。同時に頼まれたら1回だけ動かす。
 * get()：いま持っている値（一度も読めていなければ null）。
 * refresh()：1分たっていれば読み直す。値が変わったら true（裏方は画面に知らせる）。
 * 読めなかったとき（コマンドの失敗・ok でない・Orca が古くてコマンドがない・読めない字）は、値を null（分からない＝「？」）にする。
 * 前に値があったなら「変わった」（true）。古い HP を出したままにしない。失敗のあとも1分は呼ばない。
 */
export function createUsageReader(run, { now = () => Date.now(), everyMs = USAGE_EVERY_MS } = {}) {
  let value = null
  let text = 'null'
  let at = -Infinity
  let busy = null
  /** 値を置きかえる。変わったら true。 */
  const set = (next) => {
    const t = JSON.stringify(next)
    if (t === text) return false
    value = next
    text = t
    return true
  }
  return {
    get: () => value,
    refresh() {
      if (busy) return busy
      if (now() - at < everyMs) return Promise.resolve(false)
      at = now()
      busy = (async () => {
        try {
          const data = JSON.parse(await run([...USAGE_ARGS]))
          return set(data?.ok ? usageOf(data.result) : null)
        } catch {
          return set(null)
        } finally {
          busy = null
        }
      })()
      return busy
    }
  }
}
