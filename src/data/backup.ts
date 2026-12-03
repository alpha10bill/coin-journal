import { IMAGE_PATH_RE, normalizeRecord } from '../lib/records.ts'
import type { JournalRecord } from '../lib/types.ts'

export function parseBackup(text: string): { records: JournalRecord[]; images: { path: string; base64: string }[] } {
  let raw: { app?: unknown; records?: unknown; images?: unknown }
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('JSON 파일이 아니에요. 이 앱에서 내려받은 백업 파일을 골라 주세요.')
  }
  if (raw?.app !== 'coin-journal' || !Array.isArray(raw.records)) {
    throw new Error('매매일지 백업 파일이 아니에요. 이 앱에서 내려받은 파일을 골라 주세요.')
  }
  const records = raw.records.map(normalizeRecord).filter((r): r is JournalRecord => r !== null)
  const images = Array.isArray(raw.images)
    ? raw.images.filter((i) => i && IMAGE_PATH_RE.test(i.path) && typeof i.base64 === 'string')
    : []
  return { records, images }
}
