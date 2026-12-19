// STUB: subagent "report" sẽ thay toàn bộ file này. Giữ đúng chữ ký trong types.ts.
import type { BuildDailyReport, ChannelGroup } from './types'
export const channelGroup: ChannelGroup = (raw) => ({ key: raw, label: raw, isB2B: raw.toUpperCase() === 'B2B' })
export const buildDailyReport: BuildDailyReport = () => { throw new Error('report.ts chưa làm') }
