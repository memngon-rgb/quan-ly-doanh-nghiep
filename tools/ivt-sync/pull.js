/*
 * Đọc dữ liệu iPOS Inventory (CHỈ ĐỌC, không bấm lưu/xoá) và gửi sang máy dev (vite cổng 5173),
 * lưu vào mau-bao-cao/ivt-sync/. Dùng trong skill "cap-nhat-inventory":
 *   1. Mở đúng trang Inventory bằng navigate (đổi trang bằng router trong trang KHÔNG ăn).
 *   2. Dán toàn bộ tệp này vào javascript_tool trên tab đó.
 *   3. Gọi một hàm: __ivt.purchases(2026, 12) | __ivt.cost(2026, 12) | __ivt.recipes() | __ivt.items() | __ivt.manifest()
 *      Hàm chạy nền; hỏi __ivt.status() mỗi ~15 giây đến khi done=true.
 */
window.__ivt = (() => {
  const S = (window.__ivtState = window.__ivtState || { log: [], done: true, err: null, last: null })
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const pad = (n) => String(n).padStart(2, '0')
  const msVN = (y, m, d) => Date.UTC(y, m - 1, d) - 7 * 3600e3 // 0h giờ Việt Nam
  const log = (s) => S.log.push(new Date().toLocaleTimeString('vi-VN') + ' ' + s)
  const iso = (sec) => (sec ? new Date(sec * 1000).toISOString() : null)

  /** Tìm vm Vue thoả điều kiện: duyệt mọi phần tử DOM (cây $children bỏ sót một số bảng) */
  function findVm(pred) {
    for (const el of document.querySelectorAll('*')) {
      const v = el.__vue__
      if (v && pred(v)) return v
    }
    return null
  }
  async function waitVm(pred, ms = 30000) {
    const t0 = Date.now()
    for (;;) {
      const v = findVm(pred)
      if (v) return v
      if (Date.now() - t0 > ms) return null
      await sleep(500)
    }
  }
  async function waitLoaded(vm, ms = 90000) {
    const t0 = Date.now()
    await sleep(800)
    while (vm.m__loadingPage && Date.now() - t0 < ms) await sleep(700)
  }
  async function post(name, data) {
    const r = await fetch('http://127.0.0.1:5173/__ivt-sync/' + name, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(data) })
    if (!r.ok) throw new Error('Gửi ' + name + ' sang máy dev lỗi ' + r.status + ' (dev server 5173 đã chạy chưa?)')
  }
  function run(label, fn) {
    if (!S.done) return 'đang chạy việc khác: ' + S.last
    Object.assign(S, { log: [], done: false, err: null, last: label })
    fn().then(
      (msg) => { log(msg); S.done = true },
      (e) => { S.err = String((e && e.message) || e); log('LỖI: ' + S.err); S.done = true },
    )
    return 'đã bắt đầu: ' + label
  }

  /** Trang: /report/balance/report-detail-inventory-purchase-order (Báo cáo chi tiết nhập mua hàng) */
  async function purchases(y, m) {
    if (!/report-detail-inventory-purchase-order/.test(location.pathname)) throw new Error('Chưa mở trang Chi tiết nhập mua hàng')
    const from = msVN(y, m, 1)
    const to = (m === 12 ? msVN(y + 1, 1, 1) : msVN(y, m + 1, 1)) - 1
    const vm = await waitVm((v) => v.$data && 'm__listData' in v.$data && typeof v.getListData === 'function' && v.m__search)
    if (!vm) throw new Error('Không thấy bảng phiếu nhập')
    await waitLoaded(vm)
    vm.m__search.from_date = from
    vm.m__search.to_date = to
    vm.m__pageSize = 5000
    vm.m__page = 1
    await vm.getListData()
    await waitLoaded(vm)
    const L = vm.m__listData || []
    const bad = L.filter((x) => x.gr_date * 1000 < from || x.gr_date * 1000 > to).length
    if (bad) throw new Error(`Có ${bad} dòng ngoài tháng ${pad(m)}/${y}, bộ lọc không ăn`)
    const total = vm.m__countData
    if (typeof total === 'number' && total > L.length) throw new Error(`Chỉ tải ${L.length}/${total} dòng`)
    const seen = {}
    const rows = L.map((x) => {
      const k = x.gr_id + '|' + x.item_id
      seen[k] = (seen[k] || 0) + 1
      return {
        line_key: k + '|' + seen[k], gr_id: x.gr_id, gr_date: iso(x.gr_date),
        warehouse_id: x.to_warehouse_id, warehouse_name: x.to_warehouse_name, supplier_id: x.supplier_id, supplier_name: x.supplier_name,
        item_id: x.item_id, item_name: x.item_name, item_class: x.item_class_name, unit: x.unit_name, qty: x.quantity, price: x.price,
        main_unit: x.main_unit_name, main_qty: x.main_unit_qty, main_price: x.main_unit_price, amount: x.amount, vat: x.vat,
      }
    })
    await post(`purchases_${y}_${pad(m)}.json`, { month: `${y}-${pad(m)}-01`, rows })
    return `Phiếu nhập ${pad(m)}/${y}: ${rows.length} dòng`
  }

  /** Trang: /price-cost/calculate (Kế toán → Tính giá vốn). Chỉ đọc bảng, không bấm Chạy tính giá. */
  async function cost(y, m) {
    if (!/price-cost\/calculate/.test(location.pathname)) throw new Error('Chưa mở trang Tính giá vốn')
    const vm = await waitVm((v) => v.$options && v.$options.name === 'StockTaking' && typeof v.getListData === 'function' && v.m__search)
    if (!vm) throw new Error('Không thấy bảng Tính giá vốn')
    vm.m__search.date = msVN(y, m, 1)
    vm.m__pageSize = 5000
    vm.m__page = 1
    await vm.getListData()
    await sleep(800)
    const L = (vm.m__listData || []).filter((x) => x.avg_price || x.opening_qty || x.total_receipt_qty)
    if (!L.length) throw new Error(`Giá vốn ${pad(m)}/${y} trống`)
    let last = ''
    const rows = L.map((x) => {
      const at = iso(x.updated_at)
      if (at && at > last) last = at
      return {
        warehouse_id: x.warehouse_id, item_id: x.item_id, item_name: x.item_name, unit: x.unit_name,
        opening_qty: x.opening_qty, opening_value: x.opening_value, receipt_qty: x.total_receipt_qty, receipt_value: x.total_receipt_amount,
        avg_price: x.avg_price, source: (x.detail && x.detail.source) || null, computed_at: at,
        item_class: x.item_class_name || x.item_class_id || x.item_type_name || null,
      }
    })
    await post(`cost_${y}_${pad(m)}.json`, { month: `${y}-${pad(m)}-01`, computed_at: last || null, rows })
    return `Giá vốn ${pad(m)}/${y}: ${rows.length} dòng, Inventory tính lúc ${last ? new Date(last).toLocaleString('vi-VN') : '?'}`
  }

  /** Trang: /catalogs/recipe (Công thức chế biến) */
  async function recipes() {
    if (!/catalogs\/recipe/.test(location.pathname)) throw new Error('Chưa mở trang Công thức')
    const g = await waitVm((v) => v.m_gridApi && v.$parent && typeof v.$parent.getListData === 'function')
    if (!g) throw new Error('Không thấy bảng công thức')
    const p = g.$parent
    await waitLoaded(p)
    p.m__pageSize = 1000
    p.m__page = 1
    await p.getListData()
    await waitLoaded(p)
    await sleep(1500)
    const raw = []
    g.m_gridApi.forEachNode((n) => raw.push(n.data))
    const by = {}
    for (const r of raw) {
      if (!r || by[r.id]) continue
      by[r.id] = {
        recipe_id: r.id, code: r.code, item_id: r.item_id, item_name: r.item_name, unit: r.unit_name, channel: r.channel_name || null,
        from_date: r.from_date ? new Date(r.from_date * 1000 + 7 * 3600e3).toISOString().slice(0, 10) : null,
        warehouses: (r.warehouses || []).map((w) => w && w.warehouse_id).filter(Boolean),
        active: !!r.active && !r.is_expired && !r.deleted,
        lines: (r.recipe_details || []).map((d) => ({ id: d.item_id, name: d.item_name, unit: d.unit_name, qty: d.quantity })),
        ivt_created_at: iso(r.created_at),
        ivt_updated_at: iso(r.updated_at),
      }
    }
    const rows = Object.values(by)
    const total = p.m__countData
    if (rows.length < 100 || (typeof total === 'number' && total > rows.length)) throw new Error(`Chỉ đọc được ${rows.length}${typeof total === 'number' ? '/' + total : ''} công thức, dừng để không đánh dấu nhầm ngưng hoạt động`)
    await post('recipes.json', { rows })
    return `Công thức: ${rows.length}`
  }

  /** Trang: /catalogs/item (Danh mục hàng hoá) — mã hàng → loại hàng, để chia nhóm NVL / vật tư / hoá phẩm / CCDC / tài sản */
  async function items() {
    if (!/catalogs\/item/.test(location.pathname)) throw new Error('Chưa mở trang Danh mục hàng hoá')
    const vm = await waitVm((v) => v.$data && 'm__listData' in v.$data && typeof v.getListData === 'function')
    if (!vm) throw new Error('Không thấy bảng hàng hoá')
    await waitLoaded(vm)
    vm.m__pageSize = 5000
    vm.m__page = 1
    await vm.getListData()
    await waitLoaded(vm)
    const L = vm.m__listData || []
    const c = vm.m__countData
    const total = typeof c === 'number' ? c : c && (c.total ?? c.count ?? c.all)
    if (typeof total === 'number' && total > L.length) throw new Error(`Chỉ tải ${L.length}/${total} hàng hoá`)
    // cùng cách ghi với phiếu nhập: loại hàng = tên loại (NVLBT_BM, HPVS, TSCDST…)
    const rows = L.map((x) => ({ item_id: x.item_id, item_name: x.item_name, item_class: x.item_class_name || null, item_class_id: x.item_class_id || null, type: x.type ?? null }))
    await post('items.json', { rows })
    return `Hàng hoá: ${rows.length}, có loại hàng ${rows.filter((r) => r.item_class).length}`
  }

  async function manifest(costRunAt) {
    await post('manifest.json', { ran_at: new Date().toISOString(), cost_run_at: costRunAt || null })
    return 'Đã ghi manifest'
  }

  return {
    purchases: (y, m) => run(`purchases ${m}/${y}`, () => purchases(y, m)),
    cost: (y, m) => run(`cost ${m}/${y}`, () => cost(y, m)),
    recipes: () => run('recipes', recipes),
    items: () => run('items', items),
    manifest: (at) => run('manifest', () => manifest(at)),
    status: () => JSON.stringify({ done: S.done, err: S.err, last: S.last, log: S.log }),
  }
})()
'đã nạp __ivt'
