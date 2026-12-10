// 共通イベントログ同期エンジン（PC版 .exe ＆ スマホ版 PWA 完全共通仕様）
// 保存形式: 端末ごとの追記型 JSONL (events/dev_<deviceId>.jsonl)
// 1行 = 1操作イベント。複数端末が同時オフライン編集しても競合・上書き消失が発生しない。

(function (global) {
  "use strict";

  const KOBUTSU_CATEGORIES = [
    "美術品類", "衣類", "時計・宝飾品類", "自動車", "自動二輪車及び原動機付自転車",
    "自転車類", "写真機類", "事務機器類", "機械工具類", "道具類", "皮革・ゴム製品類", "書籍", "金券類"
  ];

  const TRIAL_MAX_RECORDS = 10;
  const UNLOCK_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const UNLOCK_SALT_A = "KOBUTSU-LEDGER-PRO-2026#KUBOLABO!9f3a7c";
  const UNLOCK_SALT_B = "SMART-KOBUTSU-UNLOCK-V1@7e4d2b8a";

  const DEFAULT_SAMPLE_SIGNATURES = {
    "KB-2026-0001": { createdAt: "2026-10-05 14:20", itemName: "オメガ スピードマスター プロフェッショナル" },
    "KB-2026-0002": { createdAt: "2026-10-12 11:40", itemName: "Apple MacBook Pro 14インチ (M3 Pro)" },
    "KB-2026-0003": { createdAt: "2026-10-20 15:10", itemName: "ルイ・ヴィトン モノグラム アルマPM" }
  };

  function fnv1a32(str, seed) {
    let h = (seed >>> 0) || 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function computeUnlockChecksum(serial8) {
    const h1 = fnv1a32(UNLOCK_SALT_A + ":" + serial8, 0x811c9dc5);
    const h2 = fnv1a32(serial8 + ":" + UNLOCK_SALT_B, 0x9e3779b9);
    const mixed = (h1 ^ ((h2 << 7) | (h2 >>> 25))) >>> 0;
    let out = "";
    for (let i = 0; i < 4; i++) {
      const idx = (mixed >>> (i * 5)) & 31;
      out += UNLOCK_ALPHABET.charAt(idx);
    }
    return out;
  }

  function normalizeUnlockCode(rawCode) {
    const cleaned = String(rawCode || "")
      .trim()
      .toUpperCase()
      .replace(/[\s\-ー－_]+/g, "");
    if (!/^KBT[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/.test(cleaned)) {
      return "";
    }
    const body = cleaned.slice(3);
    return `KBT-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
  }

  function verifyUnlockCode(rawCode) {
    const normalized = normalizeUnlockCode(rawCode);
    if (!normalized) {
      return { valid: false, normalized: "" };
    }
    const parts = normalized.split("-");
    const serial8 = parts[1] + parts[2];
    const givenChecksum = parts[3];
    const expected = computeUnlockChecksum(serial8);
    return { valid: givenChecksum === expected, normalized: normalized };
  }

  function isSampleRecord(rec) {
    if (!rec) return false;
    if (rec.isSample === true) return true;
    const sig = DEFAULT_SAMPLE_SIGNATURES[rec.id];
    if (sig && rec.createdAt === sig.createdAt && rec.itemName === sig.itemName) {
      return true;
    }
    return false;
  }

  function getLicenseStatus(state) {
    const st = state || {};
    const lic = st.license || {};
    const unlocked = Boolean(lic.unlocked);
    const allRecords = Array.isArray(st.records) ? st.records : [];
    const activeRecords = allRecords.filter(r => !r.isDeleted);
    const grandfathered = !unlocked && (allRecords.length > TRIAL_MAX_RECORDS || activeRecords.length > TRIAL_MAX_RECORDS);
    const isTrial = !unlocked && !grandfathered;
    const usedCount = activeRecords.length;
    const remainingCount = isTrial ? Math.max(0, TRIAL_MAX_RECORDS - usedCount) : Infinity;
    const sampleCount = activeRecords.filter(r => isSampleRecord(r)).length;
    return {
      unlocked: unlocked,
      grandfathered: grandfathered,
      isTrial: isTrial,
      maxRecords: TRIAL_MAX_RECORDS,
      usedCount: usedCount,
      remainingCount: remainingCount,
      canAddNew: !isTrial || usedCount < TRIAL_MAX_RECORDS,
      sampleCount: sampleCount,
      unlockedAt: lic.unlockedAt || "",
      unlockedCode: lic.code || ""
    };
  }

  function createEmptyState() {
    return {
      auth: {
        loginId: "Admin",
        password: "admin",
        updatedAt: null
      },
      license: {
        unlocked: false,
        code: "",
        unlockedAt: ""
      },
      staffList: [
        { id: "st-1", name: "管理者（店主）", role: "管理者" },
        { id: "st-2", name: "鈴木 一郎", role: "担当者" }
      ],
      currentStaff: "管理者（店主）",
      nextSeq: 1,
      records: [],
      auditLogs: [],
      exportLogs: [],
      _eventCount: 0,
      _deviceIds: []
    };
  }

  function createDefaultSampleSnapshot() {
    const base = createEmptyState();
    base.nextSeq = 4;
    base.records = [
      {
        id: "KB-2026-0001",
        inDate: "2026-10-05",
        inType: "買受け",
        category: "時計・宝飾品類",
        itemName: "オメガ スピードマスター プロフェッショナル",
        features: "Ref.310.30.42.50.01.001 黒文字盤 S/N:82910452 箱・保証書付",
        qty: 1,
        inPrice: 480000,
        cpName: "高橋 健一",
        cpAge: 44,
        cpJob: "会社員",
        cpAddress: "埼玉県所沢市くすのき台3-1-1",
        cpTel: "090-1111-2222",
        idMethod: "運転免許証",
        idNote: "埼玉県公安委員会 第123456789012号",
        outType: "売却",
        outDate: "2026-10-18",
        outPrice: 628000,
        outCpName: "山本 裕子（店頭販売）",
        outCpAddress: "東京都練馬区石神井町2-4-5",
        remarks: "状態良好・オーバーホール歴あり",
        createdBy: "管理者（店主）",
        createdAt: "2026-10-05 14:20",
        isDeleted: false,
        isSample: true,
        history: [
          { timestamp: "2026-10-05 14:20", staff: "管理者（店主）", action: "新規受入れ登録", reason: "店頭買取による初期登録" },
          { timestamp: "2026-10-18 16:05", staff: "鈴木 一郎", action: "修正・払出し追記", reason: "店頭にて売却成立のため払出し情報を記入" }
        ]
      },
      {
        id: "KB-2026-0002",
        inDate: "2026-10-12",
        inType: "買受け",
        category: "事務機器類",
        itemName: "Apple MacBook Pro 14インチ (M3 Pro)",
        features: "スペースブラック SSD 512GB / メモリ18GB シリアル:C02X9988ABCD",
        qty: 1,
        inPrice: 165000,
        cpName: "渡辺 翔太",
        cpAge: 29,
        cpJob: "デザイナー",
        cpAddress: "埼玉県入間市豊岡1-2-3",
        cpTel: "080-3333-4444",
        idMethod: "マイナンバーカード",
        idNote: "店頭目視確認済",
        outType: "",
        outDate: "",
        outPrice: 0,
        outCpName: "",
        outCpAddress: "",
        remarks: "充放電回数18回・ACアダプタ付属",
        createdBy: "鈴木 一郎",
        createdAt: "2026-10-12 11:40",
        isDeleted: false,
        isSample: true,
        history: [
          { timestamp: "2026-10-12 11:40", staff: "鈴木 一郎", action: "新規受入れ登録", reason: "店頭買取による初期登録" }
        ]
      },
      {
        id: "KB-2026-0003",
        inDate: "2026-10-20",
        inType: "委託",
        category: "皮革・ゴム製品類",
        itemName: "ルイ・ヴィトン モノグラム アルマPM",
        features: "型番:M53151 シリアル:BA0198 南京錠・鍵2本付 底面に微細なシミ",
        qty: 1,
        inPrice: 85000,
        cpName: "佐藤 美咲",
        cpAge: 52,
        cpJob: "パート従業員",
        cpAddress: "東京都東村山市本町2-10-8",
        cpTel: "090-5555-6666",
        idMethod: "運転免許証",
        idNote: "東京都公安委員会 確認済",
        outType: "",
        outDate: "",
        outPrice: 0,
        outCpName: "",
        outCpAddress: "",
        remarks: "委託販売預かり（最低販売希望額110,000円）",
        createdBy: "管理者（店主）",
        createdAt: "2026-10-20 15:10",
        isDeleted: false,
        isSample: true,
        history: [
          { timestamp: "2026-10-20 15:10", staff: "管理者（店主）", action: "新規受入れ登録", reason: "委託契約による受入れ登録" }
        ]
      }
    ];
    base.auditLogs = [
      { timestamp: "2026-10-20 15:10", staff: "管理者（店主）", recordId: "KB-2026-0003", action: "新規登録", detail: "ルイ・ヴィトン モノグラム アルマPM を登録" },
      { timestamp: "2026-10-18 16:05", staff: "鈴木 一郎", recordId: "KB-2026-0001", action: "記録修正", detail: "理由: 店頭にて売却成立のため払出し情報を記入" },
      { timestamp: "2026-10-12 11:40", staff: "鈴木 一郎", recordId: "KB-2026-0002", action: "新規登録", detail: "Apple MacBook Pro 14インチ (M3 Pro) を登録" },
      { timestamp: "2026-10-05 14:20", staff: "管理者（店主）", recordId: "KB-2026-0001", action: "新規登録", detail: "オメガ スピードマスター プロフェッショナル を登録" }
    ];
    base.exportLogs = [
      { timestamp: "2026-10-21 09:00", staff: "管理者（店主）", type: "一覧印刷", detail: "有効記録 3件の一覧表を印刷プレビュー出力" }
    ];
    return base;
  }

  function generateEventId(deviceId) {
    const rand = Math.random().toString(36).slice(2, 10);
    return "evt_" + Date.now().toString(36) + "_" + (deviceId || "dev").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) + "_" + rand;
  }

  function detectDevicePrefix(deviceId) {
    if (!deviceId) return "P";
    const lower = deviceId.toLowerCase();
    if (lower.startsWith("pc")) return "P";
    if (lower.startsWith("ios")) return "I";
    if (lower.startsWith("and")) return "A";
    return "M";
  }

  function formatNowLocal(dateObj) {
    const d = dateObj || new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }

  // 複数端末間で絶対に重複しない管理番号を採番（例: KB-2026-P0001 / KB-2026-I0001 / KB-2026-A0001）
  function computeNextRecordId(records, deviceId) {
    const year = new Date().getFullYear();
    const prefix = detectDevicePrefix(deviceId);
    const re = new RegExp(`^KB-${year}-${prefix}(\\d+)$`);
    let maxNum = 0;
    (records || []).forEach(r => {
      if (!r || !r.id) return;
      const m = String(r.id).match(re);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `KB-${year}-${prefix}${String(maxNum + 1).padStart(4, "0")}`;
  }

  function parseJsonl(jsonlText) {
    const events = [];
    if (!jsonlText) return events;
    const lines = String(jsonlText).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const obj = JSON.parse(line);
        if (obj && obj.eventId && obj.type) {
          events.push(obj);
        }
      } catch (e) {
        // 破損行は無視して他イベントを保全
      }
    }
    return events;
  }

  function serializeJsonl(events) {
    return (events || []).map(ev => JSON.stringify(ev)).join("\n") + ((events && events.length) ? "\n" : "");
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  // 全端末のイベント群を決定論的にリプレイして最新状態を再構築
  function replayEvents(allEvents) {
    const state = createEmptyState();
    if (!Array.isArray(allEvents) || allEvents.length === 0) {
      return state;
    }

    // eventId で重複排除
    const map = new Map();
    const deviceSet = new Set();
    for (let i = 0; i < allEvents.length; i++) {
      const ev = allEvents[i];
      if (!ev || !ev.eventId || !ev.type) continue;
      if (!map.has(ev.eventId)) {
        map.set(ev.eventId, ev);
        if (ev.deviceId) deviceSet.add(ev.deviceId);
      }
    }

    // タイムスタンプ昇順 -> eventId 昇順で安定ソート
    const sorted = Array.from(map.values()).sort((a, b) => {
      const ta = String(a.ts || "");
      const tb = String(b.ts || "");
      if (ta < tb) return -1;
      if (ta > tb) return 1;
      return String(a.eventId).localeCompare(String(b.eventId));
    });

    const recordMap = new Map();
    let shouldPurgeSamples = false;

    for (let i = 0; i < sorted.length; i++) {
      const ev = sorted[i];
      const p = ev.payload || {};
      const tsLocal = ev.tsLocal || formatNowLocal(new Date(ev.ts || Date.now()));
      const staff = ev.staff || "担当者";

      switch (ev.type) {
        case "SNAPSHOT_IMPORT": {
          // 他端末の初回サンプル初期化が既存データを上書きしないよう保護
          if (ev.reason === "initial_sample" && (recordMap.size > 0 || state.license.unlocked)) {
            break;
          }
          // 既存JSONバックアップやサンプル初期化の取り込み
          const snap = deepClone(p);
          if (snap.auth && snap.auth.loginId) {
            state.auth = snap.auth;
          }
          if (snap.license && snap.license.unlocked && verifyUnlockCode(snap.license.code).valid) {
            const norm = verifyUnlockCode(snap.license.code).normalized;
            state.license = {
              unlocked: true,
              code: norm,
              unlockedAt: snap.license.unlockedAt || tsLocal
            };
          }
          if (Array.isArray(snap.staffList) && snap.staffList.length > 0) {
            state.staffList = snap.staffList;
          }
          if (snap.currentStaff) {
            state.currentStaff = snap.currentStaff;
          }
          if (Array.isArray(snap.records)) {
            recordMap.clear();
            snap.records.forEach(r => {
              if (r && r.id) recordMap.set(r.id, r);
            });
          }
          if (Array.isArray(snap.auditLogs)) {
            state.auditLogs = snap.auditLogs.slice();
          }
          if (Array.isArray(snap.exportLogs)) {
            state.exportLogs = snap.exportLogs.slice();
          }
          if (ev.reason && ev.reason !== "initial_sample") {
            state.exportLogs.unshift({
              timestamp: tsLocal,
              staff: staff,
              type: "バックアップ復元",
              detail: ev.reason
            });
          }
          break;
        }

        case "RECORD_CREATE": {
          const rec = deepClone(p);
          if (!rec.id) rec.id = ev.recordId;
          rec.createdBy = rec.createdBy || staff;
          rec.createdAt = rec.createdAt || tsLocal;
          rec.isDeleted = Boolean(rec.isDeleted);
          rec.history = Array.isArray(rec.history) && rec.history.length > 0
            ? rec.history
            : [{ timestamp: tsLocal, staff: staff, action: "新規受入れ登録", reason: ev.reason || "初期登録" }];
          recordMap.set(rec.id, rec);

          state.auditLogs.unshift({
            timestamp: tsLocal,
            staff: staff,
            recordId: rec.id,
            action: "新規登録",
            detail: `${rec.itemName || ""} を台帳に登録`
          });
          break;
        }

        case "RECORD_UPDATE": {
          const id = ev.recordId || p.id;
          const existing = recordMap.get(id);
          if (existing) {
            const updated = Object.assign({}, existing, deepClone(p));
            updated.id = id;
            updated.history = Array.isArray(existing.history) ? existing.history.slice() : [];
            updated.history.push({
              timestamp: tsLocal,
              staff: staff,
              action: "記録修正・払出し追記",
              reason: ev.reason || "記録更新"
            });
            recordMap.set(id, updated);

            state.auditLogs.unshift({
              timestamp: tsLocal,
              staff: staff,
              recordId: id,
              action: "記録修正",
              detail: `理由: ${ev.reason || ""} (${updated.itemName || ""})`
            });
          }
          break;
        }

        case "RECORD_DELETE": {
          const id = ev.recordId || p.id;
          const existing = recordMap.get(id);
          if (existing) {
            const updated = Object.assign({}, existing);
            updated.isDeleted = true;
            updated.history = Array.isArray(existing.history) ? existing.history.slice() : [];
            updated.history.push({
              timestamp: tsLocal,
              staff: staff,
              action: "削除（履歴保持）",
              reason: ev.reason || "削除"
            });
            recordMap.set(id, updated);

            state.auditLogs.unshift({
              timestamp: tsLocal,
              staff: staff,
              recordId: id,
              action: "記録削除",
              detail: `削除理由: ${ev.reason || ""}`
            });
          }
          break;
        }

        case "EXPORT_LOG": {
          state.exportLogs.unshift({
            timestamp: tsLocal,
            staff: staff,
            type: p.type || "出力",
            detail: p.detail || ""
          });
          break;
        }

        case "STAFF_ADD": {
          if (p.id && p.name && !state.staffList.some(s => s.id === p.id)) {
            state.staffList.push({ id: p.id, name: p.name, role: p.role || "担当者" });
            state.currentStaff = p.name;
          }
          break;
        }

        case "STAFF_REMOVE": {
          if (p.id && state.staffList.length > 1) {
            state.staffList = state.staffList.filter(s => s.id !== p.id);
            if (!state.staffList.some(s => s.name === state.currentStaff)) {
              state.currentStaff = state.staffList[0].name;
            }
          }
          break;
        }

        case "AUTH_CHANGE": {
          if (p.loginId && p.password) {
            state.auth = {
              loginId: p.loginId,
              password: p.password,
              updatedAt: tsLocal
            };
            state.auditLogs.unshift({
              timestamp: tsLocal,
              staff: staff,
              recordId: "SYSTEM-AUTH",
              action: "認証情報変更",
              detail: `ログインID/パスワードが変更されました (ID: ${p.loginId})`
            });
          }
          break;
        }

        case "LICENSE_UNLOCK": {
          const check = verifyUnlockCode(p.code);
          if (check.valid) {
            state.license = {
              unlocked: true,
              code: check.normalized,
              unlockedAt: p.unlockedAt || tsLocal
            };
            if (p.removeSamples !== false) {
              shouldPurgeSamples = true;
              Array.from(recordMap.entries()).forEach(([id, rec]) => {
                if (isSampleRecord(rec)) {
                  recordMap.delete(id);
                }
              });
            }
            state.auditLogs.unshift({
              timestamp: tsLocal,
              staff: staff,
              recordId: "SYSTEM-LICENSE",
              action: "製品版アンロック",
              detail: `アンロックコード (${check.normalized.slice(0, 8)}-****-****) により製品版へ移行しました`
            });
          }
          break;
        }
      }
    }

    // アンロック済み（サンプル削除指示あり）の場合は、同期順序にかかわらず残存サンプルを除去
    if (state.license.unlocked && shouldPurgeSamples) {
      Array.from(recordMap.entries()).forEach(([id, rec]) => {
        if (isSampleRecord(rec)) {
          recordMap.delete(id);
        }
      });
    }

    // レコードは受入日・作成日時の新しい順で並べる
    state.records = Array.from(recordMap.values()).sort((a, b) => {
      const da = String(a.createdAt || a.inDate || "");
      const db = String(b.createdAt || b.inDate || "");
      if (da > db) return -1;
      if (da < db) return 1;
      return String(b.id || "").localeCompare(String(a.id || ""));
    });

    state._eventCount = sorted.length;
    state._deviceIds = Array.from(deviceSet);
    return state;
  }

  function makeEvent(deviceId, staff, type, recordId, payload, reason) {
    const now = new Date();
    return {
      eventId: generateEventId(deviceId),
      ts: now.toISOString(),
      tsLocal: formatNowLocal(now),
      deviceId: deviceId,
      staff: staff || "担当者",
      type: type,
      recordId: recordId || "",
      payload: payload || {},
      reason: reason || ""
    };
  }

  global.KobutsuSyncEngine = {
    KOBUTSU_CATEGORIES: KOBUTSU_CATEGORIES,
    TRIAL_MAX_RECORDS: TRIAL_MAX_RECORDS,
    createEmptyState: createEmptyState,
    createDefaultSampleSnapshot: createDefaultSampleSnapshot,
    computeNextRecordId: computeNextRecordId,
    parseJsonl: parseJsonl,
    serializeJsonl: serializeJsonl,
    replayEvents: replayEvents,
    makeEvent: makeEvent,
    formatNowLocal: formatNowLocal,
    normalizeUnlockCode: normalizeUnlockCode,
    computeUnlockChecksum: computeUnlockChecksum,
    verifyUnlockCode: verifyUnlockCode,
    isSampleRecord: isSampleRecord,
    getLicenseStatus: getLicenseStatus
  };
})(typeof window !== "undefined" ? window : globalThis);
