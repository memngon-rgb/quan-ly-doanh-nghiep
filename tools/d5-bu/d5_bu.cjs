#!/usr/bin/env node
/**
 * d5_bu.cjs — kiểm và ghi bù D5 lên web. Lớp dự phòng cho apps-script/MEM_WEB_SYNC.gs.
 * Dùng chính các hàm tính và ghi trong MEM_WEB_SYNC.gs, nên hai bên không thể tính khác nhau.
 *
 *   node d5_bu.cjs kiem [số ngày=14]          chỉ đọc: ngày nào thiếu phần nào
 *   node d5_bu.cjs bu <yyyy-mm-dd> <file.xlsx> so file D5 với web, chỉ ghi phần đang thiếu hoặc lệch, đọc lại
 *
 * Dòng cuối luôn là "KET_QUA {json}". Mã thoát: 0 = đủ, 2 = còn thiếu, 1 = lỗi.
 * Không cần khoá nếu proxy tự gắn; chạy nơi khác thì đặt biến SB_WEB_KEY.
 * Cần có sẵn: node, curl, unzip.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), { execFileSync } = require('child_process')
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../apps-script/MEM_WEB_SYNC.gs'), 'utf8'))

// ---- thay các dịch vụ của Google bằng curl / unzip ----
globalThis.memWEB_req_ = function (method, p, body, prefer) {
  const a = ['-sS', '--max-time', '60', '-w', '\n%{http_code}', '-X', method.toUpperCase(), MEMWEB.URL + '/rest/v1/' + p]
  const key = process.env.SB_WEB_KEY
  if (key) a.push('-H', 'apikey: ' + key, '-H', 'Authorization: Bearer ' + key)
  if (prefer) a.push('-H', 'Prefer: ' + prefer)
  if (body) a.push('-H', 'Content-Type: application/json', '--data-binary', '@-')
  const o = execFileSync('curl', a, { input: body ? JSON.stringify(body) : '', maxBuffer: 1 << 29 }).toString()
  const i = o.lastIndexOf('\n'), code = +o.slice(i + 1), txt = o.slice(0, i)
  if (code < 200 || code >= 300) throw new Error(method + ' ' + p.split('?')[0] + ' trả ' + code + ': ' + txt.slice(0, 300))
  return txt ? JSON.parse(txt) : null
}
globalThis.memWEB_giaiNen_ = function (file) {
  const out = {}
  for (const n of execFileSync('unzip', ['-Z1', file]).toString().split('\n'))
    if (n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n)) out[n] = execFileSync('unzip', ['-p', file, n], { maxBuffer: 1 << 29 }).toString()
  return out
}
globalThis.memWEB_homNay_ = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)

const PHAN = [ // [tên, bảng, cột tiền, cột ngày, thứ tự = phần còn lại của khoá chính]
  ['kênh', 'fin_daily_channels', 'net', 'sale_date', 'channel'],
  ['thanh toán', 'fin_daily_payments', 'amount', 'pay_date', 'method'],
  ['theo giờ', 'fin_hourly_sales', 'net', 'sale_date', 'hour,channel'],
  ['theo món', 'fin_item_sales', 'revenue', 'sale_date', 'source,item_code'],
  ['từng dòng', 'fin_d05_lines', 'net', 'sale_date', 'line_no'],
]
const chuaCoBang = (e) => /PGRST205|42P01/.test(String(e))
function docHet(q) {
  const out = []
  for (;;) { const r = memWEB_get_(q + '&limit=1000&offset=' + out.length); out.push(...r); if (r.length < 1000) return out }
}
/** So từng phần trên web với doanh thu ngày, theo từng chi nhánh. → { ngay: [phần thiếu] } và danh sách bảng chưa tạo */
function kiem(tu, den) {
  const thieu = {}, chuaBang = [], ngayCo = {}
  const them = (d, p) => { (thieu[d] = thieu[d] || []).includes(p) || thieu[d].push(p) }
  for (const r of docHet(`fin_daily_sales?select=sale_date,branch_id,revenue&sale_date=gte.${tu}&sale_date=lte.${den}&order=sale_date,branch_id`)) (ngayCo[r.sale_date] = ngayCo[r.sale_date] || {})[r.branch_id] = r.revenue
  for (let d = tu; d <= den; d = memWEB_congNgay_(d, 1)) if (!ngayCo[d]) them(d, 'doanh thu ngày')
  for (const [ten, bang, cot, cotNgay, khoa] of PHAN) {
    const tong = {}
    try {
      for (const r of docHet(`${bang}?select=${cotNgay},branch_id,${cot}&${cotNgay}=gte.${tu}&${cotNgay}=lte.${den}&order=${cotNgay},branch_id,${khoa}`)) {
        const k = r[cotNgay] + r.branch_id, x = tong[k] = tong[k] || { n: 0, t: 0 }
        x.n++; x.t += Number(r[cot])
      }
    } catch (e) { if (!chuaCoBang(e)) throw e; chuaBang.push(bang); continue }
    for (const d in ngayCo) for (const b in ngayCo[d]) {
      const rev = ngayCo[d][b], x = tong[d + b] || { n: 0, t: 0 }
      const choPhep = ten === 'theo giờ' ? Math.abs(rev) * 0.05 + 10 : Math.max(10, x.n) // giờ: script cho ≤ 5% không đọc được giờ
      if ((!x.n && rev) || Math.abs(x.t - rev) > choPhep) them(d, ten)
    }
  }
  return { thieu, chuaBang }
}

