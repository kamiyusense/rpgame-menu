// スマホから RPGameMenu の画面を見るための、PC 内限定（127.0.0.1）の小さな HTTP サーバー。
//   - 最初はオフ。使う人が設定でオンにしたときだけ 127.0.0.1 で待ち受ける（0.0.0.0 では待たない）。
//   - 読むのは GET / HEAD。書く操作（POST）は次の3種類だけで、ほかは 405 で断る。
//       ・POST /api/pair：ペアリングコードの交換（入口の鍵の受け渡しで、ボットには何も送らない）。
//       ・POST /api/answer・/api/next：きめることに答えを送る・つぎへ進む（入口の守りを通った機器だけ）。
//       ・POST /api/act：せっていなどの書く操作（決まった名前 PHONE_ACT_OPS だけ。守りは答えと同じ）。
//   - ランダムな「つなぐ鍵」か、その鍵で作ったセッションを持つ機器だけが中身を見られる（鍵・番号はログに出さない）。
//     鍵なしで返すのは、入り直しの案内（401）と、ホーム画面に追加するための説明書・アイコンだけ。
//   - Host ヘッダは 127.0.0.1・localhost・設定に足したホスト名だけ受ける。
//   - Orca 本体やファイル・端末には直接つながず、このプラグインの画面とデータだけを返す（答え・つぎ・せっていなどは、裏方の決まった操作だけ）。
// 使い捨てのペアリングコード（8桁・90秒・1回だけ）を POST /api/pair で、その機器だけのセッション Cookie と交換できる。
//   - つなぐ鍵（?k=）は今までどおり使える。セッションは鍵そのものを機器に渡さず、鍵を作り直すと全部切れる。
//   - コードはこの裏方の中だけで覚える（保存しない・ログに出さない）。
// まちがいは送り元ごとに数える（ほかの機器のまちがいで止めない）。まちがいが続いた送り元だけ、しばらく受け付けない。
//   - 何も入れていない送信は数えない。受け付けを止めても、出してあるコードは消さない（コードは期限か、使ったときに消える）。
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { blockedPage, pageLangOf, pairPage } from './phone-pages.js'

export const DEFAULT_PHONE_PORT = 19865
export const PHONE_COOKIE = 'rpg_phone_key'
// ペアリングコードで入った機器のセッション Cookie（中身はランダムな番号。つなぐ鍵は入れない）。
export const PHONE_SESSION_COOKIE = 'rpg_phone_sid'
/** ペアリングコードの桁数・寿命（60〜120秒のあいだ）・まちがいの上限。 */
export const PAIR_CODE_DIGITS = 8
export const PAIR_CODE_TTL_MS = 90_000
export const PAIR_FAIL_WINDOW_MS = 60_000
/** 1つの送り元が PAIR_FAIL_WINDOW_MS の間にまちがえてよい回数（超えたら、その送り元だけ受け付けない）。 */
export const PAIR_MAX_FAILS_PER_WINDOW = 5
/**
 * 全部の送り元を合わせた上限（送り元を偽って数を分けても、総当たりはここで止まる）。
 * 8桁のコードに対して、90秒の間に試せるのは多くてもこの2倍まで。超えている間は、だれからも受け付けない（コードは消さない）。
 */
export const PAIR_MAX_FAILS_GLOBAL = 30
/** まちがいを分けて覚える送り元の数（超えた分は1つにまとめて数える）。 */
export const PAIR_MAX_SOURCES = 64
/** セッションの寿命：使わないまま30日、または作ってから90日で切れる。覚えるのは20台まで（古い順に捨てる）。 */
export const SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000
export const SESSION_MAX_MS = 90 * 24 * 60 * 60 * 1000
export const MAX_SESSIONS = 20
/** セッションの期限・Cookie を出し直す間（これより延びるときだけ書き直す。1日に1回ほど）。 */
export const SESSION_REFRESH_MS = 24 * 60 * 60 * 1000
const SESSION_ID_RE = /^[A-Za-z0-9_-]{43}$/
const MAX_PAIR_BYTES = 1024
// ホーム画面に追加するときのアイコン（6つから選ぶ）。最初はドット絵（ドット全身）。
export const PHONE_ICONS = Object.freeze(['real-face', 'real-bust', 'chibi-face', 'chibi-bust', 'dot-face', 'dot'])
export const DEFAULT_PHONE_ICON = 'dot'
/** アイコンの名前を整える（6つのどれでもなければ最初のアイコン）。 */
export function phoneIconOf(raw) {
  return typeof raw === 'string' && PHONE_ICONS.includes(raw) ? raw : DEFAULT_PHONE_ICON
}
/** 6つの絵が1つも入っていない配り方のときに使う、ドット絵のアイコン（public/sprites の絵から作った）。選ぶものではないので、設定には覚えない。 */
export const SPARE_PHONE_ICON = 'pixel'
/** このプラグインのフォルダに、192・512 の2枚ともあるアイコンの名前（6つのうち）。1つも無ければ予備のドット絵だけ。 */
export function phoneIconsIn(rootDir) {
  const at = (v, size) => join(rootDir, 'public', 'pwa', `${v}-${size}.png`)
  const have = PHONE_ICONS.filter((v) => existsSync(at(v, 192)) && existsSync(at(v, 512)))
  return have.length ? have : [SPARE_PHONE_ICON]
}
/** 選んであるアイコンの絵が無いときは、最初のアイコン、それも無ければ、ある絵の先頭にする（覚えてある選択は変えない）。 */
export function shownPhoneIcon(raw, icons = PHONE_ICONS) {
  const want = phoneIconOf(raw)
  return icons.includes(want) ? want : icons.includes(DEFAULT_PHONE_ICON) ? DEFAULT_PHONE_ICON : icons[0] ?? SPARE_PHONE_ICON
}

const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png'
}

const PHONE_ASSETS = new Set([
  'phone.js', 'phone-boot.js', 'phone-ios.js', 'phone-dict.js', 'party-ui.js', 'party-core.js', 'party-map.js', 'party-office.js',
  'try-art.js', 'link.js', 'zu.js', 'zu.css', 'party.css',
  // 言葉の辞書（9つの言葉）
  'i18n/core.js', 'i18n/index.js', 'i18n/ja.js', 'i18n/en.js', 'i18n/zh-CN.js', 'i18n/zh-TW.js',
  'i18n/ko.js', 'i18n/es.js', 'i18n/pt.js', 'i18n/fr.js', 'i18n/de.js',
  // party-ui.js が QR の部品を読むので、スマホの画面でも読めるようにする（中身は計算だけ）。
  'qr.js'
])
const PHONE_IMAGE = /^(?:sprites|sprites-try(?:\/card|\/stand)?)\/[a-z0-9-]+\.png$/
// ホーム画面のアイコン（6種類 × 192・512）。
const PHONE_PWA_ICON = /^pwa\/(?:real-face|real-bust|chibi-face|chibi-bust|dot-face|dot|pixel)-(?:192|512)\.png$/
const HOST_RE =/^(?:localhost|127\.0\.0\.1|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)$/
const MAX_HOSTS = 20

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
}

/** ランダムな「つなぐ鍵」（URL にそのまま使える 32 文字前後）。 */
export function generatePhoneToken() {
  return randomBytes(24).toString('base64url')
}

