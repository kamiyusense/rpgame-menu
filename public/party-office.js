// 大きい画面の全体図を、仕事の場所ごとの部屋にする（DOM を使わない。node のテストで確かめる）。
// 部屋の分け方だけ、Regia（MIT, cryptosecco）の panel/viste.js の ufficio の考え方を借りた。コードは写していない。
// 詰所は、どのボットにもつながっていない作業員の部屋。0人でも出す。ボットの作業員は、その仕事の場所の部屋へ。
import { aiName, tidyText } from './party-core.js'
import { workerName } from './zu.js'
import { compareText, t } from './i18n/core.js'

const list = (x) => (Array.isArray(x) ? x : [])
const str = (x) => (typeof x === 'string' ? x : x === null || x === undefined ? '' : String(x))
const KNOWN = new Set(['Claude', 'Codex', 'Antigravity', 'Grok', 'Gemini', 'OpenCode', 'Cursor', 'Copilot'])
const ZONES = Object.freeze([
  { id: 'desk', label: '机（作業中）' },
  { id: 'wait', label: '❗ あなた待ち' },
  { id: 'bench', label: '長いす（待ち受け・休み・済み）' }
])

/** 仕事の場所の名前。空と「Bots」は捨て、道は最後の名前だけ（80字まで）。 */
export function repoLabel(raw) {
  const s = str(raw).trim().replace(/\\/g, '/')
  if (!s || s === 'Bots') return ''
  const name = s.split('/').filter(Boolean).at(-1) ?? ''
  if (/^[A-Za-z]:$/.test(name)) return ''
  return name.slice(0, 80)
}

const engineOf = (kind) => {
  const n = aiName(kind)
  return KNOWN.has(n) ? n : ''
}

/** 机・❗の床・長いす。返事待ちは作業中より先。 */
export function officeZone(state, waiting = false) {
  if (waiting || state === 'waiting') return 'wait'
  if (state === 'working') return 'desk'
  return 'bench'
}

function modeJa(values) {
  const counts = new Map()
  for (const v of values) {
    if (!v) continue
    counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  let best = ''
  let n = 0
  for (const [k, c] of counts) {
    if (c > n || (c === n && k.localeCompare(best, 'ja') < 0)) {
      best = k
      n = c
    }
  }
  return best
}

/** ボットの部屋の鍵。作業員の仕事の場所の最頻（同数は日本語順）、なければボットの project。 */
export function botRoomKey(b) {
  return modeJa(list(b?.workers).map((w) => repoLabel(w?.repo))) || repoLabel(b?.project)
}

const personOf = (role, zone, state, name, engine, bot, worker) => ({
  role,
  zone,
  rest: zone === 'bench' && state !== 'error',
  name: tidyText(name),
  full: tidyText(worker?.full || name),
  engine,
  bot,
  worker
})

/**
 * 全体図の部屋。
 * filter: all（ぜんぶ）／wait（あなた待ちだけ。待ちのいる部屋の、待ちの人だけ）／lodge（詰所だけ）。
 * 数は絞る前の全員（ボット・作業員・詰所）。highlight のとき詰所の部屋に印を付ける。
 */
export function officePlan(st, { filter = 'all', highlight = false } = {}) {
  const rooms = new Map()
  const ensure = (id, name) => {
    if (!rooms.has(id)) rooms.set(id, { id, name, bots: [], people: [] })
    return rooms.get(id)
  }
  const lodge = ensure('lodge', t('作業員の詰所'))
  // フォルダ名が lodge でも詰所の部屋（id は lodge）と混ぜない。表示名はフォルダ名のまま。
  const repoRoomId = (label) => (label === 'lodge' ? 'repo:lodge' : label)
  for (const w of list(st?.soloWorkers)) {
    lodge.people.push(personOf('worker', officeZone(w?.state), str(w?.state), workerName(w), engineOf(w?.kind), null, w))
  }
  for (const b of list(st?.bots)) {
    const label = botRoomKey(b)
    const room = ensure(label ? repoRoomId(label) : `bot:${str(b?.id)}`, label || tidyText(b?.name))
    room.bots.push(b)
    room.people.push(personOf('bot', officeZone(b?.state, Number(b?.waiting) > 0), str(b?.state), b?.name, engineOf(b?.agent), b, null))
    for (const w of list(b?.workers)) {
      const repo = repoLabel(w?.repo)
      const target = repo && repo !== label ? ensure(repoRoomId(repo), repo) : room
      target.people.push(personOf('worker', officeZone(w?.state), str(w?.state), workerName(w), engineOf(w?.kind), null, w))
    }
  }
  const allPeople = [...rooms.values()].flatMap((r) => r.people)
  const counts = {
    waiting: allPeople.filter((p) => p.zone === 'wait').length,
    working: allPeople.filter((p) => p.zone === 'desk').length,
    all: allPeople.length
  }
  const f = filter === 'wait' || filter === 'lodge' ? filter : 'all'
  let listRooms = [...rooms.values()]
  if (f === 'lodge') listRooms = listRooms.filter((r) => r.id === 'lodge')
  const out = listRooms
    .map((r) => {
      const people = f === 'wait' ? r.people.filter((p) => p.zone === 'wait') : r.people
      if (f === 'wait' && !people.length) return null
      return {
        id: r.id,
        name: r.name,
        subtitle: r.bots.map((b) => tidyText(b?.name)).filter(Boolean).join(t('・')),
        hl: Boolean(highlight && r.id === 'lodge'),
        zones: ZONES.map((z) => ({ id: z.id, label: t(z.label), people: people.filter((p) => p.zone === z.id) }))
      }
    })
    .filter(Boolean)
  out.sort((a, b) => (a.id === 'lodge' ? -1 : b.id === 'lodge' ? 1 : compareText(a.name, b.name)))
  return { filter: f, counts, rooms: out }
}
