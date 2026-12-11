// 設定：mado.config.json（あれば）と環境変数。どちらもなければ決まった値。
// 残っているのは、裏方（src/worker.ts）が使う、送った記録の置き場所・取り込み元・キューを持つボットだけ。
import { readFileSync } from 'node:fs'
import { isAbsolute, join, posix, resolve, win32 } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('..', import.meta.url))

// 着せ替えの色の一覧は画面と同じもの（public/link.js）を使う。
export { THEMES, themeOf } from '../public/link.js'

/**
 * 送った記録の置き場所。プラグイン版と前の単独版で同じファイルを使う（どちらから送っても、もう片方は2回送らない）。
 * Windows では %LOCALAPPDATA%/rpg-party-menu/sent.json。
 * Mac は ~/Library/Application Support、Linux は ${XDG_DATA_HOME:-~/.local/share}
 * （大きい画面のフォルダ screenFolder と同じ考え方）。Windows は今までどおり（LOCALAPPDATA、無ければ ~/.local/share）。
 * LOCALAPPDATA を見るのは Windows だけ。Mac・Linux でたまたま LOCALAPPDATA が置いてあっても（Windows の道具の名残など）、
 * そこには置かない（OS の決まった場所に置く。大きい画面のフォルダ・orca に渡す環境 envForCli と同じ）。
 * 前の場所（~/.local/share、または前の版が LOCALAPPDATA へ置いた記録）は、sentImports が1回だけ取り込む。
 */
export function sharedSentFile(env = process.env, platform = process.platform, home = homedir()) {
  if (platform === 'win32') return win32.join(env.LOCALAPPDATA || win32.join(home, '.local', 'share'), 'rpg-party-menu', 'sent.json')
  return posix.join(posixDataHome(env, platform, home), 'rpg-party-menu', 'sent.json')
}

/** Mac・Linux の置き場所。 */
function posixDataHome(env, platform, home) {
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support')
  return String(env.XDG_DATA_HOME ?? '').trim() || posix.join(home, '.local', 'share')
}

/** 前の版の置き場所（どの OS でも LOCALAPPDATA、無ければ ~/.local/share）。今の場所と違えば取り込み元にする。 */
function sharedSentFileBefore49(env, platform, home) {
  const p = platform === 'win32' ? win32 : posix
  return p.join(env.LOCALAPPDATA || p.join(home, '.local', 'share'), 'rpg-party-menu', 'sent.json')
}

/** 前の単独版の記録（data/sent.json）。 */
export const legacySentFile = (root = ROOT) => join(root, 'data', 'sent.json')

/**
 * 分け合う記録ファイルへ、送る前に1回だけ取り込む前の保存先。
 *   - 前の単独版の data/sent.json
 *   - 単独版で設定した保存先（MADO_SENT_FILE・mado.config.json の sentFile）。いまは保存先ではなく、取り込み元。
 * 単独版もプラグイン版も同じものを取り込む（プラグイン版も、同じフォルダの mado.config.json と環境変数を見る）。
 * 相対パスは、いつもこのリポジトリの一番上（root）を基準に絶対パスにする（
 * 単独版とプラグイン版では動いている場所（カレントディレクトリ）がちがうので、そのままだと別のファイルを指してしまう）。
 */
export function sentImports(env = process.env, root = ROOT, platform = process.platform, home = homedir()) {
  const out = [legacySentFile(root)]
  const shared = sharedSentFile(env, platform, home)
  // Mac・Linux（XDG_DATA_HOME あり）で置き場所が変わったら、前の場所の記録を1回だけ取り込む（同じ質問に2回送らない）。
  // Mac・Linux で LOCALAPPDATA を見なくなったので、LOCALAPPDATA に置いた記録と、~/.local/share の記録の両方を取り込み元にする。
  const befores = [sharedSentFileBefore49(env, platform, home), ...(platform === 'win32' ? [] : [sharedSentFileBefore49({}, platform, home)])]
  for (const before of befores) if (before !== shared && !out.includes(before)) out.push(before)
  const set = env.MADO_SENT_FILE ?? readConfigFile(root).sentFile
  if (typeof set !== 'string' || !set.trim()) return out
  const t = set.trim()
  const abs = isAbsolute(t) ? t : resolve(root, t)
  if (resolve(abs) !== resolve(shared)) out.push(abs)
  return out
}

function readConfigFile(root) {
  try {
    const x = JSON.parse(readFileSync(join(root, 'mado.config.json'), 'utf8'))
    return x && typeof x === 'object' ? x : {}
  } catch {
    return {}
  }
}

/** キューを持つボットの設定値（id か名前）。文字でなければ空、長すぎるものは切る。 */
export const queueBotOf = (x) => (typeof x === 'string' ? x.trim().slice(0, 100) : '')
/**
 * 全体図のキューを持つボットの設定。単独版もプラグイン版も同じ所（環境変数 MADO_QUEUE_BOT、なければ mado.config.json の queueBot）を見る。
 * 呼ぶたびに読み直すので、mado.config.json を書きかえれば次の読み直しから効く。
 */
export const queueBotSetting = (env = process.env, root = ROOT) => queueBotOf(env.MADO_QUEUE_BOT ?? readConfigFile(root).queueBot)

/**
 * プラグインの設定（Orca の設定画面の queueBot）を先に見る。
 * 設定が空（入れていない・空白だけ・文字でない）のときだけ、前からの所（MADO_QUEUE_BOT・mado.config.json）に落ちる。
 */
export const queueBotFrom = (settings, env = process.env, root = ROOT) => queueBotOf(settings?.queueBot) || queueBotSetting(env, root)

