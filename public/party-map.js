// 右の棚の地図（4つの形）の置き場所と線。数を決めるだけ（DOM を使わない。node のテストで確かめる）。
//
// 形：A＝作業員の段を動いているボットのすぐ下、B＝作業員の段をいちばん下。
//     横＝左はしの1本の背骨から枝（B の作業員への線は右はしの通り道）。
//     間＝Regia（MIT, cryptosecco）の panel/viste.js の disegno の考え方を借りた：真ん中から1体ずつ線を広げ、
//         下の段へ行く線は、段と段のすき間（通り道）で横に動き、段の中ではキャラ・アイコン・名前・PR の宝箱をよけた x で下りる。
// すき間を通る線は、動いているボットと作業員だけ。静かな子は、左はしの薄い1本のまま。

import { t } from './i18n/core.js'

const list = (x) => (Array.isArray(x) ? x : [])
const str = (x) => (typeof x === 'string' ? x : x === null || x === undefined ? '' : String(x))

export const MAP_FORMS = Object.freeze([
  { id: 'a-yoko', label: 'A・横', workers: 'a', line: 'yoko', title: 'A・横：作業員は動いているボットのすぐ下。線は左はしの背骨から枝' },
  { id: 'a-aida', label: 'A・間', workers: 'a', line: 'aida', title: 'A・間：作業員は動いているボットのすぐ下。線はキャラとキャラのすき間を下りる' },
  { id: 'b-yoko', label: 'B・横', workers: 'b', line: 'yoko', title: 'B・横：作業員はいちばん下。線は左はしの背骨から枝（作業員へは右はし）' },
  { id: 'b-aida', label: 'B・間', workers: 'b', line: 'aida', title: 'B・間：作業員はいちばん下。線はキャラとキャラのすき間を下りる' }
])
export const MAP_FORM_DEFAULT = 'a-yoko'
export const MAP_FORM_IDS = Object.freeze(MAP_FORMS.map((f) => f.id))
export const formOf = (id) => MAP_FORMS.find((f) => f.id === id) ?? MAP_FORMS[0]

const hasWaitingWorker = (b) => list(b?.workers).some((w) => w?.state === 'waiting')
// ❗だけ表示で出すボット。返事待ちカードがあるか、配下に許可待ちの作業員がいる。
// 右の棚の「いま返事待ちの子はいない。」の判定も同じ見方を使う（party-ui.js）。
export const isWaitingForYou = (b) => Number(b?.waiting) > 0 || hasWaitingWorker(b)
/** 地図で「動いている」子：返事待ちか、作業中か、配下に許可待ちの作業員がいる（状態が変わったら、いったん Regia のまねで段を移る）。 */
export const isMoving = (b) => Number(b?.waiting) > 0 || b?.state === 'working' || hasWaitingWorker(b)

/**
 * 人ごとに覚えた並び（order：ボットの id の列）で並べる。覚えにない子は、来た順のまま後ろへ
 * （来た順＝裏方の並び：指揮ボット → 状態 → 名前。どの人の Orca でも同じになる）。
 */
export function orderBots(bots, order) {
  const at = new Map(list(order).map((id, i) => [str(id), i]))
  return list(bots)
    .map((b, i) => ({ b, i, k: at.has(b.id) ? at.get(b.id) : Infinity }))
    .sort((x, y) => x.k - y.k || x.i - y.i)
    .map((x) => x.b)
}

/**
 * 入れかえの組（描く決まりと同じ）：
 *   指揮ボット（いちばん上に固定）＝'lead'。動いている子＝'moving'、静かな子＝'quiet'（状態で段が決まる）。
 * 入れかえは同じ組どうしだけ。ちがう組や指揮ボットと入れかえると、並びの中の位置だけが替わり、
 * 選んでいない駒が動いて見える（指揮1と3を入れかえると、2と3が入れ替わる、など）。
 */
export const leadOf = (bots) => list(bots).find((b) => b.lead) ?? null
export function swapGroup(bots, b) {
  if (!b) return null
  if (b.id === leadOf(bots)?.id) return 'lead'
  return isMoving(b) ? 'moving' : 'quiet'
}
export const SWAP_RULE = '入れかえは、動いている子どうし・静かな子どうし。指揮ボット（いちばん上）は動かせない。'
export const SWAP_WHY = Object.freeze({
  lead: '指揮ボット（いちばん上）は動かせない。',
  group: '動いている子と静かな子は入れかえられない（段は状態で決まる）。',
  same: '同じ子は入れかえられない。',
  gone: 'その子は、いまの一覧にいない。'
})
/** 入れかえてよいか。{ ok, why（だめなときのわけ・短い文） } */
export function swapCheck(bots, a, b) {
  const all = list(bots)
  const x = all.find((o) => o.id === str(a))
  const y = all.find((o) => o.id === str(b))
  if (!x || !y) return { ok: false, why: SWAP_WHY.gone }
  if (x === y) return { ok: false, why: SWAP_WHY.same }
  const gx = swapGroup(all, x)
  const gy = swapGroup(all, y)
  if (gx === 'lead' || gy === 'lead') return { ok: false, why: SWAP_WHY.lead }
  if (gx !== gy) return { ok: false, why: SWAP_WHY.group }
  return { ok: true, why: '' }
}

