/**
 * Nezamy Workspace Sync & Archive Assistant - Content Script Relay
 * ─────────────────────────────────────────────────────────────
 * يعمل بأمر المستخدم المباشر للقراءة فقط داخل التبويب المفتوح
 * (Isolated World / credentials: "same-origin") دون طلب أو تخزين أي بيانات دخول.
 * يدعم الكشف التلقائي عن المنصة النشطة وصفة الحساب (أفراد / محامين / أعمال).
 * ─────────────────────────────────────────────────────────────
 */

(() => {
  if (window.__PORTAL_SYNC_READY__) {
    return;
  }
  window.__PORTAL_SYNC_READY__ = true;

  const NAJIZ_REPORT = "nezamy:report";
  const NAJIZ_FETCH = "nezamy:fetch";
  const NAJIZ_PROBE = "nezamy:probe";
  const NAJIZ_SWITCH = "nezamy:switch-profile";
  const MOEEN_EXTRACT = "nezamy:moeen-extract";
  const PORTAL_DOM_EXTRACT = "nezamy:portal-dom-extract";
  const ALLOWED_GOV_SUFFIXES = [
    "najiz.sa",
    "bog.gov.sa",
    "moj.gov.sa",
    "taradhi.gov.sa",
    "khibrah.sa",
    "infath.sa",
    "efaa.sa"
  ];
  const TIMEOUT_MS = 90000;

  function detectCurrentPortal() {
    const host = (window.location.hostname || "").toLowerCase();
    const fullUrl = (window.location.href || "").toLowerCase();
    if (host.includes("tanfeeth.bog.gov.sa")) return "admin_exec";
    if (host.endsWith("bog.gov.sa")) {
      if (
        fullUrl.includes("tanfeeth") ||
        fullUrl.includes("tanfith") ||
        fullUrl.includes("execution") ||
        fullUrl.includes("judicial-action")
      ) {
        return "admin_exec";
      }
      return "moeen";
    }
    if (host.includes("taradhi.moj.gov.sa") || host.endsWith("taradhi.gov.sa")) return "taradhi";
    if (host.endsWith("khibrah.sa")) return "khibrah";
    if (host.endsWith("infath.sa")) return "infath";
    if (host.endsWith("efaa.sa")) return "efaa";
    if (host.endsWith("najiz.sa")) {
      if (fullUrl.includes("khibrah") || fullUrl.includes("expert")) return "khibrah";
      return "najiz";
    }
    return "najiz";
  }

  /**
   * استخراج قضايا القضاء الإداري من الجدول المعروض في منصة معين (قراءة فقط بأمر المستخدم)
   */
  function extractMoeenCasesFromDom(options = {}) {
    const {
      statusFilter = "all",
      partyKeyword = "",
      caseCode = "",
      limit = 25
    } = options;

    const normDigits = (s) => String(s || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
    const cleanCodeFilter = normDigits(caseCode).trim();
    const cleanPartyFilter = String(partyKeyword || "").trim().toLowerCase();

    const extracted = [];

    function buildCaseItem(headers, cells, idx) {
      const rowObj = {};
      headers.forEach((h, i) => {
        if (h && cells[i] !== undefined) rowObj[h] = cells[i];
      });

      const findByHeader = (patterns) => {
        for (const [k, v] of Object.entries(rowObj)) {
          if (patterns.some((p) => k.includes(p)) && v) return v;
        }
        return null;
      };

      const rawRowText = cells.join(" | ");
      const normRowText = normDigits(rawRowText);
      const codeMatch = normRowText.match(/\d+\s*[\/\-]\s*\d+(?:\s*[\/\-]\s*[^\s|]+)?|\b\d{4,}\b/);
      const codeCandidate =
        findByHeader(["رقم القضية", "رقم الدعوى", "القضية", "رقم الطلب", "الرقم"]) ||
        (codeMatch ? codeMatch[0].replace(/\s+/g, "") : cells[0] || `MOEEN-${idx + 1}`);

      const courtName = findByHeader(["المحكمة", "الجهة القضائية"]) || cells[1] || "المحكمة الإدارية - ديوان المظالم";
      const circleName = findByHeader(["الدائرة"]) || null;
      const caseDate = findByHeader(["تاريخ", "القيد", "عام", "السنة"]) || null;
      const prosecutor = findByHeader(["المدعي", "مقدم", "طالب", "المستأنف"]) || "";
      const defendant = findByHeader(["المدعى", "الجهة الإدارية", "ضد"]) || "";
      const statusName = findByHeader(["الحالة", "حالة القضية", "وضع الدعوى", "الوضع"]) || "مقيدة بمعين";
      const nextSession = findByHeader(["الجلسة", "موعد"]) || null;
      const safeKey = normDigits(codeCandidate).replace(/[^a-zA-Z0-9_-]/g, "_");

      return {
        portal: "moeen",
        objectKey: `moeen-${safeKey || idx + 1}`,
        caseCode: codeCandidate,
        courtName,
        subCircleName: circleName,
        hijriCaseDate: caseDate,
        prosecutorName: prosecutor,
        defendantName: defendant,
        caseStatusName: statusName,
        caseTypeName: "دعوى إدارية - ديوان المظالم",
        nextSessionDate: nextSession,
        mappedColumns: rowObj,
        rawCells: cells,
        storageRouting: {
          primaryDestination: "nezamy_isolated_encrypted_workspace",
          localArchiveSubpath: `الأرشيف_القضائي_الاحتياطي/معين/قضية_${safeKey || idx + 1}`,
          nezamyTargetTab: "documents"
        }
      };
    }

    const tables = Array.from(document.querySelectorAll("table"));
    for (const tbl of tables) {
      const headers = Array.from(tbl.querySelectorAll("thead th, tr:first-child th")).map((th) =>
        (th.innerText || "").replace(/\s+/g, " ").trim()
      );
      const rows = Array.from(tbl.querySelectorAll("tbody tr, tr")).filter((tr) => tr.querySelectorAll("td").length >= 2);
      rows.forEach((tr, idx) => {
        const cells = Array.from(tr.querySelectorAll("td")).map((td) =>
          (td.innerText || "").replace(/\s+/g, " ").trim()
        );
        if (cells.length < 2 || cells.join(" ").includes("لا توجد بيانات") || cells.join(" ").includes("لا يوجد قضايا")) return;
        extracted.push(buildCaseItem(headers, cells, idx));
      });
    }

    if (extracted.length === 0) {
      const gridHeaders = Array.from(document.querySelectorAll("[role='columnheader'], .ui-grid-header-cell, mat-header-cell")).map((el) =>
        (el.innerText || "").replace(/\s+/g, " ").trim()
      );
      const gridRows = Array.from(document.querySelectorAll("[role='row'], .ui-grid-row, mat-row, .datatable-body-row"));
      gridRows.forEach((row, idx) => {
        const cells = Array.from(row.querySelectorAll("[role='gridcell'], [role='cell'], .ui-grid-cell, mat-cell, .datatable-body-cell")).map((c) =>
          (c.innerText || "").replace(/\s+/g, " ").trim()
        );
        if (cells.length >= 2 && !cells.join(" ").includes("لا توجد")) {
          extracted.push(buildCaseItem(gridHeaders, cells, idx));
        }
      });
    }

    if (extracted.length === 0) {
      const cards = Array.from(document.querySelectorAll("[ng-repeat*='case' i], [ng-repeat*='item' i], [class*='case-card' i], .panel-body, .card-body"));
      cards.forEach((card, idx) => {
        const txt = (card.innerText || "").trim();
        if (txt.length > 20 && (txt.includes("قضية") || txt.includes("المحكمة") || txt.includes("الدائرة") || txt.includes("دعوى"))) {
          const numMatch = normDigits(txt).match(/\d+\s*[\/\-]\s*\d+|\b\d{5,}\b/);
          const codeStr = numMatch ? numMatch[0].replace(/\s+/g, "") : `MOEEN-${idx + 1}`;
          extracted.push({
            portal: "moeen",
            objectKey: `moeen-card-${idx + 1}`,
            caseCode: codeStr,
            courtName: "ديوان المظالم - منصة معين",
            caseTypeName: "دعوى إدارية",
            caseStatusName: "قيد النظر",
            rawSummary: txt.substring(0, 600)
          });
        }
      });
    }

    const totalInMoeen = extracted.length;

    const filtered = extracted.filter((item) => {
      if (cleanCodeFilter) {
        const normCode = normDigits(item.caseCode);
        if (!normCode.includes(cleanCodeFilter)) return false;
      }
      if (cleanPartyFilter) {
        const hay = `${item.prosecutorName || ""} ${item.defendantName || ""} ${(item.rawCells || []).join(" ")} ${item.rawSummary || ""}`.toLowerCase();
        if (!hay.includes(cleanPartyFilter)) return false;
      }
      if (statusFilter === "active") {
        if (/منتهي|محكوم|مغلق|مشطوب|مكتسب/.test(item.caseStatusName || "")) return false;
      } else if (statusFilter === "closed") {
        if (!/منتهي|محكوم|مغلق|قطعي|مكتسب/.test(item.caseStatusName || "")) return false;
      }
      return true;
    }).slice(0, Number(limit) || 25);

    return {
      ok: true,
      portal: "moeen",
      pageUrl: window.location.href,
      totalInPortal: totalInMoeen,
      cases: filtered
    };
  }

  /**
   * مستخرج موحد للمنصات الإجرائية والوسيطة والتنفيذية (قراءة فقط بأمر المستخدم):
   * - تراضي (مع وسم سرية مداولات المصالحة م 17 قواعد المصالحة)
   * - خبرة (ربط فرع الخبرة بالقضية الأم والجراف)
   * - التنفيذ الإداري / إنفاذ / إيفاء
   */
  function extractUnifiedPortalFromDom(portalKey, options = {}) {
    if (portalKey === "moeen") {
      return extractMoeenCasesFromDom(options);
    }

    const {
      statusFilter = "all",
      partyKeyword = "",
      caseCode = "",
      parentCaseCode = "",
      linkedStageType = "auto",
      limit = 25
    } = options;

    const normDigits = (s) => String(s || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
    const cleanCodeFilter = normDigits(caseCode).trim();
    const cleanPartyFilter = String(partyKeyword || "").trim().toLowerCase();

    const PORTAL_META = {
      taradhi: {
        portalName: "منصة تراضي — المصالحة والصلح",
        recordKind: "procedural_conciliation",
        defaultStageLink: "pre_litigation",
        graphNodeType: "event",
        attachmentBranch: "01_صحيفة_الدعوى_وتذكرة_القيد",
        itemLabel: "طلب مصالحة / محضر تراضي"
      },
      khibrah: {
        portalName: "منصة خبرة — الخبرة القضائية",
        recordKind: "procedural_expert_assignment",
        defaultStageLink: "in_litigation_hearing_branch",
        graphNodeType: "evidence",
        attachmentBranch: "05_تقارير_الخبرة_والطلبات_العارضة",
        itemLabel: "مهمة / تقرير خبرة قضائية"
      },
      admin_exec: {
        portalName: "منصة التنفيذ الإداري — ديوان المظالم",
        recordKind: "post_judgment_admin_execution",
        defaultStageLink: "post_judgment_execution",
        graphNodeType: "event",
        attachmentBranch: "06_الأحكام_والصكوك_والقرارات",
        itemLabel: "إجراء / طلب تنفيذ إداري"
      },
      infath: {
        portalName: "منصة إنفاذ — الإسناد والتصفية",
        recordKind: "post_judgment_liquidation",
        defaultStageLink: "execution_liquidation_branch",
        graphNodeType: "event",
        attachmentBranch: "06_الأحكام_والصكوك_والقرارات",
        itemLabel: "ملف تصفية / بيع قضائي"
      },
      efaa: {
        portalName: "منصة إيفاء — المخالفات الوطنية",
        recordKind: "pre_grievance_violation",
        defaultStageLink: "challenged_origin_decision",
        graphNodeType: "doc",
        attachmentBranch: "01_صحيفة_الدعوى_وتذكرة_القيد",
        itemLabel: "مخالفة / قرار محل تظلم"
      }
    };

    const meta = PORTAL_META[portalKey] || PORTAL_META.khibrah;
    const extracted = [];

    function buildRecord(headers, cells, idx) {
      const rowObj = {};
      headers.forEach((h, i) => {
        if (h && cells[i] !== undefined) rowObj[h] = cells[i];
      });

      const findByHeader = (patterns) => {
        for (const [k, v] of Object.entries(rowObj)) {
          if (patterns.some((p) => k.includes(p)) && v) return v;
        }
        return null;
      };

      const rawText = cells.join(" | ");
      const normText = normDigits(rawText);
      const allNums = normText.match(/\d+\s*[\/\-]\s*\d+(?:\s*[\/\-]\s*[^\s|]+)?|\b\d{4,}\b/g) || [];

      const recordNumber =
        findByHeader(["رقم الطلب", "رقم المهمة", "رقم المحضر", "رقم الوثيقة", "رقم الإجراء", "رقم المخالفة", "الرقم"]) ||
        (allNums[0] ? allNums[0].replace(/\s+/g, "") : cells[0] || `${portalKey.toUpperCase()}-${idx + 1}`);

      const detectedParentCase =
        normDigits(parentCaseCode).trim() ||
        findByHeader(["رقم القضية", "رقم الدعوى", "رقم الحكم", "السند التنفيذي", "القضية المرتبطة"]) ||
        (allNums.length > 1 ? allNums[1].replace(/\s+/g, "") : null);

      const entityOrCourt =
        findByHeader(["المحكمة", "الدائرة", "مركز المصالحة", "الجهة", "الجهة المنفذ ضدها", "الخبير", "تخصص الخبرة"]) ||
        cells[1] ||
        meta.portalName;

      const statusName =
        findByHeader(["الحالة", "حالة الطلب", "حالة التقرير", "حالة الإجراء", "نتيجة المصالحة", "الوضع"]) ||
        "قيد الإجراء";

      const partyA = findByHeader(["طالب", "المدعي", "مقدم الطلب", "الأطراف"]) || "";
      const partyB = findByHeader(["المنفذ ضده", "المدعى عليه", "الطرف الآخر", "الجهة الإدارية"]) || "";
      const recordDate = findByHeader(["تاريخ", "الموعد", "مهلة", "تاريخ الإحالة"]) || null;

      const isExecutiveSettlementDeed = portalKey === "taradhi" && /وثيقة صلح|تم الصلح|صلح كلي/.test(rawText);
      const targetAttachmentBranch = isExecutiveSettlementDeed
        ? "06_الأحكام_والصكوك_والقرارات"
        : meta.attachmentBranch;

      const safeKey = normDigits(recordNumber).replace(/[^a-zA-Z0-9_-]/g, "_");

      return {
        portal: portalKey,
        portalNature: "procedural_or_ancillary",
        recordKind: meta.recordKind,
        objectKey: `${portalKey}-${safeKey || idx + 1}`,
        recordNumber,
        caseCode: recordNumber,
        relatedParentCaseCode: detectedParentCase || null,
        stageLinkMode: linkedStageType !== "auto" ? linkedStageType : meta.defaultStageLink,
        courtName: entityOrCourt,
        caseTypeName: meta.itemLabel,
        caseStatusName: statusName,
        prosecutorName: partyA,
        defendantName: partyB,
        hijriCaseDate: recordDate,
        mappedColumns: rowObj,
        rawCells: cells,
        ...(portalKey === "taradhi"
          ? {
              conciliationPrivilegeGuard: {
                enabled: true,
                isExecutiveSettlementDeed,
                confidentialDeliberationsProtected: !isExecutiveSettlementDeed,
                excludeDeliberationsFromPleadingsAndAi: !isExecutiveSettlementDeed
              }
            }
          : {}),
        caseGraphNodeSpec: {
          nodeType: meta.graphNodeType,
          edgeType: "neutral",
          attachToParentCaseCode: detectedParentCase || null,
          placement: linkedStageType !== "auto" ? linkedStageType : meta.defaultStageLink,
          attachmentTargetFolder: targetAttachmentBranch
        }
      };
    }

    const tables = Array.from(document.querySelectorAll("table"));
    for (const tbl of tables) {
      const headers = Array.from(tbl.querySelectorAll("thead th, tr:first-child th")).map((th) =>
        (th.innerText || "").replace(/\s+/g, " ").trim()
      );
      const rows = Array.from(tbl.querySelectorAll("tbody tr, tr")).filter((tr) => tr.querySelectorAll("td").length >= 2);
      rows.forEach((tr, idx) => {
        const cells = Array.from(tr.querySelectorAll("td")).map((td) =>
          (td.innerText || "").replace(/\s+/g, " ").trim()
        );
        if (cells.length < 2 || /لا توجد|لا يوجد بيانات|فارغ/.test(cells.join(" "))) return;
        extracted.push(buildRecord(headers, cells, idx));
      });
    }

    if (extracted.length === 0) {
      const gridHeaders = Array.from(document.querySelectorAll("[role='columnheader'], .p-datatable-thead th, mat-header-cell, .ag-header-cell-text")).map((el) =>
        (el.innerText || "").replace(/\s+/g, " ").trim()
      );
      const gridRows = Array.from(document.querySelectorAll("[role='row'], mat-row, .p-selectable-row, .ag-row, .datatable-body-row"));
      gridRows.forEach((row, idx) => {
        const cells = Array.from(row.querySelectorAll("[role='gridcell'], [role='cell'], mat-cell, td, .ag-cell, .datatable-body-cell")).map((c) =>
          (c.innerText || "").replace(/\s+/g, " ").trim()
        );
        if (cells.length >= 2 && !/لا توجد|لا يوجد/.test(cells.join(" "))) {
          extracted.push(buildRecord(gridHeaders, cells, idx));
        }
      });
    }

    if (extracted.length === 0) {
      const cardSelectors = "[class*='card' i], [class*='report' i], [class*='request-item' i], [class*='list-item' i], .panel, article";
      const cards = Array.from(document.querySelectorAll(cardSelectors)).filter((el) => {
        const t = (el.innerText || "").trim();
        return t.length >= 25 && t.length <= 2500 && /\d{3,}|[٠-٩]{3,}/.test(t);
      });
      cards.slice(0, 40).forEach((card, idx) => {
        const lines = (card.innerText || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
        if (lines.length >= 2) {
          extracted.push(buildRecord([], lines, idx));
        }
      });
    }

    const totalInPortal = extracted.length;

    const filtered = extracted.filter((item) => {
      if (cleanCodeFilter) {
        const normRec = normDigits(`${item.recordNumber || ""} ${item.relatedParentCaseCode || ""}`);
        if (!normRec.includes(cleanCodeFilter)) return false;
      }
      if (cleanPartyFilter) {
        const hay = `${item.prosecutorName || ""} ${item.defendantName || ""} ${item.courtName || ""} ${(item.rawCells || []).join(" ")}`.toLowerCase();
        if (!hay.includes(cleanPartyFilter)) return false;
      }
      if (statusFilter === "active") {
        if (/منتهي|مغلق|ملغى|مكتمل|تم التنفيذ/.test(item.caseStatusName || "")) return false;
      } else if (statusFilter === "closed") {
        if (!/منتهي|مغلق|مكتمل|تم الصلح|تعذر|تم التنفيذ|نهائي/.test(item.caseStatusName || "")) return false;
      }
      return true;
    }).slice(0, Number(limit) || 25);

    return {
      ok: true,
      portal: portalKey,
      portalNature: "procedural_or_ancillary",
      pageUrl: window.location.href,
      totalInPortal,
      cases: filtered
    };
  }

  function isUserSignedIn() {
    const path = window.location.pathname || "";
    if (path === "/" || path === "/landing") {
      return false;
    }
    const bodyText = document.body ? document.body.innerText || "" : "";
    const hasWelcome = bodyText.includes("مرحبا") || bodyText.includes("مرحباً") || bodyText.includes("أهلاً");
    const hasUserElement = document.querySelector(".user-name, .user-profile, [data-user-name], #userDropdown, header, nav") !== null;
    const isAppPath =
      path.includes("/applications/") ||
      path.includes("/lawsuit") ||
      path.toLowerCase().includes("/inquiryservices") ||
      path.toLowerCase().includes("/individual/") ||
      path.toLowerCase().includes("judicial-action") ||
      window.location.hash.includes("/inquiry/") ||
      window.location.hash.includes("/home/");

    return isAppPath || hasWelcome || hasUserElement;
  }

  /**
   * استخراج بيانات المستخدم وصفة الحساب النشط (أفراد / محامين / أعمال)
   */
  function detectUserProfileInfo() {
    let userName = null;
    const currentPortal = detectCurrentPortal();
    const PORTAL_PROFILE_NAMES = {
      najiz: "ناجز أفراد",
      moeen: "معين — تقاضي إداري",
      taradhi: "تراضي — مصالحة وصلح",
      khibrah: "خبرة — ندب خبراء",
      admin_exec: "التنفيذ الإداري — ديوان المظالم",
      infath: "إنفاذ — تصفية ومزادات",
      efaa: "إيفاء — المخالفات الوطنية"
    };
    let activeProfile = PORTAL_PROFILE_NAMES[currentPortal] || "ناجز أفراد";
    let activeProfileId = currentPortal === "najiz" ? "individual" : currentPortal;

    const bodyText = document.body ? document.body.innerText || "" : "";

    const match = bodyText.match(/مرحب[ااً]\s*[\/:]\s*([^\n\r]+)/);
    if (match) {
      userName = match[1].trim().split(/\s{2,}|\t|\n/)[0].replace(/^[\s\/]+/, "").trim();
    }

    const header = document.querySelector("header, .header, nav, .navbar, .top-nav, app-header") || document.body;
    const headerText = header ? header.innerText : "";
    const searchArea = headerText + "\n" + bodyText.substring(0, 1500);

    if (/ناجز\s+محامين|Lawyers/i.test(searchArea)) {
      activeProfile = "ناجز محامين";
      activeProfileId = "lawyer";
    } else if (/ناجز\s+أعمال|Business/i.test(searchArea)) {
      activeProfile = "ناجز أعمال";
      activeProfileId = "business";
    } else if (/ناجز\s+أفراد|Individuals/i.test(searchArea)) {
      activeProfile = "ناجز أفراد";
      activeProfileId = "individual";
    }

    return {
      userName: userName || (currentPortal === "moeen" ? "مستخدم منصة معين" : "مستخدم ناجز"),
      activeProfile,
      activeProfileId
    };
  }

  /**
   * تبديل صفة الحساب النشط في ناجز بأمر المستخدم (محامين / أفراد / أعمال)
   */
  async function executeProfileSwitch(targetKey) {
    const profileKeywords = {
      lawyer: ["ناجز محامين", "محامين", "Lawyers"],
      individual: ["ناجز أفراد", "أفراد", "Individuals"],
      business: ["ناجز أعمال", "أعمال", "Business"]
    };
    const keywords = profileKeywords[targetKey] || [targetKey];

    function matchesTarget(text) {
      if (!text) return false;
      const clean = text.replace(/\s+/g, " ").trim();
      return keywords.some((term) => clean.includes(term));
    }

    function findMatchingElement() {
      const candidates = Array.from(
        document.querySelectorAll("a, button, li, .dropdown-item, [role='menuitem'], [role='button'], div, span")
      );
      return candidates.find((el) => {
        const txt = (el.innerText || el.textContent || "").trim();
        return matchesTarget(txt) && txt.length < 35 && el.offsetParent !== null;
      });
    }

    let targetEl = findMatchingElement();
    if (targetEl) {
      targetEl.click();
      return { ok: true, switchedTo: targetKey, message: "تم اختيار الحساب مباشرة" };
    }

    const candidates = Array.from(
      document.querySelectorAll("header button, header a, nav button, nav a, .user-profile, .profile-header, [data-toggle='dropdown'], .dropdown-toggle, .user-name, header *")
    );
    let trigger = candidates.find((el) => {
      const t = el.innerText || "";
      return t.includes("مرحب") || t.includes("أهلاً");
    });

    if (!trigger) {
      trigger = candidates.find((el) =>
        el.querySelector && el.querySelector("svg, .fa-chevron-down, .icon-chevron, [class*='chevron']")
      );
    }

    if (trigger) {
      const clickable = trigger.closest("button, a, div[role='button']") || trigger;
      clickable.click();
      await new Promise((r) => setTimeout(r, 450));

      targetEl = findMatchingElement();
      if (targetEl) {
        targetEl.click();
        return { ok: true, switchedTo: targetKey, message: "تم فتح القائمة واختيار الحساب" };
      }
    }

    return {
      ok: false,
      error: "تعذر العثور على خيار التبديل تلقائياً في الصفحة. يرجى التبديل من القائمة المنسدلة أعلى الصفحة."
    };
  }

  async function executeProxyFetch(path, body, wantsText = false) {
    const cleanPath = path ? path.replace(/([^:])\/\/+/g, "$1/") : "";
    let url;
    try {
      url = new URL(cleanPath, window.location.origin);
    } catch (err) {
      return { ok: false, status: 0, error: "invalid-path: " + String(err) };
    }

    const hostAllowed = ALLOWED_GOV_SUFFIXES.some((s) => url.hostname.toLowerCase().endsWith(s));
    if (!hostAllowed || url.origin !== window.location.origin) {
      return { ok: false, status: 0, error: "foreign-origin-blocked" };
    }

    try {
      const isPost = body !== undefined && body !== null;
      const response = await fetch(url.toString(), {
        method: isPost ? "POST" : "GET",
        body: isPost ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
        credentials: "same-origin",
        headers: {
          Accept: "application/json, text/plain, */*",
          ...(isPost && typeof body !== "string" ? { "Content-Type": "application/json" } : {})
        },
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });

      const contentType = response.headers.get("content-type") || "";
      const text = await response.text().catch(() => "");

      const redirectedToAuth = response.redirected && /sso|login|iam\.gov|nafath|auth/i.test(response.url || "");
      const htmlLoginInsteadOfJson = !wantsText && contentType.includes("html") && /نفاذ|تسجيل الدخول|nafath|login/i.test(text.substring(0, 2000));
      if (response.status === 401 || response.status === 403 || redirectedToAuth || htmlLoginInsteadOfJson) {
        return {
          ok: false,
          status: 401,
          sessionExpired: true,
          error: "انتهت صلاحية الجلسة في التبويب المفتوح تلقائياً لدواعي الأمان. يرجى تحديث صفحة البوابة وتسجيل الدخول مجدداً ثم إعادة المزامنة."
        };
      }

      let json = null;
      if (contentType.includes("json") && text.length > 0) {
        try {
          json = JSON.parse(text);
        } catch (_) {}
      }

      return {
        ok: response.ok,
        status: response.status,
        contentType,
        bodyLength: text.length,
        json,
        ...(wantsText ? { text } : {})
      };
    } catch (error) {
      const isTimeout = error instanceof DOMException && error.name === "TimeoutError";
      return {
        ok: false,
        status: 0,
        error: isTimeout ? "timeout" : (error instanceof Error ? error.message : "network-error")
      };
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== "object") return false;

    if (message.type === NAJIZ_FETCH) {
      executeProxyFetch(message.path, message.body, message.wantsText).then(sendResponse);
      return true;
    }

    if (message.type === NAJIZ_SWITCH) {
      executeProfileSwitch(message.targetProfile).then(sendResponse);
      return true;
    }

    if (message.type === PORTAL_DOM_EXTRACT || message.type === MOEEN_EXTRACT) {
      (async () => {
        const pKey = message.type === MOEEN_EXTRACT ? "moeen" : (message.portal || detectCurrentPortal());
        let result = extractUnifiedPortalFromDom(pKey, message.options || {});
        let waited = 0;
        while (result.totalInPortal === 0 && waited < 3200) {
          const hasSpinner = document.querySelector(".spinner, .loading, [class*='loading' i], [class*='spinner' i], mat-progress-spinner, mat-progress-bar");
          if (!hasSpinner && waited >= 800) break;
          await new Promise((r) => setTimeout(r, 400));
          waited += 400;
          result = extractUnifiedPortalFromDom(pKey, message.options || {});
        }
        sendResponse(result);
      })();
      return true;
    }

    if (message.type === NAJIZ_PROBE) {
      const profileInfo = detectUserProfileInfo();
      sendResponse({
        portal: detectCurrentPortal(),
        loggedIn: isUserSignedIn(),
        userName: profileInfo.userName,
        activeProfile: profileInfo.activeProfile,
        activeProfileId: profileInfo.activeProfileId,
        url: window.location.href,
        pathname: window.location.pathname,
        observedAt: Date.now()
      });
      return false;
    }

    return false;
  });

  try {
    const profileInfo = detectUserProfileInfo();
    chrome.runtime.sendMessage({
      type: NAJIZ_REPORT,
      payload: {
        portal: detectCurrentPortal(),
        loggedIn: isUserSignedIn(),
        userName: profileInfo.userName,
        activeProfile: profileInfo.activeProfile,
        activeProfileId: profileInfo.activeProfileId,
        url: window.location.href,
        pathname: window.location.pathname,
        observedAt: Date.now()
      }
    }).catch(() => {});
  } catch (_) {}
})();
