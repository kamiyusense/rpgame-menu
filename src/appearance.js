import { themeOf } from '../public/link.js'

// public/party.css の着せ替えの色。CSS の色と同じにしておく。
const RPG_COLORS = {
  yozora: { bg: '#0c0a14', win1: '#7a68c8', winm: '#5a4aa6', win2: '#43378c', text: '#f4f1ff', dim: '#b9b1dc', label: '#8fe3d0', edge2: '#7a6bc0' },
  umi: { bg: '#020814', win1: '#5f97df', winm: '#2f5c9c', win2: '#143064', text: '#f4f1ff', dim: '#c4d6ee', label: '#bff0ff', edge2: '#6f9fdc' },
  mori: { bg: '#08110c', win1: '#6aaa80', winm: '#4f8d66', win2: '#3a7352', text: '#f4f1ff', dim: '#c0d8c2', label: '#ffd98a', edge2: '#6fa57f' },
  akagane: { bg: '#140a08', win1: '#c67a52', winm: '#a85d3a', win2: '#8a4628', text: '#f4f1ff', dim: '#e6c3ae', label: '#ffcf6b', edge2: '#c07a4f' },
  kami: { bg: '#e9e1cf', win1: '#fffdf6', winm: '#f6edd5', win2: '#e6d4a8', text: '#2b241b', dim: '#6b5c48', label: '#2f7a6a', edge2: '#9c8463' }
}

const channels = (color) => color.slice(1).match(/../g).map((part) => parseInt(part, 16))
function tint(from, to, amount) {
  const target = channels(to)
  return '#' + channels(from).map((channel, i) => Math.round(channel + (target[i] - channel) * amount).toString(16).padStart(2, '0')).join('')
}

function luminance(color) {
  const srgb = channels(color).map((channel) => channel / 255)
  const [r, g, b] = srgb.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** 背景に合わせ、元の色を残せる限り残しながら文字の明るさを調整する。 */
function legibleOn(background) {
  const surface = luminance(background) + 0.05
  const contrast = (color) => {
    const light = luminance(color) + 0.05
    return Math.max(light, surface) / Math.min(light, surface)
  }
  const anchor = 1.05 / surface > surface / 0.05 ? '#ffffff' : '#000000'
  return (color) => {
    if (contrast(color) >= 4.5) return color
    let low = 0
    let high = 256
    while (high - low > 1) {
      const mid = (low + high) >> 1
      if (contrast(tint(color, anchor, mid / 256)) >= 4.5) high = mid
      else low = mid
    }
    return tint(color, anchor, high / 256)
  }
}

const ANSI = {
  dark: { red: '#ff929d', green: '#7be08a', yellow: '#ffce84', blue: '#88c8ff', magenta: '#d7baff', brightBlack: '#b4b2c7', brightRed: '#ffb1b9', brightGreen: '#a4f3b4', brightYellow: '#ffe6a5', brightBlue: '#afd9ff', brightMagenta: '#e9d5ff' },
  light: { red: '#8d1b2a', green: '#21613a', yellow: '#755000', blue: '#1d5192', magenta: '#70358b', brightBlack: '#665749', brightRed: '#931e33', brightGreen: '#1b633d', brightYellow: '#774800', brightBlue: '#124c8a', brightMagenta: '#73317d' }
}

export function windowColorsFor(theme) {
  const { win1, winm, win2 } = RPG_COLORS[themeOf(theme)]
  return { win1, winm, win2 }
}

/** アプリと端末に同じ着せ替えを渡す。Orca のテーマファイルと同じ形。 */
export function appearanceFor(theme) {
  const id = themeOf(theme)
  const p = RPG_COLORS[id]
  const base = id === 'kami' ? 'light' : 'dark'
  const light = base === 'light'
  const background = light ? p.bg : tint('#000000', p.win2, 0.74)
  const sidebar = light ? tint(p.bg, p.win2, 0.16) : p.win2
  const editor = light ? tint(p.bg, p.win1, 0.7) : tint(background, p.win2, 0.35)
  const muted = light ? tint(p.bg, p.win2, 0.42) : tint(p.win2, p.winm, 0.08)
  const selected = light ? tint(p.bg, p.win2, 0.76) : tint(p.win2, p.winm, 0.24)
  const primary = light ? '#27675a' : p.label
  const primaryText = light ? '#fffdf6' : background
  const ring = light ? primary : tint(p.win1, primary, 0.85)
  const ansi = ANSI[base]
  const textColor = legibleOn(editor)
  const terminalColors = {
    ...ansi,
    black: light ? '#2b241b' : '#9694a8',
    white: light ? '#554a3d' : p.text,
    brightWhite: light ? '#6e6052' : '#ffffff',
    cyan: primary,
    brightCyan: light ? '#185448' : tint(primary, '#ffffff', 0.25)
  }
  const app = { base, tokens: {
    '--background': background, '--foreground': p.text, '--editor-surface': editor,
    '--card': muted, '--card-foreground': p.text, '--popover': muted, '--popover-foreground': p.text,
    '--primary': primary, '--primary-foreground': primaryText,
    '--secondary': muted, '--secondary-foreground': p.text, '--muted': muted, '--muted-foreground': light ? p.dim : p.text,
    '--accent': selected, '--accent-foreground': p.text, '--border': p.edge2, '--input': p.edge2, '--ring': ring,
    '--sidebar': sidebar, '--sidebar-foreground': p.text, '--sidebar-accent': selected,
    '--sidebar-accent-foreground': p.text, '--sidebar-border': p.edge2, '--sidebar-ring': ring
  }, tokenColors: [
    { scope: 'comment', settings: { foreground: textColor(p.dim), fontStyle: 'italic' } },
    { scope: 'keyword', settings: { foreground: textColor(ansi.magenta) } },
    { scope: 'string', settings: { foreground: textColor(ansi.green) } },
    { scope: 'constant.numeric', settings: { foreground: textColor(ansi.yellow) } },
    { scope: 'entity.name.function', settings: { foreground: textColor(ansi.blue) } }
  ] }
  const terminal = { schemaVersion: 1, mode: base, terminal: {
    background: editor, foreground: textColor(p.text), cursor: primary, selectionBackground: selected,
    ...Object.fromEntries(Object.entries(terminalColors).map(([key, color]) => [key, textColor(color)]))
  } }
  return { app, terminal }
}

/** 読んだ版のままなら適用。競合のときだけ、読み直してもう一度試す。 */
export async function publishAppearance(host, theme) {
  const colors = appearanceFor(theme)
  const app = JSON.stringify(colors.app)
  const terminal = JSON.stringify(colors.terminal)
  for (let attempt = 0; attempt < 2; attempt++) {
    const { revision } = await host.call('appearance.read')
    try {
      return await host.call('appearance.apply', { expectedRevision: revision, app, terminal })
    } catch (error) {
      if (error?.code !== 'conflict' || attempt === 1) throw error
    }
  }
}
