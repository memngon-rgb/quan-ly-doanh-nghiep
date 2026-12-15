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
