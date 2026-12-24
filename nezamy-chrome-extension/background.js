/**
 * Nezamy Workspace Sync & Archive Assistant - Service Worker (Manifest V3)
 * ─────────────────────────────────────────────────────────────
 * محرك الخدمة الخلفي لمساعد المزامنة والأرشفة المكتبية لمشتركي منصة نظامي:
 * 1. استمرارية عمل جلسة المزامنة الخلفية (Keep-Alive Heartbeat).
 * 2. تنظيم معدل الطلبات المتسلسلة (Sequential Request Pacing) لمنع إرهاق المتصفح وحماية استقرار التبويب.
 * 3. التفعيل التلقائي لسكريبت القراءة داخل التبويب المفتوح دون الحاجة لإعادة تحميل الصفحة يدوياً.
 * 4. مزامنة شاملة بنقرة واحدة (قضية مفردة، دفعات مفلترة، وكالات، جلسات، محاضر ضبوط، ومرفقات مصنفة في 6 مجلدات).
 * 5. فرز ذكي لصفة تمثيل المحامي/المستخدم (مدعٍ أم مدعى عليه) لضمان دقة فصل مذكرات الموكل عن مذكرات الخصم.
 * 6. طابور انتظار محلي آمن (Zero Data Loss Outbox Queue) يضمن عدم ضياع أي سحبة حتى لو كان تبويب نظامي مغلقاً.
 * ─────────────────────────────────────────────────────────────
 */

const NAJIZ_ORIGIN = "https://najiz.sa";
const BASE_LAWSUIT = "/applications/lawsuit/lawsuit";
const PACE_FLOOR_MS = 800;
const PACE_JITTER_MS = 650;
const KEEP_ALIVE_INTERVAL_MS = 20000;
const DEFAULT_SERVER_URL = "https://nezamy.sa";

const PORTALS_CONFIG = {
  najiz: {
    name: "منصة ناجز — القضاء العام",
    shortName: "ناجز",
    portalNature: "primary_litigation",
    urlPatterns: ["https://najiz.sa/*", "https://*.najiz.sa/*"],
    entryUrl: "https://najiz.sa/applications/dashboard"
  },
  moeen: {
    name: "منصة معين — القضاء الإداري",
    shortName: "معين",
    portalNature: "primary_litigation",
    urlPatterns: ["https://moen.bog.gov.sa/*", "https://*.bog.gov.sa/*"],
    entryUrl: "https://moen.bog.gov.sa/InquiryServices/#/inquiry/mycases"
  },
  taradhi: {
    name: "منصة تراضي — المصالحة والصلح",
    shortName: "تراضي",
    portalNature: "procedural_ancillary",
    urlPatterns: [
      "https://taradhi.moj.gov.sa/*",
      "https://*.moj.gov.sa/*",
      "https://taradhi.gov.sa/*",
      "https://*.taradhi.gov.sa/*"
    ],
    entryUrl: "https://taradhi.moj.gov.sa/individual/conciliationtReport"
  },
  khibrah: {
    name: "منصة خبرة — الخبرة القضائية",
    shortName: "خبرة",
    portalNature: "procedural_ancillary",
    urlPatterns: ["https://khibrah.sa/*", "https://*.khibrah.sa/*"],
    entryUrl: "https://khibrah.sa/#/home/case-party"
  },
  admin_exec: {
    name: "منصة التنفيذ الإداري — ديوان المظالم",
    shortName: "التنفيذ الإداري",
    portalNature: "procedural_ancillary",
    urlPatterns: ["https://tanfeeth.bog.gov.sa/*", "https://*.bog.gov.sa/*"],
    entryUrl: "https://tanfeeth.bog.gov.sa/judicial-action-defendant-list?filter=eyJwYWdlTnVtYmVyIjoxLCJwYWdlU2l6ZSI6MTB9"
  },
  infath: {
    name: "منصة إنفاذ — الإسناد والتصفية",
    shortName: "إنفاذ",
    portalNature: "procedural_ancillary",
    urlPatterns: ["https://infath.sa/*", "https://*.infath.sa/*"],
    entryUrl: "https://infath.sa"
  },
  efaa: {
    name: "منصة إيفاء — المخالفات الوطنية",
    shortName: "إيفاء",
    portalNature: "procedural_ancillary",
    urlPatterns: ["https://efaa.sa/*", "https://*.efaa.sa/*"],
    entryUrl: "https://efaa.sa"
  }
};

