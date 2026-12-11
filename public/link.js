// 着せ替えの色の一覧（右の棚・大きい画面・裏方が使う）。
// ここでは window や document に触らない（裏方・テストからも読めるように）。

/** 着せ替えの色（設定の値）と、画面に出す名前。最初は夜空。 */
export const THEMES = Object.freeze([
  Object.freeze({ id: 'yozora', label: '夜空' }),
  Object.freeze({ id: 'umi', label: '🌊海' }),
  Object.freeze({ id: 'mori', label: '森' }),
  Object.freeze({ id: 'akagane', label: '赤銅' }),
  Object.freeze({ id: 'kami', label: '古い紙' })
])
export const DEFAULT_THEME = 'yozora'
export const themeOf = (x) => (THEMES.some((t) => t.id === x) ? x : DEFAULT_THEME)

