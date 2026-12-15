// DÁN NGUYÊN TỆP NÀY VÀO APPS SCRIPT (gộp MEM_BANK_MAIL.gs + MEM_BANK_LOGIC.gs). Sinh bằng npm run build:gas, không sửa tay.

/**
 * MEM_BANK_MAIL.gs — tự đưa giao dịch VietinBank eFAST từ mail lên web (thay việc nhập sao kê tay).
 * Cần thêm tệp MEM_BANK_LOGIC.gs (sinh từ src/modules/bankmail bằng `npm run build:gas`) trong CÙNG project.
 *
 * Mỗi lượt chạy:
 *  1) Đọc mail mới từ VietinBank-eFAST@vietinbank.vn → bảng bank_mail_tx (nhật ký, chống trùng theo mã mail)
 *  2) Mail biến động số dư → dòng thu chi ở chi nhánh CÔNG TY (đã có sẵn thì chỉ ghép, không tạo trùng),
 *     tự phân loại bằng đúng luật lúc nhập sao kê; không chắc thì để "Chưa phân loại"
 *  3) Mail điện chờ duyệt / đã duyệt → tạo hoặc cập nhật lệnh chi; mail trừ tiền khớp nội dung lệnh → Đã chi
 *  4) Kiểm chuỗi số dư; nếu hở (thiếu mail) thì ghi log để đối chiếu sao kê
 *
 * CHẠY Ở ĐÂU: project Apps Script tạo bằng chính Gmail NHẬN mail eFAST. Không tốn token Claude: chạy trên máy chủ Google.
 * Script Properties: SB_WEB_KEY = khoá sb_secret_… của project WEB (giống MEM_WEB_SYNC.gs)
 *
 * Hàm chạy tay:
 *   memBANK_thu()        in kết quả đọc 20 mail gần nhất, KHÔNG ghi gì
 *   memBANK_napLai()     nạp mail từ NAP_TU_NGAY vào bảng nhật ký (bấm Run lại tới khi log báo XONG)
 *   memBANK_thuXuLy()    in kế hoạch sẽ ghép/tạo bao nhiêu dòng, KHÔNG ghi gì
 *   memBANK_xuLy()       ghi thật lên web phần đã nạp
 *   memBANK_caiTrigger() cài chạy tự động 5 phút/lần; memBANK_goTrigger() gỡ
 */

var MEMBANK = {
  URL: 'https://cvzbpqhncnygmdndliks.supabase.co',
  FROM: 'VietinBank-eFAST@vietinbank.vn',
  COMPANY_ACCOUNT: '119002970964',   // tài khoản thanh toán của công ty trên eFAST
  COMPANY_BRANCH: 'CÔNG TY',         // chi nhánh trên web nhận các giao dịch ngân hàng
  NAP_TU_NGAY: '2026/12/01',         // nạp lại mail từ ngày này (đã nhập sao kê tới 09/12: phần trùng chỉ ghép)
  SO_THREAD_MOI_LUOT: 20,
  GIOI_HAN_MS: 270000,               // 4,5 phút; Apps Script cắt ở 6 phút
  PHUT_TRIGGER: 5,
};

// ================= chạy tự động =================
function memBANK_tuDong() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;   // lượt trước chưa xong
  try {
    var p = PropertiesService.getScriptProperties();
    var q = 'from:' + MEMBANK.FROM + ' newer_than:2d';
    var moi = GmailApp.search(q, 0, 1);
    var last = moi.length ? moi[0].getLastMessageDate().getTime() : 0;
    // Không có mail mới và không còn việc dở: thoát ngay (gần như không tốn hạn mức)
    if (last <= +(p.getProperty('BANK_LAST_TS') || 0) && p.getProperty('BANK_DO_DANG') !== '1') return;
    var n = memBANK_quet_(q, 0, Date.now(), null);
    p.setProperty('BANK_LAST_TS', String(last));
    p.setProperty('BANK_DO_DANG', '1');
    var kq = memBANK_xuLy_(false);
    p.setProperty('BANK_DO_DANG', '0');
    console.log('Tự động: đọc ' + n.mail + ' mail. ' + kq.msg);
  } finally {
    lock.releaseLock();
  }
}

function memBANK_caiTrigger() {
  memBANK_goTrigger();
  ScriptApp.newTrigger('memBANK_tuDong').timeBased().everyMinutes(MEMBANK.PHUT_TRIGGER).create();
  console.log('Đã cài chạy memBANK_tuDong ' + MEMBANK.PHUT_TRIGGER + ' phút/lần');
}

function memBANK_goTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'memBANK_tuDong') ScriptApp.deleteTrigger(t);
  });
}

// ================= chạy tay =================
function memBANK_napLai() {
  var p = PropertiesService.getScriptProperties();
  // Mail mới về đẩy danh sách xuống: lùi 5 thread cho chắc, trùng thì bảng tự bỏ qua.
  var start = Math.max(0, +(p.getProperty('BANK_NAP_START') || 0) - 5);
  var q = 'from:' + MEMBANK.FROM + ' after:' + MEMBANK.NAP_TU_NGAY;
  var kq = memBANK_quet_(q, start, Date.now(), function (viTri) { p.setProperty('BANK_NAP_START', String(viTri)); });
  if (kq.het) {
    p.deleteProperty('BANK_NAP_START');
    console.log('XONG: lượt này nạp ' + kq.ghi + ' dòng từ ' + kq.mail + ' mail. Tiếp theo: chạy memBANK_thuXuLy để xem kế hoạch.');
  } else {
    console.log('CHƯA XONG: lượt này nạp ' + kq.ghi + ' dòng, dừng ở thread thứ ' + kq.viTri + '. Bấm Run lại.');
  }
}

function memBANK_thuXuLy() { console.log(memBANK_xuLy_(true).msg); }
function memBANK_xuLy() { console.log(memBANK_xuLy_(false).msg); }

