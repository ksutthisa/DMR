/**
 * DMR Frontend Application (API-First Prototype)
 * Handles Public Portal, InfoCard CRUD, Transcription Reader/Editor, Custom Web Fonts & RBAC
 */

(function () {
  const api = window.DmrApiClient;

  const STATUS_LABELS = {
    draft: "ฉบับร่าง (Draft)",
    published: "เผยแพร่แล้ว (Published)",
    archived: "จัดเก็บ/งดเผยแพร่ (Archived)",
    not_started: "ยังไม่เริ่ม",
    in_progress: "กำลังปริวรรต",
    pending_review: "รอตรวจทาน",
    needs_revision: "ส่งกลับแก้ไข",
    approved: "ตรวจทานแล้ว (Approved)"
  };

  const ROLE_HINTS = {
    guest: "มุมมองบุคคลทั่วไป: แสดงเฉพาะเอกสารที่เผยแพร่แล้ว (Published) และหน้าปริวรรตที่ผ่านการอนุมัติ (Approved)",
    editor: "บทบาทเจ้าหน้าที่ (ผู้ปริวรรต / ผู้แก้ไข): สร้าง/แก้ไข InfoCard และหน้าปริวรรต ส่งตรวจทานได้",
    reviewer: "บทบาทเจ้าหน้าที่ (ผู้ตรวจทาน): ตรวจทาน อนุมัติ/ส่งกลับแก้ไขหน้าปริวรรต เผยแพร่ InfoCard และลบแบบ Soft Delete ได้",
    admin: "บทบาท Admin (ผู้ปริวรรต • ผู้ตรวจทาน • ผู้แก้ไข): สิทธิ์ครบทุกบทบาท รวมจัดการอีเมลเจ้าหน้าที่ Google และตั้งค่าระบบ"
  };

  const SPECIAL_CHARS = [
    { ch: "ฺ", title: "พินทุ (บาลี)" },
    { ch: "ํ", title: "นิคหิต (บาลี)" },
    { ch: "ฯ", title: "ไปยาล / คั่นประโยค" },
    { ch: "๚", title: "อังคั่นคู่ (จบตอน)" },
    { ch: "๛", title: "โคมูตร (จบเรื่อง)" },
    { ch: "๑", title: "เลขไทย ๑" },
    { ch: "๒", title: "เลขไทย ๒" },
    { ch: "๓", title: "เลขไทย ๓" },
    { ch: "ᨶ", title: "ธรรมล้านนา: น" },
    { ch: "ᨾ", title: "ธรรมล้านนา: ม" },
    { ch: "ᩮ", title: "ธรรมล้านนา: เ-" },
    { ch: "ᩣ", title: "ธรรมล้านนา: -า" },
    { ch: "ᨲ", title: "ธรรมล้านนา: ต" },
    { ch: "ᩔ", title: "ธรรมล้านนา: สฺส" },
    { ch: "᪨", title: "ธรรมล้านนา: จบตอน" }
  ];

  const HIGHLIGHT_COLORS = [
    { id: "yellow", label: "เหลือง", hex: "#fff176" },
    { id: "green", label: "เขียว", hex: "#b9f6ca" },
    { id: "blue", label: "ฟ้า", hex: "#b3e5fc" },
    { id: "pink", label: "ชมพู", hex: "#f8bbd0" },
    { id: "orange", label: "ส้ม", hex: "#ffcc80" }
  ];
  const VALID_HL_IDS = new Set(HIGHLIGHT_COLORS.map((c) => c.id));

  const state = {
    view: "catalog",
    integration: {
      data_source: "local",
      is_scripture_mode: false,
      base_url: "https://scripture.dhammakaya.network",
      auth_type: "apikey_header"
    },
    authConfig: {
      google_enabled: true,
      google_client_id: "",
      allow_local_admin_fallback: true,
      valid_duties: ["ผู้ปริวรรต", "ผู้ตรวจทาน", "ผู้แก้ไข"]
    },
    catalogPage: 1,
    catalogHasMore: false,
    metadataOptions: { document_types: [], script_types: [], languages: [], fonts: [] },
    mediaFolders: [],
    documents: [],
    activeDoc: null,
    activePageId: null,
    pageMode: "read", // "read" | "edit" | "revisions"
    isCreatingNewPage: false,
    readerFont: "pali-thai-serif",
    readerFontSize: 20,
    editorFontSize: 22,
    editorBoxTall: false,
    showDiplomatic: true,
    showNotes: true,
    showImagePane: true,
    pinImageTop: true,
    topbarAutoHide: false,
    sidebarAutoHide: false,
    manualMenuCollapse: false,
    infoCardCompact: false,
    showLineGuide: true,
    spotlightMask: true,
    focusLineMode: true,
    activeLineIndex: 0,
    editorLines: [""],
    lineGuides: [],
    lineHighlights: [[]],
    editorFootnotes: [],
    showHighlights: true,
    imageZoom: 100,
    imageTall: false,
    imageRotate: 0,
    activeSearchQuery: "",
    lastFocusedTextarea: null
  };

  // --- Utilities ---
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function highlightQuery(text, query) {
    const safe = esc(text);
    if (!query) return safe;
    const escapedQ = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return safe.replace(new RegExp(`(${escapedQ})`, "gi"), "<mark>$1</mark>");
  }

  function statusBadge(status) {
    return `<span class="status-pill status-${esc(status)}">${esc(STATUS_LABELS[status] || status)}</span>`;
  }

  function toast(msg, type = "info") {
    const area = document.getElementById("toastArea");
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    area.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function formatDate(iso) {
    if (!iso) return "-";
    try {
      return new Date(iso).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
    } catch (_) {
      return iso;
    }
  }

  function isStaff() {
    return ["editor", "reviewer", "admin"].includes(api.role);
  }

  function isReviewerOrAdmin() {
    return ["reviewer", "admin"].includes(api.role);
  }

  // --- Role, User Session & Auto-Hide Menus ---
  function applyMenuAutoHide() {
    document.body.classList.toggle("topbar-autohide", state.topbarAutoHide);
    const allCollapsed = state.view === "detail"
      ? (state.topbarAutoHide && state.sidebarAutoHide)
      : state.topbarAutoHide;
    const topBtn = document.getElementById("btnToggleAutoHideTopbar");
    if (topBtn) {
      topBtn.classList.toggle("active", allCollapsed);
      topBtn.textContent = allCollapsed ? "📌 ตรึงเมนู" : "▲ หุบเมนู";
    }
    const grid = document.getElementById("workspaceGrid");
    if (grid) grid.classList.toggle("sidebar-autohide", state.sidebarAutoHide);
    const sideBtn = document.getElementById("btnToggleSidebarAutoHide");
    if (sideBtn) {
      sideBtn.textContent = state.sidebarAutoHide ? "📌 ตรึงแถบซ้าย" : "◀ หุบ";
    }
    const quickSideBtn = document.getElementById("btnQuickToggleSidebar");
    if (quickSideBtn) {
      quickSideBtn.textContent = state.sidebarAutoHide ? "▶ ตรึงเมนูซ้าย" : "◀ หุบเมนูซ้าย";
      quickSideBtn.classList.toggle("active", state.sidebarAutoHide);
    }
  }

  function applyTranscriptionFocusChrome(enable) {
    if (enable) {
      state.topbarAutoHide = true;
      state.sidebarAutoHide = true;
      state.infoCardCompact = true;
    } else if (!state.manualMenuCollapse) {
      state.topbarAutoHide = false;
      state.sidebarAutoHide = false;
      state.infoCardCompact = false;
    }
    const sheet = document.getElementById("infoCardSheet");
    if (sheet) sheet.classList.toggle("is-compact", state.infoCardCompact);
    const compactBtn = document.getElementById("btnToggleInfoCardCompact");
    if (compactBtn) compactBtn.textContent = state.infoCardCompact ? "▼ ขยาย InfoCard" : "▲ ย่อ InfoCard";
    applyMenuAutoHide();
  }

  function applyRoleVisibility() {
    document.querySelectorAll(".staff-only").forEach((el) => el.classList.toggle("hidden", !isStaff()));
    document.querySelectorAll(".reviewer-only").forEach((el) => el.classList.toggle("hidden", !isReviewerOrAdmin()));
    document.querySelectorAll(".admin-only").forEach((el) => el.classList.toggle("hidden", api.role !== "admin"));
    document.getElementById("roleHintText").textContent = ROLE_HINTS[api.role] || "";

    const u = api.currentUser || { username: "guest", full_name: "บุคคลทั่วไป", role: "guest", level: 0, duties: [] };
    const pill = document.getElementById("userLevelPill");
    const loginBtn = document.getElementById("btnOpenLogin");
    const logoutBtn = document.getElementById("btnLogout");
    const duties = Array.isArray(u.duties) && u.duties.length
      ? u.duties
      : (u.role === "admin" ? ["ผู้ปริวรรต", "ผู้ตรวจทาน", "ผู้แก้ไข"] : u.role === "reviewer" ? ["ผู้ตรวจทาน"] : u.role === "editor" ? ["ผู้ปริวรรต", "ผู้แก้ไข"] : []);

    if (u.role === "guest") {
      if (pill) {
        pill.textContent = "👤 บุคคลทั่วไป";
        pill.className = "user-level-pill pill-guest";
      }
      if (loginBtn) loginBtn.textContent = "เข้าสู่ระบบเจ้าหน้าที่";
      if (logoutBtn) logoutBtn.classList.add("hidden");
    } else {
      const icon = u.role === "admin" ? "👑" : u.role === "reviewer" ? "✅" : "✍️";
      const roleSummary = u.role === "admin" ? "Admin (ผู้ปริวรรต/ตรวจทาน/แก้ไข)" : duties.join(", ");
      if (pill) {
        pill.textContent = `${icon} ${u.full_name || u.username} • ${roleSummary}`;
        pill.className = `user-level-pill pill-${u.role}`;
        pill.title = u.email ? `${u.email} (${roleSummary})` : roleSummary;
      }
      if (loginBtn) loginBtn.textContent = "สลับบัญชี";
      if (logoutBtn) logoutBtn.classList.remove("hidden");
    }

    renderUserStatusBar(u, duties);
  }

  function renderUserStatusBar(u, duties) {
    const bar = document.getElementById("userStatusBar");
    if (!bar) return;

    const role = u.role || "guest";
    bar.className = `user-status-bar role-${esc(role)}`;

    if (role === "guest") {
      bar.innerHTML = `
        <div class="usb-left">
          <span class="usb-dot"></span>
          <span class="usb-label">สถานะปัจจุบัน:</span>
          <span class="level-badge lv-0">บุคคลทั่วไป (อ่านอย่างเดียว)</span>
          <span class="muted">ยังไม่ได้เข้าสู่ระบบเจ้าหน้าที่ — แสดงเฉพาะเอกสารที่เผยแพร่แล้ว</span>
        </div>
        <div class="usb-actions">
          <button type="button" class="btn btn-primary btn-sm" data-usb-action="login">เข้าสู่ระบบเจ้าหน้าที่</button>
        </div>
      `;
      return;
    }

    const avatarHtml = u.avatar_url
      ? `<img class="staff-avatar" src="${esc(u.avatar_url)}" alt="${esc(u.full_name)}" />`
      : `<span class="staff-avatar-fallback">${esc((u.full_name || u.username || "?").slice(0, 1).toUpperCase())}</span>`;

    const roleBadge =
      role === "admin"
        ? `<span class="level-badge lv-3">Admin (ผู้ดูแลระบบ)</span>`
        : role === "reviewer"
          ? `<span class="level-badge lv-2">เจ้าหน้าที่ • ผู้ตรวจทาน</span>`
          : `<span class="level-badge lv-1">เจ้าหน้าที่</span>`;

    const dutyChips = duties.map((d) => `<span class="usb-duty-chip">${esc(d)}</span>`).join("");
    const accountIdent = u.email ? u.email : `@${u.username}`;

    bar.innerHTML = `
      <div class="usb-left">
        <span class="usb-dot"></span>
        ${avatarHtml}
        <span class="usb-label">กำลังใช้งานในชื่อ:</span>
        <strong>${esc(u.full_name || u.username)}</strong>
        <code class="usb-email">${esc(accountIdent)}</code>
        ${roleBadge}
        <span class="usb-duties-wrap">${dutyChips}</span>
      </div>
      <div class="usb-actions">
        <button type="button" class="btn btn-outline btn-sm" data-usb-action="login">สลับบัญชี</button>
        <button type="button" class="btn btn-ghost btn-sm" data-usb-action="logout">ออกจากระบบ</button>
      </div>
    `;
  }

  function switchView(viewName) {
    state.view = viewName;
    document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.remove("hidden");

    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    if (viewName !== "detail") {
      state.topbarAutoHide = false;
      state.sidebarAutoHide = false;
      state.manualMenuCollapse = false;
      applyMenuAutoHide();
    }
    document.body.classList.toggle("detail-wide-mode", viewName === "detail");

    if (viewName === "catalog") {
      loadCatalog();
    } else if (viewName === "review-queue") {
      loadReviewQueue();
    } else if (viewName === "users") {
      loadUsers();
    } else if (viewName === "api-audit") {
      loadIntegrationSettings();
      renderApiLogs();
      loadAuditLogs();
    }
  }

  // --- Metadata Options ---
  async function loadMetadataOptions() {
    const res = await api.request("GET", "/metadata/options");
    state.metadataOptions = res.data || state.metadataOptions;

    fillSelect("filterType", state.metadataOptions.document_types, "ประเภทเอกสาร: ทั้งหมด");
    fillSelect("filterScript", state.metadataOptions.script_types, "อักษร: ทั้งหมด");
    fillSelect("filterLanguage", state.metadataOptions.languages, "ภาษา: ทั้งหมด");

    fillSelect("ic_document_type", state.metadataOptions.document_types, "-- เลือกประเภทเอกสาร --");
    fillSelect("ic_script_type", state.metadataOptions.script_types, "-- เลือกอักษรที่ใช้ --");
    fillSelect("ic_language", state.metadataOptions.languages, "-- เลือกภาษา --");
  }

  async function loadMediaFolders() {
    try {
      const res = await api.request("GET", "/media/folders");
      state.mediaFolders = res.data || [];
      renderMediaFolderSelect();
    } catch (_) {
      state.mediaFolders = [];
    }
  }

  function renderMediaFolderSelect(selectedVal = null) {
    const sel = document.getElementById("ic_image_folder");
    if (!sel) return;
    const targetVal = selectedVal !== null ? selectedVal : sel.value;
    sel.innerHTML =
      `<option value="">-- ยังไม่ผูกโฟลเดอร์ภาพ --</option>` +
      state.mediaFolders
        .map((f) => `<option value="${esc(f.folder)}">${esc(f.folder)} (${f.count} ภาพ)</option>`)
        .join("");
    if (targetVal) sel.value = targetVal;
    renderInfoCardFolderPreview(sel.value);
  }

  function renderInfoCardFolderPreview(folderPath) {
    const strip = document.getElementById("ic_folder_preview");
    if (!strip) return;
    const found = state.mediaFolders.find((f) => f.folder === folderPath);
    if (!found || !found.files.length) {
      strip.innerHTML = "";
      strip.classList.add("hidden");
      return;
    }
    strip.innerHTML = found.files
      .map((fp) => {
        const name = fp.split("/").pop();
        return `<div class="thumb-card"><img src="${esc(fp)}" alt="${esc(name)}" loading="lazy" /><span>${esc(name)}</span></div>`;
      })
      .join("");
    strip.classList.remove("hidden");
  }

  function getImageFilesForDoc(doc) {
    if (!doc) return [];
    if (doc.image_folder) {
      const found = state.mediaFolders.find((f) => f.folder === doc.image_folder);
      if (found) return found.files;
    }
    return state.mediaFolders.flatMap((f) => f.files);
  }

  function fillSelect(id, items, placeholder) {
    const sel = document.getElementById(id);
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = `<option value="">${esc(placeholder)}</option>` +
      (items || []).map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join("");
    if (prev) sel.value = prev;
  }

  function ensureSelectOption(id, val) {
    const sel = document.getElementById(id);
    if (!sel) return;
    const v = String(val ?? "").trim();
    if (!v) {
      sel.value = "";
      return;
    }
    const exists = Array.from(sel.options).some((opt) => opt.value === v);
    if (!exists) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = v;
      sel.appendChild(opt);
    }
    sel.value = v;
  }

  function updateApiModePill() {
    const pill = document.getElementById("apiModePill");
    if (!pill) return;
    if (api.mode === "mock") {
      pill.textContent = "Mock REST API";
      pill.classList.remove("is-live");
      pill.title = "กำลังทำงานในโหมด Browser Mock API (LocalStorage) — เปิดผ่าน XAMPP เพื่อใช้ PHP Backend และเชื่อมต่อ Scripture API";
      return;
    }
    if (state.integration.is_scripture_mode) {
      pill.textContent = "Scripture API • LIVE";
      pill.classList.add("is-live");
      pill.title = `กำลังเชื่อมต่อข้อมูลจริงจาก ${state.integration.base_url}`;
    } else {
      pill.textContent = "Local JSON API";
      pill.classList.remove("is-live");
      pill.title = "กำลังใช้งานข้อมูลตัวอย่างในเครื่อง (data/store.json) — ไปที่แท็บ 'เชื่อมต่อ API & Log' เพื่อสลับเป็น Scripture API";
    }
  }

  async function loadIntegrationStatus() {
    try {
      const res = await api.request("GET", "/integration/status");
      if (res && res.data) {
        state.integration = res.data;
      }
    } catch (_) {
      state.integration = { data_source: "local", is_scripture_mode: false, base_url: "https://scripture.dhammakaya.network", auth_type: "apikey_header" };
    }
    updateApiModePill();
  }

  function toggleIntegrationAuthFields() {
    const authType = document.getElementById("int_auth_type")?.value || "apikey_header";
    const headerGroup = document.getElementById("intAuthHeaderGroup");
    const keyGroup = document.getElementById("intApiKeyGroup");
    const basicRow = document.getElementById("intBasicAuthRow");
    if (headerGroup) {
      headerGroup.classList.toggle("hidden", !["apikey_header", "apikey_query"].includes(authType));
    }
    if (keyGroup) {
      keyGroup.classList.toggle("hidden", ["none", "basic"].includes(authType));
    }
    if (basicRow) {
      basicRow.classList.toggle("hidden", authType !== "basic");
    }
  }

  async function loadIntegrationSettings() {
    await loadIntegrationStatus();
    const badge = document.getElementById("integrationStatusBadge");
    if (badge) {
      badge.textContent = state.integration.is_scripture_mode
        ? `Scripture API (${state.integration.base_url})`
        : "Local JSON (data/store.json)";
      badge.className = `status-pill ${state.integration.is_scripture_mode ? "status-published" : "status-draft"}`;
    }
    const hint = document.getElementById("integrationNonAdminHint");
    const form = document.getElementById("integrationForm");
    if (api.role !== "admin") {
      if (hint) hint.classList.remove("hidden");
      if (form) form.classList.add("hidden");
      return;
    }
    if (hint) hint.classList.add("hidden");
    if (form) form.classList.remove("hidden");

    if (api.mode === "mock") {
      const box = document.getElementById("integrationTestResult");
      if (box) {
        box.className = "alert alert-warning";
        box.textContent = "ขณะนี้เปิดผ่าน Browser Mock Mode — กรุณาเปิดผ่าน XAMPP (เช่น http://localhost/DMR) เพื่อตั้งค่าและเชื่อมต่อ Scripture API จริงครับ";
      }
      return;
    }

    try {
      const res = await api.request("GET", "/admin/integration");
      const d = res.data || {};
      const sc = d.scripture || {};
      document.getElementById("int_data_source").value = d.data_source || "local";
      document.getElementById("int_base_url").value = sc.base_url || "https://scripture.dhammakaya.network";
      document.getElementById("int_auth_type").value = sc.auth_type || "apikey_header";
      document.getElementById("int_auth_header").value = sc.auth_header || "ApiKey";
      document.getElementById("int_api_key").value = "";
      document.getElementById("int_username").value = sc.username || "";
      document.getElementById("int_password").value = "";
      document.getElementById("int_order_by").value = sc.order_by || "IdDesc";
      document.getElementById("int_page_size").value = sc.default_page_size || 30;
      document.getElementById("int_verify_ssl").checked = sc.verify_ssl !== false;
      const keyState = document.getElementById("intApiKeyState");
      if (keyState) {
        keyState.textContent = sc.has_api_key ? `(บันทึกแล้ว: ${sc.api_key_masked})` : "(ยังไม่ได้ตั้งค่า)";
      }
      toggleIntegrationAuthFields();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function collectIntegrationPayload() {
    return {
      data_source: document.getElementById("int_data_source").value,
      scripture: {
        base_url: document.getElementById("int_base_url").value.trim(),
        auth_type: document.getElementById("int_auth_type").value,
        auth_header: document.getElementById("int_auth_header").value.trim() || "ApiKey",
        api_key: document.getElementById("int_api_key").value.trim(),
        username: document.getElementById("int_username").value.trim(),
        password: document.getElementById("int_password").value,
        order_by: document.getElementById("int_order_by").value.trim() || "IdDesc",
        default_page_size: Number(document.getElementById("int_page_size").value) || 30,
        verify_ssl: document.getElementById("int_verify_ssl").checked
      }
    };
  }

  async function testScriptureIntegration() {
    const box = document.getElementById("integrationTestResult");
    const btn = document.getElementById("btnTestScriptureApi");
    if (btn) btn.disabled = true;
    box.className = "alert";
    box.style.background = "#f8f5ef";
    box.style.border = "1px solid var(--border)";
    box.textContent = "กำลังทดสอบเชื่อมต่อ Scripture API...";
    try {
      const res = await api.request("POST", "/admin/integration/test", { body: collectIntegrationPayload() });
      const r = res.data || {};
      if (r.reachable) {
        const samples = (r.sample_titles || []).map((t) => `<li>${esc(t)}</li>`).join("");
        const authInfo = r.auth_checked
          ? r.auth_user
            ? `<div><strong>ยืนยันตัวตน (Users/Me):</strong> สำเร็จ (${esc(r.auth_user)})</div>`
            : `<div style="color:var(--amber);"><strong>ยืนยันตัวตน (Users/Me):</strong> ${esc(r.auth_error || "ไม่ผ่าน")} (อาจต้องตรวจ Auth Type / API Key ก่อนทำ POST/PUT/DELETE)</div>`
          : `<div class="muted">ไม่ได้ส่ง Auth Header (อ่านข้อมูลสาธารณะอย่างเดียว)</div>`;
        box.className = "alert";
        box.style.background = "#edf8f1";
        box.style.border = "1px solid #9ad3b0";
        box.innerHTML = `
          <div><strong>✓ เชื่อมต่อ ${esc(r.base_url)} สำเร็จ!</strong> (HTTP ${esc(r.browse_status)} • ${esc(r.browse_elapsed_ms)}ms • พบตัวอย่าง ${esc(r.sample_count)} รายการ)</div>
          ${authInfo}
          ${samples ? `<ul style="margin:0.4rem 0 0 1.2rem;">${samples}</ul>` : ""}
        `;
      } else {
        box.className = "alert alert-error";
        box.style.background = "";
        box.style.border = "";
        box.innerHTML = `<strong>✕ เชื่อมต่อไม่สำเร็จ:</strong> ${esc(r.error || "ไม่สามารถเข้าถึงเซิร์ฟเวอร์ปลายทางได้")}`;
      }
    } catch (err) {
      box.className = "alert alert-error";
      box.style.background = "";
      box.style.border = "";
      box.innerHTML = `<strong>✕ ทดสอบไม่สำเร็จ:</strong> ${esc(err.message)}`;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function saveIntegrationSettings(e) {
    e.preventDefault();
    try {
      const res = await api.request("PUT", "/admin/integration", { body: collectIntegrationPayload() });
      if (res && res.data) {
        state.integration = res.data;
        updateApiModePill();
      }
      state.catalogPage = 1;
      toast(
        state.integration.is_scripture_mode
          ? "บันทึกและสลับไปใช้ Scripture API (ข้อมูลจริง) เรียบร้อยแล้ว"
          : "บันทึกและสลับกลับเป็น Local JSON เรียบร้อยแล้ว",
        "success"
      );
      await loadIntegrationSettings();
      await loadAuditLogs();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  // --- Catalog & Search ---
  async function loadCatalog() {
    const query = {
      type: document.getElementById("filterType").value,
      script: document.getElementById("filterScript").value,
      language: document.getElementById("filterLanguage").value,
      status: isStaff() ? document.getElementById("filterStatus").value : "",
      include_deleted: api.role === "admin" && document.getElementById("filterIncludeDeleted").checked ? "true" : "",
      page: state.catalogPage
    };

    try {
      const res = await api.request("GET", "/documents", { query });
      state.documents = res.data || [];
      state.catalogHasMore = Boolean(res.meta && res.meta.has_more);
      renderCatalog();
      updateReviewQueueBadge();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function renderCatalog() {
    const container = document.getElementById("catalogList");
    document.getElementById("catalogCountLabel").textContent = `(${state.documents.length} รายการ${state.integration.is_scripture_mode ? ` • หน้า ${state.catalogPage}` : ""})`;

    const pagBar = document.getElementById("catalogPaginationBar");
    if (pagBar) {
      const showPag = state.integration.is_scripture_mode || state.catalogPage > 1 || state.catalogHasMore;
      pagBar.classList.toggle("hidden", !showPag);
      const ind = document.getElementById("catalogPageIndicator");
      if (ind) ind.textContent = `หน้า ${state.catalogPage}`;
      const prevBtn = document.getElementById("btnCatalogPrevPage");
      const nextBtn = document.getElementById("btnCatalogNextPage");
      if (prevBtn) prevBtn.disabled = state.catalogPage <= 1;
      if (nextBtn) nextBtn.disabled = !state.catalogHasMore;
    }

    if (!state.documents.length) {
      container.innerHTML = `<div class="empty-state">ไม่พบเอกสารที่ตรงกับเงื่อนไข</div>`;
      return;
    }

    container.innerHTML = state.documents
      .map((doc) => {
        const deleted = Boolean(doc.deleted_at);
        const pageSummary =
          doc.total_pages === null || doc.total_pages === undefined
            ? "คลิกเปิดเพื่อดูหน้าเอกสาร"
            : api.role === "guest"
              ? `เผยแพร่แล้ว ${doc.approved_page_count || 0} หน้า`
              : `ปริวรรต ${doc.total_pages || 0} หน้า (อนุมัติ ${doc.approved_page_count || 0} / รอตรวจ ${doc.pending_review_count || 0})`;

        return `
          <article class="doc-card ${deleted ? "is-deleted" : ""}">
            <div>
              <div class="doc-card-top">
                <span class="doc-code">${esc(doc.document_code)}</span>
                <div>
                  ${deleted ? `<span class="status-pill status-needs_revision">ถังขยะ (Soft Deleted)</span>` : statusBadge(doc.status)}
                </div>
              </div>
              <h3 class="doc-title">${esc(doc.title)}</h3>
              ${doc.subtitle ? `<div class="muted">${esc(doc.subtitle)}</div>` : ""}
              <div class="doc-meta-chips">
                <span class="chip">${esc(doc.document_type)}</span>
                <span class="chip">${esc(doc.script_type)}</span>
                <span class="chip">${esc(doc.language)}</span>
                ${doc.image_folder ? `<span class="chip chip-keyword">ภาพ: ${esc(doc.image_folder)}</span>` : ""}
                ${doc.era_or_year ? `<span class="chip">${esc(doc.era_or_year)}</span>` : ""}
              </div>
              ${doc.abstract ? `<p class="muted" style="margin:0.4rem 0 0;">${esc(doc.abstract.slice(0, 140))}${doc.abstract.length > 140 ? "..." : ""}</p>` : ""}
            </div>

            <div class="doc-card-footer">
              <span class="muted">${pageSummary}</span>
              <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                ${
                  deleted && api.role === "admin"
                    ? `<button class="btn btn-success btn-sm" data-action="restore-doc" data-id="${esc(doc.id)}">กู้คืน</button>
                       <button class="btn btn-danger-outline btn-sm" data-action="hard-delete-doc" data-id="${esc(doc.id)}">ลบถาวร</button>`
                    : `<button class="btn btn-primary btn-sm" data-action="open-doc" data-id="${esc(doc.id)}">เปิด InfoCard &amp; ปริวรรต</button>
                       ${isStaff() ? `<button class="btn btn-outline btn-sm" data-action="edit-doc" data-id="${esc(doc.id)}">แก้ไข</button>` : ""}`
                }
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function runGlobalSearch(e) {
    if (e) e.preventDefault();
    const q = document.getElementById("globalSearchInput").value.trim();
    const scope = document.getElementById("searchScopeSelect").value;
    state.activeSearchQuery = q;

    const clearBtn = document.getElementById("btnClearSearch");
    const panel = document.getElementById("searchResultsPanel");

    if (!q) {
      clearBtn.classList.add("hidden");
      panel.classList.add("hidden");
      return;
    }

    clearBtn.classList.remove("hidden");
    try {
      const res = await api.request("GET", "/search", { query: { q, scope } });
      const items = res.data || [];
      document.getElementById("searchResultsHeading").textContent = `ผลการค้นหา "${q}" (พบ ${items.length} รายการ)`;
      const list = document.getElementById("searchResultsList");

      if (!items.length) {
        list.innerHTML = `<div class="empty-state">ไม่พบข้อมูลที่ตรงกับคำค้น "${esc(q)}" ในสิทธิ์การเข้าถึงปัจจุบัน</div>`;
      } else {
        list.innerHTML = items
          .map((item) => {
            const isPage = item.match_type === "transcription";
            return `
              <div class="search-result-item">
                <div>
                  <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;margin-bottom:0.25rem;">
                    <span class="doc-code">${esc(item.document_code)}</span>
                    <span class="chip">${isPage ? `พบในหน้าปริวรรต: ${esc(item.original_page_label)}` : "พบใน InfoCard (Metadata)"}</span>
                    ${isPage && item.page_status ? statusBadge(item.page_status) : ""}
                  </div>
                  <strong>${esc(item.document_title)}</strong>
                  <div class="muted" style="margin-top:0.25rem;">${highlightQuery(item.snippet, q)}</div>
                </div>
                <button class="btn btn-primary btn-sm" data-action="open-search-hit" data-doc-id="${esc(item.document_id)}" data-page-id="${esc(item.page_id || "")}">
                  ${isPage ? "เปิดอ่านหน้านั้น →" : "เปิดเอกสาร →"}
                </button>
              </div>
            `;
          })
          .join("");
      }
      panel.classList.remove("hidden");
    } catch (err) {
      toast(err.message, "error");
    }
  }

  // --- Document Detail (InfoCard) & Transcription Workspace ---
  async function openDocumentDetail(docId, focusPageId = null, initialMode = "read") {
    try {
      const query = focusPageId ? { focus_page_id: focusPageId } : null;
      const res = await api.request("GET", `/documents/${docId}`, { query });
      state.activeDoc = res.data;
      state.isCreatingNewPage = false;

      const pages = state.activeDoc.pages || [];
      if (focusPageId && pages.some((p) => String(p.id) === String(focusPageId))) {
        state.activePageId = String(focusPageId);
      } else {
        state.activePageId = pages.length ? String(pages[0].id) : null;
      }

      await ensureActivePageContentsLoaded();

      const activePage = getActivePage();
      if (activePage && activePage.font_family_hint) {
        state.readerFont = activePage.font_family_hint;
      }
      state.pageMode = isStaff() ? initialMode : "read";

      switchView("detail");
      renderDocumentDetail();
      applyTranscriptionFocusChrome(state.pageMode === "edit");
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function ensureActivePageContentsLoaded() {
    const p = getActivePage();
    if (!p || p.contents_loaded !== false) return;
    try {
      const res = await api.request("GET", `/pages/${p.id}`);
      if (res && res.data && state.activeDoc && Array.isArray(state.activeDoc.pages)) {
        const idx = state.activeDoc.pages.findIndex((x) => String(x.id) === String(p.id));
        if (idx >= 0) {
          state.activeDoc.pages[idx] = res.data;
        }
      }
    } catch (err) {
      toast(`โหลดข้อความหน้านี้ไม่สำเร็จ: ${err.message}`, "error");
    }
  }

  function getActivePage() {
    if (!state.activeDoc || !state.activePageId) return null;
    return (state.activeDoc.pages || []).find((p) => String(p.id) === String(state.activePageId)) || null;
  }

  function renderDocumentDetail() {
    const doc = state.activeDoc;
    if (!doc) return;

    // Header Actions
    const actions = [];
    actions.push(`<button class="btn btn-outline btn-sm" id="btnOpenExportModal">📄 ส่งออก Word / พิมพ์เข้าเล่ม</button>`);
    if (isStaff()) {
      actions.push(`<button class="btn btn-primary btn-sm" id="btnDetailUploadImages">⬆ อัปโหลดภาพเพิ่ม</button>`);
      if (doc.image_folder) {
        actions.push(`<button class="btn btn-outline btn-sm" id="btnDetailSyncImages">ดึงภาพจาก ${esc(doc.image_folder)} (Sync)</button>`);
      }
      actions.push(`<button class="btn btn-outline btn-sm" id="btnDetailEditInfoCard">แก้ไข InfoCard</button>`);
    }
    if (isReviewerOrAdmin()) {
      if (doc.status !== "published") {
        actions.push(`<button class="btn btn-success btn-sm" data-doc-status="published">เผยแพร่สู่สาธารณะ (Publish)</button>`);
      } else {
        actions.push(`<button class="btn btn-outline btn-sm" data-doc-status="draft">ปรับกลับเป็นร่าง (Unpublish)</button>`);
      }
      actions.push(`<button class="btn btn-danger-outline btn-sm" id="btnDetailSoftDelete">ลบเอกสาร (Soft Delete)</button>`);
    }
    document.getElementById("detailActionBar").innerHTML = actions.join("");

    // InfoCard Metadata Sheet
    const kwChips = (doc.keywords || []).map((k) => `<span class="chip chip-keyword">#${esc(k)}</span>`).join("");
    const sc = doc.scripture || {};
    const msMeta = doc.manuscript_meta || null;
    const msEntries = msMeta
      ? Object.entries(msMeta).filter(([_, v]) => v !== null && String(v).trim() !== "")
      : [];
    const sheet = document.getElementById("infoCardSheet");
    sheet.classList.toggle("is-compact", state.infoCardCompact);
    sheet.innerHTML = `
      <div class="infocard-header">
        <div>
          <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;">
            <span class="doc-code">${esc(doc.document_code)}</span>
            ${sc.LocalCode ? `<span class="chip">Local: ${esc(sc.LocalCode)}</span>` : ""}
            ${sc.CallNumber ? `<span class="chip">Call: ${esc(sc.CallNumber)}</span>` : ""}
            ${statusBadge(doc.status)}
            ${sc.Lock ? `<span class="status-pill status-needs_revision">🔒 Lock</span>` : ""}
            ${doc.source === "scripture_api" ? `<span class="status-pill status-approved">Scripture API #${esc(doc.id)}</span>` : ""}
            ${doc.category ? `<span class="chip">${esc(doc.category)}</span>` : ""}
          </div>
          <h1>${esc(doc.title)}</h1>
          ${doc.subtitle ? `<div class="muted">${esc(doc.subtitle)}</div>` : ""}
        </div>
        <div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;gap:0.3rem;">
          <button type="button" class="btn btn-ghost btn-sm" id="btnToggleInfoCardCompact">
            ${state.infoCardCompact ? "▼ ขยาย InfoCard" : "▲ ย่อ InfoCard"}
          </button>
          <div class="muted infocard-extra">
            <div>ผู้บันทึก: <strong>${esc(doc.created_by || "-")}</strong> • แก้ไขล่าสุด: ${formatDate(doc.updated_at)}</div>
          </div>
        </div>
      </div>

      <div class="infocard-grid">
        <div><span class="meta-field-label">ประเภทเอกสาร</span><span class="meta-field-value">${esc(doc.document_type || "-")}</span></div>
        <div><span class="meta-field-label">อักษรที่ใช้</span><span class="meta-field-value">${esc(doc.script_type || "-")}</span></div>
        <div><span class="meta-field-label">ภาษา</span><span class="meta-field-value">${esc(doc.language || "-")}</span></div>
        <div><span class="meta-field-label">จำนวนหน้า / ผูกต้นฉบับ</span><span class="meta-field-value">${esc(doc.page_count ?? "-")}</span></div>
        ${sc.Author ? `<div><span class="meta-field-label">ผู้แต่ง / ผู้จาร (Author)</span><span class="meta-field-value">${esc(sc.Author)}${sc.CoAuthor ? ` • ร่วม: ${esc(sc.CoAuthor)}` : ""}</span></div>` : ""}
        ${sc.Publisher ? `<div><span class="meta-field-label">สำนักพิมพ์ / ผู้จัดทำ</span><span class="meta-field-value">${esc(sc.Publisher)}${sc.PublisherProvince ? ` (${esc(sc.PublisherProvince)})` : ""}</span></div>` : ""}
        <div><span class="meta-field-label">โฟลเดอร์ภาพต้นฉบับ</span><span class="meta-field-value">${doc.image_folder ? `<code>${esc(doc.image_folder)}</code>` : "ยังไม่ได้ผูกภาพ"}</span></div>
        <div><span class="meta-field-label">ยุคสมัย / ปีที่จาร</span><span class="meta-field-value">${esc(doc.era_or_year || "-")}</span></div>
        <div><span class="meta-field-label">แหล่งที่พบ / ผู้ครอบครอง</span><span class="meta-field-value">${esc(doc.provenance || "-")}</span></div>
        <div><span class="meta-field-label">สภาพความสมบูรณ์</span><span class="meta-field-value">${esc(doc.physical_condition || "-")}</span></div>
      </div>

      <div class="infocard-extra">
        ${doc.abstract ? `<p style="margin:0 0 0.6rem;"><strong>บทคัดย่อ:</strong> ${esc(doc.abstract)}</p>` : ""}
        ${sc.TableOfContent ? `<p style="margin:0 0 0.6rem;"><strong>สารบัญย่อ:</strong> ${esc(sc.TableOfContent)}</p>` : ""}
        ${doc.notes ? `<p class="muted" style="margin:0 0 0.6rem;"><strong>หมายเหตุ:</strong> ${esc(doc.notes)}</p>` : ""}
        ${
          sc.SourceUrl || sc.FileUrl
            ? `<div style="display:flex;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.6rem;font-size:0.86rem;">
                 ${sc.SourceUrl ? `<a href="${esc(sc.SourceUrl)}" target="_blank" rel="noopener">↗ ลิงก์แหล่งอ้างอิง (SourceUrl)</a>` : ""}
                 ${sc.FileUrl ? `<a href="${esc(sc.FileUrl)}" target="_blank" rel="noopener">↗ ลิงก์ไฟล์เอกสาร (FileUrl)</a>` : ""}
               </div>`
            : ""
        }
        ${kwChips ? `<div class="doc-meta-chips">${kwChips}</div>` : ""}
        ${
          msEntries.length
            ? `<details class="optional-notes-box" style="margin-top:0.65rem;">
                 <summary style="cursor:pointer;font-weight:600;">ข้อมูล Manuscript / DublinCore (${msEntries.length} ฟิลด์)</summary>
                 <div class="infocard-grid" style="margin-top:0.6rem;">
                   ${msEntries.map(([k, v]) => `<div><span class="meta-field-label">${esc(k)}</span><span class="meta-field-value">${esc(v)}</span></div>`).join("")}
                 </div>
               </details>`
            : ""
        }
      </div>
    `;

    renderPagesSidebar();
    renderTranscriptionPanel();
  }

  function renderPagesSidebar() {
    const pages = state.activeDoc.pages || [];
    const list = document.getElementById("pagesList");

    if (!pages.length) {
      const uploadHint = isStaff()
        ? `<br/><button class="btn btn-primary btn-sm" style="margin-top:0.6rem;" id="btnSidebarUploadImages">⬆ อัปโหลดภาพจากเครื่อง</button>`
        : "";
      const syncHint =
        isStaff() && state.activeDoc.image_folder
          ? `<br/><button class="btn btn-outline btn-sm" style="margin-top:0.5rem;" id="btnSidebarSyncImages">ดึงภาพจาก ${esc(state.activeDoc.image_folder)} สร้างหน้าอัตโนมัติ</button>`
          : "";
      list.innerHTML = `<div class="empty-state" style="padding:1.2rem;">ยังไม่มีหน้าปริวรรตที่แสดงได้${isStaff() ? "<br/>กดปุ่ม <strong>+ เพิ่มหน้า</strong> ด้านบน หรืออัปโหลดภาพ" : ""}${uploadHint}${syncHint}</div>`;
      return;
    }

    list.innerHTML = pages
      .map((p, idx) => {
        const isActive = !state.isCreatingNewPage && String(p.id) === String(state.activePageId);
        return `
          <div class="page-item ${isActive ? "active" : ""}" data-select-page="${esc(p.id)}">
            <div style="display:flex;align-items:center;gap:0.55rem;min-width:0;">
              ${p.image_url ? `<img class="page-thumb-mini" src="${esc(p.image_url)}" alt="${esc(p.original_page_label)}" loading="lazy" />` : ""}
              <div style="min-width:0;">
                <div class="page-item-title">${p.page_order}. ${esc(p.original_page_label)}</div>
                <div style="margin-top:0.2rem;">${statusBadge(p.status)}</div>
              </div>
            </div>
            ${
              isStaff()
                ? `<div class="reorder-btns">
                     <button class="icon-btn" title="เลื่อนขึ้น" data-reorder-dir="up" data-page-idx="${idx}" ${idx === 0 ? "disabled" : ""}>▲</button>
                     <button class="icon-btn" title="เลื่อนลง" data-reorder-dir="down" data-page-idx="${idx}" ${idx === pages.length - 1 ? "disabled" : ""}>▼</button>
                   </div>`
                : ""
            }
          </div>
        `;
      })
      .join("");
  }

  function getGuideForLine(idx) {
    if (!state.lineGuides[idx]) {
      const prev = idx > 0 ? state.lineGuides[idx - 1] : null;
      const defaultY = prev ? Math.min(80, prev.y + Math.max(10, prev.h)) : Math.min(78, 16 + idx * 18);
      state.lineGuides[idx] = {
        x: prev && typeof prev.x === "number" ? prev.x : 0,
        w: prev && typeof prev.w === "number" ? prev.w : 100,
        y: defaultY,
        h: prev ? prev.h : 18
      };
    }
    const g = state.lineGuides[idx];
    if (typeof g.x !== "number") g.x = 0;
    if (typeof g.w !== "number") g.w = 100;
    return g;
  }

  function normalizeHighlightSpans(spans, textLen) {
    if (!Array.isArray(spans) || textLen <= 0) return [];
    const cleaned = spans
      .map((s) => ({
        start: Math.max(0, Math.min(textLen, Number(s.start) || 0)),
        end: Math.max(0, Math.min(textLen, Number(s.end) || 0)),
        color: String(s.color || "yellow")
      }))
      .filter((s) => s.end > s.start && VALID_HL_IDS.has(s.color))
      .sort((a, b) => a.start - b.start || a.end - b.end);

    const merged = [];
    for (const cur of cleaned) {
      const prev = merged[merged.length - 1];
      if (prev && prev.color === cur.color && cur.start <= prev.end) {
        prev.end = Math.max(prev.end, cur.end);
      } else if (prev && cur.start < prev.end) {
        if (cur.end > prev.end) {
          merged.push({ start: prev.end, end: cur.end, color: cur.color });
        }
      } else {
        merged.push(cur);
      }
    }
    return merged;
  }

  function applyHighlightSpan(existingSpans, selStart, selEnd, color, textLen) {
    const start = Math.max(0, Math.min(textLen, selStart));
    const end = Math.max(0, Math.min(textLen, selEnd));
    if (end <= start) return normalizeHighlightSpans(existingSpans, textLen);

    const next = [];
    for (const r of normalizeHighlightSpans(existingSpans, textLen)) {
      if (r.end <= start || r.start >= end) {
        next.push(r);
      } else {
        if (r.start < start) next.push({ start: r.start, end: start, color: r.color });
        if (r.end > end) next.push({ start: end, end: r.end, color: r.color });
      }
    }
    if (color && VALID_HL_IDS.has(color)) {
      next.push({ start, end, color });
    }
    return normalizeHighlightSpans(next, textLen);
  }

  function splitHighlightSpans(spans, splitPos, totalLen) {
    const left = [];
    const right = [];
    for (const r of normalizeHighlightSpans(spans, totalLen)) {
      if (r.end <= splitPos) {
        left.push(r);
      } else if (r.start >= splitPos) {
        right.push({ start: r.start - splitPos, end: r.end - splitPos, color: r.color });
      } else {
        left.push({ start: r.start, end: splitPos, color: r.color });
        right.push({ start: 0, end: r.end - splitPos, color: r.color });
      }
    }
    return [left, right];
  }

  function mergeHighlightSpans(spansA, lenA, spansB, lenB) {
    const a = normalizeHighlightSpans(spansA, lenA);
    const b = normalizeHighlightSpans(spansB, lenB).map((r) => ({
      start: r.start + lenA,
      end: r.end + lenA,
      color: r.color
    }));
    return normalizeHighlightSpans([...a, ...b], lenA + lenB);
  }

  function renderLineWithHighlights(text, spans, searchQuery = "") {
    const str = String(text ?? "");
    const cleanSpans = normalizeHighlightSpans(spans, str.length);
    const fmt = (part) => (searchQuery ? highlightQuery(part, searchQuery) : esc(part));
    if (!cleanSpans.length) {
      return fmt(str);
    }
    let html = "";
    let cursor = 0;
    for (const s of cleanSpans) {
      if (s.start > cursor) {
        html += fmt(str.slice(cursor, s.start));
      }
      html += `<mark class="hl-mark hl-${esc(s.color)}" data-hl="${esc(s.color)}">${fmt(str.slice(s.start, s.end))}</mark>`;
      cursor = s.end;
    }
    if (cursor < str.length) {
      html += fmt(str.slice(cursor));
    }
    return html;
  }

  function extractLineDataFromEditable(el) {
    let text = "";
    const spans = [];
    function walk(node, activeColor) {
      if (node.nodeType === Node.TEXT_NODE) {
        const val = (node.nodeValue || "").replace(/\r?\n/g, " ");
        if (val.length > 0) {
          const start = text.length;
          text += val;
          if (activeColor && VALID_HL_IDS.has(activeColor)) {
            spans.push({ start, end: text.length, color: activeColor });
          }
        }
        return;
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.tagName === "BR") return;
        let nextColor = activeColor;
        if (node.dataset && node.dataset.hl && VALID_HL_IDS.has(node.dataset.hl)) {
          nextColor = node.dataset.hl;
        }
        for (const child of node.childNodes) {
          walk(child, nextColor);
        }
      }
    }
    walk(el, null);
    return { text, highlights: normalizeHighlightSpans(spans, text.length) };
  }

  function getSelectionOffsetsInElement(el) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
    const preStart = document.createRange();
    preStart.selectNodeContents(el);
    preStart.setEnd(range.startContainer, range.startOffset);
    const start = preStart.toString().length;

    const preEnd = document.createRange();
    preEnd.selectNodeContents(el);
    preEnd.setEnd(range.endContainer, range.endOffset);
    const end = preEnd.toString().length;

    return { start: Math.min(start, end), end: Math.max(start, end) };
  }

  function setSelectionOffsetsInElement(el, startOffset, endOffset = startOffset) {
    const resolvePos = (target) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      let rem = Math.max(0, target);
      let node = walker.nextNode();
      let last = null;
      while (node) {
        last = node;
        if (rem <= node.nodeValue.length) {
          return { node, offset: rem };
        }
        rem -= node.nodeValue.length;
        node = walker.nextNode();
      }
      if (last) return { node: last, offset: last.nodeValue.length };
      return { node: el, offset: el.childNodes.length };
    };
    const s = resolvePos(startOffset);
    const e = resolvePos(endOffset);
    const r = document.createRange();
    r.setStart(s.node, s.offset);
    r.setEnd(e.node, e.offset);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }

  function syncAllEditableLinesToState() {
    document.querySelectorAll(".trans-line-input[data-line-idx]").forEach((el) => {
      const i = Number(el.dataset.lineIdx);
      const { text, highlights } = extractLineDataFromEditable(el);
      state.editorLines[i] = text;
      state.lineHighlights[i] = highlights;
    });
  }

  function applyHighlightToSelection(color) {
    const sel = window.getSelection();
    let targetEl = null;
    if (sel && sel.rangeCount > 0) {
      const anchorEl =
        sel.anchorNode?.nodeType === Node.ELEMENT_NODE ? sel.anchorNode : sel.anchorNode?.parentElement;
      targetEl = anchorEl ? anchorEl.closest(".trans-line-input[data-line-idx]") : null;
    }
    if (!targetEl) {
      targetEl =
        state.lastFocusedTextarea ||
        document.querySelector(`.trans-line-input[data-line-idx="${state.activeLineIndex}"]`);
    }
    if (!targetEl) return;

    const i = Number(targetEl.dataset.lineIdx);
    const offsets = getSelectionOffsetsInElement(targetEl);
    if (!offsets || offsets.end <= offsets.start) {
      toast("กรุณาลากคลุมคำหรือข้อความในช่องปริวรรตก่อน แล้วจึงคลิกสีไฮไลท์ครับ", "info");
      return;
    }

    const { text, highlights } = extractLineDataFromEditable(targetEl);
    const nextHighlights = applyHighlightSpan(highlights, offsets.start, offsets.end, color, text.length);
    state.editorLines[i] = text;
    state.lineHighlights[i] = nextHighlights;

    targetEl.innerHTML = renderLineWithHighlights(text, nextHighlights);
    targetEl.focus();
    setSelectionOffsetsInElement(targetEl, offsets.start, offsets.end);
  }

  function toSuperscriptNum(n) {
    const map = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
    return String(n).split("").map((ch) => map[ch] || ch).join("");
  }

  function parseFootnotesFromPage(page) {
    if (!page) return [];
    if (Array.isArray(page.footnotes) && page.footnotes.length) {
      return page.footnotes.map((f) => ({
        word: String(f.word ?? "").trim(),
        note: String(f.note ?? "").trim()
      }));
    }
    const raw = String(page.translation_notes || "").trim();
    if (!raw) return [];
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const cleaned = line.replace(/^\d+[\.\)]\s*/, "");
        const quoted = cleaned.match(/^[""「]([^""」]+)[""」]\s*(?:—|-|:|หมายถึง|คือ)?\s*(.*)$/);
        if (quoted) {
          return { word: quoted[1].trim(), note: (quoted[2] || "").trim() };
        }
        const splitDash = cleaned.split(/\s*[—:]\s*/);
        if (splitDash.length >= 2 && splitDash[0].length <= 45) {
          return { word: splitDash[0].trim(), note: splitDash.slice(1).join(": ").trim() };
        }
        return { word: "", note: cleaned };
      });
  }

  function formatFootnotesPlainText(list) {
    const valid = (list || []).filter((f) => (f.word || "").trim() || (f.note || "").trim());
    if (!valid.length) return "";
    return valid
      .map((f, idx) => {
        const w = (f.word || "").trim();
        const n = (f.note || "").trim();
        if (w && n) return `${idx + 1}. "${w}" — ${n}`;
        return `${idx + 1}. ${w || n}`;
      })
      .join("\n");
  }

  function renderFootnotesEditorRows() {
    const wrap = document.getElementById("footnotesEditorList");
    const countEl = document.getElementById("footnotesCountBadge");
    if (!wrap) return;
    if (!state.editorFootnotes.length) {
      state.editorFootnotes = [{ word: "", note: "" }, { word: "", note: "" }, { word: "", note: "" }];
    }
    const filledCount = state.editorFootnotes.filter((f) => f.word.trim() || f.note.trim()).length;
    if (countEl) {
      countEl.textContent = `กรอกแล้ว ${filledCount} / ${state.editorFootnotes.length} ช่อง (เพิ่มได้ไม่จำกัด)`;
    }
    wrap.innerHTML = state.editorFootnotes
      .map(
        (fn, idx) => `
        <div class="footnote-edit-row" data-fn-idx="${idx}">
          <span class="fn-num-badge">${idx + 1}.</span>
          <input
            type="text"
            class="fn-word-input"
            data-fn-field="word"
            data-fn-idx="${idx}"
            placeholder="คำศัพท์ / คำอ้างอิงที่ ${idx + 1}"
            value="${esc(fn.word || "")}"
          />
          <input
            type="text"
            class="fn-note-input"
            data-fn-field="note"
            data-fn-idx="${idx}"
            placeholder="คำอธิบาย / คำแปล / ที่มาของคำที่ ${idx + 1}..."
            value="${esc(fn.note || "")}"
          />
          <div class="fn-row-actions">
            <button type="button" class="line-act-btn fn-insert-btn" data-insert-fn-ref="${idx + 1}" title="แทรกเลขเชิงอรรถ ${toSuperscriptNum(idx + 1)} ลงในช่องปริวรรต">${toSuperscriptNum(idx + 1)}</button>
            <button type="button" class="line-act-btn" data-move-fn="up" data-fn-idx="${idx}" title="เลื่อนขึ้น" ${idx === 0 ? "disabled" : ""}>▲</button>
            <button type="button" class="line-act-btn" data-move-fn="down" data-fn-idx="${idx}" title="เลื่อนลง" ${idx === state.editorFootnotes.length - 1 ? "disabled" : ""}>▼</button>
            <button type="button" class="line-act-btn danger" data-delete-fn="${idx}" title="ลบฟุตโน้ตนี้">×</button>
          </div>
        </div>
      `
      )
      .join("");
  }

  function syncFootnotesFromDOM() {
    const rows = document.querySelectorAll("#footnotesEditorList .footnote-edit-row");
    if (!rows.length) return;
    state.editorFootnotes = Array.from(rows).map((row) => ({
      word: (row.querySelector('input[data-fn-field="word"]')?.value || "").trim(),
      note: (row.querySelector('input[data-fn-field="note"]')?.value || "").trim()
    }));
  }

  function initLinesForPage(page) {
    const rawText = page ? (page.normalized_text || page.diplomatic_text || "") : "";
    const lines = rawText ? rawText.split(/\r?\n/) : [""];
    state.editorLines = lines.length ? lines : [""];
    const savedGuides = page && Array.isArray(page.line_guides) ? page.line_guides : [];
    const savedHighlights = page && Array.isArray(page.line_highlights) ? page.line_highlights : [];
    state.lineGuides = state.editorLines.map((_, i) => {
      if (savedGuides[i] && typeof savedGuides[i].y === "number") {
        return {
          x: typeof savedGuides[i].x === "number" ? savedGuides[i].x : 0,
          w: typeof savedGuides[i].w === "number" ? savedGuides[i].w : 100,
          y: savedGuides[i].y,
          h: savedGuides[i].h || 18
        };
      }
      return { x: 0, w: 100, y: Math.min(80, 14 + i * 18), h: 18 };
    });
    state.lineHighlights = state.editorLines.map((line, i) =>
      normalizeHighlightSpans(savedHighlights[i] || [], line.length)
    );
    const parsedFn = parseFootnotesFromPage(page);
    state.editorFootnotes = parsedFn.length ? parsedFn : [{ word: "", note: "" }, { word: "", note: "" }, { word: "", note: "" }];
    state.activeLineIndex = 0;
  }

  function updateLineGuideDOM() {
    const overlay = document.getElementById("lineGuideOverlay");
    if (!overlay) return;
    overlay.classList.toggle("hidden", !state.showLineGuide);
    overlay.classList.toggle("no-dim", !state.spotlightMask);

    const g = getGuideForLine(state.activeLineIndex);
    g.h = Math.max(6, Math.min(85, g.h));
    g.y = Math.max(0, Math.min(100 - g.h, g.y));
    g.w = Math.max(8, Math.min(100, g.w));
    g.x = Math.max(0, Math.min(100 - g.w, g.x));

    const { x, y, w, h } = g;
    const dimTop = overlay.querySelector(".guide-dim-top");
    const dimBottom = overlay.querySelector(".guide-dim-bottom");
    const dimLeft = overlay.querySelector(".guide-dim-left");
    const dimRight = overlay.querySelector(".guide-dim-right");
    const band = overlay.querySelector(".guide-band");
    const handle = overlay.querySelector(".guide-handle");

    if (dimTop) dimTop.style.height = `${y}%`;
    if (dimBottom) dimBottom.style.height = `${Math.max(0, 100 - y - h)}%`;
    if (dimLeft) {
      dimLeft.style.top = `${y}%`;
      dimLeft.style.height = `${h}%`;
      dimLeft.style.width = `${x}%`;
    }
    if (dimRight) {
      dimRight.style.top = `${y}%`;
      dimRight.style.height = `${h}%`;
      dimRight.style.width = `${Math.max(0, 100 - x - w)}%`;
    }
    if (band) {
      band.style.top = `${y}%`;
      band.style.left = `${x}%`;
      band.style.width = `${w}%`;
      band.style.height = `${h}%`;
    }
    if (handle) handle.textContent = `☰ บรรทัด ${state.activeLineIndex + 1}`;
  }

  function setActiveLine(idx, focusInput = false, caretPos = null) {
    const maxIdx = Math.max(0, state.editorLines.length - 1);
    state.activeLineIndex = Math.max(0, Math.min(maxIdx, idx));

    document.querySelectorAll(".trans-line-row").forEach((row) => {
      const rIdx = Number(row.dataset.lineIdx);
      row.classList.toggle("is-active", rIdx === state.activeLineIndex);
    });
    document.querySelectorAll(".reader-line-row").forEach((row) => {
      const rIdx = Number(row.dataset.lineIdx);
      row.classList.toggle("is-active", rIdx === state.activeLineIndex);
    });

    const badge = document.getElementById("activeLineStatusText");
    if (badge) {
      badge.textContent = `กำลังโฟกัส: บรรทัดที่ ${state.activeLineIndex + 1} / ${state.editorLines.length}`;
    }

    updateLineGuideDOM();

    if (focusInput) {
      const input = document.querySelector(`.trans-line-input[data-line-idx="${state.activeLineIndex}"]`);
      if (input) {
        input.focus();
        state.lastFocusedTextarea = input;
        if (caretPos !== null) {
          const lineLen = (state.editorLines[state.activeLineIndex] || "").length;
          const pos = Math.max(0, Math.min(lineLen, caretPos));
          setSelectionOffsetsInElement(input, pos, pos);
        }
      }
    }
  }

  function autoResizeLineTextarea(el) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(36, el.scrollHeight)}px`;
  }

  function renderImageViewerPane(imageUrl) {
    if (!imageUrl || !state.showImagePane) return "";
    const fileName = imageUrl.split("/").pop();
    const g = getGuideForLine(state.activeLineIndex);
    const h = Math.max(6, Math.min(85, g.h));
    const y = Math.max(0, Math.min(100 - h, g.y));
    const w = Math.max(8, Math.min(100, g.w));
    const x = Math.max(0, Math.min(100 - w, g.x));

    return `
      <div class="image-viewer-pane ${state.pinImageTop ? "is-pinned" : ""}" id="imageViewerPane">
        <div class="image-viewer-bar">
          <span><strong>ภาพใบลาน:</strong> <code>${esc(fileName)}</code> <span style="opacity:0.75;font-size:0.74rem;">(ลากขอบกรอบสีทอง 4 ด้านเพื่อยืด–หดให้พอดีตัวอักษร)</span></span>
          <div class="image-viewer-controls">
            <button type="button" class="viewer-btn ${state.showLineGuide ? "active" : ""}" id="btnToggleGuide" title="เปิด/ปิดเส้นนำบรรทัดบนภาพ">เส้นบรรทัด</button>
            <button type="button" class="viewer-btn ${state.spotlightMask ? "active" : ""}" id="btnToggleSpotlight" title="หรี่แสงนอกกรอบเพื่อโฟกัสเฉพาะบรรทัดนี้">โฟกัสมืดรอบนอก</button>
            <button type="button" class="viewer-btn" id="btnGuideUp" title="ขยับกรอบขึ้น">▲</button>
            <button type="button" class="viewer-btn" id="btnGuideDown" title="ขยับกรอบลง">▼</button>
            <button type="button" class="viewer-btn" id="btnGuideThin" title="หดความสูงกรอบ">หด−</button>
            <button type="button" class="viewer-btn" id="btnGuideThick" title="ยืดความสูงกรอบ">ยืด+</button>
            <button type="button" class="viewer-btn" id="btnGuideFullWidth" title="ขยายกรอบเต็มความกว้างใบลาน">เต็มแถว</button>
            <span style="opacity:0.4;">|</span>
            <button type="button" class="viewer-btn" id="btnImgZoomOut" title="ซูมออก">−</button>
            <input type="range" id="imgZoomSlider" class="zoom-range-slider" min="50" max="800" step="10" value="${state.imageZoom}" title="เลื่อนซูมภาพ 50% – 800%" />
            <span id="imgZoomLabel" style="min-width:44px;text-align:center;font-weight:700;">${state.imageZoom}%</span>
            <button type="button" class="viewer-btn" id="btnImgZoomIn" title="ซูมเข้า (สูงสุด 800%)">+</button>
            <button type="button" class="viewer-btn" data-zoom-preset="100" title="ขนาด 100%">100%</button>
            <button type="button" class="viewer-btn" data-zoom-preset="250" title="ขยาย 250%">250%</button>
            <button type="button" class="viewer-btn" data-zoom-preset="400" title="ขยาย 400%">400%</button>
            <button type="button" class="viewer-btn" data-zoom-preset="600" title="ขยาย 600%">600%</button>
            <button type="button" class="viewer-btn ${state.imageTall ? "active" : ""}" id="btnImgTall" title="ขยายความสูงกรอบภาพใบลาน">${state.imageTall ? "ย่อกรอบภาพ" : "⛶ ขยายสูง"}</button>
            <button type="button" class="viewer-btn" id="btnImgRotate" title="หมุนภาพ 90°">↻</button>
            <button type="button" class="viewer-btn ${state.pinImageTop ? "active" : ""}" id="btnImgPin" title="ตรึงภาพไว้ด้านบนขณะเลื่อนลงพิมพ์">${state.pinImageTop ? "ปักหมุดอยู่" : "ปักหมุด"}</button>
            <a class="viewer-btn" href="${esc(imageUrl)}" target="_blank" rel="noopener" title="เปิดภาพเต็มจอในแท็บใหม่">↗</a>
          </div>
        </div>
        <div class="image-viewport-wrap" id="imageViewportWrap">
          <div class="image-viewport ${state.imageTall ? "is-tall" : ""}" id="imageViewportEl">
            <img
              id="manuscriptImageEl"
              src="${esc(imageUrl)}"
              alt="${esc(fileName)}"
              class="${state.imageZoom > 100 ? "is-zoomed" : ""}"
              style="width:${state.imageZoom}%;transform:rotate(${state.imageRotate}deg);"
            />
          </div>
          <div class="line-guide-overlay ${state.showLineGuide ? "" : "hidden"} ${state.spotlightMask ? "" : "no-dim"}" id="lineGuideOverlay">
            <div class="guide-dim-top" style="height:${y}%;"></div>
            <div class="guide-dim-left" style="top:${y}%;height:${h}%;width:${x}%;"></div>
            <div class="guide-dim-right" style="top:${y}%;height:${h}%;width:${Math.max(0, 100 - x - w)}%;"></div>
            <div class="guide-band" id="guideBandEl" style="top:${y}%;left:${x}%;width:${w}%;height:${h}%;" title="ลากตรงกลางเพื่อย้ายตำแหน่ง หรือลากขอบ 4 ด้านเพื่อยืด–หดกรอบให้พอดีบรรทัด">
              <span class="guide-handle">☰ บรรทัด ${state.activeLineIndex + 1}</span>
              <div class="guide-resize guide-resize-n" data-resize="n" title="ลากขอบบนเพื่อยืด–หดความสูง"></div>
              <div class="guide-resize guide-resize-s" data-resize="s" title="ลากขอบล่างเพื่อยืด–หดความสูง"></div>
              <div class="guide-resize guide-resize-w" data-resize="w" title="ลากขอบซ้ายเพื่อยืด–หดความกว้าง"></div>
              <div class="guide-resize guide-resize-e" data-resize="e" title="ลากขอบขวาเพื่อยืด–หดความกว้าง"></div>
            </div>
            <div class="guide-dim-bottom" style="height:${Math.max(0, 100 - y - h)}%;"></div>
          </div>
        </div>
      </div>
    `;
  }

  function bindGuideDrag() {
    const band = document.getElementById("guideBandEl");
    const wrap = document.getElementById("imageViewportWrap");
    if (!band || !wrap) return;

    band.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const resizeDir = e.target.closest(".guide-resize")?.dataset.resize || "move";
      const wrapRect = wrap.getBoundingClientRect();
      const g = getGuideForLine(state.activeLineIndex);
      const startX = e.clientX;
      const startY = e.clientY;
      const init = { x: g.x, y: g.y, w: g.w, h: g.h };
      const minH = 6;
      const minW = 8;

      const onMove = (ev) => {
        const dx = ((ev.clientX - startX) / Math.max(1, wrapRect.width)) * 100;
        const dy = ((ev.clientY - startY) / Math.max(1, wrapRect.height)) * 100;

        if (resizeDir === "move") {
          g.x = Math.max(0, Math.min(100 - init.w, init.x + dx));
          g.y = Math.max(0, Math.min(100 - init.h, init.y + dy));
        } else if (resizeDir === "n") {
          const bottom = init.y + init.h;
          const nextY = Math.max(0, Math.min(bottom - minH, init.y + dy));
          g.y = nextY;
          g.h = bottom - nextY;
        } else if (resizeDir === "s") {
          g.h = Math.max(minH, Math.min(100 - init.y, init.h + dy));
        } else if (resizeDir === "w") {
          const right = init.x + init.w;
          const nextX = Math.max(0, Math.min(right - minW, init.x + dx));
          g.x = nextX;
          g.w = right - nextX;
        } else if (resizeDir === "e") {
          g.w = Math.max(minW, Math.min(100 - init.x, init.w + dx));
        }
        updateLineGuideDOM();
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  function applyImageZoomDOM() {
    state.imageZoom = Math.max(50, Math.min(800, Math.round(state.imageZoom)));
    const imgEl = document.getElementById("manuscriptImageEl");
    if (imgEl) {
      imgEl.style.width = `${state.imageZoom}%`;
      imgEl.style.transform = `rotate(${state.imageRotate}deg)`;
      imgEl.classList.toggle("is-zoomed", state.imageZoom > 100);
    }
    const zoomLabel = document.getElementById("imgZoomLabel");
    if (zoomLabel) zoomLabel.textContent = `${state.imageZoom}%`;
    const slider = document.getElementById("imgZoomSlider");
    if (slider) slider.value = String(state.imageZoom);
  }

  function updateModePillsUI() {
    document.querySelectorAll("#pageModePills .pill-btn[data-mode]").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === state.pageMode);
    });
  }

  async function renderTranscriptionPanel() {
    updateModePillsUI();
    const area = document.getElementById("transcriptionContentArea");

    if (state.isCreatingNewPage) {
      renderPageEditorForm(null);
      return;
    }

    const page = getActivePage();
    if (!page) {
      area.innerHTML = `<div class="empty-state">เลือกหน้าปริวรรตจากสารบัญด้านซ้าย${isStaff() ? " หรือกด <strong>+ เพิ่มหน้า</strong> เพื่อเริ่มปริวรรต" : ""}</div>`;
      return;
    }

    if (state.pageMode === "edit" && isStaff()) {
      renderPageEditorForm(page);
    } else if (state.pageMode === "revisions" && isStaff()) {
      await renderPageRevisions(page);
    } else {
      renderPageReader(page);
    }
  }

  function renderPageReader(page) {
    const pages = state.activeDoc.pages || [];
    const curIdx = pages.findIndex((p) => String(p.id) === String(page.id));
    const prevPage = curIdx > 0 ? pages[curIdx - 1] : null;
    const nextPage = curIdx >= 0 && curIdx < pages.length - 1 ? pages[curIdx + 1] : null;

    initLinesForPage(page);

    const fontOptions = (state.metadataOptions.fonts || [])
      .map((f) => `<option value="${esc(f.id)}" ${state.readerFont === f.id ? "selected" : ""}>${esc(f.label)}</option>`)
      .join("");

    const fontClass = `font-${state.readerFont}`;
    const hasImg = Boolean(page.image_url);
    const badgeEl = document.getElementById("viewerStatusBadge");
    if (badgeEl) {
      badgeEl.innerHTML = hasImg
        ? `ใบลานด้านบน / ปริวรรตด้านล่าง: <code>${esc(page.image_url)}</code>`
        : `Text-Only (ยังไม่ได้ผูกภาพในหน้านี้)`;
    }

    const hasText = state.editorLines.some((l) => l.trim() !== "");
    const linesHtml = hasText
      ? `<div class="reader-lines-wrap ${state.focusLineMode ? "focus-mode" : ""}" id="readerLinesWrap">
           ${state.editorLines
             .map(
               (line, i) => `
               <div class="reader-line-row ${i === state.activeLineIndex ? "is-active" : ""}" data-line-idx="${i}" title="คลิกเพื่อโฟกัสบรรทัดที่ ${i + 1}">
                 <span class="line-num-pill">บ.${i + 1}</span>
                 <div class="manuscript-text ${esc(fontClass)}" style="font-size:${state.readerFontSize}px;">${renderLineWithHighlights(line || " ", state.showHighlights ? (state.lineHighlights[i] || []) : [], state.activeSearchQuery)}</div>
               </div>
             `
             )
             .join("")}
         </div>`
      : `<div class="empty-state" style="padding:1.25rem;">ยังไม่มีข้อความปริวรรตในหน้านี้${isStaff() ? ` — กดแท็บ <strong>แก้ไข / บันทึกปริวรรต</strong> เพื่อเริ่มพิมพ์เทียบกับภาพใบลาน` : ""}</div>`;

    const readerBodyHtml = `
      <div>
        ${
          page.status === "needs_revision" && page.review_comment
            ? `<div class="alert alert-warning"><strong>ความเห็นผู้ตรวจทาน (ส่งกลับแก้ไข):</strong> ${esc(page.review_comment)}</div>`
            : ""
        }

        <div class="text-block">
          <div class="text-block-label">
            <span>ข้อความปริวรรต (${state.editorLines.length} บรรทัด) — คลิกแต่ละบรรทัดเพื่อเลื่อนโฟกัสบนใบลาน</span>
            <span id="activeLineStatusText">กำลังโฟกัส: บรรทัดที่ ${state.activeLineIndex + 1} / ${state.editorLines.length}</span>
          </div>
          ${linesHtml}
        </div>

        ${
          state.showNotes && (parseFootnotesFromPage(page).length > 0 || page.translation_notes)
            ? (() => {
                const fns = parseFootnotesFromPage(page);
                return `<div class="text-block text-block-notes">
                  <div class="text-block-label"><span>ฟุตโน้ต / เชิงอรรถ (${fns.length} รายการ)</span></div>
                  <ol class="reader-footnotes-list">
                    ${fns
                      .map((fn) => {
                        const w = fn.word ? `<strong>${esc(fn.word)}</strong>` : "";
                        const sep = fn.word && fn.note ? " — " : "";
                        return `<li>${w}${sep}${esc(fn.note)}</li>`;
                      })
                      .join("")}
                  </ol>
                </div>`;
              })()
            : ""
        }
      </div>
    `;

    document.getElementById("transcriptionContentArea").innerHTML = `
      <div class="reader-toolbar">
        <div class="toolbar-group">
          <strong>${esc(page.original_page_label)}</strong>
          ${statusBadge(page.status)}
        </div>
        <div class="toolbar-group">
          <label class="muted" for="readerFontSelect">ฟอนต์:</label>
          <select id="readerFontSelect" class="select-sm">${fontOptions}</select>
          <button class="btn btn-outline btn-sm" id="btnFontMinus" title="ลดขนาดตัวอักษร">A-</button>
          <span class="muted">${state.readerFontSize}px</span>
          <button class="btn btn-outline btn-sm" id="btnFontPlus" title="เพิ่มขนาดตัวอักษร">A+</button>
        </div>
        <div class="toolbar-group">
          ${hasImg ? `<label class="muted" style="cursor:pointer;"><input type="checkbox" id="chkShowImage" ${state.showImagePane ? "checked" : ""}/> ภาพใบลาน</label>` : ""}
          <label class="muted" style="cursor:pointer;"><input type="checkbox" id="chkShowHighlights" ${state.showHighlights ? "checked" : ""}/> ไฮไลท์</label>
          <label class="muted" style="cursor:pointer;"><input type="checkbox" id="chkFocusLineMode" ${state.focusLineMode ? "checked" : ""}/> โฟกัสเฉพาะบรรทัด</label>
          <label class="muted" style="cursor:pointer;"><input type="checkbox" id="chkNotes" ${state.showNotes ? "checked" : ""}/> เชิงอรรถ</label>
        </div>
      </div>

      ${
        hasImg && state.showImagePane
          ? `<div class="stacked-viewer-layout">${renderImageViewerPane(page.image_url)}${readerBodyHtml}</div>`
          : readerBodyHtml
      }

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:1rem;padding-top:0.8rem;border-top:1px solid var(--border);flex-wrap:wrap;gap:0.5rem;">
        <button class="btn btn-outline btn-sm" ${prevPage ? `data-select-page="${esc(prevPage.id)}"` : "disabled"}>← หน้าก่อนหน้า${prevPage ? ` (${esc(prevPage.original_page_label)})` : ""}</button>
        <div class="muted">${page.reviewed_by ? `ตรวจทานโดย ${esc(page.reviewed_by)} (${formatDate(page.reviewed_at)})` : "ยังไม่ได้ตรวจทาน"}</div>
        <button class="btn btn-outline btn-sm" ${nextPage ? `data-select-page="${esc(nextPage.id)}"` : "disabled"}>หน้าถัดไป${nextPage ? ` (${esc(nextPage.original_page_label)})` : ""} →</button>
      </div>
    `;

    bindGuideDrag();
  }

  function mergeLineIntoPrev(idx) {
    syncAllEditableLinesToState();
    if (state.editorLines.length <= 1) {
      toast("มีเพียง 1 บรรทัดแล้ว ไม่สามารถรวมเพิ่มได้", "info");
      return;
    }
    const targetIdx = idx <= 0 ? 1 : idx;
    const prevIdx = targetIdx - 1;
    const leftText = state.editorLines[prevIdx] || "";
    const rightText = state.editorLines[targetIdx] || "";
    const sep = leftText.length > 0 && rightText.length > 0 && !/\s$/.test(leftText) && !/^\s/.test(rightText) ? " " : "";
    const leftWithSep = leftText + sep;
    const mergedHl = mergeHighlightSpans(
      state.lineHighlights[prevIdx] || [],
      leftWithSep.length,
      state.lineHighlights[targetIdx] || [],
      rightText.length
    );
    state.editorLines[prevIdx] = leftWithSep + rightText;
    state.lineHighlights[prevIdx] = mergedHl;
    state.editorLines.splice(targetIdx, 1);
    state.lineHighlights.splice(targetIdx, 1);
    state.lineGuides.splice(targetIdx, 1);
    state.activeLineIndex = prevIdx;
    const font = document.getElementById("pe_font")?.value || "pali-thai-serif";
    renderEditorLineRows(font);
    setActiveLine(prevIdx, true, leftWithSep.length);
    toast(`รวมบรรทัดที่ ${targetIdx + 1} เข้ากับบรรทัดที่ ${prevIdx + 1} แล้ว`, "success");
  }

  function mergeAllEditorLines() {
    syncAllEditableLinesToState();
    if (state.editorLines.length <= 1) {
      toast("ข้อความอยู่ในบรรทัดเดียวแล้ว", "info");
      return;
    }
    let accText = state.editorLines[0] || "";
    let accHl = normalizeHighlightSpans(state.lineHighlights[0] || [], accText.length);
    for (let k = 1; k < state.editorLines.length; k++) {
      const nextText = state.editorLines[k] || "";
      if (!nextText) continue;
      const sep = accText.length > 0 && !/\s$/.test(accText) && !/^\s/.test(nextText) ? " " : "";
      const leftWithSep = accText + sep;
      accHl = mergeHighlightSpans(accHl, leftWithSep.length, state.lineHighlights[k] || [], nextText.length);
      accText = leftWithSep + nextText;
    }
    const firstGuide = getGuideForLine(0);
    state.editorLines = [accText];
    state.lineHighlights = [accHl];
    state.lineGuides = [firstGuide];
    state.activeLineIndex = 0;
    const font = document.getElementById("pe_font")?.value || "pali-thai-serif";
    renderEditorLineRows(font);
    setActiveLine(0, true, accText.length);
    toast("รวมทุกบรรทัดเป็นบรรทัดเดียวเรียบร้อยแล้ว", "success");
  }

  function applyEditorFontSizeDOM() {
    state.editorFontSize = Math.max(16, Math.min(36, state.editorFontSize));
    document.querySelectorAll("#singleTranscriptionBox .trans-line-input").forEach((el) => {
      el.style.fontSize = `${state.editorFontSize}px`;
    });
    const lbl = document.getElementById("editorFontSizeLabel");
    if (lbl) lbl.textContent = `${state.editorFontSize}px`;
  }

  function renderEditorLineRows(selectedFont) {
    const box = document.getElementById("singleTranscriptionBox");
    if (!box) return;
    box.classList.toggle("focus-mode", state.focusLineMode);
    box.classList.toggle("is-tall", state.editorBoxTall);

    box.innerHTML =
      state.editorLines
        .map(
          (text, idx) => `
          <div class="trans-line-row ${idx === state.activeLineIndex ? "is-active" : ""}" data-line-idx="${idx}">
            <span class="line-num-pill" data-focus-line="${idx}" title="คลิกเพื่อโฟกัสบรรทัดที่ ${idx + 1}">บ.${idx + 1}</span>
            <div
              contenteditable="true"
              role="textbox"
              aria-multiline="false"
              spellcheck="false"
              class="trans-line-input trans-line-editable font-${esc(selectedFont)}"
              style="font-size:${state.editorFontSize}px;"
              data-line-idx="${idx}"
              data-placeholder="${esc(idx === 0 ? "พิมพ์ข้อความปริวรรตที่นี่... (ลากคลุมคำเพื่อไฮไลท์ หรือกด Enter เพื่อแยกบรรทัด)" : `ข้อความบรรทัดที่ ${idx + 1}...`)}"
            >${renderLineWithHighlights(text, state.lineHighlights[idx] || [])}</div>
            <div class="trans-line-actions">
              <button type="button" class="line-act-btn line-merge-btn" data-merge-line-up="${idx}" title="รวมบรรทัดนี้เข้ากับบรรทัดด้านบน" ${idx === 0 ? "disabled" : ""}>⤴ รวม</button>
              <button type="button" class="line-act-btn" data-move-line="up" data-line-idx="${idx}" title="ย้ายบรรทัดขึ้น" ${idx === 0 ? "disabled" : ""}>▲</button>
              <button type="button" class="line-act-btn" data-move-line="down" data-line-idx="${idx}" title="ย้ายบรรทัดลง" ${idx === state.editorLines.length - 1 ? "disabled" : ""}>▼</button>
              <button type="button" class="line-act-btn danger" data-delete-line="${idx}" title="ลบบรรทัดนี้">×</button>
            </div>
          </div>
        `
        )
        .join("") +
      `<div class="line-editor-footer">
         <span>ลากคลุมข้อความแล้วกดสีด้านบนเพื่อ <strong>ไฮไลท์</strong> • <strong>Enter</strong> แยกบรรทัด • กด <strong>⤴ รวม</strong> หรือ <strong>Backspace</strong> ต้นบรรทัดเพื่อรวมบรรทัด</span>
         <span id="activeLineStatusText">กำลังโฟกัส: บรรทัดที่ ${state.activeLineIndex + 1} / ${state.editorLines.length}</span>
       </div>`;

    box.querySelectorAll(".trans-line-input").forEach((el) => {
      el.addEventListener("input", () => {
        const i = Number(el.dataset.lineIdx);
        const { text, highlights } = extractLineDataFromEditable(el);
        state.editorLines[i] = text;
        state.lineHighlights[i] = highlights;
      });
      el.addEventListener("paste", (e) => {
        e.preventDefault();
        const plain = (e.clipboardData || window.clipboardData).getData("text/plain").replace(/\r?\n/g, " ");
        if (document.queryCommandSupported && document.queryCommandSupported("insertText")) {
          document.execCommand("insertText", false, plain);
        } else {
          const i = Number(el.dataset.lineIdx);
          const off = getSelectionOffsetsInElement(el) || { start: (state.editorLines[i] || "").length, end: (state.editorLines[i] || "").length };
          const cur = extractLineDataFromEditable(el);
          const nextText = cur.text.slice(0, off.start) + plain + cur.text.slice(off.end);
          state.editorLines[i] = nextText;
          el.innerHTML = renderLineWithHighlights(nextText, cur.highlights);
          setSelectionOffsetsInElement(el, off.start + plain.length);
        }
      });
      el.addEventListener("focus", () => {
        const i = Number(el.dataset.lineIdx);
        state.lastFocusedTextarea = el;
        setActiveLine(i, false);
      });
      el.addEventListener("keydown", (e) => {
        const i = Number(el.dataset.lineIdx);
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const cur = extractLineDataFromEditable(el);
          const off = getSelectionOffsetsInElement(el) || { start: cur.text.length, end: cur.text.length };
          const pos = off.start;
          const before = cur.text.slice(0, pos);
          const after = cur.text.slice(off.end);
          const [hlLeft, hlRight] = splitHighlightSpans(cur.highlights, pos, cur.text.length);
          state.editorLines[i] = before;
          state.editorLines.splice(i + 1, 0, after);
          state.lineHighlights[i] = hlLeft;
          state.lineHighlights.splice(i + 1, 0, hlRight);
          const curGuide = getGuideForLine(i);
          state.lineGuides.splice(i + 1, 0, {
            x: curGuide.x,
            w: curGuide.w,
            y: Math.min(82, curGuide.y + Math.max(12, curGuide.h)),
            h: curGuide.h
          });
          state.activeLineIndex = i + 1;
          const font = document.getElementById("pe_font")?.value || selectedFont;
          renderEditorLineRows(font);
          setActiveLine(i + 1, true, 0);
        } else if (e.key === "Backspace" && i > 0) {
          const off = getSelectionOffsetsInElement(el);
          if (off && off.start === 0 && off.end === 0) {
            e.preventDefault();
            const cur = extractLineDataFromEditable(el);
            const prevText = state.editorLines[i - 1] || "";
            const prevLen = prevText.length;
            const mergedHl = mergeHighlightSpans(state.lineHighlights[i - 1] || [], prevLen, cur.highlights, cur.text.length);
            state.editorLines[i - 1] = prevText + cur.text;
            state.lineHighlights[i - 1] = mergedHl;
            state.editorLines.splice(i, 1);
            state.lineHighlights.splice(i, 1);
            state.lineGuides.splice(i, 1);
            state.activeLineIndex = i - 1;
            const font = document.getElementById("pe_font")?.value || selectedFont;
            renderEditorLineRows(font);
            setActiveLine(i - 1, true, prevLen);
          }
        } else if (e.key === "ArrowUp" && i > 0) {
          const off = getSelectionOffsetsInElement(el);
          if (off && off.start === 0 && off.end === 0) {
            e.preventDefault();
            setActiveLine(i - 1, true, (state.editorLines[i - 1] || "").length);
          }
        } else if (e.key === "ArrowDown" && i < state.editorLines.length - 1) {
          const off = getSelectionOffsetsInElement(el);
          const len = (state.editorLines[i] || "").length;
          if (off && off.start === len && off.end === len) {
            e.preventDefault();
            setActiveLine(i + 1, true, 0);
          }
        }
      });
    });

    const activeTa = box.querySelector(`.trans-line-input[data-line-idx="${state.activeLineIndex}"]`);
    if (activeTa) state.lastFocusedTextarea = activeTa;
  }

  function renderPageEditorForm(page, preserveLines = false) {
    const isNew = !page;
    const activePages = state.activeDoc.pages || [];
    const defaultOrder = isNew ? activePages.length + 1 : page.page_order;
    const selectedFont = isNew ? "pali-thai-serif" : (page.font_family_hint || "sarabun-standard");
    const currentImageUrl = isNew ? "" : (page.image_url || "");
    const availableImages = getImageFilesForDoc(state.activeDoc);

    if (!preserveLines) {
      initLinesForPage(page);
    }

    const fontOptions = (state.metadataOptions.fonts || [])
      .map((f) => `<option value="${esc(f.id)}" ${selectedFont === f.id ? "selected" : ""}>${esc(f.label)}</option>`)
      .join("");

    const imageOptions =
      `<option value="">-- ไม่ผูกภาพต้นฉบับ --</option>` +
      availableImages
        .map((fp) => `<option value="${esc(fp)}" ${currentImageUrl === fp ? "selected" : ""}>${esc(fp)}</option>`)
        .join("") +
      (currentImageUrl && !availableImages.includes(currentImageUrl)
        ? `<option value="${esc(currentImageUrl)}" selected>${esc(currentImageUrl)}</option>`
        : "");

    const paletteHtml = SPECIAL_CHARS.map(
      (item) => `<button type="button" class="char-btn" data-insert-char="${esc(item.ch)}" title="${esc(item.title)}">${esc(item.ch)}</button>`
    ).join("");

    const badgeEl = document.getElementById("viewerStatusBadge");
    if (badgeEl) {
      badgeEl.innerHTML = currentImageUrl
        ? `ใบลานด้านบน / ปริวรรตด้านล่าง: <code>${esc(currentImageUrl)}</code>`
        : `เลือกภาพด้านล่างเพื่อแสดงภาพใบลานด้านบน`;
    }

    const editorHtml = `
      <div>
        <form id="pageEditorForm">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;flex-wrap:wrap;gap:0.5rem;">
            <h3 style="margin:0;">${isNew ? "เพิ่มหน้าปริวรรตใหม่" : `ปริวรรตหน้า: ${esc(page.original_page_label)}`}</h3>
            <div style="display:flex;gap:0.65rem;align-items:center;flex-wrap:wrap;">
              ${currentImageUrl ? `<label class="muted" style="cursor:pointer;"><input type="checkbox" id="chkShowImage" ${state.showImagePane ? "checked" : ""}/> แสดงภาพใบลาน</label>` : ""}
              ${!isNew ? statusBadge(page.status) : `<span class="status-pill status-in_progress">หน้าใหม่</span>`}
            </div>
          </div>

          ${
            !isNew && page.review_comment
              ? `<div class="alert alert-warning"><strong>ความเห็นผู้ตรวจทานล่าสุด:</strong> ${esc(page.review_comment)}</div>`
              : ""
          }

          <div class="form-grid-4">
            <div class="form-group">
              <label for="pe_label">เลขหน้า / ป้ายกำกับ (Number) <span class="req">*</span></label>
              <input type="text" id="pe_label" required placeholder="เช่น JK-01" value="${esc(isNew ? `หน้าต้น ${defaultOrder}` : page.original_page_label)}" />
            </div>
            <div class="form-group">
              <label for="pe_image_url">เลือกภาพจากโฟลเดอร์ ms/</label>
              <select id="pe_image_url">${imageOptions}</select>
            </div>
            <div class="form-group">
              <label for="pe_order">ลำดับหน้า (Order)</label>
              <input type="number" step="0.1" id="pe_order" min="0.1" value="${defaultOrder}" />
            </div>
            <div class="form-group">
              <label for="pe_font">ฟอนต์ปริวรรต</label>
              <select id="pe_font">${fontOptions}</select>
            </div>
          </div>

          <div class="form-grid-3" style="margin-bottom:0.5rem;">
            <div class="form-group">
              <label for="pe_image_url_custom">หรือใส่ URL ภาพภายนอก (ImageUrl)</label>
              <input type="text" id="pe_image_url_custom" placeholder="https://scripture.dhammakaya.network/..." value="${esc(currentImageUrl && /^https?:\/\//i.test(currentImageUrl) ? currentImageUrl : "")}" />
            </div>
            <div class="form-group">
              <label for="pe_section">ผูก / ส่วน (Section)</label>
              <input type="text" id="pe_section" placeholder="เช่น ผูกที่ 1 หน้าต้น (ไม่บังคับ)" value="${esc(!isNew && page.scripture_page ? (page.scripture_page.Section || "") : "")}" />
            </div>
            <div class="form-group">
              <label for="pe_caption">คำอธิบายภาพ (Caption)</label>
              <input type="text" id="pe_caption" placeholder="(ไม่บังคับ)" value="${esc(!isNew && page.scripture_page ? (page.scripture_page.Caption || "") : "")}" />
            </div>
          </div>

          <div class="char-palette">
            <span class="char-palette-label">แทรกอักขระพิเศษ:</span>
            ${paletteHtml}
          </div>

          <div class="highlight-toolbar" id="highlightToolbar">
            <span class="highlight-toolbar-label">🖍️ ไฮไลท์ข้อความ (เหมือน Word):</span>
            ${HIGHLIGHT_COLORS.map(
              (c) => `
              <button type="button" class="hl-swatch-btn hl-swatch-${esc(c.id)}" data-hl-color="${esc(c.id)}" title="ไฮไลท์ข้อความที่ลากคลุมด้วยสี${esc(c.label)}">
                <span class="hl-dot" style="background:${esc(c.hex)};"></span>${esc(c.label)}
              </button>`
            ).join("")}
            <button type="button" class="hl-swatch-btn hl-swatch-clear" data-hl-color="clear" title="ล้างสีไฮไลท์เฉพาะข้อความที่ลากคลุม">ล้างสีที่เลือก</button>
            <button type="button" class="hl-swatch-btn hl-swatch-clear" data-hl-clear-line="1" title="ล้างไฮไลท์ทั้งหมดในบรรทัดที่กำลังโฟกัส">ล้างทั้งบรรทัด</button>
            <span class="muted" style="font-size:0.76rem;">(ลากคลุมคำแล้วคลิกสี)</span>
          </div>

          <div class="transcription-box-header">
            <label style="font-weight:700;">ช่องปริวรรต (แยก / รวมบรรทัดได้ &amp; โฟกัสทีละบรรทัด) <span class="req">*</span></label>
            <div class="line-tools-bar">
              <button type="button" class="btn btn-outline btn-sm" id="btnSplitAtCursor" title="แยกข้อความที่ตำแหน่งเคอร์เซอร์เป็นบรรทัดใหม่">↵ แยกบรรทัด</button>
              <button type="button" class="btn btn-outline btn-sm" id="btnMergeLineWithPrev" title="รวมบรรทัดที่กำลังเลือกเข้ากับบรรทัดด้านบน (หรือบรรทัดถัดไปหากอยู่บรรทัดที่ 1)">⤴ รวมบรรทัด</button>
              <button type="button" class="btn btn-outline btn-sm" id="btnMergeAllLines" title="รวมทุกบรรทัดในหน้านี้ให้เป็นบรรทัดเดียว">⇕ รวมทุกบรรทัด</button>
              <button type="button" class="btn btn-outline btn-sm" id="btnAddNewLine">+ เพิ่มบรรทัด</button>
              <span class="toolbar-sep">|</span>
              <button type="button" class="btn btn-outline btn-sm" id="btnEditorFontMinus" title="ลดขนาดตัวอักษรในช่องปริวรรต">ก-</button>
              <span class="muted" id="editorFontSizeLabel" style="font-size:0.8rem;min-width:34px;text-align:center;">${state.editorFontSize}px</span>
              <button type="button" class="btn btn-outline btn-sm" id="btnEditorFontPlus" title="เพิ่มขนาดตัวอักษรในช่องปริวรรต">ก+</button>
              <button type="button" class="btn btn-outline btn-sm ${state.editorBoxTall ? "active" : ""}" id="btnToggleEditorTall" title="สลับความสูงช่องปริวรรตให้ใหญ่ขึ้น">${state.editorBoxTall ? "↕ ย่อช่องปริวรรต" : "↕ ขยายช่องใหญ่"}</button>
              <label class="muted" style="cursor:pointer;display:inline-flex;align-items:center;gap:0.25rem;">
                <input type="checkbox" id="chkFocusLineMode" ${state.focusLineMode ? "checked" : ""}/> โฟกัสเฉพาะบรรทัด
              </label>
            </div>
          </div>

          <div class="single-transcription-box ${state.focusLineMode ? "focus-mode" : ""} ${state.editorBoxTall ? "is-tall" : ""}" id="singleTranscriptionBox"></div>

          <div class="footnotes-editor-panel" id="footnotesEditorPanel">
            <div class="footnotes-panel-header">
              <div>
                <strong>ฟุตโน้ต / เชิงอรรถ (Footnotes)</strong>
                <span class="muted" id="footnotesCountBadge" style="margin-left:0.4rem;font-size:0.8rem;"></span>
              </div>
              <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
                <button type="button" class="btn btn-outline btn-sm" id="btnAddFootnote1">+ เพิ่ม 1 คำ</button>
                <button type="button" class="btn btn-outline btn-sm" id="btnAddFootnote5">+ เพิ่ม 5 ช่อง</button>
                <button type="button" class="btn btn-outline btn-sm" id="btnAddFootnote10">+ เพิ่ม 10 ช่อง</button>
              </div>
            </div>
            <div class="muted" style="font-size:0.78rem;margin-bottom:0.45rem;">
              กรอกคำศัพท์และคำอธิบายได้ไม่จำกัด (รองรับ 10+ คำ) • กดปุ่มเลขยก (<code>¹</code>, <code>²</code>...) ด้านขวาเพื่อแทรกเลขเชิงอรรถลงในคำปริวรรตทันที
            </div>
            <div id="footnotesEditorList" class="footnotes-editor-list"></div>
          </div>

          <div class="form-footer" style="justify-content:space-between;flex-wrap:wrap;margin-top:0.85rem;">
            <div>
              ${
                !isNew
                  ? `<button type="button" class="btn btn-danger-outline btn-sm" id="btnDeletePage">ลบหน้านี้</button>`
                  : `<button type="button" class="btn btn-ghost btn-sm" id="btnCancelNewPage">ยกเลิก</button>`
              }
            </div>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
              <button type="submit" class="btn btn-outline" data-submit-intent="save">บันทึกข้อความ</button>
              <button type="submit" class="btn btn-primary" data-submit-intent="submit_review">บันทึก &amp; ส่งตรวจทาน</button>
            </div>
          </div>
        </form>

        ${
          !isNew && isReviewerOrAdmin()
            ? `<div class="reviewer-box">
                 <h4 style="margin:0 0 0.5rem;">แผงตรวจทานและอนุมัติ (Reviewer / Admin)</h4>
                 <div class="form-group">
                   <label for="rev_comment">ความเห็นผู้ตรวจทาน (บังคับระบุหากส่งกลับแก้ไข)</label>
                   <textarea id="rev_comment" rows="2" placeholder="ระบุจุดที่ต้องแก้ไขหรือคำยืนยันความถูกต้อง...">${esc(page.review_comment || "")}</textarea>
                 </div>
                 <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                   <button type="button" class="btn btn-success btn-sm" data-review-action="approved">✓ อนุมัติหน้าปริวรรต (Approve)</button>
                   <button type="button" class="btn btn-amber btn-sm" data-review-action="needs_revision">↩ ส่งกลับแก้ไข (Request Revision)</button>
                 </div>
               </div>`
            : ""
        }
      </div>
    `;

    document.getElementById("transcriptionContentArea").innerHTML =
      currentImageUrl && state.showImagePane
        ? `<div class="stacked-viewer-layout">${renderImageViewerPane(currentImageUrl)}${editorHtml}</div>`
        : editorHtml;

    renderEditorLineRows(selectedFont);
    renderFootnotesEditorRows();
    bindGuideDrag();
  }

  // --- Export Microsoft Word (.doc) & Print Booklet Engine ---
  const HL_HEX_MAP = {
    yellow: "#fff176",
    green: "#b9f6ca",
    blue: "#b3e5fc",
    pink: "#f8bbd0",
    orange: "#ffcc80"
  };

  function renderExportLineHtml(text, spans, includeHighlights) {
    const str = String(text ?? "");
    if (!includeHighlights) return esc(str);
    const clean = normalizeHighlightSpans(spans, str.length);
    if (!clean.length) return esc(str);
    let html = "";
    let cursor = 0;
    for (const s of clean) {
      if (s.start > cursor) html += esc(str.slice(cursor, s.start));
      const bg = HL_HEX_MAP[s.color] || "#fff176";
      html += `<span style="background-color:${bg};mso-highlight:${s.color};padding:0 2px;">${esc(str.slice(s.start, s.end))}</span>`;
      cursor = s.end;
    }
    if (cursor < str.length) html += esc(str.slice(cursor));
    return html;
  }

  function resolveAbsoluteUrl(rawUrl) {
    if (!rawUrl) return "";
    try {
      return new URL(rawUrl, window.location.href).href;
    } catch (_) {
      return rawUrl;
    }
  }

  async function imageUrlToDataUri(rawUrl, maxWidth = 1400) {
    const absUrl = resolveAbsoluteUrl(rawUrl);
    if (!absUrl) return "";
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", 0.88));
        } catch (_) {
          resolve(absUrl);
        }
      };
      img.onerror = () => resolve(absUrl);
      img.src = absUrl;
    });
  }

  function updateExportRangeUI() {
    const scope = document.getElementById("exp_scope")?.value || "all";
    const row = document.getElementById("expRangeRow");
    if (row) row.classList.toggle("hidden", scope !== "range");

    const fromEl = document.getElementById("exp_page_from");
    const toEl = document.getElementById("exp_page_to");
    const summaryEl = document.getElementById("expRangeSummary");
    if (!fromEl || !toEl || !summaryEl) return;

    const total = (state.activeDoc?.pages || []).length;
    if (!total) {
      summaryEl.textContent = "เอกสารนี้ยังไม่มีหน้าปริวรรต";
      return;
    }
    const f = Number(fromEl.value) || 1;
    const t = Number(toEl.value) || total;
    const lo = Math.min(f, t);
    const hi = Math.max(f, t);
    const count = hi - lo + 1;
    summaryEl.textContent = `จะส่งออกทั้งหมด ${count} หน้า (ตั้งแต่หน้าลำดับที่ ${lo} ถึง ${hi} จากทั้งหมด ${total} หน้า)`;
  }

  function openExportModal() {
    if (!state.activeDoc) return;
    const pages = state.activeDoc.pages || [];
    const fromEl = document.getElementById("exp_page_from");
    const toEl = document.getElementById("exp_page_to");
    if (fromEl && toEl) {
      const optionsHtml = pages
        .map((p, idx) => `<option value="${idx + 1}">หน้า ${idx + 1} — ${esc(p.original_page_label)}</option>`)
        .join("");
      fromEl.innerHTML = optionsHtml || `<option value="1">ไม่มีหน้า</option>`;
      toEl.innerHTML = optionsHtml || `<option value="1">ไม่มีหน้า</option>`;
      if (pages.length) {
        const curIdx = pages.findIndex((p) => String(p.id) === String(state.activePageId));
        fromEl.value = String(curIdx >= 0 ? curIdx + 1 : 1);
        toEl.value = String(pages.length);
      }
    }
    updateExportRangeUI();
    const prog = document.getElementById("exportProgressText");
    if (prog) {
      prog.textContent = "";
      prog.classList.add("hidden");
    }
    document.getElementById("exportModal")?.classList.remove("hidden");
  }

  function closeExportModal() {
    document.getElementById("exportModal")?.classList.add("hidden");
  }

  async function preparePagesForExport(opts, embedBase64, onProgress) {
    const doc = state.activeDoc;
    if (!doc) return [];
    const scope = opts.scope || "all";
    const active = getActivePage();
    const withCurrentUnsaved = (p) => {
      if (state.pageMode === "edit" && active && String(p.id) === String(active.id)) {
        syncAllEditableLinesToState();
        syncFootnotesFromDOM();
        return {
          ...p,
          normalized_text: state.editorLines.join("\n"),
          line_highlights: state.lineHighlights,
          footnotes: state.editorFootnotes
        };
      }
      return p;
    };

    let pages = [];
    const allPages = [...(doc.pages || [])];
    if (scope === "current") {
      if (active) pages = [withCurrentUnsaved(active)];
    } else if (scope === "range") {
      const lo = Math.max(1, Math.min(opts.pageFrom || 1, opts.pageTo || allPages.length));
      const hi = Math.min(allPages.length, Math.max(opts.pageFrom || 1, opts.pageTo || allPages.length));
      pages = allPages.slice(lo - 1, hi).map(withCurrentUnsaved);
    } else {
      pages = allPages.map(withCurrentUnsaved);
    }

    const prepared = [];
    for (let idx = 0; idx < pages.length; idx++) {
      let p = pages[idx];
      if (onProgress) onProgress(`กำลังเตรียมหน้า ${idx + 1} / ${pages.length} (${p.original_page_label})...`);
      if (p.contents_loaded === false) {
        try {
          const res = await api.request("GET", `/pages/${p.id}`);
          if (res && res.data) p = res.data;
        } catch (_) {}
      }
      let imgSrc = "";
      if (p.image_url) {
        imgSrc = embedBase64 ? await imageUrlToDataUri(p.image_url) : resolveAbsoluteUrl(p.image_url);
      }
      prepared.push({ page: p, imgSrc });
    }
    return prepared;
  }

  function buildBookletDocumentHtml(doc, preparedPages, opts, forWord = false) {
    const isLandscape = opts.orientation === "landscape";
    const pageSizeCss = isLandscape ? "29.7cm 21cm" : "21cm 29.7cm";
    const pageMarginCss = isLandscape ? "1.4cm 1.8cm 1.4cm 2.4cm" : "2.0cm 2.0cm 2.0cm 3.0cm";
    const imgWidthPx = isLandscape ? 920 : 600;
    const nowStr = new Date().toLocaleDateString("th-TH", { year: "numeric", month: "long", day: "numeric" });

    const coverHtml = opts.includeCover
      ? `
        <div class="cover-page ${preparedPages.length ? "page-break-after" : ""}">
          <div class="cover-kicker">เอกสารปริวรรตต้นฉบับตัวเขียน (DMR Manuscript Archive)</div>
          <div class="cover-code">${esc(doc.document_code || "")}</div>
          <h1 class="cover-title">${esc(doc.title || "")}</h1>
          ${doc.subtitle ? `<div class="cover-subtitle">${esc(doc.subtitle)}</div>` : ""}
          <table class="meta-table">
            <tr><td class="meta-k">ประเภทเอกสาร</td><td>${esc(doc.document_type || "-")}</td><td class="meta-k">อักษรที่ใช้</td><td>${esc(doc.script_type || "-")}</td></tr>
            <tr><td class="meta-k">ภาษา</td><td>${esc(doc.language || "-")}</td><td class="meta-k">ยุคสมัย / ปีที่จาร</td><td>${esc(doc.era_or_year || "-")}</td></tr>
            <tr><td class="meta-k">แหล่งที่มา</td><td>${esc(doc.provenance || "-")}</td><td class="meta-k">หมวดหมู่</td><td>${esc(doc.category || "-")}</td></tr>
            <tr><td class="meta-k">สภาพความสมบูรณ์</td><td colspan="3">${esc(doc.physical_condition || "-")}</td></tr>
            <tr><td class="meta-k">จำนวนหน้าที่ส่งออก</td><td>${preparedPages.length} หน้า</td><td class="meta-k">วันที่จัดพิมพ์</td><td>${esc(nowStr)}</td></tr>
          </table>
          ${doc.abstract ? `<div class="cover-abstract"><strong>บทคัดย่อ:</strong><br/>${esc(doc.abstract)}</div>` : ""}
          ${doc.notes ? `<div class="cover-notes"><strong>หมายเหตุ:</strong> ${esc(doc.notes)}</div>` : ""}
        </div>
      `
      : "";

    const pagesHtml = preparedPages
      .map(({ page, imgSrc }, idx) => {
        const lines = (page.normalized_text || page.diplomatic_text || "").split(/\r?\n/);
        const hls = Array.isArray(page.line_highlights) ? page.line_highlights : [];
        const footnotes = parseFootnotesFromPage(page);
        const breakClass = opts.pageBreak && idx < preparedPages.length - 1 ? "page-break-after" : "";

        // 1. บรรทัด/ส่วนที่ 1: ภาพต้นฉบับ
        const blockImage = imgSrc
          ? `
            <div class="sec-block sec-image">
              <div class="sec-label">1. ภาพต้นฉบับ (${esc(page.original_page_label)})</div>
              <div class="img-frame">
                <img src="${imgSrc}" width="${imgWidthPx}" style="width:100%;max-width:${imgWidthPx}px;height:auto;display:block;margin:0 auto;border:1px solid #cbd5e1;" alt="${esc(page.original_page_label)}" />
              </div>
            </div>
          `
          : "";

        // 2. บรรทัด/ส่วนที่ 2: คำที่ปริวรรตแล้ว
        const hasText = lines.some((l) => l.trim() !== "");
        const linesMarkup = hasText
          ? lines
              .map((line, li) => {
                const body = renderExportLineHtml(line || " ", hls[li] || [], opts.includeHighlights);
                return opts.showLineNumbers
                  ? `<p class="trans-p"><span class="ln-tag">[บ.${li + 1}]</span> ${body}</p>`
                  : `<p class="trans-p">${body}</p>`;
              })
              .join("")
          : `<p class="trans-p" style="color:#64748b;font-style:italic;">(ยังไม่มีข้อความปริวรรตในหน้านี้)</p>`;

        const blockText = `
          <div class="sec-block sec-transcription">
            <div class="sec-label">2. คำที่ปริวรรตแล้ว</div>
            <div class="trans-body">${linesMarkup}</div>
          </div>
        `;

        // 3. บรรทัด/ส่วนที่ 3: ฟุตโน้ต
        const blockFootnotes = footnotes.length
          ? `
            <div class="sec-block sec-footnotes">
              <div class="fn-divider"></div>
              <div class="sec-label">3. ฟุตโน้ต / เชิงอรรถ (${footnotes.length} รายการ)</div>
              <ol class="fn-list">
                ${footnotes
                  .map((fn) => {
                    const w = fn.word ? `<strong>${esc(fn.word)}</strong>` : "";
                    const sep = fn.word && fn.note ? " — " : "";
                    return `<li>${w}${sep}${esc(fn.note)}</li>`;
                  })
                  .join("")}
              </ol>
            </div>
          `
          : `
            <div class="sec-block sec-footnotes">
              <div class="fn-divider"></div>
              <div class="sec-label">3. ฟุตโน้ต / เชิงอรรถ</div>
              <p class="fn-empty">— ไม่มีเชิงอรรถเพิ่มเติมในหน้านี้ —</p>
            </div>
          `;

        return `
          <section class="booklet-page ${breakClass}">
            <div class="page-running-header">
              <span><strong>${esc(doc.document_code || "")}</strong> — ${esc(doc.title || "")}</span>
              <span>หน้า ${idx + 1} / ${preparedPages.length} (${esc(page.original_page_label)})</span>
            </div>
            ${blockImage}
            ${blockText}
            ${blockFootnotes}
          </section>
        `;
      })
      .join("");

    const printToolbar = forWord
      ? ""
      : `
        <div class="no-print print-topbar">
          <div><strong>โหมดจัดหน้าพิมพ์ / เข้าเล่ม:</strong> ${esc(doc.document_code)} — ${esc(doc.title)} (${preparedPages.length} หน้า • A4 ${isLandscape ? "แนวนอน" : "แนวตั้ง"})</div>
          <div style="display:flex;gap:8px;">
            <button onclick="window.print()" style="background:#7a1f1f;color:#fff;border:none;padding:7px 14px;border-radius:6px;cursor:pointer;font-family:inherit;font-weight:700;">🖨️ สั่งพิมพ์ / บันทึกเป็น PDF</button>
            <button onclick="window.close()" style="background:#fff;color:#1e293b;border:1px solid #cbd5e1;padding:7px 12px;border-radius:6px;cursor:pointer;font-family:inherit;">ปิดหน้าต่าง</button>
          </div>
        </div>
      `;

    const wordAttrs = forWord
      ? `xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"`
      : "";

    const wordXml = forWord
      ? `<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->`
      : "";

    return `<!DOCTYPE html>
<html lang="th" ${wordAttrs}>
<head>
  <meta charset="UTF-8" />
  <title>${esc(doc.document_code || "DMR")} — ${esc(doc.title || "เอกสารปริวรรต")}</title>
  ${wordXml}
  <style>
    @page {
      size: ${pageSizeCss};
      margin: ${pageMarginCss};
    }
    @page Section1 {
      size: ${pageSizeCss};
      margin: ${pageMarginCss};
      mso-page-orientation: ${isLandscape ? "landscape" : "portrait"};
    }
    div.Section1 { page: Section1; }
    body {
      font-family: "TH Sarabun New", "Sarabun", "Cordia New", sans-serif;
      font-size: 16pt;
      line-height: 1.5;
      color: #111827;
      background: ${forWord ? "#ffffff" : "#e5e7eb"};
      margin: 0;
      padding: ${forWord ? "0" : "60px 16px 32px"};
    }
    .print-topbar {
      position: fixed;
      top: 0; left: 0; right: 0;
      background: #1f1917;
      color: #f8fafc;
      padding: 10px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 14px;
      z-index: 99;
      box-shadow: 0 2px 10px rgba(0,0,0,0.25);
    }
    .sheet-wrapper {
      max-width: ${isLandscape ? "29.7cm" : "21cm"};
      margin: 0 auto;
    }
    .cover-page, .booklet-page {
      background: #ffffff;
      ${forWord ? "" : `padding: ${pageMarginCss}; margin-bottom: 20px; box-shadow: 0 4px 18px rgba(0,0,0,0.12);`}
    }
    .page-break-after {
      page-break-after: always;
      break-after: page;
    }
    .cover-kicker { font-size: 14pt; color: #7a1f1f; font-weight: bold; text-align: center; margin-bottom: 8pt; }
    .cover-code { font-size: 15pt; color: #374151; text-align: center; font-weight: bold; }
    .cover-title { font-size: 24pt; text-align: center; margin: 10pt 0 6pt; color: #111827; }
    .cover-subtitle { font-size: 17pt; text-align: center; color: #4b5563; margin-bottom: 16pt; }
    .meta-table { width: 100%; border-collapse: collapse; margin: 12pt 0; font-size: 14.5pt; }
    .meta-table td { border: 1px solid #9ca3af; padding: 5pt 8pt; vertical-align: top; }
    .meta-table td.meta-k { background: #f3f4f6; font-weight: bold; width: 18%; }
    .cover-abstract, .cover-notes { margin-top: 10pt; font-size: 15pt; text-align: justify; }
    .page-running-header {
      display: flex;
      justify-content: space-between;
      border-bottom: 1.5pt solid #7a1f1f;
      padding-bottom: 4pt;
      margin-bottom: 10pt;
      font-size: 13pt;
      color: #4b5563;
    }
    .sec-block { margin-bottom: 12pt; }
    .sec-label { font-size: 13.5pt; font-weight: bold; color: #7a1f1f; margin-bottom: 4pt; }
    .img-frame { text-align: center; margin: 4pt 0 8pt; }
    .trans-body { font-size: 16pt; line-height: 1.55; }
    .trans-p { margin: 0 0 4pt; }
    .ln-tag { font-size: 12pt; color: #6b7280; margin-right: 4pt; }
    .fn-divider { border-top: 1pt solid #6b7280; width: 35%; margin: 10pt 0 6pt; }
    .fn-list { margin: 2pt 0 0 18pt; padding: 0; font-size: 14pt; line-height: 1.45; }
    .fn-list li { margin-bottom: 3pt; }
    .fn-empty { margin: 0; font-size: 13pt; color: #9ca3af; }
    @media print {
      body { background: #ffffff; padding: 0; }
      .no-print { display: none !important; }
      .sheet-wrapper { max-width: none; }
      .cover-page, .booklet-page { padding: 0; margin: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  ${printToolbar}
  <div class="Section1 sheet-wrapper">
    ${coverHtml}
    ${pagesHtml}
  </div>
</body>
</html>`;
  }

  function readExportOptions() {
    return {
      scope: document.getElementById("exp_scope")?.value || "all",
      pageFrom: Number(document.getElementById("exp_page_from")?.value) || 1,
      pageTo: Number(document.getElementById("exp_page_to")?.value) || 9999,
      orientation: document.getElementById("exp_orientation")?.value || "portrait",
      includeCover: Boolean(document.getElementById("exp_include_cover")?.checked),
      pageBreak: Boolean(document.getElementById("exp_page_break")?.checked),
      includeHighlights: Boolean(document.getElementById("exp_include_highlights")?.checked),
      showLineNumbers: Boolean(document.getElementById("exp_show_line_numbers")?.checked)
    };
  }

  async function runExportWord() {
    const doc = state.activeDoc;
    if (!doc) return;
    const opts = readExportOptions();
    const prog = document.getElementById("exportProgressText");
    const btn = document.getElementById("btnRunExportWord");
    if (btn) btn.disabled = true;
    if (prog) {
      prog.classList.remove("hidden");
      prog.textContent = "กำลังจัดเตรียมภาพต้นฉบับและข้อความสำหรับ Microsoft Word...";
    }
    try {
      const prepared = await preparePagesForExport(opts, true, (msg) => {
        if (prog) prog.textContent = msg;
      });
      if (!prepared.length) {
        toast("เอกสารนี้ยังไม่มีหน้าปริวรรตสำหรับส่งออก", "error");
        return;
      }
      const html = buildBookletDocumentHtml(doc, prepared, opts, true);
      const blob = new Blob(["\uFEFF" + html], { type: "application/msword;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeCode = (doc.document_code || `DMR-${doc.id}`).replace(/[^A-Za-z0-9ก-๙_\-]/g, "_");
      const rangeSuffix =
        opts.scope === "range"
          ? `-p${Math.min(opts.pageFrom, opts.pageTo)}-${Math.max(opts.pageFrom, opts.pageTo)}`
          : "";
      a.href = url;
      a.download = `${safeCode}${rangeSuffix}-transcription.doc`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`ดาวน์โหลดไฟล์ Word (${a.download}) พร้อมฝังภาพและฟุตโน้ตเรียบร้อยแล้ว`, "success");
      closeExportModal();
    } catch (err) {
      toast(`ส่งออก Word ไม่สำเร็จ: ${err.message}`, "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function runPrintBooklet() {
    const doc = state.activeDoc;
    if (!doc) return;
    const opts = readExportOptions();
    const prog = document.getElementById("exportProgressText");
    const btn = document.getElementById("btnRunPrintBooklet");
    if (btn) btn.disabled = true;
    if (prog) {
      prog.classList.remove("hidden");
      prog.textContent = "กำลังสร้างหน้าจัดพิมพ์สำหรับเข้าเล่ม...";
    }
    try {
      const prepared = await preparePagesForExport(opts, false, (msg) => {
        if (prog) prog.textContent = msg;
      });
      if (!prepared.length) {
        toast("เอกสารนี้ยังไม่มีหน้าปริวรรตสำหรับจัดพิมพ์", "error");
        return;
      }
      const html = buildBookletDocumentHtml(doc, prepared, opts, false);
      const win = window.open("", "_blank");
      if (!win) {
        toast("เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาต Pop-up สำหรับเว็บนี้แล้วลองใหม่", "error");
        return;
      }
      win.document.open();
      win.document.write(html);
      win.document.close();
      closeExportModal();
    } catch (err) {
      toast(`เปิดหน้าจัดพิมพ์ไม่สำเร็จ: ${err.message}`, "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function renderPageRevisions(page) {
    const area = document.getElementById("transcriptionContentArea");
    area.innerHTML = `<div class="muted">กำลังโหลดประวัติเวอร์ชัน...</div>`;
    try {
      const res = await api.request("GET", `/pages/${page.id}/revisions`);
      const revs = (res.data || []).slice().reverse();
      area.innerHTML = `
        <h3 style="margin-top:0;">ประวัติเวอร์ชันข้อความ: ${esc(page.original_page_label)} (${revs.length} เวอร์ชัน)</h3>
        ${revs
          .map(
            (r) => `
            <div class="rev-card">
              <div style="display:flex;justify-content:space-between;margin-bottom:0.4rem;">
                <strong>เวอร์ชัน ${r.version}</strong>
                <span class="muted">โดย ${esc(r.changed_by)} • ${formatDate(r.changed_at)}</span>
              </div>
              ${r.diplomatic_text ? `<div class="muted" style="margin-bottom:0.35rem;"><strong>รูปเดิม:</strong> ${esc(r.diplomatic_text)}</div>` : ""}
              <div><strong>ปริวรรต:</strong> ${esc(r.normalized_text)}</div>
            </div>
          `
          )
          .join("")}
      `;
    } catch (err) {
      area.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  }

  // --- InfoCard Form (Create / Edit) ---
  async function openInfoCardForm(doc = null) {
    if (!isStaff()) {
      toast("กรุณาเปลี่ยนบทบาทเป็น Editor, Reviewer หรือ Admin ก่อนบันทึก InfoCard", "error");
      return;
    }
    await loadMediaFolders();
    const isEdit = Boolean(doc);
    document.getElementById("infoCardFormTitle").textContent = isEdit
      ? `แก้ไข InfoCard: ${doc.document_code}`
      : "บันทึก InfoCard เอกสารตัวเขียนใหม่";
    document.getElementById("btnSubmitInfoCard").textContent = isEdit ? "บันทึกการแก้ไข InfoCard" : "บันทึก InfoCard ใหม่";
    document.getElementById("infoCardFormErrors").classList.add("hidden");

    document.getElementById("ic_id").value = isEdit ? doc.id : "";
    document.getElementById("ic_document_code").value = isEdit ? (doc.document_code || "") : "";
    document.getElementById("ic_title").value = isEdit ? (doc.title || "") : "";
    document.getElementById("ic_subtitle").value = isEdit ? (doc.subtitle || "") : "";
    ensureSelectOption("ic_document_type", isEdit ? (doc.document_type || "") : "");
    ensureSelectOption("ic_script_type", isEdit ? (doc.script_type || "") : "");
    ensureSelectOption("ic_language", isEdit ? (doc.language || "") : "");
    document.getElementById("ic_page_count").value = isEdit && doc.page_count ? doc.page_count : "";
    document.getElementById("ic_provenance").value = isEdit ? (doc.provenance || "") : "";
    document.getElementById("ic_era_or_year").value = isEdit ? (doc.era_or_year || "") : "";
    document.getElementById("ic_physical_condition").value = isEdit ? (doc.physical_condition || "") : "";
    document.getElementById("ic_category").value = isEdit ? (doc.category || "") : "";
    document.getElementById("ic_keywords").value = isEdit ? (doc.keywords || []).join(", ") : "";
    document.getElementById("ic_abstract").value = isEdit ? (doc.abstract || "") : "";
    document.getElementById("ic_notes").value = isEdit ? (doc.notes || "") : "";
    renderMediaFolderSelect(isEdit ? (doc.image_folder || "") : "");
    document.getElementById("ic_auto_sync_images").checked = !isEdit;
    const upFolderEl = document.getElementById("ic_upload_folder_name");
    if (upFolderEl) {
      upFolderEl.value = isEdit ? ((doc.image_folder || "").replace(/^ms\//i, "") || doc.document_code || "") : "";
      upFolderEl.dataset.userEdited = isEdit && upFolderEl.value ? "1" : "";
    }
    const upFilesEl = document.getElementById("ic_upload_files");
    if (upFilesEl) upFilesEl.value = "";
    const upStatusEl = document.getElementById("icUploadStatus");
    if (upStatusEl) upStatusEl.textContent = "";

    // Extended Scripture Resource fields
    const sc = isEdit && doc.scripture ? doc.scripture : {};
    const ms = isEdit && doc.manuscript_meta ? doc.manuscript_meta : {};
    const setVal = (elId, v) => {
      const el = document.getElementById(elId);
      if (el) el.value = v ?? "";
    };
    setVal("ic_sc_local_code", sc.LocalCode || "");
    setVal("ic_sc_call_number", sc.CallNumber || "");
    setVal("ic_sc_year", sc.Year ?? "");
    setVal("ic_sc_author", sc.Author || "");
    setVal("ic_sc_coauthor", sc.CoAuthor || "");
    setVal("ic_sc_owner", sc.Owner || "");
    setVal("ic_sc_publisher", sc.Publisher || "");
    setVal("ic_sc_publisher_province", sc.PublisherProvince || "");
    setVal("ic_sc_volume", sc.Volume ?? "");
    setVal("ic_sc_cover_url", sc.CoverUrlRaw || sc.CoverUrl || "");
    setVal("ic_sc_source_url", sc.SourceUrl || "");
    setVal("ic_sc_file_url", sc.FileUrl || "");
    setVal("ic_sc_toc", sc.TableOfContent || "");
    const privEl = document.getElementById("ic_sc_private");
    if (privEl) privEl.checked = isEdit ? (sc.Private !== undefined ? Boolean(sc.Private) : doc.status !== "published") : true;
    const lockEl = document.getElementById("ic_sc_lock");
    if (lockEl) lockEl.checked = Boolean(sc.Lock);

    // Manuscript / DublinCore subset
    setVal("ic_ms_title_original", ms.Title_Original || "");
    setVal("ic_ms_title_alternative", ms.Title_Alternative || "");
    setVal("ic_ms_title_series", ms.Title_Series || "");
    setVal("ic_ms_creator", ms.Creator || "");
    setVal("ic_ms_creator_org", ms.Creator_OrgName || "");
    setVal("ic_ms_source_owner", ms.Source_OriginalOwner || "");
    setVal("ic_ms_source_holder", ms.Source_Holder || "");
    setVal("ic_ms_coverage_spatial", ms.Coverage_Spatial || "");
    setVal("ic_ms_coverage_temporal", ms.Coverage_Temporal || "");
    setVal("ic_ms_format_extent", ms.Format_Extent || "");
    setVal("ic_ms_rights_statement", ms.Rights_Statement || "");
    setVal("ic_ms_rights_license", ms.Rights_License || "");

    const scDetails = document.getElementById("icScriptureDetails");
    if (scDetails) {
      scDetails.open = state.integration.is_scripture_mode;
    }

    switchView("infocard-form");
  }

  async function uploadInfoCardFormImages(filesOverride = null) {
    const fileInput = document.getElementById("ic_upload_files");
    const files = filesOverride && filesOverride.length ? Array.from(filesOverride) : Array.from(fileInput?.files || []);
    const statusEl = document.getElementById("icUploadStatus");
    const btn = document.getElementById("btnUploadInfoCardImages");

    if (!files.length) {
      toast("กรุณาเลือกไฟล์ภาพอย่างน้อย 1 ไฟล์ก่อนกดอัปโหลด", "error");
      return null;
    }

    const typedFolder = (document.getElementById("ic_upload_folder_name")?.value || "").trim();
    const selectedFolder = (document.getElementById("ic_image_folder")?.value || "").trim();
    const docCode = (document.getElementById("ic_document_code")?.value || "").trim();
    const folderName = typedFolder || selectedFolder || docCode || "";

    const fd = new FormData();
    if (folderName) fd.append("folder_name", folderName);
    files.forEach((f) => fd.append("files[]", f));

    if (btn) btn.disabled = true;
    if (statusEl) {
      statusEl.style.color = "var(--muted)";
      statusEl.textContent = `กำลังอัปโหลด ${files.length} ภาพ...`;
    }

    try {
      const res = await api.uploadFiles("/media/upload", fd);
      const data = res.data || {};
      await loadMediaFolders();
      if (data.folder) {
        renderMediaFolderSelect(data.folder);
        const upFolderEl = document.getElementById("ic_upload_folder_name");
        if (upFolderEl) upFolderEl.value = data.folder_name || data.folder.replace(/^ms\//i, "");
        const syncChk = document.getElementById("ic_auto_sync_images");
        if (syncChk) syncChk.checked = true;
        const found = state.mediaFolders.find((f) => f.folder === data.folder);
        const pageCountEl = document.getElementById("ic_page_count");
        if (found && pageCountEl && (!pageCountEl.value || Number(pageCountEl.value) < found.count)) {
          pageCountEl.value = String(found.count);
        }
      }
      if (fileInput) fileInput.value = "";
      const skippedMsg = data.skipped && data.skipped.length ? ` (ข้าม ${data.skipped.length} ไฟล์)` : "";
      if (statusEl) {
        statusEl.style.color = "var(--green)";
        statusEl.textContent = `✓ อัปโหลดสำเร็จ ${data.uploaded_count || files.length} ภาพลง ${data.folder}${skippedMsg} — กด 'บันทึก InfoCard' เพื่อสร้างหน้าปริวรรตผูกภาพได้เลย`;
      }
      toast(`อัปโหลดภาพ ${data.uploaded_count || files.length} ไฟล์ลง ${data.folder} เรียบร้อยแล้ว`, "success");
      return data;
    } catch (err) {
      if (statusEl) {
        statusEl.style.color = "var(--red)";
        statusEl.textContent = `✕ อัปโหลดไม่สำเร็จ: ${err.message}`;
      }
      toast(err.message, "error");
      return null;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function uploadDetailImages(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || !state.activeDoc) return;

    const folderName = (state.activeDoc.image_folder || state.activeDoc.document_code || `doc-${state.activeDoc.id}`).trim();
    const fd = new FormData();
    fd.append("folder_name", folderName);
    fd.append("document_id", String(state.activeDoc.id));
    fd.append("auto_sync", "1");
    files.forEach((f) => fd.append("files[]", f));

    toast(`กำลังอัปโหลดภาพ ${files.length} ไฟล์เข้าเอกสาร ${state.activeDoc.document_code}...`);
    try {
      const res = await api.uploadFiles("/media/upload", fd);
      const data = res.data || {};
      await loadMediaFolders();
      const firstNewId = data.created_pages && data.created_pages.length ? data.created_pages[0].id : null;
      toast(
        `อัปโหลดสำเร็จ ${data.uploaded_count || files.length} ภาพลง ${data.folder} และสร้างหน้าปริวรรตใหม่ ${data.synced_pages_count || 0} หน้า`,
        "success"
      );
      await openDocumentDetail(state.activeDoc.id, firstNewId, firstNewId ? "edit" : state.pageMode);
    } catch (err) {
      toast(`อัปโหลดภาพไม่สำเร็จ: ${err.message}`, "error");
    }
  }

  async function submitInfoCardForm(e) {
    e.preventDefault();
    const id = document.getElementById("ic_id").value;
    const errBox = document.getElementById("infoCardFormErrors");
    errBox.classList.add("hidden");

    // If user selected image files but didn't click the upload button yet, upload them automatically first
    const pendingFiles = document.getElementById("ic_upload_files")?.files;
    if (pendingFiles && pendingFiles.length > 0) {
      const uploaded = await uploadInfoCardFormImages(pendingFiles);
      if (!uploaded) return;
    }

    const imageFolder = document.getElementById("ic_image_folder").value;
    const autoSync = document.getElementById("ic_auto_sync_images").checked;
    const val = (elId) => (document.getElementById(elId)?.value || "").trim();

    const manuscriptMeta = {
      Title_Original: val("ic_ms_title_original"),
      Title_Alternative: val("ic_ms_title_alternative"),
      Title_Series: val("ic_ms_title_series"),
      Creator: val("ic_ms_creator"),
      Creator_OrgName: val("ic_ms_creator_org"),
      Source_OriginalOwner: val("ic_ms_source_owner"),
      Source_Holder: val("ic_ms_source_holder"),
      Coverage_Spatial: val("ic_ms_coverage_spatial"),
      Coverage_Temporal: val("ic_ms_coverage_temporal"),
      Format_Extent: val("ic_ms_format_extent"),
      Rights_Statement: val("ic_ms_rights_statement"),
      Rights_License: val("ic_ms_rights_license")
    };
    const hasManuscriptMeta = Object.values(manuscriptMeta).some((v) => v !== "");

    const body = {
      document_code: document.getElementById("ic_document_code").value,
      title: document.getElementById("ic_title").value,
      subtitle: document.getElementById("ic_subtitle").value,
      document_type: document.getElementById("ic_document_type").value,
      script_type: document.getElementById("ic_script_type").value,
      language: document.getElementById("ic_language").value,
      page_count: document.getElementById("ic_page_count").value,
      image_folder: imageFolder,
      provenance: document.getElementById("ic_provenance").value,
      era_or_year: document.getElementById("ic_era_or_year").value,
      physical_condition: document.getElementById("ic_physical_condition").value,
      category: document.getElementById("ic_category").value,
      keywords: document.getElementById("ic_keywords").value,
      abstract: document.getElementById("ic_abstract").value,
      notes: document.getElementById("ic_notes").value,
      scripture: {
        LocalCode: val("ic_sc_local_code"),
        CallNumber: val("ic_sc_call_number"),
        Year: val("ic_sc_year") !== "" ? Number(val("ic_sc_year")) : null,
        Author: val("ic_sc_author"),
        CoAuthor: val("ic_sc_coauthor"),
        Owner: val("ic_sc_owner"),
        Publisher: val("ic_sc_publisher"),
        PublisherProvince: val("ic_sc_publisher_province"),
        Volume: val("ic_sc_volume") !== "" ? Number(val("ic_sc_volume")) : null,
        CoverUrl: val("ic_sc_cover_url"),
        SourceUrl: val("ic_sc_source_url"),
        FileUrl: val("ic_sc_file_url"),
        TableOfContent: val("ic_sc_toc"),
        Private: Boolean(document.getElementById("ic_sc_private")?.checked),
        Lock: Boolean(document.getElementById("ic_sc_lock")?.checked)
      },
      manuscript_meta: hasManuscriptMeta ? manuscriptMeta : null
    };

    try {
      const res = id
        ? await api.request("PUT", `/documents/${id}`, { body })
        : await api.request("POST", "/documents", { body });
      const savedDoc = res.data;

      if (imageFolder && autoSync) {
        const syncRes = await api.request("POST", `/documents/${savedDoc.id}/pages/sync-images`, {
          body: { image_folder: imageFolder }
        });
        const createdCount = syncRes.data.created_count || 0;
        toast(
          `บันทึก InfoCard และผูกภาพจาก ${imageFolder} สร้างหน้าปริวรรตอัตโนมัติ ${createdCount} หน้าเรียบร้อย`,
          "success"
        );
        await openDocumentDetail(savedDoc.id, null, "edit");
      } else {
        toast(id ? "บันทึกการแก้ไข InfoCard เรียบร้อย" : "สร้าง InfoCard ใหม่เรียบร้อย (สถานะ Draft)", "success");
        await openDocumentDetail(savedDoc.id);
      }
    } catch (err) {
      const details = (err.payload && err.payload.error && err.payload.error.details) || [];
      errBox.innerHTML =
        `<strong>${esc(err.message)}</strong>` +
        (details.length ? `<ul style="margin:0.4rem 0 0 1.2rem;">${details.map((d) => `<li>${esc(d.message)}</li>`).join("")}</ul>` : "");
      errBox.classList.remove("hidden");
    }
  }

  // --- Review Queue ---
  async function updateReviewQueueBadge() {
    if (!isReviewerOrAdmin()) return;
    const count = state.documents.reduce((acc, d) => acc + (d.pending_review_count || 0), 0);
    const badge = document.getElementById("reviewQueueCount");
    badge.textContent = count;
    badge.classList.toggle("hidden", count === 0);
  }

  async function loadReviewQueue() {
    const list = document.getElementById("reviewQueueList");
    list.innerHTML = `<div class="muted">กำลังดึงรายการรอตรวจทาน...</div>`;
    try {
      const docsRes = await api.request("GET", "/documents");
      const queue = [];
      for (const summary of docsRes.data || []) {
        const detail = await api.request("GET", `/documents/${summary.id}`);
        for (const p of detail.data.pages || []) {
          if (["pending_review", "needs_revision"].includes(p.status)) {
            queue.push({ doc: detail.data, page: p });
          }
        }
      }
      if (!queue.length) {
        list.innerHTML = `<div class="empty-state">ไม่มีหน้าปริวรรตค้างรอตรวจทานในขณะนี้</div>`;
        return;
      }
      list.innerHTML = queue
        .map(
          ({ doc, page }) => `
          <div class="queue-item">
            <div>
              <div style="display:flex;gap:0.45rem;align-items:center;flex-wrap:wrap;margin-bottom:0.25rem;">
                <span class="doc-code">${esc(doc.document_code)}</span>
                ${statusBadge(page.status)}
                <span class="chip">${esc(page.original_page_label)}</span>
              </div>
              <strong>${esc(doc.title)}</strong>
              <div class="muted">ผู้ปริวรรต: ${esc(page.transcribed_by || "-")} • แก้ไขล่าสุด: ${formatDate(page.updated_at)}</div>
            </div>
            <button class="btn btn-primary btn-sm" data-open-review-doc="${esc(doc.id)}" data-open-review-page="${esc(page.id)}">
              เปิดตรวจทานหน้านี้ →
            </button>
          </div>
        `
        )
        .join("");
    } catch (err) {
      list.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  }

  // --- API Inspector & Audit Logs ---
  function renderApiLogs() {
    const list = document.getElementById("apiLogList");
    document.getElementById("apiCallCount").textContent = `${api.apiLogs.length} calls`;
    if (!api.apiLogs.length) {
      list.innerHTML = `<div class="empty-state">ยังไม่มีการเรียก API</div>`;
      return;
    }
    list.innerHTML = api.apiLogs
      .map(
        (l) => `
        <div class="log-item">
          <div style="display:flex;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
            <div><span class="method-badge">${esc(l.method)}</span> <code>${esc(l.route)}</code></div>
            <div>
              <span class="${l.status >= 400 ? "status-code-err" : "status-code-ok"}">${l.status}</span>
              <span class="muted">(${l.elapsed}ms)</span>
            </div>
          </div>
          <div class="muted" style="margin-top:0.2rem;">
            Role: <strong>${esc(l.role)}</strong> • เวลา ${esc(l.timestamp)} • โหมด: ${esc(l.mode.toUpperCase())}
            ${l.errorMessage ? ` • <span style="color:var(--red);">${esc(l.errorMessage)}</span>` : ""}
          </div>
        </div>
      `
      )
      .join("");
  }

  async function loadAuditLogs() {
    const list = document.getElementById("auditLogList");
    if (!isStaff()) {
      list.innerHTML = `<div class="empty-state">Audit Trail สงวนสิทธิ์สำหรับเจ้าหน้าที่ (เปลี่ยนบทบาทเป็น Editor, Reviewer หรือ Admin เพื่อดูประวัติ)</div>`;
      return;
    }
    try {
      const res = await api.request("GET", "/admin/audit-logs");
      const logs = res.data || [];
      if (!logs.length) {
        list.innerHTML = `<div class="empty-state">ยังไม่มีบันทึกประวัติ</div>`;
        return;
      }
      list.innerHTML = logs
        .map(
          (l) => `
          <div class="log-item">
            <div style="display:flex;justify-content:space-between;gap:0.5rem;">
              <strong>${esc(l.action)}</strong>
              <span class="muted">${formatDate(l.created_at)}</span>
            </div>
            <div>${esc(l.summary)}</div>
            <div class="muted">โดย: ${esc(l.actor)} (${esc(l.role)}) • ${esc(l.entity_type)}#${esc(l.entity_id)}</div>
          </div>
        `
        )
        .join("");
    } catch (err) {
      list.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  }

  // --- Google Auth & Admin Staff Management ---
  async function loadAuthConfig() {
    try {
      const res = await api.request("GET", "/auth/config");
      if (res && res.data) {
        state.authConfig = res.data;
      }
    } catch (_) {}
  }

  function renderGoogleSignInButton(attempt = 0) {
    const wrap = document.getElementById("googleSignInBtnWrap");
    const setupHint = document.getElementById("googleSetupHint");
    const fallbackEl = document.getElementById("localAdminLoginDetails");
    if (!wrap) return;

    const cfg = state.authConfig || {};
    const clientId = (cfg.google_client_id || "").trim();
    const gEnabled = cfg.google_enabled !== false;
    const allowFallback = cfg.allow_local_admin_fallback !== false;

    if (fallbackEl) {
      const showFallback = !clientId || allowFallback;
      fallbackEl.classList.toggle("hidden", !showFallback);
      if (!clientId) fallbackEl.open = true;
    }

    if (!gEnabled) {
      wrap.innerHTML = `<div class="alert alert-warning" style="margin:0;">ปิดใช้งานการเข้าสู่ระบบผ่าน Google อยู่ชั่วคราว</div>`;
      if (setupHint) setupHint.classList.add("hidden");
      return;
    }

    if (!clientId) {
      wrap.innerHTML = "";
      if (setupHint) setupHint.classList.remove("hidden");
      return;
    }

    if (setupHint) setupHint.classList.add("hidden");

    if (window.google && window.google.accounts && window.google.accounts.id) {
      wrap.innerHTML = "";
      try {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleGoogleCredentialResponse,
          auto_select: false
        });
        window.google.accounts.id.renderButton(wrap, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: "signin_with",
          shape: "rectangular",
          locale: "th",
          width: 300
        });
      } catch (err) {
        wrap.innerHTML = `<div class="alert alert-error" style="margin:0;">ไม่สามารถแสดงปุ่ม Google Sign-In ได้: ${esc(err.message)}</div>`;
      }
    } else if (attempt < 8) {
      wrap.innerHTML = `<div class="muted" style="padding:0.5rem 0;">กำลังโหลดปุ่มเข้าสู่ระบบด้วย Google...</div>`;
      setTimeout(() => renderGoogleSignInButton(attempt + 1), 350);
    } else {
      wrap.innerHTML = `<div class="alert alert-warning" style="margin:0;">ไม่สามารถโหลดสคริปต์ Google Sign-In ได้ (ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต)</div>`;
    }
  }

  async function handleGoogleCredentialResponse(response) {
    const errBox = document.getElementById("loginErrorBox");
    if (errBox) errBox.classList.add("hidden");
    const credential = response && response.credential ? response.credential : "";
    if (!credential) {
      if (errBox) {
        errBox.textContent = "ไม่ได้รับข้อมูลยืนยันตัวตนจาก Google";
        errBox.classList.remove("hidden");
      }
      return;
    }
    try {
      const res = await api.request("POST", "/auth/google", { body: { credential } });
      api.setSession(res.data.access_token, res.data.user);
      closeLoginModal();
      applyRoleVisibility();
      const dutiesText = (res.data.user.duties || []).join(", ");
      toast(`เข้าสู่ระบบด้วย Google สำเร็จ: ${res.data.user.full_name} (${res.data.user.role === "admin" ? "Admin" : dutiesText})`, "success");
      if (state.view === "detail" && state.activeDoc) {
        await openDocumentDetail(state.activeDoc.id, state.activePageId, state.pageMode);
      } else {
        switchView("catalog");
      }
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
      }
    }
  }

  function populateGoogleAuthConfigUI() {
    const cfg = state.authConfig || {};
    const originEl = document.getElementById("googleOriginHint");
    if (originEl) originEl.textContent = window.location.origin;

    const cidEl = document.getElementById("ga_client_id");
    const enEl = document.getElementById("ga_enabled");
    const fbEl = document.getElementById("ga_allow_fallback");
    const badge = document.getElementById("googleAuthStatusBadge");

    if (cidEl) cidEl.value = cfg.google_client_id || "";
    if (enEl) enEl.checked = cfg.google_enabled !== false;
    if (fbEl) fbEl.checked = cfg.allow_local_admin_fallback !== false;
    if (badge) {
      const configured = Boolean((cfg.google_client_id || "").trim());
      badge.textContent = configured ? "พร้อมใช้งาน Google Sign-In" : "ยังไม่ตั้งค่า Client ID";
      badge.className = `status-pill ${configured ? "status-published" : "status-draft"}`;
    }
  }

  async function loadUsers() {
    const container = document.getElementById("usersListContainer");
    const countLabel = document.getElementById("usersCountLabel");
    if (api.role !== "admin") {
      container.innerHTML = `<div class="empty-state">เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น</div>`;
      return;
    }
    await loadAuthConfig();
    populateGoogleAuthConfigUI();

    container.innerHTML = `<div class="muted">กำลังโหลดรายชื่อเจ้าหน้าที่...</div>`;
    try {
      const res = await api.request("GET", "/admin/users");
      const users = res.data || [];
      if (countLabel) countLabel.textContent = `${users.length} คน`;
      container.innerHTML = users
        .map((u) => {
          const isAdmin = u.role === "admin";
          const duties = Array.isArray(u.duties) ? u.duties : [];
          const hasDuty = (d) => isAdmin || duties.includes(d);
          const isSelf = api.currentUser && String(api.currentUser.id) === String(u.id);
          const avatarHtml = u.avatar_url
            ? `<img class="staff-avatar" src="${esc(u.avatar_url)}" alt="${esc(u.full_name)}" />`
            : `<span class="staff-avatar-fallback">${esc((u.full_name || u.email || "?").slice(0, 1).toUpperCase())}</span>`;
          return `
            <div class="queue-item staff-row-item" data-staff-card-id="${esc(u.id)}">
              <div style="min-width:0;flex:1;">
                <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;margin-bottom:0.25rem;">
                  ${avatarHtml}
                  <strong>${esc(u.full_name)}</strong>
                  ${isAdmin ? `<span class="level-badge lv-3">Admin</span>` : `<span class="level-badge lv-${u.level}">เจ้าหน้าที่</span>`}
                  ${u.is_active ? `<span class="status-pill status-approved">อนุญาต</span>` : `<span class="status-pill status-needs_revision">ระงับ</span>`}
                </div>
                <div class="muted" style="margin-bottom:0.45rem;">
                  <strong>Google Email:</strong> <code>${esc(u.email || "-")}</code> • เพิ่มเมื่อ ${formatDate(u.created_at)}
                </div>
                <div class="staff-inline-duties">
                  <label class="duty-pill-toggle">
                    <input type="checkbox" data-staff-duty="ผู้ปริวรรต" data-user-id="${esc(u.id)}" ${hasDuty("ผู้ปริวรรต") ? "checked" : ""} ${isAdmin ? "disabled" : ""} />
                    ผู้ปริวรรต
                  </label>
                  <label class="duty-pill-toggle">
                    <input type="checkbox" data-staff-duty="ผู้ตรวจทาน" data-user-id="${esc(u.id)}" ${hasDuty("ผู้ตรวจทาน") ? "checked" : ""} ${isAdmin ? "disabled" : ""} />
                    ผู้ตรวจทาน
                  </label>
                  <label class="duty-pill-toggle">
                    <input type="checkbox" data-staff-duty="ผู้แก้ไข" data-user-id="${esc(u.id)}" ${hasDuty("ผู้แก้ไข") ? "checked" : ""} ${isAdmin ? "disabled" : ""} />
                    ผู้แก้ไข
                  </label>
                  <label class="duty-pill-toggle is-admin-toggle">
                    <input type="checkbox" data-staff-admin="1" data-user-id="${esc(u.id)}" ${isAdmin ? "checked" : ""} ${isSelf ? "disabled" : ""} />
                    Admin (ทั้งหมด)
                  </label>
                </div>
              </div>
              <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;">
                <button type="button" class="btn btn-outline btn-sm" data-user-edit-email="${esc(u.id)}" data-current-email="${esc(u.email || "")}">แก้อีเมล</button>
                <button type="button" class="btn ${u.is_active ? "btn-danger-outline" : "btn-success"} btn-sm" data-user-toggle-active="${esc(u.id)}" data-next-active="${u.is_active ? "0" : "1"}" ${isSelf ? "disabled" : ""}>
                  ${u.is_active ? "ระงับ" : "เปิดใช้"}
                </button>
                ${!isSelf ? `<button type="button" class="btn btn-danger-outline btn-sm" data-user-delete="${esc(u.id)}" data-user-email="${esc(u.email || u.username)}">ลบ</button>` : ""}
              </div>
            </div>
          `;
        })
        .join("");
    } catch (err) {
      container.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  }

  async function openLoginModal() {
    document.getElementById("loginErrorBox").classList.add("hidden");
    document.getElementById("loginModal").classList.remove("hidden");
    await loadAuthConfig();
    renderGoogleSignInButton();
  }

  function closeLoginModal() {
    document.getElementById("loginModal").classList.add("hidden");
  }

  async function performLogin(username, password) {
    const errBox = document.getElementById("loginErrorBox");
    errBox.classList.add("hidden");
    try {
      const res = await api.request("POST", "/auth/login", { body: { username, password } });
      api.setSession(res.data.access_token, res.data.user);
      closeLoginModal();
      applyRoleVisibility();
      toast(`เข้าสู่ระบบสำเร็จ: ${res.data.user.full_name}`, "success");
      if (state.view === "detail" && state.activeDoc) {
        await openDocumentDetail(state.activeDoc.id, state.activePageId, state.pageMode);
      } else {
        switchView("catalog");
      }
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    }
  }

  // --- Event Listeners ---
  function bindEvents() {
    api.onLog(() => {
      if (state.view === "api-audit") renderApiLogs();
    });

    // Top Navigation, Hover Auto-Hide Topbar & Left Sidebar
    document.getElementById("brandHome").addEventListener("click", () => switchView("catalog"));
    document.getElementById("btnToggleAutoHideTopbar").addEventListener("click", (e) => {
      if (state.view === "detail") {
        const nextCollapse = !(state.topbarAutoHide && state.sidebarAutoHide);
        state.topbarAutoHide = nextCollapse;
        state.sidebarAutoHide = nextCollapse;
        state.manualMenuCollapse = nextCollapse;
        if (nextCollapse) {
          state.infoCardCompact = true;
          const sheet = document.getElementById("infoCardSheet");
          if (sheet) sheet.classList.add("is-compact");
          const compactBtn = document.getElementById("btnToggleInfoCardCompact");
          if (compactBtn) compactBtn.textContent = "▼ ขยาย InfoCard";
        }
        applyMenuAutoHide();
        e.currentTarget.blur();
        toast(
          nextCollapse
            ? "หุบเมนูบนและเมนูซ้ายแล้ว — เลื่อนเมาส์ชิดขอบซ้ายหรือขอบบนสุดเพื่อโชว์เมนู"
            : "ตรึงเมนูบนและเมนูซ้ายค้างไว้แล้ว"
        );
      } else {
        state.topbarAutoHide = !state.topbarAutoHide;
        applyMenuAutoHide();
        e.currentTarget.blur();
        toast(state.topbarAutoHide ? "หุบเมนูด้านบนแล้ว — เลื่อนเมาส์ไปขอบบนสุดเพื่อยืดออก" : "ตรึงเมนูด้านบนค้างไว้แล้ว");
      }
    });
    document.getElementById("btnToggleSidebarAutoHide").addEventListener("click", (e) => {
      state.sidebarAutoHide = !state.sidebarAutoHide;
      state.manualMenuCollapse = state.sidebarAutoHide;
      applyMenuAutoHide();
      e.currentTarget.blur();
      toast(
        state.sidebarAutoHide
          ? "ซ่อนเมนูซ้ายแล้ว — เลื่อนเมาส์ชิดขอบซ้ายสุดเพื่อโชว์สารบัญหน้า"
          : "ตรึงแถบสารบัญด้านซ้ายค้างไว้แล้ว"
      );
    });

    document.getElementById("mainNav").addEventListener("click", (e) => {
      const btn = e.target.closest(".nav-btn");
      if (!btn) return;
      const target = btn.dataset.view;
      if (target === "infocard-form") {
        openInfoCardForm(null);
      } else {
        switchView(target);
      }
    });

    // Auth Login / Logout Modal & Persistent User Status Bar Actions
    document.getElementById("btnOpenLogin").addEventListener("click", openLoginModal);
    document.getElementById("userStatusBar")?.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-usb-action]");
      if (!btn) return;
      if (btn.dataset.usbAction === "login") openLoginModal();
      else if (btn.dataset.usbAction === "logout") document.getElementById("btnLogout")?.click();
    });
    document.getElementById("btnCloseLoginModal").addEventListener("click", closeLoginModal);
    document.getElementById("loginModal").addEventListener("click", (e) => {
      if (e.target.id === "loginModal") closeLoginModal();
    });
    document.getElementById("loginForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await performLogin(
        document.getElementById("login_username").value,
        document.getElementById("login_password").value
      );
    });
    document.getElementById("btnLogout").addEventListener("click", async () => {
      try {
        await api.request("POST", "/auth/logout");
      } catch (_) {}
      api.clearSession();
      applyRoleVisibility();
      toast("ออกจากระบบแล้ว (กลับสู่มุมมองบุคคลทั่วไป)");
      switchView("catalog");
    });

    // Google Auth Config Form (Admin)
    document.getElementById("googleAuthConfigForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api.request("PUT", "/admin/auth-config", {
          body: {
            google_client_id: document.getElementById("ga_client_id").value.trim(),
            google_enabled: document.getElementById("ga_enabled").checked,
            allow_local_admin_fallback: document.getElementById("ga_allow_fallback").checked
          }
        });
        if (res && res.data) {
          state.authConfig = res.data;
          populateGoogleAuthConfigUI();
        }
        toast("บันทึกการตั้งค่า Google Sign-In เรียบร้อยแล้ว", "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    // Admin checkbox auto-selects all 3 duties (ผู้ปริวรรต, ผู้ตรวจทาน, ผู้แก้ไข)
    document.getElementById("nu_is_admin")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      document.querySelectorAll(".nu-duty-chk").forEach((chk) => {
        if (checked) chk.checked = true;
        chk.disabled = checked;
      });
    });

    // Admin Staff Management Form & Actions
    document.getElementById("createUserForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("createUserError");
      errBox.classList.add("hidden");
      const isAdmin = Boolean(document.getElementById("nu_is_admin")?.checked);
      const duties = Array.from(document.querySelectorAll(".nu-duty-chk:checked")).map((c) => c.value);
      if (!isAdmin && !duties.length) {
        errBox.textContent = "กรุณาเลือกบทบาทหน้าที่อย่างน้อย 1 รายการ (ผู้ปริวรรต / ผู้ตรวจทาน / ผู้แก้ไข หรือ Admin)";
        errBox.classList.remove("hidden");
        return;
      }
      try {
        await api.request("POST", "/admin/users", {
          body: {
            email: document.getElementById("nu_email").value.trim(),
            full_name: document.getElementById("nu_fullname").value.trim(),
            is_admin: isAdmin,
            duties: isAdmin ? ["ผู้ปริวรรต", "ผู้ตรวจทาน", "ผู้แก้ไข"] : duties
          }
        });
        e.target.reset();
        document.querySelectorAll(".nu-duty-chk").forEach((chk) => {
          chk.disabled = false;
          chk.checked = chk.value !== "ผู้ตรวจทาน";
        });
        toast("เพิ่มอีเมลเจ้าหน้าที่ Google เรียบร้อยแล้ว", "success");
        loadUsers();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
      }
    });

    document.getElementById("usersListContainer").addEventListener("change", async (e) => {
      const card = e.target.closest("[data-staff-card-id]");
      if (!card) return;
      const uid = card.dataset.staffCardId;
      const adminChk = card.querySelector("input[data-staff-admin]");
      const isAdmin = Boolean(adminChk && adminChk.checked);
      const duties = Array.from(card.querySelectorAll("input[data-staff-duty]:checked")).map((c) => c.dataset.staffDuty);

      if (!isAdmin && !duties.length) {
        toast("เจ้าหน้าที่ต้องมีหน้าที่อย่างน้อย 1 อย่าง", "error");
        loadUsers();
        return;
      }
      try {
        await api.request("PATCH", `/admin/users/${uid}`, {
          body: {
            is_admin: isAdmin,
            duties: isAdmin ? ["ผู้ปริวรรต", "ผู้ตรวจทาน", "ผู้แก้ไข"] : duties
          }
        });
        toast("อัปเดตบทบาทหน้าที่เจ้าหน้าที่เรียบร้อย", "success");
        loadUsers();
      } catch (err) {
        toast(err.message, "error");
        loadUsers();
      }
    });

    document.getElementById("usersListContainer").addEventListener("click", async (e) => {
      const toggleBtn = e.target.closest("button[data-user-toggle-active]");
      if (toggleBtn) {
        try {
          await api.request("PATCH", `/admin/users/${toggleBtn.dataset.userToggleActive}`, {
            body: { is_active: toggleBtn.dataset.nextActive === "1" }
          });
          toast("อัปเดตสถานะเจ้าหน้าที่เรียบร้อย", "success");
          loadUsers();
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }
      const editEmailBtn = e.target.closest("button[data-user-edit-email]");
      if (editEmailBtn) {
        const nextEmail = prompt("กรอกอีเมล Google ใหม่ของเจ้าหน้าที่:", editEmailBtn.dataset.currentEmail || "");
        if (nextEmail === null || !nextEmail.trim()) return;
        try {
          await api.request("PATCH", `/admin/users/${editEmailBtn.dataset.userEditEmail}`, {
            body: { email: nextEmail.trim() }
          });
          toast("อัปเดตอีเมล Google เรียบร้อย", "success");
          loadUsers();
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }
      const delBtn = e.target.closest("button[data-user-delete]");
      if (delBtn) {
        if (!confirm(`ยืนยันลบสิทธิ์เจ้าหน้าที่ "${delBtn.dataset.userEmail}"?`)) return;
        try {
          await api.request("DELETE", `/admin/users/${delBtn.dataset.userDelete}`);
          toast("ลบสิทธิ์เจ้าหน้าที่เรียบร้อย", "success");
          loadUsers();
        } catch (err) {
          toast(err.message, "error");
        }
      }
    });

    // Catalog Search & Filters
    document.getElementById("searchForm").addEventListener("submit", runGlobalSearch);
    document.getElementById("btnClearSearch").addEventListener("click", () => {
      document.getElementById("globalSearchInput").value = "";
      state.activeSearchQuery = "";
      document.getElementById("btnClearSearch").classList.add("hidden");
      document.getElementById("searchResultsPanel").classList.add("hidden");
    });
    document.getElementById("btnCloseSearchResults").addEventListener("click", () => {
      document.getElementById("searchResultsPanel").classList.add("hidden");
    });
    ["filterType", "filterScript", "filterLanguage", "filterStatus", "filterIncludeDeleted"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("change", () => {
          state.catalogPage = 1;
          loadCatalog();
        });
      }
    });
    document.getElementById("btnCatalogPrevPage")?.addEventListener("click", () => {
      if (state.catalogPage > 1) {
        state.catalogPage--;
        loadCatalog();
      }
    });
    document.getElementById("btnCatalogNextPage")?.addEventListener("click", () => {
      if (state.catalogHasMore) {
        state.catalogPage++;
        loadCatalog();
      }
    });
    document.getElementById("btnHeroCreateDoc").addEventListener("click", () => openInfoCardForm(null));

    // Catalog Card & Search Hit Actions (delegated)
    document.getElementById("view-catalog").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === "open-doc") {
        openDocumentDetail(btn.dataset.id);
      } else if (action === "edit-doc") {
        const res = await api.request("GET", `/documents/${btn.dataset.id}`);
        openInfoCardForm(res.data);
      } else if (action === "open-search-hit") {
        openDocumentDetail(btn.dataset.docId, btn.dataset.pageId || null, "read");
      } else if (action === "restore-doc") {
        await api.request("POST", `/documents/${btn.dataset.id}/restore`);
        toast("กู้คืนเอกสารเรียบร้อยแล้ว", "success");
        loadCatalog();
      } else if (action === "hard-delete-doc") {
        if (!confirm("ยืนยันลบเอกสารถาวร? การดำเนินการนี้ไม่สามารถย้อนกลับได้")) return;
        await api.request("DELETE", `/documents/${btn.dataset.id}/permanent`);
        toast("ลบเอกสารถาวรแล้ว", "success");
        loadCatalog();
      }
    });

    // InfoCard Form Buttons
    document.getElementById("infoCardForm").addEventListener("submit", submitInfoCardForm);
    document.getElementById("btnCancelInfoCard").addEventListener("click", () => switchView("catalog"));
    document.getElementById("btnCancelInfoCardBottom").addEventListener("click", () => switchView("catalog"));
    document.getElementById("ic_image_folder").addEventListener("change", (e) => {
      renderInfoCardFolderPreview(e.target.value);
      const found = state.mediaFolders.find((f) => f.folder === e.target.value);
      if (found && !document.getElementById("ic_page_count").value) {
        document.getElementById("ic_page_count").value = found.count;
      }
    });
    document.getElementById("btnRefreshMediaFolders").addEventListener("click", async () => {
      await loadMediaFolders();
      toast(`สแกนโฟลเดอร์ใต้ ms/ แล้ว พบ ${state.mediaFolders.length} โฟลเดอร์`, "success");
    });
    document.getElementById("ic_document_code")?.addEventListener("input", (e) => {
      const upFolderEl = document.getElementById("ic_upload_folder_name");
      if (upFolderEl && !upFolderEl.dataset.userEdited) {
        upFolderEl.value = e.target.value.trim();
      }
    });
    document.getElementById("ic_upload_folder_name")?.addEventListener("input", (e) => {
      e.target.dataset.userEdited = e.target.value.trim() ? "1" : "";
    });
    document.getElementById("btnUploadInfoCardImages")?.addEventListener("click", () => uploadInfoCardFormImages());
    document.getElementById("ic_upload_files")?.addEventListener("change", (e) => {
      const count = e.target.files ? e.target.files.length : 0;
      const statusEl = document.getElementById("icUploadStatus");
      if (statusEl && count > 0) {
        statusEl.style.color = "var(--ink)";
        statusEl.textContent = `เลือกไว้ ${count} ไฟล์ — กด '⬆ อัปโหลดภาพเลย' หรือกด 'บันทึก InfoCard' เพื่ออัปโหลดและผูกภาพอัตโนมัติ`;
      }
    });
    const dropzone = document.getElementById("icUploadDropzone");
    if (dropzone) {
      ["dragenter", "dragover"].forEach((evt) => {
        dropzone.addEventListener(evt, (e) => {
          e.preventDefault();
          dropzone.classList.add("is-dragover");
        });
      });
      ["dragleave", "drop"].forEach((evt) => {
        dropzone.addEventListener(evt, (e) => {
          e.preventDefault();
          dropzone.classList.remove("is-dragover");
        });
      });
      dropzone.addEventListener("drop", (e) => {
        const dropped = e.dataTransfer?.files;
        if (dropped && dropped.length > 0) {
          uploadInfoCardFormImages(dropped);
        }
      });
    }
    document.getElementById("detailUploadFilesInput")?.addEventListener("change", async (e) => {
      if (e.target.files && e.target.files.length > 0) {
        await uploadDetailImages(e.target.files);
        e.target.value = "";
      }
    });
    document.getElementById("btnFillSampleInfoCard").addEventListener("click", () => {
      const jkFolder = state.mediaFolders.find((f) => f.folder === "ms/JK") || state.mediaFolders[0];
      const existingJK = state.documents.some((d) => !d.deleted_at && d.document_code === "JK");
      const code = jkFolder && !existingJK ? jkFolder.name : `JK-${Math.floor(10 + Math.random() * 89)}`;
      document.getElementById("ic_document_code").value = code;
      document.getElementById("ic_title").value = `เอกสารตัวเขียนชุด ${code} (เชื่อมภาพจาก ${jkFolder ? jkFolder.folder : "ms/JK"})`;
      document.getElementById("ic_subtitle").value = "เอกสารตัวอย่างที่เชื่อมโยงโฟลเดอร์ภาพต้นฉบับเข้ากับหน้าปริวรรต";
      document.getElementById("ic_document_type").value = "สมุดไทยดำ";
      document.getElementById("ic_script_type").value = "อักษรไทย";
      document.getElementById("ic_language").value = "ไทย-บาลี";
      document.getElementById("ic_page_count").value = jkFolder ? String(jkFolder.count) : "3";
      document.getElementById("ic_provenance").value = "คลังเอกสารตัวเขียน (ชุด ms/JK)";
      document.getElementById("ic_era_or_year").value = "สมัยรัตนโกสินทร์ตอนต้น–กลาง";
      document.getElementById("ic_physical_condition").value = "มีภาพสแกนต้นฉบับครบชุด";
      document.getElementById("ic_category").value = "เอกสารตัวเขียน / ชุดภาพต้นฉบับ";
      document.getElementById("ic_keywords").value = "JK, สมุดไทย, ภาพต้นฉบับ, ปริวรรต";
      document.getElementById("ic_abstract").value = "ตัวอย่าง InfoCard ที่ผูกกับโฟลเดอร์ภาพ ms/JK เพื่อสร้างหน้าปริวรรตแบบ Side-by-Side อัตโนมัติ";
      if (jkFolder) {
        renderMediaFolderSelect(jkFolder.folder);
        document.getElementById("ic_auto_sync_images").checked = true;
      }
      toast("กรอกข้อมูลตัวอย่างพร้อมเลือกโฟลเดอร์ภาพ ms/JK แล้ว กดบันทึกเพื่อซิงก์หน้าปริวรรตอัตโนมัติ");
    });

    // Document Detail & Transcription Workspace Events (delegated)
    document.getElementById("btnBackToCatalog").addEventListener("click", () => switchView("catalog"));
    document.getElementById("btnAddPage").addEventListener("click", () => {
      state.isCreatingNewPage = true;
      state.pageMode = "edit";
      applyTranscriptionFocusChrome(true);
      renderPagesSidebar();
      renderTranscriptionPanel();
    });

    document.getElementById("pageModePills").addEventListener("click", (e) => {
      if (e.target.id === "btnQuickToggleSidebar") {
        state.sidebarAutoHide = !state.sidebarAutoHide;
        state.manualMenuCollapse = state.sidebarAutoHide;
        applyMenuAutoHide();
        e.target.blur();
        toast(
          state.sidebarAutoHide
            ? "ซ่อนเมนูซ้ายแล้ว — ขยายพื้นที่ปริวรรตเต็ม 100% (เลื่อนเมาส์ชิดขอบซ้ายสุดเพื่อโชว์เมนู)"
            : "แสดงเมนูซ้ายค้างไว้แล้ว"
        );
        return;
      }
      const btn = e.target.closest(".pill-btn[data-mode]");
      if (!btn) return;
      state.isCreatingNewPage = false;
      state.pageMode = btn.dataset.mode;
      applyTranscriptionFocusChrome(state.pageMode === "edit");
      renderPagesSidebar();
      renderTranscriptionPanel();
    });

    document.getElementById("view-detail").addEventListener("click", async (e) => {
      // Open Word / Print Booklet Export Modal
      if (e.target.id === "btnOpenExportModal") {
        openExportModal();
        return;
      }
      // Footnotes editor controls (+1 / +5 / +10 / move / delete / insert superscript ref)
      if (e.target.id === "btnAddFootnote1" || e.target.id === "btnAddFootnote5" || e.target.id === "btnAddFootnote10") {
        syncFootnotesFromDOM();
        const addCount = e.target.id === "btnAddFootnote10" ? 10 : e.target.id === "btnAddFootnote5" ? 5 : 1;
        for (let k = 0; k < addCount; k++) state.editorFootnotes.push({ word: "", note: "" });
        renderFootnotesEditorRows();
        const rows = document.querySelectorAll("#footnotesEditorList .fn-word-input");
        const targetInput = rows[rows.length - addCount];
        if (targetInput) targetInput.focus();
        return;
      }
      const moveFnBtn = e.target.closest("button[data-move-fn]");
      if (moveFnBtn) {
        syncFootnotesFromDOM();
        const idx = Number(moveFnBtn.dataset.fnIdx);
        const target = moveFnBtn.dataset.moveFn === "up" ? idx - 1 : idx + 1;
        if (target < 0 || target >= state.editorFootnotes.length) return;
        [state.editorFootnotes[idx], state.editorFootnotes[target]] = [state.editorFootnotes[target], state.editorFootnotes[idx]];
        renderFootnotesEditorRows();
        return;
      }
      const delFnBtn = e.target.closest("button[data-delete-fn]");
      if (delFnBtn) {
        syncFootnotesFromDOM();
        const idx = Number(delFnBtn.dataset.deleteFn);
        if (state.editorFootnotes.length <= 1) {
          state.editorFootnotes[0] = { word: "", note: "" };
        } else {
          state.editorFootnotes.splice(idx, 1);
        }
        renderFootnotesEditorRows();
        return;
      }
      const insertFnRefBtn = e.target.closest("button[data-insert-fn-ref]");
      if (insertFnRefBtn) {
        const refMark = toSuperscriptNum(insertFnRefBtn.dataset.insertFnRef);
        const el =
          state.lastFocusedTextarea ||
          document.querySelector(`.trans-line-input[data-line-idx="${state.activeLineIndex}"]`);
        if (el) {
          const i = Number(el.dataset.lineIdx ?? state.activeLineIndex);
          const cur = extractLineDataFromEditable(el);
          const off = getSelectionOffsetsInElement(el) || { start: cur.text.length, end: cur.text.length };
          const nextText = cur.text.slice(0, off.start) + refMark + cur.text.slice(off.end);
          state.editorLines[i] = nextText;
          el.innerHTML = renderLineWithHighlights(nextText, state.lineHighlights[i] || []);
          el.focus();
          setSelectionOffsetsInElement(el, off.start + refMark.length);
          toast(`แทรกเลขเชิงอรรถ ${refMark} ลงในบรรทัดที่ ${i + 1} แล้ว`, "info");
        }
        return;
      }
      // Trigger multi-image upload directly into this document
      if (e.target.id === "btnDetailUploadImages" || e.target.id === "btnSidebarUploadImages") {
        const upInput = document.getElementById("detailUploadFilesInput");
        if (upInput) upInput.click();
        return;
      }
      // Sync images from folder into transcription pages
      if (e.target.id === "btnDetailSyncImages" || e.target.id === "btnSidebarSyncImages") {
        try {
          const res = await api.request("POST", `/documents/${state.activeDoc.id}/pages/sync-images`, {
            body: { image_folder: state.activeDoc.image_folder }
          });
          const c = res.data.created_count || 0;
          const s = res.data.skipped_count || 0;
          toast(`ซิงก์ภาพจาก ${res.data.image_folder}: เพิ่มใหม่ ${c} หน้า (ข้ามที่ผูกแล้ว ${s} หน้า)`, "success");
          await loadMediaFolders();
          await openDocumentDetail(state.activeDoc.id, null, c > 0 ? "edit" : state.pageMode);
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }
      // Edit InfoCard from detail
      if (e.target.id === "btnDetailEditInfoCard") {
        openInfoCardForm(state.activeDoc);
        return;
      }
      // Toggle Compact InfoCard in-place (preserves unsaved transcription)
      if (e.target.id === "btnToggleInfoCardCompact") {
        state.infoCardCompact = !state.infoCardCompact;
        const sheet = document.getElementById("infoCardSheet");
        if (sheet) sheet.classList.toggle("is-compact", state.infoCardCompact);
        e.target.textContent = state.infoCardCompact ? "▼ ขยาย InfoCard" : "▲ ย่อ InfoCard";
        return;
      }
      // Movable Line Guide & Spotlight Mask Controls (update DOM in-place)
      if (e.target.id === "btnToggleGuide") {
        state.showLineGuide = !state.showLineGuide;
        e.target.classList.toggle("active", state.showLineGuide);
        updateLineGuideDOM();
        return;
      }
      if (e.target.id === "btnToggleSpotlight") {
        state.spotlightMask = !state.spotlightMask;
        e.target.classList.toggle("active", state.spotlightMask);
        updateLineGuideDOM();
        return;
      }
      if (["btnGuideUp", "btnGuideDown", "btnGuideThin", "btnGuideThick", "btnGuideFullWidth"].includes(e.target.id)) {
        const g = getGuideForLine(state.activeLineIndex);
        if (e.target.id === "btnGuideUp") g.y = Math.max(0, g.y - 3);
        else if (e.target.id === "btnGuideDown") g.y = Math.min(100 - g.h, g.y + 3);
        else if (e.target.id === "btnGuideThin") g.h = Math.max(6, g.h - 3);
        else if (e.target.id === "btnGuideThick") g.h = Math.min(85, g.h + 3);
        else if (e.target.id === "btnGuideFullWidth") { g.x = 0; g.w = 100; }
        updateLineGuideDOM();
        return;
      }
      // Line-by-line Editor Controls: Split / Merge / Add / Font Size / Tall Box / Move / Delete / Focus
      if (e.target.id === "btnMergeLineWithPrev") {
        mergeLineIntoPrev(state.activeLineIndex);
        return;
      }
      if (e.target.id === "btnMergeAllLines") {
        if (state.editorLines.length <= 1) {
          toast("ข้อความอยู่ในบรรทัดเดียวแล้ว", "info");
          return;
        }
        if (!confirm(`ยืนยันรวมทั้ง ${state.editorLines.length} บรรทัดให้เป็นบรรทัดเดียว?`)) return;
        mergeAllEditorLines();
        return;
      }
      if (e.target.id === "btnEditorFontMinus") {
        state.editorFontSize = Math.max(16, state.editorFontSize - 2);
        applyEditorFontSizeDOM();
        return;
      }
      if (e.target.id === "btnEditorFontPlus") {
        state.editorFontSize = Math.min(36, state.editorFontSize + 2);
        applyEditorFontSizeDOM();
        return;
      }
      if (e.target.id === "btnToggleEditorTall") {
        state.editorBoxTall = !state.editorBoxTall;
        const box = document.getElementById("singleTranscriptionBox");
        if (box) box.classList.toggle("is-tall", state.editorBoxTall);
        e.target.classList.toggle("active", state.editorBoxTall);
        e.target.textContent = state.editorBoxTall ? "↕ ย่อช่องปริวรรต" : "↕ ขยายช่องใหญ่";
        return;
      }
      if (e.target.id === "singleTranscriptionBox") {
        const lastIdx = Math.max(0, state.editorLines.length - 1);
        setActiveLine(lastIdx, true, (state.editorLines[lastIdx] || "").length);
        return;
      }
      const mergeUpBtn = e.target.closest("button[data-merge-line-up]");
      if (mergeUpBtn) {
        mergeLineIntoPrev(Number(mergeUpBtn.dataset.mergeLineUp));
        return;
      }
      if (e.target.id === "btnAddNewLine") {
        syncAllEditableLinesToState();
        const prevIdx = state.activeLineIndex;
        const prevGuide = getGuideForLine(prevIdx);
        state.editorLines.push("");
        state.lineHighlights.push([]);
        state.lineGuides.push({
          x: prevGuide.x,
          w: prevGuide.w,
          y: Math.min(82, prevGuide.y + Math.max(12, prevGuide.h)),
          h: prevGuide.h
        });
        const newIdx = state.editorLines.length - 1;
        state.activeLineIndex = newIdx;
        renderEditorLineRows(document.getElementById("pe_font")?.value || "pali-thai-serif");
        setActiveLine(newIdx, true, 0);
        return;
      }
      if (e.target.id === "btnSplitAtCursor") {
        const i = state.activeLineIndex;
        const el = document.querySelector(`.trans-line-input[data-line-idx="${i}"]`);
        const cur = el ? extractLineDataFromEditable(el) : { text: state.editorLines[i] || "", highlights: state.lineHighlights[i] || [] };
        const off = el ? (getSelectionOffsetsInElement(el) || { start: cur.text.length, end: cur.text.length }) : { start: cur.text.length, end: cur.text.length };
        const pos = off.start;
        const [hlLeft, hlRight] = splitHighlightSpans(cur.highlights, pos, cur.text.length);
        state.editorLines[i] = cur.text.slice(0, pos);
        state.editorLines.splice(i + 1, 0, cur.text.slice(off.end));
        state.lineHighlights[i] = hlLeft;
        state.lineHighlights.splice(i + 1, 0, hlRight);
        const curGuide = getGuideForLine(i);
        state.lineGuides.splice(i + 1, 0, {
          x: curGuide.x,
          w: curGuide.w,
          y: Math.min(82, curGuide.y + Math.max(12, curGuide.h)),
          h: curGuide.h
        });
        state.activeLineIndex = i + 1;
        renderEditorLineRows(document.getElementById("pe_font")?.value || "pali-thai-serif");
        setActiveLine(i + 1, true, 0);
        return;
      }
      const focusLineBtn = e.target.closest("[data-focus-line]");
      if (focusLineBtn) {
        setActiveLine(Number(focusLineBtn.dataset.focusLine), true);
        return;
      }
      const readerLineRow = e.target.closest(".reader-line-row");
      if (readerLineRow) {
        setActiveLine(Number(readerLineRow.dataset.lineIdx), false);
        return;
      }
      const moveLineBtn = e.target.closest("button[data-move-line]");
      if (moveLineBtn) {
        syncAllEditableLinesToState();
        const dir = moveLineBtn.dataset.moveLine;
        const idx = Number(moveLineBtn.dataset.lineIdx);
        const target = dir === "up" ? idx - 1 : idx + 1;
        if (target < 0 || target >= state.editorLines.length) return;
        [state.editorLines[idx], state.editorLines[target]] = [state.editorLines[target], state.editorLines[idx]];
        [state.lineHighlights[idx], state.lineHighlights[target]] = [state.lineHighlights[target] || [], state.lineHighlights[idx] || []];
        state.activeLineIndex = target;
        renderEditorLineRows(document.getElementById("pe_font")?.value || "pali-thai-serif");
        setActiveLine(target, true);
        return;
      }
      const delLineBtn = e.target.closest("button[data-delete-line]");
      if (delLineBtn) {
        syncAllEditableLinesToState();
        const idx = Number(delLineBtn.dataset.deleteLine);
        if (state.editorLines.length <= 1) {
          state.editorLines[0] = "";
          state.lineHighlights[0] = [];
          state.activeLineIndex = 0;
        } else {
          state.editorLines.splice(idx, 1);
          state.lineHighlights.splice(idx, 1);
          state.lineGuides.splice(idx, 1);
          state.activeLineIndex = Math.max(0, idx - 1);
        }
        renderEditorLineRows(document.getElementById("pe_font")?.value || "pali-thai-serif");
        setActiveLine(state.activeLineIndex, true);
        return;
      }
      // Pin/Unpin Top Image Viewer in-place (preserves unsaved editor text)
      if (e.target.id === "btnImgPin") {
        state.pinImageTop = !state.pinImageTop;
        const pane = document.getElementById("imageViewerPane");
        if (pane) pane.classList.toggle("is-pinned", state.pinImageTop);
        e.target.classList.toggle("active", state.pinImageTop);
        e.target.textContent = state.pinImageTop ? "ปักหมุดอยู่" : "ปักหมุด";
        return;
      }
      // Toggle Tall Image Viewer Height
      if (e.target.id === "btnImgTall") {
        state.imageTall = !state.imageTall;
        const vp = document.getElementById("imageViewportEl");
        if (vp) vp.classList.toggle("is-tall", state.imageTall);
        e.target.classList.toggle("active", state.imageTall);
        e.target.textContent = state.imageTall ? "ย่อกรอบภาพ" : "⛶ ขยายสูง";
        return;
      }
      // Zoom Preset Buttons (100% / 250% / 400% / 600%)
      const zoomPresetBtn = e.target.closest("button[data-zoom-preset]");
      if (zoomPresetBtn) {
        state.imageZoom = Number(zoomPresetBtn.dataset.zoomPreset) || 100;
        if (state.imageZoom === 100) state.imageRotate = 0;
        applyImageZoomDOM();
        return;
      }
      // Image Viewer Zoom / Rotate Controls (up to 800% — updates DOM in-place)
      if (["btnImgZoomOut", "btnImgZoomIn", "btnImgReset", "btnImgRotate"].includes(e.target.id)) {
        const step = state.imageZoom >= 200 ? 50 : 25;
        if (e.target.id === "btnImgZoomOut") state.imageZoom = Math.max(50, state.imageZoom - step);
        else if (e.target.id === "btnImgZoomIn") state.imageZoom = Math.min(800, state.imageZoom + step);
        else if (e.target.id === "btnImgReset") { state.imageZoom = 100; state.imageRotate = 0; }
        else if (e.target.id === "btnImgRotate") state.imageRotate = (state.imageRotate + 90) % 360;
        applyImageZoomDOM();
        return;
      }
      // Change document publish status
      const docStBtn = e.target.closest("button[data-doc-status]");
      if (docStBtn) {
        try {
          await api.request("PATCH", `/documents/${state.activeDoc.id}/status`, { body: { status: docStBtn.dataset.docStatus } });
          toast("อัปเดตสถานะเอกสารเรียบร้อย", "success");
          await openDocumentDetail(state.activeDoc.id, state.activePageId, state.pageMode);
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }
      // Soft Delete document
      if (e.target.id === "btnDetailSoftDelete") {
        if (!confirm(`ยืนยันลบเอกสาร ${state.activeDoc.document_code} แบบ Soft Delete?`)) return;
        try {
          await api.request("DELETE", `/documents/${state.activeDoc.id}`);
          toast("ลบเอกสารแบบ Soft Delete แล้ว (Admin สามารถกู้คืนได้)", "success");
          switchView("catalog");
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }
      // Reorder pages
      const reorderBtn = e.target.closest("button[data-reorder-dir]");
      if (reorderBtn) {
        e.stopPropagation();
        const dir = reorderBtn.dataset.reorderDir;
        const idx = Number(reorderBtn.dataset.pageIdx);
        const pages = [...(state.activeDoc.pages || [])];
        const swapWith = dir === "up" ? idx - 1 : idx + 1;
        if (swapWith < 0 || swapWith >= pages.length) return;
        [pages[idx], pages[swapWith]] = [pages[swapWith], pages[idx]];
        try {
          await api.request("PUT", `/documents/${state.activeDoc.id}/pages/reorder`, {
            body: { page_ids: pages.map((p) => p.id) }
          });
          toast("จัดเรียงลำดับหน้าเรียบร้อย", "success");
          await openDocumentDetail(state.activeDoc.id, state.activePageId, state.pageMode);
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }
      // Select page (with on-demand Scripture API Contents loading)
      const pageSel = e.target.closest("[data-select-page]");
      if (pageSel && !pageSel.disabled) {
        state.isCreatingNewPage = false;
        state.activePageId = pageSel.dataset.selectPage;
        if (document.activeElement && typeof document.activeElement.blur === "function") {
          document.activeElement.blur();
        }
        await ensureActivePageContentsLoaded();
        const p = getActivePage();
        if (p && p.font_family_hint) state.readerFont = p.font_family_hint;
        renderPagesSidebar();
        renderTranscriptionPanel();
        return;
      }
      // Reader Font Size
      if (e.target.id === "btnFontMinus") {
        state.readerFontSize = Math.max(14, state.readerFontSize - 2);
        renderTranscriptionPanel();
        return;
      }
      if (e.target.id === "btnFontPlus") {
        state.readerFontSize = Math.min(32, state.readerFontSize + 2);
        renderTranscriptionPanel();
        return;
      }
      // Special Character Insert into active contenteditable transcription line
      const charBtn = e.target.closest("button[data-insert-char]");
      if (charBtn) {
        const ch = charBtn.dataset.insertChar;
        const el =
          state.lastFocusedTextarea ||
          document.querySelector(`.trans-line-input[data-line-idx="${state.activeLineIndex}"]`);
        if (el) {
          const i = Number(el.dataset.lineIdx ?? state.activeLineIndex);
          const cur = extractLineDataFromEditable(el);
          const off = getSelectionOffsetsInElement(el) || { start: cur.text.length, end: cur.text.length };
          const nextText = cur.text.slice(0, off.start) + ch + cur.text.slice(off.end);
          const delta = ch.length - (off.end - off.start);
          const nextHl = cur.highlights.map((s) => {
            if (s.end <= off.start) return s;
            if (s.start >= off.end) return { start: s.start + delta, end: s.end + delta, color: s.color };
            return { start: Math.min(s.start, off.start), end: Math.max(off.start + ch.length, s.end + delta), color: s.color };
          });
          state.editorLines[i] = nextText;
          state.lineHighlights[i] = normalizeHighlightSpans(nextHl, nextText.length);
          el.innerHTML = renderLineWithHighlights(nextText, state.lineHighlights[i]);
          el.focus();
          setSelectionOffsetsInElement(el, off.start + ch.length);
        }
        return;
      }
      // Cancel new page
      if (e.target.id === "btnCancelNewPage") {
        state.isCreatingNewPage = false;
        state.pageMode = "read";
        renderPagesSidebar();
        renderTranscriptionPanel();
        return;
      }
      // Delete page
      if (e.target.id === "btnDeletePage") {
        const p = getActivePage();
        if (!p || !confirm(`ยืนยันลบหน้า "${p.original_page_label}"?`)) return;
        try {
          await api.request("DELETE", `/pages/${p.id}`);
          toast("ลบหน้าปริวรรตแล้ว", "success");
          await openDocumentDetail(state.activeDoc.id, null, "read");
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }
      // Reviewer Approve / Request Revision
      const revBtn = e.target.closest("button[data-review-action]");
      if (revBtn) {
        const p = getActivePage();
        const newStatus = revBtn.dataset.reviewAction;
        const comment = (document.getElementById("rev_comment")?.value || "").trim();
        try {
          await api.request("PATCH", `/pages/${p.id}/status`, {
            body: { status: newStatus, review_comment: comment }
          });
          toast(newStatus === "approved" ? "อนุมัติหน้าปริวรรตเรียบร้อย" : "ส่งกลับแก้ไขพร้อมบันทึกความเห็นแล้ว", "success");
          await openDocumentDetail(state.activeDoc.id, p.id, "read");
        } catch (err) {
          toast(err.message, "error");
        }
      }
    });

    // Prevent losing text selection when clicking Highlight / Special Char toolbar buttons
    document.getElementById("view-detail").addEventListener("mousedown", (e) => {
      const hlBtn = e.target.closest("button[data-hl-color]");
      if (hlBtn) {
        e.preventDefault();
        const color = hlBtn.dataset.hlColor === "clear" ? null : hlBtn.dataset.hlColor;
        applyHighlightToSelection(color);
        return;
      }
      const clearLineBtn = e.target.closest("button[data-hl-clear-line]");
      if (clearLineBtn) {
        e.preventDefault();
        const i = state.activeLineIndex;
        const el = document.querySelector(`.trans-line-input[data-line-idx="${i}"]`);
        if (el) {
          const cur = extractLineDataFromEditable(el);
          state.editorLines[i] = cur.text;
          state.lineHighlights[i] = [];
          el.innerHTML = renderLineWithHighlights(cur.text, []);
          el.focus();
          toast(`ล้างไฮไลท์ทั้งหมดในบรรทัดที่ ${i + 1} แล้ว`, "info");
        }
        return;
      }
      if (e.target.closest("button[data-insert-char]") || e.target.closest("button[data-insert-fn-ref]")) {
        e.preventDefault();
      }
    });

    // Live footnote count update & Zoom Range Slider on input
    document.getElementById("view-detail").addEventListener("input", (e) => {
      if (e.target.id === "imgZoomSlider") {
        state.imageZoom = Number(e.target.value) || 100;
        applyImageZoomDOM();
        return;
      }
      if (e.target.matches("#footnotesEditorList input[data-fn-field]")) {
        syncFootnotesFromDOM();
        const filled = state.editorFootnotes.filter((f) => f.word || f.note).length;
        const badge = document.getElementById("footnotesCountBadge");
        if (badge) badge.textContent = `กรอกแล้ว ${filled} / ${state.editorFootnotes.length} ช่อง (เพิ่มได้ไม่จำกัด)`;
      }
    });

    // Ctrl + Mouse Wheel smooth zoom inside palm-leaf viewer (50% - 800%)
    document.getElementById("view-detail").addEventListener("wheel", (e) => {
      if (!e.ctrlKey || !e.target.closest("#imageViewportWrap")) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 30 : -30;
      state.imageZoom = Math.max(50, Math.min(800, state.imageZoom + delta));
      applyImageZoomDOM();
    }, { passive: false });

    // Reader Toolbar Change & Editor Font/Image Preview Change
    document.getElementById("view-detail").addEventListener("change", (e) => {
      if (e.target.id === "readerFontSelect") {
        state.readerFont = e.target.value;
        renderTranscriptionPanel();
      } else if (e.target.id === "chkShowImage") {
        state.showImagePane = e.target.checked;
        if (state.pageMode === "edit") {
          syncAllEditableLinesToState();
          renderPageEditorForm(state.isCreatingNewPage ? null : getActivePage(), true);
        } else {
          renderTranscriptionPanel();
        }
      } else if (e.target.id === "chkShowHighlights") {
        state.showHighlights = e.target.checked;
        renderTranscriptionPanel();
      } else if (e.target.id === "chkFocusLineMode") {
        state.focusLineMode = e.target.checked;
        const editBox = document.getElementById("singleTranscriptionBox");
        if (editBox) editBox.classList.toggle("focus-mode", state.focusLineMode);
        const readBox = document.getElementById("readerLinesWrap");
        if (readBox) readBox.classList.toggle("focus-mode", state.focusLineMode);
      } else if (e.target.id === "chkNotes") {
        state.showNotes = e.target.checked;
        renderTranscriptionPanel();
      } else if (e.target.id === "pe_font") {
        document.querySelectorAll(".trans-line-input").forEach((el) => {
          el.className = `trans-line-input trans-line-editable font-${e.target.value}`;
        });
      } else if (e.target.id === "pe_image_url") {
        const cur = getActivePage();
        if (cur && !state.isCreatingNewPage) {
          syncAllEditableLinesToState();
          cur.original_page_label = document.getElementById("pe_label")?.value || cur.original_page_label;
          cur.translation_notes = document.getElementById("pe_notes")?.value || "";
          cur.font_family_hint = document.getElementById("pe_font")?.value || cur.font_family_hint;
          cur.image_url = e.target.value || null;
          renderPageEditorForm(cur, true);
        }
      }
    });

    // Save / Submit Transcription Page Form
    document.getElementById("view-detail").addEventListener("submit", async (e) => {
      if (e.target.id !== "pageEditorForm") return;
      e.preventDefault();
      syncAllEditableLinesToState();
      syncFootnotesFromDOM();
      const submitter = e.submitter;
      const intent = submitter ? submitter.dataset.submitIntent : "save";

      const unifiedText = state.editorLines.join("\n").trim();
      if (!unifiedText) {
        toast("กรุณาพิมพ์ข้อความปริวรรตอย่างน้อย 1 บรรทัด", "error");
        setActiveLine(0, true);
        return;
      }

      const customImg = (document.getElementById("pe_image_url_custom")?.value || "").trim();
      const selectedImg = (document.getElementById("pe_image_url")?.value || "").trim();
      const finalImageUrl = customImg || selectedImg;
      const validFootnotes = state.editorFootnotes.filter((f) => (f.word || "").trim() || (f.note || "").trim());

      const payload = {
        original_page_label: document.getElementById("pe_label").value,
        image_url: finalImageUrl,
        page_order: Number(document.getElementById("pe_order").value) || 1,
        font_family_hint: document.getElementById("pe_font").value,
        normalized_text: unifiedText,
        line_guides: state.lineGuides,
        line_highlights: state.lineHighlights,
        footnotes: validFootnotes,
        translation_notes: formatFootnotesPlainText(validFootnotes),
        scripture_page: {
          Section: (document.getElementById("pe_section")?.value || "").trim(),
          Caption: (document.getElementById("pe_caption")?.value || "").trim()
        }
      };

      try {
        let savedPage;
        if (state.isCreatingNewPage) {
          payload.status = intent === "submit_review" ? "pending_review" : "in_progress";
          const res = await api.request("POST", `/documents/${state.activeDoc.id}/pages`, { body: payload });
          savedPage = res.data;
          toast("เพิ่มหน้าปริวรรตใหม่เรียบร้อย", "success");
        } else {
          const cur = getActivePage();
          const res = await api.request("PUT", `/pages/${cur.id}`, { body: payload });
          savedPage = res.data;
          if (intent === "submit_review") {
            await api.request("PATCH", `/pages/${cur.id}/status`, { body: { status: "pending_review" } });
            toast("บันทึกและส่งหน้าปริวรรตเข้าคิวตรวจทานแล้ว", "success");
          } else {
            toast("บันทึกการแก้ไขหน้าปริวรรตแล้ว (เก็บเวอร์ชันใหม่เรียบร้อย)", "success");
          }
        }
        state.isCreatingNewPage = false;
        await openDocumentDetail(state.activeDoc.id, savedPage.id, "read");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    // Review Queue Open Action
    document.getElementById("view-review-queue").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-open-review-doc]");
      if (!btn) return;
      openDocumentDetail(btn.dataset.openReviewDoc, btn.dataset.openReviewPage, "edit");
    });

    // Export Word / Print Booklet Modal Events
    document.getElementById("btnCloseExportModal")?.addEventListener("click", closeExportModal);
    document.getElementById("exportModal")?.addEventListener("click", (e) => {
      if (e.target.id === "exportModal") closeExportModal();
    });
    document.getElementById("exp_scope")?.addEventListener("change", updateExportRangeUI);
    document.getElementById("exp_page_from")?.addEventListener("change", updateExportRangeUI);
    document.getElementById("exp_page_to")?.addEventListener("change", updateExportRangeUI);
    document.getElementById("btnRunExportWord")?.addEventListener("click", runExportWord);
    document.getElementById("btnRunPrintBooklet")?.addEventListener("click", runPrintBooklet);

    // Scripture API Integration Settings
    document.getElementById("int_auth_type")?.addEventListener("change", toggleIntegrationAuthFields);
    document.getElementById("btnTestScriptureApi")?.addEventListener("click", testScriptureIntegration);
    document.getElementById("integrationForm")?.addEventListener("submit", saveIntegrationSettings);

    // Audit & Reset Demo
    document.getElementById("btnRefreshAudit").addEventListener("click", loadAuditLogs);
    document.getElementById("btnResetDemo").addEventListener("click", async () => {
      if (!confirm("รีเซ็ตข้อมูลทั้งหมดกลับไปเป็นชุดตัวอย่างเริ่มต้น (MS-TH-0001, MS-LN-0002)?")) return;
      await api.request("POST", "/demo/reset");
      toast("รีเซ็ตข้อมูลตัวอย่างเรียบร้อยแล้ว", "success");
      switchView("catalog");
    });
  }

  // --- Bootstrap ---
  async function init() {
    bindEvents();
    await api.detectMode();
    await loadIntegrationStatus();
    await loadAuthConfig();

    await api.restoreSession();
    applyRoleVisibility();
    applyMenuAutoHide();
    await loadMetadataOptions();
    await loadMediaFolders();
    await loadCatalog();
  }

  init();
})();
