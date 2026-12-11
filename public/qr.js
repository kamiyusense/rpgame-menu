// スマホのカメラで読むための小さな QR コード作り（外の npm 部品なし）。
//   - 誤り訂正はレベル M（約15%）、型は 1〜10（UTF-8 の 213 バイトまで。鍵つき URL には十分）。
//   - 8 ビット（バイト）の形だけで詰める。長すぎるときは null を返す（画面は URL の文字だけ出す）。
//   - 読めることは、別に書いた読み手で読み戻して確かめた。
//   QR コードは株式会社デンソーウェーブの登録商標です。
//
// 出典：このファイルは Project Nayuki の QR Code generator library（TypeScript 版
//   qrcodegen.ts）の一部を、小さく削って JavaScript に移し替えて改変したもの。改変した所は NOTICE.md
//   の「QR Code generator library」の節に書いた。元の著作権表示と許諾の文（MIT ライセンス）は次のとおり（licenses/qrcodegen-LICENSE.txt にも同じ）。
//
// QR Code generator library (TypeScript)
//
// Copyright (c) Project Nayuki. (MIT License)
// https://www.nayuki.io/page/qr-code-generator-library
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of
// this software and associated documentation files (the "Software"), to deal in
// the Software without restriction, including without limitation the rights to
// use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
// the Software, and to permit persons to whom the Software is furnished to do so,
// subject to the following conditions:
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
// - The Software is provided "as is", without warranty of any kind, express or
//   implied, including but not limited to the warranties of merchantability,
//   fitness for a particular purpose and noninfringement. In no event shall the
//   authors or copyright holders be liable for any claim, damages or other
//   liability, whether in an action of contract, tort or otherwise, arising from,
//   out of or in connection with the Software or the use or other dealings in the
//   Software.

const MAX_VERSION = 10
// レベル M の型ごとの「誤り訂正の語数（1ブロックあたり）」と「ブロック数」（JIS X 0510 の表、型 1〜10）。
const ECC_PER_BLOCK_M = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]
const BLOCKS_M = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5]
// 位置合わせの印の中心（型 2〜10）。
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]]
// レベル M の形式情報の 2 ビット（L=01・M=00・Q=11・H=10）。
const ECL_M_BITS = 0

/** 型ごとの全体の語数（データ＋誤り訂正）。 */
export function rawCodewords(ver) {
  let bits = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2
    bits -= (25 * n - 10) * n - 55
    if (ver >= 7) bits -= 36
  }
  return Math.floor(bits / 8)
}

/** 型ごとの、データに使える語数（レベル M）。 */
export function dataCodewords(ver) {
  return rawCodewords(ver) - ECC_PER_BLOCK_M[ver] * BLOCKS_M[ver]
}

/** 型ごとの、バイトの形で入る最大のバイト数（レベル M）。 */
export function byteCapacity(ver) {
  const countBits = ver < 10 ? 8 : 16
  return Math.floor((dataCodewords(ver) * 8 - 4 - countBits) / 8)
}

// ---- GF(256)（x^8 + x^4 + x^3 + x^2 + 1）の掛け算と、リード・ソロモンの誤り訂正 ----
function gfMul(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xff
}

function rsDivisor(degree) {
  const out = new Array(degree).fill(0)
  out[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < out.length; j++) {
      out[j] = gfMul(out[j], root)
      if (j + 1 < out.length) out[j] ^= out[j + 1]
    }
    root = gfMul(root, 0x02)
  }
  return out
}

function rsRemainder(data, divisor) {
  const out = divisor.map(() => 0)
  for (const b of data) {
    const factor = b ^ out.shift()
    out.push(0)
    divisor.forEach((coef, i) => { out[i] ^= gfMul(coef, factor) })
  }
  return out
}

/** 文字を UTF-8 のバイトにする。 */
function utf8(text) {
  return Array.from(new TextEncoder().encode(String(text)))
}

/** データの語（ビットを詰めて、埋め草 0xEC・0x11 で満たす）。 */
function dataBytes(bytes, ver) {
  const bits = []
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1) }
  put(0b0100, 4)
  put(bytes.length, ver < 10 ? 8 : 16)
  for (const b of bytes) put(b, 8)
  const cap = dataCodewords(ver) * 8
  put(0, Math.min(4, cap - bits.length))
  while (bits.length % 8) bits.push(0)
  const out = []
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))
  for (let pad = 0xec; out.length < dataCodewords(ver); pad ^= 0xec ^ 0x11) out.push(pad)
  return out
}

/** ブロックに分けて誤り訂正を足し、互い違いに並べる。 */
function interleave(data, ver) {
  const numBlocks = BLOCKS_M[ver]
  const eccLen = ECC_PER_BLOCK_M[ver]
  const raw = rawCodewords(ver)
  const numShort = numBlocks - (raw % numBlocks)
  const shortLen = Math.floor(raw / numBlocks)
  const div = rsDivisor(eccLen)
  const blocks = []
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const len = shortLen - eccLen + (i < numShort ? 0 : 1)
    const dat = data.slice(k, k + len)
    k += len
    const ecc = rsRemainder(dat, div)
    if (i < numShort) dat.push(-1)
    blocks.push(dat.concat(ecc))
  }
  const out = []
  for (let i = 0; i < blocks[0].length; i++) {
    for (let j = 0; j < blocks.length; j++) {
      if (i !== shortLen - eccLen || j >= numShort) out.push(blocks[j][i])
    }
  }
  return out
}

/** 形式情報の 15 ビット（レベル M と模様の番号から）。 */
export function formatBits(mask) {
  const data = (ECL_M_BITS << 3) | mask
  let rem = data
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  return ((data << 10) | rem) ^ 0x5412
}