/** 2体の位置を入れ替えた、新しい並び（id の列）。入れ替えられなければ（swapCheck がだめ）null。今いない子の覚えは後ろに残す。 */
export function swapOrder(bots, order, a, b) {
  if (!swapCheck(bots, a, b).ok) return null
  const ids = orderBots(bots, order).map((x) => x.id)
  const i = ids.indexOf(str(a))
  const j = ids.indexOf(str(b))
  if (i < 0 || j < 0 || i === j) return null
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  return [...ids, ...list(order).map(str).filter((id) => !ids.includes(id))].slice(0, 200)
}

// 大きさ（px）。CSS（party.css の .map2）と合わせる。いちばん小さい字は12。
export const GEOM = Object.freeze({
  top: { you: 30, queue: 60, h: 72 },
  // ボット（動いている・指揮）：左にアイコン2つ（幅20）＋キャラ40＋名前。駒の左はし〜右はし＝78。キャラの真ん中は左から44。
  bot: { w: 78, h: 74, sprite: 44, col: 86 },
  // 静かな子：アイコン2つ（高さ42）＋キャラ40（足元をアイコンの下はしにそろえる）＋短い名前。幅66・高さ76。
  // 線の枝の先（sprite）は左から38（キャラの絵は札とかぶらないよう 2px 右の 40 が真ん中）。
  quiet: { w: 66, h: 76, sprite: 38, col: 74, step: 84 },
  // 作業員：ロボット28＋名前＋状態。幅52。PR の宝箱はその下（66〜108）。
  worker: { w: 52, h: 60, chest: 42, gap: 54, gapAida: 60, step: 72, stepPr: 118 },
  // ボットなしの作業員（状態の段に置く）。ロボット28＋名前＋状態。幅66・高さ64。
  solo: { w: 66, h: 64, col: 74, step: 74 },
  sec: { h: 18 },
  spine: 8,
  gutter: 18
})

/** 字の幅の見当（12px の字。かな・漢字は12、英数は7）。見出しの四角に使う。 */
export const textW = (s) => [...str(s)].reduce((n, c) => n + (c.codePointAt(0) < 0x2000 ? 7 : 12), 0) + 6

/** 横に並べる（Regia viste.js の「metti in fila」と同じ考え）：ほしい位置のまわりに、重ねず・はみ出さずに置く。 */
export function fila(prefs, w, lo, hi) {
  const xs = []
  prefs.forEach((p, i) => xs.push(Math.max(p, i ? xs[i - 1] + w : lo + w / 2)))
  for (let i = xs.length - 1; i >= 0; i--) {
    const lim = i === xs.length - 1 ? hi - w / 2 : xs[i + 1] - w
    if (xs[i] > lim) xs[i] = lim
  }
  return xs.map(Math.round)
}

/** y1〜y2 をまっすぐ下ろしても、どの四角にも当たらない x を、pref のいちばん近くで探す（見本の clearX と同じ）。 */
export function clearX(pref, y1, y2, blocks, lo, hi) {
  const lo2 = Math.min(y1, y2)
  const hi2 = Math.max(y1, y2)
  const p = Math.round(pref)
  for (let d = 0; d <= hi - lo; d++) {
    for (const x of d ? [p - d, p + d] : [p]) {
      if (x < lo || x > hi) continue
      if (!blocks.some((r) => x > r.x1 - 4 && x < r.x2 + 4 && hi2 > r.y1 - 1 && lo2 < r.y2 + 1)) return x
    }
  }
  return p
}

const WORKER_LINE = { waiting: 'wait', working: 'work', done: 'done', error: 'err', idle: 'quiet' }
export const botLineCls = (b) => (Number(b?.waiting) > 0 || hasWaitingWorker(b) ? 'wait' : b?.state === 'working' ? 'work' : 'quiet')
export const workerLineCls = (w) => WORKER_LINE[str(w?.state)] ?? 'quiet'
const LINE_ORDER = { quiet: 0, done: 1, err: 2, work: 3, wait: 4 }

