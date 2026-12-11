// 画面① 全体図：src/zu.js（buildZu）が出す形「ユーザー → キュー → ボット → 作業員 → PR」をそのまま受け取って描く。
// ボットは枠で囲まず、キャラ（GPT 版の絵）が暗い背景に立つ（左にボットのアイコン、下にふち取りの白い名前）。
// 作業員はボットの下に小さなロボット（使われていない作業員は棺桶）。
// 線の引き方は Regia（MIT, cryptosecco）の panel/viste.js の diagramma・disegno・panoramica を手本にしたリメイク：
//   ユーザー待ち＝琥珀色で動く線／今動いている＝動く線／済み・静か＝うすい線／手紙のやりとり＝点線。
// 文字（ボットの名前・題）はすべて textContent で入れる。innerHTML は使わない。よそへの通信もしない。

import { t } from './i18n/core.js'

const SVG = 'http://www.w3.org/2000/svg'

/**
 * キャラの絵の名前。どの職業にもある4枚：idle 待機・work 作業中・wait ユーザー待ち・rest 休憩。
 * はじめの4職業の表には、さらに think 考え中・success 成功・fail 失敗・letter 手紙 の名前もある（POSES。今の画面では使わない。絵は配る形には入れていない）。
 */
export const BASIC_POSES = Object.freeze(['idle', 'work', 'wait', 'rest'])
export const POSES = Object.freeze([...BASIC_POSES, 'think', 'success', 'fail', 'letter'])
/**
 * 職業キャラの一そろい（public/sprites/<file>-<絵の名前>.png。76×76）。
 * 職業の表はここ1か所だけ。職業が増えたら、ここに1行足して絵を public/sprites/ に置けば、
 * 選びメニュー・保存のすべてに出る。file は保存にも使う決まった呼び名（英字）。
 * auto：「おまかせ」で名前から割り当てる職業（はじめの4職業だけ。新しい職業はボットごとに選んだときだけ）。
 * poses：その職業にある絵。ない絵の状態は待機（idle）で出す。
 */
const job = (name, file, poses, auto = false) => Object.freeze({ name, file, poses, auto })
export const JOBS = Object.freeze([
  job('勇者', 'yusha', POSES, true),
  job('僧侶', 'soryo', POSES, true),
  job('魔法使い', 'mahotsukai', POSES, true),
  job('エルフ', 'elf', POSES, true),
  job('騎士', 'knight', BASIC_POSES),
  job('戦士', 'warrior', BASIC_POSES),
  job('盗賊', 'thief', BASIC_POSES),
  job('賢者', 'sage', BASIC_POSES),
  job('吟遊詩人', 'bard', BASIC_POSES),
  job('錬金術師', 'alchemist', BASIC_POSES),
  job('商人', 'merchant', BASIC_POSES),
  job('鍛冶屋', 'blacksmith', BASIC_POSES),
  job('召喚士', 'summoner', BASIC_POSES),
  job('踊り子', 'dancer', BASIC_POSES),
  job('忍者', 'ninja', BASIC_POSES),
  job('王様', 'king', BASIC_POSES),
  // GPT のドット版の新しい12職業（絵は4枚）
  job('魔剣士', 'magicsword', BASIC_POSES),
  job('弓使い', 'archer', BASIC_POSES),
  job('ドラゴンナイト', 'dragonknight', BASIC_POSES),
  job('竜騎士', 'dragoon', BASIC_POSES),
  job('黒魔術師', 'blackmage', BASIC_POSES),
  job('白魔術師', 'whitemage', BASIC_POSES),
  job('時魔道士', 'timemage', BASIC_POSES),
  job('ダークナイト', 'darkknight', BASIC_POSES),
  job('侍', 'samurai', BASIC_POSES),
  job('バーサーカー', 'berserker', BASIC_POSES),
  job('ネクロマンサー', 'necromancer', BASIC_POSES),
  job('学者', 'scholar', BASIC_POSES),
  job('ゴーレム', 'golem', BASIC_POSES),
  job('デビルガール', 'demongirl', BASIC_POSES),
  job('ウェアウルフ', 'werewolf', BASIC_POSES),
  job('ペインター', 'painter', BASIC_POSES),
  job('オーケストリスト', 'orchestrist', BASIC_POSES)
])
/**
 * 大きい立ち絵がある職業（public/art/<file>.png、384×384 の透明 PNG）。
 * 大きく見せる所（大きい画面のステータス・職業を選ぶ画面）だけで使う。
 * 小さい所（右の棚・地図・行・なかまの小窓・ミニカード）は今のドット絵のまま。
 * 大きい絵は1枚（状態で絵は替わらない）。状態はオーラ・動き・札（❗・Zzz）で見せる。
 * ここにない職業（増えたばかりの職業）は、今のドット絵を大きく出す。
 */
export const ART_JOBS = Object.freeze([
  'yusha', 'soryo', 'mahotsukai', 'elf', 'knight', 'warrior', 'thief', 'sage', 'bard', 'alchemist',
  'merchant', 'blacksmith', 'summoner', 'dancer', 'ninja', 'king', 'magicsword', 'archer', 'dragonknight', 'dragoon',
  'blackmage', 'whitemage', 'timemage', 'darkknight', 'samurai', 'berserker', 'necromancer', 'scholar', 'golem', 'demongirl'
])
/** 職業 → 大きい絵の名前（public/art/ の下。ないなら null）。 */
export const artFile = (job, have = ART_JOBS) => (job && have.includes(job.file) ? `${job.file}.png` : null)

/** 「おまかせ」で散らす職業（JOBS の auto のもの）。 */
export const AUTO_JOBS = Object.freeze(JOBS.filter((j) => j.auto))
/**
 * ボットの状態 → キャラの絵（状態と絵をつなぐのはこの表1か所だけ）。
 * 考え中（think）・成功（success）・失敗（fail）・手紙（letter）は、つなぐ状態ができたらここに1行足す
 * （その絵がない職業は、自動で待機の絵になる）。知らない状態は待機。
 */
