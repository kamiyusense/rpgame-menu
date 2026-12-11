// プラグインの裏方から orca コマンドを動かすための、場所と環境。
// 手本：Regia（src/fonti.ts の cliDiWindows・envPerLaCli）。
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

/**
 * orca コマンドの場所の候補（前から順に試す）。設定に書いた場所 → Orca の中の orca.exe → PATH の `orca`。
 * Windows では場所を全部書く：名前だけ（`orca`）だと、裏方が Orca のフォルダの中で動くため、コマンドが自分の部品を見つけられない。
 * Mac・Linux：Orca 本体が自分の orca コマンドを置く場所（Orca の app.asar の中の決まり）にそろえる。
 *   - Mac：`<resourcesPath>/bin/orca`。Orca.app の中なら `Orca.app/Contents/Resources/bin/orca`。
 *     ふつうに入れた場所（/Applications・~/Applications）と、Orca の「コマンドを入れる」の置き場所（/usr/local/bin/orca、
 *     無ければ ~/.local/bin/orca）も候補にする。/Applications に入っているかは人による（違えば設定の orca の場所で直す）。
 *   - Linux：`<resourcesPath>/bin/orca-ide`（Orca が作る orca の小さな台本は、これを呼ぶだけ）。入れる場所は配り方
 *     （deb・rpm・AppImage・tar）で違うので、ありそうな場所を順に足した（linuxCandidates）。
 *     どれにも無ければ PATH の `orca`。それでも違えば設定の orca の場所で直す。
 * Mac：Homebrew の置き場所（/opt/homebrew/bin/orca）も見る。裏方は Orca.app の中の Helper.app から動くことがあるので、
 *   いちばん外側の .app（Orca.app）の Resources を見る。
 * 本物の Mac・Linux では未確認。
 */
export function orcaCandidates({
  setting = '',
  platform = process.platform,
  resourcesPath = process.resourcesPath,
  execPath = process.execPath,
  home = homedir(),
  env = process.env
} = {}) {
  const set = settingPath(setting, platform, home)
  const app =
    platform === 'win32'
      ? [resourcesPath, execPath ? win32.join(win32.dirname(execPath), 'resources') : '', win32.join(home, 'AppData', 'Local', 'Programs', 'orca', 'resources')]
          .filter(Boolean)
          .map((b) => win32.join(b, 'bin', 'orca.exe'))
      : platform === 'darwin'
        ? macCandidates(resourcesPath, execPath, home)
        : platform === 'linux'
          ? linuxCandidates(resourcesPath, execPath, home, env)
          : []
  return [...new Set([set, ...app, 'orca'].filter(Boolean))]
}

/**
 * 設定（orcaCli）に書いた場所を、動かせる形にそろえる。
 *   - Mac・Linux：前後の引用符・ターミナルへ引っぱったときの「\\ 」（空白の前の \\）を外し、頭の ~/ を家のフォルダにする
 *     （コマンドはシェルを通さずに動かすので、書いたままだと見つからない）。
 *   - Mac：Orca.app そのものを書いたときは、その中の orca コマンドにする。
 *   - Windows：前後の引用符だけ外す（エクスプローラーの「パスのコピー」は引用符つき）。
 */
