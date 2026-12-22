/**
 * MEM_WEB_SYNC.gs — đưa doanh thu D5 lên web Mềm Workspace
 * (Supabase cvzbpqhncnygmdndliks, bảng fin_daily_sales, fin_daily_channels, fin_daily_payments
 *  fin_hourly_sales — theo giờ, cần 0050_hourly_sales.sql; fin_item_sales — theo món;
 *  fin_d05_lines — TỪNG DÒNG của D5, cần 0054_d05_day_du.sql).
 *
 * QUY TẮC: LẤY ĐỦ D5. Một ngày chỉ được đánh dấu xong khi CẢ 6 phần (ngày, kênh, PTTT, giờ, món, từng dòng)
 * đã ghi, đọc lại và khớp tổng D5. Thiếu phần nào thì ghi log "THIẾU", tự thử lại sau 6 giờ trong 7 ngày,
 * và trang Marketing hiện cảnh báo ngày thiếu. Cột lạ iPOS mới thêm được giữ ở fin_d05_lines.extra.
 *
 * Đây là TỆP MỚI, không sửa hàm cũ nào. Không tạo trigger mới:
 * thêm đúng 1 dòng vào cuối hàm memOS2_runV04 (trigger 15 phút đang chạy):
 *     try { memWEB_tuDong(); } catch (e) { console.log('WEB D5 lỗi: ' + e); }
 *
 * Script Properties (Thuận tự dán):
 *   SB_WEB_KEY = khoá sb_secret_… của project WEB (khác SB_KEY của cowork)
 *   SB_WEB_BAT = 1 (bật) / 0 (tắt) — chạy memWEB_bat() hoặc memWEB_tat()
 *
 * Hàm chạy tay:
 *   memWEB_chayLai('2026-12-11')    ghi lại một ngày
 *   memWEB_chayCaThang('2026-12')   ghi cả tháng (bỏ trống = tháng này)
 *   memWEB_thu2Luot('2026-12-11')   chạy 2 lượt, chứng minh không sinh dòng trùng
 *
 * Nạp lịch sử doanh thu theo giờ (fin_hourly_sales) từ các file D5 cũ trên Drive, chạy lần lượt:
 *   memWEB_chayCaThang('2026-10')
 *   memWEB_chayCaThang('2026-11')
 *   memWEB_chayCaThang('2026-12')
 * (ghi lại cả số theo ngày — y hệt số cũ, không sinh dòng trùng.)
 *
 * Luật tính (đã đối chiếu D5 với A02 và B03 ngày 01–09/12/2026: khớp từng đồng, từng hoá đơn):
 *   doanh thu (revenue) = cộng "Tổng tiền"      gross = cộng "Thành tiền"
 *   orders = số hoá đơn khác nhau (kể cả hoá đơn 0đ, giống A02)
 *   kênh = cột "Nguồn" giữ nguyên tên (TẠI CHỖ, GRAB, SHOPEEFOOD NEW…) giống B03
 *   discount của kênh = Giảm giá + Chiết khấu (giống B03)
 *   PTTT = cột "PTTT" giữ nguyên tên (Tiền mặt, Momo QR đa năng, Grab Moca…), cộng "Tổng tiền", đếm hoá đơn
 *     (đã đối chiếu với báo cáo PTTT iPOS ngày 13–14/12/2026: khớp từng đồng, từng hoá đơn)
 *   Không ghi "Tên khách" và "Số điện thoại"; dãy số giống số điện thoại trong ghi chú được che.
 *   món = cộng theo Nguồn + Mã hàng; dòng không có mã vẫn giữ, mã là KHONG_MA:<tên món>
 *
 * Theo giờ (fin_hourly_sales, chỉ THÊM, không bao giờ làm hỏng phần ghi theo ngày):
 *   giờ của dòng = giờ trong cột "Ngày" ('dd/mm/yyyy HH:mm[:ss]'); nếu cột đó không có giờ thì thử cột
 *   "Giờ"/"Thời gian"… nếu file có. Không đọc được giờ thì KHÔNG đoán: bỏ dòng đó khỏi phần theo giờ.
 *   net = cộng "Tổng tiền"; orders = số hoá đơn, một hoá đơn tính vào giờ của dòng đầu tiên có giờ.
 *   Bỏ phần theo giờ của cả ngày (ghi chú vào log) nếu > 5% doanh thu ngày không có giờ,
 *   hoặc cộng các giờ của một cửa hàng lệch tổng (phần có giờ) từ 10đ trở lên.
 *   Ghi: xoá fin_hourly_sales của các chi nhánh trong ngày đó rồi ghi lại, SAU KHI số theo ngày đã ghi và đọc lại khớp.
 */

var MEMWEB = {
  URL: 'https://cvzbpqhncnygmdndliks.supabase.co',
  FOLDER: '1i7dsar0IdjAXfG68ppE2ss2MO7rvGuCt', // RAW_D5_HANG_NGAY
  TZ: 'Asia/Ho_Chi_Minh',
  SO_NGAY_QUET: 7,   // mỗi lượt xem lại 7 ngày gần nhất, ngày nào có file mới thì ghi
  NGUON: 'd05',
  LOG: 'WEB_DA_GHI_V2',    // đổi tên khoá này = ghi lại 7 ngày gần nhất theo quy tắc mới
  SO_NGAY_MOI_LUOT: 2,     // tối đa số ngày ghi trong 1 lượt trigger, tránh quá giờ chạy
  THU_LAI_GIO: 6,          // ngày còn thiếu phần: thử lại sau số giờ này
};