/** Host ヘッダまたは設定のホスト名を小文字のホスト名だけに整える。不正なら ''。 */
export function normalizeHost(raw) {
  if (typeof raw !== 'string') return ''
  const s = raw.trim().toLowerCase()
  if (!s || s.length > 255 || /[\s/@\\?#,;'"\[\]]/.test(s)) return ''
  let host = s
  const colon = s.indexOf(':')
  if (colon !== -1) {
    if (s.indexOf(':', colon + 1) !== -1) return ''
    const portStr = s.slice(colon + 1)
    if (!/^\d{1,5}$/.test(portStr)) return ''
    const port = Number(portStr)
    if (port < 1 || port > 65535) return ''
    host = s.slice(0, colon)
  }
  if (!HOST_RE.test(host)) return ''
  return host
}

/** 設定の許可ホスト一覧（配列または改行・カンマ・空白区切りの文字）を整える。 */
export function parseAllowedHosts(input) {
  const rawList = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\r\n,\s]+/)
      : []
  const out = []
  const seen = new Set()
  for (const item of rawList) {
    const h = normalizeHost(String(item ?? ''))
    if (!h || h === '127.0.0.1' || h === 'localhost' || seen.has(h)) continue
    seen.add(h)
    out.push(h)
    if (out.length >= MAX_HOSTS) break
  }
  return out
}

/** Host ヘッダが許可された相手（127.0.0.1・localhost・設定に足したホスト名）か確かめる。 */
export function isAllowedHost(hostHeader, extraHosts = []) {
  const h = normalizeHost(hostHeader)
  if (!h) return false
  if (h === '127.0.0.1' || h === 'localhost') return true
  const allowed = parseAllowedHosts(extraHosts)
  return allowed.includes(h)
}

/**
 * スマホ接続の設定を整える（最初はオフ）。
 * スマホからは、いつもきめることに答えられる（前の版で保存した allowAnswer は読まない。裏方が読んだときに設定から消す）。
 */
export function phoneConfigOf(raw) {
  const o = raw && typeof raw === 'object' ? raw : {}
  const p = Number(o.port)
  const port = Number.isInteger(p) && ((p >= 1024 && p <= 65535) || p === 0) ? p : DEFAULT_PHONE_PORT
  // スマホ側の入口（Tailscale serve の HTTPS）の番号。443 なら URL に番号を付けない。
  const rp = Number(o.remotePort)
  const remotePort = Number.isInteger(rp) && rp >= 1 && rp <= 65535 ? rp : 443
  const allowedHosts = parseAllowedHosts(o.allowedHosts)
  // 「スマホでつなぐ」が Tailscale から自動で入れた名前（手で入れたホストと分けるため）。一覧にないときは ''。
  const auto = normalizeHost(String(o.autoHost ?? ''))
  const autoHost = auto && allowedHosts.includes(auto) ? auto : ''
  return {
    enabled: o.enabled === true,
    port,
    remotePort,
    autoHost,
    allowedHosts,
    icon: phoneIconOf(o.icon)
  }
}

/** Tailscale Funnel（インターネットのだれでも）から来た通信か。名前の大文字小文字・_ と - の違いも同じに見る。 */
export const FUNNEL_HEADER = 'tailscale-funnel-request'
export function isFunnelRequest(req) {
  const raw = Array.isArray(req?.rawHeaders) ? req.rawHeaders : []
  for (let i = 0; i < raw.length; i += 2) {
    if (String(raw[i]).toLowerCase().replace(/_/g, '-') === FUNNEL_HEADER) return true
  }
  return req?.headers?.[FUNNEL_HEADER] !== undefined
}

/** 定数時間で鍵を比べる。空文字や長さが違うときは false。 */
export function tokenMatches(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false
  if (!provided || !expected) return false
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function parseCookies(header) {
  const out = {}
  if (typeof header !== 'string' || !header) return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    if (k) out[k] = v
  }
  return out
}

/** リクエストから鍵を取り出す（?k= → x-rpg-key → Authorization: Bearer → Cookie）。 */
export function extractToken(req, urlObj) {
  const q = urlObj.searchParams.get('k')
  if (q) return { token: q, fromQuery: true }
  const hdr = req.headers['x-rpg-key']
  if (typeof hdr === 'string' && hdr.trim()) return { token: hdr.trim(), fromQuery: false }
  const auth = req.headers.authorization
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim()
    if (t) return { token: t, fromQuery: false }
  }
  const cookies = parseCookies(req.headers.cookie)
  if (cookies[PHONE_COOKIE]) return { token: cookies[PHONE_COOKIE], fromQuery: false }
  return { token: '', fromQuery: false }
}

/** スマホへ渡す URL を作る（許可ホストがあればその HTTPS URL も作る。入口が 443 以外なら番号を付ける）。 */
export function phoneUrl(cfg, token, actualPort) {
  const port = Number.isInteger(actualPort) && actualPort > 0 ? actualPort : cfg.port
  const q = token ? `?k=${encodeURIComponent(token)}` : ''
  const localUrl = `http://127.0.0.1:${port}/${q}`
  const host = cfg.allowedHosts?.[0] ?? ''
  const rp = Number(cfg.remotePort)
  const portPart = Number.isInteger(rp) && rp > 0 && rp !== 443 ? `:${rp}` : ''
  const remoteUrl = host ? `https://${host}${portPart}/${q}` : ''
  return { localUrl, remoteUrl }
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    ...extraHeaders
  })
  res.end(body)
}

/**
 * /api/party の中身の印（ETag）。作った時刻 at と読んだ時刻 readAt は印に入れない（中身が同じなら同じ印）。
 * 鍵は中身に入らない（入れる前に消す）ので、印からも分からない。
 */
export function partyTag(safe) {
  // 読んだ時刻 readAt も画面に出さないので印に入れない（時刻だけ進んだときは 304）。
  const { at: _at, readAt: _readAt, ...rest } = safe && typeof safe === 'object' ? safe : {}
  return '"' + createHash('sha256').update(JSON.stringify(rest)).digest('base64url').slice(0, 32) + '"'
}
/** If-None-Match に印が入っているか（弱い印 W/ も同じに見る。"*" は使わない：中身を一度も受け取っていない画面に本文なしを返さない）。 */
export function tagMatches(header, tag) {
  if (typeof header !== 'string' || !header) return false
  return header.split(',').map((x) => x.trim().replace(/^W\//, '')).some((x) => x === tag)
}

function sendEmpty(res, status, extraHeaders = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...extraHeaders })
  res.end()
}

/**
 * ホーム画面に追加するための説明書（Web App Manifest）。鍵は入れない（start_url も鍵なしの /）。
 * 開いたときは Cookie の鍵で入る。オフラインのしくみ（Service Worker）は足さない（スマホに古い質問や会話を残さない）。
 */