export const BOT_POSE = Object.freeze({ listening: 'idle', working: 'work', waiting: 'wait', paused: 'rest' })
// 表は自分の行だけ見る（'constructor' などの名前で、もとからある関数を拾わない）
export const poseOf = (state) => (typeof state === 'string' && Object.hasOwn(BOT_POSE, state) ? BOT_POSE[state] : 'idle')
/** 職業と状態 → 出す絵（その職業にない絵なら待機）。 */
export const charaPose = (job, state) => {
  const pose = poseOf(state)
  return job.poses.includes(pose) ? pose : 'idle'
}
// 見本の絵だけの職業は、絵のないPCでも職業名を保ち、同梱の似た役のドット絵を使う。
const BUNDLED_SPRITE = new Map([['werewolf', 'warrior'], ['painter', 'alchemist'], ['orchestrist', 'bard']])
/** 職業と状態 → 同梱のキャラの絵の名前（例 yusha-wait.png）。 */
export function charaFile(job, state) {
  const bundled = findJob(BUNDLED_SPRITE.get(job.file)) ?? job
  return `${bundled.file}-${charaPose(bundled, state)}.png`
}

/**
 * 作業員の状態 → ロボットの絵（null は棺桶＝使われていない作業員）。
 * ロボットの絵は work 作業中・wait ユーザー待ち・done 済み・fail しくじり。
 */
export const WORKER_POSE = Object.freeze({ working: 'work', waiting: 'wait', done: 'done', error: 'fail', idle: null })
/** 作業員の種類 → ロボットの色（分からなければオレンジ）。 */
export const ROBOT_COLOR = Object.freeze({ claude: 'orange', codex: 'green', antigravity: 'blue' })
export const robotColor = (kind) => ROBOT_COLOR[str(kind).trim().toLowerCase()] ?? 'orange'
/**
 * 作業員1人の絵の名前。静か（使われていない）と知らない状態は棺桶。
 * 種類は w.kind（Orca の agentType）を見る。読み取り（src/zu.js）がまだ kind を出さないときはオレンジ。
 */
export function workerFile(w) {
  const s = str(w?.state)
  const pose = Object.hasOwn(WORKER_POSE, s) ? WORKER_POSE[s] : null
  return pose ? `robot-${robotColor(w?.kind ?? w?.agent)}-${pose}.png` : 'coffin.png'
}

// ---------- 状態のオーラと動き（クラスだけで当てる。見た目は public/zu.css） ----------

/** 作業員の名前。名前も机の名前も無ければ、その言葉の「作業員」（同じ机に2人以上いるときは「作業員 2」）。 */
export const workerName = (w, full = false) => (full && str(w?.full)) || str(w?.name) || str(w?.desk) || t('作業員') + (w?.no > 1 ? ` ${w.no}` : '')

/**
 * ボットの状態 → オーラのクラス（キャラの絵の輪郭に沿った光）。作業中＝水色、ユーザー待ち＝オレンジ。
 * ほかの状態（待ち受け・休みなど）はオーラなし。色は全体図の線（水色・オレンジの光る線）とそろえる。
 * 色だけに頼らないよう、「！」の札や状態の文字はそのまま出す。
 */
export const AURA = Object.freeze({ working: 'aura-work', waiting: 'aura-wait' })
/**
 * ボットの状態 → 動きのクラス（新しい絵は使わず、今の絵を CSS で動かす。動きを止める設定では止まる）。
 * 作業中＝小さく上下に揺れる・ユーザー待ち＝ときどき小さく跳ねる・休み＝ゆっくり息をするように少しふくらむ。待ち受けは動かない。
 */
export const MOTION = Object.freeze({ working: 'mo-work', waiting: 'mo-wait', paused: 'mo-rest' })
/** 作業員の状態 → オーラと動き（作業中・ユーザー待ちだけ。済み・しくじり・静か＝棺桶は、光らず動かない）。 */
export const WORKER_AURA = Object.freeze({ working: 'aura-work', waiting: 'aura-wait' })
export const WORKER_MOTION = Object.freeze({ working: 'mo-work', waiting: 'mo-wait' })
const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : null)
/** キャラの絵の部品のクラス（例：'zu-chara aura-work mo-work'）。 */
export const charaClass = (state) => ['zu-chara', own(AURA, str(state)), own(MOTION, str(state))].filter(Boolean).join(' ')
/** ロボットの絵の部品のクラス。棺桶（使われていない作業員）は光らず動かない。 */
export function robotClass(w) {
  if (workerFile(w) === 'coffin.png') return 'zu-robot coffin'
  return ['zu-robot', own(WORKER_AURA, str(w?.state)), own(WORKER_MOTION, str(w?.state))].filter(Boolean).join(' ')
}

const str = (x) => (typeof x === 'string' ? x : x === null || x === undefined ? '' : String(x))
const list = (x) => (Array.isArray(x) ? x : [])