function isTrustedNezamyOrigin(originOrUrl) {
  if (!originOrUrl) return false;
  try {
    const parsed = new URL(originOrUrl);
    if (parsed.origin === "http://localhost:3000") return true;
    if (parsed.protocol === "https:" && (parsed.hostname === "nezamy.sa" || parsed.hostname.endsWith(".nezamy.sa"))) {
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

async function getPortalTab(portalKey = "najiz") {
  const cfg = PORTALS_CONFIG[portalKey] || PORTALS_CONFIG.najiz;
  const tabs = await chrome.tabs.query({ url: cfg.urlPatterns });
  if (!tabs || tabs.length === 0) {
    throw new Error(`لم يتم العثور على تبويب مفتوح لـ (${cfg.shortName}). اضغط زر «فتح المنصة» بالأعلى وسجّل الدخول أولاً.`);
  }
  const sorted = tabs
    .filter((t) => t.id !== undefined)
    .sort((a, b) => {
      if (a.discarded !== b.discarded) return a.discarded ? 1 : -1;
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    });
  return sorted[0];
}

async function detectFocusedGovPortal() {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab && activeTab.url) {
    const u = activeTab.url.toLowerCase();
    if (u.includes("tanfeeth.bog.gov.sa")) return "admin_exec";
    if (u.includes("bog.gov.sa")) {
      return u.includes("tanfeeth") || u.includes("tanfith") || u.includes("execution") || u.includes("judicial-action")
        ? "admin_exec"
        : "moeen";
    }
    if (u.includes("taradhi.moj.gov.sa") || u.includes("taradhi.gov.sa")) return "taradhi";
    if (u.includes("khibrah.sa")) return "khibrah";
    if (u.includes("infath.sa")) return "infath";
    if (u.includes("efaa.sa")) return "efaa";
    if (u.includes("najiz.sa")) return "najiz";
  }
  return null;
}

/**
 * حفظ أرشيف محلي منظم فوراً على حاسوب المستخدم عند تفعيل الخيار من الواجهة
 */
async function triggerOrganizedLocalArchive(portalKey, filenameSlug, dataObj, autoSaveEnabled = false) {
  if (!autoSaveEnabled || !chrome.downloads) return null;
  try {
    const jsonStr = JSON.stringify(dataObj, null, 2);
    const dataUrl = "data:application/json;charset=utf-8," + encodeURIComponent(jsonStr);
    const safeSlug = String(filenameSlug || Date.now()).replace(/[^a-zA-Z0-9_-]/g, "_");
    const downloadId = await chrome.downloads.download({
      url: dataUrl,
      filename: `الأرشيف_القضائي_الاحتياطي/${portalKey}/${safeSlug}.json`,
      conflictAction: "overwrite",
      saveAs: false
    });
    return { saved: true, downloadId, path: `الأرشيف_القضائي_الاحتياطي/${portalKey}/${safeSlug}.json` };
  } catch (e) {
    return { saved: false, error: String(e) };
  }
}

let keepAliveInterval = null;
let isSyncInProgress = false;

// ═════════════════════════════════════════════════════════════════
// 1. إدارة نشاط السيرفس وركر (Keep-Alive)
// ═════════════════════════════════════════════════════════════════

function startKeepAlive() {
  if (keepAliveInterval) clearInterval(keepAliveInterval);
  keepAliveInterval = setInterval(() => {
    chrome.storage.local.set({ "nezamy.heartbeat": Date.now() });
  }, KEEP_ALIVE_INTERVAL_MS);
}

startKeepAlive();

// ═════════════════════════════════════════════════════════════════
// 2. تنظيم معدل الطلبات المتسلسلة لحماية استقرار التبويب
// ═════════════════════════════════════════════════════════════════

function paceClientRequest() {
  const ms = PACE_FLOOR_MS + Math.floor(Math.random() * PACE_JITTER_MS);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ═════════════════════════════════════════════════════════════════
// 3. إدارة التبويبات والتفعيل التلقائي لسكريبت القراءة
// ═════════════════════════════════════════════════════════════════

async function getActiveNajizTab() {
  const tabs = await chrome.tabs.query({ url: [`${NAJIZ_ORIGIN}/*`, "https://*.najiz.sa/*"] });
  if (!tabs || tabs.length === 0) {
    throw new Error("لم يتم العثور على تبويب مفتوح لبوابة ناجز. يرجى فتح الموقع وتسجيل الدخول أولاً.");
  }

  const sorted = tabs
    .filter((t) => t.id !== undefined)
    .sort((a, b) => {
      if (a.discarded !== b.discarded) return a.discarded ? 1 : -1;
      if (a.status !== b.status) return b.status === "complete" ? 1 : -1;
      if (a.active !== b.active) return b.active ? 1 : -1;
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    });

  return sorted[0].id;
}

async function ensureContentScriptInjected(tabId) {
  try {
    const probe = await chrome.tabs.sendMessage(tabId, { type: "nezamy:probe" }).catch(() => null);
    if (!probe) {
      if (chrome.scripting && chrome.scripting.executeScript) {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ["content.js"]
        });
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    return true;
  } catch (err) {
    console.warn("[Nezamy Assistant] Content script injection check:", err);
    return false;
  }
}

async function callNajizApi(path, body, wantsText = false, retryCount = 0) {
  const tabId = await getActiveNajizTab();
  await ensureContentScriptInjected(tabId);
  await paceClientRequest();

  try {
    const res = await Promise.race([
      chrome.tabs.sendMessage(tabId, {
        type: "nezamy:fetch",
        path,
        body,
        wantsText
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("relay-timeout")), 90000))
    ]);

    if (!res || !res.ok) {
      if (res?.status === 401 || res?.status === 403) {
        throw new Error("انتهت صلاحية الجلسة في التبويب المفتوح. يرجى تحديث صفحة البوابة وتسجيل الدخول مجدداً.");
      }
      throw new Error(res?.error || `تعذر استكمال الاستعلام (رمز ${res?.status || 0})`);
    }

    return wantsText ? res.text : res.json;
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);

    if (
      (errorMsg.includes("Receiving end does not exist") || errorMsg.includes("Could not establish connection")) &&
      retryCount < 2
    ) {
      if (chrome.scripting && chrome.scripting.executeScript) {
        try {
          await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
          await new Promise((r) => setTimeout(r, 350));
          return callNajizApi(path, body, wantsText, retryCount + 1);
        } catch (_) {}
      }
    }

    if (errorMsg === "relay-timeout" && retryCount < 1) {
      await chrome.tabs.reload(tabId);
      await new Promise((r) => setTimeout(r, 6000));
      return callNajizApi(path, body, wantsText, retryCount + 1);
    }

    if (errorMsg.includes("Receiving end does not exist") || errorMsg.includes("Could not establish connection")) {
      throw new Error("لم يتم تنشيط سكريبت القراءة داخل التبويب بعد. يرجى تحديث صفحة البوابة (F5) ثم إعادة المحاولة.");
    }

    throw err;
  }
}

// ═════════════════════════════════════════════════════════════════
// 4. تحديد صفة تمثيل المحامي/المستخدم وفحص حساسية العناوين
// ═════════════════════════════════════════════════════════════════

function normalizeArabicText(str) {
  return String(str || "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * يحدد هل يمثل المستخدم الحالي جانب «المدعي» أم «المدعى عليه» في هذه القضية بعينها
 * لمنع انعكاس تصنيف المجلدين (03 مذكرات موكلي) و(04 مذكرات الخصم) عندما يكون الموكل مدعى عليه.
 */
function resolveClientSide(partiesArr, liveUserName = null, basicInfo = null) {
  const cleanUser = normalizeArabicText(liveUserName);
  const genericUsers = ["مستخدم ناجز", "مستخدم منصه معين", ""];
  const hasRealUser = cleanUser && !genericUsers.includes(cleanUser);
  const userTokens = hasRealUser ? cleanUser.split(" ").filter((w) => w.length >= 3) : [];

  const matchesUserName = (candidate) => {
    const normCand = normalizeArabicText(candidate);
    if (!normCand || !hasRealUser) return false;
    if (normCand.includes(cleanUser) || cleanUser.includes(normCand)) return true;
    if (userTokens.length >= 2) {
      const matchedCount = userTokens.filter((tok) => normCand.includes(tok)).length;
      return matchedCount >= 2;
    }
    return false;
  };

  for (const p of Array.isArray(partiesArr) ? partiesArr : []) {
    const roleText = normalizeArabicText(
      p.partyTypeName || p.partyRole || p.roleName || p.characteristic || p.partyKind || ""
    );
    const isDefRole = /مدعي عليه|المدعي عليه|مستأنف ضده|منفذ ضده/.test(roleText);
    const isPlRole = !isDefRole && /مدعي|المدعي|طالب|مستانف/.test(roleText);

    const repList = Array.isArray(p.representatives)
      ? p.representatives
      : Array.isArray(p.agents)
        ? p.agents
        : [];
    const repNames = repList
      .map((r) => r?.fullName || r?.name || r?.agentName || "")
      .concat([p.agentName, p.representativeName, p.lawyerName, p.fullName, p.name, p.partyName]);

    const flaggedAsCurrent = Boolean(p.isCurrentUser || p.isCurrentLawyer || p.isRepresentedByCurrentUser);
    const nameMatched = repNames.some((n) => matchesUserName(n));

    if (flaggedAsCurrent || nameMatched) {
      if (isDefRole) return "defendant";
      if (isPlRole) return "plaintiff";
    }
  }

  if (basicInfo && hasRealUser) {
    if (matchesUserName(basicInfo.defendantName) && !matchesUserName(basicInfo.prosecutorName)) {
      return "defendant";
    }
    if (matchesUserName(basicInfo.prosecutorName)) {
      return "plaintiff";
    }
  }

  return "plaintiff";
}

function isRoleOnClientSide(roleRaw, clientSide = "plaintiff") {
  const normRole = normalizeArabicText(roleRaw);
  if (!normRole) return clientSide === "plaintiff";
  const isDefendantUploader = /مدعي عليه|المدعي عليه|وكيل المدعي عليه|ممثل المدعي عليه/.test(normRole);
  const isPlaintiffUploader = !isDefendantUploader && /مدعي|المدعي|وكيل المدعي|ممثل المدعي/.test(normRole);
  if (clientSide === "defendant") {
    return isDefendantUploader;
  }
  if (isDefendantUploader) return false;
  return isPlaintiffUploader || true;
}

function detectAttachmentSensitivityFlags(titleStr) {
  const norm = normalizeArabicText(titleStr);
  const containsIdentityCardHint = /هويه وطنيه|بطاقه احوال|صوره الهويه|اقامه/.test(norm);
  const containsClassifiedHint = /سري للغايه|سري جدا|وثيقه سريه|مكتوم/.test(norm);
  return {
    containsIdentityCardHint,
    containsClassifiedHint
  };
}

function countTreeFiles(attachmentsTree) {
  if (!attachmentsTree || typeof attachmentsTree !== "object") return 0;
  return Object.values(attachmentsTree).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
}

// ═════════════════════════════════════════════════════════════════
// 5. محرك المزامنة الشاملة للقضية والمرفقات السداسية (Harvesting Engine)
// ═════════════════════════════════════════════════════════════════

async function harvestCaseBundle(objectKey, basicInfo = null, options = {}) {
  const includeAttachments = options.includeAttachments !== false;
  const liveUserName = options.liveUserName || null;
  if (!objectKey) throw new Error("معرف القضية (objectKey) مطلوب.");

  const detail = await callNajizApi(`${BASE_LAWSUIT}/icms/api/cases/${objectKey}`).catch(() => null);
  const parties = await callNajizApi(`${BASE_LAWSUIT}/icms/api/cases/${objectKey}/parties-details`).catch(() => []);
  let sessions = await callNajizApi(`${BASE_LAWSUIT}/icms/api/cases/${objectKey}/sessions`).catch(() => []);

  if (includeAttachments && Array.isArray(sessions)) {
    for (const session of sessions) {
      if (!session.sessionMinutesText && session.sessionId) {
        try {
          const sessionDetail = await callNajizApi(
            `${BASE_LAWSUIT}/icms/api/cases/${objectKey}/sessions/${session.sessionId}`
          ).catch(() => null);
          if (sessionDetail?.sessionMinutes) {
            session.sessionMinutesText = sessionDetail.sessionMinutes;
          }
        } catch (_) {}
      }
    }
  }

  const [judgments, decisions, requests, caseAttachments, exchangedMemos, notifications] = includeAttachments
    ? await Promise.all([
        callNajizApi(`${BASE_LAWSUIT}/icms/api/cases/${objectKey}/judgments`).catch(() => []),
        callNajizApi(`${BASE_LAWSUIT}/icms/api/cases/${objectKey}/decisions`).catch(() => []),
        callNajizApi(`/applications/lawsuit/CasesRequests/api/icms-cases/${objectKey}/related-requests`).catch(() => []),
        callNajizApi(`${BASE_LAWSUIT}/icms/api/cases/${objectKey}/attachments`).catch(() => []),
        callNajizApi(`${BASE_LAWSUIT}/icms/api/cases/${objectKey}/memorandums`).catch(() => []),
        callNajizApi(`${BASE_LAWSUIT}/icms/api/cases/${objectKey}/notifications`).catch(() => [])
      ])
    : [[], [], [], [], [], []];

  const normArr = (v) =>
    Array.isArray(v) ? v : Array.isArray(v?.list) ? v.list : Array.isArray(v?.data) ? v.data : [];

  const sessionsArr = normArr(sessions);
  const partiesArr = normArr(parties);
  const judgmentsArr = normArr(judgments);
  const decisionsArr = normArr(decisions);
  const requestsArr = normArr(requests);
  const rawAttachmentsArr = normArr(caseAttachments);
  const memosArr = normArr(exchangedMemos);
  const notificationsArr = normArr(notifications);

  const mergedInfo = detail || basicInfo || {};
  const caseFolderCode = mergedInfo.caseCode || objectKey;
  const nezamyBackupConsent = Boolean(options.nezamyBackupConsent);
  const detectedClientSide = resolveClientSide(partiesArr, liveUserName, mergedInfo);

  const attachmentsTree = {
    "01_صحيفة_الدعوى_وتذكرة_القيد": [],
    "02_ضبوط_ومحاضر_الجلسات": [],
    "03_مذكراتي_ومستندات_موكلي": [],
    "04_مذكرات_ومستندات_الخصم": [],
    "05_تقارير_الخبرة_والطلبات_العارضة": [],
    "06_الأحكام_والصكوك_والقرارات": []
  };

  if (includeAttachments) {
    if (mergedInfo.lawsuitReportUrl) {
      attachmentsTree["01_صحيفة_الدعوى_وتذكرة_القيد"].push({
        kind: "lawsuit_sheet",
        title: `صحيفة الدعوى الرسمية - ${caseFolderCode}`,
        sourcePath: mergedInfo.lawsuitReportUrl,
        partySide: "plaintiff",
        nezamyCategory: "briefs",
        nezamyTargetTab: "documents"
      });
    }
    if (mergedInfo.distributionTicketUrl) {
      attachmentsTree["01_صحيفة_الدعوى_وتذكرة_القيد"].push({
        kind: "distribution_ticket",
        title: `تذكرة قيد وتوزيع القضية - ${caseFolderCode}`,
        sourcePath: mergedInfo.distributionTicketUrl,
        partySide: "court",
        nezamyCategory: "correspondence",
        nezamyTargetTab: "documents"
      });
    }

    sessionsArr.forEach((s, idx) => {
      if (s.sessionMinutesText || s.sessionMinutes) {
        attachmentsTree["02_ضبوط_ومحاضر_الجلسات"].push({
          kind: "session_minutes",
          sessionId: s.sessionId || idx + 1,
          title: `محضر ضبط الجلسة رقم (${idx + 1}) - ${s.hijriDate || s.sessionDate || ""}`,
          textContent: s.sessionMinutesText || s.sessionMinutes,
          partySide: "court",
          nezamyCategory: "correspondence",
          nezamyTargetTab: "documents"
        });
      }
      if (Array.isArray(s.attachments)) {
        s.attachments.forEach((att) => {
          const isMine = isRoleOnClientSide(att.uploadedByRole || att.partyRole || "", detectedClientSide);
          const bucket = isMine ? "03_مذكراتي_ومستندات_موكلي" : "04_مذكرات_ومستندات_الخصم";
          const attTitle = att.fileName || att.title || "مرفق جلسة";
          attachmentsTree[bucket].push({
            kind: "session_attachment",
            sessionId: s.sessionId,
            title: attTitle,
            sourcePath: att.downloadUrl || att.url || null,
            partySide: isMine ? "client" : "opponent",
            sensitivityFlags: detectAttachmentSensitivityFlags(attTitle),
            nezamyCategory: "evidence",
            nezamyTargetTab: "documents"
          });
        });
      }
    });

    memosArr.forEach((m, idx) => {
      const isMine = isRoleOnClientSide(m.submitterRole || m.partyType || "", detectedClientSide);
      const bucket = isMine ? "03_مذكراتي_ومستندات_موكلي" : "04_مذكرات_ومستندات_الخصم";
      const memoTitle = m.title || `مذكرة ترافع (${m.submitterName || ""})`;
      attachmentsTree[bucket].push({
        kind: "memorandum",
        memoId: m.id || idx + 1,
        title: memoTitle,
        textContent: m.content || m.body || null,
        submittedAt: m.createdDate || m.hijriDate || null,
        sourcePath: m.attachmentUrl || null,
        partySide: isMine ? "client" : "opponent",
        sensitivityFlags: detectAttachmentSensitivityFlags(memoTitle),
        nezamyCategory: "briefs",
        nezamyTargetTab: "documents"
      });
    });

    rawAttachmentsArr.forEach((att, idx) => {
      const isMine = isRoleOnClientSide(att.partyRole || att.uploadedByRole || "", detectedClientSide);
      const bucket = isMine ? "03_مذكراتي_ومستندات_موكلي" : "04_مذكرات_ومستندات_الخصم";
      const attTitle = att.fileName || att.name || `مرفق قضية (${idx + 1})`;
      attachmentsTree[bucket].push({
        kind: "case_attachment",
        attachmentId: att.id || idx + 1,
        title: attTitle,
        sourcePath: att.downloadUrl || att.fileUrl || null,
        partySide: isMine ? "client" : "opponent",
        sensitivityFlags: detectAttachmentSensitivityFlags(attTitle),
        nezamyCategory: "evidence",
        nezamyTargetTab: "documents"
      });
    });

    requestsArr.forEach((req, idx) => {
      attachmentsTree["05_تقارير_الخبرة_والطلبات_العارضة"].push({
        kind: "case_request",
        requestId: req.id || req.requestNumber || idx + 1,
        title: `${req.requestTypeName || "طلب على القضية"} - ${req.requestStatusName || ""}`,
        submittedAt: req.requestDate || req.hijriDate || null,
        sourcePath: req.attachmentUrl || null,
        partySide: "neutral",
        nezamyCategory: "correspondence",
        nezamyTargetTab: "documents"
      });
    });

    judgmentsArr.forEach((j, idx) => {
      attachmentsTree["06_الأحكام_والصكوك_والقرارات"].push({
        kind: "judgment_deed",
        judgmentId: j.id || idx + 1,
        title: `صك حكم - ${j.judgmentTypeName || mergedInfo.caseStatusName || ""}`,
        textContent: j.judgmentText || j.rulingText || null,
        sourcePath: j.deedPrintUrl || j.downloadUrl || null,
        partySide: "court",
        nezamyCategory: "judgments",
        nezamyTargetTab: "documents"
      });
    });

    decisionsArr.forEach((d, idx) => {
      attachmentsTree["06_الأحكام_والصكوك_والقرارات"].push({
        kind: "judicial_decision",
        decisionId: d.id || idx + 1,
        title: `قرار قضائي (${idx + 1}) - ${d.decisionDate || ""}`,
        textContent: d.decisionText || null,
        partySide: "court",
        nezamyCategory: "judgments",
        nezamyTargetTab: "documents"
      });
    });
  }

  const visualCaseTree = {
    rootCaseNode: {
      caseCode: caseFolderCode,
      caseType: mergedInfo.caseTypeName || "دعوى قضائية",
      status: mergedInfo.caseStatusName || "قيد النظر",
      court: mergedInfo.courtName || "المحاكم العامة",
      circle: mergedInfo.subCircleName || null,
      detectedClientSide,
      replyRequiredAlert: Boolean(mergedInfo.caseLawsuitReplyRequired)
    },
    sessionNodes: sessionsArr.map((s, idx) => ({
      order: idx + 1,
      sessionId: s.sessionId || `s-${idx + 1}`,
      date: s.sessionDate || null,
      hijriDate: s.hijriDate || null,
      status: s.sessionStatusName || s.status || "مجدولة",
      isUpcoming: s.sessionDate ? new Date(s.sessionDate).getTime() > Date.now() : false,
      mySubmissions: memosArr.filter((m) => isRoleOnClientSide(m.submitterRole || m.partyType || "", detectedClientSide)),
      opponentSubmissions: memosArr.filter((m) => !isRoleOnClientSide(m.submitterRole || m.partyType || "", detectedClientSide)),
      courtOutcomeAndMinutes: s.sessionMinutesText || s.sessionMinutes || s.sessionResult || null
    })),
    graphAttachmentAndProceduralMap: {
      preLitigationSlot: {
        supportedPortals: ["taradhi", "efaa"],
        attachedDocs: attachmentsTree["01_صحيفة_الدعوى_وتذكرة_القيد"],
        nodeType: "doc",
        edgeType: "neutral"
      },
      sessionLinkedAttachments: {
        minutesDocs: attachmentsTree["02_ضبوط_ومحاضر_الجلسات"],
        myClientDocs: attachmentsTree["03_مذكراتي_ومستندات_موكلي"].map((d) => ({
          ...d,
          graphNodeType: "doc",
          graphEdgeType: "support"
        })),
        opponentDocs: attachmentsTree["04_مذكرات_ومستندات_الخصم"].map((d) => ({
          ...d,
          graphNodeType: "doc",
          graphEdgeType: "conflict"
        })),
        ancillaryExpertAndRequests: attachmentsTree["05_تقارير_الخبرة_والطلبات_العارضة"].map((d) => ({
          ...d,
          graphNodeType: "evidence",
          graphEdgeType: "neutral",
          sourcePortalHint: "khibrah_or_court"
        }))
      },
      postJudgmentSlot: {
        judgmentDeeds: attachmentsTree["06_الأحكام_والصكوك_والقرارات"],
        linkedExecutionPortals: ["admin_exec", "infath"],
        nodeType: "event"
      }
    }
  };

  return {
    objectKey,
    portal: "najiz",
    harvestedAt: new Date().toISOString(),
    includeAttachments,
    detectedClientSide,
    backupConsent: {
      syncAndBackupToNezamyWorkspace: nezamyBackupConsent,
      localDeviceArchiveEnabled: Boolean(options.autoFolderSave),
      userExplicitCommandAt: new Date().toISOString()
    },
    storageRouting: {
      primaryDestination: nezamyBackupConsent ? "nezamy_isolated_encrypted_workspace" : "local_device_archive_only",
      localArchiveSubpath: `الأرشيف_القضائي_الاحتياطي/najiz/case_${caseFolderCode}`,
      nezamyCaseTabsMapping: {
        overview: "basicInfo + detail + الموقف العام",
        hearings: "sessions + مواعيد الجلسات القادمة والمنبهات الـ 4",
        timeline: "CaseTimeline (تسلسل الجلسات والمذكرات والقرارات)",
        graph: "visualCaseTree + المرفقات الـ 6 متصلة مباشرة بعقد الجراف + الفروع الوسيطة (تراضي، خبرة، التنفيذ الإداري، إنفاذ، إيفاء)",
        deadlines: "مواعيد الرد الإلزامي ومهل الاعتراض (30 يوماً / 10 أيام) مع امتداد الإجازات الرسمية",
        stages: "caseStatusName / درجة التقاضي",
        team: "parties (أطراف الدعوى والوكلاء)",
        firmVisibilityRule: "strict_per_lawyer_isolation",
        documentsAndArchive: "attachmentsTree بفروعها الـ 6 داخل تبويب المستندات والأرشيف (دون المساس بالخزنة)"
      }
    },
    basicInfo: basicInfo || null,
    detail: detail || basicInfo || null,
    parties: partiesArr,
    sessions: sessionsArr,
    memorandums: memosArr,
    notifications: notificationsArr,
    judgments: judgmentsArr,
    decisions: decisionsArr,
    requests: requestsArr,
    attachmentsTree,
    visualCaseTree
  };
}

async function harvestCasesList(pageIndex = 0, pageSize = 20) {
  const path = `${BASE_LAWSUIT}/ocelot/api/my-cases?pageSize=${pageSize}&pageIndex=${pageIndex}`;
  return callNajizApi(path);
}

async function harvestFilteredCasesList(options = {}) {
  const {
    statusFilter = "active",
    partyKeyword = "",
    caseCode = "",
    limit = 10,
    maxPages = 25
  } = options;

  const allMatchedCases = [];
  let pageIndex = 0;
  const pageSize = 10;
  let totalInNajiz = 0;

  while (allMatchedCases.length < limit && pageIndex < maxPages) {
    const listRes = await harvestCasesList(pageIndex, pageSize);
    const rawList = listRes?.list || listRes?.data || listRes?.result || listRes?.items || listRes;
    const pageCases = Array.isArray(rawList)
      ? rawList
      : Array.isArray(rawList?.list)
        ? rawList.list
        : Array.isArray(rawList?.data)
          ? rawList.data
          : [];

    if (!pageCases || pageCases.length === 0) break;
    if (listRes?.totalCount) totalInNajiz = listRes.totalCount;

    for (const c of pageCases) {
      if (caseCode) {
        const cleanCode = String(caseCode).trim();
        const curCode = String(c.caseCode || "");
        const curKey = String(c.objectKey || "");
        if (!curCode.includes(cleanCode) && !curKey.includes(cleanCode)) {
          continue;
        }
      }

      if (statusFilter === "active") {
        const isStatusActive = c.caseStatusId === 9 || (c.caseStatusName && c.caseStatusName.includes("قيد النظر"));
        if (!isStatusActive) continue;
      } else if (statusFilter === "closed") {
        const isStatusClosed = c.caseStatusId !== 9 && !(c.caseStatusName && c.caseStatusName.includes("قيد النظر"));
        if (!isStatusClosed) continue;
      }

      if (partyKeyword && partyKeyword.trim()) {
        const kw = partyKeyword.trim().toLowerCase();
        const pName = (c.prosecutorName || "").toLowerCase();
        const dName = (c.defendantName || "").toLowerCase();
        if (!pName.includes(kw) && !dName.includes(kw)) {
          continue;
        }
      }

      allMatchedCases.push(c);
      if (allMatchedCases.length >= limit) break;
    }

    if (listRes?.hasNextPage === false || pageCases.length < pageSize) {
      break;
    }

    pageIndex++;
    await paceClientRequest();
  }

  return { cases: allMatchedCases, totalInNajiz };
}

async function harvestWekalat() {
  const path = "/applications/wekalat/api/Procuration/search";
  const asAgent = await callNajizApi(path, { roleId: 1332, pageIndex: 0, pageSize: 50 }).catch(() => []);
  const asPrincipal = await callNajizApi(path, { roleId: 1331, pageIndex: 0, pageSize: 50 }).catch(() => []);
  return { asAgent, asPrincipal, harvestedAt: new Date().toISOString() };
}

// ═════════════════════════════════════════════════════════════════
// 6. إعدادات الحساب وطابور المزامنة الآمن (Zero Data Loss Outbox)
// ═════════════════════════════════════════════════════════════════

async function getConfig() {
  const data = await chrome.storage.local.get([
    "nezamy_server_url",
    "nezamy_api_key",
    "nezamy_sync_enabled",
    "nezamy_onboarding_done",
    "nezamy_user_role",
    "nezamy_paired_user_name",
    "nezamy_bound_gov_identity",
    "nezamy_auto_local_save"
  ]);
  return {
    serverUrl: (data.nezamy_server_url || DEFAULT_SERVER_URL).replace(/\/$/, ""),
    apiKey: data.nezamy_api_key || "",
    syncEnabled: data.nezamy_sync_enabled !== false,
    onboardingDone: Boolean(data.nezamy_onboarding_done),
    userRole: data.nezamy_user_role || "lawyer",
    pairedUserName: data.nezamy_paired_user_name || null,
    boundGovIdentity: data.nezamy_bound_gov_identity || null,
    autoLocalSave: Boolean(data.nezamy_auto_local_save)
  };
}

async function saveHarvestLocally(type, data) {
  const now = Date.now();
  const record = {
    type,
    harvestedAt: new Date(now).toISOString(),
    timestamp: now,
    data
  };
  await chrome.storage.local.set({
    "nezamy.last_sync": now,
    "nezamy.last_harvest": record
  });
  return record;
}

async function getPendingSyncQueue() {
  const st = await chrome.storage.local.get(["nezamy.pending_sync_queue"]);
  return Array.isArray(st["nezamy.pending_sync_queue"]) ? st["nezamy.pending_sync_queue"] : [];
}

async function enqueuePendingSync(bundle, reason = "queued_until_nezamy_ready") {
  const queue = await getPendingSyncQueue();
  const dedupeKey = `${bundle?.portal || "najiz"}:${bundle?.objectKey || bundle?.sourceUrl || Date.now()}`;
  const filtered = queue.filter((item) => item.dedupeKey !== dedupeKey);
  filtered.push({
    dedupeKey,
    queuedAt: new Date().toISOString(),
    reason,
    bundle
  });
  const trimmed = filtered.slice(-100);
  await chrome.storage.local.set({ "nezamy.pending_sync_queue": trimmed });
  return trimmed.length;
}

async function pushBundleToNezamy(bundle, options = {}) {
  const { serverUrl, apiKey, syncEnabled, userRole } = await getConfig();
  const enrichedBundle = {
    ...bundle,
    subscriberContext: {
      userRole,
      syncedFromHeadlessWorker: true,
      syncedAt: new Date().toISOString()
    }
  };

  if (!syncEnabled) {
    return { skipped: true, reason: "disabled-by-user" };
  }

  const candidateEndpoints = [
    `${serverUrl}/api/v1/workspace/import-archive`,
    `${serverUrl}/api/v1/gov-sync/batches`,
    `${serverUrl}/api/v1/najiz/sync`
  ];
  const headers = { "Content-Type": "application/json" };
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  try {
    let response = null;
    for (let i = 0; i < candidateEndpoints.length; i++) {
      response = await fetch(candidateEndpoints[i], {
        method: "POST",
        headers,
        credentials: apiKey ? "omit" : "include",
        body: JSON.stringify(enrichedBundle)
      });
      if (response.status !== 404 || i === candidateEndpoints.length - 1) {
        break;
      }
    }

    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {}

    if (!response.ok) {
      if (!options.isQueueRetry) {
        const queuedCount = await enqueuePendingSync(enrichedBundle, `http_${response.status}`);
        return {
          ok: false,
          queued: true,
          queuedCount,
          status: response.status,
          error: "تم حفظ السحبة في طابور المزامنة الآمن داخل الإضافة، وستُرفع تلقائياً فور فتح أو ربط حسابك في نظامي."
        };
      }
      return { ok: false, status: response.status };
    }

    return json || { ok: true, status: response.status, syncedHeadless: true };
  } catch (err) {
    if (!options.isQueueRetry) {
      const queuedCount = await enqueuePendingSync(enrichedBundle, "offline_or_closed");
      return {
        ok: false,
        queued: true,
        queuedCount,
        error: "تم حفظ السحبة بأمان في طابور المزامنة المحلي؛ سيتم رفعها تلقائياً إلى مساحتك في نظامي فور الاتصال."
      };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function flushPendingSyncQueue() {
  const queue = await getPendingSyncQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  const remaining = [];
  let flushed = 0;
  for (const entry of queue) {
    const res = await pushBundleToNezamy(entry.bundle, { isQueueRetry: true });
    if (res && res.ok) {
      flushed++;
    } else {
      remaining.push(entry);
    }
  }
  await chrome.storage.local.set({ "nezamy.pending_sync_queue": remaining });
  return { flushed, remaining: remaining.length };
}

if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (changeInfo.status === "complete" && tab?.url && isTrustedNezamyOrigin(tab.url)) {
      flushPendingSyncQueue().catch(() => null);
    }
  });
}

// ═════════════════════════════════════════════════════════════════
// 7. الاستماع لأوامر واجهة الإضافة (Popup Messages)
// ═════════════════════════════════════════════════════════════════

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.type === "COMPLETE_ONBOARDING") {
    chrome.storage.local
      .set({
        nezamy_onboarding_done: true,
        nezamy_user_role: message.userRole || "lawyer",
        nezamy_sync_enabled: message.dualBackup !== false,
        nezamy_auto_local_save: Boolean(message.autoLocalSave),
        ...(message.serverUrl ? { nezamy_server_url: message.serverUrl } : {}),
        ...(message.apiKey ? { nezamy_api_key: message.apiKey } : {})
      })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (message.type === "PAIR_WITH_NEZAMY") {
    (async () => {
      try {
        const cfg = await getConfig();
        const nezamyTabs = await chrome.tabs.query({
          url: ["https://*.nezamy.sa/*", "https://nezamy.sa/*", "http://localhost:3000/*"]
        });
        if (nezamyTabs && nezamyTabs.length > 0) {
          const activeUrl = new URL(nezamyTabs[0].url);
          await chrome.storage.local.set({
            nezamy_server_url: activeUrl.origin,
            nezamy_sync_enabled: true,
            nezamy_onboarding_done: true
          });
          const flushRes = await flushPendingSyncQueue();
          sendResponse({
            ok: true,
            pairedOrigin: activeUrl.origin,
            flushedCount: flushRes.flushed,
            message: `تم اكتشاف جلستك المفتوحة في (${activeUrl.origin}) وربط الإضافة بنجاح.`
          });
          return;
        }
        const targetOrigin = cfg.serverUrl || DEFAULT_SERVER_URL;
        await chrome.tabs.create({ url: `${targetOrigin}/dashboard?pair_extension=1` });
        sendResponse({
          ok: true,
          openedTab: true,
          message: "تم فتح منصة نظامي لإتمام الربط الأول لمرة واحدة؛ بعدها ستعمل المزامنة تلقائياً حتى لو كان تبويب الموقع مغلقاً."
        });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (message.type === "FLUSH_SYNC_QUEUE") {
    flushPendingSyncQueue()
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "CONFIRM_GOV_IDENTITY") {
    chrome.storage.local
      .set({ nezamy_bound_gov_identity: message.userName || null })
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "OPEN_PORTAL_URL") {
    const cfg = PORTALS_CONFIG[message.portal] || PORTALS_CONFIG.najiz;
    chrome.tabs.create({ url: cfg.entryUrl });
    sendResponse({ ok: true, entryUrl: cfg.entryUrl });
    return false;
  }

  if (message.type === "SWITCH_NAJIZ_PROFILE") {
    (async () => {
      try {
        const tabId = await getActiveNajizTab();
        await ensureContentScriptInjected(tabId);
        const res = await chrome.tabs.sendMessage(tabId, {
          type: "nezamy:switch-profile",
          targetProfile: message.targetProfile
        });
        sendResponse(res || { ok: false, error: "لم يستجب التبويب لطلب التبديل." });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    })();
    return true;
  }

  if (message.type === "SYNC_PORTAL_RECORDS" || message.type === "SYNC_MOEEN_CASES") {
    if (isSyncInProgress) {
      sendResponse({ ok: false, error: "توجد عملية مزامنة أخرى جارية حالياً." });
      return false;
    }
    isSyncInProgress = true;
    (async () => {
      try {
        const targetPortal = message.type === "SYNC_MOEEN_CASES" ? "moeen" : (message.portal || "moeen");
        const cfg = PORTALS_CONFIG[targetPortal] || PORTALS_CONFIG.moeen;
        const tab = await getPortalTab(targetPortal);
        await ensureContentScriptInjected(tab.id);
        const extractRes = await chrome.tabs.sendMessage(tab.id, {
          type: "nezamy:portal-dom-extract",
          portal: targetPortal,
          options: {
            statusFilter: message.statusFilter || "all",
            partyKeyword: message.partyKeyword || "",
            caseCode: message.caseCode || "",
            parentCaseCode: message.parentCaseCode || "",
            linkedStageType: message.linkedStageType || "auto",
            limit: Number(message.limit) || 25
          }
        });

        if (!extractRes || !extractRes.ok) {
          throw new Error(extractRes?.error || `تعذر قراءة البيانات من (${cfg.shortName}). تأكد من اكتمال تحميل الجدول في الصفحة.`);
        }

        const nezamyBackupConsent = message.nezamyBackupConsent !== false;
        const autoFolderSave = Boolean(message.autoFolderSave);
        const portalPayload = {
          portal: targetPortal,
          portalName: cfg.name,
          portalNature: cfg.portalNature,
          visibilityPolicy: "strict_per_lawyer_isolation",
          ...(targetPortal === "taradhi"
            ? {
                conciliationPrivilegePolicy: {
                  enabled: true,
                  confidentialDeliberationsProtected: true
                }
              }
            : {}),
          parentCaseLink: {
            isProceduralSubStage: cfg.portalNature === "procedural_ancillary",
            explicitParentCaseCode: message.parentCaseCode || null,
            linkedStagePlacement: message.linkedStageType || "auto"
          },
          sourceUrl: extractRes.pageUrl,
          harvestedAt: new Date().toISOString(),
          backupConsent: {
            syncAndBackupToNezamyWorkspace: nezamyBackupConsent,
            localDeviceArchiveEnabled: autoFolderSave,
            userExplicitCommandAt: new Date().toISOString()
          },
          totalInPortal: extractRes.totalInPortal || 0,
          syncedCount: extractRes.cases.length,
          casesList: extractRes.cases
        };

        await saveHarvestLocally(`${targetPortal}_records`, portalPayload);
        const localArchive = await triggerOrganizedLocalArchive(
          targetPortal,
          `${targetPortal}_${Date.now()}`,
          portalPayload,
          autoFolderSave
        );
        let pushResult = { skipped: true };
        if (nezamyBackupConsent) {
          pushResult = await pushBundleToNezamy(portalPayload);
        }

        sendResponse({
          ok: true,
          portal: targetPortal,
          portalNature: cfg.portalNature,
          data: portalPayload,
          localArchive,
          pushResult,
          syncedCount: extractRes.cases.length,
          totalInNajiz: extractRes.totalInPortal || extractRes.cases.length,
          receiptMetrics: {
            portalShortName: cfg.shortName,
            casesCount: extractRes.cases.length,
            sessionsCount: 0,
            minutesCount: 0,
            attachmentsCount: 0,
            syncState: !nezamyBackupConsent
              ? "local_only"
              : pushResult?.ok
                ? "synced_cloud"
                : "queued_outbox",
            localSaved: Boolean(localArchive?.saved)
          }
        });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      } finally {
        isSyncInProgress = false;
      }
    })();
    return true;
  }

  if (message.type === "CHECK_STATUS") {
    (async () => {
      try {
        const focusedPortal = await detectFocusedGovPortal();
        const portalKey = message.portal || focusedPortal || "najiz";
        const portalCfg = PORTALS_CONFIG[portalKey] || PORTALS_CONFIG.najiz;
        const tabObj = await getPortalTab(portalKey).catch(() => null);
        const tabId = tabObj ? tabObj.id : null;
        let tabInfo = null;
        if (tabId) {
          await ensureContentScriptInjected(tabId);
          tabInfo = await chrome.tabs.sendMessage(tabId, { type: "nezamy:probe" }).catch(() => null);
        }
        const config = await getConfig();
        const pendingQueue = await getPendingSyncQueue();
        const storage = await chrome.storage.local.get(["nezamy.last_sync", "nezamy.last_harvest"]);

        const genericNames = ["مستخدم ناجز", "مستخدم منصة معين", null, ""];
        const liveGovName = tabInfo?.userName || null;
        let identityMismatch = false;
        if (liveGovName && !genericNames.includes(liveGovName)) {
          if (!config.boundGovIdentity) {
            await chrome.storage.local.set({ nezamy_bound_gov_identity: liveGovName });
          } else if (config.boundGovIdentity !== liveGovName) {
            identityMismatch = true;
          }
        }

        sendResponse({
          ok: true,
          onboardingDone: config.onboardingDone,
          userRole: config.userRole,
          pairedWithNezamy: Boolean(config.apiKey),
          pairedUserName: config.pairedUserName,
          pendingQueueCount: pendingQueue.length,
          identityMismatch,
          boundGovIdentity: config.boundGovIdentity,
          detectedPortal: portalKey,
          portalName: portalCfg.name,
          portalShortName: portalCfg.shortName,
          portalNature: portalCfg.portalNature,
          portalEntryUrl: portalCfg.entryUrl,
          hasNajizTab: tabId !== null,
          tabLoggedIn: tabInfo?.loggedIn === true,
          userName: tabInfo?.userName || null,
          activeProfile: tabInfo?.activeProfile || null,
          activeProfileId: tabInfo?.activeProfileId || null,
          tabUrl: tabInfo?.url || null,
          serverUrl: config.serverUrl,
          hasApiKey: Boolean(config.apiKey),
          syncEnabled: config.syncEnabled,
          autoLocalSave: config.autoLocalSave,
          lastSync: storage["nezamy.last_sync"] || null,
          lastHarvest: storage["nezamy.last_harvest"] || null,
          isSyncing: isSyncInProgress
        });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (message.type === "SYNC_CASE") {
    if (isSyncInProgress) {
      sendResponse({ ok: false, error: "توجد عملية مزامنة أخرى جارية حالياً." });
      return false;
    }

    isSyncInProgress = true;
    (async () => {
      try {
        let objectKey = message.objectKey;
        let matchedItem = null;

        if (objectKey) {
          const normalized = objectKey
            .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
            .replace(/[^0-9a-zA-Z_-]/g, "");
          if (/^\d{7,}$/.test(normalized)) {
            objectKey = normalized;
          }
        }
        if (objectKey && /^\d+$/.test(objectKey.trim())) {
          const targetCode = objectKey.trim();
          const filterRes = await harvestFilteredCasesList({ caseCode: targetCode, limit: 1 });
          if (filterRes.cases.length > 0) {
            matchedItem = filterRes.cases[0];
            objectKey = matchedItem.objectKey;
          } else {
            throw new Error(`لم يتم العثور على قضية بالرقم (${targetCode}) في الحساب المفتوح حالياً.`);
          }
        }

        const tabId = await getActiveNajizTab();
        await ensureContentScriptInjected(tabId);
        const probeInfo = await chrome.tabs.sendMessage(tabId, { type: "nezamy:probe" }).catch(() => null);

        if (!objectKey) {
          const tab = await chrome.tabs.get(tabId);
          const url = new URL(tab.url);
          const match =
            url.pathname.match(/\/cases\/([a-zA-Z0-9_-]+)/) ||
            url.pathname.match(/\/lawsuit\/([a-zA-Z0-9_-]+)/) ||
            url.search.match(/(?:caseId|objectKey|id)=([a-zA-Z0-9_-]+)/i);
          if (match) objectKey = match[1];
        }

        if (!objectKey) {
          throw new Error("يرجى فتح صفحة القضية أولاً أو إدخال رقم القضية في الحقل المخصص.");
        }

        const includeAttachments = message.includeAttachments !== false;
        const nezamyBackupConsent = message.nezamyBackupConsent !== false;
        const autoFolderSave = Boolean(message.autoFolderSave);

        const bundle = await harvestCaseBundle(objectKey, matchedItem, {
          includeAttachments,
          nezamyBackupConsent,
          autoFolderSave,
          liveUserName: probeInfo?.userName || null
        });
        await saveHarvestLocally("case_bundle", bundle);

        const caseCodeStr = matchedItem?.caseCode || bundle.basicInfo?.caseCode || bundle.detail?.caseCode || objectKey;
        const localArchive = await triggerOrganizedLocalArchive(
          "najiz",
          `case_${caseCodeStr}`,
          bundle,
          autoFolderSave
        );
        const pushResult = nezamyBackupConsent
          ? await pushBundleToNezamy(bundle)
          : { pushed: false, reason: "local-only" };

        const sessionsCount = Array.isArray(bundle.sessions) ? bundle.sessions.length : 0;
        const minutesCount = Array.isArray(bundle.attachmentsTree?.["02_ضبوط_ومحاضر_الجلسات"])
          ? bundle.attachmentsTree["02_ضبوط_ومحاضر_الجلسات"].length
          : 0;
        const attachmentsCount = countTreeFiles(bundle.attachmentsTree);

        sendResponse({
          ok: true,
          bundle,
          localArchive,
          result: pushResult,
          bundleSummary: {
            objectKey,
            caseCode: caseCodeStr,
            caseTypeName: matchedItem?.caseTypeName || bundle.detail?.caseTypeName || bundle.basicInfo?.caseTypeName || null,
            detectedClientSide: bundle.detectedClientSide,
            partiesCount: Array.isArray(bundle.parties) ? bundle.parties.length : 0,
            sessionsCount,
            minutesCount,
            attachmentsCount,
            judgmentsCount: Array.isArray(bundle.judgments) ? bundle.judgments.length : 0,
            decisionsCount: Array.isArray(bundle.decisions) ? bundle.decisions.length : 0
          },
          receiptMetrics: {
            portalShortName: "ناجز",
            casesCount: 1,
            sessionsCount,
            minutesCount,
            attachmentsCount,
            syncState: !nezamyBackupConsent
              ? "local_only"
              : pushResult?.ok
                ? "synced_cloud"
                : "queued_outbox",
            localSaved: Boolean(localArchive?.saved)
          }
        });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      } finally {
        isSyncInProgress = false;
      }
    })();
    return true;
  }

  if (message.type === "SYNC_ALL_CASES") {
    if (isSyncInProgress) {
      sendResponse({ ok: false, error: "توجد عملية مزامنة أخرى جارية حالياً." });
      return false;
    }

    isSyncInProgress = true;
    (async () => {
      try {
        const statusFilter = message.statusFilter || "active";
        const partyKeyword = message.partyKeyword || "";
        const limit = parseInt(message.limit, 10) || 10;
        const includeAttachments = message.includeAttachments !== false;
        const nezamyBackupConsent = message.nezamyBackupConsent !== false;
        const autoFolderSave = Boolean(message.autoFolderSave);

        const tabId = await getActiveNajizTab().catch(() => null);
        const probeInfo = tabId
          ? await chrome.tabs.sendMessage(tabId, { type: "nezamy:probe" }).catch(() => null)
          : null;

        const { cases, totalInNajiz } = await harvestFilteredCasesList({
          statusFilter,
          partyKeyword,
          limit
        });

        if (cases.length === 0) {
          sendResponse({
            ok: true,
            total: 0,
            syncedCount: 0,
            totalInNajiz,
            message: "لم يتم العثور على قضايا مطابقة للفلاتر المختارة في الحساب الحالي."
          });
          return;
        }

        const harvestedBundles = [];
        const results = [];
        let totalSessions = 0;
        let totalMinutes = 0;
        let totalAttachments = 0;
        let anyCloudSynced = false;
        let anyQueued = false;

        for (const item of cases) {
          const key = item.objectKey || item.caseId || item.id;
          if (key) {
            try {
              const b = await harvestCaseBundle(key, item, {
                includeAttachments,
                nezamyBackupConsent,
                autoFolderSave,
                liveUserName: probeInfo?.userName || null
              });
              harvestedBundles.push(b);
              totalSessions += Array.isArray(b.sessions) ? b.sessions.length : 0;
              totalMinutes += Array.isArray(b.attachmentsTree?.["02_ضبوط_ومحاضر_الجلسات"])
                ? b.attachmentsTree["02_ضبوط_ومحاضر_الجلسات"].length
                : 0;
              totalAttachments += countTreeFiles(b.attachmentsTree);

              if (nezamyBackupConsent) {
                const pRes = await pushBundleToNezamy(b);
                if (pRes?.ok) anyCloudSynced = true;
                if (pRes?.queued) anyQueued = true;
              }
              results.push({
                key,
                caseCode: item.caseCode,
                title: item.caseTypeName,
                court: item.courtName,
                prosecutor: item.prosecutorName,
                defendant: item.defendantName,
                status: item.caseStatusName,
                success: true
              });
            } catch (caseErr) {
              results.push({ key, caseCode: item.caseCode, success: false, error: String(caseErr) });
            }
          }
        }

        const payload = {
          filtersApplied: { statusFilter, partyKeyword, limit },
          profileContext: {
            userName: probeInfo?.userName || null,
            activeProfile: probeInfo?.activeProfile || null,
            activeProfileId: probeInfo?.activeProfileId || null,
            selectedScope: message.profileScope || "auto"
          },
          totalCountInNajiz: totalInNajiz,
          fetchedInBatch: cases.length,
          syncedCount: harvestedBundles.length,
          casesList: cases,
          bundles: harvestedBundles,
          results
        };
        await saveHarvestLocally("all_cases", payload);
        const localArchive = await triggerOrganizedLocalArchive(
          "najiz",
          `batch_cases_${Date.now()}`,
          payload,
          autoFolderSave
        );

        const successCount = results.filter((r) => r.success).length;
        sendResponse({
          ok: true,
          data: payload,
          localArchive,
          syncedCount: successCount,
          total: cases.length,
          totalInNajiz,
          details: results,
          receiptMetrics: {
            portalShortName: "ناجز",
            casesCount: successCount,
            sessionsCount: totalSessions,
            minutesCount: totalMinutes,
            attachmentsCount: totalAttachments,
            syncState: !nezamyBackupConsent
              ? "local_only"
              : anyCloudSynced && !anyQueued
                ? "synced_cloud"
                : "queued_outbox",
            localSaved: Boolean(localArchive?.saved)
          }
        });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      } finally {
        isSyncInProgress = false;
      }
    })();
    return true;
  }

  if (message.type === "SYNC_WEKALAT") {
    (async () => {
      try {
        const wekalat = await harvestWekalat();
        await saveHarvestLocally("wekalat", wekalat);
        const autoFolderSave = Boolean(message.autoFolderSave);
        const nezamyBackupConsent = message.nezamyBackupConsent !== false;
        const localArchive = await triggerOrganizedLocalArchive(
          "najiz",
          `wekalat_${Date.now()}`,
          wekalat,
          autoFolderSave
        );
        const result = nezamyBackupConsent
          ? await pushBundleToNezamy({ portal: "najiz", type: "wekalat_bundle", wekalat })
          : { skipped: true };
        sendResponse({ ok: true, wekalat, localArchive, result });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (message.type === "SAVE_CONFIG") {
    chrome.storage.local
      .set({
        nezamy_server_url: message.serverUrl || "",
        nezamy_api_key: message.apiKey || "",
        nezamy_sync_enabled: Boolean(message.syncEnabled),
        ...(typeof message.autoLocalSave === "boolean" ? { nezamy_auto_local_save: message.autoLocalSave } : {})
      })
      .then(() => {
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  return false;
});

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  const senderOrigin = sender?.origin || sender?.url || "";
  if (!isTrustedNezamyOrigin(senderOrigin)) {
    sendResponse({ ok: false, error: "untrusted-sender-origin" });
    return false;
  }

  const verifiedOrigin = new URL(senderOrigin).origin;

  if (message && message.type === "nezamy:sync-case" && message.objectKey) {
    harvestCaseBundle(message.objectKey)
      .then((bundle) => pushBundleToNezamy(bundle))
      .then((res) => sendResponse({ ok: true, res }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message && message.type === "nezamy:pair-token" && message.token) {
    chrome.storage.local
      .set({
        nezamy_api_key: message.token,
        nezamy_server_url: verifiedOrigin,
        nezamy_user_role: message.userRole || "lawyer",
        nezamy_paired_user_name: message.userName || null,
        nezamy_sync_enabled: true,
        nezamy_onboarding_done: true
      })
      .then(() => flushPendingSyncQueue())
      .then((flushRes) => {
        sendResponse({ ok: true, paired: true, flushed: flushRes.flushed });
      });
    return true;
  }

  if (message && message.type === "nezamy:ping") {
    sendResponse({ ok: true, version: "1.2.0", name: "Nezamy Workspace Sync Assistant" });
    return false;
  }

  return false;
});