function memBANK_thu() {
  var threads = GmailApp.search('from:' + MEMBANK.FROM, 0, 10), dem = 0;
  for (var i = 0; i < threads.length && dem < 20; i++) {
    var msgs = threads[i].getMessages();
    for (var j = msgs.length - 1; j >= 0 && dem < 20; j--, dem++) {
      var r = memBANK_docMail_(msgs[j]);
      console.log(msgs[j].getSubject().slice(0, 60) + ' → ' + (r ? JSON.stringify(r) : 'BỎ QUA'));
    }
  }
}

// ================= 1) đọc mail → bank_mail_tx =================
function memBANK_quet_(query, start, t0, luuViTri) {
  var tong = { ghi: 0, mail: 0, het: false, viTri: start };
  while (Date.now() - t0 < MEMBANK.GIOI_HAN_MS) {
    var threads = GmailApp.search(query, tong.viTri, MEMBANK.SO_THREAD_MOI_LUOT);
    if (!threads.length) { tong.het = true; break; }
    var rows = [];
    threads.forEach(function (th) {
      th.getMessages().forEach(function (m) {
        tong.mail++;
        var r = memBANK_docMail_(m);
        if (r) rows.push(r);
      });
    });
    memBANK_post_('bank_mail_tx?on_conflict=msg_id', rows, 'resolution=ignore-duplicates,return=minimal');
    tong.ghi += rows.length;
    tong.viTri += threads.length;
    if (luuViTri) luuViTri(tong.viTri);
    if (threads.length < MEMBANK.SO_THREAD_MOI_LUOT) { tong.het = true; break; }
  }
  return tong;
}

function memBANK_docMail_(m) {
  if (m.getFrom().toLowerCase().indexOf('@vietinbank.vn') < 0) return null;
  var r = memBANK_phanTich_(m.getSubject(), m.getBody());
  if (!r) return null;
  r.msg_id = m.getId();
  r.mail_at = m.getDate().toISOString();
  var auth = m.getHeader('Authentication-Results') || '';
  r.auth_ok = /(dkim|dmarc|spf)=pass[^;]*vietinbank\.vn/i.test(auth);
  return r;
}

/** Hàm thuần (không gọi Gmail) để kiểm thử được. Trả null nếu không phải mail giao dịch. */
function memBANK_phanTich_(subject, html) {
  var t = memBANK_chu_(html);
  var s = (subject || '').toLowerCase();
  var lay = function (re) { var x = t.match(re); return x ? x[1].trim() : null; };

  if (s.indexOf('xin thong bao') >= 0 || /Transaction amount:/.test(t)) {
    var ngay = lay(/Transaction date:\s*(\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2})/);
    var tien = lay(/Transaction amount:\s*([+\-]?[\d,.]+)\s*VND/);
    if (!ngay || !tien) return null;
    var so = lay(/Current balance:\s*(-?[\d,.]+)\s*VND/);
    return {
      kind: 'balance',
      tx_time: memBANK_gio_(ngay),
      account_no: lay(/Tài khoản\/Account:\s*(\d+)/),
      amount: memBANK_so_(tien),
      balance: so === null ? null : memBANK_so_(so),
      counter_account: lay(/Corresponsive account:\s*(.*?)\s*Tên tài khoản đối ứng/) || null,
      counter_name: lay(/Corresponsive name:\s*(.*?)\s*Nội dung\/Remarks:/) || null,
      remarks: lay(/Remarks:\s*(.*?)\s*Kênh chuyển tiền/) || '',
      channel: lay(/Channel:\s*(.*?)\s*Tra cứu/) || null,
      order_no: null,
    };
  }

  var kind = s.indexOf('phê duyệt thành công') >= 0 ? 'order_approved'
           : s.indexOf('chờ phê duyệt') >= 0 ? 'order_pending' : null;
  if (!kind) return null;
  var ma = lay(/Transaction ID:\s*(\S+)/);
  var tong = lay(/Total of Amount:\s*([\d,.]+)\s*VND/);
  if (!ma || !tong) return null;
  return {
    kind: kind, tx_time: null, account_no: null,
    amount: memBANK_so_(tong), balance: null,
    counter_account: null, counter_name: null,
    remarks: lay(/Nội dung giao dịch:\s*(.*?)\s*Trường hợp Quý khách/) || '',
    channel: null, order_no: ma,
  };
}

