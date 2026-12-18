/**
 * MEM_WEB_SYNC.gs — đưa doanh thu D5 lên web Mềm Workspace
 * (Supabase cvzbpqhncnygmdndliks, bảng fin_daily_sales, fin_daily_channels, fin_daily_payments
 *  và fin_item_sales — bán theo món cho trang Food cost %).
 *
 * LƯU Ý: tệp này là bản DUY NHẤT. Sửa trong repo rồi dán lại cả tệp; đừng sửa riêng trong Apps Script
 * (đêm 16/12 dán bản repo đè mất phần ghi theo món chỉ có trong Apps Script → Food cost trống từ 15/12).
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
 * Luật tính (đã đối chiếu D5 với A02 và B03 ngày 01–09/12/2026: khớp từng đồng, từng hoá đơn):
 *   doanh thu (revenue) = cộng "Tổng tiền"      gross = cộng "Thành tiền"
 *   orders = số hoá đơn khác nhau (kể cả hoá đơn 0đ, giống A02)
 *   kênh = cột "Nguồn" giữ nguyên tên (TẠI CHỖ, GRAB, SHOPEEFOOD NEW…) giống B03
 *   discount của kênh = Giảm giá + Chiết khấu (giống B03)
 *   món = cộng "Số lượng" và "Tổng tiền" theo chi nhánh + "Nguồn" + "Mã hàng" (khớp 328/328 dòng web ngày 14/12)
 *   PTTT = cột "PTTT" giữ nguyên tên (Tiền mặt, Momo QR đa năng, Grab Moca…), cộng "Tổng tiền", đếm hoá đơn
 *     (đã đối chiếu với báo cáo PTTT iPOS ngày 13–14/12/2026: khớp từng đồng, từng hoá đơn)
 *   Không đọc, không ghi "Tên khách" và "Số điện thoại".
 */

var MEMWEB = {
  URL: 'https://cvzbpqhncnygmdndliks.supabase.co',
  FOLDER: '1i7dsar0IdjAXfG68ppE2ss2MO7rvGuCt', // RAW_D5_HANG_NGAY
  TZ: 'Asia/Ho_Chi_Minh',
  SO_NGAY_QUET: 7,   // mỗi lượt xem lại 7 ngày gần nhất, ngày nào có file mới thì ghi
  NGUON: 'd05',
  LOG: 'WEB_DA_GHI_V2', // đổi tên khi thêm bảng mới → 7 ngày gần nhất tự ghi lại một lượt
};

// ---------------- bật / tắt ----------------
function memWEB_bat() { PropertiesService.getScriptProperties().setProperty('SB_WEB_BAT', '1'); console.log('Đã BẬT ghi D5 lên web'); }
function memWEB_tat() { PropertiesService.getScriptProperties().setProperty('SB_WEB_BAT', '0'); console.log('Đã TẮT ghi D5 lên web'); }

// ---------------- chạy tự động (gọi từ memOS2_runV04) ----------------
function memWEB_tuDong() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('SB_WEB_BAT') !== '1' || !p.getProperty('SB_WEB_KEY')) return;
  var log = JSON.parse(p.getProperty(MEMWEB.LOG) || '{}');
  var homNay = memWEB_homNay_();
  for (var k = 1; k <= MEMWEB.SO_NGAY_QUET; k++) {
    var ngay = memWEB_congNgay_(homNay, -k);
    var f = memWEB_timFile_(ngay);
    if (!f || log[ngay] === f.getName()) continue; // chưa có file, hoặc file này đã ghi rồi
    var kq = memWEB_ghiNgay_(ngay, f);
    console.log(kq.msg);
    if (kq.ok) log[ngay] = f.getName();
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

    // Bán theo món: xoá ngày đó của các chi nhánh có trong file rồi chèn lại (món bị huỷ không còn sót)
    var items = [], ids = [];
    tenCH.forEach(function (ten) {
      ids.push(idCH[ten]);
      var m = t.stores[ten].items;
      for (var k in m) items.push({ branch_id: idCH[ten], sale_date: ngay, source: m[k].source, item_code: m[k].code,
        item_name: m[k].name, qty: m[k].qty, revenue: Math.round(m[k].revenue) });
    });
    memWEB_req_('delete', 'fin_item_sales?sale_date=eq.' + ngay + '&branch_id=in.(' + ids.join(',') + ')', null, 'return=minimal');
    for (var j = 0; j < items.length; j += 500) memWEB_req_('post', 'fin_item_sales', items.slice(j, j + 500), 'return=minimal');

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
      var iSum = 0, iN = 0, iWant = Object.keys(s.items).length;
      w.items.forEach(function (r) { if (r.branch_id === id) { iSum += r.revenue; iN++; } });
      if (iN !== iWant || Math.abs(iSum - s.revenue) >= 1000) sai.push(ten + ' (theo món: web ' + iN + ' dòng/' + iSum + 'đ, D5 ' + iWant + ' dòng/' + s.revenue + 'đ)');
    });
    if (sai.length) return { ok: false, msg: 'D5 ' + ngay + ' đã ghi nhưng đọc lại thấy lệch: ' + sai.join('; ') };

    var tom = tenCH.map(function (ten) { return ten.split('-').pop().trim() + ' ' + memWEB_tien_(t.stores[ten].revenue) + ' / ' + t.stores[ten].orders + ' HĐ'; });
    return { ok: true, msg: 'D5 ' + ngay + ' đã lên web: ' + tom.join(' · ') + ' (đọc lại khớp)' };
  } catch (e) {
    return { ok: false, msg: 'D5 ' + ngay + ' lỗi, chưa ghi lên web: ' + e };
  }
}