// ---------------- bật / tắt ----------------
function memWEB_bat() { PropertiesService.getScriptProperties().setProperty('SB_WEB_BAT', '1'); console.log('Đã BẬT ghi D5 lên web'); }
function memWEB_tat() { PropertiesService.getScriptProperties().setProperty('SB_WEB_BAT', '0'); console.log('Đã TẮT ghi D5 lên web'); }

// ---------------- chạy tự động (gọi từ memOS2_runV04) ----------------
function memWEB_tuDong() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('SB_WEB_BAT') !== '1' || !p.getProperty('SB_WEB_KEY')) return;
  var log = JSON.parse(p.getProperty(MEMWEB.LOG) || '{}');
  var homNay = memWEB_homNay_(), daGhi = 0, bayGio = new Date().getTime();
  for (var k = 1; k <= MEMWEB.SO_NGAY_QUET && daGhi < MEMWEB.SO_NGAY_MOI_LUOT; k++) {
    var ngay = memWEB_congNgay_(homNay, -k);
    var f = memWEB_timFile_(ngay);
    if (!f || log[ngay] === f.getName()) continue; // chưa có file, hoặc file này đã ghi ĐỦ rồi
    var cu = String(log[ngay] || '').split('|'); // 'THIEU|<lúc thử>|<tên file>'
    if (cu[0] === 'THIEU' && cu[2] === f.getName() && bayGio - Number(cu[1]) < MEMWEB.THU_LAI_GIO * 3600000) continue;
    var kq = memWEB_ghiNgay_(ngay, f);
    daGhi++;
    console.log(kq.msg);
    log[ngay] = kq.ok ? f.getName() : 'THIEU|' + bayGio + '|' + f.getName();
  }
  var keys = Object.keys(log).sort();
  while (keys.length > 60) delete log[keys.shift()];
  p.setProperty(MEMWEB.LOG, JSON.stringify(log));
}

// ---------------- chạy tay ----------------
function memWEB_chayLai(ngay) {
  var f = memWEB_timFile_(ngay);
  if (!f) { console.log('Không thấy file D5 ngày ' + ngay); return; }
  var kq = memWEB_ghiNgay_(ngay, f);
  console.log(kq.msg);
  if (kq.ok) memWEB_danhDau_(ngay, f.getName());
  return kq;
}

function memWEB_chayCaThang(thang) {
  var homNay = memWEB_homNay_();
  thang = thang || homNay.slice(0, 7);
  var n = 0, loi = [];
  for (var d = 1; d <= 31; d++) {
    var ngay = thang + '-' + (d < 10 ? '0' : '') + d;
    if (ngay >= homNay) break;
    if (memWEB_congNgay_(ngay, 0).slice(0, 7) !== thang) break; // quá cuối tháng
    var f = memWEB_timFile_(ngay);
    if (!f) { loi.push(ngay + ' (không có file)'); continue; }
    var kq = memWEB_ghiNgay_(ngay, f);
    console.log(kq.msg);
    if (kq.ok) { n++; memWEB_danhDau_(ngay, f.getName()); } else loi.push(ngay);
  }
  console.log('Xong tháng ' + thang + ': ghi ' + n + ' ngày' + (loi.length ? '; chưa ghi: ' + loi.join(', ') : ''));
}

function memWEB_thu2Luot(ngay) {
  var f = memWEB_timFile_(ngay);
  if (!f) { console.log('Không thấy file D5 ngày ' + ngay); return; }
  var k1 = memWEB_ghiNgay_(ngay, f); console.log('Lượt 1: ' + k1.msg);
  var a = memWEB_docWeb_(ngay);
  var k2 = memWEB_ghiNgay_(ngay, f); console.log('Lượt 2: ' + k2.msg);
  var b = memWEB_docWeb_(ngay);
  var giong = JSON.stringify(a) === JSON.stringify(b);
  console.log((k1.ok && k2.ok && giong ? 'ĐẠT' : 'KHÔNG ĐẠT') + ': lượt 1 có ' + a.sales.length + ' dòng cửa hàng, '
    + a.channels.length + ' dòng kênh; lượt 2 có ' + b.sales.length + ' và ' + b.channels.length + (giong ? ', số liệu y hệt.' : ', SỐ LIỆU KHÁC NHAU.'));
}

