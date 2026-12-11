// iPhone（Safari・ホーム画面のアプリ）だけに要る小さな部品。画面の中身・鍵・通信には触らない。

/** 画面の上の帯（時計・電池）の色。テーマごとの窓の色に合わせる。 */
export const BAR_COLORS = Object.freeze({ yozora: '#261e5e', umi: '#143064', mori: '#3a7352', akagane: '#8a4628', kami: '#e6d4a8' })
export const barColor = (theme) => (Object.hasOwn(BAR_COLORS, theme) ? BAR_COLORS[theme] : BAR_COLORS.yozora)

/**
 * キーボードが出ているか。分からないとき（visualViewport の無いブラウザ）は null。
 *   指で拡大すると visualViewport.height は小さくなるので、拡大の倍率（scale）を掛けて元の高さに戻して比べる。
 *   innerHeight がキーボードと一緒に縮む場合に備え、ページの高さ（clientHeight）の大きいほうと比べる。
 */
export function keyboardIsUp(viewport, innerHeight, clientHeight) {
  const full = Math.max(Number(innerHeight) || 0, Number(clientHeight) || 0)
  if (!viewport || !full) return null
  return Number(viewport.height) * (Number(viewport.scale) || 1) < full * 0.85
}

/** ホーム画面から開いたときの起動画面（apple-touch-startup-image）の大きさと、どの向きの端末で使うか。 */
export function startupShapes(screen, dpr) {
  const a = Math.round(Number(screen?.width) || 0)
  const b = Math.round(Number(screen?.height) || 0)
  const d = Number(dpr) || 0
  // 携帯・タブレットらしくない値では作らない（大きすぎる絵を作らない）。
  if (a < 200 || b < 200 || a > 2000 || b > 2000 || d < 1 || d > 4) return []
  const w = Math.min(a, b)
  const h = Math.max(a, b)
  return ['portrait', 'landscape'].map((o) => ({
    width: Math.round((o === 'portrait' ? w : h) * d),
    height: Math.round((o === 'portrait' ? h : w) * d),
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${d}) and (orientation: ${o})`
  }))
}

function drawStartup(doc, img, s) {
  const canvas = doc.createElement('canvas')
  canvas.width = s.width
  canvas.height = s.height
  const c = canvas.getContext('2d')
  c.fillStyle = BAR_COLORS.yozora
  c.fillRect(0, 0, s.width, s.height)
  const size = Math.round(Math.min(s.width, s.height) * 0.3)
  c.imageSmoothingEnabled = false
  c.drawImage(img, Math.round((s.width - size) / 2), Math.round((s.height - size) / 2), size, size)
  const link = doc.createElement('link')
  link.rel = 'apple-touch-startup-image'
  link.media = s.media
  link.href = canvas.toDataURL('image/png')
  doc.head.appendChild(link)
  canvas.width = canvas.height = 0
}

/**
 * iPhone・iPad の Safari だけで、起動画面の絵を作って head に入れる（「ホーム画面に追加」のときに iOS が覚える）。
 * もうホーム画面から開いているときは作らない。できなくても画面は動く（本物の iPhone では未確認）。
 * 開いた直後の画面を止めないよう、少し後で（STARTUP_DELAY_MS）、1枚ずつ間を空けて作る。作ったら canvas のメモリを返す。
 */
const STARTUP_DELAY_MS = 4000
export function addStartupImages(win, doc, later = setTimeout) {
  try {
    const nav = win.navigator
    if (typeof nav?.standalone !== 'boolean' || nav.standalone) return false
    const shapes = startupShapes(win.screen, win.devicePixelRatio)
    const icon = doc.querySelector('link[rel="apple-touch-icon"]')?.href
    if (!shapes.length || !icon) return false
    const img = doc.createElement('img')
    img.onload = () => {
      shapes.forEach((s, i) => later(() => {
        try {
          drawStartup(doc, img, s)
        } catch {}
      }, i * 1000))
    }
    later(() => { img.src = icon }, STARTUP_DELAY_MS)
    return true
  } catch {
    return false
  }
}