// ---------------- tính số từ D5 (hàm thuần, không gọi Google) ----------------
function memWEB_tinh_(sheets, ngay) {
  var COT = {
    store: 'cua hang', bill: 'hoa don', nguon: 'nguon', ngay: 'ngay', pttt: 'pttt',
    gross: 'thanh tien', giam: 'giam gia', ck: 'chiet khau', mkt: 'phi ho tro marketing', phieu: 'phieu giam gia',
    thue: 'thue', ktt: 'khau tru thue', ggvat: 'giam gia vat', hh: 'hoa hong', khach: 'so khach', tong: 'tong tien',
  };
  var dd = ngay.split('-'), ngayVN = dd[2] + '/' + dd[1] + '/' + dd[0];
  var stores = {}, bills = {}, tongFile = 0;
  for (var sh = 0; sh < sheets.length; sh++) {
    var rows = sheets[sh];
    if (!rows.length) continue;
    var idx = {}, head = rows[0].map(memWEB_norm_);
    for (var k in COT) { idx[k] = head.indexOf(COT[k]); }
    if (idx.store < 0 && rows.length <= 1) continue;
    for (var k2 in COT) if (idx[k2] < 0) return { loi: 'thiếu cột "' + COT[k2] + '" ở sheet ' + (sh + 1) };
    var iMa = head.indexOf('ma hang'), iTen = head.indexOf('ten hang'), iSL = head.indexOf('so luong');
    if (iMa < 0 || iSL < 0) return { loi: 'thiếu cột "Mã hàng"/"Số lượng" ở sheet ' + (sh + 1) };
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
      s.gross += n('gross'); s.discount += n('giam'); s.merchant_discount += n('ck'); s.marketing_fee += n('mkt');
      s.voucher += n('phieu'); s.withholding_tax += n('ktt'); s.vat_discount += n('ggvat'); s.commission += n('hh');
      s.vat += n('thue'); s.revenue += n('tong');
      c.gross += n('gross'); c.discount += n('giam') + n('ck'); c.commission += n('hh'); c.withholding_tax += n('ktt'); c.net += n('tong');
      tongFile += n('tong');
      var ma = String(row[iMa]).trim();
      if (ma) {
        var mk = ch + '|' + ma, it = s.items[mk] || (s.items[mk] = { source: ch, code: ma, name: '', qty: 0, revenue: 0 });
        var sl = parseFloat(row[iSL]); it.qty += isNaN(sl) ? 0 : sl; it.revenue += n('tong');
        var tm = iTen >= 0 ? String(row[iTen]).trim() : '';
        if (tm > it.name) it.name = tm; // giống max(item_name) của RPC cũ
      }
      var key = ten + '|' + bill;
      if (!bills[key]) { bills[key] = { ch: ch, khach: 0, pt: {} }; s.orders++; c.orders++; }
      if (!bills[key].pt[pt]) { bills[key].pt[pt] = 1; py.orders++; }
      bills[key].khach = Math.max(bills[key].khach, n('khach'));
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
  return { stores: stores };
}

function memWEB_rong_(laCH) {
  var o = laCH
    ? { revenue: 0, orders: 0, guests: 0, gross: 0, discount: 0, merchant_discount: 0, marketing_fee: 0, voucher: 0, withholding_tax: 0, vat_discount: 0, commission: 0, vat: 0, channels: {}, pays: {}, items: {} }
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
  var it = [];
  for (var off = 0; ; off += 1000) {
    var pg = memWEB_get_('fin_item_sales?sale_date=eq.' + ngay + '&select=branch_id,revenue&order=branch_id,source,item_code&limit=1000&offset=' + off);
    it = it.concat(pg); if (pg.length < 1000) break;
  }
  return { sales: s, channels: c, payments: p, items: it };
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
 *   grant select, insert, delete on public.fin_item_sales to service_role;
 */