// ---------------- ghi một ngày ----------------
function memWEB_ghiNgay_(ngay, file) {
  try {
    var t = memWEB_tinh_(memWEB_docSheets_(memWEB_giaiNen_(file.getBlob())), ngay);
    if (t.loi) return { ok: false, msg: 'D5 ' + ngay + ' tính ra lệch, chưa ghi lên web: ' + t.loi };
    var tenCH = Object.keys(t.stores);
    if (!tenCH.length) return { ok: true, msg: 'D5 ' + ngay + ': nghỉ bán (file rỗng), không ghi gì lên web' };

    var branches = memWEB_get_('branches?select=id,name');
    var sales = [], chans = [], pays = [], idCH = {};
    for (var i = 0; i < tenCH.length; i++) {
      var id = memWEB_khopChiNhanh_(tenCH[i], branches);
      if (!id) return { ok: false, msg: 'D5 ' + ngay + ': không tìm thấy chi nhánh trên web cho "' + tenCH[i] + '", chưa ghi' };
      idCH[tenCH[i]] = id;
      var s = t.stores[tenCH[i]];
      sales.push({
        branch_id: id, sale_date: ngay, revenue: s.revenue, orders: s.orders, guests: s.guests, gross: s.gross,
        discount: s.discount, merchant_discount: s.merchant_discount, marketing_fee: s.marketing_fee, voucher: s.voucher,
        withholding_tax: s.withholding_tax, vat_discount: s.vat_discount, commission: s.commission, vat: s.vat,
        source: MEMWEB.NGUON,
      });
      for (var ch in s.channels) {
        var c = s.channels[ch];
        chans.push({ branch_id: id, sale_date: ngay, channel: ch, orders: c.orders, guests: c.guests, commission: c.commission,
          discount: c.discount, withholding_tax: c.withholding_tax, net: c.net, gross: c.gross, source: MEMWEB.NGUON });
      }
      for (var pm in s.pays) {
        if (!s.pays[pm].amount && !s.pays[pm].orders) continue;
        pays.push({ branch_id: id, pay_date: ngay, method: pm, orders: s.pays[pm].orders, amount: s.pays[pm].amount, source: MEMWEB.NGUON });
      }
    }
    memWEB_upsert_('fin_daily_sales', 'branch_id,sale_date', sales);
    memWEB_upsert_('fin_daily_channels', 'branch_id,sale_date,channel', chans);
    memWEB_upsert_('fin_daily_payments', 'branch_id,pay_date,method', pays);

    // Tự đối chiếu: đọc lại từ web, so với số vừa tính
    var w = memWEB_docWeb_(ngay), sai = [];
    tenCH.forEach(function (ten) {
      var s = t.stores[ten], id = idCH[ten];
      var ws = w.sales.filter(function (r) { return r.branch_id === id; })[0];
      if (!ws || Math.abs(ws.revenue - s.revenue) >= 1 || ws.orders !== s.orders) sai.push(ten + ' (doanh thu)');
      var net = 0, ord = 0;
      w.channels.forEach(function (r) { if (r.branch_id === id) { net += r.net; ord += r.orders; } });
      if (Math.abs(net - s.revenue) >= 1 || ord !== s.orders) sai.push(ten + ' (theo kênh: web ' + net + 'đ/' + ord + ' HĐ, D5 ' + s.revenue + 'đ/' + s.orders + ' HĐ)');
      var pSum = 0;
      w.payments.forEach(function (r) { if (r.branch_id === id) pSum += r.amount; });
      if (Math.abs(pSum - s.revenue) >= 1) sai.push(ten + ' (theo PTTT: web ' + pSum + 'đ, D5 ' + s.revenue + 'đ)');
    });
    if (sai.length) return { ok: false, msg: 'D5 ' + ngay + ' đã ghi nhưng đọc lại thấy lệch: ' + sai.join('; ') };

    var tom = tenCH.map(function (ten) { return ten.split('-').pop().trim() + ' ' + memWEB_tien_(t.stores[ten].revenue) + ' / ' + t.stores[ten].orders + ' HĐ'; });
    var phan = [memWEB_ghiGio_(ngay, t, idCH), memWEB_ghiMon_(ngay, t, idCH), memWEB_ghiDong_(ngay, t, idCH)];
    var thieu = phan.filter(function (x) { return !x.ok; });
    var duoi = phan.map(function (x) { return x.msg; }).join('');
    if (thieu.length) duoi += ' · THIẾU ' + thieu.length + ' phần, sẽ tự thử lại';
    return { ok: !thieu.length, msg: 'D5 ' + ngay + ' đã lên web: ' + tom.join(' · ') + ' (đọc lại khớp)' + duoi };
  } catch (e) {
    return { ok: false, msg: 'D5 ' + ngay + ' lỗi, chưa ghi lên web: ' + e };
  }
}

/**
 * Ghi doanh thu theo giờ của một ngày. Không bao giờ ném lỗi: trả về ghi chú để nối vào log.
 * Xoá dòng cũ của các chi nhánh trong ngày rồi ghi lại (kể cả khi bỏ qua phần giờ, để không còn số cũ lệch).
 */
function memWEB_ghiGio_(ngay, t, idCH) {
  try {
    var gio = t.gio || { ok: false, note: 'không tính được' };
    var ids = [], rows = [];
    for (var ten in idCH) {
      ids.push(idCH[ten]);
      if (!gio.ok) continue;
      var hs = t.stores[ten].hours || {};
      for (var h in hs) for (var ch in hs[h]) {
        var o = hs[h][ch];
        if (!o.net && !o.orders) continue;
        rows.push({ branch_id: idCH[ten], sale_date: ngay, hour: +h, channel: ch, orders: o.orders, net: Math.round(o.net) });
      }
    }
    if (!ids.length) return { ok: true, msg: '' };
    memWEB_req_('delete', 'fin_hourly_sales?sale_date=eq.' + ngay + '&branch_id=in.(' + ids.join(',') + ')', null, 'return=minimal');
    if (!gio.ok) return { ok: false, msg: ' · theo giờ: bỏ qua (' + gio.note + ')' };
    memWEB_upsert_('fin_hourly_sales', 'branch_id,sale_date,hour,channel', rows);
    var loi = memWEB_doiChieu_('fin_hourly_sales', 'net', 'hour,channel', ngay, idCH, memWEB_tongCH_(rows, 'net'));
    return { ok: !loi, msg: ' · theo giờ: ' + (loi || rows.length + ' dòng' + (gio.note ? ' (' + gio.note + ')' : '')) };
  } catch (e) {
    var m = String(e);
    if (m.indexOf('PGRST205') >= 0 || m.indexOf('42P01') >= 0) return { ok: false, msg: ' · theo giờ: chưa có bảng fin_hourly_sales (chạy migration 0050)' };
    return { ok: false, msg: ' · theo giờ: lỗi, chưa ghi (' + m.slice(0, 200) + ')' };
  }
}