function bu(ngay, file) {
  if (!/^\d{4}-\d\d-\d\d$/.test(ngay || '') || !file || !fs.existsSync(file)) throw new Error('cách dùng: bu <yyyy-mm-dd> <file.xlsx>')
  const t = memWEB_tinh_(memWEB_docSheets_(memWEB_giaiNen_(file)), ngay)
  if (t.loi) throw new Error('D5 ' + ngay + ' tính ra lệch, không ghi: ' + t.loi)
  const ten = Object.keys(t.stores)
  if (!ten.length) return { ngay, nghi: true, thieu: [], ghi: 'file rỗng, không ghi gì' }
  const br = memWEB_get_('branches?select=id,name'), id = {}
  for (const x of ten) if (!(id[x] = memWEB_khopChiNhanh_(x, br))) throw new Error('không tìm thấy chi nhánh cho "' + x + '"')
  const w = memWEB_docWeb_(ngay), truoc = kiem(ngay, ngay)
  const lech = ten.some((x) => { const s = w.sales.find((r) => r.branch_id === id[x]); return !s || Math.abs(s.revenue - t.stores[x].revenue) >= 1 || s.orders !== t.stores[x].orders })
  const can = truoc.thieu[ngay] || [], msg = []
  if (lech || can.some((p) => ['doanh thu ngày', 'kênh', 'thanh toán'].includes(p))) {
    msg.push(memWEB_ghiNgay_(ngay, { getBlob: () => file }).msg) // số ngày thiếu hoặc khác file: ghi lại cả ngày
  } else {
    if (can.includes('theo giờ')) msg.push(memWEB_ghiGio_(ngay, t, id).msg)
    if (can.includes('theo món')) msg.push(memWEB_ghiMon_(ngay, t, id).msg)
    if (can.includes('từng dòng')) msg.push(memWEB_ghiDong_(ngay, t, id).msg)
  }
  const sau = kiem(ngay, ngay), w2 = memWEB_docWeb_(ngay), con = sau.thieu[ngay] || []
  for (const x of ten) { const s = w2.sales.find((r) => r.branch_id === id[x]); if (!s || Math.abs(s.revenue - t.stores[x].revenue) >= 1) con.push('doanh thu khác file D5: ' + x) }
  return { ngay, doanh_thu: Object.fromEntries(ten.map((x) => [x.split('-').pop().trim(), t.stores[x].revenue])), ghi: msg.join('') || 'không cần ghi', thieu: con, chua_co_bang: sau.chuaBang }
}

try {
  const [lenh, a, b] = process.argv.slice(2)
  let kq
  if (lenh === 'kiem') {
    const n = Math.max(1, parseInt(a || '14', 10)), den = memWEB_congNgay_(memWEB_homNay_(), -1), tu = memWEB_congNgay_(den, 1 - n)
    const k = kiem(tu, den)
    kq = { tu, den, thieu: k.thieu, chua_co_bang: k.chuaBang }
  } else if (lenh === 'bu') kq = bu(a, b)
  else throw new Error('lệnh: kiem [số ngày] | bu <yyyy-mm-dd> <file.xlsx>')
  console.log('KET_QUA ' + JSON.stringify(kq))
  process.exitCode = (Array.isArray(kq.thieu) ? kq.thieu.length : Object.keys(kq.thieu).length) || kq.chua_co_bang?.length ? 2 : 0
} catch (e) { console.log('KET_QUA ' + JSON.stringify({ loi: String(e.message || e) })); process.exitCode = 1 }
