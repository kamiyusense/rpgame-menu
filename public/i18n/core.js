// 言葉のしくみ（辞書そのものは読まない）。スマホの画面は、使う言葉の辞書だけを読んで addDict で入れる（開くたびに9つ読まない）。
//   PC の画面・裏方・テストは ./index.js（このしくみ＋9つの辞書）を読む。
// 画面の言葉とボットへの返事を、日本語・英語・中国語（簡体字・繁体字）で出す部品。
// 韓国語・スペイン語・ポルトガル語・フランス語・ドイツ語を足して9つ。
// ・辞書の鍵は日本語の文そのもの（ja.js が鍵の一覧）。ほかの <id>.js は「日本語の文 → その言葉の文」（純粋な UTF-8）。
//   足りない言葉は日本語に落ちる（鍵が日本語の文なので、画面に辞書の名前が出ない）。
// ・文の中の差し込みは {n} のような名前（t('返事待ち {n}件', { n: 3 })）。
// ・window・document に触らない（裏方・テスト・スマホの画面からも読めるように）。
// ・言葉を足すときは、<id>.js を作り、ここの LANGS と index.js に1行ずつ足して、detectLang に行き先を足す（鍵は9つの辞書でそろえる）。

/** 選べる言葉（せっていの並び）。名前はその言葉自身で書く。 */
export const LANGS = Object.freeze([
  Object.freeze({ id: 'ja', label: '日本語' }),
  Object.freeze({ id: 'en', label: 'English' }),
  Object.freeze({ id: 'zh-CN', label: '简体中文' }),
  Object.freeze({ id: 'zh-TW', label: '繁體中文' }),
  Object.freeze({ id: 'ko', label: '한국어' }),
  Object.freeze({ id: 'es', label: 'Español' }),
  Object.freeze({ id: 'pt', label: 'Português' }),
  Object.freeze({ id: 'fr', label: 'Français' }),
  Object.freeze({ id: 'de', label: 'Deutsch' })
])
export const DEFAULT_LANG = 'ja'
/** 読んである辞書（日本語は鍵がそのまま文なので、いつも使える）。 */
const DICTS = { ja: null }
export function addDict(id, dict) {
  if (langOf(id) && id !== 'ja' && dict) DICTS[id] = dict
}
export const hasDict = (id) => id === 'ja' || (langOf(id) !== '' && Object.hasOwn(DICTS, id))

/** 決まった形の言葉の id か。違えば ''（「まだ選んでいない」＝Orca か OS の言葉に合わせる）。 */
export const langOf = (x) => (LANGS.some((l) => l.id === x) ? x : '')

/**
 * Orca か OS の言葉（'ja-JP'・'en_US.UTF-8'・'zh-Hans-CN' など）から、出す言葉を決める。
 * いちばん前の言葉だけを見る。日本語・中国語・韓国語・スペイン語・ポルトガル語・フランス語・ドイツ語のどれでもなければ英語。
 * 中国語：台湾・香港・マカオ（zh-TW・zh-HK・zh-MO）と繁体字の書き方（zh-Hant）は繁体字、ほか（zh-CN・zh-SG・zh-Hans・zh）は簡体字。
 */
export function detectLang(locales) {
  const first = (Array.isArray(locales) ? locales : [locales]).map((x) => String(x ?? '').trim()).find((x) => x && x !== 'C' && x !== 'POSIX')
  const l = String(first ?? '').toLowerCase().split(/[.@]/)[0].replace(/_/g, '-')
  if (l.startsWith('ja')) return 'ja'
  if (l.startsWith('zh')) return /^zh(-hant|-tw|-hk|-mo)(-|$)/.test(l) || /-hant(-|$)/.test(l) ? 'zh-TW' : 'zh-CN'
  for (const id of ['ko', 'es', 'pt', 'fr', 'de']) if (l === id || l.startsWith(id + '-')) return id
  return 'en'
}

/** Orca の画面の言葉（orca.locale）から出す言葉。無い・9つのどれでもないときは ''（OS の言葉に任せる）。 */
export function orcaLang(tag) {
  if (typeof tag !== 'string') return ''
  const l = detectLang(tag)
  return l !== 'en' || /^en(?:[-_.@]|$)/i.test(tag.trim()) ? l : ''
}