/** Số món theo Nguồn + Mã hàng (fin_item_sales): tổng tiền món của từng cửa hàng phải bằng doanh thu ngày. */
function memWEB_ghiMon_(ngay, t, idCH) {
  return memWEB_ghiPhan_('theo món', 'fin_item_sales', 'branch_id,sale_date,source,item_code', 'revenue', 'source,item_code', ngay, t, idCH, function (ten, id) {
    var ms = t.stores[ten].mon, out = [];
    for (var k in ms) out.push({ branch_id: id, sale_date: ngay, source: ms[k].source, item_code: ms[k].code, item_name: ms[k].name, qty: Math.round(ms[k].qty * 1000) / 1000, revenue: Math.round(ms[k].revenue) });
    return out;
  }, '0038');
}

/** Từng dòng D5, đủ mọi cột trừ tên và số điện thoại khách (fin_d05_lines). */
function memWEB_ghiDong_(ngay, t, idCH) {
  return memWEB_ghiPhan_('từng dòng', 'fin_d05_lines', 'branch_id,sale_date,line_no', 'net', 'line_no', ngay, t, idCH, function (ten, id) {
    return t.stores[ten].dong.map(function (d, i) { d.branch_id = id; d.sale_date = ngay; d.line_no = i + 1; return d; });
  }, '0054');
}

/** Xoá rồi ghi lại một phần của ngày, đọc lại đối chiếu số dòng và tổng tiền. Không ném lỗi. */
function memWEB_ghiPhan_(nhan, bang, khoa, cotTien, thuTu, ngay, t, idCH, taoDong, migration) {
  try {
    var rows = [], ids = [], lech = [];
    for (var ten in idCH) {
      var r = taoDong(ten, idCH[ten]), tong = 0;
      r.forEach(function (x) { tong += x[cotTien]; });
      if (Math.abs(tong - t.stores[ten].revenue) > r.length) lech.push(ten + ' ' + tong + 'đ khác ' + t.stores[ten].revenue + 'đ'); // cho phép lệch do làm tròn từng dòng
      rows = rows.concat(r); ids.push(idCH[ten]);
    }
    if (lech.length) return { ok: false, msg: ' · ' + nhan + ': lệch, chưa ghi (' + lech.join('; ') + ')' };
    memWEB_req_('delete', bang + '?sale_date=eq.' + ngay + '&branch_id=in.(' + ids.join(',') + ')', null, 'return=minimal');
    memWEB_upsert_(bang, khoa, rows);
    var loi = memWEB_doiChieu_(bang, cotTien, thuTu, ngay, idCH, memWEB_tongCH_(rows, cotTien));
    return { ok: !loi, msg: ' · ' + nhan + ': ' + (loi || rows.length + ' dòng') };
  } catch (e) {
    var m = String(e);
    if (m.indexOf('PGRST205') >= 0 || m.indexOf('42P01') >= 0) return { ok: false, msg: ' · ' + nhan + ': chưa có bảng ' + bang + ' (chạy migration ' + migration + ')' };
    return { ok: false, msg: ' · ' + nhan + ': lỗi (' + m.slice(0, 200) + ')' };
  }
}

function memWEB_tongCH_(rows, cot) {
  var o = {};
  rows.forEach(function (r) { var x = o[r.branch_id] || (o[r.branch_id] = { n: 0, tong: 0 }); x.n++; x.tong += r[cot]; });
  return o;
}
/** Đọc lại từ web (từng trang 1000 dòng) và so số dòng + tổng tiền từng chi nhánh. Khớp → '' */
function memWEB_doiChieu_(bang, cot, thuTu, ngay, idCH, mong) {
  var sai = [];
  for (var ten in idCH) {
    var n = 0, tong = 0, trang;
    do {
      trang = memWEB_get_(bang + '?sale_date=eq.' + ngay + '&branch_id=eq.' + idCH[ten] + '&select=' + cot + '&order=' + thuTu + '&limit=1000&offset=' + n);
      trang.forEach(function (r) { tong += Number(r[cot]); });
      n += trang.length;
    } while (trang.length === 1000);
    var w = mong[idCH[ten]] || { n: 0, tong: 0 };
    if (n !== w.n || Math.abs(tong - w.tong) >= 1) sai.push(ten + ' web ' + n + ' dòng/' + tong + 'đ, D5 ' + w.n + ' dòng/' + w.tong + 'đ');
  }
  return sai.length ? 'ĐỌC LẠI LỆCH ' + sai.join('; ') : '';
}

