/**
 * MEM_BANK_MAIL.gs — đọc mail thông báo VietinBank eFAST, ghi vào bảng bank_mail_tx
 * (Supabase cvzbpqhncnygmdndliks, migration 0039_bank_mail.sql).
 *
 * CHẠY Ở ĐÂU: một project Apps Script tạo bằng chính tài khoản Gmail NHẬN mail eFAST
 * (script.google.com → New project → dán file này). GmailApp chỉ đọc được hộp thư của
 * người sở hữu project.
 *
 * Script Properties (Project Settings → Script properties):
 *   SB_WEB_KEY = khoá sb_secret_… của project WEB (giống MEM_WEB_SYNC.gs)
 *
 * Hàm chạy tay (chọn hàm ở thanh trên rồi bấm Run):
 *   memBANK_thu()        đọc 20 mail gần nhất, IN RA kết quả, KHÔNG ghi gì: để kiểm bộ đọc
 *   memBANK_napLai()     nạp mail cũ từ NAP_TU_NGAY. Mỗi lượt chạy tối đa ~4,5 phút rồi tự
 *                        lưu chỗ đang đọc; bấm Run lại tới khi log báo "XONG"
 *   memBANK_caiTrigger() cài chạy tự động 10 phút/lần (gọi memBANK_tuDong)
 *   memBANK_goTrigger()  gỡ chạy tự động
 *
 * Chỉ đọc mail từ VietinBank-eFAST@vietinbank.vn; mail QC (không có số tiền) tự bỏ qua.
 * Ghi kèm auth_ok = Gmail có xác thực người gửi là vietinbank.vn hay không, để lọc mail giả.
 * Chống trùng theo mã mail Gmail: chạy lại bao nhiêu lần cũng không sinh dòng trùng.
 */

var MEMBANK = {
  URL: 'https://cvzbpqhncnygmdndliks.supabase.co',
  FROM: 'VietinBank-eFAST@vietinbank.vn',
  NAP_TU_NGAY: '2026/10/01',  // nạp lại mail từ ngày này (định dạng tìm kiếm của Gmail)
  SO_THREAD_MOI_LUOT: 20,
  GIOI_HAN_MS: 270000,        // 4,5 phút; Apps Script cắt ở 6 phút
};

// ---------------- chạy tự động ----------------
function memBANK_tuDong() {
  var n = memBANK_quet_('from:' + MEMBANK.FROM + ' newer_than:2d', 0, Date.now(), null);
  console.log('Tự động: ghi ' + n.ghi + ' dòng từ ' + n.mail + ' mail');
}

function memBANK_caiTrigger() {
  memBANK_goTrigger();
  ScriptApp.newTrigger('memBANK_tuDong').timeBased().everyMinutes(10).create();
  console.log('Đã cài chạy memBANK_tuDong 10 phút/lần');
}

function memBANK_goTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'memBANK_tuDong') ScriptApp.deleteTrigger(t);
  });
}

// ---------------- nạp mail cũ ----------------
function memBANK_napLai() {
  var p = PropertiesService.getScriptProperties();
  // Mail mới về đẩy danh sách xuống: lùi 5 thread cho chắc, trùng thì bảng tự bỏ qua.
  var start = Math.max(0, +(p.getProperty('BANK_NAP_START') || 0) - 5);
  var q = 'from:' + MEMBANK.FROM + ' after:' + MEMBANK.NAP_TU_NGAY;
  var kq = memBANK_quet_(q, start, Date.now(), function (viTri) { p.setProperty('BANK_NAP_START', String(viTri)); });
  if (kq.het) {
    p.deleteProperty('BANK_NAP_START');
    console.log('XONG: lượt này ghi ' + kq.ghi + ' dòng từ ' + kq.mail + ' mail. Đã nạp hết mail từ ' + MEMBANK.NAP_TU_NGAY);
  } else {
    console.log('CHƯA XONG: lượt này ghi ' + kq.ghi + ' dòng từ ' + kq.mail + ' mail, dừng ở thread thứ ' + kq.viTri + '. Bấm Run lại.');
  }
}

// ---------------- kiểm bộ đọc, không ghi ----------------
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

// ---------------- lõi: quét, đọc, ghi ----------------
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
    memBANK_ghi_(rows);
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
  r.auth_ok = /(dkim|dmarc)=pass[^;]*vietinbank\.vn/i.test(auth);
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

// ---------------- tiện ích ----------------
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

function memBANK_ghi_(rows) {
  if (!rows.length) return;
  var key = PropertiesService.getScriptProperties().getProperty('SB_WEB_KEY');
  if (!key) throw new Error('Thiếu Script Property SB_WEB_KEY');
  for (var i = 0; i < rows.length; i += 200) {
    var res = UrlFetchApp.fetch(MEMBANK.URL + '/rest/v1/bank_mail_tx?on_conflict=msg_id', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { apikey: key, Authorization: 'Bearer ' + key, Prefer: 'resolution=ignore-duplicates,return=minimal' },
      payload: JSON.stringify(rows.slice(i, i + 200)),
    });
    if (res.getResponseCode() >= 300) throw new Error('Ghi bank_mail_tx lỗi ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  }
}

if (typeof module !== 'undefined') module.exports = { memBANK_phanTich_: memBANK_phanTich_ };
