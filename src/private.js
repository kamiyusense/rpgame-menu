// Mac・Linux で、秘密（スマホのつなぐ鍵・つないだ機器のセッション）を置く場所を、本人だけが読めるようにする。
// 鍵とセッションは Orca の保存場所（plugins-data/<このプラグイン>/storage.json）に入る。ファイルは Orca が書き、書くたびに作り直すことがあるので、
// ファイル（0600）だけでなく、このプラグイン専用のフォルダ（0700）も閉じる。ほかのプラグイン・Orca 本体のフォルダには触らない。
// Windows では何もしない（%APPDATA% はもともと本人だけの場所）。本物の Mac・Linux では未確認。
import * as realFs from 'node:fs/promises'
import { posix } from 'node:path'

export const PRIVATE_DIR_MODE = 0o700
export const PRIVATE_FILE_MODE = 0o600

/**
 * file（storage.json）と、その入れ物のフォルダの権限を本人だけにする。変えたら true。
 * 次のときは触らない：Windows・フォルダの名前が dirName と違う・リンク・ふつうのフォルダでない・持ち主が自分でない。
 * 失敗しても投げない（保存は続ける）。
 */
export async function keepPrivate(file, dirName, { platform = process.platform, fs = realFs, uid = process.getuid?.() } = {}) {
  if (platform === 'win32' || typeof file !== 'string' || !file.startsWith('/') || !dirName) return false
  const dir = posix.dirname(file)
  if (posix.basename(dir) !== dirName || posix.basename(posix.dirname(dir)) !== 'plugins-data') return false
  const mine = async (p, want) => {
    const s = await fs.lstat(p)
    return s[want]() && (uid === undefined || s.uid === uid)
  }
  let done = false
  try {
    if (!(await mine(dir, 'isDirectory'))) return false
    await fs.chmod(dir, PRIVATE_DIR_MODE)
    done = true
    if (await mine(file, 'isFile')) await fs.chmod(file, PRIVATE_FILE_MODE)
  } catch {}
  return done
}

/**
 * 閉じる係。now()＝今すぐ閉じる。閉じられなかったら（フォルダがまだ無いなど）、retry() が呼ばれるたびに max 回までやり直す。
 * close は「閉じられたか」を返す（keepPrivate）。投げない。
 */
export function privateKeeper(close, max = 3) {
  let left = 0
  let busy = false
  const run = async () => {
    if (busy) return
    busy = true
    try {
      if (await close()) left = 0
    } catch {
    } finally {
      busy = false
    }
  }
  return {
    now: () => {
      left = max
      return run()
    },
    retry: async () => {
      if (left <= 0 || busy) return
      left--
      await run()
    }
  }
}