/** Cột D5 (đã bỏ dấu) → cột fin_d05_lines. s = chữ, n = số, t = ghi chú (che số điện thoại). */
var MEMWEB_COT = {
  'pos id': ['pos_id', 's'], 'ma hang': ['item_code', 's'], 'ten hang': ['item_name', 's'], 'nhom mon': ['item_group', 's'], 'loai mon': ['item_type', 's'],
  'ma combo': ['combo_code', 's'], 'pttt': ['pay_method', 's'], 'nguon': ['channel', 's'], 'khu vuc': ['area', 's'], 'ban': ['table_name', 't'],
  'hoa don': ['bill_id', 's'], 'so hoa don': ['bill_no', 's'], 'ngay': ['sold_at', 's'], 'gio': ['sold_time', 's'], 'so luong': ['qty', 'n'],
  'don vi tinh': ['unit', 's'], 'gia': ['list_price', 'n'], 'gia ban': ['price', 'n'], 'thanh tien': ['gross', 'n'], 'giam gia': ['discount', 'n'],
  'chiet khau': ['merchant_discount', 'n'], 'phi ho tro marketing': ['marketing_fee', 'n'], 'phieu giam gia': ['voucher', 'n'], 'phi dich vu': ['service_fee', 'n'],
  'vat %': ['vat_rate', 'n'], 'thue': ['vat', 'n'], 'khau tru thue': ['withholding_tax', 'n'], 'giam gia vat': ['vat_discount', 'n'], 'phi ship': ['ship_fee', 'n'],
  'tong tien (khong bao gom vat)': ['net_ex_vat', 'n'], 'hoa hong': ['commission', 'n'], 'tong tien (bao gom hoa hong)': ['net_with_commission', 'n'],
  'ten ctkm': ['promo_name', 's'], 'ma voucher': ['voucher_code', 's'], 'so khach': ['guests', 'n'], 'tong tien': ['net', 'n'], 'nhan vien': ['staff', 's'],
  'ghi chu mon': ['item_note', 't'], 'ghi chu hoa don': ['bill_note', 't'],
};
var MEMWEB_BO = ['cua hang', 'ten khach', 'so dien thoai']; // cửa hàng → branch_id; hai cột khách không đưa lên web
function memWEB_che_(v) { return v.replace(/(^|[^0-9A-Za-z])(?:\+?84|0)(?:[\s.\-]?\d){8,10}(?!\d)/g, '$1[sđt]'); }
function memWEB_dong_(row, head) {
  var d = {}, extra = null;
  for (var k in MEMWEB_COT) d[MEMWEB_COT[k][0]] = MEMWEB_COT[k][1] === 'n' ? 0 : '';
  for (var i = 0; i < head.length; i++) {
    var c = MEMWEB_COT[head[i]], v = row[i] === undefined || row[i] === null ? '' : String(row[i]).trim();
    if (!head[i] || MEMWEB_BO.indexOf(head[i]) >= 0) continue;
    if (!c) { if (v) { extra = extra || {}; extra[head[i]] = memWEB_che_(v); } continue; }
    d[c[0]] = c[1] === 'n' ? (isFinite(parseFloat(v)) ? parseFloat(v) : 0) : c[1] === 't' ? memWEB_che_(v) : v;
  }
  d.extra = extra;
  return d;
}

/**
 * Đọc giờ (0..23) từ một ô; không đọc được thì trả -1 (không đoán).
 *  chuỗi : '18/12/2026 07:35', '18/12/2026 7:05:12', '2026-12-18T07:35', '07:35', '7:35 PM', '7:35 CH'
 *  số    : số seri Excel có phần lẻ (46374.3125 → 7h; 0.75 → 18h); số nguyên = chỉ có ngày → -1
 *  Date  : giờ của Date
 */
function memWEB_gio_(v) {
  if (v === null || v === undefined || v === '') return -1;
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? -1 : v.getHours();
  var s = String(v).trim();
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(s)) {
    var x = parseFloat(s);
    if (!isFinite(x) || x < 0 || x === Math.floor(x)) return -1;
    var phut = Math.round((x - Math.floor(x)) * 1440);
    return Math.floor(phut / 60) % 24;
  }
  // bỏ phần ngày ở đầu (dd/mm/yyyy hoặc yyyy-mm-dd) rồi tìm H:MM đầu tiên
  s = s.replace(/^\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{4}|\d{4}-\d{1,2}-\d{1,2})/, '');
  var m = /(?:^|[^\d])(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(AM|PM|SA|CH)?(?![\d])/i.exec(s);
  if (!m) return -1;
  var h = parseInt(m[1], 10), mi = parseInt(m[2], 10), ap = (m[3] || '').toUpperCase();
  if (mi > 59) return -1;
  if (ap) {
    if (h < 1 || h > 12) return -1;
    if (ap === 'PM' || ap === 'CH') { if (h < 12) h += 12; } else if (h === 12) h = 0;
  }
  return h >= 0 && h <= 23 ? h : -1;
}