export function phoneManifest(icon, icons = PHONE_ICONS) {
  const name = shownPhoneIcon(icon, icons)
  return {
    name: 'RPGameMenu',
    short_name: 'RPGameMenu',
    start_url: '/',
    display: 'standalone',
    background_color: '#19133f',
    theme_color: '#261e5e',
    icons: [
      { src: `/public/pwa/${name}-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `/public/pwa/${name}-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' }
    ]
  }
}

/** phone.html のアイコンの指定（apple-touch-icon・icon）を選んだアイコンに差し替える。 */
export function phoneHtmlWithIcon(html, icon, icons = PHONE_ICONS) {
  const name = shownPhoneIcon(icon, icons)
  return String(html).replace(/\/public\/pwa\/(?:real-face|real-bust|chibi-face|chibi-bust|dot-face|dot)-192\.png/g, `/public/pwa/${name}-192.png`)
}

// 案内（401・403）のページは phone-pages.js（9つの言葉）。言葉を言わなければ英語。
export { pageLangOf }
const PAIR_VARS = Object.freeze({ digits: PAIR_CODE_DIGITS, sec: Math.round(PAIR_CODE_TTL_MS / 1000) })
/** 鍵が合わないときの案内と、ペアリングコードを入れる欄（notice：まちがいの知らせの名前）。 */
export const unauthorizedHtml = (notice = '', lang = 'en') => pairPage(notice, lang, PAIR_VARS)
/** 許されていない Host で画面を開いたときの案内。 */
export const forbiddenHostHtml = (lang = 'en') => blockedPage('host', lang)
/** 公開（Funnel）の入口から画面を開いたときの案内。 */
export const funnelBlockedHtml = (lang = 'en') => blockedPage('funnel', lang)
/**
 * ブラウザが画面として開こうとしているか（Accept に text/html があり、GET か、フォームの送信）。
 * 401 の案内のフォーム（POST・application/x-www-form-urlencoded）にも、JSON ではなく案内の画面を返す。
 */
const wantsHtml = (req) => {
  const method = String(req?.method ?? 'GET').toUpperCase()
  const form = method === 'POST' && String(req?.headers?.['content-type'] ?? '').toLowerCase().split(';')[0].trim() === 'application/x-www-form-urlencoded'
  return (method === 'GET' || form) && /(?:^|[\s,])text\/html(?:[\s;,]|$)/i.test(String(req?.headers?.accept ?? ''))
}

const sha = (s) => createHash('sha256').update(String(s), 'utf8').digest('base64url')
const PAIR_CODE_RE = new RegExp(`^\\d{${PAIR_CODE_DIGITS}}$`)
/** 入れたコードを数字だけに整える（全角の数字・空白・ハイフンや長音などの横棒を直す）。形が違えば ''。 */
export function normalizePairCode(raw) {
  if (typeof raw !== 'string' || raw.length > 64) return ''
  const s = raw.normalize('NFKC').replace(/[\s\-‐-―−ー]/g, '')
  return PAIR_CODE_RE.test(s) ? s : ''
}

const IP_RE = /^[0-9a-f:.]{2,45}$/
const plainIp = (x) => String(x ?? '').trim().toLowerCase().replace(/^::ffff:/, '')
/**
 * ペアリングのまちがいを分けて数えるための、送り元の見分け（鍵でも名前でもない。ログにも出さない）。
 *   - つながってきた相手のアドレス（remoteAddress）。
 *   - 相手がこの PC の中（127.0.0.1・::1）のときは、中継（Tailscale serve）が付けた X-Forwarded-For の最後の1つ。
 *     最後の1つは中継が自分で足したもの（その前は送り手が書ける）。スマホごとに別の送り元になる。
 *   この PC の中のほかのプログラムは X-Forwarded-For を偽れるが、全体の上限（PAIR_MAX_FAILS_GLOBAL）で止まる。
 */
export function pairSourceOf(req) {
  const peer = plainIp(req?.socket?.remoteAddress)
  if (peer === '127.0.0.1' || peer === '::1') {
    const fwd = plainIp(String(req?.headers?.['x-forwarded-for'] ?? '').split(',').pop())
    if (IP_RE.test(fwd)) return `via:${fwd}`
  }
  return IP_RE.test(peer) ? peer : 'unknown'
}

/**
 * ペアリングコードとセッションの帳面（この裏方の中だけ）。
 *   - コードは1つだけ・90秒・1回だけ。合ったら消す。
 *   - まちがいは送り元ごとに数える（60秒に5回まで）。超えた送り元だけ、正しいコードでも、しばらく受け付けない。
 *     ほかの送り元（PC の前のあなたのスマホ）は止めない。受け付けを止めても、出してあるコードは消さない。
 *     何も入れていない送信（空・文字でない）は、まちがいに数えない。
 *     全部の送り元を合わせた上限（60秒に30回）もある（送り元を偽って分けても、総当たりは止まる）。
 *   - セッションは番号そのものを覚えず、ハッシュだけを覚える。作ったときの鍵の印を持ち、鍵が変わったら無効。
 */
export function createPairing({ now = () => Date.now(), onSessions = null } = {}) {
  let code = null // { hash, expiresAt }
  const failsBy = new Map() // 送り元 → まちがえた時刻（PAIR_FAIL_WINDOW_MS の間だけ覚える）
  let allFails = [] // 全部の送り元のまちがえた時刻
  let sessions = [] // { h, t, c, e }：番号のハッシュ・鍵の印・作った時刻・切れる時刻
  // why＝変わったわけ。'open' はコードで新しい機器が入ったとき（裏方が PC の画面へ「使われた」と知らせる）。
  const publish = (why = '') => {
    if (typeof onSessions !== 'function') return
    try {
      onSessions(sessions.map((s) => ({ ...s })), why)
    } catch {}
  }
  const alive = (s, at) => s.e > at && at - s.c < SESSION_MAX_MS
  const prune = (at) => {
    sessions = sessions.filter((s) => alive(s, at))
  }
  const recent = (list, at) => list.filter((x) => at - x < PAIR_FAIL_WINDOW_MS)
  /** 古いまちがいを忘れる（60秒より前のもの。空になった送り元も忘れる）。 */
  const sweep = (at) => {
    allFails = recent(allFails, at)
    for (const [k, list] of failsBy) {
      const left = recent(list, at)
      if (left.length) failsBy.set(k, left)
      else failsBy.delete(k)
    }
  }
  /** その送り元のまちがいを数える場所。覚える送り元が多すぎるときは、新しい送り元を1つにまとめる。 */
  const bucketOf = (from) => {
    const k = typeof from === 'string' ? from.slice(0, 64) : ''
    return failsBy.has(k) || failsBy.size < PAIR_MAX_SOURCES ? k : '*'
  }
  /** 上限に達しているなら、あと何秒で1つ減るか（達していなければ 0）。 */
  const waitOf = (list, max, at) => (list.length < max ? 0 : Math.max(1, Math.ceil((list[list.length - max] + PAIR_FAIL_WINDOW_MS - at) / 1000)))
  const waitFor = (from, at) =>
    Math.max(waitOf(failsBy.get(bucketOf(from)) ?? [], PAIR_MAX_FAILS_PER_WINDOW, at), waitOf(allFails, PAIR_MAX_FAILS_GLOBAL, at))
  /**
   * セッションの切れる時刻を先へ延ばす。0＝通らない、1＝生きている（書き直さない）、2＝延ばして書き直した。
   * 書き直すのは SESSION_REFRESH_MS（1日）より延びるときだけ（読むたびに保存しない）。
   */
  const extend = (sid, token) => {
    if (typeof token !== 'string' || !token) return 0
    const at = now()
    const s = find(sid, at)
    if (!s || !tokenMatches(s.t, sha(token))) return 0
    const next = Math.min(at + SESSION_IDLE_MS, s.c + SESSION_MAX_MS)
    if (next - s.e <= SESSION_REFRESH_MS) return 1
    s.e = next
    publish()
    return 2
  }
  const find = (sid, at) => {
    if (typeof sid !== 'string' || !SESSION_ID_RE.test(sid)) return null
    const h = Buffer.from(sha(sid), 'utf8')
    let hit = null
    // 全部を同じ手間で比べる（どこで合ったかを時間から読ませない）。
    for (const s of sessions) {
      const b = Buffer.from(s.h, 'utf8')
      if (b.length === h.length && timingSafeEqual(b, h) && alive(s, at)) hit = s
    }
    return hit
  }
  return {
    /** 新しいコードを出す（前のコードは使えなくなる）。 */
    issue() {
      const at = now()
      const text = String(randomInt(0, 10 ** PAIR_CODE_DIGITS)).padStart(PAIR_CODE_DIGITS, '0')
      code = { hash: sha(text), expiresAt: at + PAIR_CODE_TTL_MS }
      return { code: text, expiresAt: code.expiresAt }
    },
    /** 出してあるコードを捨てる（止めた・鍵を作り直したとき）。 */
    clearCode() {
      code = null
    },
    /** その送り元からの受け付けをいま止めているなら、あと何秒か（止めていなければ 0）。from は送り元の見分け（無ければ1つにまとめる）。 */
    lockedFor(from = '') {
      const at = now()
      sweep(at)
      return waitFor(from, at)
    },
    /**
     * コードを確かめる。合えば使い切って true。'locked'（その送り元は受け付け停止中）・false（まちがい）。
     * from：送り元の見分け（pairSourceOf）。まちがいはその送り元に数える。止めている間の送信は数えず、コードにも触らない。
     */
    redeem(raw, from = '') {
      const at = now()
      sweep(at)
      if (waitFor(from, at) > 0) return 'locked'
      if (code && code.expiresAt <= at) code = null
      const given = normalizePairCode(raw)
      // コードが無いとき・形が違うときも、同じ手間で比べてから断る。
      const same = tokenMatches(sha(given || 'no-input'), code ? code.hash : sha('no-code'))
      if (!same || !code || !given) {
        // 何も入れていない送信（空・空白だけ・文字でない）は数えない（押しまちがいで受け付けを止めない）。
        if (typeof raw === 'string' && raw.trim() !== '') {
          const k = bucketOf(from)
          failsBy.set(k, [...(failsBy.get(k) ?? []), at])
          allFails.push(at)
        }
        return false
      }
      code = null
      return true
    },
    /** その鍵のための新しいセッションを作り、Cookie に入れる番号を返す。 */
    open(token) {
      if (typeof token !== 'string' || !token) return ''
      const at = now()
      prune(at)
      const sid = randomBytes(32).toString('base64url')
      sessions.push({ h: sha(sid), t: sha(token), c: at, e: at + SESSION_IDLE_MS })
      if (sessions.length > MAX_SESSIONS) sessions = sessions.slice(-MAX_SESSIONS)
      publish('open')
      return sid
    },
    /** セッションが今の鍵で生きているか。 */
    valid(sid, token) {
      if (typeof token !== 'string' || !token) return false
      const s = find(sid, now())
      return Boolean(s) && tokenMatches(s.t, sha(token))
    },
    /** 使ったとき：切れる時刻を先へ延ばす（1日より延びるときだけ書き直す）。今の鍵で生きていれば true。 */
    touch(sid, token) {
      return extend(sid, token) > 0
    },
    /** touch と同じに延ばし、本当に延ばして書き直したときだけ true（Cookie を出し直す合図。1日に1回ほど）。 */
    refresh(sid, token) {
      return extend(sid, token) === 2
    },
    /** セッションを全部切り、出してあるコードも捨てる（鍵を作り直したとき）。 */
    revokeAll() {
      const had = sessions.length > 0
      sessions = []
      code = null
      if (had) publish()
    },
    /** 保存してあったセッション（ハッシュだけ）を戻す。形の違うもの・切れたものは捨てる。 */
    restore(list) {
      const at = now()
      const seen = new Set()
      const out = []
      for (const s of Array.isArray(list) ? list : []) {
        if (!s || typeof s !== 'object') continue
        if (typeof s.h !== 'string' || !SESSION_ID_RE.test(s.h) || typeof s.t !== 'string' || !SESSION_ID_RE.test(s.t)) continue
        if (!Number.isFinite(s.c) || !Number.isFinite(s.e) || s.c > at || seen.has(s.h)) continue
        const one = { h: s.h, t: s.t, c: s.c, e: Math.min(s.e, s.c + SESSION_MAX_MS) }
        if (!alive(one, at)) continue
        seen.add(one.h)
        out.push(one)
      }
      sessions = out.slice(-MAX_SESSIONS)
    },
    /** 生きているセッションの数。 */
    count() {
      prune(now())
      return sessions.length
    }
  }
}

/** POST の本文（答え・つぎ）の大きさの上限。 */
const MAX_POST_BYTES = 32 * 1024

function normalizeOriginHostPort(hostPort, protocol) {
  const s = String(hostPort ?? '').trim().toLowerCase()
  const host = normalizeHost(s)
  if (!host) return ''
  const colon = s.indexOf(':')
  const port = colon === -1 ? '' : s.slice(colon + 1)
  if (!port) return host
  if ((protocol === 'http:' && port === '80') || (protocol === 'https:' && port === '443')) return host
  return `${host}:${port}`
}

function isSameOriginPost(req) {
  const sfs = String(req?.headers?.['sec-fetch-site'] ?? '').trim().toLowerCase()
  const origin = String(req?.headers?.origin ?? '').trim()
  // Origin も Sec-Fetch-Site も無い POST は CSRF 検証できないため拒否する。
  if (!origin && !sfs) return false
  if (sfs && sfs !== 'same-origin') return false
  if (origin) {
    try {
      const u = new URL(origin)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
      const rHostOnly = normalizeHost(req.headers.host)
      const isLoopback = rHostOnly === '127.0.0.1' || rHostOnly === 'localhost'
      const forwardedHttps = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase() === 'https'
      const expectedProto = isLoopback && !forwardedHttps ? 'http:' : 'https:'
      if (u.protocol !== expectedProto) return false
      const oNorm = normalizeOriginHostPort(u.host, u.protocol)
      const rNorm = normalizeOriginHostPort(req.headers.host, expectedProto)
      if (!oNorm || !rNorm || oNorm !== rNorm) return false
    } catch {
      return false
    }
  }
  return true
}

function readTextBody(req, maxBytes = MAX_POST_BYTES) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let total = 0
    let done = false
    const fail = (status, error) => {
      if (done) return
      done = true
      rejectBody(Object.assign(new Error(error), { status, code: error }))
    }
    req.on('data', (chunk) => {
      if (done) return
      total += chunk.length
      if (total > maxBytes) return fail(413, 'payload_too_large')
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      done = true
      resolveBody(Buffer.concat(chunks).toString('utf8').trim())
    })
    req.on('error', () => fail(400, 'bad_request'))
  })
}

