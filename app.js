// スマート古物管理台帳 スマホ版PWA（Android / iPhone）
// IndexedDB オフライン保存 ＋ 端末別JSONL ＋ Googleドライブ appDataFolder 同期

const SE = window.KobutsuSyncEngine;
const GD = window.KobutsuGDriveSync;
const CFG = window.KOBUTSU_PWA_CONFIG || { GOOGLE_WEB_CLIENT_ID: "" };
const KOBUTSU_CATEGORIES = SE.KOBUTSU_CATEGORIES;

const DB_NAME = "SmartKobutsuPWA_V2";
const DB_VERSION = 1;

let db = null;
let deviceId = "";
let allEvents = [];
let appData = SE.createEmptyState();

let googleEmail = "";
let lastSyncAt = "";
let customClientId = "";
let isAuthenticated = false;
let targetDeleteId = null;
let listDisplayMode = window.innerWidth < 768 ? "card" : "table";
let isSyncing = false;
let autoSyncTimer = null;

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ==================== 体験版・ライセンス（アンロック）管理 ====================
function getLicenseInfo() {
  return SE.getLicenseStatus(appData);
}

function renderLicenseUI() {
  const info = getLicenseInfo();
  const banner = document.getElementById("trial-banner");
  const bannerText = document.getElementById("trial-banner-text");
  const card = document.getElementById("settings-license-card");
  const badge = document.getElementById("license-status-badge");
  const desc = document.getElementById("license-status-desc");
  const unlockBox = document.getElementById("settings-unlock-box");
  const unlockedInfo = document.getElementById("license-unlocked-info");
  const unlockedDetail = document.getElementById("license-unlocked-detail");
  const unlockedCode = document.getElementById("license-unlocked-code");

  if (banner && bannerText) {
    if (info.isTrial) {
      banner.classList.remove("hidden");
      if (info.remainingCount > 0) {
        bannerText.textContent = `体験版：あと ${info.remainingCount} 件登録できます（現在 ${info.usedCount}/${info.maxRecords} 件・サンプル含む）`;
      } else {
        bannerText.textContent = `体験版：登録上限（${info.maxRecords}件）に達しました。新規登録にはアンロックが必要です`;
      }
    } else {
      banner.classList.add("hidden");
    }
  }

  if (card && badge && desc && unlockBox && unlockedInfo) {
    if (info.unlocked) {
      card.className = "bg-emerald-50 rounded-xl border border-emerald-200 shadow-sm p-5 space-y-4";
      badge.textContent = "製品版（アンロック済）";
      badge.className = "text-[11px] bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-bold";
      desc.textContent = "製品版としてアンロック済みです。登録件数の制限なくご利用いただけます（クラウド同期で他端末にも自動反映されます）。";
      unlockBox.classList.add("hidden");
      unlockedInfo.classList.remove("hidden");
      if (unlockedDetail) {
        unlockedDetail.textContent = info.unlockedAt
          ? `製品版（無制限）有効化済（${info.unlockedAt}）`
          : "製品版（登録件数無制限）として有効化されています。";
      }
      if (unlockedCode && info.unlockedCode) {
        unlockedCode.textContent = `${info.unlockedCode.slice(0, 8)}-****-****`;
      }
    } else if (info.grandfathered) {
      card.className = "bg-emerald-50 rounded-xl border border-emerald-200 shadow-sm p-5 space-y-4";
      badge.textContent = "無制限（既存データ利用）";
      badge.className = "text-[11px] bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-bold";
      desc.textContent = "すでに10件を超える既存データがあるため、体験版制限の対象外として引き続き無制限でご利用いただけます。";
      unlockBox.classList.add("hidden");
      unlockedInfo.classList.remove("hidden");
      if (unlockedDetail) {
        unlockedDetail.textContent = "既存ユーザーとして制限対象外（登録件数無制限）になっています。";
      }
      if (unlockedCode) unlockedCode.textContent = "";
    } else {
      card.className = "bg-amber-50 rounded-xl border border-amber-200 shadow-sm p-5 space-y-4";
      badge.textContent = info.remainingCount > 0
        ? `体験版（あと${info.remainingCount}件）`
        : "体験版（上限到達）";
      badge.className = "text-[11px] bg-amber-100 text-amber-900 px-2.5 py-0.5 rounded-full font-bold";
      desc.textContent = `現在は体験版です（サンプルを含めて合計${info.maxRecords}件まで登録可能・現在 ${info.usedCount}件）。アンロックコードを入力するとサンプルデータのみ自動削除され、ご自身のデータは残したまま無制限になります。`;
      unlockBox.classList.remove("hidden");
      unlockedInfo.classList.add("hidden");
    }
  }
}

function openUnlockModal(limitReached) {
  const modal = document.getElementById("unlock-modal");
  const title = document.getElementById("unlock-modal-title");
  const desc = document.getElementById("unlock-modal-desc");
  const input = document.getElementById("modal-unlock-code");
  const err = document.getElementById("modal-unlock-error");
  if (!modal) return;

  const info = getLicenseInfo();
  if (limitReached) {
    title.textContent = `体験版の登録上限（${info.maxRecords}件）に達しました`;
    desc.textContent = `体験版ではサンプルを含めて${info.maxRecords}件まで新規登録できます。既存データの閲覧・編集・払出しは引き続きご利用いただけます。制限を解除するには、以下の販売ページでアンロックコードを取得してご入力ください。`;
  } else {
    title.textContent = "製品版へのアンロック（制限解除）";
    desc.textContent = `現在は体験版（あと ${info.remainingCount} 件登録可能）です。アンロックコードを入力すると、初期サンプルデータのみ自動削除され、ご自身のデータは残ったまま無制限でご利用いただけます。`;
  }

  if (input) input.value = "";
  if (err) {
    err.textContent = "";
    err.classList.add("hidden");
  }
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  lucide.createIcons();
  if (input) input.focus();
}