// ---------------- tính số từ D5 (hàm thuần, không gọi Google) ----------------
function memWEB_tinh_(sheets, ngay) {
  var COT = {
    store: 'cua hang', bill: 'hoa don', nguon: 'nguon', ngay: 'ngay', pttt: 'pttt', ma: 'ma hang', mon: 'ten hang', sl: 'so luong',
    gross: 'thanh tien', giam: 'giam gia', ck: 'chiet khau', mkt: 'phi ho tro marketing', phieu: 'phieu giam gia',
    thue: 'thue', ktt: 'khau tru thue', ggvat: 'giam gia vat', hh: 'hoa hong', khach: 'so khach', tong: 'tong tien',
  };
  var dd = ngay.split('-'), ngayVN = dd[2] + '/' + dd[1] + '/' + dd[0];
  var stores = {}, bills = {}, tongFile = 0;
  var COT_GIO = ['gio', 'thoi gian', 'gio thanh toan', 'thoi gian thanh toan', 'gio ra', 'gio vao'];
  var gioLoi = '', khongGio = 0, khongGioDong = 0;
  for (var sh = 0; sh < sheets.length; sh++) {
    var rows = sheets[sh];
    if (!rows.length) continue;
    var idx = {}, head = rows[0].map(memWEB_norm_);
    for (var k in COT) { idx[k] = head.indexOf(COT[k]); }
    if (idx.store < 0 && rows.length <= 1) continue;
    for (var k2 in COT) if (idx[k2] < 0) return { loi: 'thiếu cột "' + COT[k2] + '" ở sheet ' + (sh + 1) };
    var cotGio = -1; // cột giờ riêng (nếu có), chỉ dùng khi cột "Ngày" không có giờ
    for (var g = 0; g < COT_GIO.length && cotGio < 0; g++) cotGio = head.indexOf(COT_GIO[g]);
    for (var r = 1; r < rows.length; r++) {
      var row = rows[r], bill = row[idx.bill];
      if (!bill) continue; // bỏ dòng không có hoá đơn
      if (String(row[idx.ngay]).indexOf(ngayVN) !== 0) return { loi: 'dòng ' + (r + 1) + ' sheet ' + (sh + 1) + ' có ngày ' + row[idx.ngay] + ', không phải ' + ngayVN };
      var ten = String(row[idx.store]).trim(), ch = String(row[idx.nguon]).trim() || 'KHÁC';
      var n = function (key) { var v = parseFloat(row[idx[key]]); return isNaN(v) ? 0 : v; };
      var s = stores[ten] || (stores[ten] = memWEB_rong_(true));
      var c = s.channels[ch] || (s.channels[ch] = memWEB_rong_(false));
      var pt = String(row[idx.pttt]).trim() || 'Khác';
      var py = s.pays[pt] || (s.pays[pt] = { orders: 0, amount: 0 });
      py.amount += n('tong');
      s.dong.push(memWEB_dong_(row, head));
      var tenMon = String(row[idx.mon] || '').trim(), ma = String(row[idx.ma] || '').trim() || 'KHONG_MA:' + (tenMon || '?');
      var m = s.mon[ch + '|' + ma] || (s.mon[ch + '|' + ma] = { source: ch, code: ma, name: tenMon, qty: 0, revenue: 0 });
      m.qty += n('sl'); m.revenue += n('tong');
      s.gross += n('gross'); s.discount += n('giam'); s.merchant_discount += n('ck'); s.marketing_fee += n('mkt');
      s.voucher += n('phieu'); s.withholding_tax += n('ktt'); s.vat_discount += n('ggvat'); s.commission += n('hh');
      s.vat += n('thue'); s.revenue += n('tong');
      c.gross += n('gross'); c.discount += n('giam') + n('ck'); c.commission += n('hh'); c.withholding_tax += n('ktt'); c.net += n('tong');
      tongFile += n('tong');
      var key = ten + '|' + bill;
      if (!bills[key]) { bills[key] = { ch: ch, khach: 0, pt: {} }; s.orders++; c.orders++; }
      if (!bills[key].pt[pt]) { bills[key].pt[pt] = 1; py.orders++; }
      bills[key].khach = Math.max(bills[key].khach, n('khach'));

      // theo giờ: không để lỗi ở đây làm hỏng phần theo ngày
      try {
        var b0 = bills[key];
        if (b0.gio === undefined || b0.gio < 0) {
          var hr = memWEB_gio_(row[idx.ngay]);
          if (hr < 0 && cotGio >= 0) hr = memWEB_gio_(row[cotGio]);
          b0.gio = hr;
          if (hr >= 0) memWEB_oGio_(s, hr, ch).orders++; // hoá đơn tính vào giờ của dòng đầu tiên có giờ
        }
        if (b0.gio >= 0) memWEB_oGio_(s, b0.gio, ch).net += n('tong');
        else { s.khongGio += n('tong'); khongGio += n('tong'); khongGioDong++; }
      } catch (eg) { gioLoi = gioLoi || String(eg); }
    }
  }
  for (var b in bills) { var ten2 = b.split('|')[0]; stores[ten2].guests += bills[b].khach; stores[ten2].channels[bills[b].ch].guests += bills[b].khach; }

  // Đối chiếu trước khi ghi
  var tongCH = 0;
  for (var t in stores) {
    var s2 = stores[t], net = 0, ord = 0;
    memWEB_lamTron_(s2);
    for (var ch2 in s2.channels) { memWEB_lamTron_(s2.channels[ch2]); net += s2.channels[ch2].net; ord += s2.channels[ch2].orders; }
    if (Math.abs(net - s2.revenue) >= 10 || ord !== s2.orders) return { loi: t + ': cộng các kênh ' + net + 'đ/' + ord + ' HĐ khác tổng ' + s2.revenue + 'đ/' + s2.orders + ' HĐ' };
    var ptSum = 0;
    for (var pt2 in s2.pays) { memWEB_lamTron_(s2.pays[pt2]); ptSum += s2.pays[pt2].amount; }
    if (Math.abs(ptSum - s2.revenue) >= 10) return { loi: t + ': cộng các PTTT ' + ptSum + 'đ khác tổng ' + s2.revenue + 'đ' };
    tongCH += s2.revenue;
  }
  if (Math.abs(tongCH - tongFile) >= 10000) return { loi: 'tổng các cửa hàng ' + tongCH + 'đ khác tổng file ' + Math.round(tongFile) + 'đ' };
  return { stores: stores, gio: memWEB_ktGio_(stores, tongCH, khongGio, khongGioDong, gioLoi) };
}