export const TREE_WORKER_WIDTH = 42
const TREE_EDGE = 8
const TREE_GAP = 4
const TREE_WORKER_PITCH = TREE_WORKER_WIDTH + TREE_GAP
const TREE_PAIR_HALF = (TREE_WORKER_WIDTH + TREE_WORKER_PITCH) / 2

/** 同じ段の駒と名前に必要な横幅で、入るところまで最大4体を並べる。 */
function treeRow(families, index, width) {
  const usable = width - 2 * TREE_EDGE
  const row = [families[index]]
  const offsets = [0]
  const left = row[0].half
  let pitch = 0
  for (const next of families.slice(index + 1, index + 4)) {
    const step = Math.max(GEOM.bot.w, row.at(-1).workerHalf + next.workerHalf) + TREE_GAP
    const offset = offsets.at(-1) + step
    if (left + offset + next.half > usable) break
    row.push(next)
    offsets.push(offset)
    pitch = Math.max(pitch, step)
  }
  const minimum = left + offsets.at(-1) + row.at(-1).half
  const gaps = row.length - 1
  const preferred = Math.min(132, Math.floor(usable / row.length))
  const extra = gaps ? Math.max(0, Math.min(preferred - pitch, Math.floor((usable - minimum) / gaps))) : 0
  const start = Math.round((width - minimum - extra * gaps) / 2) + left
  return { row, xs: offsets.map((offset, i) => start + offset + extra * i) }
}

const LODGE_W = 108
const LODGE_H = 124
const LODGE_FACES = 2
/**
 * 詰所の箱の上のすき間。地図の窓は少しでも下へスクロールしていると上が切れるので、
 * 箱のふちを地図のいちばん上に付けない（キューの絵の上のすき間と同じくらい）。
 */
export const LODGE_TOP = 8

const QUEUE_W = GEOM.top.queue * 2
const LODGE_MIN_W = 72

/** 上段：あなたは幅の中央のまま（下りる線と家系図の中央をずらさない）。狭い幅はキューと詰所の箱だけ縮める。 */
function topRow(M) {
  const edge = TREE_EDGE
  const gap = 8
  const youHalf = GEOM.top.you
  const youX = Math.round(M / 2)
  const roomRight = youX + youHalf + gap
  const maxLodge = M - edge - roomRight
  const boxW = Math.min(LODGE_W, Math.max(LODGE_MIN_W, maxLodge))
  const boxX = M - edge - boxW
  const queueRight = youX - youHalf - gap
  const queueW = Math.min(QUEUE_W, Math.max(40, queueRight))
  const queueX = Math.max(queueW / 2, Math.min(70, queueRight - queueW / 2))
  const lodgeH = boxW >= 96 ? LODGE_H : LODGE_H + 36
  return { boxW, boxX, youX, queueX: Math.round(queueX), queueW, lodgeH }
}