function closeUnlockModal() {
  const modal = document.getElementById("unlock-modal");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

async function submitUnlockCode(source) {
  const isModal = source === "modal";
  const input = document.getElementById(isModal ? "modal-unlock-code" : "settings-unlock-code");
  const errEl = document.getElementById(isModal ? "modal-unlock-error" : "settings-unlock-error");
  if (!input) return;

  const raw = input.value.trim();
  const check = SE.verifyUnlockCode(raw);
  if (!check.valid) {
    if (errEl) {
      errEl.textContent = "アンロックコードが正しくありません。ハイフンや文字の入力誤りがないかご確認ください。";
      errEl.classList.remove("hidden");
    }
    showToast("アンロックコードが正しくありません", "error");
    return;
  }

  if (errEl) {
    errEl.textContent = "";
    errEl.classList.add("hidden");
  }

  const beforeSamples = getLicenseInfo().sampleCount;
  await appendAndApplyEvent(
    "LICENSE_UNLOCK",
    "SYSTEM-LICENSE",
    { code: check.normalized, unlockedAt: getNowString(), removeSamples: true },
    "製品版アンロック"
  );

  input.value = "";
  closeUnlockModal();
  renderLicenseUI();
  renderRecords();
  renderAuditLogs();
  const sampleMsg = beforeSamples > 0 ? `サンプルデータ（${beforeSamples}件）を削除し、` : "";
  showToast(`製品版にアンロックしました！${sampleMsg}件数制限を解除しました`);
}

// ==================== IndexedDB ラッパー ====================
function openDatabase() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const idb = e.target.result;
      if (!idb.objectStoreNames.contains("deviceFiles")) {
        idb.createObjectStore("deviceFiles", { keyPath: "name" });
      }
      if (!idb.objectStoreNames.contains("meta")) {
        idb.createObjectStore("meta", { keyPath: "key" });
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

function idbGet(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function detectMobilePrefix() {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "and";
  return "web";
}

async function initDeviceMeta() {
  const devRow = await idbGet("meta", "deviceId");
  if (devRow && devRow.value) {
    deviceId = devRow.value;
  } else {
    const rand = Math.random().toString(16).slice(2, 10);
    deviceId = `${detectMobilePrefix()}-${rand}`;
    await idbPut("meta", { key: "deviceId", value: deviceId });
  }

  const emailRow = await idbGet("meta", "googleEmail");
  if (emailRow) googleEmail = emailRow.value || "";

  const lastRow = await idbGet("meta", "lastSyncAt");
  if (lastRow) lastSyncAt = lastRow.value || "";

  const cidRow = await idbGet("meta", "customClientId");
  if (cidRow) customClientId = cidRow.value || "";
}

function getMyFileName() {
  return `dev_${deviceId}.jsonl`;
}

async function loadAllEventsFromDB() {
  const rows = await idbGetAll("deviceFiles");
  const merged = [];
  rows.forEach(row => {
    const evs = SE.parseJsonl(row.content || "");
    for (let i = 0; i < evs.length; i++) merged.push(evs[i]);
  });

  if (merged.length === 0) {
    const sample = SE.createDefaultSampleSnapshot();
    const initEv = SE.makeEvent(deviceId, sample.currentStaff, "SNAPSHOT_IMPORT", "", sample, "initial_sample");
    allEvents = [initEv];
    rebuildState();
    await appendEventToMyFile(initEv);
  } else {
    allEvents = merged;
    rebuildState();
  }
}

function rebuildState() {
  const prevStaff = appData ? appData.currentStaff : null;
  appData = SE.replayEvents(allEvents);
  if (prevStaff && appData.staffList.some(s => s.name === prevStaff)) {
    appData.currentStaff = prevStaff;
  }
  const savedStaff = localStorage.getItem("KOBUTSU_PWA_PREFERRED_STAFF");
  if (savedStaff && appData.staffList.some(s => s.name === savedStaff)) {
    appData.currentStaff = savedStaff;
  }
}

async function appendEventToMyFile(ev) {
  const myName = getMyFileName();
  const row = await idbGet("deviceFiles", myName);
  const prev = row && row.content ? row.content : "";
  const next = prev + JSON.stringify(ev) + "\n";
  await idbPut("deviceFiles", { name: myName, content: next, updatedAt: Date.now() });
}

async function appendAndApplyEvent(type, recordId, payload, reason) {
  const ev = SE.makeEvent(deviceId, appData.currentStaff, type, recordId, payload, reason);
  allEvents.push(ev);
  rebuildState();
  await appendEventToMyFile(ev);
  scheduleAutoCloudSync();
}

// ==================== Googleドライブ appDataFolder 同期 ====================
function getEffectiveClientId() {
  return (CFG.GOOGLE_WEB_CLIENT_ID || "").trim() || customClientId;
}

function isGoogleConnected() {
  return Boolean(googleEmail || GD.loadSessionToken());
}

function renderSyncUI() {
  const devEl = document.getElementById("sync-device-id");
  const emailEl = document.getElementById("sync-account-email");
  const lastEl = document.getElementById("sync-last-time");
  const pill = document.getElementById("sync-badge-pill");
  const actDisc = document.getElementById("sync-actions-disconnected");
  const actConn = document.getElementById("sync-actions-connected");
  const headerBtn = document.getElementById("header-sync-btn");
  const headerLabel = document.getElementById("header-sync-label");
  const devWrapper = document.getElementById("sync-dev-config-wrapper");

  if (devEl) devEl.textContent = deviceId;
  const devCount = (appData._deviceIds && appData._deviceIds.length) ? appData._deviceIds.length : 1;

  if (isGoogleConnected()) {
    if (emailEl) emailEl.textContent = googleEmail || "Googleアカウント連携済";
    if (lastEl) lastEl.textContent = `${lastSyncAt || "未同期"}（${devCount}端末のログ）`;
    if (pill) {
      pill.textContent = "Googleドライブ同期ON";
      pill.className = "text-[11px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold";
    }
    if (actDisc) actDisc.classList.add("hidden");
    if (actConn) actConn.classList.remove("hidden");
    if (headerBtn) {
      headerBtn.className = "bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0";
    }
    if (headerLabel) headerLabel.textContent = isSyncing ? "同期中..." : "今すぐ同期";
  } else {
    if (emailEl) emailEl.textContent = "未連携（このスマホ内のみ保存）";
    if (lastEl) lastEl.textContent = `ローカルのみ（${devCount}端末のログ）`;
    if (pill) {
      pill.textContent = "未連携（オフラインのみ）";
      pill.className = "text-[11px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full font-bold";
    }
    if (actDisc) actDisc.classList.remove("hidden");
    if (actConn) actConn.classList.add("hidden");
    if (headerBtn) {
      headerBtn.className = "bg-slate-800 hover:bg-slate-700/40 text-slate-300 border border-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0";
    }
    if (headerLabel) headerLabel.textContent = "PC同期設定";
  }

  if (devWrapper) {
    if ((CFG.GOOGLE_WEB_CLIENT_ID || "").trim()) {
      devWrapper.classList.add("hidden");
    } else {
      devWrapper.classList.remove("hidden");
      const cidInput = document.getElementById("input-google-client-id");
      if (cidInput && !cidInput.value && customClientId) {
        cidInput.value = customClientId;
      }
    }
  }
}

function handleHeaderSyncClick() {
  if (isGoogleConnected()) {
    syncGoogleNow(false);
  } else {
    switchTab("settings");
  }
}

function toggleDevSyncConfig() {
  document.getElementById("sync-dev-config-box").classList.toggle("hidden");
}

async function saveGoogleSyncConfig() {
  const val = document.getElementById("input-google-client-id").value.trim();
  if (!val) {
    showToast("Google OAuth WebクライアントIDを入力してください", "error");
    return;
  }
  customClientId = val;
  await idbPut("meta", { key: "customClientId", value: customClientId });
  renderSyncUI();
  showToast("設定を保存しました。「Googleアカウントで同期をONにする」を押してください");
}

function connectGoogleSync() {
  if (!navigator.onLine) {
    showToast("オフラインです。ネット接続時に連携してください", "error");
    return;
  }
  const cid = getEffectiveClientId();
  if (!cid) {
    document.getElementById("sync-dev-config-wrapper").classList.remove("hidden");
    document.getElementById("sync-dev-config-box").classList.remove("hidden");
    showToast("テスト時は下のWebクライアントIDを入力してください", "error");
    return;
  }
  // 認証中フラグ（戻り時に自動ログイン復帰しやすくする）
  sessionStorage.setItem("KOBUTSU_WAS_AUTH", isAuthenticated ? "1" : "0");
  GD.startOAuthLogin(cid, googleEmail || "");
}

async function syncGoogleNow(silent) {
  if (isSyncing) return;
  if (!navigator.onLine) {
    if (!silent) showToast("オフラインのため保留しました（データは端末内に安全保存済）");
    return;
  }

  const tok = GD.loadSessionToken();
  if (!tok) {
    if (!silent) {
      connectGoogleSync();
    }
    return;
  }

  isSyncing = true;
  renderSyncUI();
  try {
    const myRow = await idbGet("deviceFiles", getMyFileName());
    const myContent = myRow ? myRow.content : "";

    const res = await GD.syncWithAppDataFolder(
      tok.accessToken,
      deviceId,
      myContent,
      async (peerFileName, peerContent) => {
        await idbPut("deviceFiles", { name: peerFileName, content: peerContent, updatedAt: Date.now() });
      }
    );

    lastSyncAt = SE.formatNowLocal(new Date());
    await idbPut("meta", { key: "lastSyncAt", value: lastSyncAt });

    await loadAllEventsFromDB();
    renderStaffSelectors();
    renderRecords();
    renderAuditLogs();
    renderLicenseUI();
    updateAuthSettingsDisplay();
    if (!silent) {
      showToast(`Googleドライブと同期しました（受信 ${res.pulledFiles}端末分）`);
    }
  } catch (e) {
    if (e && e.code === "TOKEN_EXPIRED") {
      if (!silent) connectGoogleSync();
    } else if (!silent) {
      showToast("同期に失敗しました: " + (e.message || ""), "error");
    }
  } finally {
    isSyncing = false;
    renderSyncUI();
  }
}

function scheduleAutoCloudSync() {
  if (!GD.loadSessionToken() || !navigator.onLine) return;
  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => syncGoogleNow(true), 2500);
}

async function disconnectGoogleSync() {
  if (!confirm("Googleドライブ同期を解除しますか？（このスマホ内の台帳データは消えません）")) return;
  GD.clearSessionToken();
  googleEmail = "";
  lastSyncAt = "";
  await idbPut("meta", { key: "googleEmail", value: "" });
  await idbPut("meta", { key: "lastSyncAt", value: "" });
  renderSyncUI();
  showToast("Googleドライブ同期を解除しました");
}

// ==================== UI共通処理 ====================
function setListDisplayMode(mode) {
  listDisplayMode = mode;
  const cardContainer = document.getElementById("records-card-container");
  const tableContainer = document.getElementById("records-table-container");
  const btnCard = document.getElementById("btn-view-card");
  const btnTable = document.getElementById("btn-view-table");

  if (mode === "card") {
    cardContainer.classList.remove("hidden");
    tableContainer.classList.add("hidden");
    btnCard.className = "flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition bg-white text-slate-900 shadow-xs";
    btnTable.className = "flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition text-slate-600 hover:text-slate-900";
  } else {
    cardContainer.classList.add("hidden");
    tableContainer.classList.remove("hidden");
    btnTable.className = "flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition bg-white text-slate-900 shadow-xs";
    btnCard.className = "flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition text-slate-600 hover:text-slate-900";
  }
  lucide.createIcons();
}

function togglePasswordVisibility(inputId) {
  const input = document.getElementById(inputId);
  if (input) input.type = input.type === "password" ? "text" : "password";
}

function switchAuthView(view) {
  const loginCard = document.getElementById("login-card");
  const pwCard = document.getElementById("change-pw-card");
  document.getElementById("login-error-box").classList.add("hidden");
  document.getElementById("pw-change-error-box").classList.add("hidden");

  if (view === "change-pw") {
    loginCard.classList.add("hidden");
    pwCard.classList.remove("hidden");
    document.getElementById("cp-current-id").value = appData.auth.loginId;
    document.getElementById("cp-current-pw").value = "";
    document.getElementById("cp-new-id").value = appData.auth.loginId;
    document.getElementById("cp-new-pw").value = "";
    document.getElementById("cp-new-pw-confirm").value = "";
  } else {
    pwCard.classList.add("hidden");
    loginCard.classList.remove("hidden");
  }
}

function cancelChangePassword() {
  if (isAuthenticated) {
    document.getElementById("auth-overlay").classList.add("hidden");
  }
  switchAuthView("login");
}

function openChangePasswordFromSettings() {
  document.getElementById("auth-overlay").classList.remove("hidden");
  switchAuthView("change-pw");
}

function handleLogin(e) {
  e.preventDefault();
  const inputId = document.getElementById("login-id-input").value.trim();
  const inputPw = document.getElementById("login-pw-input").value;
  const errBox = document.getElementById("login-error-box");

  if (inputId === appData.auth.loginId && inputPw === appData.auth.password) {
    isAuthenticated = true;
    errBox.classList.add("hidden");
    document.getElementById("login-pw-input").value = "";
    document.getElementById("auth-overlay").classList.add("hidden");
    updateAuthSettingsDisplay();
    showToast("ログインしました");
    if (GD.loadSessionToken()) syncGoogleNow(true);
  } else {
    errBox.classList.remove("hidden");
  }
}

async function handleChangePassword(e) {
  e.preventDefault();
  const curId = document.getElementById("cp-current-id").value.trim();
  const curPw = document.getElementById("cp-current-pw").value;
  const newId = document.getElementById("cp-new-id").value.trim();
  const newPw = document.getElementById("cp-new-pw").value;
  const confirmPw = document.getElementById("cp-new-pw-confirm").value;
  const errBox = document.getElementById("pw-change-error-box");
  const errMsg = document.getElementById("pw-change-error-msg");

  if (curId !== appData.auth.loginId || curPw !== appData.auth.password) {
    errMsg.textContent = "現在のログインIDまたは現在のパスワードが一致しません。";
    errBox.classList.remove("hidden");
    return;
  }
  if (!newId) {
    errMsg.textContent = "新しいログインIDを入力してください。";
    errBox.classList.remove("hidden");
    return;
  }
  if (newPw !== confirmPw) {
    errMsg.textContent = "新しいパスワードと確認用パスワードが一致しません。";
    errBox.classList.remove("hidden");
    return;
  }

  await appendAndApplyEvent("AUTH_CHANGE", "SYSTEM-AUTH", { loginId: newId, password: newPw }, "認証情報変更");
  errBox.classList.add("hidden");
  updateAuthSettingsDisplay();
  renderAuditLogs();
  document.getElementById("login-id-input").value = newId;
  document.getElementById("login-pw-input").value = "";
  if (isAuthenticated) {
    document.getElementById("auth-overlay").classList.add("hidden");
    switchAuthView("login");
    showToast("ログインID・パスワードを変更しました");
  } else {
    switchAuthView("login");
    showToast("パスワードを変更しました。新しいパスワードでログインしてください");
  }
}

function logoutApp() {
  isAuthenticated = false;
  document.getElementById("login-id-input").value = appData.auth.loginId;
  document.getElementById("login-pw-input").value = "";
  switchAuthView("login");
  document.getElementById("auth-overlay").classList.remove("hidden");
  showToast("画面をロックしました");
}

function updateAuthSettingsDisplay() {
  const el = document.getElementById("settings-current-login-id");
  if (el && appData.auth) el.textContent = appData.auth.loginId;
}

function getNowString() { return SE.formatNowLocal(new Date()); }
function getTodayDateString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  const bg = type === "success" ? "bg-slate-900 border-l-4 border-amber-400 text-white" : "bg-red-700 text-white";
  toast.className = `${bg} px-4 py-3 rounded-lg shadow-xl text-xs sm:text-sm font-medium flex items-center justify-between gap-2 transition-all pointer-events-auto`;
  const span = document.createElement("span");
  span.textContent = message;
  toast.appendChild(span);
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add("opacity-0", "translate-x-4");
    setTimeout(() => toast.remove(), 300);
  }, 3400);
}