function memWEB_oGio_(s, h, ch) {
  var hh = s.hours[h] || (s.hours[h] = {});
  return hh[ch] || (hh[ch] = { net: 0, orders: 0 });
}

/** Kiểm phần theo giờ: {ok, note}. ok = false thì cả ngày không ghi theo giờ. */
function memWEB_ktGio_(stores, tongCH, khongGio, khongGioDong, gioLoi) {
  try {
    if (gioLoi) return { ok: false, note: 'lỗi đọc giờ: ' + gioLoi.slice(0, 100) };
    var tyLe = tongCH ? Math.abs(khongGio) / Math.abs(tongCH) : (khongGioDong ? 1 : 0);
    if (tyLe > 0.05) return { ok: false, note: khongGioDong + ' dòng, ' + Math.round(tyLe * 100) + '% doanh thu không đọc được giờ' };
    for (var t in stores) {
      var s = stores[t], tong = 0;
      for (var h in s.hours) for (var ch in s.hours[h]) { s.hours[h][ch].net = Math.round(s.hours[h][ch].net); tong += s.hours[h][ch].net; }
      var coGio = s.revenue - Math.round(s.khongGio);
      if (Math.abs(tong - coGio) >= 10) return { ok: false, note: t + ': cộng các giờ ' + tong + 'đ khác tổng ' + coGio + 'đ' };
    }
    return { ok: true, note: khongGioDong ? khongGioDong + ' dòng không có giờ (' + memWEB_tien_(khongGio) + ') bỏ khỏi phần theo giờ' : '' };
  } catch (e) {
    return { ok: false, note: 'lỗi kiểm giờ: ' + String(e).slice(0, 100) };
  }
}

function memWEB_rong_(laCH) {
  var o = laCH
    ? { revenue: 0, orders: 0, guests: 0, gross: 0, discount: 0, merchant_discount: 0, marketing_fee: 0, voucher: 0, withholding_tax: 0, vat_discount: 0, commission: 0, vat: 0, channels: {}, pays: {}, mon: {}, dong: [], hours: {}, khongGio: 0 }
    : { orders: 0, guests: 0, commission: 0, discount: 0, withholding_tax: 0, net: 0, gross: 0 };
  return o;
}
function memWEB_lamTron_(o) { for (var k in o) if (typeof o[k] === 'number') o[k] = Math.round(o[k]); }

// ---------------- đọc file .xlsx bằng cắt chuỗi (không dùng XmlService / SpreadsheetApp) ----------------
function memWEB_giaiNen_(blob) {
  var out = {};
  Utilities.unzip(blob.setContentType('application/zip')).forEach(function (b) {
    var n = b.getName();
    if (n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n)) out[n] = b.getDataAsString('UTF-8');
  });
  return out;
}

/** files: {tên tệp trong zip: nội dung xml} → mảng sheet, mỗi sheet là mảng dòng, mỗi dòng là mảng ô (chuỗi) */
function memWEB_docSheets_(files) {
  var ss = [];
  if (files['xl/sharedStrings.xml']) {
    var x = files['xl/sharedStrings.xml'], p = 0;
    while ((p = x.indexOf('<si>', p)) >= 0) { var q = x.indexOf('</si>', p); ss.push(memWEB_text_(x.slice(p + 4, q))); p = q + 5; }
  }
  var names = Object.keys(files).filter(function (n) { return n.indexOf('xl/worksheets/') === 0; })
    .sort(function (a, b) { return parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10); });
  return names.map(function (n) {
    var x = files[n], rows = [], p = 0;
    while ((p = x.indexOf('<row', p)) >= 0) {
      var gt = x.indexOf('>', p);
      if (x.charAt(gt - 1) === '/') { rows.push([]); p = gt + 1; continue; } // <row/> rỗng
      var end = x.indexOf('</row>', gt), body = x.slice(gt + 1, end), row = [], col = 0, c = 0;
      while ((c = body.indexOf('<c', c)) >= 0) {
        var ce = body.indexOf('>', c), attrs = body.slice(c + 2, ce), val = '';
        var ref = /\br="([A-Z]+)\d+"/.exec(attrs);
        if (ref) { col = 0; for (var i = 0; i < ref[1].length; i++) col = col * 26 + ref[1].charCodeAt(i) - 64; col--; }
        var tt = /\bt="(\w+)"/.exec(attrs), next;
        if (body.charAt(ce - 1) === '/') { next = ce + 1; }
        else {
          var close = body.indexOf('</c>', ce), inner = body.slice(ce + 1, close);
          next = close + 4;
          var vs = inner.indexOf('<v>'), v = vs >= 0 ? inner.slice(vs + 3, inner.indexOf('</v>', vs)) : '';
          if (tt && tt[1] === 's') val = ss[parseInt(v, 10)] || '';
          else if (tt && tt[1] === 'inlineStr') val = memWEB_text_(inner);
          else val = memWEB_unesc_(v);
        }
        row[col] = val; col++; c = next;
      }
      for (var j = 0; j < row.length; j++) if (row[j] === undefined) row[j] = '';
      rows.push(row); p = end + 6;
    }
    return rows;
  });
}
function memWEB_text_(s) { return memWEB_unesc_(s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').replace(/<[^>]+>/g, '')); }
function memWEB_unesc_(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); }).replace(/&amp;/g, '&'); }
function memWEB_norm_(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim(); }