function parseJsonObject(raw) {
  const bad = () => Object.assign(new Error('bad_request'), { status: 400, code: 'bad_request' })
  if (!raw) return {}
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw bad()
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw bad()
  return parsed
}

async function readJsonBody(req, maxBytes = MAX_POST_BYTES) {
  return parseJsonObject(await readTextBody(req, maxBytes))
}

/** ペアリングコードを入れる案内（401 の画面）だけ、同じ場所へのフォーム送信を許す。Origin を付けて送らせるため referrer も同じ場所だけにする。 */
const PAIR_PAGE_HEADERS = Object.freeze({
  'referrer-policy': 'same-origin',
  'content-security-policy': SECURITY_HEADERS['content-security-policy'].replace("form-action 'none'", "form-action 'self'")
})
/** 鍵なしでも返すホーム画面のアイコン（決まった名前の PNG だけ。字面どおりに合うものだけで、%XX の形は通さない）。 */
const PWA_ICON_PATH = /^\/public\/pwa\/(?:real-face|real-bust|chibi-face|chibi-bust|dot-face|dot|pixel)-(?:192|512)\.png$/
/** POST を受ける道（ほかの POST は鍵を見る前に 405）。 */
const POST_PATHS = Object.freeze(['/api/pair', '/api/answer', '/api/next', '/api/act'])
/**
 * スマホから受ける「書く操作」（/api/act の op）。答え・つぎと同じ守りを全部通したものだけを裏方へ渡す。
 *   prefs：せっていなどの覚えを変える（変えてよい項目は裏方の PHONE_PREF_KEYS だけ）。theme：色を変える。
 */