/** 中央の地図。キューの左から中央へ幹を下ろし、ボットごとの作業員はそのボットの列だけを使う。単独の作業員は詰所へ。 */
function layoutTree({ bots, soloWorkers, width: M, form, onlyWaiting, youWaiting }) {
  const g = topRow(M)
  const you = { x: g.youX, y: 0 }
  const queue = { x: g.queueX, y: 0, w: g.queueW }
  const all = list(bots)
  const moving = all.filter((b) => onlyWaiting ? isWaitingForYou(b) : isMoving(b))
  const quiet = onlyWaiting ? [] : all.filter((b) => !isMoving(b))
  const pool = list(soloWorkers).filter((w) => w && (w.state === 'waiting' || w.state === 'working'))
  const shown = onlyWaiting ? pool.filter((w) => w.state === 'waiting') : pool
  const faces = [...shown.filter((w) => w.state === 'waiting'), ...shown.filter((w) => w.state === 'working')].slice(0, LODGE_FACES)
  const lodge = {
    x: g.boxX,
    y: LODGE_TOP,
    w: g.boxW,
    h: g.lodgeH,
    n: shown.length,
    faces,
    rest: shown.length - faces.length,
    working: shown.filter((w) => w.state === 'working').length,
    waiting: shown.filter((w) => w.state === 'waiting').length
  }
  const units = [], workers = [], chests = [], secs = [], blocks = [], lines = []
  const box = (x, y, w, h) => blocks.push({ x1: x, x2: x + w, y1: y, y2: y + h })
  const line = (cls, d) => lines.push({ cls, d })
  const centers = (count, pitch, x = you.x) => Array.from({ length: count }, (_, i) => Math.round(x + (i - (count - 1) / 2) * pitch))
  const divider = (text, y, cls = '') => {
    secs.push({ text, x: 12, y, cls })
    box(12, y, Math.min(M - 24, textW(text)), GEOM.sec.h)
    return y + GEOM.sec.h
  }
  const placeUnit = (b, kind, x, y) => {
    const g0 = kind === 'quiet' ? GEOM.quiet : GEOM.bot
    const left = x - (kind === 'bot' ? g0.w / 2 : g0.sprite)
    const part = { b, kind, x: left, y, sx: x, bottom: y + g0.h }
    units.push(part)
    box(left, y, g0.w, g0.h)
    return part
  }

  box(you.x - 20, 0, 40, 40)
  box(you.x - GEOM.top.you, 40, 2 * GEOM.top.you, GEOM.top.h - 40)
  box(queue.x - 20, 10, 40, 30)
  box(queue.x - queue.w / 2, 40, queue.w, GEOM.top.h - 40)
  box(lodge.x, lodge.y, lodge.w, lodge.h)
  line(youWaiting > 0 ? 'wait' : 'quiet', `M${queue.x + 24},22 H${you.x - 24}`)
  if (lodge.x > you.x + 24) line(lodge.waiting > 0 ? 'wait' : lodge.working > 0 ? 'work' : 'quiet', `M${you.x + 24},22 H${lodge.x}`)
  let y = lodge.y + lodge.h
  if (moving.length) {
    const label = onlyWaiting ? t('あなた待ち {n}体', { n: moving.length }) : t('動いている {n}体', { n: moving.length })
    y = divider(label, y, 'w')
  }
  const movingFamilies = moving.map((b) => {
    const children = list(b.workers)
    const workerHalf = children.length >= 2 ? TREE_PAIR_HALF : children.length * TREE_WORKER_WIDTH / 2
    return { b, children, workerHalf, half: Math.max(GEOM.bot.w / 2, workerHalf) }
  })
  let trunk = GEOM.top.h
  let firstTrunk = true
  let detour = false
  for (let i = 0; i < movingFamilies.length;) {
    const { row, xs } = treeRow(movingFamilies, i, M)
    const branch = y + 14
    const top = branch + 17
    const upstream = moving.slice(i).some((b) => botLineCls(b) === 'wait') ? 'wait' : 'work'
    line(upstream, firstTrunk && !detour
      ? `M${queue.x},${GEOM.top.h} V${GEOM.top.h + 10} H${you.x} V${branch}`
      : detour
        ? `M${you.x},${trunk} H${TREE_EDGE - 4} V${branch} H${you.x}`
        : `M${you.x},${trunk} V${branch}`)
    firstTrunk = false
    const branchCls = row.some(({ b }) => botLineCls(b) === 'wait') ? 'wait' : 'work'
    const x0 = Math.min(xs[0], you.x)
    const x1 = Math.max(xs.at(-1), you.x)
    if (x0 !== x1) line(branchCls, `M${x0},${branch} H${x1}`)
    const families = row.map(({ b, children }, j) => {
      const x = xs[j]
      const parent = placeUnit(b, 'bot', x, top)
      line(botLineCls(b), `M${x},${branch} V${top}`)
      return { parent, children }
    })
    let bottom = top + GEOM.bot.h
    let wy = bottom + 22
    const mostWorkers = Math.max(...families.map(({ children }) => children.length))
    // 同じボット段の全列で作業員の高さを共有する。宝箱の分は、どこか1列にあれば段全体で取る。
    for (let k = 0; k < mostWorkers; k += 2) {
      const batches = families.map(({ parent, children }) => ({ parent, batch: children.slice(k, k + 2), more: k + 2 < children.length }))
      const hasPr = batches.some(({ batch }) => batch.some((w) => w.pr))
      const chestY = wy + GEOM.worker.h + 7
      bottom = hasPr ? chestY + GEOM.worker.chest : wy + GEOM.worker.h
      const fork = wy - 12
      for (const { parent, batch, more } of batches) {
        const x = parent.sx
        const childXs = centers(batch.length, TREE_WORKER_PITCH, x)
        for (const [n, w] of batch.entries()) {
          const wx = childXs[n]
          workers.push({ w, b: parent.b, p: parent, x: wx, y: wy })
          box(wx - TREE_WORKER_WIDTH / 2, wy, TREE_WORKER_WIDTH, GEOM.worker.h)
          line(workerLineCls(w), `M${x},${k ? fork : parent.bottom} V${fork} H${wx} V${wy}`)
          if (w.pr) {
            const done = w.state === 'done' || ['merged', 'closed'].includes(str(w.pr.state))
            chests.push({ w, x: wx, y: chestY, done })
            box(wx - TREE_WORKER_WIDTH / 2, chestY, TREE_WORKER_WIDTH, GEOM.worker.chest)
            line(done ? 'done' : 'work', `M${wx},${wy + GEOM.worker.h} V${chestY}`)
          }
        }
        if (more) line(workerLineCls(batch[0]), `M${x},${fork} V${bottom + 7}`)
      }
      wy = bottom + 19
    }
    // 次の段への線は、中央に駒や名前がある段だけ左端を回る。
    detour = row.some(({ half }, j) => Math.abs(xs[j] - you.x) < half + TREE_GAP / 2)
    trunk = branch
    y = bottom + 18
    i += row.length
  }

  if (quiet.length) {
    y = divider(t('静か {n}体', { n: quiet.length }), y + 6) + 6
    const count = Math.max(1, Math.floor((M - 16) / GEOM.quiet.col))
    const step = Math.floor((M - 16) / count)
    for (let i = 0; i < quiet.length; i += count) {
      quiet.slice(i, i + count).forEach((b, j) => placeUnit(b, 'quiet', TREE_EDGE + 5 + Math.round(step * (j + 0.5)), y))
      y += GEOM.quiet.step
    }
  }
  const desksOnly = [...moving, ...quiet].reduce((n, b) => n + (Number(b.idle) || 0), 0)
  const quietWorkers = quiet.reduce((n, b) => n + list(b.workers).length, 0)
  const summary = [desksOnly ? t('作業机だけ {n}', { n: desksOnly }) : '', quietWorkers ? t('静かな子の作業員 {n}人', { n: quietWorkers }) : ''].filter(Boolean).join(t('・'))
  if (summary) y = divider(t('出さない：{list}', { list: summary }), y + 6, 'dim')
  const hidden = { desksOnly, quietWorkers }
  lines.sort((a, b) => (LINE_ORDER[a.cls] ?? 0) - (LINE_ORDER[b.cls] ?? 0))
  return { width: M, height: y + 8, form: form.id, tree: true, you, queue, lodge, lead: null, units, workers, soloWorkers: [], chests, secs, lines, blocks, hidden }
}