let current = DEFAULT_LANG
/** 画面の言葉を決める（知らない値・辞書をまだ読んでいない言葉なら変えない）。 */
export function setLang(id) {
  const l = langOf(id)
  if (l && hasDict(l)) current = l
  return current
}
export const getLang = () => current

/** 画面の状態から言葉を決める：せっていで選んだ言葉 → 裏方が決めた言葉（Orca か OS の言葉） → 日本語。 */
export const langOfState = (st) => langOf(st?.prefs?.lang) || langOf(st?.lang) || DEFAULT_LANG

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k] ?? '') : m)) : s)

/** lang の言葉で key を引く。足りなければ日本語（key そのもの）。 */
export function tl(lang, key, vars) {
  const d = DICTS[langOf(lang) || DEFAULT_LANG]
  const s = d && Object.hasOwn(d, key) && typeof d[key] === 'string' && d[key] ? d[key] : key
  return fill(s, vars)
}
/** いまの画面の言葉で key を引く。 */
export const t = (key, vars) => tl(current, key, vars)

// ---- 地域の書き方（並び順・時刻・数）を選んだ言葉に合わせる ----
/** 言葉の id を Intl に渡す地域の名前に（9つの id はそのまま BCP 47 の名前）。知らなければ日本語。 */
export const localeOf = (lang) => langOf(lang) || DEFAULT_LANG
const collators = new Map()
/** 言葉ごとの並べ方（作り直さない）。日本語は今までの localeCompare(x, 'ja') と同じ並び。 */
export function collatorOf(lang) {
  const l = localeOf(lang)
  let c = collators.get(l)
  if (!c) {
    try {
      c = new Intl.Collator(l)
    } catch {
      c = new Intl.Collator(DEFAULT_LANG)
    }
    collators.set(l, c)
  }
  return c
}
/** 2つの文を lang の並び順で比べる（lang を省くと今の画面の言葉）。 */
export const compareText = (a, b, lang = current) => collatorOf(lang).compare(String(a ?? ''), String(b ?? ''))
/**
 * 通知（画面の下・ひとことの窓の知らせ）：訳さずに日本語の文（辞書の鍵）と差し込みの値で持ち、描くときに tx でその時の言葉にする。
 * 差し込みの {why} は裏方の文のまま入れる（描くときに訳す）。
 */
export const note = (key, vars) => tl(DEFAULT_LANG, key, vars)

// ---- 裏方から届く文（「送った記録を読めない（EPERM）」など、差し込みのある日本語の文）を画面の言葉にする ----
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// 鍵の一覧は、その言葉の辞書の鍵（9つとも同じ鍵・同じ並び）。
let patterns = null
const patternsOf = (l) =>
  (patterns ??= Object.keys(DICTS[l]).filter((k) => /\{\w+\}/.test(k))
    .map((k) => {
      const names = []
      const re = new RegExp(`^${k.split(/(\{\w+\})/).map((p) => (/^\{\w+\}$/.test(p) ? (names.push(p.slice(1, -1)), '([\\s\\S]*?)') : esc(p))).join('')}$`)
      return { k, re, names, fixed: k.replace(/\{\w+\}/g, '').length }
    })
    // 短い形（「{n}体」「{name}（{state}）」など）は、どんな文にも合ってしまうので使わない。
    .filter((p) => p.fixed >= 6)
    .sort((a, b) => b.fixed - a.fixed))

/**
 * 裏方から届いた日本語の文を、lang の言葉に（辞書にそのままある文 → 差し込みのある文の形に合うもの）。
 * 差し込まれた所は {why}（失敗の理由など、裏方の文）だけを、辞書にあれば訳す（入れ子の文）。どれにも合わなければ、届いた文のまま。
 * 名前・答え・ボットの文など、ほかの差し込みは訳さない（「なし」と答えたのに「None」と出さない）。
 */
export function txl(lang, text, depth = 0) {
  const s = String(text ?? '')
  const l = langOf(lang) || DEFAULT_LANG
  if (!s || l === 'ja' || !hasDict(l)) return s
  if (Object.hasOwn(DICTS[l], s)) return tl(l, s)
  if (depth > 2) return s
  for (const p of patternsOf(l)) {
    const m = p.re.exec(s)
    if (!m) continue
    const vars = Object.fromEntries(p.names.map((n, i) => [n, n === 'why' ? txl(l, m[i + 1], depth + 1) : m[i + 1]]))
    return tl(l, p.k, vars)
  }
  return s
}
export const tx = (text) => txl(current, text)