export function settingPath(setting, platform = process.platform, home = homedir()) {
  let s = String(setting ?? '').trim()
  const q = /^"([^"]*)"$/.exec(s) ?? (platform === 'win32' ? null : /^'([^']*)'$/.exec(s))
  if (q) s = q[1].trim()
  else if (platform === 'darwin' || platform === 'linux') s = s.replace(/\\([ ()'&])/g, '$1')
  if (platform !== 'darwin' && platform !== 'linux') return s
  if (s.startsWith('~/') && home) s = posix.join(home, s.slice(2))
  if (platform === 'darwin' && /\.app\/*$/.test(s)) s = posix.join(s.replace(/\/+$/, ''), 'Contents', 'Resources', 'bin', 'orca')
  return s
}

/**
 * Mac の候補。execPath は .app の中のときだけ使う（node などからは作らない）。
 * `Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/…` のように .app が重なるときは、いちばん外側を使う。
 */
function macCandidates(resourcesPath, execPath, home) {
  const inApp = /^(\/.*?\.app)\/Contents\/(?:.*\/)?MacOS\/[^/]+$/.exec(String(execPath ?? ''))?.[1]
  const bases = [
    resourcesPath,
    inApp ? posix.join(inApp, 'Contents', 'Resources') : '',
    '/Applications/Orca.app/Contents/Resources',
    home ? posix.join(home, 'Applications', 'Orca.app', 'Contents', 'Resources') : ''
  ]
  return [
    ...bases.filter(Boolean).map((b) => posix.join(b, 'bin', 'orca')),
    '/usr/local/bin/orca',
    '/opt/homebrew/bin/orca',
    home ? posix.join(home, '.local', 'bin', 'orca') : ''
  ].filter(Boolean)
}

/**
 * Linux の候補（前から順に試す。あるファイルだけが選ばれる）。
 *   1. Orca の中：`<resourcesPath>/bin/orca-ide`。
 *   2. 動いている Orca のとなり：`<execPath のフォルダ>/resources/bin/orca-ide`（resourcesPath が渡らない裏方のため）。
 *   3. AppImage：環境変数 APPDIR（AppImage が中身を置いた場所）の `resources/bin/orca-ide` と `usr/lib/orca/resources/bin/orca-ide`。
 *   4. パッケージ（deb・rpm・tar）のよくある場所：/opt/Orca・/opt/orca・/usr/lib/orca の `resources/bin/orca-ide`、
 *      /usr/bin と /usr/local/bin の `orca-ide`。
 *   5. Orca の「コマンドを入れる」の置き場所（Mac と同じ）：/usr/local/bin/orca、~/.local/bin/orca。
 * /usr/bin/orca は候補に入れない：多くの Linux では、そこにあるのは別の道具（GNOME の画面読み上げ Orca）で、動かすと読み上げが始まってしまう。
 * （PATH の `orca` が最後の候補なのは今までどおり。別の道具に当たるときは、設定の orca の場所で直す。）
 */
function linuxCandidates(resourcesPath, execPath, home, env) {
  const abs = (p) => (typeof p === 'string' && p.startsWith('/') ? p : '')
  const appDir = abs(String(env?.APPDIR ?? '').trim())
  const exeDir = abs(execPath) ? posix.dirname(execPath) : ''
  const bases = [
    abs(resourcesPath),
    exeDir && exeDir !== '/' ? posix.join(exeDir, 'resources') : '',
    appDir ? posix.join(appDir, 'resources') : '',
    appDir ? posix.join(appDir, 'usr', 'lib', 'orca', 'resources') : '',
    '/opt/Orca/resources',
    '/opt/orca/resources',
    '/usr/lib/orca/resources'
  ]
  return [
    ...bases.filter(Boolean).map((b) => posix.join(b, 'bin', 'orca-ide')),
    '/usr/bin/orca-ide',
    '/usr/local/bin/orca-ide',
    '/usr/local/bin/orca',
    abs(home) ? posix.join(home, '.local', 'bin', 'orca') : ''
  ].filter(Boolean)
}

/** ふつうのファイルがあるか（リンクはたどる。同じ名前のフォルダ・切れたリンクは「ない」）。 */
function isFile(p) {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

/** 候補のうち、ファイルがある最初のもの。どれもなければ最後（PATH の `orca`）。設定に書いた場所は、なくてもそれを使う（ユーザーの指定を優先）。 */
export function pickOrca(candidates, exists = isFile, setting = '') {
  if (String(setting ?? '').trim()) return candidates[0]
  return candidates.find((c) => c !== 'orca' && exists(c)) ?? candidates.at(-1)
}

/** Mac の orca コマンドに要る PATH の場所。 */
const MAC_PATH = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']

/**
 * orca コマンドに渡す環境。Orca は裏方を少ない環境変数で動かし、Windows では APPDATA・LOCALAPPDATA が無い。
 * それが無いと orca コマンドが Orca を見つけられず、どのコマンドも runtime_unavailable になる。無いときだけ戻す。
 * Mac・Linux では Orca の場所を家のフォルダ（HOME）から探すので、HOME が無いときだけ戻す
 * （Mac・Linux の裏方で HOME が無くなるかは未確認。あるときは何も変えない）。
 * Mac では orca コマンドが小さな台本（/usr/bin/env bash）なので、PATH が無い・空のときは、ふつうの PATH を入れる。
 * Finder から起動した Mac の PATH は、空ではなく /usr/bin:/bin:/usr/sbin:/sbin だけのことがある。足りない場所だけを後ろに足す
 * （今ある順は変えない）。家のフォルダが分からなくても足す。
 */
export function envForCli(env = process.env, home = homedir(), platform = process.platform) {
  const out = { ...env }
  if (platform === 'win32') {
    out.APPDATA ??= win32.join(home, 'AppData', 'Roaming')
    out.LOCALAPPDATA ??= win32.join(home, 'AppData', 'Local')
  } else if (platform === 'darwin' || platform === 'linux') {
    if (!out.HOME && home) out.HOME = home
    if (platform === 'darwin') {
      const have = String(out.PATH ?? '').split(':').map((p) => p.replace(/\/+$/, ''))
      out.PATH = [out.PATH, ...MAC_PATH.filter((p) => !have.includes(p))].filter(Boolean).join(':')
    }
  }
  return out
}

/**
 * orca コマンドが見つからない（動かし始められなかった）失敗か。
 * 候補のどこにも無く、PATH の `orca` も無いとき、または設定に書いた場所に無いときの spawn の ENOENT。
 */
export function orcaNotFound(e) {
  return e?.code === 'ENOENT' && String(e?.syscall ?? '').startsWith('spawn')
}

/**
 * orca コマンドが見つからないときの案内（設定の orca の場所＝orcaCli で直せる）。画面の「Orca を読めない（…）」の中に出る。
 * 画面の辞書の鍵（日本語の文）で渡し、画面がその言葉に訳す。元の失敗は後ろ（{why}）に付く（後ろが切れても訳せる形）。
 */
export const ORCA_CLI_HINT = 'orca コマンドが見つからない。RPGameMenu の設定 orcaCli に、orca コマンドの場所を入れてください'

/**
 * orca コマンドが見つからない失敗なら、案内を頭に足した同じエラーを返す（code・syscall はそのまま。ほかの失敗は触らない）。
 * 何度通しても案内は1回だけ。
 */
export function withOrcaHint(e) {
  if (!orcaNotFound(e)) return e
  const text = String(e?.message ?? '')
  if (!text.includes('orcaCli')) {
    try {
      e.message = `${ORCA_CLI_HINT}：${text}`
    } catch {}
  }
  return e
}