// 初期化
window.onload = async function () {
  // PWA Service Worker 登録
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  initCategories();
  db = await openDatabase();
  await initDeviceMeta();

  // OAuthリダイレクト戻りをチェック
  const oauthResult = await GD.handleOAuthRedirectIfPresent();
  if (oauthResult) {
    if (oauthResult.email) {
      googleEmail = oauthResult.email;
      await idbPut("meta", { key: "googleEmail", value: googleEmail });
    }
    if (sessionStorage.getItem("KOBUTSU_WAS_AUTH") === "1") {
      isAuthenticated = true;
      document.getElementById("auth-overlay").classList.add("hidden");
    }
    sessionStorage.removeItem("KOBUTSU_WAS_AUTH");
  }

  await loadAllEventsFromDB();
  renderStaffSelectors();
  setListDisplayMode(listDisplayMode);
  renderRecords();
  renderAuditLogs();
  updateAuthSettingsDisplay();
  renderSyncUI();
  renderLicenseUI();
  document.getElementById("login-id-input").value = appData.auth.loginId;
  lucide.createIcons();

  document.getElementById("current-staff-select").addEventListener("change", (e) => {
    appData.currentStaff = e.target.value;
    localStorage.setItem("KOBUTSU_PWA_PREFERRED_STAFF", appData.currentStaff);
    showToast(`操作担当者を「${appData.currentStaff}」に切り替えました`);
  });

  if (oauthResult) {
    await syncGoogleNow(false);
  }
};