/** 型の情報の 18 ビット（型 7 以上）。 */
export function versionBits(ver) {
  let rem = ver
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
  return (ver << 12) | rem
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
]

/** 決まった模様（位置の印・タイミング・位置合わせ・形式と型の場所）を描いた盤を作る。 */
function baseGrid(ver) {
  const size = ver * 4 + 17
  const mod = Array.from({ length: size }, () => new Array(size).fill(false))
  const fn = Array.from({ length: size }, () => new Array(size).fill(false))
  const set = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true }
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx
        const y = cy + dy
        if (x < 0 || y < 0 || x >= size || y >= size) continue
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        set(x, y, d !== 2 && d !== 4)
      }
    }
  }
  finder(3, 3)
  finder(size - 4, 3)
  finder(3, size - 4)
  const pos = ALIGN[ver]
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const first = pos.length - 1
      if ((i === 0 && j === 0) || (i === 0 && j === first) || (i === first && j === 0)) continue
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
      }
    }
  }
  // 形式情報の場所を先に取っておく（あとで書く）。
  drawFormat(mod, fn, 0)
  if (ver >= 7) {
    const v = versionBits(ver)
    for (let i = 0; i < 18; i++) {
      const bit = ((v >>> i) & 1) === 1
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      set(a, b, bit)
      set(b, a, bit)
    }
  }
  return { size, mod, fn }
}

function drawFormat(mod, fn, mask) {
  const size = mod.length
  const bits = formatBits(mask)
  const bit = (i) => ((bits >>> i) & 1) === 1
  const set = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true }
  for (let i = 0; i <= 5; i++) set(8, i, bit(i))
  set(8, 7, bit(6))
  set(8, 8, bit(7))
  set(7, 8, bit(8))
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i))
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i))
  set(8, size - 8, true)
}

/** データの語を、右下から上下に折り返しながら置く。 */
function drawCodewords(mod, fn, words) {
  const size = mod.length
  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vert : vert
        if (fn[y][x]) continue
        if (i < words.length * 8) {
          mod[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1
          i++
        }
      }
    }
  }
}

function applyMask(mod, fn, mask) {
  const f = MASKS[mask]
  for (let y = 0; y < mod.length; y++) {
    for (let x = 0; x < mod.length; x++) {
      if (!fn[y][x] && f(x, y)) mod[y][x] = !mod[y][x]
    }
  }
}

/** 読みにくさの点数（小さいほどよい。規格の4つの決まり）。 */
function penalty(mod) {
  const size = mod.length
  let score = 0
  const runs = (line) => {
    let s = 0
    let run = 1
    for (let i = 1; i <= line.length; i++) {
      if (i < line.length && line[i] === line[i - 1]) run++
      else {
        if (run >= 5) s += 3 + (run - 5)
        run = 1
      }
    }
    return s
  }
  const finderLike = (line) => {
    let s = 0
    const str = line.map((v) => (v ? '1' : '0')).join('')
    for (const pat of ['10111010000', '00001011101']) {
      for (let i = str.indexOf(pat); i !== -1; i = str.indexOf(pat, i + 1)) s += 40
    }
    return s
  }
  for (let y = 0; y < size; y++) {
    const row = mod[y]
    const col = mod.map((r) => r[y])
    score += runs(row) + runs(col) + finderLike(row) + finderLike(col)
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = mod[y][x]
      if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) score += 3
    }
  }
  const dark = mod.reduce((n, r) => n + r.filter(Boolean).length, 0)
  const total = size * size
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10
  return score
}

/**
 * 文字から QR コードの盤を作る。入らないときは null。
 * 返すもの：{ version, size, mask, modules: boolean[][]（modules[行][列]、true が黒） }
 */
export function qrMatrix(text, { mask: fixedMask } = {}) {
  const bytes = utf8(text)
  let ver = 1
  while (ver <= MAX_VERSION && bytes.length > byteCapacity(ver)) ver++
  if (ver > MAX_VERSION) return null
  const words = interleave(dataBytes(bytes, ver), ver)
  let best = null
  const masks = Number.isInteger(fixedMask) && fixedMask >= 0 && fixedMask < 8 ? [fixedMask] : [0, 1, 2, 3, 4, 5, 6, 7]
  for (const m of masks) {
    const { size, mod, fn } = baseGrid(ver)
    drawCodewords(mod, fn, words)
    applyMask(mod, fn, m)
    drawFormat(mod, fn, m)
    const p = penalty(mod)
    if (!best || p < best.p) best = { p, size, mod, mask: m }
  }
  return { version: ver, size: best.size, mask: best.mask, modules: best.mod }
}

/**
 * QR コードを SVG の文字にする（まわりに4マスの白いふち）。入らないときは ''。
 * 色は白地に黒で固定（画面の色に関係なくカメラで読めるように）。
 */
export function qrSvg(text, { label = 'スマホのカメラで読む QR コード', px = 220 } = {}) {
  const q = qrMatrix(text)
  if (!q) return ''
  const quiet = 4
  const n = q.size + quiet * 2
  let d = ''
  for (let y = 0; y < q.size; y++) {
    for (let x = 0; x < q.size; x++) {
      if (!q.modules[y][x]) continue
      let w = 1
      while (x + w < q.size && q.modules[y][x + w]) w++
      d += `M${x + quiet} ${y + quiet}h${w}v1h-${w}z`
      x += w - 1
    }
  }
  const safeLabel = String(label).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  return `<svg class="phone-qr-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" role="img" aria-label="${safeLabel}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
}