// ================= 2–4) xử lý bank_mail_tx → thu chi, lệnh chi =================
function memBANK_xuLy_(thu) {
  var cho = memBANK_get_('bank_mail_tx?processed_at=is.null&order=mail_at&limit=2000');
  if (!cho.length) return { msg: 'Không có mail mới cần xử lý.' };

  var ngayBal = cho.filter(function (m) { return m.kind === 'balance' && m.tx_time; })
    .map(function (m) { return MemBank.vnDate(m.tx_time); }).sort();
  var branches = memBANK_get_('branches?select=id,name');
  var cty = branches.filter(function (b) { return b.name === MEMBANK.COMPANY_BRANCH; })[0];
  if (!cty) throw new Error('Không thấy chi nhánh "' + MEMBANK.COMPANY_BRANCH + '" trên web');
  var owner = memBANK_get_('profiles?select=id&role=eq.owner&is_active=eq.true&order=created_at&limit=1')[0];
  if (!owner) throw new Error('Không thấy tài khoản Chủ trên web để ghi người tạo');

  var txs = [], linked = [];
  if (ngayBal.length) {
    var tu = memBANK_congNgay_(ngayBal[0], -1), den = memBANK_congNgay_(ngayBal[ngayBal.length - 1], 1);
    txs = memBANK_get_('fin_transactions?select=id,branch_id,tx_date,type,amount,method,note,counterparty_account,counterparty_name'
      + '&method=eq.transfer&tx_date=gte.' + tu + '&tx_date=lte.' + den + '&limit=10000');
    linked = memBANK_get_('bank_mail_tx?select=matched_tx_id&matched_tx_id=not.is.null&tx_time=gte.' + memBANK_congNgay_(tu, -2) + 'T00:00:00%2B07:00&limit=10000')
      .map(function (r) { return r.matched_tx_id; });
  }
  var cats = memBANK_get_('fin_categories?select=id,name,type,is_active&limit=1000');
  var partners = memBANK_get_('pay_partners?select=*&limit=5000');
  var accounts = memBANK_get_('pay_accounts?select=*&limit=10000');
  var orders = memBANK_get_('pay_orders?select=*&limit=10000');

  // ---- thu chi ----
  var plan = MemBank.planBalance({
    mails: cho, txs: txs, linkedTxIds: new Set(linked), companyBranchId: cty.id, createdBy: owner.id,
    companyAccount: MEMBANK.COMPANY_ACCOUNT, cats: cats, partners: partners, accounts: accounts, orders: orders,
  });
  var gio = new Date().toISOString();
  var capNhat = {};   // msg_id → các cột cần ghi lại vào bank_mail_tx
  plan.link.forEach(function (l) { capNhat[l.msg_id] = { matched_tx_id: l.tx_id, processed_at: gio }; });
  plan.skip.forEach(function (s) { capNhat[s.msg_id] = { processed_at: gio, skip_reason: s.why }; });
  var taoMoi = plan.create.map(function (c) { return c.row; });
  if (!thu && taoMoi.length) {
    // Lượt trước có thể đã tạo rồi mà chưa kịp đánh dấu: dò theo khoá chống trùng trước khi tạo
    var keys = taoMoi.map(function (r) { return r.external_key; });
    var co = {};
    for (var i = 0; i < keys.length; i += 50) {
      // UrlFetchApp từ chối URL có ký tự | hoặc " chưa mã hoá ("Invalid argument") → mã hoá từng khoá
      memBANK_get_('fin_transactions?select=id,external_key&external_key=in.(' + keys.slice(i, i + 50).map(encodeURIComponent).join(',') + ')')
        .forEach(function (r) { co[r.external_key] = r.id; });
    }
    var can = taoMoi.filter(function (r) { return !co[r.external_key]; });
    var ra = memBANK_post_('fin_transactions?select=id,external_key', can, 'return=representation');
    (ra || []).forEach(function (r) { co[r.external_key] = r.id; });
    plan.create.forEach(function (c) { capNhat[c.msg_id] = { matched_tx_id: co[c.row.external_key], processed_at: gio }; });
  }

  // ---- lệnh chi ----
  var txOfMail = new Map();
  Object.keys(capNhat).forEach(function (id) { if (capNhat[id].matched_tx_id) txOfMail.set(id, capNhat[id].matched_tx_id); });
  var debit = memBANK_get_('bank_mail_tx?select=*&kind=eq.balance&amount=lt.0&matched_tx_id=not.is.null&mail_at=gte.'
    + new Date(Date.now() - 45 * 86400000).toISOString() + '&limit=5000');
  debit.forEach(function (m) { txOfMail.set(m.msg_id, m.matched_tx_id); });
  var mailMap = {};
  cho.concat(debit).forEach(function (m) { mailMap[m.msg_id] = m; });
  var mails = Object.keys(mailMap).map(function (k) { return mailMap[k]; });
  var op = MemBank.planOrders({ mails: mails, orders: orders, accounts: accounts, txOfMail: txOfMail });
  op.done.forEach(function (id) { capNhat[id] = Object.assign(capNhat[id] || {}, { processed_at: gio }); });

  var daChi = op.update.filter(function (u) { return u.patch.status === 'paid'; }).length
    + op.create.filter(function (o) { return o.status === 'paid'; }).length;
  var msg = (thu ? '[THỬ, CHƯA GHI] ' : '') + 'Thu chi: ghép ' + plan.link.length + ' dòng có sẵn, tạo ' + plan.create.length
    + ' dòng mới' + (plan.skip.length ? ', bỏ qua ' + plan.skip.length : '') + '. Lệnh chi: tạo ' + op.create.length
    + ', cập nhật ' + op.update.length + ' (đã chi ' + daChi + ').';

  if (!thu) {
    memBANK_post_('pay_orders', op.create, 'return=minimal');
    op.update.forEach(function (u) { memBANK_req_('patch', 'pay_orders?id=eq.' + u.id, u.patch, 'return=minimal'); });
    // ghi lại nhật ký: upsert cả dòng (đủ cột bắt buộc) để một lần gọi
    var rows = Object.keys(capNhat).map(function (id) { return Object.assign({}, mailMap[id], capNhat[id]); })
      .filter(function (r) { return r.msg_id && r.processed_at; });
    memBANK_post_('bank_mail_tx?on_conflict=msg_id', rows, 'resolution=merge-duplicates,return=minimal');
  } else {
    plan.create.slice(0, 15).forEach(function (c) { console.log('  sẽ tạo: ' + c.row.tx_date + ' ' + c.row.type + ' ' + c.row.amount + ' ' + c.row.note.slice(0, 60)); });
    op.create.slice(0, 15).forEach(function (o) { console.log('  sẽ tạo lệnh: ' + o.order_no + ' ' + o.amount + ' ' + o.supplier_raw + ' (' + o.status + ')'); });
  }

  // ---- kiểm chuỗi số dư 3 ngày gần nhất ----
  var gan = memBANK_get_('bank_mail_tx?select=msg_id,kind,mail_at,tx_time,amount,balance&kind=eq.balance&tx_time=gte.'
    + new Date(Date.now() - 3 * 86400000).toISOString() + '&order=tx_time&limit=5000');
  var ho = MemBank.balanceGaps(gan);
  if (ho.length) msg += ' CẢNH BÁO: chuỗi số dư hở ' + ho.length + ' chỗ (có thể thiếu mail), đầu tiên lúc ' + ho[0].tx_time
    + ': lẽ ra ' + ho[0].expected + ', mail ghi ' + ho[0].got + '. Đối chiếu sao kê eFAST ngày đó.';
  return { msg: msg };
}

