// Orca が返す Item から、ユーザー待ちのカードと、ボットへ送る答えの本文を作る。
// 手本：Regia（src/norma.ts の quesitiDi・rigaPulita・messaggioScelta・normaDomanda）。

import { createHash } from 'node:crypto'
import { BOT_ID, ITEM_NUMBER, subjectFor } from './orca.js'
import { tl } from '../public/i18n/index.js'

/** Orca の決まり（BOT_ITEM_ASK_LIMITS）：質問は5つまで、選択肢は8つまで。 */
export const MAX_QUESTIONS = 5
export const MAX_OPTIONS = 8
/** 文で答えるときの長さの上限。 */
export const MAX_TEXT = 2000

const list = (x) => (Array.isArray(x) ? x : [])
const str = (x) => (typeof x === 'string' ? x : '')

/**
 * Item の question から質問と選択肢を読む。`ask.questions`（prompt・options[label, detail]・recommended・multi）、
 * なければ `decisions`（question・replies[label, detail, recommended]・multi）。
 * 文のない質問・ラベルのない選択肢は捨てる。おすすめは位置ではなく、その選択肢についていく。
 */
export function questionsOf(q) {
  if (!q || typeof q !== 'object') return []
  const raw = list(q.ask?.questions).length
    ? list(q.ask.questions).map((d) => ({ prompt: d?.prompt, options: list(d?.options).map((o) => ({ label: o?.label, detail: o?.detail })), recommended: d?.recommended, multi: d?.multi === true }))
    : list(q.decisions).map((d) => {
        const replies = list(d?.replies)
        return { prompt: d?.question, options: replies.map((r) => ({ label: r?.label, detail: r?.detail })), recommended: replies.findIndex((r) => r?.recommended === true), multi: d?.multi === true }
      })
  return raw
    .filter((d) => str(d.prompt).trim())
    .slice(0, MAX_QUESTIONS)
    .map((d) => {
      const options = d.options
        .slice(0, MAX_OPTIONS)
        .map((o, i) => ({ label: str(o.label), detail: str(o.detail), i }))
        .filter((o) => o.label.trim())
      const rec = Number.isInteger(d.recommended) ? options.findIndex((o) => o.i === d.recommended) : -1
      return { prompt: str(d.prompt), options: options.map(({ label, detail }) => ({ label, detail })), recommended: rec >= 0 ? rec : null, multi: d.multi }
    })
}

