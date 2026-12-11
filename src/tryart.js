// 「ためし」の絵（GPT で作った絵から切り出したもの）が、どれだけあるかを調べる。
// 画面が読む絵は public/sprites-try/ に入れて配る（だれの PC でも同じ絵）。
// 万一 manifest.json が読めないときは何もない形を返し、画面は今の絵になる（エラーにしない）。
// 読むのは manifest.json と、そこに書かれた絵があるかどうかだけ（絵の中身は読まない）。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** 何もない形（絵がない PC）。 */
export const NO_TRY_ART = Object.freeze({ small: Object.freeze({}), card: Object.freeze([]), stand: Object.freeze([]) })
/** ためしの絵がある状態の名前（public/zu.js の BASIC_POSES と同じ）。 */
const POSES = ['idle', 'work', 'wait', 'rest']
const NAME = /^[a-z]{2,20}$/

/**
 * dir（public/sprites-try）を調べて、{ small: { 職業: [ある状態] }, card: [職業], stand: [職業] } を返す。
 * standは立ち絵（stand/<職業>.png。キャラだけ・1職1枚）。
 * small は待機（idle）の絵がある職業だけ（ほかの状態がなければ、画面は待機の絵を使う）。
 * manifest.json がない・読めない・形が違うときは NO_TRY_ART。書いてあっても、絵のファイルがなければ入れない。
 */
export function readTryArt(dir, { exists = existsSync, read = (p) => readFileSync(p, 'utf8') } = {}) {
  let m
  try {
    if (!exists(join(dir, 'manifest.json'))) return NO_TRY_ART
    m = JSON.parse(read(join(dir, 'manifest.json')))
  } catch {
    return NO_TRY_ART
  }
  if (!m || typeof m !== 'object') return NO_TRY_ART
  const small = {}
  const smallIn = m.small && typeof m.small === 'object' && !Array.isArray(m.small) ? m.small : {}
  for (const [job, poses] of Object.entries(smallIn).slice(0, 100)) {
    if (!NAME.test(job) || !Array.isArray(poses)) continue
    const have = POSES.filter((p) => poses.includes(p) && exists(join(dir, `${job}-${p}.png`)))
    if (have.includes('idle')) small[job] = have
  }
  const card = (Array.isArray(m.card) ? m.card.slice(0, 100) : []).filter((job) => typeof job === 'string' && NAME.test(job) && exists(join(dir, 'card', `${job}.png`)))
  const stand = (Array.isArray(m.stand) ? m.stand.slice(0, 100) : []).filter((job) => typeof job === 'string' && NAME.test(job) && exists(join(dir, 'stand', `${job}.png`)))
  return { small, card: [...new Set(card)], stand: [...new Set(stand)] }
}

/** 調べ直す間（絵を切り直しても、この時間がたてば画面に出る）。 */
export const TRY_ART_EVERY_MS = 60_000

/** 1分に1回まで調べ直す読み手。get() はいつもすぐ返す（調べるのは小さいファイルだけ）。 */
export function createTryArtReader(dir, { now = () => Date.now(), read = readTryArt } = {}) {
  let last = null
  let at = -Infinity
  return {
    get() {
      if (!last || now() - at >= TRY_ART_EVERY_MS) {
        last = read(dir)
        at = now()
      }
      return last
    }
  }
}
