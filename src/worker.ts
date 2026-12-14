// RPGameMenu の裏方（trusted-worker）。
//   - 見回り：数秒ごとに orca コマンドで全ボットの Item を読み、ユーザー待ちのカードを持つ（src/desk.js・norma.js・orca.js をそのまま使う）。
//   - 出口：右の棚のパネルと大きい画面へ、ユーザー待ちの数・色を渡す。
//   - 利用者がオンにしたときだけ、127.0.0.1 でスマホ画面を出す（見る・きめることに答える・つぎへ・せっていなどを変える。PC でできることのうち、スマホでできるものは最初から全部）。
//   - 送った記録は、前の単独版（外アプリ）と同じファイル（%LOCALAPPDATA%/rpg-party-menu/sent.json）に置く。どちらから送っても、
//     もう片方は同じ質問に2回送らない（ロックの中で見てから「送っている」を置く）。
//   - 送る前に1回だけ、前の保存先を分け合うファイルへ取り込む：今の ID の storage:own に
//     残した sent（読むだけ。書かない・消さない）、前の ID（local.rpg-party-menu）の storage.json の sent、
//     単独版の data/sent.json、単独版で設定した MADO_SENT_FILE・sentFile。
//   - 全体図（src/zu.js）：読むだけ。Orca の中の画面からの rpg.zu に返す。
//     頼まれたときだけ、前に読んでから POLL_MS 以上たっていれば読み直す（orca コマンドは同時に READ_PARALLEL 個まで・少しずつ）。
//   - 画面は待たせない。全体図を読み終わる前は、答えのカード（返事待ち）とボットの一覧を先に出し、
//     前に読めた結果（storage:own の 'last'。画面に出すものだけ）を「いつ読んだか」つきで重ねる。読み終わったら rpg.changed で知らせる。
// ボットへの書き込みは答えの送信だけ。外観の変更は「外枠も色を合わせる」が ON のときに専用 API で行う。
// 起こし方：状態バーの表示を持つので、一度起きたら Orca は止めない（keepWarm）。ただし Orca 1.4.286 は起動しただけでは
// 裏方を起こさないので、workspace.changed（Orca が起動して画面の様子を書くと届く）を受けて起きる。
import type { OrcaWorkerApi } from 'orca/worker'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createOrca, realRunners } from './orca.js'
import { createDesk, fileStore, orcaStore } from './desk.js'
import { createZuWatcher, workerTarget } from './zu.js'
import { publishAppearance } from './appearance.js'
import { createUsageReader, USAGE_EVERY_MS, withHp } from './usage.js'
import { bookCandidates, createMpBook, MP_EVERY_MS, withMp } from './mpbook.js'
import { createTryArtReader } from './tryart.js'
import { FIRST_RUN_DELAY_MS, FIRST_RUN_KEY, firstRunAllowed, firstRunCheck, openedMark } from './first-run.js'
import { createShelfSeen } from './shelf-seen.js'
import { createPhoneServer, generatePhoneToken, parseAllowedHosts, phoneConfigOf, phoneIconsIn, phoneUrl } from './phone.js'
import { discoverPhoneRoute, realTailscaleRunner } from './tailscale.js'
import {
  applyWorkerCache,
  buildParty,
  cacheOk,
  chatOpenArgs,
  firstExisting,
  createDoneReader,
  folderAddArgs,
  fromCache,
  partyCache,
  iconPaths,
  logLines,
  mergePrefs,
  navOf,
  partyArgs,
  pngDataUrl,
  inheritPrefs,
  isLocalHost,
  inheritsOldId,
  inheritTheme,
  oldPluginFiles,
  ownPluginDir,
  pluginDataFiles,
  prefsInStorage,
  prefsOf,
  sentInStorage,
  themeInSettings,
  themeKeyInSettings,
  sameFolder,
  screenFolder,
  SCREEN_FILE,
  SCREEN_TEXT,
  sentLine,
  syncQ,
  terminalSwitchArgs
} from './party.js'
import { queueBotFrom, ROOT, sentImports, sharedSentFile } from './config.js'
import { keepPrivate, privateKeeper } from './private.js'
import { envForCli, orcaCandidates, pickOrca, withOrcaHint } from './orcapath.js'
import { DEFAULT_THEME, THEMES, themeOf } from '../public/link.js'
import { detectLang, langOf, orcaLang, tl, txl } from '../public/i18n/index.js'
import type { PartyState } from './protocol'

export const POLL_MS = 8000
/** だれも画面を見ていない間の、見回りの間（答え待ちの数と知らせが遅れすぎないように、30秒まで）。 */
export const IDLE_POLL_MS = 30_000

type Runners = { run: (exe: string, args: string[]) => Promise<string>; runWithInput: (exe: string, args: string[], input: string) => Promise<string> }

/**
 * テストで差し替える所（本物の orca を動かさない・待ち時間を短くする・空いている番号と一時フォルダの記録を使う）。
 * sentFile・legacy（取り込むファイル）はテストだけが変える（設定からは変えられない）。
 */
export const seam: {
  runners: (env: Record<string, string | undefined>) => Runners
  pollMs: number
  exists?: (p: string) => boolean
  sentFile: string | null
  legacy: string[] | null
  /** 大きい画面のフォルダ（テストは一時フォルダ）。null ならふだんの場所（テストの道具の中では一時フォルダ）。 */
  screenFolder: string | null
  /** ボットのアイコンを読む（テストはまね）。 */
  readIcon: (path: string) => Promise<Uint8Array>
  homeDir: () => string
  /** 画面から最後に読まれてからこの時間が過ぎたら、LV（終えたクエストの数）を読むのを止める（画面を閉じたら止める）。 */
  partyIdleMs: number
  /** ためしの絵の置き場所（テストは一時フォルダ）。null なら public/sprites-try。 */
  tryDir: string | null
  /** 使用量（orca account list）を読み直す間（1分。テストだけ短くする）。 */
  usageEveryMs: number
  /** 前の ID の plugins-data。null はふだんの場所（テストの道具の中では読まない）。'' は読まない。 */
  oldPluginDir: string | null
  /** 今の ID の settings.json。null はふだんの場所（テストの道具の中では読まない）。'' はファイルを見ない。 */
  ownSettingsFile: string | null
  /** 前の ID のファイル読み（テストが読みの途中で色を変える）。null なら readFile。 */
  readOldText: ((file: string) => Promise<string>) | null
  /** スマホ表示サーバーのポート（テストは 0 で空きポートを使う）。null なら設定値。 */
  phonePort: number | null
  /** MP の記録帳の候補の場所。null はふだんの場所（テストの道具の中では読まない）。 */
  mpBookFiles: (() => string[]) | null
  /** MP の記録帳を読み直す間（30秒。テストだけ短くする）。 */
  mpEveryMs: number
  /** OS の言葉（まだ言葉を選んでいないときに使う）。テストは決まった値にする。 */
  osLocale: () => string
  /** tailscale を読むだけで走らせる道具（テストは見本の答えを返すものに差し替える）。 */
  tailscale: (args: string[]) => Promise<string>
  /** ボットのアイコンが読めなかったとき、次に読み直すまでの間（1分。テストだけ短くする）。 */
  iconRetryMs: number
  /** スマホから頼まれた会話ログを、読み直さずに返す間（5秒。テストだけ短くする）。 */
  phoneLogFreshMs: number
  /** 止まってしまったスマホの待ち受けを、自分で始め直すまでの間（30秒。テストだけ短くする）。 */
  phoneHealMs: number
  /** はじめて使う人に大きい画面を開くまでの待ち。null はふだん（3秒。テスト・作る道具の中では開かない）。数にすると、テストでも開く。 */
  firstRunMs: number | null
} = {
  runners: (env) => realRunners({ env }) as Runners,
  pollMs: POLL_MS,
  sentFile: null,
  legacy: null,
  screenFolder: null,
  readIcon: (p) => readFile(p),
  homeDir: () => homedir(),
  partyIdleMs: 60_000,
  tryDir: null,
  usageEveryMs: USAGE_EVERY_MS,
  oldPluginDir: null,
  ownSettingsFile: null,
  readOldText: null,
  phonePort: null,
  mpBookFiles: null,
  mpEveryMs: MP_EVERY_MS,
  osLocale: () => Intl.DateTimeFormat().resolvedOptions().locale,
  tailscale: realTailscaleRunner(),
  iconRetryMs: 60_000,
  phoneLogFreshMs: 5000,
  phoneHealMs: 30_000,
  firstRunMs: null
}

/**
 * 送った記録の置き場所と、取り込む前の保存先を決める。
 * Orca の作る道具（`orca plugin test`・`orca plugin check`）の中で動いているとき（ORCA_PLUGIN_TEST_ROOT がある）は、
 * 本物の %LOCALAPPDATA% に一切書かない：一時フォルダの記録を使い、前の保存先も取り込まない（
 * `orca plugin check` は差し替えなしで activate を走らせるので、本物の取り込みの印を書いてしまい、本番の取り込みが飛ばされていた）。
 * ORCA_PLUGIN_TEST_ROOT は Orca の作る道具だけが置く（Orca 本体が裏方を動かすときは置かない）。
 */
export function recordPlace(
  env: Record<string, string | undefined> = process.env,
  temp: () => string = () => mkdtempSync(join(tmpdir(), 'rpg-party-menu-check-'))
): { sentFile: string; imports: string[]; temporary: boolean } {
  if (env.ORCA_PLUGIN_TEST_ROOT) return { sentFile: join(temp(), 'sent.json'), imports: [], temporary: true }
  return { sentFile: sharedSentFile(env) as string, imports: sentImports(env) as string[], temporary: false }
}

function reason(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 160)
}

let stopAll: (() => Promise<void>) | null = null

/** orca の読み取りを同時にいくつまで回すか（1回 0.7〜1.3 秒かかるので、1つずつだと12体で30秒を超える）。 */
export const READ_PARALLEL = 4
/** 前に読めた結果を storage:own に置く間（これより短い間には置き直さない）。 */
const CACHE_EVERY_MS = 15_000

/** 読んだ結果の覚えから、before より前に読み始めたものを消す（いなくなったボット・変わっていく続きの印の分を溜めない）。 */
export function dropOldReads(reads: Map<string, { at: number }>, before: number): void {
  for (const [key, had] of reads) if (had.at <= before) reads.delete(key)
}

