// Cập nhật số đo tay một ngày: npm run metrics -- 2026-12-25
import { must, db } from './db.js'
import { updateMetrics } from './summary.js'
import { vnDay } from './time.js'

const day = process.argv[2] || vnDay(Date.now())
const st = await must('đọc trạng thái', db.from('cs_zalo_status').select('own_uid').eq('id', 1).single())
console.log(`${day}: cập nhật ${await updateMetrics(day, st.own_uid)} nhóm`)