// ================= tiện ích =================
function memBANK_chu_(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#8203;|&#x200b;|​/gi, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ');
}
function memBANK_so_(s) { return parseInt(String(s).replace(/[,.\s]/g, ''), 10); } // VND không có phần lẻ
function memBANK_gio_(s) { // "15/12/2026 04:54:11" giờ Việt Nam → ISO có múi giờ
  var p = s.split(' '), d = p[0].split('/');
  return d[2] + '-' + d[1] + '-' + d[0] + 'T' + p[1] + '+07:00';
}
function memBANK_congNgay_(ngay, n) {
  var p = ngay.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n, 12));
  return d.toISOString().slice(0, 10);
}

function memBANK_get_(path) { return memBANK_req_('get', path) || []; }
function memBANK_post_(path, rows, prefer) {
  var out = [];
  for (var i = 0; i < rows.length; i += 200) {
    var r = memBANK_req_('post', path, rows.slice(i, i + 200), prefer);
    if (r) out = out.concat(r);
  }
  return out;
}
function memBANK_req_(method, path, body, prefer) {
  var key = PropertiesService.getScriptProperties().getProperty('SB_WEB_KEY');
  if (!key) throw new Error('Thiếu Script Property SB_WEB_KEY');
  var opt = { method: method, muteHttpExceptions: true, headers: { apikey: key, Authorization: 'Bearer ' + key } };
  if (prefer) opt.headers.Prefer = prefer;
  if (body !== undefined) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  var res = UrlFetchApp.fetch(MEMBANK.URL + '/rest/v1/' + path, opt);
  var code = res.getResponseCode(), txt = res.getContentText();
  if (code >= 300) throw new Error(method.toUpperCase() + ' ' + path.split('?')[0] + ' lỗi ' + code + ': ' + txt.slice(0, 300));
  return txt ? JSON.parse(txt) : null;
}

if (typeof module !== 'undefined') module.exports = { memBANK_phanTich_: memBANK_phanTich_ };