/** 名前から決まる小さな数（FNV-1a）。同じ名前ならいつも同じ。 */
export function nameHash(text) {
  let h = 0x811c9dc5
  for (const ch of str(text)) {
    h ^= ch.codePointAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

/** よくまぜる（murmur3 の仕上げ）。FNV-1a の下の桁は短い名前だとかたよるので、まぜてから上の桁で選ぶ。 */
const mix = (h) => {
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h >>> 0
}
const seedOf = (bot) => str(bot?.name) || str(bot?.id)
/** 職業の名前か呼び名（file）から、表の職業を探す。知らなければ null。 */
export const findJob = (want) => {
  const w = str(want).trim()
  return w ? JOBS.find((j) => j.name === w || j.file === w.toLowerCase()) ?? null : null
}
/** job が一そろいの名前ならその職業、空か知らない名前なら null。 */
const chosenJob = (bot) => findJob(bot?.job)

// ---------- 職業の保存の口（ここ1か所だけ） ----------
// 今は画面側の localStorage（rpgame-menu.jobs に {ボットid: 職業の呼び名}）。
// 保存先を替えるときは、jobStore の中身（read と write）だけを差し替える。
// 全体図の部品（createZu）は loadJobs()／saveJob() しか使わない。

export const JOBS_KEY = 'rpgame-menu.jobs'
/** 前の版の保存の鍵（昔の名前）。中身は新しい鍵へ1回だけ写す。前の鍵は消さない。 */
export const OLD_JOBS_KEY = 'mado.jobs'
/** 新しい鍵がまだなく、前の鍵があれば、前の鍵の中身をそのまま新しい鍵へ写す（新しい鍵ができたあとは二度と写さない）。 */
function carryOldJobs(storage) {
  try {
    if (storage.getItem(JOBS_KEY) !== null) return
    const old = storage.getItem(OLD_JOBS_KEY)
    if (old !== null) storage.setItem(JOBS_KEY, old)
  } catch {}
}
/** ボット id の書き方の揺れ（大文字・小文字・前後の空白）をそろえる。 */
const idKey = (id) => str(id).trim().toLowerCase()

/**
 * 職業の保存の口。storage は localStorage と同じ形（getItem・setItem）。なければ何も覚えない（その場だけ）。
 * loadJobs()：Map（ボット id → 職業の呼び名）。知らない職業や壊れた中身は無視する。
 * saveJob(id, job)：job が表の職業なら覚え、空や「おまかせ」なら忘れる（おまかせに戻る）。
 */
export function jobStore(storage = defaultStorage()) {
  let memo = new Map()
  // 保存に失敗したら（容量いっぱい・保存できないブラウザなど）、そのあとはその場限りの覚え（memo）だけを使う
  // （失敗のあとも storage を読むと、選んだ職業が消えて見える）。
  let usable = Boolean(storage)
  if (usable) carryOldJobs(storage)
  const read = () => {
    if (!usable) return memo
    try {
      const o = JSON.parse(storage.getItem(JOBS_KEY) ?? 'null')
      if (o && typeof o === 'object' && !Array.isArray(o)) return new Map(Object.entries(o).map(([k, v]) => [idKey(k), findJob(v)?.file]).filter(([k, v]) => k && v))
    } catch {}
    return new Map()
  }
  const write = (m) => {
    memo = m
    if (!usable) return
    try {
      storage.setItem(JOBS_KEY, JSON.stringify(Object.fromEntries(m)))
    } catch {
      usable = false
    }
  }
  return {
    loadJobs: () => new Map(read()),
    saveJob(id, job) {
      const k = idKey(id)
      if (!k) return
      const m = read()
      const j = findJob(job)
      if (j) m.set(k, j.file)
      else m.delete(k)
      write(m)
    }
  }
}
function defaultStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}
/** 名前から決まる「好きな職業の順」（同じ名前ならいつも同じ順）。 */
function likes(bot) {
  const h = nameHash(seedOf(bot))
  // 職業ごとに「名前＋職業の番号」をまぜた数をつけ、小さい順に並べる（職業が増えても表に足すだけでよい）。
  const score = AUTO_JOBS.map((j, i) => mix(h ^ Math.imul(i + 1, 0x9e3779b9)))
  return AUTO_JOBS.map((j, i) => i).sort((a, b) => score[a] - score[b] || a - b).map((i) => AUTO_JOBS[i])
}

/** 1体だけの職業：job が一そろいの名前ならそれ、空（か知らない名前）なら名前から決まる一番好きな職業。 */
export function jobFor(bot) {
  return chosenJob(bot) ?? likes(bot)[0]
}

/**
 * 全体図に出るボットみんなの職業（Map：ボット id → 職業）。
 * job が決まっているボットはそれ。おまかせのボットは、名前から決まる好きな順に、
 * 同じ職業が定員（全体の数 ÷ おまかせの職業の数 の切り上げ）に達していない職業を取る。
 * おまかせで選ぶのは AUTO_JOBS（はじめの4職業）だけ。新しい職業は、ボットごとに選んだときだけ出る。
 * 取る順番も名前から決まるので、顔ぶれが同じなら、並びが変わっても毎回同じ職業になる。
 */
export function assignJobs(bots) {
  const all = list(bots).filter((b) => b && typeof b === 'object')
  const cap = Math.max(1, Math.ceil(all.length / AUTO_JOBS.length))
  const used = new Map(JOBS.map((j) => [j, 0]))
  const out = new Map()
  const free = []
  for (const b of all) {
    const j = chosenJob(b)
    if (j) {
      out.set(str(b.id), j)
      used.set(j, used.get(j) + 1)
    } else free.push(b)
  }
  const key = (b) => mix(nameHash(seedOf(b) + '\u0000' + str(b.id)))
  free.sort((a, b) => key(a) - key(b) || (str(a.id) < str(b.id) ? -1 : str(a.id) > str(b.id) ? 1 : 0))
  for (const b of free) {
    const order = likes(b)
    const j = order.find((x) => used.get(x) < cap) ?? order.reduce((m, x) => (used.get(x) < used.get(m) ? x : m))
    out.set(str(b.id), j)
    used.set(j, used.get(j) + 1)
  }
  return out
}

/** アイコンに使ってよい場所：この窓の中（`/` で始まる道）か data:image だけ。よそへは取りに行かない。 */
export function safeIcon(src) {
  const s = str(src).trim()
  if (/^\/(?!\/)[A-Za-z0-9._~\-/%]*$/.test(s) && !s.includes('..')) return s
  if (/^data:image\/(png|gif|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s)) return s
  return ''
}
/** 頭文字の丸に入れる1文字（記号や絵文字は飛ばす）。 */
export function initialOf(name) {
  const m = /[\p{L}\p{N}]/u.exec(str(name))
  return m ? m[0].toUpperCase() : '?'
}

// ---------- 置き場所（数だけ。DOM は使わないのでテストできる） ----------

const ICON = 20
const GAP = 2
/**
 * 職業の選びメニューの形（点）。職業が多いので、ふだんは3列に並べ、「おまかせ」は下に横いっぱい。
 * 1つの欄＝いちばん長い名前（7文字×14 点）＋左の ✓ の場所 16＋右 2＝116。
 * 幅＝欄×列＋間 2×(列−1)＋内側の余白 6×2＋ふち 2×2。
 * 高さ＝ふち 2×2＋内側の余白 6×2＋見出し 16＋行（24）ごとに間 2 つき（public/zu.css の .zu-jobmenu と同じ数）。
 * 全体図の幅に3列が入らないとき（とても細い画面）は2列、2列も入らないとき（全体図 280 など）は1列にする。高さが全体図に入らなければ、
 * 全体図に入る高さにして、メニューの中だけ縦にスクロールする。
 * 中だけスクロールするときは、スクロールバーの場所（MENU_SCROLLBAR）を幅に足す。
 * CSS の .zu-jobmenu.scroll は scrollbar-gutter: stable でその場所をとっておくので、
 * スクロールバーが出ても欄の幅は 116 点より細くならず、長い名前が切れない。
 * 列の数も、スクロールバー込みの幅で入るかどうかで決める。
 */
const MENU_CELL = 130
/** スクロールバーの場所（点）。Windows の Edge・Chrome のふつうのスクロールバーは 15〜17 点。少し多めにとる。 */
export const MENU_SCROLLBAR = 18
const menuWidth = (cols) => MENU_CELL * cols + 2 * (cols - 1) + 12 + 4
export const MENU_COLS = 3
export const menuRows = (n = JOBS.length, cols = MENU_COLS) => Math.ceil(n / cols) + 1
function shapeWith(cols, stageH, n) {
  const full = 4 + 12 + 16 + menuRows(n, cols) * 26
  const h = Math.max(4 + 12 + 16 + 2 * 26, Math.min(full, Number(stageH) - 8 || full))
  const scroll = h < full
  return { cols, w: menuWidth(cols) + (scroll ? MENU_SCROLLBAR : 0), h, scroll }
}
export function menuShape(stageW, stageH, n = JOBS.length) {
  const three = shapeWith(MENU_COLS, stageH, n)
  if (Number(stageW) >= three.w + 8) return three
  // 2列と左右の余白も入らない幅（全体図 280×330 など）は1列にして、右にはみ出さない。
  const two = shapeWith(2, stageH, n)
  return Number(stageW) >= two.w + 8 ? two : shapeWith(1, stageH, n)
}
const ROW = 18
const MAX_WORKERS = 3
/** スマホとみなす横幅（これより細いと、キャラとロボットを少し小さく出す）。 */
const PHONE_W = 600

/**
 * 大きさの決まり（横幅 W から）。キャラの絵の場所 sprite と、作業員のロボットの場所 robot（点）。
 * 絵はドット絵なので、切り分けた大きさのまま（原寸・1倍）で出す。
 * 拡大・縮小すると点がにじんだり、太さがばらついたりするので、PC とスマホで大きさを変えない。
 * 絵の中のキャラ（立ち姿）は高さ 58 点くらい、ロボットは 38 点くらい（キャラの 6〜7 割）。
 */
export const SPRITE_PX = Object.freeze({ chara: 76, robot: 44 })
export function geomFor(width) {
  const phone = Number(width) < PHONE_W
  const sprite = SPRITE_PX.chara
  const robot = SPRITE_PX.robot
  return { phone, sprite, robot, workerRow: robot - 4, figW: ICON + GAP + sprite, nameY: sprite + 2, stateY: sprite + 32, workerY: sprite + 50 }
}
const SPINE = 5
const GRID_LEFT = 12

/** 作業員と PR の行（作業員1人に1行、PR があればその下にもう1行。多すぎる分は「+N」）。 */
function workerRows(workers) {
  const ws = list(workers)
  const shown = ws.slice(0, ws.length > MAX_WORKERS ? MAX_WORKERS - 1 : MAX_WORKERS)
  const rows = []
  for (const w of shown) {
    rows.push({ type: 'worker', w })
    if (w?.pr) rows.push({ type: 'pr', w })
  }
  if (ws.length > shown.length) rows.push({ type: 'more', n: ws.length - shown.length })
  return rows
}
/** 行ごとの高さ：作業員はロボットが入る高さ、PR と「ほか N 人」は小さく。 */
const rowHeight = (row, g) => (row.type === 'worker' ? g.workerRow : ROW)
/** 作業員と PR の行の、上からの位置（ボットの箱の中）。 */
function rowTops(rows, g) {
  let y = g.workerY
  return rows.map((r) => {
    const top = y
    y += rowHeight(r, g)
    return top
  })
}
const cellHeight = (bot, g) => g.workerY + workerRows(bot.workers).reduce((t, r) => t + rowHeight(r, g), 0) + 6
/** 幅 w の場所での、アイコンとキャラの左の位置（2つまとめて真ん中に）と、キャラの真ん中。 */
export function figureIn(w, g = geomFor(Infinity)) {
  const icon = Math.max(0, Math.round((w - g.figW) / 2))
  const sprite = icon + ICON + GAP
  return { icon, sprite, center: sprite + g.sprite / 2 }
}

/** 道の長さ（点の並び）。 */
const lengthOf = (pts) => pts.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0)
const pathOf = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${Math.round(p[0] * 10) / 10} ${Math.round(p[1] * 10) / 10}`).join(' ')

/** キューとボットのあいだの線の種類：ユーザー待ちがあれば琥珀、休みはうすく、ほかは読み取りの線（今動いている／静か）。 */
export function botLine(bot) {
  if (bot.waiting > 0) return 'waiting'
  if (bot.state === 'paused') return 'quiet'
  return ['active', 'quiet', 'done', 'error', 'soon', 'waiting'].includes(bot.line) ? bot.line : 'quiet'
}

/**
 * 全体図の置き場所。width は描く場所の横幅（点）。
 * 返すもの：{ width, height, cols, you, queue, lead?, bots: [{ bot, x, y, w, h, cx }], lines: [{ kind, pts, letters, key }] }
 */
export function layoutZu(zu, width) {
  const W = Math.max(260, Math.floor(Number(width) || 0) || 960)
  const g = geomFor(W)
  const bots = list(zu?.bots)
  const lines = []
  const cx = W / 2
  // 1. ユーザー（上）
  const you = { x: cx - 90, y: 6, w: 180, h: 44 }
  // 2. キュー（キューのボットがいればそのボットのキャラ、いなければ札）
  let lead = null
  let queue = null
  let qBottom
  if (zu?.lead) {
    const w = Math.min(W - 8, 240)
    const f = figureIn(w, g)
    lead = { bot: zu.lead, x: cx - f.center, y: you.y + you.h + 30, w, h: cellHeight(zu.lead, g), cx }
    qBottom = lead.y + lead.h
  } else {
    queue = { x: cx - 120, y: you.y + you.h + 34, w: 240, h: 58 }
    qBottom = queue.y + queue.h
  }
  const qTop = lead ? lead.y : queue.y
  // ユーザーとキューの線：ユーザー待ちのときは、キューからユーザーへ（下から上へ流れる）。
  const youPts = [[cx, you.y + you.h + 2], [cx, qTop - 2]]
  lines.push({ key: 'you', kind: zu?.you?.line || 'quiet', pts: zu?.you?.line === 'waiting' ? youPts.reverse() : youPts, letters: 0 })
  // 3. ボットの並び（列の数は横幅から。スマホで3、PC で6まで）
  const cols = Math.max(2, Math.min(6, Math.floor((W - GRID_LEFT - 4) / (g.figW + 4)), Math.max(2, bots.length)))
  const colW = (W - GRID_LEFT - 4) / cols
  const rowsN = Math.ceil(bots.length / cols)
  const gridTop = qBottom + 40
  const rowGap = 34
  const gridTops = []
  const rowH = []
  for (let r = 0; r < rowsN; r++) {
    rowH.push(Math.max(...bots.slice(r * cols, r * cols + cols).map((b) => cellHeight(b, g))))
    gridTops.push(r ? gridTops[r - 1] + rowH[r - 1] + rowGap : gridTop)
  }
  const placed = bots.map((bot, i) => {
    const r = Math.floor(i / cols)
    const c = i % cols
    const w = Math.min(colW - 4, Math.max(g.figW, 150))
    const x = GRID_LEFT + c * colW + (colW - w) / 2
    const y = gridTops[r]
    return { bot, r, c, x, y, w, h: cellHeight(bot, g), cx: x + figureIn(w, g).center }
  })
  // キューから各ボットへ：1段目はキューの下の通り道から、2段目より下は左の背骨を通って段のすき間の通り道から。
  for (const p of placed) {
    const lane0 = gridTop - 16
    const laneR = p.y - 16
    const pts = p.r === 0
      ? [[cx, qBottom + 2], [cx, lane0], [p.cx, lane0], [p.cx, p.y + 2]]
      : [[cx, qBottom + 2], [cx, lane0], [SPINE, lane0], [SPINE, laneR], [p.cx, laneR], [p.cx, p.y + 2]]
    const kind = botLine(p.bot)
    lines.push({ key: 'bot:' + str(p.bot.id), kind, pts: kind === 'waiting' ? pts.reverse() : pts, letters: Number(p.bot.lettersToday) || 0 })
  }
  // 作業員と PR：キャラの下に小さく。左の細い幹から1人ずつ枝を出す。
  for (const p of [...(lead ? [lead] : []), ...placed]) {
    const rows = workerRows(p.bot.workers)
    const tops = rowTops(rows, g)
    rows.forEach((row, i) => {
      const y = p.y + tops[i] + rowHeight(row, g) / 2
      if (row.type === 'worker') {
        lines.push({ key: `wk:${str(p.bot.id)}:${i}`, kind: str(row.w.line) || 'quiet', pts: [[p.x + 6, p.y + g.workerY - 4], [p.x + 6, y], [p.x + 13, y]], letters: 0 })
      } else if (row.type === 'pr') {
        // PR の枝は、上の作業員のロボットの足元から出す。
        const from = p.y + tops[i] - 3
        lines.push({ key: `pr:${str(p.bot.id)}:${i}`, kind: str(row.w.pr.line) || 'quiet', pts: [[p.x + 22, from], [p.x + 22, y], [p.x + 30, y]], letters: 0 })
      }
    })
  }
  // ボットが0体のときは、キューの下に「ボットがいない」の札の場所（none）をとる。
  const none = placed.length ? null : { x: 0, y: qBottom + 16, w: W, h: 24 }
  const bottom = Math.max(qBottom, ...placed.map((p) => p.y + p.h), none ? none.y + none.h : 0)
  return { width: W, height: Math.ceil(bottom + 16), geom: g, cols, you, queue, lead, bots: placed, none, lines }
}

// ---------- 描く ----------

const MOVING = ['waiting', 'active']
/** Regia の GIRO：光は長さ 118 ごとに1回通る（線が長くても短くても同じ速さ）。 */
const GIRO = 118

const STATE_LABEL = { working: '作業中', waiting: 'あなた待ち', listening: '待ち受け', paused: '休み' }
const WORKER_LABEL = { working: '作業中', waiting: 'あなた待ち', done: '済み', error: 'しくじり', idle: '静か' }

/**
 * 全体図を描く部品。doc は document（テストはまね）、root は描く場所。
 * spriteBase：キャラの絵の置き場所（決まりは /sprites/）。onPick(bot)：ボットを押したとき。
 */
/**
 * 選びメニューの矢印キー：i は今の場所、n はボタンの数（最後が「おまかせ」）。動く先の番号、矢印でなければ null。
 * ←→ は1つずつ（端で反対の端へ）。↓↑ は列（cols、ふだんは3）の上下に動き、いちばん下の「おまかせ」と、いちばん上の段をつなぐ。
 */
export function menuMove(i, key, n, cols = MENU_COLS) {
  const last = n - 1
  if (key === 'ArrowRight') return (i + 1) % n
  if (key === 'ArrowLeft') return (i + n - 1) % n
  if (key === 'ArrowDown') return i === last ? 0 : Math.min(i + cols, last)
  if (key === 'ArrowUp') return i === last ? Math.floor((last - 1) / cols) * cols : i < cols ? last : i - cols
  return null
}

/*
 * spriteFor(job, state)：キャラの絵の場所を決める（せっていの「小さい絵：いま／ためし」）。なければ spriteBase の今の絵。
 * you()：いちばん上の「あなた」の名札の { name, src }（せっていの名前・見た目）。なければ「あなた」で絵なし。
 */
export function createZu({ doc, root, spriteBase = '/sprites/', onPick = () => {}, store = jobStore(), spriteFor = null, you: youOf = null }) {
  let picked = null
  /** いま光っている名前の部品（光らせるのはいつも1つだけ）。 */
  let pickedName = null
  /** 描いているボットみんなの職業（選んだ職業か、おまかせの割り当て）。 */
  let jobs = new Map()
  /** ユーザーが選んだ職業（ボット id → 呼び名）。ないボットはおまかせ。 */
  let saved = new Map()
  /** おまかせにしたときの職業（ボット id → 職業）。メニューの「おまかせ（〇〇）」に出す。 */
  let autoJobs = new Map()
  /** 描いている全体図の横幅と大きさの決まり。 */
  let stageW = 0
  let stageH = 0
  let g = geomFor(Infinity)
  /** いま開いている選びメニュー（いつも1つだけ）。 */
  let menu = null
  let last = null
  let lastWidth
  /** 描き直したあと、どのボットに手元（フォーカス）を戻すか。 */
  const boxes = new Map()

  // 選びメニューの外を押したら閉じる（ボットとメニューには data-zu-keep の印）。
  root.addEventListener('click', (ev) => {
    if (menu && !ev.target?.closest?.('[data-zu-keep]')) closeMenu(false)
  })

  const el = (tag, cls, text) => {
    const e = doc.createElement(tag)
    if (cls) e.className = cls
    if (text !== undefined) e.textContent = String(text)
    return e
  }
  const svgEl = (tag, attrs = {}) => {
    const e = doc.createElementNS(SVG, tag)
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
    return e
  }
  /**
   * 置き場所・大きさ・絵を当てる。画面の CSP（style-src 'self'）は style 属性に書いたものを止めるので、
   * 本物のブラウザでは CSSOM（e.style.cssText）で当てる（CSP はこちらは止めない）。DOM のまね（テスト）は属性に書く。
   */
  const styleOf = (e, css) => {
    if (e.style && typeof e.style === 'object' && 'cssText' in e.style) e.style.cssText = css
    else e.setAttribute('style', css)
    return e
  }
  const at = (e, x, y, w, h) => {
    styleOf(e, `left:${Math.round(x)}px;top:${Math.round(y)}px;width:${Math.round(w)}px${h ? `;height:${Math.round(h)}px` : ''}`)
    return e
  }

  function lineEl(line, n) {
    const moving = MOVING.includes(line.kind)
    const d = pathOf(line.pts)
    const g = svgEl('g', { class: `zu-line k-${line.kind}${moving ? ' moving' : ''}${line.letters ? ' tegami' : ''}`, 'data-role': 'zu-line', 'data-kind': line.kind, 'data-key': line.key })
    g.append(svgEl('path', { class: 'arco', d }))
    if (moving) {
      g.append(svgEl('path', { class: 'dash', d }))
      g.append(svgEl('path', { class: 'luce', d, pathLength: Math.max(1, Math.round((lengthOf(line.pts) * 100) / GIRO)) }))
    }
    // 受け取る側の小さな四角（動きを止めたときも向きが分かる）。
    const [fx, fy] = line.pts[line.pts.length - 1]
    g.append(svgEl('rect', { class: 'capo', x: fx - 2.5, y: fy - 2.5, width: 5, height: 5 }))
    g.setAttribute('data-n', String(n))
    return g
  }

  function plate(cls, role, box, title, sub, subCls = '') {
    const p = at(el('div', `zu-plate ${cls}`), box.x, box.y, box.w, box.h)
    p.setAttribute('data-role', role)
    p.append(el('div', 'zu-plate-name', title))
    if (sub) p.append(el('div', `zu-plate-sub ${subCls}`.trim(), sub))
    return p
  }

  /** 選びメニューを閉じる。focus なら、そのボットに手元を戻す。 */
  function closeMenu(focus) {
    if (!menu) return
    const { el: m, box } = menu
    menu = null
    m.hidden = true
    m.setAttribute('hidden', '')
    // 閉じたメニューは消す（開け閉めをくり返しても、隠れたメニューが溜まらない）。
    m.remove?.()
    box.classList.remove('open')
    box.setAttribute('aria-expanded', 'false')
    if (focus) box.focus?.()
  }

  /** 職業を選んだ：覚えて、すぐ描き直す（job が空なら おまかせ に戻す）。 */
  function choose(id, job) {
    store.saveJob(id, job)
    menu = null
    if (last) render(last, lastWidth)
    boxes.get(idKey(id))?.focus?.()
  }

  /** ボット1体の職業の選びメニュー（表 JOBS の職業をふだんは3列に＋おまかせ）。 */
  function openMenu(b, box, p) {
    closeMenu(false)
    const id = str(b.id)
    const now = saved.get(idKey(id)) ?? ''
    // 形（列の数・幅・高さ）は全体図の大きさから決める（ふだんは3列。menuShape）。
    const shape = menuShape(stageW, stageH)
    const m = el('div', `zu-jobmenu c${shape.cols}${shape.scroll ? ' scroll' : ''}`)
    m.setAttribute('data-role', 'zu-jobmenu')
    m.setAttribute('data-cols', String(shape.cols))
    m.setAttribute('data-scroll', shape.scroll ? 'true' : 'false')
    m.setAttribute('data-zu-keep', '')
    m.setAttribute('data-zu-menu', '')
    m.setAttribute('role', 'menu')
    m.setAttribute('aria-label', `${str(b.name)} の職業`)
    const auto = autoJobs.get(id)
    const items = [...JOBS.map((j) => [j.file, j.name]), ['', auto ? `おまかせ（${auto.name}）` : 'おまかせ']]
    const buttons = items.map(([key, label]) => {
      const btn = el('button', `zu-job${key === now ? ' now' : ''}`, label)
      btn.setAttribute('type', 'button')
      btn.setAttribute('role', 'menuitemradio')
      btn.setAttribute('aria-checked', key === now ? 'true' : 'false')
      btn.setAttribute('data-role', 'zu-job')
      btn.setAttribute('data-job', key)
      btn.addEventListener('click', () => choose(id, key))
      return btn
    })
    m.append(el('div', 'zu-jobmenu-title', '職業'), ...buttons)
    // Esc で閉じる。矢印でも動ける（Tab・Shift+Tab でも順に動く。Enter は押したのと同じ）。
    m.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        ev.preventDefault()
        closeMenu(true)
        return
      }
      const i = buttons.indexOf(ev.target)
      const to = menuMove(i < 0 ? 0 : i, ev.key, buttons.length, shape.cols)
      if (to === null) return
      ev.preventDefault()
      buttons[to].focus?.()
    })
    // 置き場所：キャラの右横に入ればそこ、だめなら左横（アイコンの左）、どちらも入らなければ名前の下。
    // キャラと「！」を隠さず、全体図の横からも下からもはみ出さない（ボットの箱から見た位置）。
    const f = figureIn(p.w, g)
    const right = p.x + f.sprite + g.sprite - 6
    const { w: MW, h: MH } = shape
    const leftSide = p.x + f.icon - MW + 4
    const [mx, my] =
      right + MW <= stageW - 4 ? [right, 4]
        : leftSide >= 4 ? [leftSide, 4]
          : [Math.max(4, Math.min(p.x + f.center - MW / 2, stageW - MW - 4)), g.stateY + 16]
    const top = Math.max(4 - p.y, Math.min(my, stageH - 4 - MH - p.y))
    at(m, mx - p.x, top, MW, MH)
    box.append(m)
    box.classList.add('open')
    box.setAttribute('aria-expanded', 'true')
    menu = { el: m, box, id }
    ;(buttons[items.findIndex(([key]) => key === now)] ?? buttons[0]).focus?.()
  }

  function botEl(p, isLead) {
    const b = p.bot
    const job = jobs.get(str(b.id)) ?? jobFor(b)
    const pose = charaPose(job, b.state)
    const f = figureIn(p.w, g)
    const S = g.sprite
    // 名前と状態はキャラの真下に、真ん中をそろえて置く。
    const half = Math.min(f.center, p.w - f.center)
    const box = at(el('div', `zu-bot s-${str(b.state) || 'listening'}${isLead ? ' lead' : ''}`), p.x, p.y, p.w, p.h)
    box.setAttribute('data-role', 'zu-bot')
    box.setAttribute('data-id', str(b.id))
    box.setAttribute('tabindex', '0')
    box.setAttribute('role', 'button')
    box.setAttribute('aria-haspopup', 'menu')
    box.setAttribute('aria-expanded', 'false')
    box.setAttribute('data-zu-keep', '')
    boxes.set(idKey(b.id), box)
    box.setAttribute('aria-label', `${str(b.name)}：${STATE_LABEL[b.state] ?? ''}${b.waiting ? `、あなた待ち ${b.waiting}` : ''}`)
    // アイコン（Orca のボットのアイコン。読めなければ頭文字の丸）
    const iconSrc = safeIcon(b.icon)
    const icon = el('div', 'zu-icon')
    icon.setAttribute('data-role', 'zu-icon')
    if (iconSrc) {
      const img = el('img')
      img.setAttribute('src', iconSrc)
      img.setAttribute('alt', '')
      icon.append(img)
    } else icon.append(el('span', 'zu-initial', initialOf(b.name)))
    at(icon, f.icon, Math.round(S / 2) - 4, ICON, ICON)
    // 足元の影 → キャラ → 「！」（キャラと別の部品）。絵の足元は下から 4% の高さにそろえてある。
    const shadow = at(el('div', 'zu-shadow'), f.center - S * 0.27, S - 9, S * 0.54, 8)
    const chara = el('div', charaClass(b.state))
    chara.setAttribute('data-role', 'zu-chara')
    chara.setAttribute('data-job', job.name)
    chara.setAttribute('data-pose', pose)
    chara.setAttribute('aria-hidden', 'true')
    const src = (typeof spriteFor === 'function' && spriteFor(job, b.state)) || `${spriteBase}${charaFile(job, b.state)}`
    chara.setAttribute('data-src', src)
    styleOf(chara, `left:${f.sprite}px;top:0;width:${S}px;height:${S}px;background-image:url(${src})`)
    box.append(icon, shadow, chara)
    if (b.waiting > 0) {
      const bang = el('div', 'zu-bang', `！${b.waiting}`)
      bang.setAttribute('data-role', 'zu-bang')
      at(bang, f.center - 22, 0, 44)
      box.append(bang)
    }
    // 休みの「Zzz」も文字で足す（絵には描き込まない）。
    if (b.state === 'paused') {
      const z = el('div', 'zu-zzz', 'Zzz')
      z.setAttribute('data-role', 'zu-zzz')
      z.setAttribute('aria-hidden', 'true')
      at(z, f.sprite + S - 26, Math.round(S * 0.08), 40)
      box.append(z)
    }
    if (b.lettersToday > 0) {
      const t = el('div', 'zu-letters', `✉${b.lettersToday}`)
      t.setAttribute('data-role', 'zu-letters')
      at(t, f.sprite + S - 26, Math.round(S * 0.3), 36)
      box.append(t)
    }
    const name = at(el('div', `zu-name${picked === str(b.id) ? ' pick' : ''}`, str(b.name)), f.center - half, g.nameY, half * 2)
    if (picked === str(b.id)) pickedName = name
    name.setAttribute('data-role', 'zu-name')
    const state = at(el('div', `zu-state s-${str(b.state)}`, `${isLead ? 'キュー係・' : ''}${STATE_LABEL[b.state] ?? str(b.label)}${b.open ? `・開いている ${b.open}` : ''}`), f.center - half, g.stateY, half * 2)
    box.append(name, state)
    // 作業員（ロボットか棺桶、その横に名前と状態の文字）と PR（番号の札）
    const rows = workerRows(b.workers)
    const tops = rowTops(rows, g)
    rows.forEach((row, i) => {
      const y = tops[i]
      if (row.type === 'worker') {
        const w = row.w
        const file = workerFile(w)
        const r = at(el('div', `zu-worker w-${str(w.state) || 'idle'}`), 14, y, p.w - 14, g.workerRow)
        r.setAttribute('data-role', 'zu-worker')
        r.setAttribute('title', `${workerName(w)}：${WORKER_LABEL[w.state] ?? ''}`)
        const robo = el('span', robotClass(w))
        robo.setAttribute('data-role', 'zu-robot')
        robo.setAttribute('data-file', file)
        robo.setAttribute('aria-hidden', 'true')
        styleOf(robo, `width:${g.robot}px;height:${g.robot}px;background-image:url(${spriteBase}${file})`)
        const text = el('span', 'zu-wtext')
        const wname = el('span', 'zu-wname', workerName(w))
        wname.setAttribute('data-role', 'zu-wname')
        const wstate = el('span', 'zu-wstate', WORKER_LABEL[w.state] ?? '静か')
        wstate.setAttribute('data-role', 'zu-wstate')
        text.append(wname, wstate)
        r.append(robo, text)
        // ユーザー待ちの作業員にも「！」を文字で（ロボットの絵とは別の部品）。
        if (w.state === 'waiting') {
          const wb = el('span', 'zu-wbang', '！')
          wb.setAttribute('data-role', 'zu-wbang')
          r.append(wb)
        }
        box.append(r)
      } else if (row.type === 'pr') {
        const pr = row.w.pr
        const r = at(el('div', `zu-pr l-${str(pr.line)}`, `#${Number(pr.number)}`), 32, y + 1, 56, ROW - 3)
        r.setAttribute('data-role', 'zu-pr')
        r.setAttribute('title', `PR #${Number(pr.number)} ${str(pr.state)}`)
        box.append(r)
      } else {
        const r = at(el('div', 'zu-more', `ほか ${row.n} 人`), 14, y, p.w - 14, ROW)
        r.setAttribute('data-role', 'zu-more')
        box.append(r)
      }
    })
    const pick = () => {
      picked = str(b.id)
      if (pickedName && pickedName !== name) pickedName.classList.remove('pick')
      name.classList.add('pick')
      pickedName = name
      // 押すたびに職業の選びメニューを開く（同じボットでもう一度押したら閉じる）。
      if (menu?.box === box) closeMenu(true)
      else openMenu(b, box, p)
      onPick(b)
    }
    // メニューの中で起きたことは、ボットを押したことにしない。
    const inMenu = (ev) => Boolean(ev.target?.closest?.('[data-zu-menu]'))
    box.addEventListener('click', (ev) => inMenu(ev) || pick())
    box.addEventListener('keydown', (ev) => {
      if (inMenu(ev)) return
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault()
        pick()
      }
    })
    return box
  }

  /** 全体図を描き直す。width がなければ root の横幅。 */
  function render(zu, width) {
    last = zu
    lastWidth = width
    const L = layoutZu(zu, width ?? root.clientWidth)
    const stage = el('div', 'zu-stage')
    stage.setAttribute('data-role', 'zu-stage')
    styleOf(stage, `width:${L.width}px;height:${L.height}px`)
    const svg = svgEl('svg', { class: 'zu-lines', width: L.width, height: L.height, viewBox: `0 0 ${L.width} ${L.height}`, 'aria-hidden': 'true' })
    // 静かな線を先に、動く線をあとに（同じ道を通るとき、動く線が上に来る）。
    const order = (k) => (k === 'waiting' ? 3 : k === 'active' ? 2 : k === 'error' ? 1 : 0)
    ;[...L.lines].sort((a, b) => order(a.kind) - order(b.kind)).forEach((line, i) => svg.append(lineEl(line, i)))
    stage.append(svg)
    const you = zu?.you ?? {}
    // 名札の名前と見た目は、せっていの「あなた」（見出しの「あなた待ち」は替えない）。
    const me = (typeof youOf === 'function' && youOf(Boolean(you.waiting))) || {}
    const youPlate = plate('you', 'zu-you', L.you, str(me.name) || 'あなた', you.waiting ? `！${you.waiting} あなた待ち` : '待っているものなし', you.waiting ? 'call' : '')
    youPlate.setAttribute('title', str(me.name) || 'あなた')
    if (me.src && /^\.\/(?:sprites|sprites-try|sprites-try\/stand)\/[a-z0-9-]+\.png$/.test(me.src)) {
      const face = el('div', `zu-you-chara ${charaClass(you.waiting ? 'waiting' : 'listening')}`)
      face.setAttribute('data-role', 'zu-you-chara')
      face.setAttribute('data-src', me.src)
      face.setAttribute('aria-hidden', 'true')
      styleOf(face, `background-image:url(${me.src})`)
      youPlate.classList.add('has-face')
      youPlate.append(face)
    }
    stage.append(youPlate)
    // 職業：ユーザーが選んだ職業があればそれ。なければおまかせ（選んだ職業は数に入れずに割り当てるので、
    // 1体の職業を選んでも、ほかのおまかせのボットのキャラは替わらない）。
    const everyone = [...(L.lead ? [L.lead.bot] : []), ...L.bots.map((p) => p.bot)]
    saved = store.loadJobs()
    autoJobs = assignJobs(everyone)
    jobs = new Map(everyone.map((b) => [str(b.id), findJob(saved.get(idKey(b.id))) ?? autoJobs.get(str(b.id))]))
    pickedName = null
    menu = null
    boxes.clear()
    stageW = L.width
    stageH = L.height
    g = L.geom
    if (L.lead) stage.append(botEl(L.lead, true))
    else {
      const q = zu?.queue ?? {}
      const sub = q.found === false ? '準備中（キューのボットが見つからない）' : `開いている ${Number(q.open) || 0}・今日 ${Number(q.today) || 0}${q.waiting ? `・あなた待ち ${q.waiting}` : ''}`
      stage.append(plate('queue', 'zu-queue', L.queue, str(q.name) || 'キュー', sub, q.found === false ? 'soon' : q.waiting ? 'call' : ''))
    }
    for (const p of L.bots) stage.append(botEl(p, false))
    if (!L.bots.length) {
      const none = at(el('div', 'zu-none', 'ボットがいない'), L.none.x, L.none.y, L.none.w, L.none.h)
      none.setAttribute('data-role', 'zu-none')
      stage.append(none)
    }
    const parts = [stage]
    if (zu?.partial) parts.unshift(el('p', 'zu-old', 'Orca の一覧を読めなかったので、前に読めた形を出している'))
    root.replaceChildren(...parts)
    return L
  }

  return {
    render,
    /** 横幅が変わったときに、同じ形で描き直す。 */
    resize: (width) => (last ? render(last, width) : null),
    get picked() {
      return picked
    }
  }
}
