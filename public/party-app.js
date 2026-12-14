// 右の棚（shelf.html）と大きい画面（screen.html）の共通の動き。
// 画面はネットに出ない。データはぜんぶ裏方に頼む（orca.plugin.request / orca.plugin.on）。
// 書く操作は「答えを送る」（rpg.answer）だけ。ほかの頼みは、読む・画面を切り替える・自分の覚えを変える だけ。
// 答えの守り（Regia と同じ考え方）：裏方が送る直前に質問を読み直し、変わっていたら送らない。二重に送らない
// （押したボタンはその場で押せなくし、送った鍵を覚える。裏方も記録で2回送らない）。おすすめを勝手に選ばない。

// 2つの画面と送信の決まり：
// ・下書き（選んだ番号・書きかけの文）は「質問の鍵＋質問の版」ごとに持つ。質問を切り替えても、ほかの質問の下書きは使わない。
// ・送ったかどうかも「鍵＋質問の版」の組で覚える。同じ鍵で中身が変わったら、また答えられる。
// ・どの質問を出すか（nav.q）と「✓ 送った」の止まり（nav.done）は裏方が持つ共通の状態。2つの画面は同じものを見る。

import { miniPlace, viewBox } from './party-core.js'
import { BG_OK } from './try-art.js'
import { createArtLoader, windowArtLoad } from './art-load.js'
import { getLang, note } from './i18n/index.js'

function gaugeLayout(doc) {
  const win = doc.defaultView
  if (!win) return () => {}
  const barOf = (box) => box.querySelector('.bar')
  const valueOf = (box) => box.querySelector('.gvalue')
  const fit = (boxes) => {
    // 幅をまとめて測ってから表示を変え、カードが多くても1枚ずつ配置を計算し直さない。
    const compact = Array.from(boxes, (box) => box.querySelector('.gexact') && valueOf(box).getBoundingClientRect().width + 4 > barOf(box).clientWidth)
    Array.from(boxes).forEach((box, i) => box.classList.toggle('compact', Boolean(compact[i])))
  }
  const shown = '.gbox:hover, .gbox:focus-visible'
  const place = (box) => {
    const tip = box.querySelector('.gtip')
    const { left, top, width, height } = viewBox(box.closest('.party-body, .big'))
    const area = { left, right: left + width, top: Math.max(0, top), bottom: Math.min(top + height, doc.documentElement.clientHeight) }
    tip.style.maxWidth = `${Math.max(0, width - 8)}px`
    const r = box.getBoundingClientRect()
    const size = { w: tip.offsetWidth, h: tip.offsetHeight }
    const pos = miniPlace(r, size, area)
    tip.style.left = `${pos.left}px`
    tip.style.top = `${pos.top}px`
  }
  const placeShown = () => {
    for (const box of doc.querySelectorAll(shown)) place(box)
  }
  const observer = new win.ResizeObserver((entries) => {
    fit(new Set(entries.map(({ target }) => target.closest('.gbox'))))
    placeShown()
  })
  for (const type of ['pointerover', 'focusin']) {
    doc.addEventListener(type, (ev) => {
      const box = ev.target.closest?.('.gbox')
      if (box?.matches(shown)) place(box)
    })
  }
  doc.addEventListener('scroll', placeShown, true)
  win.addEventListener('resize', placeShown)
  return (focusId) => {
    observer.disconnect()
    const boxes = doc.querySelectorAll('.gbox')
    fit(boxes)
    for (const box of boxes) {
      observer.observe(barOf(box))
      observer.observe(valueOf(box))
    }
    if (focusId && doc.activeElement?.id !== focusId) doc.getElementById(focusId)?.focus({ preventScroll: true })
    placeShown()
  }
}

/**
 * 職業を決め直した状態を返す（変わらなければ st のまま）。
 * 裏方は見回り（8秒ごと）で一覧を作り直すまで、ボットの job を古いまま返す。覚え（rpg.prefs）は保存してすぐ
 * 開いている画面ぜんぶに届くので、画面の側で「押したばかりの職業（temp）→ 覚え（st.prefs.jobs）→ 選んでいないときの職業（jobBase）」
 * の順に決め直す。jobBase がない（前の形の一覧）ときは、覚えでは決め直さない。
 */
