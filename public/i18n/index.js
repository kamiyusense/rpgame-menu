// 画面の言葉：しくみ（./core.js）に、9つの辞書を全部入れたもの。PC の画面・裏方・テストはこちらを読む。
// スマホの画面（phone.js）は ./core.js だけを読み、使う言葉の辞書を1つだけ読む。言葉を足すときは、ここにも1行ずつ足す。
import { addDict } from './core.js'
import JA from './ja.js'
import EN from './en.js'
import ZH_CN from './zh-CN.js'
import ZH_TW from './zh-TW.js'
import KO from './ko.js'
import ES from './es.js'
import PT from './pt.js'
import FR from './fr.js'
import DE from './de.js'

/** 辞書（テストで鍵のそろいを見る）。 */
export const DICTIONARIES = Object.freeze({ ja: null, en: EN, 'zh-CN': ZH_CN, 'zh-TW': ZH_TW, ko: KO, es: ES, pt: PT, fr: FR, de: DE })
export const JA_KEYS = JA
for (const [id, dict] of Object.entries(DICTIONARIES)) addDict(id, dict)

export * from './core.js'
