// スマホでつなぐための通り道（Tailscale）を、読むだけのコマンドで見つける。
//   - 走らせてよいのは `tailscale status --json` と `tailscale serve status --json` の2つだけ（ほかは断る）。
//   - Tailscale の設定を変えるコマンド（serve を立てる・止める、funnel など）は、ここからは決して走らせない。
//     足りないときは「打つコマンド」を文字で返すだけ（使う人が自分で打つ）。
//   - テストは見本の JSON を渡す（本物の tailscale は走らせない）。
import { execFile } from 'node:child_process'
import { guarded } from './orca.js'
import { homedir } from 'node:os'
import { join, posix } from 'node:path'

/** 走らせてよい、読むだけのコマンド。 */
export const TAILSCALE_READ_COMMANDS = Object.freeze([
  Object.freeze(['status', '--json']),
  Object.freeze(['serve', 'status', '--json'])
])

const sameArgs = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

/** 読むだけのコマンドか（決まった2つと完全に同じときだけ true）。 */
export function isReadOnlyTailscale(args) {
  return Array.isArray(args) && TAILSCALE_READ_COMMANDS.some((c) => sameArgs(c, args))
}

/**
 * tailscale コマンドの置き場の候補（PATH → よくある入れ場所）。
 * Linux：snap（/snap/bin）と Nix（NixOS の /run/current-system/sw/bin、ユーザーごとの ~/.nix-profile/bin・
 * /etc/profiles/per-user/<名前>/bin、みんなの /nix/var/nix/profiles/default/bin）も見る。
 * Orca を画面（ランチャー）から開くと、裏方の PATH にこれらが入っていないことがある。
 */