/** id（小文字）ごとの覚えから、bots にいないものを消す。 */
export function dropGone(maps: { keys(): Iterable<string>; delete(key: string): unknown }[], bots: ({ id?: unknown } | null | undefined)[]): void {
  const here = new Set(bots.map((b) => String(b?.id ?? '').toLowerCase()))
  for (const m of maps) for (const id of [...m.keys()]) if (!here.has(id)) m.delete(id)
}

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  let alive = true
  // はじめて使う人に大きい画面を開くか（first-run.js）。パネルの頼みを受け付ける前・保存場所に何か書く前に決める
  // （パネルがすぐ言葉（orcaLang）を保存すると、本当にはじめての人でも「前から使っている人」に見えてしまうため）。
  const firstRunNow = firstRunAllowed(process.env, seam.firstRunMs !== null)
    ? await firstRunCheck({ get: (k) => orca.storage.get(k), set: (k, v) => orca.storage.set(k, v) })
    : 'off'
  let settings: Record<string, unknown> = {}
  let settingsOk = true
  try {
    settings = (await orca.settings.get()) as Record<string, unknown>
  } catch {
    settingsOk = false
    settings = {}
  }
  const oldFolder = (): string => {
    if (seam.oldPluginDir !== null) return seam.oldPluginDir
    if (process.env.ORCA_PLUGIN_TEST_ROOT) return ''
    // 前の ID からの引き継ぎは、同じ配り手（開発版の local）の今の ID だけ。
    if (!inheritsOldId(ownPluginDir(fileURLToPath(import.meta.url)))) return ''
    // Mac・Linux は保存先のフォルダ名が orca のことも Orca のこともある。あるほうを読む（どちらも無ければ orca）。
    return dirname(firstExisting(oldPluginFiles('storage.json', process.platform, process.env, seam.homeDir()), seam.exists ?? existsSync))
  }
  // 保存済みの theme キーは settings.json の中だけにある。settings.get() は既定の夜空を足す。
  const ownSettingsPath = (): string => {
    if (seam.ownSettingsFile !== null) return seam.ownSettingsFile
    if (process.env.ORCA_PLUGIN_TEST_ROOT) return ''
    // orca と Orca の両方を探す（あるほう。どちらも無ければ orca）。
    return firstExisting(
      pluginDataFiles(ownPluginDir(fileURLToPath(import.meta.url)), 'settings.json', process.platform, process.env, seam.homeDir()),
      seam.exists ?? existsSync
    ) as string
  }
  const readOld = (file: string): Promise<string> => (seam.readOldText ? seam.readOldText(file) : readFile(file, 'utf8'))
  const themeKnown = (id: unknown): boolean => THEMES.some((t) => t.id === id)

  // ---- 見回り（orca コマンドの場所は、設定が変わっても次の呼び出しから効くように、毎回ここで決める） ----
  const exe = (): string => {
    const setting = String(settings.orcaCli ?? '')
    return pickOrca(orcaCandidates({ setting }), seam.exists, setting)
  }
  // orca コマンドが見つからない失敗には、設定（orcaCli）で直せることを足す（画面の「Orca を読めない（…）」に出る）。
  const rawRunners = seam.runners(envForCli())
  const hinted = <A extends unknown[]>(f: (...a: A) => Promise<string>) => (...a: A): Promise<string> =>
    Promise.resolve()
      .then(() => f(...a))
      .catch((e: unknown) => { throw withOrcaHint(e) })
  const runners: Runners = {
    run: hinted((x: string, args: string[]) => rawRunners.run(x, args)),
    runWithInput: hinted((x: string, args: string[], input: string) => rawRunners.runWithInput(x, args, input))
  }
  const cli = createOrca({
    exe: 'orca',
    run: (_: string, args: string[]) => deskRun(args),
    runWithInput: (_: string, args: string[], input: string) => runners.runWithInput(exe(), args, input)
  })
  // 答えのカード（desk）と全体図（zu）は同じ「bot list」「ボットごとの bot item list」を読む。同じコマンドを2回起動しないように、
  //   desk が読んだ結果を全体図が使い回す。desk はいつも自分で読む（送った記録の片づけは、読み始めた時刻を見て決めるので、古い結果を使わない）。
  const sharable = (args: string[]): boolean => args[0] === 'bot' && (args[1] === 'list' || (args[1] === 'item' && args[2] === 'list' && !args.includes('done')))
  const deskReads = new Map<string, { at: number; out: Promise<string> }>()
  const deskKeepMs = (): number => Math.min(2 * seam.pollMs, 2 * POLL_MS)
  let deskReadingSince = 0
  const deskRun = (args: string[]): Promise<string> => {
    const out = runners.run(exe(), args)
    if (sharable(args)) {
      out.catch(() => undefined)
      deskReads.set(args.join(' '), { at: Date.now(), out })
    }
    return out
  }
  const zuRun = async (args: string[]): Promise<string> => {
    if (!sharable(args)) return runners.run(exe(), args)
    const key = args.join(' ')
    // desk が読んでいる途中で、このコマンドがまだなら、読み終わりを待つ（同じものを先に起動しない）。
    if (deskReadingSince && !((deskReads.get(key)?.at ?? 0) >= deskReadingSince)) await desk.settled()
    const had = deskReads.get(key)
    return had && Date.now() - had.at < deskKeepMs() ? had.out : runners.run(exe(), args)
  }
  // 送った記録：単独版と同じファイル。送る前に1回だけ、前の保存先を取り込む。
  // 今の ID の storage:own と、前の ID の storage.json の sent。どちらも読めなければ取り込めない＝送らない。
  // テストの道具（orca plugin test・check）の中では一時フォルダ（recordPlace）。止めるときに消す。前の ID の本物のフォルダは読まない。
  const place = seam.sentFile === null ? recordPlace(process.env) : null
  const sentFile = seam.sentFile ?? place!.sentFile
  const oldPlugin = { id: 'orca-storage:sent', read: () => orcaStore(orca.storage, 'sent').load() }
  const oldDir = oldFolder()
  const oldSent = oldDir
    ? {
        id: 'old-plugin:sent',
        read: async () => {
          try {
            return sentInStorage(await readFile(join(oldDir, 'storage.json'), 'utf8'))
          } catch (e) {
            if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return {}
            throw e
          }
        }
      }
    : null
  const store = fileStore(sentFile, undefined, { imports: [...(seam.legacy ?? place?.imports ?? []), oldPlugin, ...(oldSent ? [oldSent] : [])] })
  // 言葉。せっていで選んだ言葉、まだ選んでいなければ Orca か OS の言葉（9つのどれでもなければ英語）。
  // 画面と、ボットへ送る答えの文と、状態バーで同じ言葉を使う。
  // 起動のときに保存から読んだ言葉。覚え全部（loadPrefs）が読み終わる前でも、選んだ言葉で状態バーとコマンドの返事を出す。
  let savedLang = ''
  let orcaUi = ''
  // 画面から Orca の言葉を聞いたか（聞いたあとは、保存してあった前の言葉で上書きしない）。
  let orcaTold = false
  const langNow = (): string => langOf(prefsCache?.lang) || savedLang || orcaUi || detectLang(seam.osLocale())
  const useOrcaLang = (tag: unknown): void => {
    // 知らせが無い・空（Orca の言葉がまだ分からない）なら、覚えはそのまま。
    if (typeof tag !== 'string' || !tag.trim()) return
    // 9つのどれでもない言葉なら '' ＝前の Orca の言葉の覚えを消して、パソコンの言葉に任せる。
    const l = orcaLang(tag)
    const first = !orcaTold
    orcaTold = true
    if (l === orcaUi && (l || !first)) return
    const before = langNow()
    orcaUi = l
    void Promise.resolve(orca.storage.set('orcaLang', l)).catch(() => undefined)
    if (langNow() !== before) void tell()
  }
  const desk = createDesk({ orca: cli, store, log: (s: string) => orca.log(s), parallel: READ_PARALLEL, lang: langNow })
  // 全体図の見回り係（読むだけ。単独版と同じ形）。
  const zu = createZuWatcher({
    run: zuRun,
    // キューを持つボット：Orca の設定画面の queueBot を先に見る。空なら単独版と同じ所（MADO_QUEUE_BOT・mado.config.json の queueBot）。
    queueBot: () => queueBotFrom(settings, process.env),
    // 作業員の並び順は選んだ言葉の並べ方。
    lang: () => langNow(),
    minMs: seam.pollMs,
    log: (s: string) => orca.log(s),
    parallel: READ_PARALLEL,
    // 読み終わったら、開いている画面に知らせる（画面は先に出してあるので、あとから埋まる）。
    onRead: () => {
      if (alive && Date.now() - lastPartyAt < seam.partyIdleMs) orca.panels.post('rpg.changed', state())
      // スマホが見ていれば、読み終えた全体図でスマホの形を作り直す（次の頼みで新しい形を返す）。
      if (alive && phoneServer.running() && phoneWatching()) void rebuildPhone(true)
    }
  })

  const soloWaitingCount = (): number => (Array.isArray(lastZu?.soloWorkers) ? lastZu.soloWorkers.filter((w: any) => w?.state === 'waiting').length : 0)
  let last: { waiting: number | null; error: string | null; recordError: string | null } = { waiting: null, error: null, recordError: null }
  const state = (): PartyState => ({
    ...last,
    waiting: last.waiting === null ? null : last.waiting + (prefsCache?.workerWait === 'merge' ? soloWaitingCount() : 0),
    theme: themeOf(settings.theme)
  })

  const tell = async (): Promise<void> => {
    const s = state()
    orca.panels.post('rpg.changed', s)
    const n = s.waiting ?? 0
    const text = n > 0 ? `RPG ❗${n}` : 'RPG'
    const L = langNow()
    const what = s.error ? tl(L, 'Orca を読めない（{why}）', { why: txl(L, s.error) }) : s.waiting === null ? tl(L, '読んでいる…') : tl(L, 'あなた待ち {n}', { n })
    const tone = s.error || s.recordError ? 'warning' : n > 0 ? 'accent' : 'neutral'
    try {
      await orca.host.call('statusBar.update', { id: 'status', text, tooltip: tl(L, 'RPGameMenu：{what}', { what }), tone })
    } catch {
      // 状態バーがない場所（テスト・サーバー）では何もしない。
    }
  }

  // 列は2本。どちらも届いた順に1つずつ処理する。
  // ・設定の列（updateSettings）：設定の読み書きだけ（readSettings・選んだ色の保存と themeTouched・色の引き継ぎの確かめと保存）。
  //   この列の中では loadPrefs() を待たない（loadPrefs は色の引き継ぎでこの列に並ぶので、待つと止まったままになる）。
  //   共有の印で列を素通りさせない（素通りすると、選んだ色の保存の途中で引き継ぎが古い色を書く）。
  // ・見た目の列（updateLook）：外枠の色合わせと ON／OFF の覚え。loadPrefs() を待ってよい（設定の列は見た目の列を待たない）。
  const serial = () => {
    let tail = Promise.resolve()
    return <T,>(work: () => Promise<T>): Promise<T> => {
      const result = tail.then(work)
      tail = result.then(() => {}, () => {})
      return result
    }
  }
  const updateSettings = serial()
  const updateLook = serial()
  // この起動で settings.set('theme') が成功した。保存ファイルを読み直す前でも、選んだ色を旧色で潰さない。
  let themeTouched = false
  /** true＝保存済み。false＝キーが無い。null＝分からない（書かない）。 */
  const themeKeySaved = async (): Promise<boolean | null> => {
    if (themeTouched) return true
    const file = ownSettingsPath()
    if (!file) return settingsOk ? Object.prototype.hasOwnProperty.call(settings, 'theme') : null
    try {
      return themeKeyInSettings(await readFile(file, 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return false
      return null
    }
  }
  /** 設定を読み直す。色合わせ（loadPrefs を待つ）は受け付けた時点で見た目の列に並べ、読み直し完了を待つ。 */
  const readSettings = async (matchOnChange: boolean, quiet = false): Promise<void> => {
    const changed = updateSettings(async () => {
      const prevTheme = themeOf(settings.theme)
      try {
        settings = (await orca.settings.get()) as Record<string, unknown>
      } catch {
        // 読めなければ前の設定のまま。
      }
      return themeOf(settings.theme) !== prevTheme ? { theme: settings.theme } : null
    })
    const looked = matchOnChange
      ? updateLook(async () => {
          const next = await changed
          if (next) await applyFrameTheme(next.theme)
        })
      : null
    await changed
    if (looked) await looked
    if (!quiet) await tell()
  }

  // ---- 読み直し ----
  let timer: ReturnType<typeof setTimeout> | null = null
  /** 次の読み直しを ms 後に1つだけ置く（前に置いたものは消す。読み直しの列が2本にならない）。 */
  const schedule = (ms: number): void => {
    if (timer) clearTimeout(timer)
    timer = alive ? setTimeout(() => void tick(), ms) : null
  }
  // 棚・大きい画面・スマホのどれかが見ているか。だれも見ていない間は、見回りの間を延ばす（30秒まで）。
  let tickAt = 0
  const watching = (): boolean => (lastPartyAt > 0 && Date.now() - lastPartyAt < seam.partyIdleMs) || phoneWatching()
  const nextTickIn = (): number => {
    if (watching()) return seam.pollMs
    // 読むのにかかった時間を引く（見回りの始まりから次の始まりまでで30秒）。
    const idle = Math.max(seam.pollMs, Math.min(IDLE_POLL_MS, seam.pollMs * (IDLE_POLL_MS / POLL_MS)))
    return Math.max(seam.pollMs, idle - (Date.now() - tickAt))
  }
  /** 画面が見に来た：だれも見ていなかったなら、延ばした間を待たずに見回りを前へ出す（前の見回りから POLL_MS たっていれば今すぐ）。 */
  const wake = (): void => {
    if (!alive || !timer || watching()) return
    const left = seam.pollMs - (Date.now() - tickAt)
    if (left > 0) schedule(left)
    else void tick()
  }
  const tick = async (): Promise<void> => {
    if (timer) clearTimeout(timer)
    timer = null
    if (!alive) return
    tickAt = Date.now()
    try {
      await tickOnce()
    } catch (e) {
      // 途中の思わぬ失敗で見回りの列を切らない（切れると、Orca を立て直すまで画面が古いままになる）。
      orca.log('見回りに失敗：' + reason(e))
    } finally {
      schedule(nextTickIn())
    }
  }
  const tickOnce = async (): Promise<void> => {
    try {
      deskReadingSince = Date.now()
      try {
        await desk.refresh()
      } finally {
        deskReadingSince = 0
      }
      const v = await desk.view()
      last = {
        waiting: v.error && v.readAt === null ? null : v.cards.filter((c: { sent?: unknown }) => !c.sent).length,
        error: v.error ?? null,
        recordError: v.recordError ?? null
      }
    } catch (e) {
      last = { ...last, error: reason(e) }
    }
    // スマホの画面が見に来ているときだけ、スマホに出す形を作り直す（だれも見ていなければ作らない。来たら getParty がその場で作る）。
    //   作り直しは、スマホからの頼みと同じ1本（rebuildPhone）を使う（重ねて作らない）。
    if (phoneServer.running() && phoneWatching()) await rebuildPhone()
    // 画面が開いているときだけ、終えたクエストの数を1体ぶん読む。
    // 開いている画面は見回りのたびに rpg.party を読みに来る。しばらく来なければ閉じたとみなして読まない。
    // スマホの画面が見ているときも読む（スマホにも LV を出す）。
    if (partyIds.length && (Date.now() - lastPartyAt < seam.partyIdleMs || phoneWatching())) await doneReader.next(partyIds).catch(() => false)
    await tell()
    // 起動のときにスマホ設定を読めなかったら、見回りのたびに読み直す（読めるまで鍵も設定も書かない）。
    if (!phoneLoaded) void retryPhoneLoad()
    else void healPhone()
    void storeKeeper.retry()
    dropOldReads(deskReads, Date.now() - deskKeepMs())
  }

  // ---- パネル・画面からの頼み ----
  orca.panels.handle('rpg.state', () => state())
  orca.panels.handle('rpg.view', async () => ({ ok: true, theme: themeOf(settings.theme), ...(await desk.view()) }))
  orca.panels.handle('rpg.zu', async () => {
    const v = await zu.view()
    return JSON.parse(JSON.stringify({ ok: Array.isArray((v as { bots?: unknown }).bots), ...v }))
  })
  const submitAnswer = async (input: unknown, opts?: { canSend?: () => boolean }) => {
    const key = (input as { key?: unknown } | undefined)?.key
    const card = ((await desk.view().catch(() => null))?.cards ?? []).find((c: { key?: unknown }) => c.key === key) as any
    const r = await desk.answer(input, opts)
    schedule(0)
    if (r?.status !== 'sent' || !card) return r
    // 「✓ 送った」で止まる印を共通の状態に置き、2つの画面に配る（どちらも「▶ つぎ」を押すまで進まない）。
    const a = input as { o?: unknown; text?: unknown }
    const label = Number.isInteger(a.o) ? card.options?.[a.o as number]?.label : a.text
    // 送り先にほかのボットを選んで送ったときは、そのボットの名前で「✓ ○○に…と送った」。
    const to = (r as { to?: { name?: unknown } }).to
    const name = to && typeof to.name === 'string' && to.name ? to.name : card.bot?.name
    nav = navOf({ ...nav, q: card.key, done: { key: card.key, qv: card.qv, bot: card.bot?.id, line: sentLine(name, label), to: String(name ?? ''), a: String(label ?? '') }, seq: nav.seq + 1 })
    if (phoneServer.running()) {
      // 送った印を出したら世代を進める（その前に始まった作り直しで印を消さない）。
      phoneEpoch++
      phoneParty = { ...phoneParty, done: nav.done }
    }
    orca.panels.post('rpg.nav', nav)
    return { ...r, nav }
  }
  orca.panels.handle('rpg.answer', (input) => submitAnswer(input))
  orca.panels.handle('rpg.setTheme', (input) => changeTheme(input?.theme))
  /**
   * 色を変える（PC の画面とスマホの同じ道）。guard があれば、保存する直前にもう一度確かめ、だめなら何も変えない。
   */
  const changeTheme = async (requested: unknown, guard?: () => boolean): Promise<{ theme: string } | null> => {
    const theme = themeOf(requested)
    let refused = false
    const saved = updateSettings(async () => {
      if (guard && !guard()) {
        refused = true
        return
      }
      await orca.settings.set('theme', theme)
      themeTouched = true
      settings = { ...settings, theme }
    })
    // 操作を受けた時点で見た目の列にも登録し、保存完了を待ってから外枠へ反映する（loadPrefs は設定の列の外で待つ）。
    const looked = updateLook(async () => {
      try {
        await saved
      } catch {
        return
      }
      if (refused) return
      await applyFrameTheme(requested)
    })
    await saved
    await looked
    if (refused) return null
    await tell()
    return { theme }
  }
  // ---- Orca の中の2画面（右の棚のパネル・大きい画面）----
  // 人ごとの覚え（storage:own。どの作業机でも同じ）：右の棚の形・右の列をたたんだか・話しかける前に聞くか・文字・MP の上限・職業。
  let prefsCache: ReturnType<typeof prefsOf> | null = null
  let initialPrefs: Promise<ReturnType<typeof prefsOf>> | null = null
  const loadPrefs = async () => {
    if (prefsCache) return prefsCache
    initialPrefs ??= (async () => {
      // 読めなかった（throw）は空とみなさない。読めて null のときだけ「まだ無い」。
      let saved: unknown
      let prefsReadOk = true
      try {
        saved = await orca.storage.get('prefs')
      } catch {
        prefsReadOk = false
      }
      // 既定の夜空は「選んだ」にしない。保存ファイルに theme キーがあるときだけ選んである。
      const themeChosen = await themeKeySaved()
      const folder = oldFolder()
      let oldPrefs: ReturnType<typeof prefsOf> | null = null
      let oldTheme: string | null = null
      if (folder && ((prefsReadOk && saved == null) || (settingsOk && themeChosen === false))) {
        try {
          oldPrefs = prefsInStorage(await readOld(join(folder, 'storage.json')))
        } catch {
          oldPrefs = null
        }
        try {
          oldTheme = themeInSettings(await readOld(join(folder, 'settings.json')))
        } catch {
          oldTheme = null
        }
      }
      const prefsPlan = inheritPrefs(prefsReadOk, saved, oldPrefs)
      const themePlan = inheritTheme(settingsOk && themeChosen !== null, themeChosen === true, oldTheme, themeKnown)
      if (prefsPlan.write) {
        try {
          await orca.storage.set('prefs', prefsPlan.value)
        } catch {
          // 置けなくても、この起動では読み継いだ値を使う。次の起動で、まだ無ければもう一度書く。
        }
      }
      if (themePlan.write && themePlan.value) {
        const inherited = themePlan.value
        // 設定の列に並ぶ。選んだ色の保存の途中なら、それが終わって themeTouched が立ってから確かめる。
        await updateSettings(async () => {
          // 旧ファイルを読んでいる間に色を選んでいたら、その色を残す。
          if ((await themeKeySaved()) !== false) return
          settings = { ...settings, theme: inherited }
          try {
            await orca.settings.set('theme', inherited)
            themeTouched = true
          } catch {
            // 置けなくても、この起動では読み継いだ色を使う。次の起動で、まだ選んでいなければもう一度書く。
          }
        })
      }
      if (prefsPlan.value) return prefsOf(prefsPlan.value)
      return prefsOf(null)
    })()
    const saved = await initialPrefs
    return (prefsCache ??= saved)
  }
  // 外観の反映結果は表示用。再起動しても覚えるのは ON／OFF の値だけ。
  let frameColorFailed = false
  const visiblePrefs = (prefs: ReturnType<typeof prefsOf>) => ({ ...prefs, frameColorFailed })
  const setFrameColor = async (requested: unknown) => {
    const theme = themeOf(requested)
    if (requested !== theme) return
    try {
      await publishAppearance(orca.host, theme)
      frameColorFailed = false
    } catch (e) {
      frameColorFailed = true
      orca.log('外枠の色を変えられなかった：' + reason(e))
    }
  }
  // 見た目の列の中から呼ぶ。設定の列の中からは呼ばない（loadPrefs を待つため）。
  const applyFrameTheme = async (theme: unknown) => {
    const prefs = await loadPrefs()
    if (!prefs.matchFrameColor) return
    await setFrameColor(theme)
    orca.panels.post('rpg.prefs', visiblePrefs(prefs))
  }
  // いま見ているもの（ページ・仲間・質問・話し中）。2つの画面でそろえる。裏方が1つだけ持つ（覚えない：Orca を立て直したら「ぜんいん」から）。
  let nav = navOf(null)
  const go = (change: unknown): ReturnType<typeof navOf> => {
    const raw = (change && typeof change === 'object' ? change : {}) as Record<string, unknown>
    const c: Record<string, unknown> = { ...raw }
    if (!Object.prototype.hasOwnProperty.call(raw, 'zuRoom')) c.zuRoom = null
    const page = c.page ?? nav.page
    const openingLodge = page === 'zu' && c.zuRoom === 'tsumesho'
    const prevLodge = Number.isInteger(nav.lodgeOpen) ? nav.lodgeOpen : 0
    const lodgeOpen = openingLodge ? prevLodge + 1 : prevLodge
    nav = navOf({ ...nav, ...c, lodgeOpen, seq: nav.seq + 1 })
    orca.panels.post('rpg.nav', nav)
    return nav
  }
  // 終えたクエストの数（LV）：見回りのたびに1体ずつ。だれも画面を開いていなければ読まない（ids が空）。
  const doneReader = createDoneReader((args: string[]) => runners.run(exe(), args))
  // HP（使用量）。orca account list --json を1分に1回まで読む（メールなどは usage.js で捨てる）。
  // 画面は待たせない：今の値で返し、読み直して数が変わったら rpg.changed で知らせる（画面がまた rpg.party を読みに来る）。
  // ためしの絵があるか（絵がない PC では何もない形。画面は「いま」の絵だけ）。
  const tryArt = createTryArtReader(seam.tryDir ?? join(ROOT, 'public', 'sprites-try'))
  const usage = createUsageReader((args: string[]) => runners.run(exe(), args), { everyMs: seam.usageEveryMs })
  const refreshUsage = (): void => {
    void usage.refresh().then(
      (changed) => {
        if (changed && alive && Date.now() - lastPartyAt < seam.partyIdleMs) orca.panels.post('rpg.changed', state())
      },
      () => undefined
    )
  }
  // MP（会話の長さ）。Orca の会話の記録帳を読むだけで開き、30秒に1回まで読む（中身は読まない。数だけ）。
  // 読めないときは「？」。テストの道具の中（ORCA_PLUGIN_TEST_ROOT）では本物の記録帳を読まない。
  const mpBook = createMpBook({
    files: seam.mpBookFiles ?? (process.env.ORCA_PLUGIN_TEST_ROOT ? () => [] : () => bookCandidates(process.platform, process.env, seam.homeDir())),
    everyMs: seam.mpEveryMs
  })
  let mpChats: string[] = []
  const refreshMp = (): void => {
    void mpBook.refresh(mpChats).then(
      (changed) => {
        if (changed && alive && Date.now() - lastPartyAt < seam.partyIdleMs) orca.panels.post('rpg.changed', state())
      },
      () => undefined
    )
  }
  let partyIds: string[] = []
  // 画面から最後に rpg.party を頼まれた時刻（全体図の見回り係の onRead も見る：画面を閉じたら知らせない）。
  let lastPartyAt = 0
  // スマホの画面から最後に /api/party を頼まれた時刻（PC の画面が開いているかとは分けて数える）。
  let lastPhoneAt = 0
  const phoneWatching = (): boolean => lastPhoneAt > 0 && Date.now() - lastPhoneAt < seam.partyIdleMs
  // 読めたアイコンだけを覚える。読めなかったことは、いつ試したかだけ覚えて、間を空けて読み直す（ずっと「無い」にしない）。
  const icons = new Map<string, string>()
  const iconMissAt = new Map<string, number>()
  const iconReading = new Map<string, Promise<string | null>>()
  let lastZu: any = null
  // 読み終わる前に画面へ出した作業員（キャッシュ）。lastZu がまだ無いときの端末開きに使う。
  let shownWorkers: any = null
  // 前に読めた結果（storage:own の 'last'）。立ち上がったときに1回だけ読む。形が違えば使わない。
  let cacheRead: Promise<any> | null = null
  const loadCache = (): Promise<any> =>
    (cacheRead ??= Promise.resolve()
      .then(() => orca.storage.get('last'))
      .then((c: unknown) => (cacheOk(c) ? c : null), () => null))
  let cacheText = ''
  let cacheAt = 0
  let cacheEmpty = false
  let cacheSaving = false
  const saveCache = (out: any, at: unknown, emptyConfirmed: boolean): void => {
    const c = partyCache(out, typeof at === 'number' ? at : Date.now())
    if (!c || cacheSaving) return
    // 読み取りに成功して0件のときは、15秒を待たずに空の一覧へ更新する。同じ内容は書き直さない。
    const empty = c.bots.length === 0 && c.soloWorkers.length === 0
    // 空と確認できるのは、ボット一覧も作業机一覧も今回読めたときだけ。
    if (empty && !emptyConfirmed) return
    if (!empty && !cacheEmpty && Date.now() - cacheAt < CACHE_EVERY_MS) return
    const text = JSON.stringify({ ...c, at: 0 })
    if (text === cacheText) return
    // 保存を重ねず、成功した内容だけを覚える。失敗したら次の読み取りで再試行する。
    cacheSaving = true
    void Promise.resolve()
      .then(() => orca.storage.set('last', c))
      .then(() => {
        cacheText = text
        cacheAt = Date.now()
        cacheEmpty = empty
        cacheRead = Promise.resolve(c)
      })
      .catch(() => undefined)
      .finally(() => { cacheSaving = false })
  }
  // forPhone：nav を書き換えない（スマホ・「▶ つぎ」の照合用）。who：だれのために作るか。
  //   スマホのために作ったときは、PC の画面が開いている印（lastPartyAt）を立てない（閉じた PC 画面へ知らせ続けない）。
  const party = async (forPhone = false, who: 'panel' | 'phone' = 'panel') => {
    if (who === 'panel') wake()
    // 全体図は待たない（読み直しを始めるだけ）。読み終わったら onRead で画面に知らせる。
    const [z, d, p, cache] = await Promise.all([zu.view({ wait: false }), desk.view(), loadPrefs(), loadCache()])
    // 全体図を読み終えたか（ボットが0体でも、読めたなら読了）。数と読了は分けて見る。
    const full = !z?.pending && Array.isArray(z?.bots)
    // 読み終えたが読めなかった（一度も読めていない）：「読んでいる」ではなく、読めないことを出す。
    const failed = !z?.pending && !full && z?.readAt != null
    if (full) {
      lastZu = z
      // ボットの一覧を読めているときだけ、いなくなったボットの絵と会話の覚えを捨てる（読めなかったときは何も捨てない）。
      if (!z.error && !z.partial) dropGone([icons, iconMissAt, phoneLogs], [z.lead, ...z.bots])
    }
    const known = new Set(icons.keys())
    let out: any
    // 前の結果を出すときも、今読めなかったこと（全体図か答えのカード）は隠さない。
    // 全体図の「まだ読めていない」は読み終わる前の仮の文なので、1回読み終えた（readAt がある）ときだけ引き継ぐ。
    const nowError = (z?.readAt != null ? z?.error : null) ?? d?.error ?? null
    if (!full && d.readAt === null && cache) out = fromCache(cache, Date.now(), nowError)
    else {
      out = buildParty(z, d, { done: (id: string) => doneReader.get(id), jobs: p.jobs, icons: known, workerWait: p.workerWait, lang: langNow() })
      if (full && d.readAt !== null) saveCache(out, z.readAt, z.desksOk === true && !z.partial)
      else out = applyWorkerCache(out, { full, cache, workerWait: p.workerWait, lang: langNow() })
    }
    // まだ読んでいるところ（全体図か答えのカード）。画面は「読んでいる」を小さく出す。
    // 答えのカードも同じ：読めなかった（error）なら、読み終えたものとして読めないことを出す。
    const deskDone = d.readAt !== null || Boolean(d.error)
    if ((!full && !failed) || !deskDone) out.pending = true
    // スマホのために作るとき、全体図が読み直しの途中（前の形）なら「読んでいる」にする（最新として扱わない）。
    if (who === 'phone' && z?.refreshing) out.pending = true
    out = withHp(out, usage.get())
    out = withMp(out, mpBook.get())
    out.tryArt = tryArt.get()
    partyIds = out.bots.map((b: { id: string }) => b.id)
    shownWorkers = { bots: out.bots, soloWorkers: out.soloWorkers }
    if (who === 'panel') lastPartyAt = Date.now()
    refreshUsage()
    mpChats = out.bots.map((b: { chat?: unknown }) => b.chat).filter((c: unknown): c is string => typeof c === 'string')
    refreshMp()
    // どの質問を出すかを1つに決める（2つの画面で同じ）。変わったら配る。
    const synced = syncQ(nav, out.questions)
    if (!forPhone && synced !== nav) {
      nav = navOf({ ...synced, seq: nav.seq + 1 })
      orca.panels.post('rpg.nav', nav)
    }
    return JSON.parse(JSON.stringify({ ok: true, theme: themeOf(settings.theme), lang: langNow(), prefs: visiblePrefs(p), nav, ...out }))
  }
  const botOf = (id: unknown) => {
    const want = typeof id === 'string' ? id.toLowerCase() : ''
    const all = [...(lastZu?.lead ? [lastZu.lead] : []), ...((lastZu?.bots as any[]) ?? [])]
    return all.find((b) => String(b?.id).toLowerCase() === want) ?? null
  }
  // 同じ名前（id は違う）のボットがほかにいるか。
  const sameNameBots = (b: any): boolean => {
    const all = [...(lastZu?.lead ? [lastZu.lead] : []), ...((lastZu?.bots as any[]) ?? [])]
    const name = String(b?.name ?? '')
    return all.some((x) => x && String(x.id).toLowerCase() !== String(b?.id).toLowerCase() && String(x.name ?? '') === name)
  }

  // 大きい画面：専用の小さいフォルダの1ファイル（party.rpgparty）を custom editor で開く（Regia と同じ考え方）。
  // フォルダは1回だけ Orca に「フォルダの作業場」として足し、左の一覧から隠す（project.setHidden）。中身は読まない。
  let screenPlace: { folder: string; workspace: string } | null = null
  const folderNow = (): string => {
    if (seam.screenFolder) return seam.screenFolder
    if (process.env.ORCA_PLUGIN_TEST_ROOT) return join(mkdtempSync(join(tmpdir(), 'rpg-party-screen-')), 'rpg-party-menu-screen')
    return screenFolder(process.platform, process.env, seam.homeDir())
  }
  const placeScreen = async () => {
    const folder = screenPlace?.folder ?? folderNow()
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, SCREEN_FILE), SCREEN_TEXT, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
      if (e?.code !== 'EEXIST') throw e
    })
    if (screenPlace?.folder === folder) return screenPlace
    // 大きい画面のフォルダはこの PC の中に作るので、この PC（local）の作業場だけを使う。
    //   リモートのホスト（SSH・別の Orca）に同じ道のフォルダがあっても選ばない。hostId の形が違っても壊れない（localHost）。
    const local = (h: unknown) => isLocalHost(h)
    // 家のフォルダがリンクの先にある Mac・Linux では、Orca の一覧に本当の場所で出ることがある。どちらでも同じとみなす。
    const real = await realpath(folder).catch(() => folder)
    const projects = async () => ((await orca.host.call('project.list'))?.projects ?? []).filter((p) => p?.kind === 'folder' && local(p.hostId) && (sameFolder(p.path, folder) || sameFolder(p.path, real)))
    let project = (await projects())[0]
    if (!project) {
      const r = JSON.parse(await runners.run(exe(), folderAddArgs(folder)))
      if (r?.ok === false) throw new Error(String(r?.error?.message ?? r?.error?.code ?? 'repo add failed'))
      orca.log(`大きい画面のフォルダを Orca に足した：${folder}`)
      project = (await projects())[0]
    }
    if (!project) throw new Error('大きい画面のフォルダが Orca の一覧に出てこない')
    if (!project.hidden && orca.host.has('project.setHidden')) {
      await orca.host.call('project.setHidden', { projectId: project.id, hidden: true }).catch((e) => orca.log('大きい画面のフォルダを隠せない：' + reason(e)))
    }
    const ws = ((await orca.host.call('workspace.list'))?.workspaces ?? []).find((w) => w?.projectId === project!.id && local(w.hostId))
    if (!ws) throw new Error('大きい画面のフォルダの作業場がない')
    screenPlace = { folder, workspace: ws.id }
    return screenPlace
  }
  const openScreen = async (change: unknown) => {
    const n = go({ ...((change && typeof change === 'object' ? change : {}) as object), talking: null })
    try {
      const p = await placeScreen()
      await orca.host.call('workspace.open', { workspaceId: p.workspace })
      await orca.host.call('editor.open', { workspaceId: p.workspace, path: SCREEN_FILE })
      return { opened: true, nav: n }
    } catch (e) {
      screenPlace = null
      orca.log('大きい画面を開けない：' + reason(e))
      return { opened: false, reason: reason(e), nav: n }
    }
  }

  orca.panels.handle('rpg.party', (input) => {
    useOrcaLang((input as { locale?: unknown } | undefined)?.locale)
    return party()
  })
  orca.panels.handle('rpg.nav', async (input) => (input && typeof input === 'object' && Object.keys(input).length ? go(input) : nav))
  orca.panels.handle('rpg.open', (input) => openScreen(input))
  // 右の棚が今出ているか（src/shelf-seen.js）。出ている・いないが変わったら、大きい画面へ rpg.shelf を送る（上の帯の案内）。
  //   「いる」の知らせを受けるのは右の棚（panel の party）からだけ。大きい画面（editor の screen）からの知らせは数えない。
  const shelfSeen = createShelfSeen({ onChange: (open) => { if (alive) orca.panels.post('rpg.shelf', { open }) } })
  orca.panels.handle('rpg.shelfHere', (input, context) => {
    // Orca は呼んだ画面の種類（surface）と、orca-plugin.json の id（contributionId）を付けてくる。右の棚は panel の party。
    if (context?.panel?.surface !== 'panel' || context.panel.contributionId !== 'party') return { ok: false }
    // id は右の棚の画面が開くたびに作る印。前の画面の「いない」で今の画面を消さないため（src/shelf-seen.js）。
    const said = input as { gone?: unknown; id?: unknown } | undefined
    if (said?.gone === true) shelfSeen.gone(said.id)
    else shelfSeen.beat(said?.id)
    return { ok: true }
  })
  orca.panels.handle('rpg.shelfOpen', () => ({ open: shelfSeen.open }))
  // 「▶ つぎ」：止まりを解き、いちばん古い質問へ（2つの画面で同じ）。
  const advanceNext = async (
    expectedDone?: { key?: unknown; qv?: unknown } | null,
    opts?: { canSend?: () => boolean; asNav?: boolean }
  ) => {
    const asNav = opts?.asNav === true
    const fail = (extra?: Record<string, unknown>) => (asNav ? nav : { ok: false, ...(extra ?? {}) })
    const canProceed = () => (typeof opts?.canSend === 'function' ? opts.canSend() === true : true)
    if (!canProceed()) return fail({ status: 'revoked' })
    const sameDone = (a: { key?: unknown; qv?: unknown } | null | undefined, b: { key?: unknown; qv?: unknown } | null | undefined) =>
      Boolean(a && b) && typeof a?.key === 'string' && typeof a?.qv === 'string' && a.key === b?.key && a.qv === b?.qv
    const targetDone = expectedDone ?? (nav.done ? { key: nav.done.key, qv: nav.done.qv } : null)
    if (expectedDone && !sameDone(nav.done, expectedDone)) return fail({ stale: true })
    if (!targetDone) return fail({ stale: true })
    let view: Awaited<ReturnType<typeof party>>
    try {
      // 再取得中なら完了を待ち、ボット単位の失敗（partial）も含めて全ボットの質問一覧が取れたときだけ進める。
      await desk.settled()
      const d = await desk.view()
      if (d.error || d.partial || d.readAt === null) return fail()
      // PC・スマホとも一覧取得中の nav 書き換えを抑え、照合を通った後にまとめて反映する。
      view = await party(true, asNav ? 'panel' : 'phone')
    } catch {
      // 一覧取得に失敗したら PC・スマホともに旧状態をそのまま保つ。
      return fail()
    }
    // desk.refresh() 等の読み取り失敗が error として返った場合も完了表示を消さず旧状態を保つ。
    if (!view || view.ok === false || Boolean((view as { error?: unknown }).error)) {
      return fail()
    }
    // 待機中にスマホ権限が失効した、または別の完了表示に変わった場合は状態を変えない。
    if (!canProceed()) return fail({ status: 'revoked' })
    if (!sameDone(nav.done, targetDone)) return fail({ stale: true })
    // 完了表示の解除と最新の一覧の公開を同じ同期タイミングで反映し、旧一覧と done: null が混ざらないようにする。
    let nextNav = navOf({ ...nav, done: null, q: null, seq: nav.seq + 1 })
    const synced = syncQ(nextNav, (view as { questions?: unknown }).questions)
    if (synced !== nextNav) nextNav = navOf({ ...synced, seq: nextNav.seq + 1 })
    nav = nextNav
    if (phoneServer.running()) {
      // 完了表示を消すのと最新の一覧を出すのは同じ時に。読んでいる途中の一覧なら作り終えた扱いにしない。
      phoneEpoch++
      publishPhone({ ...phoneView(view), done: null })
    }
    orca.panels.post('rpg.nav', nav)
    return asNav ? nav : { ok: true }
  }
  orca.panels.handle('rpg.next', (input) => {
    const o = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : null
    const expected = o && (o.key !== undefined || o.qv !== undefined) ? { key: o.key, qv: o.qv } : null
    return advanceNext(expected, { asNav: true })
  })
  orca.panels.handle('rpg.prefs', async (input) => {
    if (!input || !Object.keys(input).length) return visiblePrefs(await loadPrefs())
    return changePrefs(input)
  })
  /**
   * 覚え（せっていなど）を変える（PC の画面とスマホの同じ道）。
   * guard があれば、保存する直前にもう一度確かめ、だめなら何も変えずに null。
   */
  const changePrefs = (input: Record<string, unknown>, guard?: () => boolean) =>
    // ON／OFF の覚えは見た目の列（loadPrefs を待つので設定の列には入れない）。
    updateLook(async () => {
      const prev = await loadPrefs()
      if (guard && !guard()) return null
      const next = mergePrefs(prev, input)
      try {
        await orca.storage.set('prefs', next)
      } catch (e) {
        // 保存できなくても、この Orca を閉じるまではその場で覚える。
        orca.log('覚えを保存できない：' + reason(e))
      }
      prefsCache = next
      // 言葉を変えたら状態バーの文も変える。
      if (prev.lang !== next.lang) await tell()
      if (!next.matchFrameColor) frameColorFailed = false
      else if (input.matchFrameColor === true && (!prev.matchFrameColor || frameColorFailed)) await setFrameColor(settings.theme ?? DEFAULT_THEME)
      const result = visiblePrefs(next)
      orca.panels.post('rpg.prefs', result)
      if (prev.workerWait !== next.workerWait) await tell()
      return result
    })
  // 会話ログ：ボットのホームのチャットの最後の数行（読むだけ。動かさない）。
  // スマホに返すぶんは、読めたものだけを時刻つきで覚える（PC の画面が読んだものも、スマホから頼まれて読んだものも同じ所）。
  const phoneLogs = new Map<string, { at: number; result: Record<string, unknown> }>()
  const phoneLogReading = new Map<string, Promise<Record<string, unknown>>>()
  const readLog = async (b: any): Promise<Record<string, unknown>> => {
    if (!b.chat?.id) return { ok: false, reason: 'このなかまのチャットが見つからない' }
    try {
      const r = JSON.parse(await runners.run(exe(), partyArgs('log', b.chat.id)))
      if (!r?.ok) return { ok: false, reason: String(r?.error?.message ?? '読めない').slice(0, 160) }
      const id = String(b.id).toLowerCase()
      return JSON.parse(JSON.stringify({ ok: true, bot: id, ...logLines(r.result) }))
    } catch (e) {
      return { ok: false, reason: reason(e) }
    }
  }
  const keepPhoneLog = (id: string, result: Record<string, unknown>, gen = phoneGen): void => {
    if (result.ok === true && gen === phoneGen && phoneServer.running()) phoneLogs.set(id, { at: Date.now(), result })
  }
  orca.panels.handle('rpg.log', async (input) => {
    const b = botOf((input as { bot?: unknown } | undefined)?.bot)
    if (!b) return { ok: false, reason: 'そのなかまが見つからない' }
    const result = await readLog(b)
    keepPhoneLog(String(b.id).toLowerCase(), result)
    return result
  })
  // スマホから頼まれたときも読む（PC の画面でログを開いていなくてよい。読むだけ）。
  //   少しの間（phoneLogFreshMs）は読み直さない・同じボットを同時に2回読まない。
  //   読めなかった理由は決まった文だけを返す（orca の失敗の文＝PC の中の道などをスマホへ出さない）。
  const phoneLog = async (bot: string): Promise<Record<string, unknown>> => {
    const b = botOf(bot)
    if (!b) return { ok: false, reason: 'そのなかまが見つからない' }
    if (!b.chat?.id) return { ok: false, reason: 'このなかまのチャットが見つからない' }
    const id = String(b.id).toLowerCase()
    const had = phoneLogs.get(id)
    if (had && Date.now() - had.at < seam.phoneLogFreshMs) return had.result
    let job = phoneLogReading.get(id)
    if (!job) {
      const gen = phoneGen
      job = readLog(b)
        .then((r) => {
          keepPhoneLog(id, r, gen)
          return r
        })
        .finally(() => {
          if (phoneLogReading.get(id) === job) phoneLogReading.delete(id)
        })
      phoneLogReading.set(id, job)
    }
    const r = await job
    if (r.ok === true) return r
    // 今は読めない：前に読めたものがあればそれを返す。無ければ「読めない」だけ。
    return had?.result ?? { ok: false, reason: '読めない' }
  }
  // 話しかける：本物の Orca のチャットへ画面を切り替える（チャットの中身は変えない）。右の棚には「話し中」を出す。
  orca.panels.handle('rpg.talk', async (input) => {
    const b = botOf((input as { bot?: unknown } | undefined)?.bot)
    if (!b) return { opened: false, reason: 'そのなかまが見つからない' }
    const id = String(b.id).toLowerCase()
    const chat = b.chat?.id ? String(b.chat.id) : ''
    try {
      // まず Orca の作業場として開く（Regia と同じ：agent list のチャットの行の作業場）。
      const r = JSON.parse(await runners.run(exe(), partyArgs('agents')))
      const rows: any[] = Array.isArray(r?.result?.agents) ? r.result.agents : []
      const want = chat.replace(/^chat:/, '').replace(/^orca_session_id:/, '')
      // 名前で探すのは、同じ名前のボットがほかにいないときだけ（いれば別のボットのチャットを開いてしまう）。
      const byName = !sameNameBots(b)
      const row = rows.find((x) => x?.kind === 'chat' && want && String(x?.orcaSessionId) === want && String(x?.worktreeId ?? '').startsWith('folder:'))
        ?? (byName ? rows.find((x) => x?.kind === 'chat' && x?.workspace === b.name && String(x?.worktreeId ?? '').startsWith('folder:')) : undefined)
      // 前に出せたか：ok で、focused が false でない（ほかの切り替えに負けていない）。
      const front = async (c: string): Promise<boolean> => {
        const o = JSON.parse(await runners.run(exe(), chatOpenArgs(c, String(b.id))))
        return Boolean(o?.ok) && o?.result?.focused !== false
      }
      if (row) {
        await orca.host.call('workspace.open', { workspaceId: String(row.worktreeId) })
        // workspace.open は作業場を出すだけで、その中のチャットのタブは選ばない（前に選んでいたタブのまま）。
        // だからチャットのタブも前に出す。覚えている id が無ければ、見つけた行のチャット。
        const c = chat || (row.orcaSessionId ? `chat:${String(row.orcaSessionId)}` : '')
        if (c && (await front(c))) {
          go({ talking: id, bot: id })
          return { opened: true, how: 'workspace' }
        }
        return { opened: false, reason: 'このなかまのチャットを Orca で開けなかった' }
      }
      if (chat) {
        if (await front(chat)) {
          go({ talking: id, bot: id })
          return { opened: true, how: 'chat-tab' }
        }
      }
      return { opened: false, reason: 'このなかまのチャットを Orca で開けなかった' }
    } catch (e) {
      return { opened: false, reason: reason(e) }
    }
  })
  // ボットなしの作業員の端末タブを開く（見るだけ。プラグインから許可を出すボタンは作らない）。
  orca.panels.handle('rpg.openWorker', async (input) => {
    const req = (input && typeof input === 'object' ? input : {}) as { terminal?: unknown; worktreeId?: unknown }
    const terminal = typeof req.terminal === 'string' ? req.terminal : ''
    const worktreeId = typeof req.worktreeId === 'string' ? req.worktreeId : ''
    // 端末指定があるときは端末ハンドルだけで照合する（同じ作業机の別人の端末は開かない）。
    // 端末指定がない駒は作業机を開く。同じ机の別の作業員の端末には切り替えない。
    let target = workerTarget(lastZu, { terminal, worktreeId })
    // 読み終わる前は、画面に出しているキャッシュの端末で開く。
    if (!target && !lastZu) {
      target = workerTarget(shownWorkers, { terminal, worktreeId })
      if (!target) {
        const cached = await loadCache()
        if (cached) target = workerTarget(fromCache(cached), { terminal, worktreeId })
      }
    }
    if (!target) return { opened: false, reason: 'その作業員が見つからない' }
    try {
      if (target.terminal) {
        const o = JSON.parse(await runners.run(exe(), terminalSwitchArgs(target.terminal)))
        if (o?.ok) return { opened: true, how: 'terminal' }
      }
      if (target.worktreeId) {
        await orca.host.call('workspace.open', { workspaceId: String(target.worktreeId) })
        return { opened: true, how: 'workspace' }
      }
      return { opened: false, reason: 'その作業員の端末を Orca で開けなかった' }
    } catch (e) {
      return { opened: false, reason: reason(e) }
    }
  })
  // ボットのアイコン：Orca のボットの家（~/.orca/bots/<家>/avatar.png）を読むだけ。プラグインには入れない。
  // 読めたら覚える。読めなかったら iconRetryMs の間だけ「無い」と答え、そのあとはもう一度読む
  //   （あとからアイコンを置いたボットも、Orca を開き直さずに出る）。同じボットを同時に2回読まない。スマホからも同じ読み方。
  const iconOf = async (bot: unknown): Promise<{ url: string | null }> => {
    const b = botOf(bot)
    if (!b) return { url: null }
    const id = String(b.id).toLowerCase()
    const hit = icons.get(id)
    if (hit) return { url: hit }
    const missed = iconMissAt.get(id)
    if (missed !== undefined && Date.now() - missed < seam.iconRetryMs) return { url: null }
    let job = iconReading.get(id)
    if (!job) {
      job = (async () => {
        let url: string | null = null
        for (const p of iconPaths(b.home, seam.homeDir())) {
          try {
            url = pngDataUrl(await seam.readIcon(p))
          } catch {
            url = null
          }
          if (url) break
        }
        if (url) {
          icons.set(id, url)
          iconMissAt.delete(id)
        } else iconMissAt.set(id, Date.now())
        return url
      })().finally(() => {
        if (iconReading.get(id) === job) iconReading.delete(id)
      })
      iconReading.set(id, job)
    }
    return { url: await job }
  }
  orca.panels.handle('rpg.icon', async (input) => iconOf((input as { bot?: unknown } | undefined)?.bot))

  // スマホ用の PC 内限定（127.0.0.1）サーバー。最初はオフ。
  //   見るほかに、入口の守り（鍵・ペアリング・許可ホスト・Funnel・同じオリジン）を通った答え・「つぎ」・せっていなどの変更を受ける。
  //   書く操作（答え・つぎ・せっていなどの /api/act）は、オンのときだけ受ける（isEnabled）。「スマホで見る」を変える道は無い。
  const updatePhone = serial()
  const savePhoneSessions = serial()
  let phoneSessionsNext: { list: unknown[] } | null = null
  let phoneCfg = phoneConfigOf(null)
  let phoneToken = ''
  let phoneError: string | null = null
  let phoneLoaded = false
  let phoneRev = 0
  let phoneRoute: { state: string; host: string; httpsPort: number; command: string; [k: string]: unknown } | null = null
  // まだ一度も作っていない印（中身を作ったら別のものに置きかわる）。
  const PHONE_EMPTY: Record<string, unknown> = Object.freeze({ ok: true, pending: true, bots: [], questions: [] })
  let phoneParty: Record<string, unknown> = PHONE_EMPTY
  let phoneBuiltAt = 0
  const phoneView = ({ bots, soloWorkers, prefs, error, recordError, nav: _nav, ...view }: Awaited<ReturnType<typeof party>>) => ({
    ...view,
    done: nav.done,
    bots: bots.map(({ chat, workers, ...b }: any) => ({ ...b, workers: workers.map(stripWorkerLinks) })),
    soloWorkers: soloWorkers.map(stripWorkerLinks),
    // せっていを見る・変えるのに要るものも渡す（あなたの名前・答えの送り先も。
    //   鍵・k=・URL・QR・ペアリングコードは渡さない）。
    prefs: {
      matchFrameColor: prefs.matchFrameColor === true, frameColorFailed: prefs.frameColorFailed === true,
      shelf: prefs.shelf, askTalk: prefs.askTalk, mpMax: prefs.mpMax,
      plainFont: prefs.plainFont, smallArt: prefs.smallArt, youLook: prefs.youLook,
      workerAlign: prefs.workerAlign, workerWait: prefs.workerWait, mapForm: prefs.mapForm, lang: prefs.lang,
      quickSend: prefs.quickSend === true, onlyWaiting: prefs.onlyWaiting === true, mapOrder: prefs.mapOrder,
      youName: prefs.youName, sendTo: prefs.sendTo
    },
    error: error ? 'Orca を読めない' : null,
    recordError: recordError ? '送った記録を読めない' : null
  })
  const stripWorkerLinks = ({ terminal, worktreeId, ...display }: any) => display
  // スマホの画面が来たとき。しばらく見ていなかった（見回りで作り直していない）なら、その場で1回だけ作る
  //   （同時に来ても作るのは1回）。見ている間は見回りで作り直した形をそのまま返す（来るたびに作らない）。
  // 最後に頼まれた時刻（lastPhoneAt）と、作り終えた時刻（phoneBuiltAt）を分けて持つ。
  //   作っている途中の約束（phoneBuilding）は、見回りとスマホからの頼みで分け合う。
  let phoneBuilding: Promise<void> | null = null
  //   again（読み終わりの知らせ・答えを送ったあと）は、作っている途中なら、それが終わったあとにもう一度作る（新しい中身で）。
  let phoneAgain = false
  // スマホの形を出した世代。「つぎ」・送った印など、作り直しの外から出したら進める。
  //   作り直しは始めたときの世代を覚え、出す前に世代が進んでいれば出さずにもう一度作る（古い一覧で上書きしない）。
  let phoneEpoch = 0
  // スマホ表示を止めた・起動し直したときの世代。前の世代の作り直しは、終わっても何も出さず、もう一度も作らない。
  let phoneGen = 0
  const resetPhoneBuild = (): void => {
    phoneGen++
    phoneEpoch++
    phoneBuilding = null
    phoneAgain = false
    phoneBuiltAt = 0
    phoneParty = PHONE_EMPTY
  }
  const publishPhone = (view: Record<string, unknown>, epoch = phoneEpoch): boolean => {
    if (epoch !== phoneEpoch) return false
    phoneParty = view
    // 読んでいる途中（pending）の形は「作り終えた」にしない（次の頼み・見回りでもう一度作る）。
    phoneBuiltAt = view.pending === true ? 0 : Date.now()
    return true
  }
  const rebuildPhone = (again = false): Promise<void> => {
    if (phoneBuilding) {
      if (again) phoneAgain = true
      return phoneBuilding
    }
    const gen = phoneGen
    const job: Promise<void> = (async () => {
      do {
        phoneAgain = false
        try {
          const epoch = phoneEpoch
          const view = phoneView(await party(true, 'phone'))
          if (gen !== phoneGen) return
          if (phoneServer.running() && !publishPhone(view, epoch)) phoneAgain = true
        } catch {
          orca.log('スマホ表示データの更新に失敗')
        }
      } while (gen === phoneGen && phoneAgain && alive && phoneServer.running())
    })().finally(() => {
      if (phoneBuilding === job) phoneBuilding = null
    })
    phoneBuilding = job
    return job
  }
  /** 作り終えてから見回り2回分（少なくとも2秒）より新しければ、作り直さずに返す。 */
  const phoneFresh = (): boolean => phoneParty !== PHONE_EMPTY && phoneBuiltAt > 0 && Date.now() - phoneBuiltAt < Math.max(2 * seam.pollMs, 2000)
  const phoneSnapshot = async (): Promise<Record<string, unknown>> => {
    wake()
    lastPhoneAt = Date.now()
    // 作っている途中なら、それが終わるのを待つ（古い形を「新しい」として返さない）。古ければ作る。
    if (phoneBuilding) await phoneBuilding
    else if (!phoneFresh()) await rebuildPhone()
    return { ...phoneParty, done: phoneParty.done ?? null }
  }
  const phoneAnswer = async (raw: unknown, opts?: { canSend?: () => boolean }) => {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    // スマホからの入力は key・v・qv・送り先（to）と回答（o または text）だけに絞る（PC の答えと同じ形）。
    const clean: Record<string, unknown> = {
      key: typeof o.key === 'string' ? o.key : '',
      v: typeof o.v === 'string' ? o.v : '',
      qv: typeof o.qv === 'string' ? o.qv : ''
    }
    if (typeof o.text === 'string') clean.text = o.text
    else if (o.o !== undefined) clean.o = o.o
    // 答えの送り先は PC と同じ：画面に出ていた送り先（ボタンの data-to）をそのまま渡す。
    //   一覧にいないボットなら、裏方（desk.answer）が何も送らずに断る。
    if (typeof o.to === 'string' && o.to) clean.to = o.to
    // 質問が見つからない・送り先が一覧にいないときも、裏方（desk.answer）が何も送らずに断る（PC の答えと同じ守り）。
    const r = await submitAnswer(clean, opts) as { status?: unknown; state?: unknown } | null
    const status = typeof r?.status === 'string' ? r.status : 'error'
    // 送ったあとの作り直しも同じ1本を使う（作っている途中なら、終わったあとに送ったあとの中身でもう一度）。
    if (status === 'sent' && phoneServer.running()) await rebuildPhone(true)
    // 「もう送ってある」（already）のときは、記録の様子（sent・maybe・sending）も返す。
    //   スマホは、届いたと確かめてある sent のときだけ「もう送ってあります」と言い切る。
    const state = status === 'already' && (r?.state === 'sent' || r?.state === 'maybe' || r?.state === 'sending') ? { state: r.state } : {}
    return { ok: status === 'sent', status, ...state }
  }
  const phoneNext = async (raw: unknown, opts?: { canSend?: () => boolean }) => {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    return advanceNext({ key: o.key, qv: o.qv }, opts)
  }
  // スマホから変えてよい覚え（PC の せってい・きめること・地図と同じ項目。あなたの名前・答えの送り先も）。
  //   右の列をたたむ（column）は PC の大きい画面だけの形。
  const PHONE_PREF_KEYS = Object.freeze(['shelf', 'askTalk', 'plainFont', 'matchFrameColor', 'onlyWaiting', 'mpMax', 'quickSend', 'mapForm', 'mapOrder', 'workerAlign', 'workerWait', 'smallArt', 'youName', 'youLook', 'lang', 'job', 'sendTo'])
  /** スマホからの書く操作（op は phone.js の PHONE_ACT_OPS で絞ってある）。保存する直前に canSend をもう一度見る。 */
  const phoneAct = async (raw: unknown, opts?: { canSend?: () => boolean }) => {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const guard = () => typeof opts?.canSend !== 'function' || opts.canSend()
    if (!guard()) return { ok: false, status: 'revoked' }
    let done = false
    if (o.op === 'prefs') {
      const change = o.change && typeof o.change === 'object' && !Array.isArray(o.change) ? (o.change as Record<string, unknown>) : null
      const keys = change ? Object.keys(change) : []
      if (!change || keys.length === 0 || keys.some((k) => !PHONE_PREF_KEYS.includes(k))) return { ok: false, status: 'refused', error: 'unknown_key' }
      done = (await changePrefs(change, guard)) !== null
    } else if (o.op === 'theme') {
      if (typeof o.theme !== 'string' || themeOf(o.theme) !== o.theme) return { ok: false, status: 'refused', error: 'unknown_theme' }
      done = (await changeTheme(o.theme, guard)) !== null
    } else return { ok: false, status: 'refused', error: 'unknown_op' }
    if (!done) return { ok: false, status: 'revoked' }
    // 変えた覚えでスマホの形を作り直す（次の読み込みで新しい形を返す）。返事に覚えの中身は入れない（名前などを出さない）。
    if (phoneServer.running()) await rebuildPhone(true)
    return { ok: true, status: 'done' }
  }
  let phoneSessionCount = 0
  const phoneServer = createPhoneServer({
    rootDir: ROOT,
    getToken: () => phoneToken,
    // 公開（Funnel）と分かった名前は、許すホストに入っていても通さない（HTTP 側の Funnel の印でも断る）。
    getAllowedHosts: () => phoneRoute?.state === 'funnel' ? phoneCfg.allowedHosts.filter((h) => h !== phoneRoute?.host) : phoneCfg.allowedHosts,
    getParty: () => phoneSnapshot(),
    getLog: (bot: string) => phoneLog(bot),
    getIcon: (bot: string) => iconOf(bot),
    // ホーム画面に追加するときのアイコン（manifest と apple-touch-icon）。
    getIconChoice: () => phoneCfg.icon,
    // オフを保存したら、待ち受けを止める前（鍵を保存している間など）に届いた答えも送らない。
    isEnabled: () => phoneCfg.enabled === true,
    onAnswer: (body: unknown, opts?: { canSend?: () => boolean }) => phoneAnswer(body, opts),
    onNext: (body: unknown, opts?: { canSend?: () => boolean }) => phoneNext(body, opts),
    onAct: (body: unknown, opts?: { canSend?: () => boolean }) => phoneAct(body, opts),
    // ペアリングコードで入った機器のセッションを覚える（番号のハッシュと期限だけ。番号そのもの・鍵は保存しない）。
    //   Orca を開き直しても、ホーム画面のアプリがそのまま入れるようにする。保存できなくても動きは止めない。
    // 保存は1本の列（savePhoneSessions）に並べる。前の保存が終わってから次を書くので、古い一覧があとから上書きしない。
    //   並んでいる間にもっと新しい一覧が来たら、古いほうは書かずに飛ばす。
    // コードで新しい機器が入った（why＝'open'）・数が増えたら、PC の画面へ知らせる（使われたコードを消す合図）。
    //   知らせには今の数（sessionCount）と pairUsed を入れる。数が減っただけ（期限切れ・延長）では知らせない（出している QR を隠さない）。
    onSessions: (list: unknown[], why?: string) => {
      const next = Array.isArray(list) ? list.length : 0
      const joined = why === 'open' || next > phoneSessionCount
      phoneSessionCount = next
      if (joined) {
        phoneRev++
        orca.panels.post('rpg.phone', { ...phoneStatus(false), ...(why === 'open' ? { pairUsed: true } : {}) })
      }
      const mine = { list }
      phoneSessionsNext = mine
      void savePhoneSessions(async () => {
        if (phoneSessionsNext !== mine) return
        await orca.storage.set('phoneSessions', list)
        closeStore()
      }).catch(() => orca.log('スマホのセッションを保存できない'))
    },
    log: (s: string) => orca.log(s)
  })
  /** Mac・Linux：鍵とセッションが入る保存場所を、本人だけが読めるようにする（失敗しても続ける。テストの道具の中では触らない）。 */
  //   まだフォルダが無いなどで閉じられなかったら、次の見回りから3回までやり直す。
  const storeKeeper = privateKeeper(() => {
    const dir = ownPluginDir(fileURLToPath(import.meta.url))
    const file = firstExisting(pluginDataFiles(dir, 'storage.json', process.platform, process.env, seam.homeDir()), seam.exists ?? existsSync)
    return keepPrivate(file, dir)
  })
  const closeStore = (): void => {
    if (!process.env.ORCA_PLUGIN_TEST_ROOT && process.platform !== 'win32') void storeKeeper.now()
  }
  // 実際に入っているホーム画面のアイコン（画面は、この中からだけ選ばせる）。
  const phoneIcons = phoneIconsIn(ROOT)
  const phoneStatus = (reveal = false): Record<string, unknown> => {
    const addr = phoneServer.address()
    const actualPort = addr?.port ?? phoneCfg.port
    const base: Record<string, unknown> = {
      enabled: phoneCfg.enabled,
      running: phoneServer.running(),
      listenHost: addr?.host ?? '127.0.0.1',
      port: actualPort,
      allowedHosts: phoneCfg.allowedHosts,
      icon: phoneCfg.icon,
      icons: phoneIcons,
      hasToken: Boolean(phoneToken),
      error: phoneError,
      // 変わった回数（画面が古い知らせで新しい表示を消さないため）と、Tailscale を探した結果（鍵は含めない）。
      rev: phoneRev,
      // つながっている機器の数は、いま生きているセッションを数え直した値（期限切れを引いた数）。
      //   コード発行の返事にも入る（phoneDone）ので、PC の画面は「出したときの数」と知らせの数を比べられる。
      sessionCount: (phoneSessionCount = phoneServer.sessionCount()),
      route: phoneRoute
    }
    // 公開（Funnel）と分かったら、鍵つき URL は1つも返さない。
    if (reveal && phoneCfg.enabled && addr && phoneToken && phoneRoute?.state !== 'funnel') {
      const urls = phoneUrl(phoneCfg, phoneToken, actualPort)
      if (!phoneRoute || phoneRoute.state === 'ok') {
        const from = !urls.remoteUrl ? '' : phoneCfg.allowedHosts[0] === phoneCfg.autoHost ? 'tailscale' : 'manual'
        return { ...base, localUrl: urls.localUrl, remoteUrl: urls.remoteUrl, urlFrom: from }
      }
      // Tailscale で見つからなくても、手で入れたホスト（別の非公開の通り道）があれば、その URL を出す。
      //   自動で入れた Tailscale の名前と、今 Tailscale が答えた名前は「手で入れた」に数えない。
      const manual = phoneCfg.allowedHosts.find((h) => h !== phoneCfg.autoHost && h !== phoneRoute?.host) ?? ''
      const manualUrl = manual ? phoneUrl({ ...phoneCfg, allowedHosts: [manual], remotePort: manual === phoneCfg.allowedHosts[0] ? phoneCfg.remotePort : 443 }, phoneToken, actualPort).remoteUrl : ''
      return { ...base, localUrl: urls.localUrl, remoteUrl: manualUrl, urlFrom: manualUrl ? 'manual' : '' }
    }
    return base
  }
  // 保存してある設定・鍵・セッションを全部読めたときだけ「読めた」にする（true を返す）。
  //   1つでも読めなければ何も変えずに false（phoneLoaded を立てない）。読めていないのに先へ進むと、
  //   「鍵が無い」とみなして新しい鍵を保存し、前の鍵・前に入れた機器が全部使えなくなる。設定も最初の値で上書きしてしまう。
  let phoneLoadWarned = false
  const loadPhone = async (): Promise<boolean> => {
    if (phoneLoaded) return true
    let saved: unknown
    let tok: unknown
    let sessions: unknown
    try {
      saved = await orca.storage.get('phone')
      tok = await orca.storage.get('phoneToken')
      sessions = await orca.storage.get('phoneSessions')
    } catch {
      if (!phoneLoadWarned) orca.log('スマホ設定を読み込めない（あとでもう一度読む。鍵と設定は書きかえない）')
      phoneLoadWarned = true
      return false
    }
    phoneCfg = phoneConfigOf(saved)
    // 前の版で保存した「スマホから答える」（allowAnswer）は、もう使わないので設定から捨てる。
    //   ほかの値は保存してあったまま書き戻す（形を整え直さない）。書けなくても動きは止めない（次に読むときにもう一度）。
    if (saved && typeof saved === 'object' && !Array.isArray(saved) && Object.hasOwn(saved, 'allowAnswer')) {
      const { allowAnswer: _old, ...rest } = saved as Record<string, unknown>
      try {
        await orca.storage.set('phone', rest)
      } catch {
        orca.log('スマホ設定の古い項目を消せない（あとでもう一度）')
      }
    }
    if (typeof tok === 'string' && /^[A-Za-z0-9_-]{32}$/.test(tok)) {
      phoneToken = tok
      closeStore()
    }
    phoneLoaded = true
    phoneLoadWarned = false
    // 保存してあったセッション（ハッシュだけ）を戻す。今の鍵で作ったもの・期限内のものだけが通る。
    try {
      phoneServer.restoreSessions(sessions)
      phoneSessionCount = phoneServer.sessionCount()
    } catch {}
    return true
  }
  /** 読めなかったスマホ設定を、見回りのたびに読み直す（同時には1回だけ）。読めたら、ON だったスマホ表示を始めて画面に知らせる。 */
  let phoneLoadRetrying = false
  const retryPhoneLoad = async (): Promise<void> => {
    if (phoneLoadRetrying || phoneLoaded || !alive) return
    phoneLoadRetrying = true
    try {
      await updatePhone(async () => {
        if (!alive || phoneLoaded || !(await loadPhone())) return
        if (phoneCfg.enabled) await syncPhoneServer()
        phoneRev++
        orca.panels.post('rpg.phone', phoneStatus(false))
      })
    } catch {
      // 読み直しに失敗しても見回りは続ける（次の見回りでもう一度）。
    } finally {
      phoneLoadRetrying = false
    }
  }
  /**
   * ON なのに待ち受けていないとき（スリープから戻ったあと・始めるときに番号がふさがっていたあと）、間を空けて自分で始め直す。
   * 待ち受ける場所・番号・鍵は変えない。OFF のときは何もしない。様子が変わったときだけ画面に知らせる。
   */
  // 見回りも30秒ごとなので、少し短い間（9割）で比べる（読む時間のゆれで1回飛ばすと、60秒になる）。
  let phoneHealAt = 0
  // 同じわけで始められないのが続く間は、ログは最初の1回だけ。
  let phoneFailLogged = ''
  const healPhone = async (): Promise<void> => {
    if (!alive || !phoneLoaded || !phoneCfg.enabled || phoneServer.address() || Date.now() - phoneHealAt < seam.phoneHealMs * 0.9) return
    phoneHealAt = Date.now()
    try {
      await updatePhone(async () => {
        if (!alive || !phoneCfg.enabled || phoneServer.address()) return
        const before = phoneError
        if (phoneServer.running()) await phoneServer.stop()
        await syncPhoneServer()
        if (!phoneServer.running() && phoneError === before) return
        phoneRev++
        orca.panels.post('rpg.phone', phoneStatus(false))
      })
    } catch (e) {
      orca.log('スマホ表示を始め直せない：' + reason(e))
    }
  }
  const syncPhoneServer = async (): Promise<void> => {
    phoneError = null
    if (!phoneCfg.enabled) {
      phoneFailLogged = ''
      await phoneServer.stop()
      phoneLogs.clear()
      resetPhoneBuild()
      lastPhoneAt = 0
      return
    }
    if (!phoneToken) {
      try {
        const key = generatePhoneToken()
        await orca.storage.set('phoneToken', key)
        phoneToken = key
        closeStore()
      } catch {
        phoneError = 'つなぐ鍵を保存できない'
        return
      }
    }
    const wantPort = seam.phonePort !== null ? seam.phonePort : phoneCfg.port
    const cur = phoneServer.address()
    if (cur && cur.port !== wantPort && wantPort !== 0) {
      await phoneServer.stop()
    }
    if (!phoneServer.running()) {
      // 起動し直す前に、前の世代の作り直し・形を捨てる。
      resetPhoneBuild()
      try {
        await phoneServer.start(wantPort)
        phoneFailLogged = ''
        schedule(0)
      } catch (e) {
        phoneError = reason(e)
        if (phoneError !== phoneFailLogged) orca.log('スマホ表示を始められない：' + phoneError)
        phoneFailLogged = phoneError ?? ''
      }
    }
  }
  // 返事には、できたか（ok）をいつも入れる。できなかったときは { ok: false, error } と今の様子（鍵は入れない）。
  const phoneFail = (error: string, reveal = false): Record<string, unknown> => ({ ...phoneStatus(reveal), ok: false, error })
  const phoneDone = (extra: Record<string, unknown> = {}, reveal = false): Record<string, unknown> => {
    const st = phoneStatus(reveal)
    return { ...st, ok: !st.error, ...extra }
  }
  orca.panels.handle('rpg.phone', async (input) =>
    updatePhone(async () => {
      if (!alive) return phoneFail('止まっている')
      // 保存してある設定を読めていないときは、何も変えない・鍵も作らない（次の頼みか見回りでもう一度読む）。
      //   起動のときに読めず、ここで初めて読めたときは、ON だったスマホ表示をここで始める（下の changed）。
      const firstLoad = !phoneLoaded
      if (!(await loadPhone())) return phoneFail('スマホ設定を読み込めない')
      const req = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
      // 「スマホでつなぐ」は、オンにする → Tailscale を読むだけで探す → 鍵つき URL を出す、を1回で。
      const connect = req.connect === true
      // keepUrl は「出している URL をそのまま返す」だけ（Tailscale を探し直さない・許すホストも変えない）。
      const discover = req.reveal === true || connect
      const reveal = discover || req.keepUrl === true
      let changed = firstLoad
      const wantEnabled = connect ? true : typeof req.enabled === 'boolean' ? req.enabled : undefined
      if (typeof wantEnabled === 'boolean' || req.allowedHosts !== undefined || req.port !== undefined || typeof req.icon === 'string') {
        const nextHosts = req.allowedHosts !== undefined ? parseAllowedHosts(req.allowedHosts) : null
        const next = phoneConfigOf({
          ...phoneCfg,
          ...(typeof wantEnabled === 'boolean' ? { enabled: wantEnabled } : {}),
          // 6つのどれでもない名前は phoneConfigOf が最初のアイコンに戻す。
          ...(typeof req.icon === 'string' ? { icon: req.icon } : {}),
          ...(nextHosts ? { allowedHosts: nextHosts } : {}),
          // 手で先頭のホストを変えたら、入口の番号は 443 に戻す（前に見つけた番号は別のホストのもの）。
          ...(nextHosts && nextHosts[0] !== phoneCfg.allowedHosts[0] ? { remotePort: 443 } : {}),
          ...(req.port !== undefined ? { port: req.port } : {})
        })
        try {
          await orca.storage.set('phone', next)
          phoneCfg = next
          changed = true
        } catch {
          return phoneFail('スマホ設定を保存できない', reveal)
        }
      }
      // 鍵の作り直しは、スマホ表示が OFF のときも受ける（止めてから、前の鍵と入れた機器を使えなくできる）。
      if (req.rotate === true) {
        try {
          const key = generatePhoneToken()
          await orca.storage.set('phoneToken', key)
          phoneToken = key
          closeStore()
          // 鍵を作り直したら、ペアリングコードで入った機器のセッションも全部切る（出してあるコードも捨てる）。
          phoneServer.revokeSessions()
          changed = true
        } catch {
          return phoneFail('つなぐ鍵を保存できない', reveal)
        }
      }
      if (changed) await syncPhoneServer()
      if (!phoneCfg.enabled) phoneRoute = null
      // 出すときは Tailscale を読むだけで探し、見つかった名前と番号を「許すホスト」と URL に入れる。
      //   Tailscale の設定を変えるコマンドは走らせない（足りないときは打つ1行を画面に出すだけ）。
      const addr = phoneServer.address()
      if (discover && phoneCfg.enabled && addr) {
        let found: { state: string; host: string; httpsPort: number; command: string; [k: string]: unknown }
        const before = phoneRoute?.state ?? ''
        try {
          found = await discoverPhoneRoute(seam.tailscale, addr.port)
        } catch {
          found = { state: 'error', host: '', httpsPort: 0, command: '' }
        }
        phoneRoute = found
        // 公開になった・戻ったなど、通してよい名前が変わったら、ほかの画面にも知らせる（出ている QR を隠す）。
        if (before !== found.state && (before === 'funnel' || found.state === 'funnel')) changed = true
        // 公開（funnel）や読めない（error）ときは、許すホストも番号も書き換えない。
        if (found.state === 'ok' && (phoneCfg.allowedHosts[0] !== found.host || phoneCfg.remotePort !== found.httpsPort || phoneCfg.autoHost !== found.host)) {
          const next = phoneConfigOf({
            ...phoneCfg,
            allowedHosts: [found.host, ...phoneCfg.allowedHosts.filter((h) => h !== found.host)],
            remotePort: found.httpsPort,
            autoHost: found.host
          })
          try {
            await orca.storage.set('phone', next)
            phoneCfg = next
            changed = true
          } catch {
            return phoneFail('スマホ設定を保存できない')
          }
        }
      }
      if (changed) {
        phoneRev++
        orca.panels.post('rpg.phone', phoneStatus(false))
      }
      // 使い捨てのペアリングコード（8桁・90秒・1回だけ）。頼まれた画面への返事にだけ入れる（知らせ・ログには出さない）。
      //   公開（Funnel）と分かっているとき・止まっているときは出さない。出すたびに前のコードは使えなくなる。
      if (req.pair === true && phoneCfg.enabled && phoneRoute?.state !== 'funnel') {
        const issued = phoneServer.issuePairCode()
        if (issued) return phoneDone({ pairCode: issued.code, pairExpiresAt: issued.expiresAt }, reveal)
      }
      return phoneDone({}, reveal)
    }).catch((e: unknown) => {
      // 思わぬ失敗も、投げずに { ok: false, error } で返す（画面が止まらない。理由の中身はログにだけ出す）。
      orca.log('スマホ設定の頼みに失敗：' + reason(e))
      return phoneFail('スマホ設定を変えられない')
    })
  )

  // 状態バーを押したとき・コマンド：右の棚を出す（プラグインは自分のパネルを直接開けない。Regia と同じ）。
  orca.commands.register('show', async () => {
    const s = state()
    try {
      await orca.host.call('commands.run', { action: 'sidebar.right.toggle' })
    } catch {
      // 動かせない場所（テスト）では何もしない。
    }
    return tl(langNow(), 'あなた待ち {n}。右の棚の「RPGameMenu」から見る。', { n: s.waiting ?? '…' })
  })
  orca.commands.register('screen', async () => {
    const r = await openScreen({ page: 'all' })
    return r.opened ? tl(langNow(), '大きい画面を開いた。') : tl(langNow(), '大きい画面を開けない：{why}', { why: txl(langNow(), (r as { reason?: string }).reason ?? '') })
  })
  // 起こすためだけに受ける（中身は使わない）。
  orca.events.on('workspace.changed', () => undefined)
  orca.settings.onDidChange(() => void readSettings(true))

  let firstTimer: ReturnType<typeof setTimeout> | null = null
  stopAll = async () => {
    alive = false
    if (timer) clearTimeout(timer)
    timer = null
    if (firstTimer) clearTimeout(firstTimer)
    firstTimer = null
    shelfSeen.stop()
    await updatePhone(async () => phoneServer.stop())
    // 並んでいるセッションの保存が終わるのを待つ（止めたあとに書きに行かない）。
    await savePhoneSessions(async () => undefined).catch(() => undefined)
    if (place?.temporary) {
      try {
        rmSync(dirname(place.sentFile), { recursive: true, force: true })
      } catch {
        // 一時フォルダが消せなくても止めることは続ける（%TEMP% の中なので本物には触れない）。
      }
    }
  }
  // はじめて使う人に、大きい画面を開いて見せる（「はじめてか」は activate のいちばん初めに決めた）。
  // 右の棚は開かない（Orca に頼めるのは開け閉めの切り替えだけで、今開いているか・どのタブかが分からないため）。
  if (firstRunNow === 'first') {
    firstTimer = setTimeout(() => {
      firstTimer = null
      if (!alive) return
      void (async () => {
        const r = await openScreen({ page: 'all' }).catch((e) => ({ opened: false, reason: reason(e) }))
        if (!r.opened) {
          orca.log('はじめての大きい画面を開けない：' + String((r as { reason?: unknown }).reason ?? ''))
          return
        }
        if (!alive) return
        try {
          await orca.storage.set(FIRST_RUN_KEY, openedMark())
          orca.log('はじめてなので、大きい画面を開いた。')
        } catch (e) {
          orca.log('はじめての大きい画面は開いたが、開いた印を保存できない：' + reason(e))
        }
      })()
    }, seam.firstRunMs ?? FIRST_RUN_DELAY_MS)
  }
  // 保存した言葉を、最初の状態バーとコマンドの返事より前に読む（パネルを開く前でも、選んだ言葉で出す）。
  // 覚え全部（loadPrefs）は前の版のファイルの引き継ぎを待つことがあるので、ここでは保存の lang だけを読む（起動を止めない）。
  await readSettings(false, true)
  try {
    const saved = (await orca.storage.get('prefs')) as { lang?: unknown } | null
    savedLang = langOf(saved?.lang)
  } catch {
    // 読めなければ OS の言葉のまま（パネルを開いたときに覚え全部を読む）。
  }
  try {
    const saved = langOf(await orca.storage.get('orcaLang'))
    if (!orcaTold) orcaUi = saved
  } catch {
    // 読めなければ OS の言葉のまま。
  }
  await tell()
  await updatePhone(async () => {
    // 読めなかったら始めない（鍵も作らない）。見回りで読み直す。
    if (!(await loadPhone())) return
    if (phoneCfg.enabled) await syncPhoneServer()
  })
  // 最初の読み直しは activate を待たせない。
  schedule(0)
}

/** 裏方が止まるとき、読み直しを止める。 */
export async function deactivate(): Promise<void> {
  await stopAll?.()
  stopAll = null
}