// TỆP SINH TỰ ĐỘNG từ src/modules/bankmail (npm run build:gas). Không sửa tay: sửa mã nguồn rồi build lại.
"use strict";
var MemBank = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/modules/bankmail/gas.ts
  var gas_exports = {};
  __export(gas_exports, {
    balanceGaps: () => balanceGaps,
    planBalance: () => planBalance,
    planOrders: () => planOrders,
    recipientFromRemarks: () => recipientFromRemarks,
    vnDate: () => vnDate
  });

  // src/modules/payables/logic.ts
  var plain = (s) => String(s != null ? s : "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").replace(/\s+/g, " ").trim().toUpperCase();
  function invoiceFromNote(note) {
    const c = plain(note);
    const hd = c.match(/THEO\s+HD\s+(?:SO:?\s*)?(\S+)/);
    const ddh = c.match(/THEO\s+DDH\s+(?:TU\s+)?NGAY\s+(\S+)/);
    const th = c.match(/THANG\s+(\d{1,2}\.\d{4})/);
    return hd ? hd[1].replace(/[;,]+$/, "") : ddh ? `DDH ${ddh[1].replace(/[;,]+$/, "")}` : th ? `Tháng ${th[1]}` : "";
  }

  // src/modules/finance/autocat.ts
  var UNCLASSIFIED = { expense: "Chưa phân loại (chi)", income: "Chưa phân loại (thu)" };
  var NVL = "Nguyên vật liệu";
  var MARKET = "Nguyên vật liệu";
  var CCDC = "Hóa phẩm, CCDC, văn phòng phẩm";
  var SUPPLIES = "Vật tư tiêu hao (bao bì, túi, giấy, ca đong)";
  var SHIP = "Ship, vận chuyển";
  var SHIP_NCC = "Ship nguyên vật liệu từ NCC";
  var SHIP_EVENT = "Chi phí sự kiện (ship, mua đồ, vật phẩm)";
  var SHIP_HOTLINE = "Ship hàng cho khách (hotline)";
  var INTERNAL = "Vận chuyển nội bộ (bếp - cửa hàng, thuê xe, lái xe)";
  var SUB_TO_CAT = {
    "Nhân sự": "Lương nhân viên",
    "BHXH": "BHXH công ty",
    "Mặt bằng": "Thuê mặt bằng",
    "Bảo vệ": "Lương bảo vệ, gửi xe",
    "Thuê thiết bị": "Thuê máy rửa chén",
    "Thuê kho": "Thuê kho lạnh",
    "Vận chuyển": INTERNAL
  };
  var NAME_RULES = [
    [/\bTTL\b/, "Thuê máy rửa chén", "high", "Công ty TTL"],
    [/\bSGS\b|DICH VU BAO VE/, "Lương bảo vệ, gửi xe", "high", "Dịch vụ bảo vệ SGS"],
    [/LANDSCAPE/, "Thuê mặt bằng", "high", "Landscape (thuê mặt bằng, dịch vụ)"],
    [/KHO LANH/, "Thuê kho lạnh", "high", "Kho lạnh"],
    [/TTCPSC/, "Sửa chữa, bảo trì", "high", "Lệnh chi sửa chữa"],
    [/ATTP|ATVSTP|ATVC/, "Giấy phép ATVSTP, khóa học", "high", "ATVSTP"],
    [/CTY TNHH IN |IN AN/, "In ấn", "high", "In ấn"]
  ];
  var RULES = [
    [/BAO HIEM XA HOI|BHXH/, "BHXH công ty", "high", "Có chữ BHXH"],
    [/LUONG|TAM UNG LUONG/, "Lương nhân viên", "high", "Có chữ lương"],
    [/KHOAN VAY|TRA NO NGAN HANG|VPBANK|GFIN/, "Trả vay ngân hàng", "high", "Khoản vay"],
    [/HOAN COC|DAT COC|THANH TOAN COC/, "Đặt cọc, hoàn cọc", "high", "Cọc"],
    [/TIEN THUE LAI XE|THUE LAI XE|VAN CHUYEN|VANCHUYEN|XE VAN/, INTERNAL, "high", "Thuê xe, chuyển hàng"],
    [/GIA HAN TOKEN|VISNAM|PHAN MEM|HRM|IPOS|MISA|WIFI|INTERNET|FPT/, "Phần mềm (kho, nhân sự, kế toán)", "high", "Phần mềm, token"],
    [/FACEBOOK|GOOGLE ADS|TIKTOK|META\b|QUANG CAO|\bADS\b/, "Chạy quảng cáo nền tảng", "high", "Quảng cáo"],
    [/TIEN NUOC|TAM UNG TIEN NUOC/, "Nước", "low", "Có thể là tạm ứng nhân sự"],
    [/TIEN DIEN|HOA DON DIEN/, "Điện", "low", "Tiền điện"],
    [/TAM TRE|XIEN TRE/, SUPPLIES, "high", "Tăm tre, xiên tre"],
    [/MUA TUI|TUI ?RAC|TUI DONG|TUI NILON|TUI CHUOM/, SUPPLIES, "high", "Túi"],
    [/\bRAC\b/, "Rác", "high", "Rác"],
    [/GIU XE|GUI XE/, "Gửi xe", "high", "Gửi xe"],
    [/IN AN/, "In ấn", "high", "In ấn"],
    [/DIET CHUOT/, "Diệt chuột, vệ sinh", "high", "Diệt chuột"],
    [/NUOC UONG|DO CUNG|TEST MON/, "Nước uống, đồ cúng, test món", "high", "Nước uống, đồ cúng"],
    [/HOAN TIEN|HUY BILL/, "Hoàn tiền cho khách", "high", "Hoàn tiền"],
    [/PHI NOP TIEN|PHI NGAN HANG/, "Phí ngân hàng", "high", "Phí ngân hàng"],
    [/\bSUA\b(\s+\d+)?\s+(QUAT|TU|MAY|BEP|DIEN|NUOC|ONG|CUA|BON|TL|TU LANH|XE)|SUA CHUA|BAO TRI/, "Sửa chữa, bảo trì", "high", "Sửa đồ"],
    [/NHANG|\bHUONG\b.*CUNG|DO CUNG/, "Nước uống, đồ cúng, test món", "high", "Nhang, đồ cúng"],
    [/THUNG CARTON|XIEN QUE|TUI PE|DAY THUN|MANG BOC|GIAY BAC/, SUPPLIES, "high", "Vật tư đóng gói"],
    [/KHAN LAU|\bRO\b|MUNG HAP|BAT LUA|CANH QUAT|ONG NUOC|CHOI|CAY LAU|GANG TAY|BAO TAY/, CCDC, "high", "Dụng cụ, hóa phẩm"],
    [/PHOTO|\bIN SO\b/, "In ấn", "high", "Photo, in"],
    [/SO SACH|\bCKS\b|VAN PHONG PHAM/, CCDC, "low", "Văn phòng phẩm, giấy tờ kế toán"],
    [/SUA TUOI|BACH HOA XANH|\bBHX\b|CO\.?OP|WINMART/, MARKET, "low", "Mua lẻ ở siêu thị"],
    // Ship: tách theo mục đích. Thứ tự quan trọng (sự kiện, hotline, NCC, nội bộ trước ship chung)
    [/(SHIP|VAN CHUYEN).*SU KIEN|SU KIEN.*SHIP/, SHIP_EVENT, "high", "Ship cho sự kiện"],
    [/SHIP.*\bSK\b|\bDON SK\b/, SHIP_EVENT, "high", "Ship đơn sự kiện (SK)"],
    [/(SHIP|GRAB).*HOTLINE|HOTLINE.*SHIP/, SHIP_HOTLINE, "high", "Ship đơn hotline"],
    [/SHIP.*(DON (CL|TD|NT)\d+|HOA DON (CL|TD|NT)|B2B|MEAL ?BOX|LIVE SHOPEE)|PHI SHIP DON/, SHIP_HOTLINE, "high", "Ship đơn cho khách (hotline, B2B, mealbox)"],
    [/(SHIP|GIAO|LAY).*(NCC|NHA CUNG CAP)|\bVE NCC\b/, SHIP_NCC, "high", "Ship hàng của NCC"],
    [/(SHIP|GIAO|LAY|NHAN).*(TAO PHO|TAU HU|SUA DAU|NUOC LEO|THIT|\bRAU\b|\bNHO\b|THANH LONG|TRAI CAY|\bPHO\b|BANH DUC|MAM BANH|NGUYEN LIEU|\bNVL\b)/, SHIP_NCC, "high", "Ship nguyên liệu (tào phớ, rau, trái cây…)"],
    [/(SHIP|GIAO|CHUYEN|VAN CHUYEN).*(BEP TONG|TU BEP|TU NGUYEN TRAI|TU THAO DIEN|TU CUU LONG|TU CL\b|TU TD\b|TU NT\b)|TU BEP TONG|TU CL\b/, INTERNAL, "high", "Chuyển hàng giữa bếp tổng và cửa hàng"],
    [/\bSHIP\b|SHIPPER|GRAB EXPRESS|GIAO HANG/, SHIP, "high", "Ship khác"],
    [/SU KIEN|BOOKING|QUA TANG/, "Sự kiện, booking, quà tặng", "high", "Sự kiện"],
    [/HOTLINE|\bHL\b|B2B|\b(CL|TD|NT)\d{3,}/, SHIP_HOTLINE, "low", "Đơn hotline, B2B"],
    [/GIAY|HOP\b|CA DONG|BAO BI|THIA|DUA\b|NAP\b|LY\b/, SUPPLIES, "low", "Đồ dùng, bao bì"],
    [/TAO PHO|NHO\b|THANH LONG|TRAI CAY|RAU\b|THIT\b|SUA DAU|BANH\b|\bPHO\b|BAKINGSODA/, MARKET, "low", "Mua nguyên liệu lẻ"],
    [/TU BEP TONG|BEP TONG|TU CL\b|TU NGUYEN TRAI|TU THAO DIEN|TU CUU LONG|NOITAO|NOI TAO/, INTERNAL, "low", "Chuyển hàng giữa bếp và cửa hàng"],
    [/NHAN HANG/, SHIP_NCC, "low", "Nhận hàng (có thể là hàng NCC)"],
    [/CHONG TRAN/, "Hóa phẩm, CCDC, văn phòng phẩm", "low", "Đồ dùng"],
    [/DUY TRI DICH VU|\bVAT\b/, "Phí ngân hàng", "low", "Phí dịch vụ ngân hàng"],
    [/\bMKT\b|MARKETING/, "Marketing", "low", "Marketing"],
    [/\bIN\b/, "In ấn", "low", "In ấn"],
    [/THUC PHAM|SODA|DAU CHUOI|NUOC LEO|BOC THUC PHAM|MUA HANG/, MARKET, "low", "Mua nguyên liệu lẻ"],
    [/BANG KEO|KHAN TRANG|ONG DIA|NC RUA CHEN|NUOC RUA CHEN|KHAN GIAY/, "Hóa phẩm, CCDC, văn phòng phẩm", "low", "Đồ dùng"],
    [/SUA CHUA|SUA MAY/, "Sửa chữa, bảo trì", "low", "Có thể là sữa chua (nguyên liệu) chứ không phải sửa chữa"]
  ];
  var INCOME_RULES = [
    [/NHA AN|\bNA ?-? ?\d{2,3}\b/, "Thu bán hàng Nhã An", "high", "Doanh thu bán Nhã An (mã NA-xxx)"],
    [/MOMO/, "Thu ví MoMo", "high", "Ví MoMo"],
    [/GRAB/, "Thu ví Grab", "high", "Grab thanh toán"],
    [/SHOPEE ?FOOD/, "Thu ShopeeFood", "high", "ShopeeFood thanh toán"],
    [/BEFOOD|BE FOOD/, "Thu BeFood", "high", "BeFood thanh toán"],
    [/XANH ?SM|\bGSM\b/, "Thu Xanh SM", "high", "Xanh SM / GSM"],
    [/MUON (DOANH THU|DT)|MUON DOANH|DIEU CHUYEN (NOI BO|DT|DOANH THU)|CHUYEN NOI BO/, "Thu nội bộ, điều chuyển", "high", "Điều chuyển nội bộ"],
    [/DAU DEN|DAU AN CU|DAU THAI|DAU DA QUA|PHE LIEU|THANH LY/, "Thu thanh lý (dầu đã qua sử dụng, phế liệu)", "high", "Thanh lý, phế liệu"],
    [/^DOANH THU TIEN MAT/, "Thu tiền mặt cửa hàng", "high", "Doanh thu tiền mặt"],
    [/NOP TIEN|DOANH THU TIEN MAT/, "Thu tiền mặt cửa hàng", "high", "Nộp tiền mặt vào tài khoản"],
    [/FUNDIIN|THANH TOAN XOI|COC XOI|DICH VU AN UONG|CK BEP MEM|TIEN CON LAI/, "Thu chuyển khoản khách", "high", "Khách chuyển khoản (đơn, cọc, trả góp Fundiin)"],
    [/TRA LAI TAI KHOAN|LAI TIEN GUI|TRA LAI DDA/, "Thu khác", "high", "Lãi tiền gửi"],
    [/LAM BE|LAM VO|BOI THUONG|DEN BU/, "Thu khác", "high", "Nhân viên đền bù đồ hư"],
    [/CHI SAI|THU NHAM|HOAN TIEN|HOAN LAI|THU LAI TIEN|LAP PHIEU CHI/, "Thu khác", "low", "Hoàn, thu nhầm"],
    [/CT DEN|MBVCB|VCBCSH|CK DON|TRANSFERS MONEY|CHUYEN TIEN|CHUYEN KHOAN|TT CTY TNHH MEM NGON|TT XOI MEM|IBFT/, "Thu chuyển khoản khách", "low", "Tiền chuyển khoản vào"]
  ];
  function suggestCategory(t, partnerFor) {
    const note = plain(t.note);
    if (t.type === "income") {
      for (const [re, cat, conf, why] of INCOME_RULES) if (re.test(note)) return { cat, conf, why };
      return null;
    }
    const p = partnerFor(t);
    if (p) {
      if (p.kind === "operating" && SUB_TO_CAT[p.sub_kind]) return { cat: SUB_TO_CAT[p.sub_kind], conf: "high", why: `Đối tác ${p.name} (${p.sub_kind})` };
      if (p.kind === "supplier") return { cat: /BAO BI/.test(plain(p.name)) ? SUPPLIES : NVL, conf: "high", why: `Nhà cung cấp ${p.name}` };
    }
    for (const [re, cat, conf, why] of NAME_RULES) if (re.test(note)) return { cat, conf, why };
    if (/TTCPMH?\b/.test(note)) return { cat: /BAO BI|TUI|GIAY/.test(note) ? SUPPLIES : NVL, conf: "high", why: "Lệnh chi mua hàng" };
    for (const [re, cat, conf, why] of RULES) if (re.test(note)) return { cat, conf, why };
    if (/MEM NGON TTCP/.test(note)) return { cat: NVL, conf: "low", why: "Lệnh chi công ty, chưa rõ loại" };
    return null;
  }
  function needsCategory(t, cats) {
    var _a;
    if (!t.category_id) return true;
    const n = (_a = cats.find((c) => c.id === t.category_id)) == null ? void 0 : _a.name;
    return n === "Chi khác" || n === "Ship, vận chuyển" || n === "Thu khác" || n === UNCLASSIFIED.expense || n === UNCLASSIFIED.income;
  }
  function partnerLookup(partners, accounts, orders = []) {
    const byId = new Map(partners.map((p) => [p.id, p]));
    const byAcct = new Map(accounts.map((a) => [a.account_no, byId.get(a.partner_id)]));
    const refs = orders.map((o) => ({ amount: o.amount, ref: plain(o.invoice_no).replace(/^DDH\s+/, "").trim(), partner: byAcct.get(o.account_no) })).filter((o) => o.ref.length >= 3 && o.partner);
    return (t) => {
      var _a;
      if (t.counterparty_account) {
        const p = byAcct.get(t.counterparty_account);
        if (p) return p;
      }
      const note = plain(t.note);
      return (_a = refs.find((o) => o.amount === t.amount && note.includes(o.ref))) == null ? void 0 : _a.partner;
    };
  }
  function autoCategorize(rows, cats, partnerFor) {
    const byName = new Map(cats.filter((c) => c.is_active).map((c) => [`${c.type}|${c.name}`, c]));
    let n = 0;
    for (const r of rows) {
      if (!needsCategory(r, cats)) continue;
      const s = suggestCategory(r, partnerFor);
      const c = (s == null ? void 0 : s.conf) === "high" ? byName.get(`${r.type}|${s.cat}`) : void 0;
      if (c && c.id !== r.category_id) {
        r.category_id = c.id;
        n++;
      }
    }
    return n;
  }

  // src/modules/bankmail/logic.ts
  function vnDate(iso) {
    return new Date(new Date(iso).getTime() + 7 * 36e5).toISOString().slice(0, 10);
  }
  var dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
  var alnum = (s) => plain(s).replace(/[^A-Z0-9]/g, "");
  var body = (s) => {
    const t = String(s != null ? s : "").split(" | ")[0];
    if (t.trim() === "null") return "";
    return plain(t).replace(/;\s*THOI GIAN GD:.*$/, "").replace(/^(CT (DI|DEN):\S+|SO GD( GOC)?:\s*\S+|(\d{3}[A-Z0-9]{13}\s+)+)\s*/, "").trim();
  };
  function sameText(a, b) {
    const x = body(a), y = body(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const k = 25;
    return x.length >= k && y.includes(x.slice(0, k)) || y.length >= k && x.includes(y.slice(0, k));
  }
  function planBalance(opts) {
    var _a;
    const plan = { link: [], create: [], skip: [] };
    const used = new Set(opts.linkedTxIds);
    const pending = opts.mails.filter((m) => m.kind === "balance" && !m.matched_tx_id && m.tx_time).sort((a, b) => a.tx_time.localeCompare(b.tx_time));
    for (const m of pending) {
      if (m.auth_ok === false) {
        plan.skip.push({ msg_id: m.msg_id, why: "Gmail không xác thực được người gửi là vietinbank.vn" });
        continue;
      }
      if (opts.companyAccount && m.account_no && m.account_no !== opts.companyAccount) {
        plan.skip.push({ msg_id: m.msg_id, why: `Tài khoản ${m.account_no} không phải tài khoản công ty` });
        continue;
      }
      const type = m.amount >= 0 ? "income" : "expense";
      const amount = Math.abs(m.amount);
      const date = vnDate(m.tx_time);
      const cands = opts.txs.filter((t) => !used.has(t.id) && t.method === "transfer" && t.type === type && t.amount === amount && Math.abs(dayDiff(t.tx_date, date)) <= 1);
      const hit = (_a = cands.find((t) => sameText(t.note, m.remarks))) != null ? _a : cands.find((t) => !!m.counter_account && t.counterparty_account === m.counter_account);
      if (hit) {
        used.add(hit.id);
        plan.link.push({ msg_id: m.msg_id, tx_id: hit.id });
        continue;
      }
      plan.create.push({
        msg_id: m.msg_id,
        row: {
          branch_id: opts.companyBranchId,
          tx_date: date,
          type,
          category_id: null,
          amount,
          method: "transfer",
          note: m.remarks,
          receipt_path: null,
          source: "import",
          external_key: `efast|${m.msg_id}`,
          counterparty_account: m.counter_account || null,
          counterparty_name: m.counter_name || null,
          created_by: opts.createdBy
        }
      });
    }
    const rows = plan.create.map((c) => c.row);
    autoCategorize(rows, opts.cats, partnerLookup(opts.partners, opts.accounts, opts.orders));
    const unc = (t) => {
      var _a2, _b;
      return (_b = (_a2 = opts.cats.find((c) => c.type === t && c.name === UNCLASSIFIED[t])) == null ? void 0 : _a2.id) != null ? _b : null;
    };
    for (const r of rows) if (!r.category_id) r.category_id = unc(r.type);
    return plan;
  }
  function recipientFromRemarks(remarks) {
    var _a;
    const c = plain(remarks);
    const m = (_a = c.match(/\bCHO\s+(.+?)\s+(THEO|NGAY|HD|DDH)\b/)) != null ? _a : c.match(/\bCHO\s+(.+)$/);
    return m ? m[1].trim() : "";
  }
  function planOrders(opts) {
    var _a;
    const plan = { create: [], update: [], done: [] };
    const orders = opts.orders.map((o) => ({ ...o }));
    const touch = (o, patch) => {
      Object.assign(o, patch);
      const cur = plan.update.find((u) => u.id === o.id);
      if (cur) Object.assign(cur.patch, patch);
      else plan.update.push({ id: o.id, patch: { ...patch } });
    };
    const byNo = new Map(orders.filter((o) => o.order_no).map((o) => [o.order_no, o]));
    const created = /* @__PURE__ */ new Map();
    const orderMails = opts.mails.filter((m) => (m.kind === "order_pending" || m.kind === "order_approved") && !m.processed_at && m.order_no && m.auth_ok !== false).sort((a, b) => a.mail_at.localeCompare(b.mail_at));
    for (const m of orderMails) {
      const approved = m.kind === "order_approved";
      const no = m.order_no;
      let o = byNo.get(no);
      if (!o) {
        o = orders.find((x) => !x.order_no && x.status !== "cancelled" && x.amount === m.amount && body(x.note) === body(m.remarks) && !plan.update.some((u) => u.id === x.id && u.patch.order_no));
        if (o) {
          touch(o, { order_no: no });
          byNo.set(no, o);
        }
      }
      if (o) {
        if (approved && !o.approved_at) touch(o, { approved_at: m.mail_at });
      } else {
        const c = created.get(no);
        if (c) {
          if (approved && !c.approved_at) c.approved_at = m.mail_at;
        } else {
          const supplier_raw = recipientFromRemarks(m.remarks);
          const key = alnum(supplier_raw);
          const accts = key.length >= 6 ? opts.accounts.filter((a) => alnum(a.seen_name) === key) : [];
          const row = {
            order_no: no,
            account_no: accts.length === 1 ? accts[0].account_no : "",
            supplier_raw,
            invoice_no: invoiceFromNote(m.remarks),
            invoice_date: null,
            amount: m.amount,
            order_date: vnDate(m.mail_at),
            status: "pending",
            paid_date: null,
            paid_tx_id: null,
            note: m.remarks.slice(0, 300),
            approved_at: approved ? m.mail_at : null,
            source: "efast-mail"
          };
          created.set(no, row);
          plan.create.push(row);
        }
      }
      plan.done.push(m.msg_id);
    }
    const debits = opts.mails.filter((m) => m.kind === "balance" && m.amount < 0 && m.tx_time && opts.txOfMail.has(m.msg_id) && m.auth_ok !== false).sort((a, b) => a.tx_time.localeCompare(b.tx_time));
    const usedTx = new Set(orders.map((o) => o.paid_tx_id).filter(Boolean));
    const open = [...orders.filter((o) => o.status === "pending"), ...plan.create.filter((o) => o.status === "pending")];
    for (const d of debits) {
      const txId = opts.txOfMail.get(d.msg_id);
      if (usedTx.has(txId)) continue;
      const date = vnDate(d.tx_time);
      const o = open.filter((x) => x.status === "pending" && x.amount === -d.amount && body(x.note) !== "" && body(x.note) === body(d.remarks) && (!x.order_date || date >= x.order_date)).sort((a, b) => {
        var _a2, _b;
        return Number(!!b.approved_at) - Number(!!a.approved_at) || ((_a2 = b.order_date) != null ? _a2 : "").localeCompare((_b = a.order_date) != null ? _b : "");
      })[0];
      if (!o) continue;
      usedTx.add(txId);
      const patch = { status: "paid", paid_date: date, paid_tx_id: txId };
      if (!o.account_no && d.counter_account) patch.account_no = d.counter_account;
      if (!o.supplier_raw && d.counter_name) patch.supplier_raw = d.counter_name;
      if ("id" in o) touch(o, patch);
      else Object.assign(o, patch);
    }
    const pay = (o, ds) => {
      ds.forEach((d) => usedTx.add(opts.txOfMail.get(d.msg_id)));
      const patch = { status: "paid", paid_date: vnDate(ds[0].tx_time), paid_tx_id: opts.txOfMail.get(ds[0].msg_id) };
      if (ds.length === 1 && !o.account_no && ds[0].counter_account) patch.account_no = ds[0].counter_account;
      if (ds.length === 1 && !o.supplier_raw && ds[0].counter_name) patch.supplier_raw = ds[0].counter_name;
      if ("id" in o) touch(o, patch);
      else Object.assign(o, patch);
    };
    const free = () => debits.filter((d) => !usedTx.has(opts.txOfMail.get(d.msg_id)));
    const inWindow = (o, d) => {
      if (!o.order_date) return false;
      const k = dayDiff(vnDate(d.tx_time), o.order_date);
      return k >= 0 && k <= 7;
    };
    const blank = open.filter((o) => o.status === "pending" && body(o.note) === "");
    for (const o of blank) {
      if (o.status !== "pending") continue;
      const groups = /* @__PURE__ */ new Map();
      free().filter((d) => inWindow(o, d)).forEach((d) => {
        var _a2;
        const k = d.tx_time.slice(0, 19);
        groups.set(k, [...(_a2 = groups.get(k)) != null ? _a2 : [], d]);
      });
      const g = [...groups.values()].filter((ds2) => ds2.length > 1 && -ds2.reduce((t, d) => t + d.amount, 0) === o.amount);
      if (g.length === 1) {
        pay(o, g[0]);
        continue;
      }
      const ds = free().filter((d) => -d.amount === o.amount && inWindow(o, d));
      const rivals = blank.filter((x) => x.status === "pending" && x.amount === o.amount);
      if (ds.length === 1 && rivals.length === 1) pay(o, ds);
    }
    const han = vnDate(new Date(((_a = opts.now) != null ? _a : Date.now()) - 3 * 864e5).toISOString());
    plan.create = plan.create.filter((o) => {
      var _a2;
      return o.status === "paid" || o.approved_at || ((_a2 = o.order_date) != null ? _a2 : "") >= han;
    });
    orders.filter((o) => {
      var _a2;
      return o.source === "efast-mail" && o.status === "pending" && !o.approved_at && ((_a2 = o.order_date) != null ? _a2 : "") < han;
    }).forEach((o) => touch(o, { status: "cancelled" }));
    return plan;
  }
  function balanceGaps(mails) {
    const xs = mails.filter((m) => m.kind === "balance" && m.tx_time && m.balance != null).sort((a, b) => a.tx_time.localeCompare(b.tx_time) || a.mail_at.localeCompare(b.mail_at));
    for (let i = 1; i < xs.length; i++) {
      const t = xs[i].tx_time;
      let j = i;
      while (j + 1 < xs.length && xs[j + 1].tx_time === t) j++;
      if (j === i) continue;
      for (let k = i; k <= j; k++) {
        const want = xs[k - 1].balance;
        const n = xs.slice(k, j + 1).findIndex((x) => want + x.amount === x.balance);
        if (n > 0) [xs[k], xs[k + n]] = [xs[k + n], xs[k]];
      }
      i = j;
    }
    const out = [];
    for (let i = 1; i < xs.length; i++) {
      const exp = xs[i - 1].balance + xs[i].amount;
      if (exp !== xs[i].balance) out.push({ msg_id: xs[i].msg_id, tx_time: xs[i].tx_time, expected: exp, got: xs[i].balance });
    }
    return out;
  }
  return __toCommonJS(gas_exports);
})();