/** "TIỆM XÔI MỀM - CỬU LONG" ↔ chi nhánh có tên chứa "cuu long" (giống web) */
function memWEB_khopChiNhanh_(tenCH, branches) {
  var key = memWEB_norm_(tenCH.split('-').pop());
  if (!key) return '';
  var b = branches.filter(function (x) { return memWEB_norm_(x.name).indexOf(key) >= 0; });
  return b.length === 1 ? b[0].id : ''; // khớp 0 hoặc nhiều hơn 1 chi nhánh thì dừng
}

// ---------------- Drive ----------------
function memWEB_timFile_(ngay) {
  var it = DriveApp.getFolderById(MEMWEB.FOLDER).searchFiles("title contains 'D05_" + ngay + "_' and trashed = false");
  var best = null;
  while (it.hasNext()) { var f = it.next(); if (f.getName().indexOf('D05_' + ngay + '_') === 0 && (!best || f.getDateCreated() > best.getDateCreated())) best = f; }
  return best;
}

// ---------------- Supabase web ----------------
function memWEB_key_() {
  var k = PropertiesService.getScriptProperties().getProperty('SB_WEB_KEY');
  if (!k) throw new Error('chưa có SB_WEB_KEY trong Script Properties');
  return k;
}
function memWEB_req_(method, path, body, prefer) {
  var key = memWEB_key_();
  var h = { apikey: key, Authorization: 'Bearer ' + key };
  if (prefer) h.Prefer = prefer;
  var opt = { method: method, headers: h, muteHttpExceptions: true };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  var r = UrlFetchApp.fetch(MEMWEB.URL + '/rest/v1/' + path, opt), code = r.getResponseCode(), txt = r.getContentText();
  if (code >= 300) throw new Error(method + ' ' + path.split('?')[0] + ' trả ' + code + ': ' + txt.slice(0, 300) + (txt.indexOf('42501') >= 0 ? ' (thiếu GRANT cho service_role, xem cuối tệp)' : ''));
  return txt ? JSON.parse(txt) : null;
}
function memWEB_get_(path) { return memWEB_req_('get', path); }
function memWEB_upsert_(bang, khoa, rows) {
  for (var i = 0; i < rows.length; i += 500)
    memWEB_req_('post', bang + '?on_conflict=' + khoa, rows.slice(i, i + 500), 'resolution=merge-duplicates,return=minimal');
}
function memWEB_docWeb_(ngay) {
  var s = memWEB_get_('fin_daily_sales?sale_date=eq.' + ngay + '&select=branch_id,revenue,orders,gross,commission,vat,source&order=branch_id');
  var c = memWEB_get_('fin_daily_channels?sale_date=eq.' + ngay + '&select=branch_id,channel,orders,net,gross,commission,discount,source&order=branch_id,channel');
  var p = memWEB_get_('fin_daily_payments?pay_date=eq.' + ngay + '&select=branch_id,method,orders,amount,source&order=branch_id,method');
  return { sales: s, channels: c, payments: p };
}

// ---------------- tiện ích ngày, tiền ----------------
function memWEB_homNay_() { return Utilities.formatDate(new Date(), MEMWEB.TZ, 'yyyy-MM-dd'); }
function memWEB_congNgay_(ngay, n) {
  var p = ngay.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n, 12));
  return d.toISOString().slice(0, 10);
}
function memWEB_danhDau_(ngay, ten) {
  var p = PropertiesService.getScriptProperties(), log = JSON.parse(p.getProperty(MEMWEB.LOG) || '{}');
  log[ngay] = ten; p.setProperty(MEMWEB.LOG, JSON.stringify(log));
}
function memWEB_tien_(v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ'; }

/*
 * Nếu gặp lỗi 42501 (thiếu quyền), chạy 1 lần trong SQL Editor của project WEB:
 *   grant select on public.branches to service_role;
 *   grant select, insert, update on public.fin_daily_sales, public.fin_daily_channels, public.fin_daily_payments to service_role;
 *   grant select, insert, update, delete on public.fin_hourly_sales, public.fin_item_sales, public.fin_d05_lines to service_role;   -- 0050, 0054 đã có sẵn
 */
