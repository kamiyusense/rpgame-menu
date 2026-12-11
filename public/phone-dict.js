// スマホの言葉の辞書を、使う言葉の1つだけ読む係（画面・通信には触らない。読み方は load で渡す）。
//   ・同じ辞書を重ねて読まない。待つのは waitMs まで（待つのをやめても、始めた読み込みは続けて使う。待つのは1つの読み込みにつき1回）。
//   ・別の URL（何回目か＝n）で読み直すのは、読み込みが失敗したときと、staleMs たっても終わらないときだけ。
//   ・待つのをやめたあとで届いたら late(lang) を呼ぶ（描き直すため）。
export function dictLoader({ load, has, add, late = () => {}, waitMs = 6000, staleMs = 60_000, now = () => Date.now() }) {
  const jobs = new Map()
  const tries = new Map()
  return (lang) => {
    if (!lang || has(lang)) return Promise.resolve()
    const old = jobs.get(lang)
    if (old && now() - old.at < staleMs) return old.gaveUp ? Promise.resolve() : old.wait
    const n = tries.get(lang) ?? 0
    tries.set(lang, n + 1)
    const job = { at: now(), gaveUp: false, wait: null }
    jobs.set(lang, job)
    const done = Promise.resolve()
      .then(() => load(lang, n))
      .then((dict) => {
        add(lang, dict)
        if (job.gaveUp) late(lang)
      })
      .catch(() => {})
      .finally(() => {
        if (jobs.get(lang) === job) jobs.delete(lang)
      })
    let timer = 0
    const limit = new Promise((ok) => {
      timer = setTimeout(() => {
        job.gaveUp = true
        ok()
      }, waitMs)
    })
    job.wait = Promise.race([done, limit]).finally(() => clearTimeout(timer))
    return job.wait
  }
}