function initCategories() {
  const filterCat = document.getElementById("filter-category");
  const formCat = document.getElementById("f-category");
  KOBUTSU_CATEGORIES.forEach(cat => {
    const o1 = document.createElement("option"); o1.value = cat; o1.textContent = cat; filterCat.appendChild(o1);
    const o2 = document.createElement("option"); o2.value = cat; o2.textContent = cat; formCat.appendChild(o2);
  });
}

function renderStaffSelectors() {
  const select = document.getElementById("current-staff-select");
  select.innerHTML = "";
  appData.staffList.forEach(st => {
    const opt = document.createElement("option");
    opt.value = st.name;
    opt.className = "text-slate-900";
    opt.textContent = `${st.name} (${st.role})`;
    if (st.name === appData.currentStaff) opt.selected = true;
    select.appendChild(opt);
  });

  const container = document.getElementById("staff-list-container");
  if (container) {
    container.innerHTML = "";
    appData.staffList.forEach(st => {
      const chip = document.createElement("div");
      chip.className = "inline-flex items-center gap-2 bg-slate-100 border border-slate-300 px-3 py-1.5 rounded-lg text-xs font-medium";
      chip.innerHTML = `<span>${esc(st.name)} <span class="text-slate-500">(${esc(st.role)})</span></span>`;
      if (appData.staffList.length > 1) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "text-slate-400 hover:text-red-600";
        btn.innerHTML = '<i data-lucide="x" class="w-3.5 h-3.5"></i>';
        btn.onclick = () => removeStaff(st.id);
        chip.appendChild(btn);
      }
      container.appendChild(chip);
    });
    lucide.createIcons();
  }
}

async function addStaff() {
  const nameInput = document.getElementById("new-staff-name");
  const roleSelect = document.getElementById("new-staff-role");
  const name = nameInput.value.trim();
  if (!name) { showToast("担当者名を入力してください", "error"); return; }
  await appendAndApplyEvent("STAFF_ADD", "", { id: "st-" + Date.now(), name: name, role: roleSelect.value }, "担当者追加");
  localStorage.setItem("KOBUTSU_PWA_PREFERRED_STAFF", name);
  nameInput.value = "";
  renderStaffSelectors();
  showToast(`担当者「${name}」を追加しました`);
}

async function removeStaff(id) {
  await appendAndApplyEvent("STAFF_REMOVE", "", { id: id }, "担当者削除");
  renderStaffSelectors();
  showToast("担当者を削除しました");
}