export const PHONE_ACT_OPS = Object.freeze(['prefs', 'theme'])
/** 鍵の Cookie を出し直した時刻を覚える送り元の数。 */
const MAX_COOKIE_SOURCES = 64

/**
 * 127.0.0.1 だけで待つ、スマホ表示のサーバーを作る。
 * 入口の守り（鍵・許可するホスト・Funnel を断る）を通った機器から、答えを送る・つぎへ進む・せっていなどを変える（onAnswer・onNext・onAct）を受ける。
 */
export function createPhoneServer({
  rootDir,
  getToken,
  getAllowedHosts = () => [],
  getParty,
  getLog = async () => ({ ok: false, reason: '読めない' }),
  getIcon = async () => ({ url: null }),
  getIconChoice = () => DEFAULT_PHONE_ICON,
  // 「スマホで見る」がオンか。オフにしたら、待ち受けが止まる前でも答え・つぎは送らない。
  isEnabled = () => true,
  onAnswer = null,
  onNext = null,
  // スマホからの書く操作（せっていなど）。op が PHONE_ACT_OPS にあるものだけ来る。
  onAct = null,
  // セッションが変わったとき（保存用。ハッシュだけが渡る）と、時計（テスト用）。
  onSessions = null,
  now = () => Date.now(),
  log = () => {}
}) {
  const publicRoot = resolve(rootDir, 'public')
  let server = null
  let listeningPort = 0
  const pairing = createPairing({ now, onSessions })
  // 鍵の Cookie（30日）を API の読み込みでも出し直すための覚え（送り元 → 最後に出した時刻）。
  //   画面を開き直さないホーム画面のアプリでも、1日に1回ほど期限が延びる。待ち受けを止めたら忘れる。
  const keyCookieAt = new Map()
  const keyCookieDue = (req) => {
    const at = now()
    const from = pairSourceOf(req)
    const last = keyCookieAt.get(from)
    if (last !== undefined && at >= last && at - last < SESSION_REFRESH_MS) return false
    if (!keyCookieAt.has(from) && keyCookieAt.size >= MAX_COOKIE_SOURCES) keyCookieAt.clear()
    keyCookieAt.set(from, at)
    return true
  }
  const keyCookieSent = (req) => {
    const from = pairSourceOf(req)
    if (!keyCookieAt.has(from) && keyCookieAt.size >= MAX_COOKIE_SOURCES) keyCookieAt.clear()
    keyCookieAt.set(from, now())
  }

  /**
   * 配るファイルは、リンクをたどった実体が public の中にあり、ふつうのファイルのときだけ読む。
   * 名前の許可リストと字面の境界検査に加えて、リンク（シンボリックリンク・ジャンクション）で外へ抜けるのを止める。
   */
  // 実際に入っているアイコン（動いている間に絵は増えないので、1回だけ見る）。
  const icons = phoneIconsIn(rootDir)
  const findPublicFile = async (rel) => {
    const full = resolve(publicRoot, normalize(rel))
    if (!full.startsWith(publicRoot + sep)) return null
    try {
      const [root, real] = await Promise.all([realpath(publicRoot), realpath(full)])
      if (!real.startsWith(root + sep)) return null
      const s = await stat(real)
      return s.isFile() ? { real, size: s.size, mtimeMs: s.mtimeMs } : null
    } catch {
      return null
    }
  }
  const readPublicFile = async (rel, encoding) => {
    const at = await findPublicFile(rel)
    return at ? readFile(at.real, encoding).catch(() => null) : null
  }
  // 画面の部品の印（ETag）の覚え。大きさと更新の時刻が前と同じなら、読まずに前の印を使う（配る一覧にある名前だけなので増え続けない）。
  const publicTags = new Map()

  const handle = async (req, res) => {
    const activeServer = server
    const rejectJson = (status, data, hdrs = {}) => {
      if (!req.complete) req.resume()
      return sendJson(res, status, data, { ...(req.complete ? {} : { connection: 'close' }), ...hdrs })
    }
    const rejectEmpty = (status, hdrs = {}) => {
      if (!req.complete) req.resume()
      return sendEmpty(res, status, { ...(req.complete ? {} : { connection: 'close' }), ...hdrs })
    }
    const rejectHtml = (status, html, hdrs = {}) => {
      if (!req.complete) req.resume()
      res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': STATIC_TYPES['.html'], ...(req.complete ? {} : { connection: 'close' }), ...hdrs })
      return res.end(html)
    }
    const method = String(req.method ?? 'GET').toUpperCase()
    // 案内（401・403）の言葉は、ブラウザの望む言葉（Accept-Language）で決める。
    const lang = pageLangOf(req.headers['accept-language'])
    const currentIcon = () => {
      try {
        return phoneIconOf(typeof getIconChoice === 'function' ? getIconChoice() : '')
      } catch {
        return DEFAULT_PHONE_ICON
      }
    }
    // 1. 読む（GET・HEAD）と、決まった4つの道への POST（/api/pair・/api/answer・/api/next・/api/act）のほかは、鍵を見る前に断る。
    const postPath = method === 'POST' ? String(req.url ?? '').split('?')[0] : ''
    if (method !== 'GET' && method !== 'HEAD' && !POST_PATHS.includes(postPath)) {
      return rejectJson(405, { ok: false, error: 'method_not_allowed' }, { allow: 'GET, HEAD' })
    }

    // 1.5 インターネットから Funnel を通って来た通信は、鍵や Host が合っていても断る。
    //   Tailscale は Funnel から来た通信に Tailscale-Funnel-Request を付ける（外から来た同じ名前のものは消してから付ける）。
    //   公開の設定があとから変わっても、ここで断れる。
    //   ブラウザで画面を開いたとき（Accept に text/html）だけ、生の JSON の代わりに短い案内を返す。
    if (isFunnelRequest(req)) {
      if (wantsHtml(req)) return rejectHtml(403, funnelBlockedHtml(lang))
      return rejectJson(403, { ok: false, error: 'funnel_blocked' })
    }

    // 2. Host の確かめ
    if (!isAllowedHost(req.headers.host, getAllowedHosts())) {
      if (wantsHtml(req)) return rejectHtml(403, forbiddenHostHtml(lang))
      return rejectJson(403, { ok: false, error: 'forbidden_host' })
    }

    // 3. URL 解析
    let urlObj
    try {
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) return rejectEmpty(400)
      urlObj = new URL('http://127.0.0.1' + req.url)
    } catch {
      return rejectJson(400, { ok: false, error: 'bad_request' })
    }

    const tokenNow = () => (typeof getToken === 'function' ? getToken() : '')
    const cookieFor = (name, value) => {
      const host = normalizeHost(req.headers.host)
      const secure = !['127.0.0.1', 'localhost'].includes(host) ||
        String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase() === 'https'
      return `${name}=${value}; HttpOnly; SameSite=Lax; Max-Age=2592000; Path=/${secure ? '; Secure' : ''}`
    }

    // 3.2 ホーム画面に追加するための説明書とアイコンだけは、鍵なしでも返す（Funnel と Host の確かめは上で済み）。
    //   ホーム画面に追加するとき、スマホはこの2つを Cookie を付けずに取りに来ることがある（iOS のアイコン・説明書の読み込み）。
    //   401 になると、アイコンが画面の写真になったり、追加した画面が全画面で開かなかったりする。
    //   入っているのは、アプリの名前・色・選んだアイコンの名前と、配る絵だけ（鍵・ボットの名前・会話は入らない）。Cookie も出さない。
    if ((method === 'GET' || method === 'HEAD') && urlObj.pathname === '/manifest.webmanifest') {
      const body = JSON.stringify(phoneManifest(currentIcon(), icons))
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'application/manifest+json; charset=utf-8' })
      return method === 'HEAD' ? res.end() : res.end(body)
    }
    if ((method === 'GET' || method === 'HEAD') && PWA_ICON_PATH.test(urlObj.pathname)) {
      const buf = await readPublicFile(urlObj.pathname.slice('/public/'.length))
      if (server === null || server !== activeServer) return rejectEmpty(401)
      if (buf === null) return sendJson(res, 404, { ok: false, error: 'not_found' })
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': STATIC_TYPES['.png'] })
      return method === 'HEAD' ? res.end() : res.end(buf)
    }

    // 3.5 ペアリングコードをセッション Cookie と交換する（鍵の確かめより前。コードが鍵の代わり）。
    if (method === 'POST' && urlObj.pathname === '/api/pair') {
      const mediaType = String(req.headers['content-type'] ?? '').toLowerCase().split(';')[0].trim()
      const isForm = mediaType === 'application/x-www-form-urlencoded'
      // フォーム（401 の画面）から来たときは画面で、fetch（JSON）から来たときは JSON で答える。
      const fail = (status, error, hdrs = {}) =>
        isForm
          ? rejectHtml(status, unauthorizedHtml(error, lang), { ...PAIR_PAGE_HEADERS, ...hdrs })
          : rejectJson(status, { ok: false, error }, hdrs)
      if (!isSameOriginPost(req)) return fail(403, 'cross_site_blocked')
      if (!isForm && mediaType !== 'application/json') return rejectJson(415, { ok: false, error: 'unsupported_media_type' })
      // 総当たり防止：その送り元のまちがいが続いている間は、本文も読まずに断る（ほかの送り元は止めない）。
      const from = pairSourceOf(req)
      const wait = pairing.lockedFor(from)
      if (wait > 0) return fail(429, 'rate_limited', { 'retry-after': String(wait) })
      let given = ''
      try {
        const raw = await readTextBody(req, MAX_PAIR_BYTES)
        const code = isForm ? new URLSearchParams(raw).get('code') : parseJsonObject(raw).code
        given = typeof code === 'string' ? code : ''
      } catch (err) {
        // フォームから来たときは、本文を読めなかったことも案内の画面で返す（生の JSON を画面に出さない）。
        const error = err?.code === 'payload_too_large' ? 'payload_too_large' : 'bad_request'
        return fail(err?.status || 400, error)
      }
      // 本文を待っている間に、止めた・公開になった・許すホストから外れたら、交換しない。
      if (server === null || server !== activeServer) return rejectEmpty(401)
      if (isFunnelRequest(req)) return isForm ? rejectHtml(403, funnelBlockedHtml(lang)) : rejectJson(403, { ok: false, error: 'funnel_blocked' })
      if (!isAllowedHost(req.headers.host, getAllowedHosts())) {
        return isForm ? rejectHtml(403, forbiddenHostHtml(lang)) : rejectJson(403, { ok: false, error: 'forbidden_host' })
      }
      const result = pairing.redeem(given, from)
      if (result === 'locked') return fail(429, 'rate_limited', { 'retry-after': String(pairing.lockedFor(from) || 1) })
      const sid = result === true ? pairing.open(tokenNow()) : ''
      if (!sid) return fail(401, 'bad_code')
      const setCookie = { 'set-cookie': cookieFor(PHONE_SESSION_COOKIE, sid) }
      if (isForm) return sendEmpty(res, 303, { location: '/', ...setCookie })
      return sendJson(res, 200, { ok: true }, setCookie)
    }
    // 4. 鍵の確かめ（鍵なし・違う鍵では中身を一切返さない）
    const expected = tokenNow()
    let { token, fromQuery } = extractToken(req, urlObj)
    // 履歴の古い ?k= で開いても、ブラウザに有効な Cookie が残っていればそちらを優先して通す。
    let fromCookie = false
    if (!tokenMatches(token, expected) && fromQuery) {
      const cookieTok = parseCookies(req.headers.cookie)[PHONE_COOKIE] || ''
      if (tokenMatches(cookieTok, expected)) {
        token = cookieTok
        fromQuery = false
        fromCookie = true
      }
    } else if (!fromQuery && token && parseCookies(req.headers.cookie)[PHONE_COOKIE] === token) {
      fromCookie = true
    }
    // 鍵が合わなくても、ペアリングコードで作ったセッション（今の鍵のもの）が生きていれば通す。
    const sid = parseCookies(req.headers.cookie)[PHONE_SESSION_COOKIE] || ''
    const viaSession = !tokenMatches(token, expected) && pairing.valid(sid, expected)
    /** いまも入ってよいか（鍵そのもの、またはその鍵で作ったセッション）。鍵を作り直すと両方とも通らなくなる。 */
    const authed = (tok) => (viaSession ? pairing.valid(sid, tok) : tokenMatches(token, tok))
    // 中身を作るのを待っている間に、止めた・鍵を作り直した・許すホストから外した・公開になったら、何も返さない。
    //   中身を返す直前にもう一度確かめる（/api/party・/api/log・/api/icon）。
    const stillAllowed = () =>
      server !== null && server === activeServer &&
      !isFunnelRequest(req) &&
      isAllowedHost(req.headers.host, getAllowedHosts()) &&
      authed(tokenNow())
    const revoked = () => rejectEmpty(401)
    if (!authed(expected)) {
      // ホーム画面から開いたアプリは Cookie が Safari と別。鍵を作り直すと入れなくなるので、
      //   画面（/ と /phone.html）を開いたときだけ、入り直し方の短い案内を出す（画面の中身・鍵・ボットの名前は入れない）。
      //   その案内に、ペアリングコードを入れる欄がある（ホーム画面のアプリのまま入り直せる）。
      if (method === 'GET' && (urlObj.pathname === '/' || urlObj.pathname === '/phone.html')) {
        return rejectHtml(401, unauthorizedHtml('', lang), PAIR_PAGE_HEADERS)
      }
      return rejectEmpty(401)
    }

    const extraHeaders = {}
    const isPageGet = method === 'GET' && (urlObj.pathname === '/' || urlObj.pathname === '/phone.html')
    // ?k= で開いたときだけでなく、Cookie で画面（/ や /phone.html）を開いたときも 30日 Cookie を延長する。
    //   セッションで入ったときは、鍵の Cookie は出さない（古い ?k= が付いていても入れない）。
    //   画面を開いたときだけでなく、データ（/api/…）や部品を読んだときも、セッションの期限（使わないまま30日）を延ばす。
    //     ホーム画面のアプリは画面を開き直さずに /api/party を読み続けるので、前は使っていても30日で切れていた。
    //     期限の書き直しと Cookie の出し直しは、1日より延びるときだけ（1日に1回ほど。読むたびに保存しない）。
    if (viaSession) {
      const renewed = pairing.refresh(sid, expected)
      if (renewed || isPageGet) extraHeaders['set-cookie'] = cookieFor(PHONE_SESSION_COOKIE, sid)
    } else if (fromQuery || (fromCookie && isPageGet)) {
      extraHeaders['set-cookie'] = cookieFor(PHONE_COOKIE, token)
      keyCookieSent(req)
    } else if (fromCookie && urlObj.pathname.startsWith('/api/') && keyCookieDue(req)) {
      // 鍵の Cookie で入った機器も、データを読んでいれば、1日に1回ほど Cookie（30日）を出し直す。
      extraHeaders['set-cookie'] = cookieFor(PHONE_COOKIE, token)
    }

    let pathname
    try {
      pathname = decodeURIComponent(urlObj.pathname)
    } catch {
      return rejectJson(400, { ok: false, error: 'bad_request' })
    }

    // 5. POST ルーティング（/api/answer・/api/next・/api/act だけ）
    if (method === 'POST') {
      if (pathname !== '/api/answer' && pathname !== '/api/next' && pathname !== '/api/act') {
        return rejectJson(405, { ok: false, error: 'method_not_allowed' }, { allow: 'GET, HEAD' })
      }
      if (!isSameOriginPost(req)) {
        return rejectJson(403, { ok: false, error: 'cross_site_blocked' })
      }
      const ct = String(req.headers['content-type'] ?? '').toLowerCase()
      const mediaType = ct.split(';')[0].trim()
      if (mediaType !== 'application/json') {
        return rejectJson(415, { ok: false, error: 'unsupported_media_type' })
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        return rejectJson(err?.status || 400, { ok: false, error: err?.code || 'bad_request' })
      }
      // 本文受信中・送信直前に待ち受け停止・再起動・鍵作り直し・オフ・Funnel・許可ホスト除外になった場合は実行しない。
      const canSendNow = () =>
        server !== null && server === activeServer && isEnabled() === true &&
        !isFunnelRequest(req) &&
        isAllowedHost(req.headers.host, getAllowedHosts()) &&
        authed(tokenNow())
      if (server === null || server !== activeServer || isEnabled() !== true) {
        return rejectJson(503, { ok: false, error: 'stopped' })
      }
      if (isFunnelRequest(req)) {
        return rejectJson(403, { ok: false, error: 'funnel_blocked' })
      }
      if (!isAllowedHost(req.headers.host, getAllowedHosts())) {
        return rejectJson(403, { ok: false, error: 'forbidden_host' })
      }
      if (!authed(tokenNow())) {
        return rejectEmpty(401)
      }
      if (pathname === '/api/answer') {
        if (typeof onAnswer !== 'function') return rejectJson(405, { ok: false, error: 'method_not_allowed' }, { allow: 'GET, HEAD' })
        try {
          const result = await onAnswer(body, { canSend: canSendNow })
          return sendJson(res, 200, result ?? { ok: false }, extraHeaders)
        } catch {
          return rejectJson(500, { ok: false, error: 'answer_failed' })
        }
      }
      if (pathname === '/api/next') {
        if (typeof onNext !== 'function') return rejectJson(405, { ok: false, error: 'method_not_allowed' }, { allow: 'GET, HEAD' })
        try {
          const result = await onNext(body, { canSend: canSendNow })
          if (result && result.status === 'revoked') return rejectJson(403, { ok: false, error: 'revoked' })
          return sendJson(res, 200, result ?? { ok: true }, extraHeaders)
        } catch {
          return rejectJson(500, { ok: false, error: 'next_failed' })
        }
      }
      if (pathname === '/api/act') {
        if (typeof onAct !== 'function') return rejectJson(405, { ok: false, error: 'method_not_allowed' }, { allow: 'GET, HEAD' })
        // 受ける操作は決まった名前（PHONE_ACT_OPS）だけ。ほかは裏方へ渡さずに断る。
        const op = body && typeof body === 'object' && !Array.isArray(body) ? body.op : undefined
        if (typeof op !== 'string' || !PHONE_ACT_OPS.includes(op)) return rejectJson(400, { ok: false, error: 'unknown_op' })
        try {
          const result = await onAct(body, { canSend: canSendNow })
          if (result && result.status === 'revoked') return rejectJson(403, { ok: false, error: 'revoked' })
          return sendJson(res, 200, result ?? { ok: false }, extraHeaders)
        } catch {
          return rejectJson(500, { ok: false, error: 'act_failed' })
        }
      }
    }

    // 6. GET/HEAD ルーティング（このプラグインの画面とデータのみ）
    if (pathname === '/' || pathname === '/phone.html') {
      const raw = await readPublicFile('phone.html', 'utf8')
      if (raw === null) return sendJson(res, 404, { ok: false, error: 'not_found' })
      // ホーム画面に追加したとき（iOS）も、選んだアイコンになるように差し替える。
      const html = phoneHtmlWithIcon(raw, currentIcon(), icons)
      if (!stillAllowed()) return revoked()
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': STATIC_TYPES['.html'], ...extraHeaders })
      return method === 'HEAD' ? res.end() : res.end(html)
    }

    // ホーム画面に追加するための説明書。鍵（?k=）は入れない。
    if (pathname === '/manifest.webmanifest') {
      const body = JSON.stringify(phoneManifest(currentIcon(), icons))
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'application/manifest+json; charset=utf-8', ...extraHeaders })
      return method === 'HEAD' ? res.end() : res.end(body)
    }

    if (pathname === '/api/party') {
      try {
        const snap = await getParty()
        if (!stillAllowed()) return revoked()
        // 秘密の鍵などは絶対に混ぜない
        const safe = snap && typeof snap === 'object' ? { ...snap } : { ok: false }
        delete safe.phoneToken
        delete safe.token
        // 中身が前と同じなら 304（本文なし）。作った時刻だけは x-rpg-at で渡す（画面の時計を進める）。
        const tag = partyTag(safe)
        const tagHeaders = { etag: tag, ...(Number.isFinite(safe.at) ? { 'x-rpg-at': String(safe.at) } : {}) }
        if (tagMatches(req.headers['if-none-match'], tag)) return sendEmpty(res, 304, { ...tagHeaders, ...extraHeaders })
        if (method === 'HEAD') return sendEmpty(res, 200, { 'content-type': 'application/json; charset=utf-8', ...tagHeaders, ...extraHeaders })
        return sendJson(res, 200, safe, { ...tagHeaders, ...extraHeaders })
      } catch (e) {
        log('スマホ表示データの取得に失敗')
        return sendJson(res, 500, { ok: false, error: 'party_failed' })
      }
    }

    if (pathname === '/api/log') {
      const bot = urlObj.searchParams.get('bot') ?? ''
      try {
        const data = await getLog(bot)
        if (!stillAllowed()) return revoked()
        if (method === 'HEAD') return sendEmpty(res, 200, { 'content-type': 'application/json; charset=utf-8', ...extraHeaders })
        return sendJson(res, 200, data, extraHeaders)
      } catch {
        return sendJson(res, 500, { ok: false, error: 'log_failed' })
      }
    }

    if (pathname === '/api/icon') {
      const bot = urlObj.searchParams.get('bot') ?? ''
      try {
        const data = await getIcon(bot)
        if (!stillAllowed()) return revoked()
        if (method === 'HEAD') return sendEmpty(res, 200, { 'content-type': 'application/json; charset=utf-8', ...extraHeaders })
        return sendJson(res, 200, data, extraHeaders)
      } catch {
        return sendJson(res, 500, { ok: false, error: 'icon_failed' })
      }
    }

    if (pathname.startsWith('/public/')) {
      const rel = pathname.slice('/public/'.length)
      if (!PHONE_ASSETS.has(rel) && !PHONE_IMAGE.test(rel) && !PHONE_PWA_ICON.test(rel)) return sendEmpty(res, 404)
      // リンクをたどった実体が public の外・ふつうのファイルでないときは、無いものとして扱う。
      const at = await findPublicFile(rel)
      if (at === null) return sendJson(res, 404, { ok: false, error: 'not_found' })
      const ext = extname(rel).toLowerCase()
      const ct = STATIC_TYPES[ext] ?? 'application/octet-stream'
      // 画面の部品（このプラグインの絵・見た目・スクリプト。会話や鍵は入らない）は、前と同じなら本文を送り直さない（スマホの通信と電池のむだを減らす）。
      //   private＝途中の機器に残さない。no-cache＝スマホは毎回たずねる（鍵が切れていれば 401 になる）。絵だけは1時間たずねない。
      const cacheOf = (tag) => ({ etag: tag, 'cache-control': ext === '.png' ? 'private, max-age=3600' : 'private, no-cache' })
      const had = publicTags.get(rel)
      const same = had && had.real === at.real && had.size === at.size && had.mtimeMs === at.mtimeMs
      if (same && tagMatches(req.headers['if-none-match'], had.tag)) {
        if (!stillAllowed()) return revoked()
        return sendEmpty(res, 304, { ...cacheOf(had.tag), ...extraHeaders })
      }
      const buf = await readFile(at.real).catch(() => null)
      if (buf === null) return sendJson(res, 404, { ok: false, error: 'not_found' })
      if (!stillAllowed()) return revoked()
      const tag = '"' + createHash('sha256').update(buf).digest('base64url').slice(0, 32) + '"'
      publicTags.set(rel, { ...at, tag })
      const cache = cacheOf(tag)
      if (tagMatches(req.headers['if-none-match'], tag)) return sendEmpty(res, 304, { ...cache, ...extraHeaders })
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': ct, ...cache, ...extraHeaders })
      return method === 'HEAD' ? res.end() : res.end(buf)
    }

    return sendJson(res, 404, { ok: false, error: 'not_found' })
  }

  return {
    async start(port = DEFAULT_PHONE_PORT) {
      if (server) return { host: '127.0.0.1', port: listeningPort }
      const s = createServer((req, res) => {
        // 途中で思わぬ失敗があっても、裏方ごと落とさない・つないだまま待たせない（500 を返す。中身は出さない）。
        handle(req, res).catch(() => {
          log('スマホ表示：1つの読み込みに失敗（500 を返した）')
          try {
            if (res.headersSent) res.destroy()
            else sendJson(res, 500, { ok: false, error: 'internal_error' }, { connection: 'close' })
          } catch {
            try {
              res.destroy()
            } catch {}
          }
        })
      })
      await new Promise((resolveStart, rejectStart) => {
        const onError = (error) => {
          if (error.code === 'EADDRINUSE') {
            rejectStart(Object.assign(new Error(`番号 ${port} はほかの道具が使っています`, { cause: error }), { code: error.code }))
          } else {
            rejectStart(error)
          }
        }
        s.once('error', onError)
        s.listen(port, '127.0.0.1', () => {
          s.off('error', onError)
          resolveStart()
        })
      })
      // 待ち受けを始めたあとのエラー（聞き手がいないと裏方ごと落ちる）は、記録だけして続ける。止めるまで付けたまま。
      s.on('error', (error) => {
        log(`スマホ表示のサーバーでエラー（${String(error?.code ?? error?.name ?? 'error').slice(0, 40)}）`)
      })
      // 止めた（stop）のではないのに待ち受けが閉じたら、「動いている」と言い続けない（裏方が見回りで始め直す）。
      s.on('close', () => {
        if (server !== s) return
        server = null
        listeningPort = 0
        log('スマホ表示の待ち受けが閉じた')
      })
      server = s
      const addr = s.address()
      listeningPort = typeof addr === 'object' && addr ? addr.port : port
      log(`スマホ表示を開始（127.0.0.1:${listeningPort}）`)
      return { host: '127.0.0.1', port: listeningPort }
    },
    async stop() {
      if (!server) return
      const s = server
      server = null
      listeningPort = 0
      // 止めたら、出してあるペアリングコードは捨てる（セッションは残す。オンに戻せば同じ機器で続けられる）。
      pairing.clearCode()
      keyCookieAt.clear()
      await new Promise((done) => {
        s.close(() => done())
        if (typeof s.closeAllConnections === 'function') s.closeAllConnections()
      })
      log('スマホ表示を停止')
    },
    address() {
      if (!server) return null
      const addr = server.address()
      return typeof addr === 'object' && addr ? { host: addr.address, port: addr.port } : null
    },
    running() {
      return Boolean(server)
    },
    /** 使い捨てのペアリングコードを出す（待ち受けていないとき・鍵が無いときは null）。前のコードは使えなくなる。 */
    issuePairCode() {
      if (!server || !(typeof getToken === 'function' && getToken())) return null
      return pairing.issue()
    },
    /** セッションを全部切る（鍵を作り直したとき）。出してあるコードも捨てる。 */
    revokeSessions() {
      pairing.revokeAll()
    },
    /** 保存してあったセッション（ハッシュだけ）を戻す。 */
    restoreSessions(list) {
      pairing.restore(list)
    },
    sessionCount() {
      return pairing.count()
    }
  }
}