export function withJobs(st, temp = null) {
  if (!Array.isArray(st?.bots)) return st
  const own = (o, k) => o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)
  const jobs = st.prefs?.jobs
  let changed = false
  const bots = st.bots.map((b) => {
    const raw = String(b?.id ?? '')
    const id = raw.toLowerCase()
    const base = typeof b?.jobBase === 'string' ? b.jobBase : null
    let job
    if (own(temp, id)) job = temp[id] || (base ?? '')
    else if (base === null || jobs === null || typeof jobs !== 'object') return b
    else job = typeof jobs[raw] === 'string' ? jobs[raw] : typeof jobs[id] === 'string' ? jobs[id] : base
    if (job === b.job) return b
    changed = true
    return { ...b, job }
  })
  return changed ? { ...st, bots } : st
}

const SENT_MSG = { already: 'この質問にはもう送ってある。2回は送らない。', changed: '質問が変わった（か、もう閉じた）。何も送っていない。新しい質問を見てね。' }

/**
 * api：orca（frame の window.orca）。render(st, nav, ui)：描く。
 * 戻り値の send(q, answer)：答えを送る（answer は { o } か { text }）。
 */
// after(st, nav, ui)：描いて、置き場所・絵を当て終わったあとに呼ぶ（地図のミニカードの向きは、駒の位置を当てたあとで測る）。
// now()：いまの時刻（ミリ秒）。アイコンを頼み直す間を測る（テストでは作り物の時計）。
/** ボットのアイコンが「無い」と言われたあと、頼み直すまでの間（裏方の iconRetryMs と同じ）。 */
export const ICON_RETRY_MS = 60_000
export function createApp({ api, render, onNav = () => {}, doc = document, hold = () => false, after = () => {}, now = () => Date.now(), artLoad = windowArtLoad(doc?.defaultView) }) {
  // 絵は少しずつ読んで取っておく（art-load.js）。読めたら、その絵を待っている所にだけ当てる。
  const paint = (s, src) => { s.style.backgroundImage = `url(${src})` }
  //   取っておいた blob の URL は、窓を閉じるとき（pagehide）に手放す。
  //   あとで戻ってくるためにしまわれるだけ（persisted）のときは、画面の絵が消えないよう手放さない。
  const art = artLoad
    ? createArtLoader({
        load: artLoad,
        release: artLoad.release,
        onError: (e) => console.warn('picture', e),
        onReady: (url, src) => { for (const s of doc.querySelectorAll('[data-bg]')) if (s.dataset.bg === url) paint(s, src) }
      })
    : null
  if (art) doc?.defaultView?.addEventListener?.('pagehide', (e) => { if (!e?.persisted) art.clear() })
  // hold()：true の間は描き直しを待たせる（日本語の変換中など）。待たせた分は flush() で1回だけ描く。
  let held = false
  let st = null
  let nav = { page: 'all', bot: null, q: null, talking: null, done: null, seq: 0 }
  const ui = { busy: null, note: '', drafts: new Map(), mode: null, log: null }
  const done = new Set()
  const dkOf = (q) => `${q?.key ?? ''}|${q?.qv ?? ''}`
  /** 下書きを1つ取る（無ければ作る）。 */
  const draft = (dk) => {
    if (!ui.drafts.has(dk)) ui.drafts.set(dk, { text: '', picked: null })
    return ui.drafts.get(dk)
  }
  /** いまの質問に無い下書きは捨てる（中身が変わった質問の古い下書きを、新しい質問に使わない）。 */
  const prune = () => {
    const live = new Set((st?.questions ?? []).map(dkOf))
    for (const k of ui.drafts.keys()) if (!live.has(k)) ui.drafts.delete(k)
  }
  const icons = new Map()
  let pending = null
  const layoutGauges = gaugeLayout(doc)

  const draw = () => {
    if (!st) return
    if (hold()) {
      held = true
      return
    }
    held = false
    doc.documentElement.dataset.theme = st.theme ?? 'yozora'
    if (doc.body) doc.body.dataset.theme = st.theme ?? 'yozora'
    doc.documentElement.classList.toggle('plain', Boolean(st.prefs?.plainFont))
    const gaugeFocus = doc.activeElement?.classList?.contains('gbox') ? doc.activeElement.id : null
    // 職業は、押したばかりの職業（ui.jobTemp）→ 覚え（st.prefs.jobs）の順で決め直してから描く。
    render(withJobs(st, ui.jobTemp), nav, ui)
    layoutGauges(gaugeFocus)
    // ためしの絵（./sprites-try/・./sprites-try/card/）も当てる。決まった置き場所の png だけ（try-art.js の BG_OK）。
    // 絵の場所は決まった置き場所の png だけ。読めていない絵は、読めたときに当てる（一度に読みすぎると Orca が断るため）。
    // 読む順：パーティ・地図などの絵を先に（列の前へ）、職業を選ぶ所の見本（.jobs）は後ろへ。
    //   前へ入れる分は下から入れるので、上から順に読む。
    const bgs = [...doc.querySelectorAll('[data-bg]')].filter((s) => BG_OK.test(s.dataset.bg))
    const sample = (s) => Boolean(s.closest?.('.jobs'))
    for (const s of [...bgs.filter(sample), ...bgs.filter((s) => !sample(s)).reverse()]) {
      const src = art ? art.get(s.dataset.bg, { first: !sample(s) }) : s.dataset.bg
      if (src) paint(s, src)
    }
    for (const b of doc.querySelectorAll('[data-w]')) b.style.width = `${Math.max(0, Math.min(100, Number(b.dataset.w) || 0))}%`
    // 地図の置き場所（左・上・高さ。px）。数でなければ 0。
    const px = (v) => `${Math.max(0, Math.min(20000, Math.round(Number(v) || 0)))}px`
    for (const s of doc.querySelectorAll('[data-px]')) {
      s.style.left = px(s.dataset.px)
      s.style.top = px(s.dataset.py)
    }
    for (const s of doc.querySelectorAll('[data-ph]')) s.style.height = px(s.dataset.ph)
    for (const s of doc.querySelectorAll('[data-pw]')) s.style.width = px(s.dataset.pw)
    after(st, nav, ui)
    // 名前の前の丸（data-icon）：rpg.icon で絵を頼み、届いたら img に差し替える。無ければ頭の1文字のまま。
    //   「無い」と言われても覚えっぱなしにしない。読んでいる途中（pending）に言われた分は、読み終えた次の描き直しで頼み直す
    //   （立ち上がってすぐは、裏方がまだボットを知らないので「無い」と答える。開きっぱなしの大きい画面が頭文字のまま残っていた）。
    //   それ以外の「無い」・失敗も、ICON_RETRY_MS たったら頼み直す。頼んでいる途中は重ねない。
    for (const s of doc.querySelectorAll('[data-icon]')) {
      const id = s.dataset.icon
      const got = icons.get(id)
      if (got?.url) {
        if (!s.querySelector('img')) {
          const img = doc.createElement('img')
          img.src = got.url
          img.alt = ''
          s.replaceChildren(img)
        }
      } else if (!got?.busy && (!got || (got.early && !st.pending) || now() - got.at >= ICON_RETRY_MS)) {
        const early = Boolean(st.pending)
        icons.set(id, { url: null, busy: true, early, at: now() })
        api.plugin.request('rpg.icon', { bot: id }).then((r) => {
          const url = r && typeof r.url === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(r.url) ? r.url : null
          icons.set(id, { url, busy: false, early, at: now() })
          if (url) draw()
        }, () => icons.set(id, { url: null, busy: false, early, at: now() }))
      }
    }
  }

  // その場で切り替えた地図の形・並び（ui の仮の値）は、覚えが届いたら外す
  // （保存の返事・設定の知らせ・読み直し）。保存の途中は外さない（古い知らせで一瞬もどらないように）。
  // 外したあとは、保存した値（＝別の右の棚で変えた値も）を出す。
  // jobTemp：せっていで押した職業（{ ボット id: 職業 }。'' はおまかせ）。保存の返事を待たずに出す（withJobs）。
  const TEMP = ['mapForm', 'mapOrder', 'jobTemp']
  let saving = 0
  let prefsSeq = 0
  const settle = () => {
    if (saving) return
    for (const k of TEMP) delete ui[k]
  }
  // Orca の言葉を裏方に知らせるのは、開いて最初に届いた1回だけ（Orca が画面に言葉を教えるのも、開いたときの1回だけ）。
  //   毎回知らせると、開いている間に Orca の言葉が変わったとき、古い画面と新しい画面が違う言葉を言い合い、読み直しが終わらない。
  let told = false
  const load = async () => {
    try {
      const seq0 = prefsSeq
      const locale = told ? '' : api.locale ?? ''
      const got = await api.plugin.request('rpg.party', { locale })
      if (locale) told = true
      // 読んでいる間に覚えが変わったら（保存の返事・設定の知らせ）、読んだ結果の古い覚えではなく、いまの新しいほうを使う。
      st = prefsSeq !== seq0 && st?.prefs && got ? { ...got, prefs: st.prefs } : got
      settle()
      if (st?.nav && st.nav.seq >= nav.seq) nav = st.nav
      prune()
      draw()
    } catch (err) {
      st = st ?? { bots: [], questions: [], counts: {}, error: String(err?.message ?? err), prefs: {}, lang: getLang() }
      draw()
    }
  }
  let reading = null
  // 読んでいる途中に「変わった」が届いたら、終わったあとにもう1回だけ読む（送る前に始まった読み込みの古い一覧で止まらない）。
  //   呼んだ人は、その読み直しが終わるまで待つ。
  let readAgain = false
  const reload = () => {
    if (reading) {
      readAgain = true
      return reading
    }
    reading = (async () => {
      do {
        readAgain = false
        await load()
      } while (readAgain)
    })().finally(() => (reading = null))
    return reading
  }

  const go = async (change) => {
    try {
      nav = await api.plugin.request('rpg.nav', change)
    } catch {
      nav = { ...nav, ...change }
    }
    draw()
    onNav(nav)
  }
  const open = async (change) => {
    const r = await api.plugin.request('rpg.open', change).catch((err) => ({ opened: false, reason: String(err?.message ?? err) }))
    if (r?.nav) nav = r.nav
    if (!r?.opened) ui.note = note('大きい画面を開けない：{why}', { why: r?.reason ?? '' })
    draw()
    onNav(nav)
    return r
  }
  // 保存は1つずつ順に行う（前の保存の返事が来てから次を送る）。
  // 続けて「A・間」→「B・横」と押しても、返事は送った順に届き、最後に届くのが最新の保存になる。
  // 仮の値は、待っている保存がぜんぶ終わってから外す（古い返事で、最新の表示が巻きもどらない）。
  let saveChain = Promise.resolve()
  const queueSave = (operation) => {
    const result = saveChain.then(operation)
    saveChain = result.catch(() => {})
    return result
  }
  // 色を選ぶ操作も、外枠の ON／OFF と同じ列に入れる。
  const setTheme = (theme) => queueSave(() => api.plugin.request('rpg.setTheme', { theme }))
  const prefs = (change) => {
    saving++
    const run = queueSave(async () => {
      const keys = Object.keys(change ?? {})
      try {
        st = { ...st, prefs: await api.plugin.request('rpg.prefs', change) }
        prefsSeq++
        // 同じ覚えの前の失敗の知らせは、覚えられたら消す。
        if (ui.prefsError?.keys?.some((k) => keys.includes(k))) ui.prefsError = null
        return true
      } catch (err) {
        // 覚えられなかったら、仮の値も外して、保存してある形・並びにもどす（だまって違うものを出さない）。
        const msg = String(err?.message ?? err)
        ui.shelfNote = note('覚えられなかった：{why}', { why: msg })
        // 大きい画面の選ぶ箱（あなたの見た目など）は、選んだ表示のまま残っていた
        // （中身が同じなので描き直しで差し替えなかった）。失敗を出し、次の描き直しは必ず #page を作り直して保存済みの値に戻す。
        ui.prefsError = { keys, msg }
        ui.forcePage = true
        return false
      }
    })
    return run.finally(() => {
      saving--
      settle()
      draw()
    })
  }
  /**
   * 職業を選ぶ（せってい）。押したらすぐ、選んだ形と絵を出す（保存の返事は待たない）。
   * 覚えられなかったら、prefs が仮の値を外して保存済みの職業にもどし、わけを出す。
   */
  const setJob = (bot, file) => {
    const id = String(bot ?? '').toLowerCase()
    const v = typeof file === 'string' ? file : ''
    const run = prefs({ job: { bot, file: v } })
    // prefs が保存の数を数えてから置く（返事が来るまで settle で外れない）。
    ui.jobTemp = { ...(ui.jobTemp ?? {}), [id]: v }
    draw()
    return run
  }

  /**
   * 答えを送る（押したらすぐ。送る前の確かめは出さない）。
   * shown：画面に出ていた質問の { key, v, qv }（押したボタンの data-q・data-v・data-qv）。
   * いまの質問の中身（v・qv）が画面に出ていたものと違えば送らない。裏方も送る直前に読み直して、違えば送らない。
   */
  const send = async (shown, answer) => {
    const key = shown?.key
    const q = (st?.questions ?? []).find((x) => x.key === key)
    if (!q || ui.busy) return
    // 前に読めた質問を出している間は送らない（読み終わってから）。
    if (st?.stale?.questions) {
      ui.note = note('いま読み直している。読み終わったら送れる。')
      draw()
      return
    }
    if (q.v !== shown.v || q.qv !== shown.qv) {
      ui.note = note(SENT_MSG.changed)
      draw()
      return
    }
    const dk = dkOf(q)
    if (done.has(dk)) {
      ui.note = note(SENT_MSG.already)
      draw()
      return
    }
    ui.busy = dk
    ui.note = ''
    draw()
    let r
    try {
      // 送り先：画面に出ていた送り先（ボタンの data-to）。持ち主へ送るときは付けない。
      const to = typeof shown.to === 'string' && shown.to ? { to: shown.to } : {}
      r = await api.plugin.request('rpg.answer', { key: q.key, v: q.v, qv: q.qv, ...to, ...answer })
    } catch {
      r = { status: 'unknown', message: note('返事を受け取れなかった。送れたか分からない。もう一度押しても2回は送らない。') }
    }
    ui.busy = null
    if (r?.status === 'sent') {
      done.add(dk)
      ui.drafts.delete(dk)
      // 「✓ 送った」の止まりは裏方が共通の状態に置き、2つの画面に配る。ここでは届いた nav を使う。
      if (r.nav && r.nav.seq >= nav.seq) nav = r.nav
      onNav(nav)
    } else ui.note = SENT_MSG[r?.status] ? note(SENT_MSG[r.status]) : r?.message ? r.message : note('送れなかった。')
    await reload()
  }
  /** 「▶ つぎ」：止まりを解いて次の質問へ（裏方が決めて2つの画面に配る）。 */
  // 通信に失敗したら、押した画面も「送った」で止まったままにし、わけを出して読み直す
  // （裏方ともう1つの画面は止まったままなので、ここだけ進めると2画面がずれる）。
  const next = async () => {
    const payload = nav?.done?.key && nav?.done?.qv ? { key: nav.done.key, qv: nav.done.qv } : undefined
    let n
    try {
      n = await (payload ? api.plugin.request('rpg.next', payload) : api.plugin.request('rpg.next'))
    } catch (err) {
      ui.note = note('「つぎ」へ進めなかった（{why}）。もう一度「▶ つぎ」を押してね。', { why: String(err?.message ?? err) })
      draw()
      await reload()
      return
    }
    // 古い返事（もっと新しい nav をもう受け取っている）は、画面にも知らせにも使わない
    //   （PC のもう1つの画面で先へ進んだあとに、遅れて届いた返事で「いまは進めません」を出さない）。
    const fresh = Boolean(n && n.seq >= nav.seq)
    if (fresh) {
      nav = n
      // 裏方が進められなかった（読み取りの途中・一部失敗）ときは、同じ「✓ 送った」の止まりのまま返ってくる。
      //   だまって何も起きない、にせず、もう一度押せることを知らせる。いまの止まりが、押したときの止まりと同じときだけ。
      const stuck = Boolean(payload && nav?.done && nav.done.key === payload.key && nav.done.qv === payload.qv)
      ui.note = stuck ? note('いまは進めません。少し待ってから、もう一度押してください。') : ''
    }
    draw()
    onNav(nav)
  }
  /** 質問を切り替える（◀ ▶・ほかの質問の番号）。下書きは質問ごとなので、切り替えても混ざらない。 */
  const pickQ = (key) => {
    ui.note = ''
    return go({ q: key })
  }

  // 隠れている間は読み直さない（見えたときに、下の visibilitychange で読む）。
  api.plugin.on('rpg.changed', () => {
    if (doc.visibilityState !== 'hidden') void reload()
  })
  api.plugin.on('rpg.prefs', (p) => {
    if (st) st = { ...st, prefs: p }
    prefsSeq++
    settle()
    draw()
  })
  api.plugin.on('rpg.nav', (n) => {
    if (n && n.seq >= nav.seq) {
      nav = n
      draw()
      onNav(nav)
    }
  })
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') void reload()
  })

  return {
    get st() {
      return st
    },
    get nav() {
      return nav
    },
    ui,
    draw,
    /** 待たせた描き直しがあれば、いま1回描く。 */
    flush: () => {
      if (held) draw()
    },
    reload,
    go,
    open,
    prefs,
    setJob,
    setTheme,
    send,
    next,
    pickQ,
    draft,
    dkOf,
    set pending(x) {
      pending = x
    },
    get pending() {
      return pending
    }
  }
}
