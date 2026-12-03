export type Side = 'long' | 'short'
export type SizeMode = 'margin' | 'qty'

export interface ImageRef {
  path: string
  caption: string
}

export interface Trade {
  kind: 'trade'
  id: string
  symbol: string
  side: Side
  /** 로컬 시각 'YYYY-MM-DDTHH:mm' */
  entryAt: string
  /** 비어 있으면 보유 중 */
  exitAt: string | null
  entryPrice: number | null
  exitPrice: number | null
  /** 나스닥 선물에만 둔다. 없으면 코인 선물 (기존 기록이 바뀌지 않게) */
  market?: 'nasdaq'
  /** 나스닥 선물: 계약당 1포인트의 금액(USD) */
  pointValue?: number
  leverage: number
  sizeMode: SizeMode
  /** margin: 증거금(USDT), qty: 코인 수량 (나스닥은 qty = 계약 수) */
  size: number | null
  /** 낸 수수료 합계 (USDT, 양수) */
  fee: number
  /** 펀딩비. 받았으면 +, 냈으면 - */
  funding: number
  /** 거래소의 실현손익을 직접 적은 값. 있으면 계산값 대신 사용 */
  pnlManual: number | null
  setups: string[]
  emotions: string[]
  mistakes: string[]
  followedRules: boolean | null
  reason: string
  review: string
  lesson: string
  images: ImageRef[]
  createdAt: string
  updatedAt: string
  deleted?: boolean
}

export interface DayNote {
  kind: 'day'
  /** 'YYYY-MM-DD' */
  id: string
  text: string
  images: ImageRef[]
  updatedAt: string
  deleted?: boolean
}

export type PnlColors = 'kr' | 'global'

export interface Settings {
  kind: 'settings'
  id: 'settings'
  setups: string[]
  emotions: string[]
  mistakes: string[]
  pnlColors: PnlColors
  /** MNQ 계약당 왕복 수수료 (USD) */
  mnqFee?: number
  updatedAt: string
  deleted?: boolean
}

export type JournalRecord = Trade | DayNote | Settings

export const DEFAULT_SETTINGS: Settings = {
  kind: 'settings',
  id: 'settings',
  setups: ['돌파', '눌림목', '추세 추종', '역추세', '지지·저항', '박스권', '뉴스·이벤트'],
  emotions: ['평온', '확신', '불안', 'FOMO', '조급', '복수심', '과신'],
  mistakes: ['손절 미준수', '추격 진입', '과한 레버리지', '조기 익절', '물타기', '계획 없는 진입', '과매매'],
  pnlColors: 'global',
  updatedAt: '1970-01-01T00:00:00.000Z',
}
