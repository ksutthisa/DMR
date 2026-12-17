/**
 * DMR API Client (API-First Layer)
 * - Auto-uses PHP REST API at api/v1/index.php?route=... when served via HTTP (e.g. XAMPP / PHP server)
 * - Seamlessly falls back to an identical in-browser LocalStorage Mock API if opened via file:// or without PHP
 */

(function (global) {
  const STORAGE_KEY = "dmr_prototype_store_v1";

  const DEFAULT_SEED = {
    metadata_options: {
      document_types: ["สมุดไทยดำ", "สมุดไทยขาว", "ใบลาน", "พับสา", "กระดาษข่อย"],
      script_types: ["อักษรไทย", "อักษรขอมไทย", "ขอม", "อักษรธรรมล้านนา", "อักษรธรรมอีสาน", "อักษรไทน้อย"],
      languages: ["ไทย", "ไทยล้านนา", "ไทยอีสาน", "ขอม", "บาลี", "ไทย-บาลี", "ล้านนา-บาลี", "อีสาน-บาลี"],
      fonts: [
        { id: "sarabun-standard", label: "TH Sarabun / ไทยมาตรฐาน (UTF-8)" },
        { id: "pali-thai-serif", label: "ฟอนต์บาลีอักษรไทย (รองรับพินทุ/นิคหิต)" },
        { id: "noto-sans-tai-tham", label: "อักษรธรรมล้านนา (Tai Tham Unicode)" },
        { id: "khom-archival", label: "อักษรขอมโบราณ (Khmer/Khom Serif)" }
      ]
    },
    documents: [
      {
        id: "1001",
        document_code: "MS-TH-0001",
        title: "ตำรายาเกร็ดและพระโอสถโบราณ (ฉบับตัวอย่าง)",
        subtitle: "คัมภีร์แพทย์แผนไทยว่าด้วยยาแก้ลมและยาแก้ไข้",
        document_type: "สมุดไทยดำ",
        script_type: "อักษรไทย",
        language: "ไทย-บาลี",
        page_count: 24,
        provenance: "คลังเอกสารตัวอย่าง (หมวดเวชศาสตร์ภาคกลาง)",
        era_or_year: "พ.ศ. 2410–2430 (สมัยรัชกาลที่ 4–5 โดยประมาณ)",
        physical_condition: "สมบูรณ์ ปกมีรอยถลอกเล็กน้อย เส้นหรดาลยังคมชัด",
        category: "เวชศาสตร์ / ตำรายาโบราณ",
        keywords: ["ตำรายา", "ยาแก้ลม", "สมุดไทยดำ", "เวชศาสตร์", "กานพลู"],
        abstract:
          "สมุดไทยดำเขียนด้วยเส้นหรดาล บันทึกคาถาไหว้ครูแพทย์แผนไทยและตำรับยาสมุนไพรแก้ลมวิงเวียน ไข้จับสั่น และธาตุพิการ",
        notes: "ข้อมูลตัวอย่างจำลองสำหรับทดสอบระบบบันทึก InfoCard และหน้าปริวรรต",
        status: "published",
        created_by: "editor01",
        updated_by: "reviewer01",
        created_at: "2026-12-10T09:00:00+07:00",
        updated_at: "2026-12-12T14:30:00+07:00",
        deleted_at: null,
        pages: [
          {
            id: "5001",
            document_id: "1001",
            page_order: 1,
            original_page_label: "หน้าต้น 1",
            diplomatic_text:
              "นโม ตสฺส ภควโต อรหโต สมฺมาสมฺพุทฺธสฺส ฯ สิทฺธิการิย ฯ จะกล่าวตำรายาแก้ลมอันเกิดแต่ธาตุกำเริบ แลให้เวียนศีรษะ หน้ามืดตามัวฯ",
            normalized_text:
              "นะโม ตัสสะ ภะคะวะโต อะระหะโต สัมมาสัมพุทธัสสะ ฯ สิทธิการิยะ ฯ จะกล่าวตำรายาแก้ลมอันเกิดแต่ธาตุกำเริบ และให้เวียนศีรษะ หน้ามืดตามัว",
            translation_notes:
              "1. \"สิทธิการิยะ\" เป็นคำขึ้นต้นตำราโบราณ หมายถึง ขอความสำเร็จจงมี\n2. \"ฯ\" (ไปยาลใหญ่/เครื่องหมายวรรคตอนโบราณ) ใช้คั่นประโยคหรือจบตอนในสมุดไทย",
            font_family_hint: "pali-thai-serif",
            image_url: null,
            status: "approved",
            review_comment: "ตรวจสอบอักขระพินทุในบทนมัสการแล้ว ถูกต้องครบถ้วน",
            transcribed_by: "editor01",
            reviewed_by: "reviewer01",
            reviewed_at: "2026-12-12T14:20:00+07:00",
            created_at: "2026-12-10T10:15:00+07:00",
            updated_at: "2026-12-12T14:20:00+07:00",
            deleted_at: null
          },
          {
            id: "5002",
            document_id: "1001",
            page_order: 2,
            original_page_label: "หน้าต้น 2",
            diplomatic_text:
              "ขนานหนึ่ง เอาโกฐสอ โกฐเขมา กานพลู ดอกจันทน์ ลูกกระวาน เอาสิ่งละ ๑ เฟื้อง พริกไทยล่อน ๑ สลึง ต้มสามเอาหนึ่ง กินแก้ลมจุกเสียดหายแลฯ",
            normalized_text:
              "ขนานหนึ่ง เอาโกฐสอ โกฐเขมา กานพลู ดอกจันทน์ ลูกกระวาน เอาสิ่งละ 1 เฟื้อง พริกไทยล่อน 1 สลึง ต้มสามเอาหนึ่ง กินแก้ลมจุกเสียดหายแล",
            translation_notes:
              "1. มาตราชั่งโบราณ: 1 เฟื้อง ≈ 1.875 กรัม, 1 สลึง ≈ 3.75 กรัม\n2. \"ต้มสามเอาหนึ่ง\" หมายถึง ใส่น้ำ 3 ส่วน เคี่ยวจนงวดเหลือ 1 ส่วน",
            font_family_hint: "sarabun-standard",
            image_url: null,
            status: "pending_review",
            review_comment: null,
            transcribed_by: "editor01",
            reviewed_by: null,
            reviewed_at: null,
            created_at: "2026-12-11T11:00:00+07:00",
            updated_at: "2026-12-13T16:40:00+07:00",
            deleted_at: null
          }
        ]
      },
      {
        id: "1002",
        document_code: "MS-LN-0002",
        title: "คัมภีร์ธรรมคำสอนและสุภาษิตล้านนา (ผูกที่ 1 — ตัวอย่าง)",
        subtitle: "ธรรมสุภาษิตสองภาษา บาลี-ล้านนา",
        document_type: "ใบลาน",
        script_type: "อักษรธรรมล้านนา",
        language: "ล้านนา-บาลี",
        page_count: 18,
        provenance: "คลังเอกสารตัวอย่าง (หมวดคัมภีร์ใบลานภาคเหนือ)",
        era_or_year: "จุลศักราช 1245 (พ.ศ. 2426)",
        physical_condition: "ใบลานครบผูก ขอบลานชำรุดเล็กน้อยที่ลานที่ 1",
        category: "พุทธศาสนา / สุภาษิตคำสอน",
        keywords: ["ใบลาน", "อักษรธรรมล้านนา", "สุภาษิต", "บาลี", "ผูกที่ 1"],
        abstract:
          "คัมภีร์ใบลานจารด้วยอักษรธรรมล้านนา บันทึกพุทธศาสนสุภาษิตภาษาบาลีพร้อมคำแปลขยายความภาษาพื้นถิ่นล้านนา",
        notes:
          "ใช้ทดสอบการเก็บและแสดงผล Unicode บล็อก Tai Tham (U+1A20–U+1AAF) บน SQL Server NVARCHAR และ Custom Web Font",
        status: "draft",
        created_by: "editor02",
        updated_by: "editor02",
        created_at: "2026-12-12T13:00:00+07:00",
        updated_at: "2026-12-13T18:00:00+07:00",
        deleted_at: null,
        pages: [
          {
            id: "5003",
            document_id: "1002",
            page_order: 1,
            original_page_label: "ผูก 1 ลาน 1 หน้าต้น",
            diplomatic_text: "ᨶᨾᩮᩣ ᨲᩔ ᨽᨣᩅᨲᩮᩣ ᩋᩁᩉᨲᩮᩣ ᩈᨾ᩠ᨾᩣᩈᨾ᩠ᨻᩩᨴ᩠ᨵᩔ ᪨",
            normalized_text:
              "นโม ตสฺส ภควโต อรหโต สมฺมาสมฺพุทฺธสฺส ฯ (ขอนอบน้อมแด่พระผู้มีพระภาคอรหันตสัมมาสัมพุทธเจ้าพระองค์นั้น)",
            translation_notes:
              "ตัวอย่างอักขระอักษรธรรมล้านนา (Tai Tham Unicode) สำหรับทดสอบการบันทึกใน SQL Server ชนิด NVARCHAR และการเรนเดอร์ด้วย Web Font",
            font_family_hint: "noto-sans-tai-tham",
            image_url: null,
            status: "needs_revision",
            review_comment: "กรุณาเพิ่มเลขบรรทัดกำกับท้ายแต่ละบรรทัดตามมาตรฐานใบลาน (บรรทัด 1–4)",
            transcribed_by: "editor02",
            reviewed_by: "reviewer01",
            reviewed_at: "2026-12-13T17:15:00+07:00",
            created_at: "2026-12-12T13:30:00+07:00",
            updated_at: "2026-12-13T17:15:00+07:00",
            deleted_at: null
          }
        ]
      }
    ],
    revisions: {},
    audit_logs: [
      {
        id: "aud-1",
        actor: "system",
        role: "admin",
        entity_type: "system",
        entity_id: "init",
        action: "SEED_DATABASE",
        summary: "เริ่มต้นข้อมูลตัวอย่าง (MS-TH-0001, MS-LN-0002)",
        created_at: new Date().toISOString()
      }
    ],
    next_doc_id: 1003,
    next_page_id: 5004
  };

  const TOKEN_KEY = "dmr_auth_token_v1";
  const ROLE_LEVELS = { guest: 0, editor: 1, reviewer: 2, admin: 3 };

  const DEFAULT_MOCK_USERS = [
    { id: "u-1", username: "editor1", full_name: "สมชาย ผู้ปริวรรต", email: "editor1@dmr.local", role: "editor", level: 1, is_active: true, password_plain: "123456", created_at: new Date().toISOString() },
    { id: "u-2", username: "reviewer1", full_name: "ดร.สุภา ผู้ตรวจทาน", email: "reviewer1@dmr.local", role: "reviewer", level: 2, is_active: true, password_plain: "123456", created_at: new Date().toISOString() },
    { id: "u-3", username: "admin", full_name: "ผู้ดูแลระบบ (Admin)", email: "admin@dmr.local", role: "admin", level: 3, is_active: true, password_plain: "admin123", created_at: new Date().toISOString() }
  ];

  const MOCK_MEDIA_FOLDERS = [
    {
      folder: "ms/JK",
      name: "JK",
      count: 3,
      files: ["ms/JK/JK-01.jpg", "ms/JK/JK-02.jpg", "ms/JK/JK-03.jpg"]
    }
  ];

  class ApiClient {
    constructor() {
      this.role = "guest";
      this.level = 0;
      this.currentUser = { id: null, username: "guest", full_name: "บุคคลทั่วไป", role: "guest", level: 0 };
      this.token = this._readToken();
      this.mode = "detecting"; // "php" | "mock"
      this.apiLogs = [];
      this.listeners = [];
    }

    _readToken() {
      try {
        return localStorage.getItem(TOKEN_KEY) || "";
      } catch (_) {
        return "";
      }
    }

    setSession(token, user) {
      this.token = token || "";
      try {
        if (this.token) localStorage.setItem(TOKEN_KEY, this.token);
        else localStorage.removeItem(TOKEN_KEY);
      } catch (_) {}
      if (user && user.role && user.role !== "guest") {
        this.currentUser = user;
        this.role = user.role;
        this.level = ROLE_LEVELS[user.role] ?? 1;
      } else {
        this.currentUser = { id: null, username: "guest", full_name: "บุคคลทั่วไป", role: "guest", level: 0 };
        this.role = "guest";
        this.level = 0;
      }
    }

    clearSession() {
      this.setSession("", null);
    }

    getUser() {
      return this.currentUser ? this.currentUser.username : "guest";
    }

    async restoreSession() {
      if (!this.token) {
        this.clearSession();
        return this.currentUser;
      }
      try {
        const res = await this.request("GET", "/auth/me");
        if (res.data && res.data.role && res.data.role !== "guest") {
          this.setSession(this.token, res.data);
        } else {
          this.clearSession();
        }
      } catch (_) {
        this.clearSession();
      }
      return this.currentUser;
    }

    onLog(fn) {
      this.listeners.push(fn);
    }

    _recordLog(entry) {
      this.apiLogs.unshift(entry);
      if (this.apiLogs.length > 60) this.apiLogs.pop();
      this.listeners.forEach((fn) => fn(this.apiLogs));
    }

    async detectMode() {
      if (window.location.protocol === "file:") {
        this.mode = "mock";
        return this.mode;
      }
      try {
        const res = await fetch("api/v1/index.php?route=/metadata/options", {
          headers: { Accept: "application/json" }
        });
        const ct = res.headers.get("content-type") || "";
        if (res.ok && ct.includes("application/json")) {
          this.mode = "php";
        } else {
          this.mode = "mock";
        }
      } catch (_) {
        this.mode = "mock";
      }
      return this.mode;
    }

    async request(method, route, { query = null, body = null } = {}) {
      if (this.mode === "detecting") {
        await this.detectMode();
      }
      const started = performance.now();
      let displayRoute = `/api/v1${route}`;
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== "") {
            params.set(k, String(v));
          }
        });
      }
      const qs = params.toString();
      if (qs) displayRoute += `?${qs}`;

      let status = 200;
      let payload = null;

      if (this.mode === "php") {
        const upperMethod = String(method || "GET").toUpperCase();
        const needsOverride = ["PUT", "PATCH", "DELETE"].includes(upperMethod);
        const fetchMethod = needsOverride ? "POST" : upperMethod;
        const url = `api/v1/index.php?route=${encodeURIComponent(route)}${needsOverride ? `&_method=${encodeURIComponent(upperMethod)}` : ""}${qs ? `&${qs}` : ""}`;
        const headers = { Accept: "application/json" };
        if (needsOverride) {
          headers["X-HTTP-Method-Override"] = upperMethod;
        }
        if (this.token) {
          headers["Authorization"] = `Bearer ${this.token}`;
          headers["X-Auth-Token"] = this.token;
        }
        const opts = { method: fetchMethod, headers };
        if (body !== null) {
          headers["Content-Type"] = "application/json; charset=utf-8";
          opts.body = JSON.stringify(body);
        }
        const res = await fetch(url, opts);
        status = res.status;
        if (status !== 204) {
          const text = await res.text();
          try {
            payload = text ? JSON.parse(text) : null;
          } catch (_) {
            payload = { error: { message: `เซิร์ฟเวอร์ตอบกลับไม่ใช่ JSON (HTTP ${status})` } };
          }
        }
      } else {
        const result = this._handleMock(method, route, query || {}, body || {});
        status = result.status;
        payload = result.payload;
      }

      const elapsed = Math.round(performance.now() - started);
      this._recordLog({
        method,
        route: displayRoute,
        role: this.role,
        status,
        elapsed,
        mode: this.mode,
        timestamp: new Date().toLocaleTimeString("th-TH"),
        errorMessage: payload && payload.error ? payload.error.message : null
      });

      if (status >= 400) {
        const err = new Error((payload && payload.error && payload.error.message) || `HTTP ${status}`);
        err.status = status;
        err.payload = payload;
        throw err;
      }
      return payload;
    }

    async uploadFiles(route, formData) {
      if (this.mode === "detecting") {
        await this.detectMode();
      }
      const started = performance.now();
      const displayRoute = `/api/v1${route}`;

      if (this.mode !== "php") {
        const err = new Error("การอัปโหลดไฟล์ภาพต้องเปิดใช้งานผ่านเว็บเซิร์ฟเวอร์ XAMPP (เช่น http://localhost/DMR)");
        err.status = 400;
        throw err;
      }

      const url = `api/v1/index.php?route=${encodeURIComponent(route)}`;
      const headers = { Accept: "application/json" };
      if (this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
        headers["X-Auth-Token"] = this.token;
      }

      const res = await fetch(url, { method: "POST", headers, body: formData });
      const status = res.status;
      let payload = null;
      try {
        payload = await res.json();
      } catch (_) {
        payload = null;
      }

      const elapsed = Math.round(performance.now() - started);
      this._recordLog({
        method: "POST",
        route: displayRoute,
        role: this.role,
        status,
        elapsed,
        mode: this.mode,
        timestamp: new Date().toLocaleTimeString("th-TH"),
        errorMessage: payload && payload.error ? payload.error.message : null
      });

      if (status >= 400) {
        const err = new Error((payload && payload.error && payload.error.message) || `HTTP ${status}`);
        err.status = status;
        err.payload = payload;
        throw err;
      }
      return payload;
    }

    // --- In-Browser Mock API (mirrors api/v1/index.php behavior 1:1) ---
    _loadStore() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      } catch (_) {}
      const fresh = JSON.parse(JSON.stringify(DEFAULT_SEED));
      this._saveStore(fresh);
      return fresh;
    }

    _saveStore(store) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      } catch (_) {}
    }

    _contains(haystack, needle) {
      if (!haystack || !needle) return false;
      return String(haystack).toLowerCase().includes(String(needle).toLowerCase());
    }

    _snippet(text, q, radius = 55) {
      const str = String(text || "");
      const idx = str.toLowerCase().indexOf(String(q).toLowerCase());
      if (idx === -1) return str.slice(0, 120);
      const start = Math.max(0, idx - radius);
      const end = Math.min(str.length, idx + q.length + radius);
      return `${start > 0 ? "..." : ""}${str.slice(start, end)}${end < str.length ? "..." : ""}`;
    }

    _audit(store, entityType, entityId, action, summary) {
      store.audit_logs.unshift({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actor: this.getUser(),
        role: this.role,
        entity_type: entityType,
        entity_id: entityId,
        action,
        summary,
        created_at: new Date().toISOString()
      });
      store.audit_logs = store.audit_logs.slice(0, 100);
    }

    _err(status, code, message, details = []) {
      return { status, payload: { error: { code, message, details } } };
    }

    _requireRoles(roles) {
      if (this.role === "guest") return this._err(401, "UNAUTHORIZED", "กรุณาเข้าสู่ระบบก่อนดำเนินการ");
      if (!roles.includes(this.role)) return this._err(403, "FORBIDDEN", "สิทธิ์ของคุณไม่เพียงพอสำหรับคำสั่งนี้");
      return null;
    }

    _handleMock(method, route, query, body) {
      if (method === "POST" && route === "/demo/reset") {
        localStorage.removeItem(STORAGE_KEY);
        const s = this._loadStore();
        return { status: 200, payload: { data: { reset: true, documents_count: s.documents.length } } };
      }

      const store = this._loadStore();
      if (!store.users || !store.users.length) {
        store.users = JSON.parse(JSON.stringify(DEFAULT_MOCK_USERS));
        store.next_user_id = 4;
        this._saveStore(store);
      }

      const toPublicUser = (u) => ({
        id: u.id,
        username: u.username,
        full_name: u.full_name,
        email: u.email || "",
        role: u.role,
        level: ROLE_LEVELS[u.role] ?? 1,
        is_active: Boolean(u.is_active),
        created_at: u.created_at
      });

      if (method === "POST" && route === "/auth/login") {
        const uname = String(body.username || "").trim();
        const pwd = String(body.password || "");
        const u = store.users.find(
          (x) => x.username.toLowerCase() === uname.toLowerCase() || (x.email || "").toLowerCase() === uname.toLowerCase()
        );
        if (!u || u.password_plain !== pwd) {
          return this._err(401, "INVALID_CREDENTIALS", "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
        }
        if (!u.is_active) {
          return this._err(403, "USER_DISABLED", "บัญชีผู้ใช้นี้ถูกระงับการใช้งาน");
        }
        const tok = `mock.${u.id}.${u.role}`;
        this._audit(store, "auth", u.id, "LOGIN", `เข้าสู่ระบบ: ${u.username} (Level ${ROLE_LEVELS[u.role]} - ${u.role})`);
        this._saveStore(store);
        return { status: 200, payload: { data: { access_token: tok, token_type: "Bearer", user: toPublicUser(u) } } };
      }

      if (method === "GET" && route === "/auth/me") {
        if (this.token && this.token.startsWith("mock.")) {
          const uid = this.token.split(".")[1];
          const u = store.users.find((x) => x.id === uid && x.is_active);
          if (u) return { status: 200, payload: { data: toPublicUser(u) } };
        }
        return { status: 200, payload: { data: { id: null, username: "guest", full_name: "บุคคลทั่วไป", role: "guest", level: 0 } } };
      }

      if (method === "POST" && route === "/auth/logout") {
        return { status: 200, payload: { data: { logged_out: true } } };
      }

      if (method === "GET" && route === "/admin/users") {
        const deny = this._requireRoles(["admin"]);
        if (deny) return deny;
        return { status: 200, payload: { data: store.users.map(toPublicUser) } };
      }

      if (method === "POST" && route === "/admin/users") {
        const deny = this._requireRoles(["admin"]);
        if (deny) return deny;
        const username = String(body.username || "").trim();
        const fullName = String(body.full_name || "").trim();
        const password = String(body.password || "");
        const role = String(body.role || "editor").toLowerCase();
        if (!username || !fullName || password.length < 4) {
          return this._err(422, "VALIDATION_ERROR", "กรุณากรอกชื่อผู้ใช้ ชื่อ-นามสกุล และรหัสผ่าน (อย่างน้อย 4 ตัวอักษร)");
        }
        if (store.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
          return this._err(409, "DUPLICATE_USERNAME", "ชื่อผู้ใช้นี้มีอยู่ในระบบแล้ว");
        }
        const newUser = {
          id: `u-${store.next_user_id++}`,
          username,
          full_name: fullName,
          email: String(body.email || "").trim(),
          role,
          level: ROLE_LEVELS[role] ?? 1,
          is_active: true,
          password_plain: password,
          created_at: new Date().toISOString()
        };
        store.users.push(newUser);
        this._audit(store, "user", newUser.id, "CREATE_USER", `สร้างผู้ใช้ใหม่: ${username} (Level ${newUser.level} - ${role})`);
        this._saveStore(store);
        return { status: 201, payload: { data: toPublicUser(newUser) } };
      }

      const userMatch = route.match(/^\/admin\/users\/([^/]+)$/);
      if (method === "PATCH" && userMatch) {
        const deny = this._requireRoles(["admin"]);
        if (deny) return deny;
        const u = store.users.find((x) => x.id === userMatch[1]);
        if (!u) return this._err(404, "USER_NOT_FOUND", "ไม่พบบัญชีผู้ใช้ที่ระบุ");
        if ("role" in body && ROLE_LEVELS[body.role]) {
          u.role = body.role;
          u.level = ROLE_LEVELS[body.role];
        }
        if ("is_active" in body) u.is_active = Boolean(body.is_active);
        if (body.full_name) u.full_name = String(body.full_name).trim();
        if ("email" in body) u.email = String(body.email || "").trim();
        if (body.password && String(body.password).length >= 4) u.password_plain = String(body.password);
        this._audit(store, "user", u.id, "UPDATE_USER", `อัปเดตผู้ใช้: ${u.username} (Level ${u.level} - ${u.role})`);
        this._saveStore(store);
        return { status: 200, payload: { data: toPublicUser(u) } };
      }

      if (method === "GET" && route === "/metadata/options") {
        return { status: 200, payload: { data: store.metadata_options } };
      }

      if (method === "GET" && route === "/media/folders") {
        return { status: 200, payload: { data: MOCK_MEDIA_FOLDERS } };
      }

      if (method === "GET" && route === "/admin/audit-logs") {
        const deny = this._requireRoles(["editor", "reviewer", "admin"]);
        if (deny) return deny;
        let logs = store.audit_logs;
        if (this.role === "editor") logs = logs.filter((l) => l.actor === this.getUser());
        return { status: 200, payload: { data: logs } };
      }

      if (method === "GET" && route === "/integration/status") {
        return {
          status: 200,
          payload: {
            data: {
              data_source: "local",
              is_scripture_mode: false,
              base_url: "https://scripture.dhammakaya.network",
              auth_type: "apikey_header"
            }
          }
        };
      }

      if (method === "GET" && route === "/auth/config") {
        return {
          status: 200,
          payload: {
            data: {
              google_enabled: true,
              google_client_id: "",
              allow_local_admin_fallback: true,
              valid_duties: ["ผู้ปริวรรต", "ผู้ตรวจทาน", "ผู้แก้ไข"]
            }
          }
        };
      }

      if ((method === "GET" || method === "PUT" || method === "POST") && route.startsWith("/admin/integration")) {
        return {
          status: 400,
          payload: {
            error: {
              code: "PHP_REQUIRED",
              message: "การเชื่อมต่อ Scripture API จริงต้องเปิดใช้งานผ่านเว็บเซิร์ฟเวอร์ XAMPP (http://localhost/DMR) เพื่อให้ PHP Backend เป็นตัวกลางเรียก API ครับ"
            }
          }
        };
      }

      if (method === "GET" && route === "/search") {
        const q = (query.q || "").trim();
        const scope = query.scope || "all";
        const results = [];
        if (q) {
          for (const doc of store.documents) {
            if (doc.deleted_at) continue;
            if (this.role === "guest" && doc.status !== "published") continue;

            if (scope === "all" || scope === "metadata") {
              const kw = (doc.keywords || []).join(" ");
              if (
                this._contains(doc.title, q) ||
                this._contains(doc.subtitle, q) ||
                this._contains(doc.document_code, q) ||
                this._contains(doc.abstract, q) ||
                this._contains(kw, q)
              ) {
                results.push({
                  match_type: "metadata",
                  document_id: doc.id,
                  document_code: doc.document_code,
                  document_title: doc.title,
                  document_status: doc.status,
                  page_id: null,
                  original_page_label: null,
                  snippet: this._snippet(doc.abstract || doc.title, q)
                });
              }
            }

            if (scope === "all" || scope === "transcription") {
              for (const page of doc.pages || []) {
                if (page.deleted_at) continue;
                if (this.role === "guest" && page.status !== "approved") continue;
                let src = null;
                if (this._contains(page.normalized_text, q)) src = page.normalized_text;
                else if (this._contains(page.diplomatic_text, q)) src = page.diplomatic_text;
                else if (this._contains(page.translation_notes, q)) src = page.translation_notes;
                if (src) {
                  results.push({
                    match_type: "transcription",
                    document_id: doc.id,
                    document_code: doc.document_code,
                    document_title: doc.title,
                    document_status: doc.status,
                    page_id: page.id,
                    page_order: page.page_order,
                    original_page_label: page.original_page_label,
                    page_status: page.status,
                    snippet: this._snippet(src, q)
                  });
                }
              }
            }
          }
        }
        return { status: 200, payload: { data: results, meta: { query: q, scope, total_items: results.length } } };
      }

      if (method === "GET" && route === "/documents") {
        const includeDeleted = query.include_deleted === "true" && this.role === "admin";
        const data = store.documents
          .filter((doc) => {
            if (doc.deleted_at && !includeDeleted) return false;
            if (this.role === "guest" && doc.status !== "published") return false;
            if (query.type && doc.document_type !== query.type) return false;
            if (query.script && doc.script_type !== query.script) return false;
            if (query.language && doc.language !== query.language) return false;
            if (query.status && this.role !== "guest" && doc.status !== query.status) return false;
            if (query.search) {
              const kw = (doc.keywords || []).join(" ");
              const hit =
                this._contains(doc.title, query.search) ||
                this._contains(doc.subtitle, query.search) ||
                this._contains(doc.document_code, query.search) ||
                this._contains(doc.abstract, query.search) ||
                this._contains(kw, query.search);
              if (!hit) return false;
            }
            return true;
          })
          .map((doc) => {
            const activePages = (doc.pages || []).filter((p) => !p.deleted_at);
            const summary = { ...doc };
            delete summary.pages;
            summary.total_pages = activePages.length;
            summary.approved_page_count = activePages.filter((p) => p.status === "approved").length;
            summary.pending_review_count = activePages.filter((p) => p.status === "pending_review").length;
            return summary;
          });
        return { status: 200, payload: { data, meta: { page: 1, limit: 50, total_items: data.length, total_pages: 1 } } };
      }

      if (method === "POST" && route === "/documents") {
        const deny = this._requireRoles(["editor", "reviewer", "admin"]);
        if (deny) return deny;
        const reqFields = [
          ["document_code", "รหัสเอกสาร"],
          ["title", "ชื่อเรื่องหลัก"],
          ["document_type", "ประเภทเอกสาร"],
          ["script_type", "อักษรที่ใช้"],
          ["language", "ภาษา"]
        ];
        const details = [];
        for (const [f, label] of reqFields) {
          if (!String(body[f] || "").trim()) details.push({ field: f, message: `กรุณาระบุ${label}` });
        }
        if (details.length) return this._err(422, "VALIDATION_ERROR", "ข้อมูล InfoCard ไม่ครบถ้วน", details);

        const dup = store.documents.find(
          (d) => !d.deleted_at && d.document_code.toLowerCase() === String(body.document_code).trim().toLowerCase()
        );
        if (dup) {
          return this._err(409, "DUPLICATE_DOCUMENT_CODE", "รหัสเอกสารนี้มีอยู่ในระบบแล้ว", [
            { field: "document_code", message: "รหัสเอกสารซ้ำกับรายการเดิม" }
          ]);
        }

        const id = String(store.next_doc_id++);
        const now = new Date().toISOString();
        const kw = Array.isArray(body.keywords)
          ? body.keywords
          : String(body.keywords || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);

        const safeFolder = String(body.image_folder || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
        const imageFolder = safeFolder.startsWith("ms/") && !safeFolder.includes("..") ? safeFolder : null;
        const folderMeta = imageFolder ? MOCK_MEDIA_FOLDERS.find((f) => f.folder === imageFolder) : null;

        const doc = {
          id,
          document_code: String(body.document_code).trim(),
          title: String(body.title).trim(),
          subtitle: String(body.subtitle || "").trim() || null,
          document_type: String(body.document_type).trim(),
          script_type: String(body.script_type).trim(),
          language: String(body.language).trim(),
          page_count: body.page_count ? Number(body.page_count) : (folderMeta ? folderMeta.count : null),
          image_folder: imageFolder,
          provenance: String(body.provenance || "").trim() || null,
          era_or_year: String(body.era_or_year || "").trim() || null,
          physical_condition: String(body.physical_condition || "").trim() || null,
          category: String(body.category || "").trim() || null,
          keywords: kw,
          abstract: String(body.abstract || "").trim() || null,
          notes: String(body.notes || "").trim() || null,
          status: "draft",
          created_by: this.getUser(),
          updated_by: this.getUser(),
          created_at: now,
          updated_at: now,
          deleted_at: null,
          pages: []
        };
        store.documents.push(doc);
        this._audit(store, "document", id, "CREATE_INFOCARD", `สร้าง InfoCard: ${doc.document_code} (${doc.title})`);
        this._saveStore(store);
        return { status: 201, payload: { data: doc } };
      }

      const docMatch = route.match(/^\/documents\/([^/]+)(?:\/(status|restore|permanent|pages(?:\/(?:reorder|sync-images))?))?$/);
      if (docMatch) {
        const [, docId, sub = ""] = docMatch;
        const idx = store.documents.findIndex((d) => String(d.id) === String(docId));
        if (idx === -1) return this._err(404, "NOT_FOUND", "ไม่พบเอกสารที่ระบุ");
        const doc = store.documents[idx];

        if (method === "POST" && sub === "restore") {
          const deny = this._requireRoles(["admin"]);
          if (deny) return deny;
          doc.deleted_at = null;
          doc.updated_at = new Date().toISOString();
          this._audit(store, "document", docId, "RESTORE_INFOCARD", `กู้คืนเอกสาร: ${doc.document_code}`);
          this._saveStore(store);
          return { status: 200, payload: { data: doc } };
        }

        if (method === "DELETE" && sub === "permanent") {
          const deny = this._requireRoles(["admin"]);
          if (deny) return deny;
          const code = doc.document_code;
          store.documents.splice(idx, 1);
          this._audit(store, "document", docId, "HARD_DELETE_INFOCARD", `ลบเอกสารถาวร: ${code}`);
          this._saveStore(store);
          return { status: 204, payload: null };
        }

        if (doc.deleted_at && this.role !== "admin") return this._err(404, "NOT_FOUND", "ไม่พบเอกสารที่ระบุ");

        if (method === "GET" && sub === "") {
          if (this.role === "guest" && doc.status !== "published") return this._err(404, "NOT_FOUND", "ไม่พบเอกสารที่เผยแพร่");
          let pages = (doc.pages || []).filter((p) => !p.deleted_at);
          if (this.role === "guest") pages = pages.filter((p) => p.status === "approved");
          pages.sort((a, b) => (a.page_order || 0) - (b.page_order || 0));
          return { status: 200, payload: { data: { ...doc, pages } } };
        }

        if ((method === "PUT" || method === "PATCH") && sub === "") {
          const deny = this._requireRoles(["editor", "reviewer", "admin"]);
          if (deny) return deny;
          const fields = [
            "document_code", "title", "subtitle", "document_type", "script_type", "language",
            "page_count", "image_folder", "provenance", "era_or_year", "physical_condition", "category", "abstract", "notes"
          ];
          for (const f of fields) {
            if (f in body) {
              if (f === "page_count") {
                doc[f] = body[f] ? Number(body[f]) : null;
              } else if (f === "image_folder") {
                const sf = String(body[f] || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
                doc[f] = sf.startsWith("ms/") && !sf.includes("..") ? sf : null;
              } else {
                doc[f] = String(body[f] || "").trim() || null;
              }
            }
          }
          if ("keywords" in body) {
            doc.keywords = Array.isArray(body.keywords)
              ? body.keywords
              : String(body.keywords || "").split(",").map((s) => s.trim()).filter(Boolean);
          }
          doc.updated_by = this.getUser();
          doc.updated_at = new Date().toISOString();
          this._audit(store, "document", docId, "UPDATE_INFOCARD", `แก้ไข InfoCard: ${doc.document_code}`);
          this._saveStore(store);
          return { status: 200, payload: { data: doc } };
        }

        if (method === "PATCH" && sub === "status") {
          const deny = this._requireRoles(["reviewer", "admin"]);
          if (deny) return deny;
          const oldSt = doc.status;
          doc.status = body.status;
          doc.updated_by = this.getUser();
          doc.updated_at = new Date().toISOString();
          this._audit(store, "document", docId, "CHANGE_DOC_STATUS", `เปลี่ยนสถานะ ${doc.document_code}: ${oldSt} → ${doc.status}`);
          this._saveStore(store);
          return { status: 200, payload: { data: doc } };
        }

        if (method === "DELETE" && sub === "") {
          const deny = this._requireRoles(["reviewer", "admin"]);
          if (deny) return deny;
          doc.deleted_at = new Date().toISOString();
          this._audit(store, "document", docId, "SOFT_DELETE_INFOCARD", `ลบเอกสารแบบ Soft Delete: ${doc.document_code}`);
          this._saveStore(store);
          return { status: 204, payload: null };
        }

        if (method === "POST" && sub === "pages") {
          const deny = this._requireRoles(["editor", "reviewer", "admin"]);
          if (deny) return deny;
          const label = String(body.original_page_label || "").trim();
          const norm = String(body.normalized_text || "").trim();
          const rawImg = String(body.image_url || "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
          const imageUrl = rawImg.startsWith("ms/") && !rawImg.includes("..") ? rawImg : null;
          const status = ["not_started", "in_progress", "pending_review"].includes(body.status)
            ? body.status
            : (!norm && imageUrl ? "not_started" : "in_progress");
          if (!label || (!norm && status !== "not_started")) {
            return this._err(422, "VALIDATION_ERROR", "กรุณาระบุเลขหน้าต้นฉบับและข้อความปริวรรต");
          }

          const pageId = String(store.next_page_id++);
          const now = new Date().toISOString();
          const activeCount = (doc.pages || []).filter((p) => !p.deleted_at).length;
          const page = {
            id: pageId,
            document_id: doc.id,
            page_order: body.page_order ? Number(body.page_order) : activeCount + 1,
            original_page_label: label,
            diplomatic_text: String(body.diplomatic_text || "").trim() || null,
            normalized_text: norm,
            translation_notes: String(body.translation_notes || "").trim() || null,
            font_family_hint: body.font_family_hint || "sarabun-standard",
            image_url: imageUrl,
            line_guides: Array.isArray(body.line_guides) ? body.line_guides : [],
            status,
            review_comment: null,
            transcribed_by: this.getUser(),
            reviewed_by: null,
            reviewed_at: null,
            created_at: now,
            updated_at: now,
            deleted_at: null
          };
          doc.pages.push(page);
          store.revisions[pageId] = [{ version: 1, diplomatic_text: page.diplomatic_text, normalized_text: page.normalized_text, changed_by: this.getUser(), changed_at: now }];
          this._audit(store, "page", pageId, "CREATE_PAGE", `เพิ่มหน้าปริวรรต '${label}' ในเอกสาร ${doc.document_code}`);
          this._saveStore(store);
          return { status: 201, payload: { data: page } };
        }

        if (method === "POST" && sub === "pages/sync-images") {
          const deny = this._requireRoles(["editor", "reviewer", "admin"]);
          if (deny) return deny;
          const folder = String(body.image_folder || doc.image_folder || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
          const folderMeta = MOCK_MEDIA_FOLDERS.find((f) => f.folder === folder);
          if (!folder || !folderMeta) {
            return this._err(404, "NO_IMAGES_FOUND", `ไม่พบโฟลเดอร์ภาพ ${folder || "(ไม่ได้ระบุ)"}`);
          }
          doc.image_folder = folder;
          const existing = new Set((doc.pages || []).filter((p) => !p.deleted_at && p.image_url).map((p) => p.image_url.toLowerCase()));
          let maxOrder = (doc.pages || []).filter((p) => !p.deleted_at).reduce((m, p) => Math.max(m, p.page_order || 0), 0);
          const created = [];
          let skipped = 0;
          const now = new Date().toISOString();

          for (const filePath of folderMeta.files) {
            if (existing.has(filePath.toLowerCase())) {
              skipped++;
              continue;
            }
            maxOrder++;
            const pageId = String(store.next_page_id++);
            const label = filePath.split("/").pop().replace(/\.[^.]+$/, "");
            const page = {
              id: pageId,
              document_id: doc.id,
              page_order: maxOrder,
              original_page_label: label,
              diplomatic_text: null,
              normalized_text: "",
              translation_notes: null,
              font_family_hint: "pali-thai-serif",
              image_url: filePath,
              status: "not_started",
              review_comment: null,
              transcribed_by: this.getUser(),
              reviewed_by: null,
              reviewed_at: null,
              created_at: now,
              updated_at: now,
              deleted_at: null
            };
            doc.pages.push(page);
            created.push(page);
          }
          if (!doc.page_count) doc.page_count = folderMeta.files.length;
          doc.updated_by = this.getUser();
          doc.updated_at = now;
          this._audit(store, "document", docId, "SYNC_IMAGES", `ซิงก์ภาพจาก ${folder} เข้า ${doc.document_code}: เพิ่มใหม่ ${created.length} หน้า`);
          this._saveStore(store);
          return {
            status: 200,
            payload: {
              data: {
                image_folder: folder,
                total_images_found: folderMeta.files.length,
                created_count: created.length,
                skipped_count: skipped,
                created_pages: created
              }
            }
          };
        }

        if (method === "PUT" && sub === "pages/reorder") {
          const deny = this._requireRoles(["editor", "reviewer", "admin"]);
          if (deny) return deny;
          const map = {};
          (body.page_ids || []).forEach((pid, i) => { map[String(pid)] = i + 1; });
          (doc.pages || []).forEach((p) => { if (map[String(p.id)]) p.page_order = map[String(p.id)]; });
          this._audit(store, "document", docId, "REORDER_PAGES", `จัดเรียงลำดับหน้าปริวรรตใหม่ใน ${doc.document_code}`);
          this._saveStore(store);
          return { status: 200, payload: { data: { reordered: true } } };
        }
      }

      const pageMatch = route.match(/^\/pages\/([^/]+)(?:\/(status|revisions))?$/);
      if (pageMatch) {
        const [, pageId, sub = ""] = pageMatch;
        let foundDoc = null;
        let foundPage = null;
        for (const d of store.documents) {
          const p = (d.pages || []).find((x) => String(x.id) === String(pageId) && !x.deleted_at);
          if (p) { foundDoc = d; foundPage = p; break; }
        }
        if (!foundPage) return this._err(404, "NOT_FOUND", "ไม่พบหน้าปริวรรตที่ระบุ");

        if (method === "GET" && sub === "revisions") {
          const deny = this._requireRoles(["editor", "reviewer", "admin"]);
          if (deny) return deny;
          const revs = store.revisions[pageId] || [{
            version: 1,
            diplomatic_text: foundPage.diplomatic_text,
            normalized_text: foundPage.normalized_text,
            changed_by: foundPage.transcribed_by || "system",
            changed_at: foundPage.updated_at
          }];
          return { status: 200, payload: { data: revs } };
        }

        if ((method === "PUT" || method === "PATCH") && sub === "") {
          const deny = this._requireRoles(["editor", "reviewer", "admin"]);
          if (deny) return deny;
          for (const f of ["original_page_label", "diplomatic_text", "normalized_text", "translation_notes", "font_family_hint", "image_url", "page_order"]) {
            if (f in body) {
              if (f === "page_order") {
                foundPage[f] = Number(body[f]);
              } else if (f === "image_url") {
                const raw = String(body[f] || "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
                foundPage[f] = raw.startsWith("ms/") && !raw.includes("..") ? raw : null;
              } else if (f === "normalized_text") {
                foundPage[f] = String(body[f] || "").trim();
              } else {
                foundPage[f] = String(body[f] || "").trim() || null;
              }
            }
          }
          if (Array.isArray(body.line_guides)) {
            foundPage.line_guides = body.line_guides;
          }
          if (Array.isArray(body.line_highlights)) {
            foundPage.line_highlights = body.line_highlights;
          }
          if (Array.isArray(body.footnotes)) {
            foundPage.footnotes = body.footnotes;
          }
          if (foundPage.status === "not_started" && String(foundPage.normalized_text || "").trim()) {
            foundPage.status = "in_progress";
          }
          foundPage.updated_at = new Date().toISOString();
          foundPage.transcribed_by = this.getUser();
          const revs = store.revisions[pageId] || [];
          revs.push({ version: revs.length + 1, diplomatic_text: foundPage.diplomatic_text, normalized_text: foundPage.normalized_text, changed_by: this.getUser(), changed_at: foundPage.updated_at });
          store.revisions[pageId] = revs;
          this._audit(store, "page", pageId, "UPDATE_PAGE", `แก้ไขหน้าปริวรรต '${foundPage.original_page_label}' (${foundDoc.document_code})`);
          this._saveStore(store);
          return { status: 200, payload: { data: foundPage } };
        }

        if (method === "PATCH" && sub === "status") {
          const deny = this._requireRoles(["editor", "reviewer", "admin"]);
          if (deny) return deny;
          const newSt = body.status;
          const comment = String(body.review_comment || "").trim();
          if (this.role === "editor" && !["in_progress", "pending_review"].includes(newSt)) {
            return this._err(403, "FORBIDDEN", "Editor สามารถส่งตรวจทานได้เท่านั้น ไม่สามารถอนุมัติเองได้");
          }
          if (newSt === "needs_revision" && !comment) {
            return this._err(422, "COMMENT_REQUIRED", "กรุณาระบุความเห็นผู้ตรวจทานเมื่อส่งกลับแก้ไข");
          }
          const oldSt = foundPage.status;
          foundPage.status = newSt;
          if (["approved", "needs_revision"].includes(newSt)) {
            foundPage.reviewed_by = this.getUser();
            foundPage.reviewed_at = new Date().toISOString();
            if (comment) foundPage.review_comment = comment;
          }
          foundPage.updated_at = new Date().toISOString();
          this._audit(store, "page", pageId, "CHANGE_PAGE_STATUS", `เปลี่ยนสถานะหน้า '${foundPage.original_page_label}': ${oldSt} → ${newSt}`);
          this._saveStore(store);
          return { status: 200, payload: { data: foundPage } };
        }

        if (method === "DELETE" && sub === "") {
          const deny = this._requireRoles(["editor", "reviewer", "admin"]);
          if (deny) return deny;
          if (this.role === "editor" && foundPage.status === "approved") {
            return this._err(403, "FORBIDDEN", "Editor ไม่สามารถลบหน้าที่ผ่านการอนุมัติแล้วได้");
          }
          foundPage.deleted_at = new Date().toISOString();
          this._audit(store, "page", pageId, "DELETE_PAGE", `ลบหน้าปริวรรต '${foundPage.original_page_label}' (${foundDoc.document_code})`);
          this._saveStore(store);
          return { status: 204, payload: null };
        }
      }

      return this._err(404, "ENDPOINT_NOT_FOUND", `ไม่พบ Endpoint: ${method} ${route}`);
    }
  }

  global.DmrApiClient = new ApiClient();
})(window);
