// 画面の絵（./sprites・./sprites-try の png）を、少しずつ読んで手元に取っておく。
// Orca は窓の中の png を同時に32本までしか配らず、超えた分は待たずに断る（503）。使い回しもさせない（no-store）。
// 職業を選ぶ所のように絵が40枚ほど一度に並ぶと、あとの方の絵が断られて空の枠になる。
// そこで、同時に読むのは ART_MAX 本まで。読めた絵は blob の URL にして取っておき、描き直しでは読み直さない。
// 断られた・読めなかった絵は、少し待って読み直す。ただし回数に上限がある：
//   ・混んでいて断られた（503）：Orca が空くのを待つだけなので、多め（ART_BUSY_TRIES 回）まで読み直す。
//   ・それ以外で読めなかった：何度読んでも同じことが多いので、ART_FAIL_TRIES 回まで。
//   ・ない絵（404）：読み直さない。
// あきらめた絵は空の枠のまま。窓を開き直すと、また読みに行く。
// 取っておいた blob の URL は、窓を閉じるとき（clear）にまとめて手放す。

/** 同時に読む数（Orca の上限 32 より十分少なく）。 */
export const ART_MAX = 6
/** 読み直すまでの待ち（ms）。最後の待ちをくり返す。 */
export const ART_RETRY_MS = Object.freeze([500, 2000, 5000])
/** 混んでいて断られた（503）ときに読む回数の上限（はじめの1回を含む）。 */
export const ART_BUSY_TRIES = 20
/** それ以外で読めなかったときに読む回数の上限（はじめの1回を含む）。 */
export const ART_FAIL_TRIES = 3

/**
 * load(url) は Promise<string>（画面に当てる URL）を返す。読めなければ例外。
 *   err.gone が true：もう読み直さない。err.busy が true：混んでいただけ（多めに読み直す）。
 * onReady(url, src)：読めたときに1回呼ぶ。中で例外が出ても、読み手は止まらない（onError に渡す）。
 * release(src)：取っておいた URL が要らなくなったときに呼ぶ（blob の URL を手放す）。
 * 戻り値：{ get(url, { first }), clear() }。
 *   first が true の絵は、列のいちばん前に入れる（もう並んでいれば前へ出す）。見本の並び（職業を選ぶ所）より、
 *   パーティ・地図の絵を先に読む（開いてすぐ職業を押しても、選んだ絵が見本の後ろで待たない）。
 *   get は読めていれば当てる URL、まだなら null を返し、読む順番に並べる。
 *   clear は取っておいた URL を全部手放して、はじめからにする（読みかけの分は、届いたら手放す）。
 */
export function createArtLoader({
  load,
  onReady = () => {},
  onError = () => {},
  release = () => {},
  max = ART_MAX,
  retryMs = ART_RETRY_MS,
  busyTries = ART_BUSY_TRIES,
  failTries = ART_FAIL_TRIES,
  wait = (f, ms) => setTimeout(f, ms)
}) {
  const done = new Map()
  const busy = new Map()
  const fail = new Map()
  const queued = new Set()
  const gone = new Set()
  let queue = []
  let active = 0
  let round = 0
  const letGo = (src) => {
    try {
      release(src)
    } catch (e) {
      onError(e)
    }
  }
  const pump = () => {
    while (active < max && queue.length) {
      const url = queue.shift()
      const mine = round
      active++
      Promise.resolve()
        .then(() => load(url))
        .then((src) => {
          // clear のあとに届いた分は、取っておかずに手放す。
          if (mine !== round) return letGo(src)
          const old = done.get(url)
          if (old !== undefined && old !== src) letGo(old)
          done.set(url, src)
          busy.delete(url)
          fail.delete(url)
          queued.delete(url)
          try {
            onReady(url, src)
          } catch (e) {
            onError(e)
          }
        }, (err) => {
          if (mine !== round) return
          const giveUp = () => {
            gone.add(url)
            queued.delete(url)
            busy.delete(url)
            fail.delete(url)
          }
          if (err?.gone) return giveUp()
          const count = err?.busy ? busy : fail
          const n = (count.get(url) ?? 0) + 1
          count.set(url, n)
          if (n >= (err?.busy ? busyTries : failTries)) return giveUp()
          const ms = retryMs[Math.min(n - 1, retryMs.length - 1)]
          wait(() => {
            if (mine !== round) return
            queue.push(url)
            pump()
          }, ms)
        })
        .finally(() => {
          active--
          pump()
        })
    }
  }
  return {
    get(url, { first = false } = {}) {
      if (done.has(url)) return done.get(url)
      if (gone.has(url)) return null
      if (!queued.has(url)) {
        queued.add(url)
        if (first) queue.unshift(url)
        else queue.push(url)
        pump()
      } else if (first) {
        // 並んでいれば前へ出す（読んでいる途中・読み直しを待っている分は、列にいないので何もしない）。
        const i = queue.indexOf(url)
        if (i > 0) {
          queue.splice(i, 1)
          queue.unshift(url)
        }
      }
      return null
    },
    clear() {
      round++
      for (const src of done.values()) letGo(src)
      done.clear()
      busy.clear()
      fail.clear()
      queued.clear()
      gone.clear()
      queue = []
    }
  }
}

/**
 * 窓の中で使う読み方：fetch で読んで blob の URL にする（Orca の窓は img-src に blob: を許している）。
 * 混んでいて断られた（503）ときは err.busy、ない絵（404）は err.gone を付けて投げる。
 * 戻り値の関数には release（blob の URL を手放す）が付いている。
 * fetch・URL.createObjectURL がない所（テストのまね・古い作り）では null（今までどおり、その場所をそのまま当てる）。
 */
export function windowArtLoad(win) {
  if (!win || typeof win.fetch !== 'function' || typeof win.URL?.createObjectURL !== 'function') return null
  const load = async (url) => {
    const r = await win.fetch(url, { cache: 'no-store' })
    if (r.status === 404) throw Object.assign(new Error('no such picture'), { gone: true })
    if (r.status === 503) throw Object.assign(new Error('picture busy'), { busy: true })
    if (!r.ok) throw new Error(`picture ${r.status}`)
    return win.URL.createObjectURL(await r.blob())
  }
  load.release = (src) => {
    if (typeof win.URL.revokeObjectURL === 'function') win.URL.revokeObjectURL(src)
  }
  return load
}
