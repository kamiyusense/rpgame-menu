// 見本の絵を「ためし」に使う切り替えと、「あなた」の名前・見た目。
// ・小さい絵（地図・全体図・右の棚の行）：ためし（public/sprites-try。表の16職）／立ち絵（public/sprites-try/stand。カードの16職。1職1枚）の2択。
//   その職業の絵がなければ今の絵（public/sprites）。
// ・大きい絵（ぜんいん・ステータス）：いつもカード（public/sprites-try/card。16職）。カードがない職業は今の絵。
// 画面が読む絵はプラグインに入れて配る（だれの PC でも同じ絵）。万一 tryArt が空なら、いつも今の絵になる（エラーにしない）。
// 右の棚の行・なかま・ミニカードは変えない（この部品を通さない）。
import { charaFile, findJob, poseOf } from './zu.js'
import { t as tr } from './i18n/core.js'

export const SP = './sprites/'
export const TRY = './sprites-try/'
export const CARD = './sprites-try/card/'
export const STAND = './sprites-try/stand/'
/** 「あなた」の名前の上限（src/party.js の YOU_NAME_MAX と同じ）。空なら「あなた」。 */
export const YOU_NAME_MAX = 12
export const YOU_DEFAULT = 'あなた'

const NAME = /^[a-z]{2,20}$/

/** 裏方から来た tryArt の形をそろえる（知らない形は「ない」）。 */
export function tryArtOf(x) {
  const small = {}
  const s = x && typeof x === 'object' && x.small && typeof x.small === 'object' && !Array.isArray(x.small) ? x.small : {}
  for (const [job, poses] of Object.entries(s)) if (NAME.test(job) && Array.isArray(poses) && poses.includes('idle')) small[job] = poses.filter((p) => typeof p === 'string')
  const list = (v) => (Array.isArray(v) ? v.filter((j) => typeof j === 'string' && NAME.test(j)) : [])
  return { small, card: list(x?.card), stand: list(x?.stand) }
}

/**
 * いまの見た目：{ tryArt, mode（'try'｜'stand'）, small（ためしの絵を使うか）, stand（立ち絵を使うか）, card（大きい絵をカードにするか）, haveSmall, haveStand, haveCard }。
 * 小さい絵は「ためし／立ち絵」の2択（前の「いま」などは「ためし」）。大きい絵はいつもカード。絵がなければ今の絵（どれも false）。
 */
export function looks(st) {
  const tryArt = tryArtOf(st?.tryArt)
  const haveSmall = Object.keys(tryArt.small).length > 0
  const haveCard = tryArt.card.length > 0
  const haveStand = tryArt.stand.length > 0
  const mode = st?.prefs?.smallArt === 'stand' ? 'stand' : 'try'
  return { tryArt, mode, haveSmall, haveStand, haveCard, small: haveSmall && mode === 'try', stand: haveStand && mode === 'stand', card: haveCard }
}

/**
 * 小さい絵の場所。ためしで、その職業の絵があれば ./sprites-try/（その状態の絵がなければ待機）。
 * 立ち絵で、その職業の立ち絵があれば ./sprites-try/stand/（1職1枚。状態は画面の側のオーラ・札・動きで出す）。
 * 立ち絵がない職業は、ためしの小さい絵（./sprites-try/）を出す（古い絵より見た目がそろうため）。
 * どちらも、その職業の絵がなければ今の絵。
 */
export function smallSrc(job, state, look) {
  if (look?.stand && job && look.tryArt.stand.includes(job.file)) return `${STAND}${job.file}.png`
  const poses = look?.haveSmall ? look.tryArt.small[job?.file] : null
  if (poses) {
    const p = poseOf(state)
    return `${TRY}${job.file}-${poses.includes(p) ? p : 'idle'}.png`
  }
  return `${SP}${charaFile(job, state)}`
}

/** 大きいカードの場所。その職業のカードがあれば ./sprites-try/card/（いつもカード）。なければ null（今の大きい絵）。 */
export const cardSrc = (job, look) => (look?.card && job && look.tryArt.card.includes(job.file) ? `${CARD}${job.file}.png` : null)

/** 「あなた」の名前（覚えの youName。空なら「あなた」）。字の数で 12 字まで。 */
export function youName(prefs) {
  const t = typeof prefs?.youName === 'string' ? prefs.youName.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, '').trim() : ''
  return [...t].slice(0, YOU_NAME_MAX).join('').trim() || tr(YOU_DEFAULT)
}
/** 「あなた」の見た目の職業（覚えの youLook）。選んでいなければ null（今の「あなた」の絵＝王様）。 */
export const youJob = (prefs) => (prefs?.youLook ? findJob(prefs.youLook) : null)
/** 「あなた」の絵の場所（小さい絵）。waiting：あなた待ちがあるか。 */
export function youSrc(prefs, look, waiting = false) {
  const job = youJob(prefs)
  if (!job) return `${SP}king-${waiting ? 'wait' : 'idle'}.png`
  return smallSrc(job, waiting ? 'waiting' : 'listening', look)
}

/** 画面で絵として当ててよい場所か（party-app.js の draw。決まった置き場所の png だけ）。 */
export const BG_OK = /^\.\/(?:sprites|art|sprites-try|sprites-try\/card|sprites-try\/stand)\/[a-z0-9-]+\.png$/