/**
 * 地図の置き場所と線。
 * 入力：bots（並べ替え済み。lead を含む）、width（地図の中の幅）、form（MAP_FORMS の id）、onlyWaiting（❗だけ）、youWaiting（返事待ちの件数）。
 * 戻り値：{ width, height, form, you, queue, lodge, lead, units, workers, chests, secs, lines, blocks, hidden }
 *   lodge：中央の地図だけ。{ x, y, w, h, n, faces, rest, working, waiting }。左寄せは null。
 *   units/lead：{ b, kind: 'bot'|'quiet', x（左はし）, y（上）, sx（キャラの真ん中）, bottom }
 *   workers：{ w, b, x（真ん中）, y }、chests：{ w, x, y, done }、secs：{ text, x, y, cls }、lines：{ cls, d }
 */
export function layoutMap({ bots, soloWorkers = [], width = 360, form = MAP_FORM_DEFAULT, onlyWaiting = false, youWaiting = 0, workerAlign = 'left' } = {}) {
  const M = Math.max(240, Math.min(2000, Math.round(Number(width) || 360)))
  const f = formOf(form)
  if (workerAlign === 'center') return layoutTree({ bots, soloWorkers, width: M, form: f, onlyWaiting, youWaiting })
  const B = f.workers === 'b'
  const aida = f.line === 'aida'
  // B・横：作業員への線は右はしの通り道を下りるので、ボットと静かな子の段は右に通り道を空ける。
  const gutter = B && !aida ? GEOM.gutter : 0
  const all = list(bots)
  const lead = leadOf(all)
  const rest = all.filter((b) => b !== lead)
  let moving = rest.filter(isMoving)
  if (onlyWaiting) moving = moving.filter(isWaitingForYou)
  const quiet = onlyWaiting ? [] : rest.filter((b) => !isMoving(b))
  // どのボットにもつながっていない作業員。許可待ちはいちばん上の段、作業中は「動いている」の段。済み・静かは出さない。
  const soloAll = list(soloWorkers).filter((w) => w && (w.state === 'waiting' || w.state === 'working'))
  const soloWaiting = soloAll.filter((w) => w.state === 'waiting')
  const soloWorking = onlyWaiting ? [] : soloAll.filter((w) => w.state === 'working')

  const blocks = []
  const bands = []
  const secs = []
  const lines = []
  const units = []
  const block = (x1, x2, y1, y2) => blocks.push({ x1, x2, y1, y2 })
  const band = (y1, y2) => bands.push({ y1, y2 })

  // 1. 上の段：あなた → みんなのキュー（9章の8）。
  const ux = Math.round(M * 0.28)
  const qx = Math.round(M * 0.72)
  const you = { x: ux, y: 0 }
  const queue = { x: qx, y: 6 }
  // あなた：キャラ（40）とその下の名前・状態。キュー：札（40×30）とその下の名前・数。線は絵と絵のあいだ（y=22）を通る。
  block(ux - 20, ux + 20, 0, 42)
  block(ux - GEOM.top.you, ux + GEOM.top.you, 42, GEOM.top.h)
  block(qx - 20, qx + 20, 6, 36)
  block(qx - GEOM.top.queue, qx + GEOM.top.queue, 36, GEOM.top.h)
  band(0, GEOM.top.h)
  lines.push({ cls: youWaiting > 0 ? 'wait' : 'quiet', d: `M${ux + 24},22 H${qx - 24}` })

  const unitAt = (b, kind, base, y) => {
    const g = kind === 'quiet' ? GEOM.quiet : GEOM.bot
    const x = Math.round(base - g.w / 2)
    const u = { b, kind, x, y, sx: x + g.sprite, bottom: y + g.h }
    block(x, x + g.w, y, y + g.h)
    return u
  }
  const sec = (text, y, cls = '') => {
    secs.push({ text, x: 12, y, cls })
    block(12, 12 + textW(text), y, y + GEOM.sec.h)
    band(y, y + GEOM.sec.h)
    return y + GEOM.sec.h
  }

  const usable = M - 16 - gutter
  const soloUnits = []
  const placeSoloRows = (items, y0) => {
    if (!items.length) return y0
    const scols = Math.max(1, Math.floor(usable / GEOM.solo.col))
    const scw = usable / scols
    let st = y0
    let yy = y0
    for (let i = 0; i < items.length; i += scols) {
      const row = items.slice(i, i + scols)
      row.forEach((w, j) => {
        const x = Math.round(16 + scw * j + scw / 2 - GEOM.solo.w / 2)
        soloUnits.push({ w, x, y: st })
        block(x, x + GEOM.solo.w, st, st + GEOM.solo.h)
      })
      band(st, st + GEOM.solo.h)
      yy = st + GEOM.solo.h
      st += GEOM.solo.step
    }
    return yy
  }

  // 1-2. ボットなしの許可待ち作業員（いちばん上のユーザー待ちの段）。
  let y = GEOM.top.h
  if (soloWaiting.length) {
    y = sec(t('あなた待ち（作業員） {n}人', { n: soloWaiting.length }), y + 12, 'wait')
    y = placeSoloRows(soloWaiting, y + 12)
  }

  // 2. 指揮ボット（キューのボット）。いなければ、キューから直に線を出す（総指揮のいない人）。
  let src
  let leadU = null
  if (lead) {
    const leadY = soloWaiting.length ? y + 14 : 96
    leadU = unitAt(lead, 'bot', M / 2 - 5, leadY)
    band(leadY, leadU.bottom)
    if (!soloWaiting.length) lines.push({ cls: botLineCls(lead), d: `M${qx},${GEOM.top.h + 2} V84 H${leadU.sx} V96` })
    src = { x: leadU.sx, y: leadU.bottom }
    y = leadU.bottom
  } else {
    src = { x: qx, y: GEOM.top.h + 2 }
  }

  // 3. 動いているボットの段（折り返す）。ボットなしの作業中作業員も同じ「動いている」の段に置く。
  const nMoving = moving.length + (lead && isMoving(lead) ? 1 : 0)
  const movingHead = onlyWaiting
    ? t('あなた待ち {n}体', { n: moving.length })
    : soloWorking.length
      ? (nMoving ? t('動いている {n}体・作業員 {w}人', { n: nMoving, w: soloWorking.length }) : t('動いている 作業員 {w}人', { w: soloWorking.length }))
      : t('動いている {n}体', { n: nMoving })
  y = sec(movingHead, y + 12, 'w')
  const cols = Math.max(1, Math.floor(usable / GEOM.bot.col))
  const cw = usable / cols
  let top = y + 18
  for (let i = 0; i < moving.length; i += cols) {
    const row = moving.slice(i, i + cols)
    row.forEach((b, j) => units.push(unitAt(b, 'bot', 16 + cw * j + cw / 2, top)))
    band(top, top + GEOM.bot.h)
    y = top + GEOM.bot.h
    top = y + 22
  }
  if (soloWorking.length) y = placeSoloRows(soloWorking, moving.length ? top - 8 : y + 14)

  // 4. 作業員（指揮ボットと動いているボットの子）。静かな子の作業員と、端末のない作業机は数だけ。
  const parents = [...(leadU ? [leadU] : []), ...units]
  const SP = aida ? GEOM.worker.gapAida : GEOM.worker.gap
  const items = parents.flatMap((p, j) => list(p.b.workers).map((w, k, ws) => ({ w, p, j, pref: p.sx + (k - (ws.length - 1) / 2) * SP })))
  const nDone = items.filter((o) => o.w.state === 'done').length
  const nIdle = items.filter((o) => o.w.state === 'idle').length
  const desksOnly = [...parents.map((p) => p.b), ...quiet].reduce((n, b) => n + (Number(b.idle) || 0), 0)
  const quietWorkers = quiet.reduce((n, b) => n + list(b.workers).length, 0)
  const hidden = { desksOnly, quietWorkers }
  const workers = []
  const chests = []
  const placeWorkers = (y0) => {
    if (!items.length) return y0
    let yy = sec(t('作業員 {n}人', { n: items.length }) + (nDone || nIdle ? t('（済み{d}・静か{i}）', { d: nDone, i: nIdle }) : ''), y0 + 12, 'w')
    const lo = 12
    const hi = M - 4 - gutter
    const K = Math.max(1, Math.floor((hi - lo) / SP))
    let wy = yy + 14
    for (let i = 0; i < items.length; i += K) {
      const row = items.slice(i, i + K)
      const xs = fila(row.map((o) => o.pref), SP, lo, hi)
      const hasPr = row.some((o) => o.w.pr)
      row.forEach((o, k) => {
        const x = xs[k]
        workers.push({ w: o.w, b: o.p.b, p: o.p, j: o.j, x, y: wy })
        block(x - GEOM.worker.w / 2, x + GEOM.worker.w / 2, wy, wy + GEOM.worker.h)
        if (o.w.pr) {
          const done = o.w.state === 'done' || ['merged', 'closed'].includes(str(o.w.pr.state))
          chests.push({ w: o.w, x, y: wy + 66, done })
          block(x - GEOM.worker.w / 2, x + GEOM.worker.w / 2, wy + 66, wy + 66 + GEOM.worker.chest)
          lines.push({ cls: done ? 'done' : 'work', d: `M${x},${wy + GEOM.worker.h + 1} V${wy + 66}` })
        }
      })
      band(wy, wy + (hasPr ? 66 + GEOM.worker.chest : GEOM.worker.h))
      yy = wy + (hasPr ? 66 + GEOM.worker.chest : GEOM.worker.h)
      wy += hasPr ? GEOM.worker.stepPr : GEOM.worker.step
    }
    return yy
  }
  const note = (y0) => {
    const tt = [desksOnly ? t('作業机だけ {n}', { n: desksOnly }) : '', quietWorkers ? t('静かな子の作業員 {n}人', { n: quietWorkers }) : ''].filter(Boolean).join(t('・'))
    return tt ? sec(t('出さない：{list}', { list: tt }), y0 + 8, 'dim') : y0
  }

  // 5. 静かな子（小さく薄く・短い名前と状態）。左はしの薄い1本から、段ごとに枝。
  const quietU = []
  const placeQuiet = (y0) => {
    if (!quiet.length) return y0
    let yy = sec(t('静か {n}体', { n: quiet.length }), y0 + 12)
    const qcols = Math.max(1, Math.floor(usable / GEOM.quiet.col))
    const qcw = usable / qcols
    let qt = yy + 12
    for (let i = 0; i < quiet.length; i += qcols) {
      const row = quiet.slice(i, i + qcols)
      row.forEach((b, j) => quietU.push(unitAt(b, 'quiet', 16 + qcw * j + qcw / 2, qt)))
      band(qt, qt + GEOM.quiet.h)
      yy = qt + GEOM.quiet.h
      qt += GEOM.quiet.step
    }
    return yy
  }

  if (B) {
    y = placeQuiet(y)
    y = placeWorkers(y)
  } else {
    y = placeWorkers(y)
    y = placeQuiet(y)
  }
  y = note(y)
  const height = y + 8

  // 6. 通り道（段と段のすき間の真ん中の y）。横に動くのはここだけ。
  bands.sort((a, b) => a.y1 - b.y1)
  const corridors = []
  for (let i = 1; i < bands.length; i++) if (bands[i].y1 - bands[i - 1].y2 >= 8) corridors.push(Math.round((bands[i - 1].y2 + bands[i].y1) / 2))
  const below = (yy) => corridors.find((c) => c > yy) ?? yy + 6
  const above = (yy) => [...corridors].reverse().find((c) => c < yy) ?? yy - 6
  const lo = 4
  const hi = M - 4

  /** 間：通り道ごとに、段の中をよけて下りる x を探す（今の x にいちばん近い所。同じ親の線は同じすき間で束になる）。 */
  const routeAida = (sx, sy, tx, ty, startX = sx) => {
    const cs = corridors.filter((c) => c > sy && c < ty)
    if (!cs.length) return `M${sx},${sy} V${ty}`
    let d = `M${sx},${sy}`
    let x = startX
    if (x !== sx) d += ` V${cs[0] - 3} H${x}`
    d += ` V${cs[0]}`
    for (let i = 1; i < cs.length; i++) {
      const nx = clearX(x, cs[i - 1], cs[i], blocks, lo, hi)
      if (nx !== x) d += ` H${nx}`
      d += ` V${cs[i]}`
      x = nx
    }
    return `${d} H${tx} V${ty}`
  }
  /** 横：左はしの背骨（x=8）を通る。まっすぐ下ろせるなら、まっすぐ。 */
  const spine = GEOM.spine
  const straight = (x, y1, y2) => !blocks.some((r) => x > r.x1 - 4 && x < r.x2 + 4 && y2 > r.y1 - 1 && y1 < r.y2 + 1)
  const routeYoko = (sx, sy, tx, ty) => {
    const ca = above(ty)
    const cb = below(sy)
    if (ca <= cb && straight(sx, sy + 1, ca)) return `M${sx},${sy} V${ca} H${tx} V${ty}`
    return `M${sx},${sy} V${cb} H${spine} V${ca} H${tx} V${ty}`
  }

  // 指揮ボットへの線（ボットなしの許可待ち段があるときは、その段をよけて下ろす）。
  if (leadU && soloWaiting.length) {
    const cls = botLineCls(lead)
    lines.push({ cls, d: aida ? routeAida(qx, GEOM.top.h + 2, leadU.sx, leadU.y) : routeYoko(qx, GEOM.top.h + 2, leadU.sx, leadU.y) })
  }
  // ボットへの線（指揮ボットかキューから）。間は、出どころで1体ずつ広げる。
  const n = units.length
  const fan = Math.min(8, 48 / Math.max(1, n))
  units.forEach((u, i) => {
    const cls = botLineCls(u.b)
    if (aida) lines.push({ cls, d: routeAida(src.x, src.y, u.sx, u.y, Math.round(src.x + (i - (n - 1) / 2) * fan)) })
    else lines.push({ cls, d: `M${src.x},${src.y} V${below(src.y)} H${spine} V${above(u.y)} H${u.sx} V${u.y}` })
  })
  // 作業員への線。
  for (const o of workers) {
    const cls = workerLineCls(o.w)
    if (aida) lines.push({ cls, d: routeAida(o.p.sx, o.p.bottom, o.x, o.y) })
    else if (!B) lines.push({ cls, d: routeYoko(o.p.sx, o.p.bottom, o.x, o.y) })
    else {
      // B・横：右はしの通り道（親ごとに3px ずつずらす。段の右はしの駒から4px 以上はなす）を下りる。
      const lane = M - 4 - (o.j % 3) * 3
      const cb = below(o.p.bottom) + ((o.j % 3) - 1) * 3
      lines.push({ cls, d: `M${o.p.sx},${o.p.bottom} V${cb} H${lane} V${above(o.y)} H${o.x} V${o.y}` })
    }
  }
  // 静かな子：左はしの薄い1本から、段ごとに横へ（今のまま）。
  if (quietU.length) {
    const rows = [...new Set(quietU.map((u) => u.y))]
    const last = rows[rows.length - 1]
    lines.push({ cls: 'quiet', d: `M${spine},${below(src.y)} V${last - 4}` })
    for (const ry of rows) {
      const row = quietU.filter((u) => u.y === ry)
      lines.push({ cls: 'quiet', d: `M${spine},${ry - 4} H${row[row.length - 1].sx}` })
    }
  }
  lines.sort((a, b) => (LINE_ORDER[a.cls] ?? 0) - (LINE_ORDER[b.cls] ?? 0))

  return { width: M, height, form: f.id, you, queue, lodge: null, lead: leadU, units: [...units, ...quietU], workers, soloWorkers: soloUnits, chests, secs, lines, blocks, hidden }
}
