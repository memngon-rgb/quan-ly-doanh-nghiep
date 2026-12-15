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