/** ボットの文を1行に：制御文字と、文の向きを変える文字を消し、長さを切る（n が Infinity なら切らない：版を作るとき）。 */
export function cleanLine(text, n) {
  const t = String(text ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length <= n ? t : t.slice(0, n - 1).trimEnd() + '…'
}

/**
 * AI の説明文（context）を整える。改行は残し、ほかの制御文字と向きを変える文字を消す。長さは切らない（全文読めるように）。
 */
export function cleanContext(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

/** ユーザーが書いた文：改行は残し、ほかの制御文字と向きを変える文字を消す。空なら null。 */
export function cleanAnswerText(text) {
  if (typeof text !== 'string') return null
  const t = text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  if (!t || t.length > MAX_TEXT) return null
  return t
}

/** カードの鍵：ボット・Item・質問の出来事・何問目。同じ質問には1回だけ答える。 */
// ボット id は小文字にそろえる（id の大文字・小文字が揺れても、同じ質問は同じ鍵。2回送らない）。uid・eventId はそろえない。
export const cardKey = (bot, uid, event, q) => `${String(bot).toLowerCase()}:${uid}:${event}:${q}`
/** カードの鍵・記録の鍵の先頭（ボット id）を小文字にそろえる（画面から来た鍵・前に書いた記録の鍵）。 */
export const lowerBot = (k) => k.slice(0, 36).toLowerCase() + k.slice(36)
/** 鍵の形（画面から来るもの）。 */
export const KEY = /^[0-9a-f-]{36}:[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_-]{0,80}:[0-4]$/i
/**
 * 版（v・qv）は、画面で長さを切る前の全文から作る（cardsFrom）。切った先だけが変わっても版は変わる。
 * 表示の版（v）：画面に出す中身すべて（ボット名・Item 番号・題・補足説明・何問目/何問中・質問・選択肢の文と説明・おすすめ・複数選択）から作る短い印。
 * 画面は答えにこの印をつけて送り、窓は送る直前に読み直した Item から同じ印を作って見比べる。
 * 同じ鍵（eventId）のまま中身が変わっても、古い画面の答えは通らない。
 * 画面に出すものを増やしたら、ここにも足す（画面に出す中身は、すべて版に入れる）。
 */
export const VERSION = /^[0-9a-f]{24}$/
export function cardVersion({ bot, item, title, context, qIndex, qCount, question, options, recommended, multi }) {
  const shown = JSON.stringify([
    bot?.name ?? '',
    item ?? null,
    title ?? '',
    context ?? '',
    qIndex ?? 0,
    qCount ?? 1,
    question ?? '',
    (options ?? []).map((o) => [o.label, o.detail]),
    recommended ?? null,
    multi === true
  ])
  return createHash('sha256').update(shown, 'utf8').digest('hex').slice(0, 24)
}
/**
 * 質問の版（qv）：答えの意味が変わる中身だけ（eventId・補足説明・質問・選択肢の文と説明・おすすめ・複数選択）。
 * 送った記録・2回送らない判定・もう一度答えてよいかは、こちらで見る。ボット名・題・Item 番号など表示だけが変わっても、
 * 同じ質問には2回送らない。送る直前の照合は、表示の版（v）と質問の版（qv）の両方。
 * 答えの意味を変えるものを画面に足したら、ここにも足す。eventId はカードの鍵（3つ目）から取る。
 */
export function questionVersion({ key, context, question, options, recommended, multi }) {
  // 画面表示用の context は改行を残すが、質問の識別印 qv は更新前と同じ空白正規化（cleanLine）で作り、
  // 既存の送った記録（sent.json）と一致させる（更新後に同じ質問へ再送できてしまうバグを防ぐ）。
  const meaning = JSON.stringify([
    'qv1',
    String(key ?? '').split(':')[2] ?? '',
    cleanLine(context ?? '', Infinity),
    question ?? '',
    (options ?? []).map((o) => [o.label, o.detail]),
    recommended ?? null,
    multi === true
  ])
  return createHash('sha256').update(meaning, 'utf8').digest('hex').slice(0, 24)
}
/**
 * 送った記録の鍵：カードの鍵＋質問の版（`<鍵>#<質問の版>`）。同じ eventId のまま質問が変わったら、新しい版は別の質問として送れる。
 * 古い形の記録も読む：版のない `<鍵>` と、表示の版つきの `<鍵>@<表示の版>`（前のコードが書いたもの）。
 * どの質問の版のものか分からないので、その鍵のどの版にも効かせ（送らない側）、窓が読んだときに、いま開いている質問の版へ結びつけ直す。
 */
export const recordKey = (key, qv) => `${key}#${qv}`
export const RECORD_KEY = /^[0-9a-f-]{36}:[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_-]{0,80}:[0-4]([@#][0-9a-f]{24})?$/i
/** 記録の鍵からカードの鍵（版を除く）。 */
export const keyOfRecord = (k) => k.replace(/[@#][0-9a-f]{24}$/i, '')
/** 質問の版のない古い形の記録か。 */
export const isLegacyRecord = (k) => !/#[0-9a-f]{24}$/i.test(k)
/** 開いている質問の前半（何問目を除く）。記録の鍵（版つき）にも使える。 */
export const openPrefix = (key) => {
  const k = keyOfRecord(key)
  return k.slice(0, k.lastIndexOf(':') + 1)
}

/**
 * 全ボットの Item から、ユーザー待ち（needs_you）のカードを作る。質問1つが1枚。
 * 質問の形がないときは、文の欄だけのカードが1枚。
 */
export function cardsFrom(bots, itemsByBot) {
  const cards = []
  for (const b of list(bots)) {
    const botId = String(b?.id ?? '')
    if (!BOT_ID.test(botId)) continue
    for (const it of list(itemsByBot[botId])) {
      if (it?.status !== 'needs_you') continue
      const number = Number(it.number)
      if (!Number.isInteger(number) || !ITEM_NUMBER.test(String(number))) continue
      const owner = String(it.owner?.botId ?? botId)
      if (owner.toLowerCase() !== botId.toLowerCase()) continue
      const uid = String(it.uid ?? number)
      const event = String(it.question?.eventId ?? '')
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(uid) || !/^[A-Za-z0-9_-]{0,80}$/.test(event)) continue
      const qs = questionsOf(it.question)
      // 同じカードを2回作る：版（v・qv）は省略しない全文から（画面で「…」と切った先だけが変わっても、版は変わる）。
      // 画面に出すのは、長さを切った文。
      const make = (n) => {
        const base = {
          bot: { id: botId, name: cleanLine(b?.name, n(60)) },
          item: number,
          title: cleanLine(it.title, n(200)),
          context: cleanContext(it.question?.ask?.context ?? it.question?.gist ?? (qs.length ? '' : it.question?.text)),
          qCount: Math.max(qs.length, 1)
        }
        if (!qs.length) return [{ ...base, key: cardKey(botId, uid, event, 0), qIndex: 0, question: cleanLine(it.question?.text ?? it.title, n(500)), options: [], recommended: null, multi: false }]
        return qs.map((q, qi) => ({
          ...base,
          key: cardKey(botId, uid, event, qi),
          qIndex: qi,
          question: cleanLine(q.prompt, n(500)),
          options: q.options.map((o) => ({ label: cleanLine(o.label, n(150)), detail: cleanLine(o.detail, n(200)) })),
          recommended: q.recommended,
          multi: q.multi
        }))
      }
      const full = make(() => Infinity)
      // 質問の古さ：Orca の質問には日時がないので、Orca の出来事の番号（eventId の数。Orca 全体で増えていく）を使う。
      // 番号がなければ Item の日時。版（v・qv）には入れない（並べるためだけ）。
      const seqM = /(\d+)$/.exec(event)
      const seq = seqM ? Number(seqM[1]) : null
      const t = Date.parse(String(it.question?.at ?? it.question?.createdAt ?? it.updatedAt ?? it.createdAt ?? ''))
      const created = Number.isFinite(t) ? t : null
      make((x) => x).forEach((c, i) => cards.push({ ...c, v: cardVersion(full[i]), qv: questionVersion(full[i]), seq, created }))
    }
  }
  return cards
}

const two = (n) => String(n).padStart(2, '0')
/** 「2026/12/01 22:40 (+09:00)」。 */
export function timeLabel(ms) {
  const d = new Date(ms)
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  return `${d.getFullYear()}/${two(d.getMonth() + 1)}/${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())} (${sign}${two(Math.floor(Math.abs(off) / 60))}:${two(Math.abs(off) % 60)})`
}

/**
 * ボットへ送る答え：題と本文。質問と選択肢の文は、送る直前に Orca から読み直したもの。
 * answer は { o: 番号 } か { text: ユーザーの文 }。
 * owner：送り先に Item の持ち主でないボットを選んだときの、持ち主のボットの名前（Regia の diAltro と同じ）。
 * lang（選んだ画面の言葉）で、プラグインが足す文（頭の文・見出し・終わりの頼み・題）を書く。ボットの文（題・質問・選択肢）と、ユーザーが書いた文はそのまま。
 */
export function answerMessage({ item, title, questions, q, answer, at, owner = '', lang = 'ja' }) {
  if (!Number.isInteger(item) || item <= 0) return null
  const L = (key, vars) => tl(lang, key, vars)
  const quest = questions[q]
  let line
  if (answer && Number.isInteger(answer.o)) {
    const opt = quest?.options[answer.o]
    if (!opt) return null
    line = L('答え: {n} · 「{label}」（ボタンで選んだ）', { n: answer.o + 1, label: cleanLine(opt.label, 150) })
  } else if (answer && typeof answer.text === 'string') {
    const t = cleanAnswerText(answer.text)
    if (!t) return null
    line = `${L('答え（ユーザーが書いた文）:')}\n${t}`
  } else return null
  const prompt = quest ? cleanLine(quest.prompt, 500) : ''
  const body = [
    L('ユーザーが RPGameMenu から答えました。'),
    '',
    L('Item: {item} · {title}', { item, title: cleanLine(title, 200) }),
    ...(owner ? [L('Item の持ち主: {owner}', { owner: cleanLine(owner, 80) })] : []),
    ...(quest ? [questions.length > 1 ? L('質問（{n}問中 {i}）: {q}', { n: questions.length, i: q + 1, q: prompt }) : L('質問: {q}', { q: prompt })] : []),
    line,
    L('時刻: {at}', { at: timeLabel(at) }),
    '',
    owner ? L('Item {item} に、ユーザーの答えとして記録するか、Item の持ち主のボット（{owner}）に渡してください。', { item, owner: cleanLine(owner, 80) }) : L('Item {item} に、ユーザーの答えとして記録してください。', { item })
  ].join('\n')
  return { subject: subjectFor(item, lang), body }
}