export function tailscaleCandidates({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (platform === 'win32') {
    const pf = env.ProgramFiles || env.PROGRAMFILES || 'C:\\Program Files'
    return ['tailscale', join(pf, 'Tailscale', 'tailscale.exe')]
  }
  const h = typeof home === 'string' && home.startsWith('/') ? home : ''
  if (platform === 'darwin') {
    // App Store 版・単独版はどちらも Tailscale.app の中のコマンド（置き場は /Applications か、~/Applications）。
    const inApp = 'Tailscale.app/Contents/MacOS/Tailscale'
    return ['tailscale', `/Applications/${inApp}`, '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', h ? posix.join(h, 'Applications', inApp) : ''].filter(Boolean)
  }
  const user = String(env?.USER ?? env?.LOGNAME ?? '').trim()
  return [
    'tailscale',
    '/usr/bin/tailscale',
    '/usr/local/bin/tailscale',
    '/snap/bin/tailscale',
    '/run/current-system/sw/bin/tailscale',
    h ? posix.join(h, '.nix-profile', 'bin', 'tailscale') : '',
    /^[A-Za-z0-9._-]{1,64}$/.test(user) ? `/etc/profiles/per-user/${user}/bin/tailscale` : '',
    '/nix/var/nix/profiles/default/bin/tailscale'
  ].filter(Boolean)
}

/**
 * 案内に出すコマンドの頭（tailscale の呼び方）。
 * Mac で、決まった入れ場所（Tailscale.app の中・Homebrew など）で見つけたときは、見つけた場所をそのまま書く
 * （アプリ版の Tailscale は PATH に tailscale を置かないので、ターミナルで `tailscale` と打っても見つからない）。
 * 空白のある場所は '…' で囲む。ほかの OS・PATH で見つけたとき・変な文字のある場所は、今までどおり `tailscale`。
 */
export function tailscaleCli(found, platform = process.platform) {
  const exe = typeof found === 'string' ? found.trim() : ''
  if (platform !== 'darwin' || !exe.startsWith('/')) return 'tailscale'
  if (/^[A-Za-z0-9_./-]+$/.test(exe)) return exe
  return /^[A-Za-z0-9_./ -]+$/.test(exe) ? `'${exe}'` : 'tailscale'
}

/**
 * 本物の tailscale を読むだけで走らせる道具。決まった2つのコマンド以外は走らせずに断る。
 * 見つからないときは code 'ENOENT' のエラー。
 *   - 失敗には、答え（e.stdout）のほかにエラーの文（e.stderr）も付ける（「動いていない」と「読めなかった」を見分けるため）。
 *   - 動いた（見つかった）実行ファイルの場所を、返す道具の found に覚える（Mac の案内に、その場所を書くため）。platform も覚える。
 *   - Mac の Tailscale.app のコマンドは画面のアプリと同じ実行ファイルで、ターミナルの外から動かすと画面のほうが開くことがある。
 *     環境変数 TAILSCALE_BE_CLI=1 でコマンドとして動かす（Tailscale の説明書の決まり）。
 *   - Mac では、見つかったコマンドが「動いていない」「動かせない」と答えたら、次の候補も試す（Homebrew 版だけ止まっていて、アプリ版が動いていることがある）。
 *     どれもだめなら、最初の失敗を返す。時間切れは次を試さない（待ち時間を重ねない）。
 *   - 前に動いた実行ファイルを、次の頼みでは最初に試す（2つのコマンドで別の Tailscale に聞かない）。
 */
export function realTailscaleRunner({ timeoutMs = 5000, platform = process.platform, env = process.env, home = undefined, run = execFile } = {}) {
  const candidates = tailscaleCandidates({ platform, env, ...(home === undefined ? {} : { home }) })
  const mac = platform === 'darwin'
  const runEnv = mac ? { ...env, TAILSCALE_BE_CLI: '1' } : env
  let worked = ''
  const runner = async (args) => {
    if (!isReadOnlyTailscale(args)) throw Object.assign(new Error('読むだけのコマンドではないので走らせない'), { code: 'NOT_READ_ONLY' })
    let lastErr = null
    let found = ''
    for (const exe of worked ? [worked, ...candidates.filter((c) => c !== worked)] : candidates) {
      try {
        const out = await guarded(timeoutMs, (ok, no) => {
          return run(exe, [...args], { timeout: timeoutMs, windowsHide: true, env: runEnv, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
            // 失敗したら（途中までの答えがあっても）失敗として返す。答えは e.stdout に付ける。
            if (err) no(Object.assign(err, { stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }))
            else ok(String(stdout ?? ''))
          })
        })
        runner.found = worked = exe
        return out
      } catch (e) {
        if (e?.code === 'ENOENT') {
          if (!found) lastErr = e
          continue
        }
        // 前の候補は止まっていたが、この候補は中身（JSON）つきで答えた：前の失敗ではなく、この答えを返す。
        if (found && !e?.killed && String(e?.stdout ?? '').trim()) {
          runner.found = exe
          throw e
        }
        // 見つかったが、失敗で終わった（動いていない・ログインしていないなど）。場所は覚える。
        if (!found) {
          found = exe
          lastErr = e
        }
        const tryNext = mac && !e?.killed && !String(e?.stdout ?? '').trim() &&
          (['EACCES', 'EPERM', 'ENOTDIR'].includes(e?.code) || tailscaleDownText(`${e?.stderr ?? ''}\n${e?.message ?? ''}`))
        if (!tryNext) {
          if (exe !== found) break
          runner.found = exe
          throw e
        }
      }
    }
    if (found) runner.found = found
    throw lastErr ?? Object.assign(new Error('tailscale が見つからない'), { code: 'ENOENT' })
  }
  runner.found = ''
  runner.platform = platform
  return runner
}

/**
 * status が失敗で終わり、答え（JSON）も無いとき、エラーの文から「Tailscale が動いていない・ログインしていない」と言い切れるか。
 * 言い切れないとき（時間切れ・動かす許しがない・知らない失敗）は「わからない」にする（「動いていない」と決めつけない）。
 */
export function tailscaleDownText(text) {
  return /failed to connect to local tailscaled|tailscaled\.sock|is tailscaled running|tailscale(?:d)? is (?:not running|stopped)|not logged in|logged out|needs ?login/i.test(String(text ?? ''))
}

const cleanHost = (s) => String(s ?? '').trim().toLowerCase().replace(/\.$/, '')

/** `tailscale status --json` の答えから、動いているかと、この PC の名前（MagicDNS）を拾う。 */
export function readTailscaleStatus(text) {
  let o
  try {
    o = typeof text === 'string' ? JSON.parse(text) : text
  } catch {
    return { ok: false, running: false, host: '' }
  }
  if (!o || typeof o !== 'object') return { ok: false, running: false, host: '' }
  const running = String(o.BackendState ?? '') === 'Running'
  const host = cleanHost(o.Self?.DNSName)
  return { ok: true, running, host: /^[a-z0-9.-]+$/.test(host) && host.includes('.') ? host : '' }
}

/** serve の行き先（Proxy）が、この PC の待ち受けの番号を指しているか。番号を返す（指していなければ 0）。 */
export function proxyPort(proxy) {
  const s = String(proxy ?? '').trim()
  if (!s) return 0
  let u
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`)
  } catch {
    return 0
  }
  if (u.protocol !== 'http:') return 0
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname.toLowerCase())) return 0
  const p = Number(u.port || 80)
  return Number.isInteger(p) ? p : 0
}

/** serve の設定（全体と、Foreground の分）を1つの並びにする。Foreground（--bg なしで立てたもの）には印を付ける。 */
function serveConfigs(o) {
  const out = []
  if (o && typeof o === 'object') {
    out.push({ cfg: o, foreground: false })
    if (o.Foreground && typeof o.Foreground === 'object') {
      for (const v of Object.values(o.Foreground)) if (v && typeof v === 'object') out.push({ cfg: v, foreground: true })
    }
  }
  return out
}

const objOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
const portOf = (s) => {
  const p = Number(s)
  return Number.isInteger(p) && p >= 1 && p <= 65535 ? p : 0
}

/**
 * 1つの公開（Funnel）の入口を止める1行。--bg で立てたものだけ（Foreground は立てたターミナルで止める）。
 * cli：コマンドの頭（tailscaleCli。ふだんは `tailscale`）。
 */
export function funnelOffCommand(entry, cli = 'tailscale') {
  if (!entry || entry.foreground) return ''
  if (entry.tcp) return `${cli} funnel --tcp=${entry.port} off`
  const path = entry.path && entry.path !== '/' ? ` --set-path=${entry.path}` : ''
  return `${cli} funnel --https=${entry.port}${path} off`
}

/**
 * `tailscale serve status --json` の答えから、この PC の名前で、待ち受けの番号（localPort）へ向いている入口を探す。
 * 返すもの：{ ok（読めたか）, httpsPort（非公開の HTTPS の入口。なければ 0）, funnel, funnels（公開の入口：{port, path, tcp, foreground}）,
 *            otherPorts（ほかへ向いている HTTPS の番号）, httpOnly, bad }
 * 公開（Funnel）の入口は、非公開の入口の選び方（443 を先に）とは別に、全部覚えておく。
 * 読めない答え（JSON でない・空・形が違う）は ok:false にする（「入口がない」とは言わない）。
 */
export function findServeRoute(text, host, localPort) {
  let o
  try {
    o = typeof text === 'string' ? JSON.parse(text) : text
  } catch {
    o = undefined
  }
  if (o === null) o = {} // 設定がまったくないとき null と答える版もある
  if (!o || typeof o !== 'object' || Array.isArray(o)) {
    return { ok: false, httpsPort: 0, funnel: false, funnels: [], otherPorts: [], httpOnly: false, bad: true }
  }
  const want = cleanHost(host)
  const usedHttps = new Set()
  const funnels = []
  let found = 0
  let httpOnly = false
  for (const { cfg, foreground } of serveConfigs(o)) {
    const tcp = objOf(cfg.TCP)
    const web = objOf(cfg.Web)
    const allowFunnel = objOf(cfg.AllowFunnel)
    const funnelOn = (h, port) => Object.entries(allowFunnel).some(([k, v]) => {
      if (v !== true) return false
      const i = k.lastIndexOf(':')
      return i !== -1 && portOf(k.slice(i + 1)) === port && (!want || cleanHost(k.slice(0, i)) === h)
    })
    for (const [hostPort, site] of Object.entries(web)) {
      const idx = hostPort.lastIndexOf(':')
      if (idx === -1) continue
      const h = cleanHost(hostPort.slice(0, idx))
      const port = portOf(hostPort.slice(idx + 1))
      if (!port) continue
      if (want && h !== want) continue
      const https = objOf(tcp[String(port)]).HTTPS === true
      if (https) usedHttps.add(port)
      const handlers = objOf(site?.Handlers)
      const isFunnel = funnelOn(h, port)
      for (const [path, handler] of Object.entries(handlers)) {
        if (proxyPort(handler?.Proxy) !== localPort) continue
        if (isFunnel) {
          funnels.push({ port, path, tcp: false, foreground })
          continue
        }
        if (path !== '/') continue
        if (!https) {
          httpOnly = true
          continue
        }
        if (!found || port === 443) found = port
      }
    }
    // TCP のまま待ち受けへ流す形（tailscale funnel --tcp）も、公開なら見つける。
    for (const [p, t] of Object.entries(tcp)) {
      const port = portOf(p)
      const fwd = objOf(t).TCPForward
      if (!port || typeof fwd !== 'string' || proxyPort(fwd) !== localPort) continue
      if (funnelOn(want, port)) funnels.push({ port, path: '', tcp: true, foreground })
    }
  }
  return {
    ok: true,
    httpsPort: found,
    funnel: funnels.length > 0,
    funnels,
    otherPorts: [...usedHttps].filter((p) => p !== found).sort((a, b) => a - b),
    httpOnly,
    bad: false
  }
}

/** serve を立てる1行（使う人が自分で打つ）。443 がほかに使われていれば 8443 を使う。cli：コマンドの頭（tailscaleCli）。 */
export function serveCommand(localPort, usedHttps = [], cli = 'tailscale') {
  const busy = new Set(usedHttps)
  if (!busy.has(443)) return `${cli} serve --bg ${localPort}`
  const alt = [8443, 10000].find((p) => !busy.has(p)) ?? 8443
  return `${cli} serve --bg --https=${alt} ${localPort}`
}

const route = (state, host = '', extra = {}) => ({ state, host, httpsPort: 0, command: '', ...extra })

/**
 * スマホへの通り道を探す（読むだけ）。
 * run(args) は tailscale の答えの文字を返す（テストは見本を返す）。
 * 返すもの：{ state, host, httpsPort, command, commands?, funnelPorts?, foreground? }
 *   state：'ok'（見つかった）・'none'（tailscale がない）・'stopped'（動いていない・ログインしていない）
 *          'noname'（MagicDNS の名前がない）・'noserve'（この番号への serve がないと確かめられた）
 *          'funnel'（誰でも届く公開になっている）・'error'（読めなかった＝わからない。もう一度確かめる）
 *   - status が失敗で終わり、答えも無いとき：tailscale が無い（ENOENT）は 'none'。エラーの文から動いていないと言い切れるときだけ 'stopped'。
 *     ほか（時間切れ・許しがない・知らない失敗）は 'error'（わからない）。前はどれも 'stopped' にしていた。
 *   - 案内のコマンドの頭は、Mac で見つけた実行ファイルの場所に合わせる（run.found・run.platform。無ければ `tailscale`）。
 */
export async function discoverPhoneRoute(run, localPort, { platform = run?.platform ?? process.platform } = {}) {
  let statusText
  try {
    statusText = await run(['status', '--json'])
  } catch (e) {
    if (e?.code === 'ENOENT') return route('none')
    // ログインしていない・止まっているときも status は失敗することがある（答えに JSON があれば下で読む）。
    statusText = String(e?.stdout ?? '')
    if (!statusText.trim()) return route(tailscaleDownText(`${e?.stderr ?? ''}\n${e?.message ?? ''}`) ? 'stopped' : 'error')
  }
  const cli = tailscaleCli(run?.found, platform)
  const st = readTailscaleStatus(statusText)
  if (!st.ok) return route('error')
  if (!st.running) return route('stopped')
  if (!st.host) return route('noname')
  let serveText
  try {
    serveText = await run(['serve', 'status', '--json'])
  } catch (e) {
    if (e?.code === 'ENOENT') return route('none')
    // 時間切れ・失敗は「入口がない」ではない。作るコマンドは出さず、もう一度確かめてもらう。
    return route('error', st.host)
  }
  const r = findServeRoute(serveText, st.host, localPort)
  if (!r.ok) return route('error', st.host)
  if (r.funnel) {
    // 止める案内は、公開になっている入口そのもの（番号・道・--bg か Foreground か）に合わせる。
    const commands = [...new Set(r.funnels.map((f) => funnelOffCommand(f, cli)).filter(Boolean))]
    return route('funnel', st.host, {
      command: commands[0] ?? '',
      commands,
      funnelPorts: [...new Set(r.funnels.map((f) => f.port))].sort((a, b) => a - b),
      foreground: r.funnels.some((f) => f.foreground)
    })
  }
  if (r.httpsPort) return route('ok', st.host, { httpsPort: r.httpsPort })
  return route('noserve', st.host, { command: serveCommand(localPort, r.otherPorts, cli) })
}