function switchTab(tab) {
  const views = ["list", "form", "audit", "settings"];
  views.forEach(v => {
    document.getElementById(`view-${v}`).classList.add("hidden");
    const pcBtn = document.getElementById(`nav-pc-${v}`);
    if (pcBtn) pcBtn.className = "nav-btn-pc flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 border-transparent text-slate-300 hover:text-white hover:bg-slate-700/40";
    const mbBtn = document.getElementById(`nav-mb-${v}`);
    if (mbBtn) mbBtn.className = "flex flex-col items-center justify-center gap-1 text-slate-500";
  });
  document.getElementById(`view-${tab}`).classList.remove("hidden");
  const activePc = document.getElementById(`nav-pc-${tab}`);
  if (activePc) activePc.className = "nav-btn-pc flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 border-amber-500 text-amber-400 bg-slate-900/40";
  const activeMb = document.getElementById(`nav-mb-${tab}`);
  if (activeMb) activeMb.className = "flex flex-col items-center justify-center gap-1 text-amber-600 font-bold";

  if (tab === "list") renderRecords();
  if (tab === "audit") renderAuditLogs();
  if (tab === "settings") {
    renderSyncUI();
    renderLicenseUI();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function toggleDetailFilter() { document.getElementById("detail-filter-box").classList.toggle("hidden"); }
function clearSearch() {
  document.getElementById("filter-keyword").value = "";
  document.getElementById("filter-status").value = "ALL";
  document.getElementById("filter-category").value = "ALL";
  document.getElementById("filter-date-from").value = "";
  document.getElementById("filter-date-to").value = "";
  renderRecords();
}

function getFilteredRecords() {
  const kw = document.getElementById("filter-keyword").value.trim().toLowerCase();
  const status = document.getElementById("filter-status").value;
  const category = document.getElementById("filter-category").value;
  const dateFrom = document.getElementById("filter-date-from").value;
  const dateTo = document.getElementById("filter-date-to").value;

  return appData.records.filter(r => {
    if (status === "DELETED") { if (!r.isDeleted) return false; }
    else {
      if (r.isDeleted) return false;
      if (status === "IN_STOCK" && r.outType !== "") return false;
      if (status === "OUT_OF_STOCK" && r.outType === "") return false;
    }
    if (category !== "ALL" && r.category !== category) return false;
    if (dateFrom && r.inDate < dateFrom) return false;
    if (dateTo && r.inDate > dateTo) return false;
    if (kw) {
      const target = `${r.id} ${r.itemName} ${r.features} ${r.cpName} ${r.cpAddress} ${r.outCpName} ${r.remarks}`.toLowerCase();
      if (!target.includes(kw)) return false;
    }
    return true;
  });
}

function renderRecords() {
  const activeRecords = appData.records.filter(r => !r.isDeleted);
  const inStockRecords = activeRecords.filter(r => r.outType === "");
  const outStockRecords = activeRecords.filter(r => r.outType !== "");
  const currentMonth = getTodayDateString().slice(0, 7);
  const monthSum = activeRecords.filter(r => (r.inDate || "").startsWith(currentMonth)).reduce((sum, r) => sum + (Number(r.inPrice) || 0), 0);

  document.getElementById("stat-total").innerHTML = `${activeRecords.length}<span class="text-xs font-normal text-slate-500 ml-1">件</span>`;
  document.getElementById("stat-stock").innerHTML = `${inStockRecords.length}<span class="text-xs font-normal text-slate-500 ml-1">点</span>`;
  document.getElementById("stat-out").innerHTML = `${outStockRecords.length}<span class="text-xs font-normal text-slate-500 ml-1">点</span>`;
  document.getElementById("stat-month-in").textContent = `¥${monthSum.toLocaleString()}`;
  renderLicenseUI();

  const filtered = getFilteredRecords();
  document.getElementById("showing-count").textContent = filtered.length;

  const cardList = document.getElementById("records-card-container");
  const pcTbody = document.getElementById("records-pc-tbody");
  cardList.innerHTML = "";
  pcTbody.innerHTML = "";

  if (filtered.length === 0) {
    cardList.innerHTML = `<div class="col-span-full bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500"><i data-lucide="search-x" class="w-10 h-10 mx-auto text-slate-300 mb-2"></i><p class="font-bold text-sm">該当する台帳記録が見つかりません</p></div>`;
    pcTbody.innerHTML = `<tr><td colspan="8" class="py-10 text-center text-slate-500 text-sm">該当する台帳記録が見つかりません</td></tr>`;
    lucide.createIcons();
    return;
  }

  filtered.forEach(r => {
    const isOut = r.outType !== "";
    const sampleBadge = SE.isSampleRecord(r)
      ? `<span class="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-800 whitespace-nowrap shrink-0">サンプル</span>`
      : "";
    const statusBadge = r.isDeleted
      ? `<span class="px-2 py-0.5 text-[11px] font-bold rounded-full bg-red-100 text-red-700 whitespace-nowrap">削除済</span>`
      : isOut
        ? `<span class="px-2 py-0.5 text-[11px] font-bold rounded-full bg-slate-200 text-slate-700 whitespace-nowrap">${esc(r.outType)}済</span>`
        : `<span class="px-2 py-0.5 text-[11px] font-bold rounded-full bg-emerald-100 text-emerald-800 whitespace-nowrap">在庫あり</span>`;

    const card = document.createElement("div");
    card.className = `bg-white rounded-xl border ${r.isDeleted ? "border-red-200 bg-red-50/20" : "border-slate-200 hover:border-amber-400"} p-4 shadow-xs hover:shadow-md active:bg-slate-50 transition cursor-pointer flex flex-col justify-between`;
    card.onclick = () => openDetailModal(r.id);
    card.innerHTML = `
      <div>
        <div class="flex items-center justify-between gap-2 mb-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="font-mono text-xs font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded shrink-0">${esc(r.id)}</span>
            ${sampleBadge}
            <span class="text-xs text-amber-700 font-semibold truncate">${esc(r.category)}</span>
          </div>
          ${statusBadge}
        </div>
        <h4 class="font-bold text-slate-900 text-sm sm:text-base line-clamp-1">${esc(r.itemName)}</h4>
        <p class="text-xs text-slate-500 line-clamp-2 mt-0.5">${esc(r.features)}</p>
      </div>
      <div class="mt-3 pt-2.5 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
        <div class="min-w-0">
          <span class="text-slate-400 block text-[10px]">受入 (${esc(r.inDate)}・${esc(r.inType)})</span>
          <span class="font-bold text-slate-800">¥${Number(r.inPrice || 0).toLocaleString()}</span>
          <span class="text-slate-500 block truncate text-[11px]">${esc(r.cpName)}</span>
        </div>
        <div class="text-right">
          <span class="text-slate-400 block text-[10px]">払出 (${esc(r.outDate || "未定")})</span>
          ${isOut ? `<span class="font-bold text-amber-700">¥${Number(r.outPrice || 0).toLocaleString()}</span><span class="block text-[11px] text-slate-500 truncate">${esc(r.outCpName || r.outType)}</span>` : `<span class="text-slate-400">―</span>`}
        </div>
      </div>
    `;
    cardList.appendChild(card);

    const tr = document.createElement("tr");
    tr.className = `hover:bg-slate-50 transition ${r.isDeleted ? "bg-red-50/30 text-slate-400" : ""}`;
    tr.innerHTML = `
      <td class="py-3 px-4 font-mono text-xs font-bold text-slate-700 whitespace-nowrap">${esc(r.id)} ${sampleBadge}</td>
      <td class="py-3 px-3 whitespace-nowrap">${statusBadge}</td>
      <td class="py-3 px-3 whitespace-nowrap"><div class="font-medium text-slate-800">${esc(r.inDate)}</div><div class="text-xs text-slate-500">${esc(r.inType)}</div></td>
      <td class="py-3 px-4 max-w-xs"><div class="text-[11px] text-amber-700 font-semibold">${esc(r.category)}</div><div class="font-bold text-slate-900 truncate">${esc(r.itemName)}</div><div class="text-xs text-slate-500 truncate">${esc(r.features)}</div></td>
      <td class="py-3 px-3 text-right whitespace-nowrap"><div class="font-bold text-slate-900">¥${Number(r.inPrice || 0).toLocaleString()}</div><div class="text-xs text-slate-500">数量: ${Number(r.qty || 1)}</div></td>
      <td class="py-3 px-4 max-w-[180px]"><div class="font-medium text-slate-800 truncate">${esc(r.cpName)}</div><div class="text-xs text-slate-500 truncate">${esc(r.idMethod)}</div></td>
      <td class="py-3 px-3 whitespace-nowrap">${isOut ? `<div class="font-medium text-slate-800">${esc(r.outDate)}</div><div class="text-xs text-amber-700 font-medium">¥${Number(r.outPrice || 0).toLocaleString()}</div>` : `<span class="text-xs text-slate-400">未払出し</span>`}</td>
      <td class="py-3 px-3 text-center whitespace-nowrap"></td>
    `;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition";
    btn.textContent = "詳細 / 編集";
    btn.onclick = () => openDetailModal(r.id);
    tr.lastElementChild.appendChild(btn);
    pcTbody.appendChild(tr);
  });

  lucide.createIcons();
}

function toggleOutFields() {
  const isOut = document.getElementById("f-out-type").value !== "";
  ["f-out-date", "f-out-price", "f-out-cp-name", "f-out-cp-address"].forEach(id => {
    const el = document.getElementById(id);
    el.disabled = !isOut;
    if (!isOut) el.value = "";
  });
  if (isOut && !document.getElementById("f-out-date").value) {
    document.getElementById("f-out-date").value = getTodayDateString();
  }
}

function openNewForm() {
  if (!getLicenseInfo().canAddNew) {
    openUnlockModal(true);
    return;
  }
  document.getElementById("kobutsu-form").reset();
  document.getElementById("edit-record-id").value = "";
  document.getElementById("form-title").textContent = "新規受入れ（買受け・委託）の記録";
  document.getElementById("form-mgmt-badge").textContent = `予定番号: ${SE.computeNextRecordId(appData.records, deviceId)}`;
  document.getElementById("f-in-date").value = getTodayDateString();
  document.getElementById("edit-reason-box").classList.add("hidden");
  document.getElementById("input-edit-reason").required = false;
  toggleOutFields();
  switchTab("form");
}

function openEditForm(id) {
  closeDetailModal();
  const rec = appData.records.find(r => r.id === id);
  if (!rec) return;
  document.getElementById("edit-record-id").value = rec.id;
  document.getElementById("form-title").textContent = `記録の修正・払出し追記 (${rec.id})`;
  document.getElementById("form-mgmt-badge").textContent = rec.id;
  document.getElementById("f-in-date").value = rec.inDate || "";
  document.getElementById("f-in-type").value = rec.inType || "買受け";
  document.getElementById("f-category").value = rec.category || KOBUTSU_CATEGORIES[0];
  document.getElementById("f-item-name").value = rec.itemName || "";
  document.getElementById("f-features").value = rec.features || "";
  document.getElementById("f-qty").value = rec.qty ?? 1;
  document.getElementById("f-in-price").value = rec.inPrice ?? 0;
  document.getElementById("f-cp-name").value = rec.cpName || "";
  document.getElementById("f-cp-age").value = rec.cpAge ?? "";
  document.getElementById("f-cp-job").value = rec.cpJob || "";
  document.getElementById("f-cp-address").value = rec.cpAddress || "";
  document.getElementById("f-cp-tel").value = rec.cpTel || "";
  document.getElementById("f-id-method").value = rec.idMethod || "運転免許証";
  document.getElementById("f-id-note").value = rec.idNote || "";
  document.getElementById("f-out-type").value = rec.outType || "";
  toggleOutFields();
  document.getElementById("f-out-date").value = rec.outDate || "";
  document.getElementById("f-out-price").value = rec.outPrice || "";
  document.getElementById("f-out-cp-name").value = rec.outCpName || "";
  document.getElementById("f-out-cp-address").value = rec.outCpAddress || "";
  document.getElementById("f-remarks").value = rec.remarks || "";
  document.getElementById("edit-reason-box").classList.remove("hidden");
  document.getElementById("input-edit-reason").value = "";
  document.getElementById("input-edit-reason").required = true;
  switchTab("form");
}

async function saveRecord(e) {
  e.preventDefault();
  const editId = document.getElementById("edit-record-id").value;
  const recordData = {
    inDate: document.getElementById("f-in-date").value,
    inType: document.getElementById("f-in-type").value,
    category: document.getElementById("f-category").value,
    itemName: document.getElementById("f-item-name").value.trim(),
    features: document.getElementById("f-features").value.trim(),
    qty: Number(document.getElementById("f-qty").value),
    inPrice: Number(document.getElementById("f-in-price").value),
    cpName: document.getElementById("f-cp-name").value.trim(),
    cpAge: Number(document.getElementById("f-cp-age").value),
    cpJob: document.getElementById("f-cp-job").value.trim(),
    cpAddress: document.getElementById("f-cp-address").value.trim(),
    cpTel: document.getElementById("f-cp-tel").value.trim(),
    idMethod: document.getElementById("f-id-method").value,
    idNote: document.getElementById("f-id-note").value.trim(),
    outType: document.getElementById("f-out-type").value,
    outDate: document.getElementById("f-out-date").value,
    outPrice: Number(document.getElementById("f-out-price").value || 0),
    outCpName: document.getElementById("f-out-cp-name").value.trim(),
    outCpAddress: document.getElementById("f-out-cp-address").value.trim(),
    remarks: document.getElementById("f-remarks").value.trim()
  };

  if (!editId) {
    if (!getLicenseInfo().canAddNew) {
      openUnlockModal(true);
      return;
    }
    const newId = SE.computeNextRecordId(appData.records, deviceId);
    await appendAndApplyEvent("RECORD_CREATE", newId, Object.assign({ id: newId }, recordData), "初期登録");
    showToast(`管理番号 ${newId} を登録しました`);
  } else {
    const reason = document.getElementById("input-edit-reason").value.trim();
    if (!reason) { showToast("修正理由を入力してください", "error"); return; }
    await appendAndApplyEvent("RECORD_UPDATE", editId, recordData, reason);
    showToast(`管理番号 ${editId} を更新しました`);
  }
  switchTab("list");
}

function openDetailModal(id) {
  const r = appData.records.find(rec => rec.id === id);
  if (!r) return;
  document.getElementById("modal-id-badge").textContent = `${r.id} | ${r.category}`;
  document.getElementById("modal-item-title").textContent = r.itemName;

  document.getElementById("modal-body-content").innerHTML = `
    ${r.isDeleted ? `<div class="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-xs font-bold">この記録は削除済みとしてマークされています</div>` : ""}
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
      <div>
        <span class="text-xs text-slate-400 block">受入れ情報</span>
        <p class="font-bold text-slate-900 mt-0.5">${esc(r.inDate)} （${esc(r.inType)}）</p>
        <p class="text-amber-700 font-bold text-base mt-1">受入額: ¥${Number(r.inPrice || 0).toLocaleString()} <span class="text-xs font-normal text-slate-600">（数量: ${Number(r.qty || 1)}）</span></p>
      </div>
      <div>
        <span class="text-xs text-slate-400 block">払出し情報</span>
        ${r.outType ? `<p class="font-bold text-slate-900 mt-0.5">${esc(r.outDate)} （${esc(r.outType)}）</p><p class="text-emerald-700 font-bold text-base mt-1">払出額: ¥${Number(r.outPrice || 0).toLocaleString()}</p><p class="text-xs text-slate-600 mt-0.5">相手先: ${esc(r.outCpName || "記録なし")}</p>` : `<p class="text-sm font-bold text-emerald-600 mt-1">現在在庫あり（未払出し）</p>`}
      </div>
    </div>
    <div class="space-y-2">
      <h4 class="text-xs font-bold text-slate-500 uppercase tracking-wider">古物の特徴・備考</h4>
      <div class="p-3 bg-white border border-slate-200 rounded-lg text-xs sm:text-sm space-y-1">
        <p><span class="font-bold text-slate-600">特徴:</span> ${esc(r.features)}</p>
        <p><span class="font-bold text-slate-600">備考:</span> ${esc(r.remarks || "なし")}</p>
      </div>
    </div>
    <div class="space-y-2">
      <h4 class="text-xs font-bold text-slate-500 uppercase tracking-wider">受入れ相手方・本人確認</h4>
      <div class="p-3 bg-white border border-slate-200 rounded-lg text-xs sm:text-sm grid grid-cols-1 sm:grid-cols-2 gap-2">
        <p><span class="font-bold text-slate-600">氏名:</span> ${esc(r.cpName)} (${esc(r.cpAge)}歳 / ${esc(r.cpJob)})</p>
        <p><span class="font-bold text-slate-600">電話:</span> ${esc(r.cpTel || "未登録")}</p>
        <p class="sm:col-span-2"><span class="font-bold text-slate-600">住所:</span> ${esc(r.cpAddress)}</p>
        <p class="sm:col-span-2"><span class="font-bold text-slate-600">確認方法:</span> ${esc(r.idMethod)} ${r.idNote ? `(${esc(r.idNote)})` : ""}</p>
      </div>
    </div>
    <div class="space-y-2">
      <h4 class="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1"><i data-lucide="shield" class="w-3.5 h-3.5"></i> 登録・修正履歴</h4>
      <div class="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
        ${(r.history || []).map(h => `<div class="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"><div><span class="font-bold text-slate-800">${esc(h.action)}</span><span class="text-slate-600 ml-1">- ${esc(h.reason)}</span></div><div class="text-slate-400 text-[11px] shrink-0">${esc(h.timestamp)} (${esc(h.staff)})</div></div>`).join("")}
      </div>
    </div>
  `;

  document.getElementById("btn-modal-edit").onclick = () => openEditForm(r.id);
  document.getElementById("btn-modal-print").onclick = () => printSingleRecord(r.id);
  const delBtn = document.getElementById("btn-modal-delete");
  if (r.isDeleted) delBtn.classList.add("hidden");
  else { delBtn.classList.remove("hidden"); delBtn.onclick = () => openDeleteModal(r.id); }

  const modal = document.getElementById("detail-modal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  lucide.createIcons();
}

function closeDetailModal() {
  const modal = document.getElementById("detail-modal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

function openDeleteModal(id) {
  targetDeleteId = id;
  document.getElementById("delete-reason-input").value = "";
  const modal = document.getElementById("delete-modal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeDeleteModal() {
  targetDeleteId = null;
  const modal = document.getElementById("delete-modal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

async function confirmDeleteRecord() {
  const reason = document.getElementById("delete-reason-input").value.trim();
  if (!reason) { showToast("削除理由を入力してください", "error"); return; }
  const id = targetDeleteId;
  await appendAndApplyEvent("RECORD_DELETE", id, { id: id }, reason);
  closeDeleteModal();
  closeDetailModal();
  renderRecords();
  showToast(`管理番号 ${id} を削除済みとして記録しました`);
}

function renderAuditLogs() {
  document.getElementById("audit-mod-count").textContent = `${appData.auditLogs.length}件`;
  document.getElementById("audit-export-count").textContent = `${appData.exportLogs.length}件`;
  document.getElementById("audit-mod-list").innerHTML = appData.auditLogs.map(log => `
    <div class="pt-2 first:pt-0 text-xs">
      <div class="flex items-center justify-between text-slate-400 mb-0.5"><span class="font-mono font-bold text-slate-700">${esc(log.recordId)}</span><span>${esc(log.timestamp)} / ${esc(log.staff)}</span></div>
      <p class="text-slate-800"><span class="inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold mr-1.5 text-[10px]">${esc(log.action)}</span>${esc(log.detail)}</p>
    </div>
  `).join("");
  document.getElementById("audit-export-list").innerHTML = appData.exportLogs.map(log => `
    <div class="pt-2 first:pt-0 text-xs">
      <div class="flex items-center justify-between text-slate-400 mb-0.5"><span class="font-bold text-emerald-700">${esc(log.type)}</span><span>${esc(log.timestamp)} / ${esc(log.staff)}</span></div>
      <p class="text-slate-700">${esc(log.detail)}</p>
    </div>
  `).join("");
}

async function exportCSV() {
  const filtered = getFilteredRecords();
  if (filtered.length === 0) { showToast("出力する記録がありません", "error"); return; }
  const headers = ["管理番号","状態","受入年月日","受入区分","品目","品名","特徴","数量","受入金額","相手方氏名","相手方年齢","相手方職業","相手方住所","相手方電話","本人確認方法","確認メモ","払出区分","払出年月日","払出金額","払出相手方","払出相手方住所","備考","登録担当者"];
  const escapeCSV = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const rows = filtered.map(r => [r.id, r.isDeleted ? "削除済" : (r.outType ? `${r.outType}済` : "在庫あり"), r.inDate, r.inType, r.category, r.itemName, r.features, r.qty, r.inPrice, r.cpName, r.cpAge, r.cpJob, r.cpAddress, r.cpTel, r.idMethod, r.idNote, r.outType, r.outDate, r.outPrice, r.outCpName, r.outCpAddress, r.remarks, r.createdBy].map(escapeCSV).join(","));
  const blob = new Blob(["\uFEFF" + [headers.join(","), ...rows].join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url; link.download = `古物管理台帳_${getTodayDateString()}.csv`; link.click(); URL.revokeObjectURL(url);
  await appendAndApplyEvent("EXPORT_LOG", "", { type: "CSV書き出し", detail: `${filtered.length}件の記録をCSV出力` }, "CSV出力");
  showToast("CSVファイルを出力しました");
}

async function printTableList() {
  const filtered = getFilteredRecords();
  if (filtered.length === 0) { showToast("印刷する記録がありません", "error"); return; }
  document.getElementById("print-area").innerHTML = `
    <div style="padding:15px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:12px;border-bottom:2px solid #000;padding-bottom:6px;">
        <div><h1 style="font-size:18pt;font-weight:bold;margin:0;">古物管理台帳（一覧表）</h1><p style="font-size:9pt;margin:2px 0 0 0;">古物営業法第16条・第18条に基づく帳簿記録</p></div>
        <div style="text-align:right;font-size:9pt;"><div>出力日時: ${esc(getNowString())}</div><div>出力担当: ${esc(appData.currentStaff)}（${filtered.length}件）</div></div>
      </div>
      <table><thead><tr style="background:#f0f0f0;"><th>管理番号</th><th>受入日/区分</th><th>品目/品名・特徴</th><th>数量/受入額</th><th>受入相手方</th><th>払出情報</th></tr></thead>
      <tbody>${filtered.map(r => `<tr><td style="white-space:nowrap;font-family:monospace;">${esc(r.id)}</td><td style="white-space:nowrap;">${esc(r.inDate)}<br>${esc(r.inType)}</td><td><strong>[${esc(r.category)}] ${esc(r.itemName)}</strong><br><span style="font-size:8.5pt;">${esc(r.features)}</span></td><td style="text-align:right;white-space:nowrap;">${Number(r.qty||1)}点<br>¥${Number(r.inPrice||0).toLocaleString()}</td><td style="font-size:8.5pt;"><strong>${esc(r.cpName)}</strong> (${esc(r.cpAge)}歳・${esc(r.cpJob)})<br>${esc(r.cpAddress)}<br>確認: ${esc(r.idMethod)}</td><td style="font-size:8.5pt;">${r.outType ? `${esc(r.outDate)} (${esc(r.outType)})<br>¥${Number(r.outPrice||0).toLocaleString()}<br>${esc(r.outCpName)}` : "在庫中"}</td></tr>`).join("")}</tbody></table>
    </div>
  `;
  await appendAndApplyEvent("EXPORT_LOG", "", { type: "一覧印刷 / PDF", detail: `${filtered.length}件の一覧表を印刷出力` }, "一覧印刷");
  window.print();
}

async function printSingleRecord(id) {
  const r = appData.records.find(rec => rec.id === id);
  if (!r) return;
  document.getElementById("print-area").innerHTML = `
    <div style="padding:25px;max-width:750px;margin:0 auto;">
      <div style="border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:20px;display:flex;justify-content:space-between;">
        <div><h1 style="font-size:20pt;font-weight:bold;margin:0;">古物台帳 個別明細票</h1><p style="font-size:10pt;margin:4px 0 0 0;">管理番号: <strong>${esc(r.id)}</strong></p></div>
        <div style="text-align:right;font-size:9pt;"><div>印刷日時: ${esc(getNowString())}</div><div>印刷担当: ${esc(appData.currentStaff)}</div></div>
      </div>
      <table style="margin-bottom:18px;">
        <tr><th style="width:25%;background:#f5f5f5;">受入れ年月日</th><td>${esc(r.inDate)}</td><th style="width:20%;background:#f5f5f5;">区分</th><td>${esc(r.inType)}</td></tr>
        <tr><th style="background:#f5f5f5;">品目</th><td>${esc(r.category)}</td><th style="background:#f5f5f5;">数量 / 受入額</th><td>${Number(r.qty||1)}点 / ¥${Number(r.inPrice||0).toLocaleString()}</td></tr>
        <tr><th style="background:#f5f5f5;">品名</th><td colspan="3"><strong>${esc(r.itemName)}</strong></td></tr>
        <tr><th style="background:#f5f5f5;">特徴</th><td colspan="3">${esc(r.features)}</td></tr>
        <tr><th style="background:#f5f5f5;">相手方</th><td colspan="3">${esc(r.cpName)} (${esc(r.cpAge)}歳・${esc(r.cpJob)}) / ${esc(r.cpAddress)} / ${esc(r.idMethod)}</td></tr>
        <tr><th style="background:#f5f5f5;">払出し</th><td colspan="3">${r.outType ? `${esc(r.outDate)} (${esc(r.outType)}) ¥${Number(r.outPrice||0).toLocaleString()} / ${esc(r.outCpName)}` : "未払出し（在庫あり）"}</td></tr>
        <tr><th style="background:#f5f5f5;">変更履歴</th><td colspan="3">${(r.history||[]).map(h => `<div>・${esc(h.timestamp)} [${esc(h.staff)}] ${esc(h.action)}: ${esc(h.reason)}</div>`).join("")}</td></tr>
      </table>
    </div>
  `;
  await appendAndApplyEvent("EXPORT_LOG", r.id, { type: "単票明細印刷 / PDF", detail: `管理番号 ${r.id} の単票明細を印刷出力` }, "単票印刷");
  window.print();
}

async function downloadBackup() {
  await appendAndApplyEvent("EXPORT_LOG", "", { type: "バックアップ作成", detail: "JSONバックアップを保存" }, "JSONバックアップ");
  const snap = { auth: appData.auth, license: appData.license, staffList: appData.staffList, currentStaff: appData.currentStaff, records: appData.records, auditLogs: appData.auditLogs, exportLogs: appData.exportLogs };
  const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = `古物台帳バックアップ_${getTodayDateString()}.json`; a.click(); URL.revokeObjectURL(url);
  showToast("JSONバックアップを保存しました");
}

function restoreBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function (e) {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed.records || !Array.isArray(parsed.records)) throw new Error("Invalid");
      if (!parsed.auth || !parsed.auth.loginId) parsed.auth = appData.auth;
      await appendAndApplyEvent("SNAPSHOT_IMPORT", "", parsed, `ファイル「${file.name}」から復元`);
      renderStaffSelectors(); renderRecords(); renderAuditLogs(); updateAuthSettingsDisplay(); renderLicenseUI();
      showToast("JSONファイルからデータを復元しました");
      switchTab("list");
    } catch (err) {
      showToast("正しいバックアップファイルではありません", "error");
    }
    event.target.value = "";
  };
  reader.readAsText(file);
}
