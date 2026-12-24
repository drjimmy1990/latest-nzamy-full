/**
 * Nezamy Workspace Sync & Archive Assistant - Popup Controller (v1.2.0)
 * ─────────────────────────────────────────────────────────────
 * إدارة واجهة مساعد المزامنة والأرشفة المكتبية لمشتركي منصة نظامي:
 * - تبديل المظهر (داكن / فاتح) وحفظه في التخزين المحلي.
 * - مزامنة شاملة بنقرة واحدة (قضية محددة / دفعات مفلترة / وكالات / منصات وسيطة).
 * - عرض إيصال مزامنة تفصيلي فوري (Sync Receipt Card) بعد كل عملية.
 * - خلو كامل من أي رموز تعبيرية عشوائية أو ادعاءات تخزين مضللة.
 * ─────────────────────────────────────────────────────────────
 */

document.addEventListener("DOMContentLoaded", () => {
  // عناصر المظهر والإعدادات
  const btnThemeToggle = document.getElementById("btnThemeToggle");
  const iconSun = document.getElementById("iconSun");
  const iconMoon = document.getElementById("iconMoon");
  const btnSettings = document.getElementById("btnSettings");
  const btnCloseSettings = document.getElementById("btnCloseSettings");
  const settingsDrawer = document.getElementById("settingsDrawer");
  const btnSaveSettings = document.getElementById("btnSaveSettings");
  const serverUrlInput = document.getElementById("serverUrl");
  const apiKeyInput = document.getElementById("apiKey");

  // عناصر الحالة والأزرار الرئيسية
  const statusBadge = document.getElementById("najizStatusBadge");
  const statusText = document.getElementById("najizStatusText");
  const btnSyncCurrent = document.getElementById("btnSyncCurrentCase");
  const btnSyncAll = document.getElementById("btnSyncAllCases");
  const btnSyncWekalat = document.getElementById("btnSyncWekalat");
  const wekalatSection = document.getElementById("wekalatSection");
  const manualCaseKeyInput = document.getElementById("manualCaseKey");

  // الفلاتر والخيارات
  const caseStatusFilter = document.getElementById("caseStatusFilter");
  const caseBatchLimit = document.getElementById("caseBatchLimit");
  const filterPartyName = document.getElementById("filterPartyName");
  const chkIncludeAttachments = document.getElementById("chkIncludeAttachments");
  const chkNezamyDualBackup = document.getElementById("chkNezamyDualBackup");
  const chkAutoLocalDriveSave = document.getElementById("chkAutoLocalDriveSave");
  const govPortalSelect = document.getElementById("govPortalSelect");

  // عناصر البروفايل وصفة الحساب
  const najizProfileCard = document.getElementById("najizProfileCard");
  const profileUserName = document.getElementById("profileUserName");
  const profileActiveBadge = document.getElementById("profileActiveBadge");
  const profileScopeSelect = document.getElementById("profileScopeSelect");
  const profileMismatchNotice = document.getElementById("profileMismatchNotice");
  const noticeCurrentProfile = document.getElementById("noticeCurrentProfile");
  const noticeTargetProfile = document.getElementById("noticeTargetProfile");
  const btnSwitchActiveProfile = document.getElementById("btnSwitchActiveProfile");
  const btnQuickSwitchMatch = document.getElementById("btnQuickSwitchMatch");

  // إيصال المزامنة والسجل
  const syncReceiptCard = document.getElementById("syncReceiptCard");
  const receiptTitleText = document.getElementById("receiptTitleText");
  const receiptCloudBadge = document.getElementById("receiptCloudBadge");
  const receiptCasesCount = document.getElementById("receiptCasesCount");
  const receiptSessionsCount = document.getElementById("receiptSessionsCount");
  const receiptMinutesCount = document.getElementById("receiptMinutesCount");
  const receiptAttachmentsCount = document.getElementById("receiptAttachmentsCount");
  const receiptDestinationNote = document.getElementById("receiptDestinationNote");

  const logSection = document.getElementById("logSection");
  const logContent = document.getElementById("logContent");
  const lastSyncTime = document.getElementById("lastSyncTime");
  const jsonPreview = document.getElementById("jsonPreview");
  const exportActions = document.getElementById("exportActions");
  const btnDownloadJson = document.getElementById("btnDownloadJson");
  const btnCopyJson = document.getElementById("btnCopyJson");

  // معالج المرة الأولى وطابور المزامنة وحارس الهوية
  const onboardingModal = document.getElementById("onboardingModal");
  const onboardRoleSelect = document.getElementById("onboardRoleSelect");
  const onboardDualBackupChk = document.getElementById("onboardDualBackupChk");
  const onboardLocalSaveChk = document.getElementById("onboardLocalSaveChk");
  const btnPairNezamyOneClick = document.getElementById("btnPairNezamyOneClick");
  const pairBtnLabel = document.getElementById("pairBtnLabel");
  const btnFinishOnboarding = document.getElementById("btnFinishOnboarding");
  const btnReopenOnboarding = document.getElementById("btnReopenOnboarding");

  const pendingQueueBanner = document.getElementById("pendingQueueBanner");
  const pendingQueueCount = document.getElementById("pendingQueueCount");
  const btnFlushQueueNow = document.getElementById("btnFlushQueueNow");

  const identityGuardBanner = document.getElementById("identityGuardBanner");
  const liveGovUserSpan = document.getElementById("liveGovUserSpan");
  const boundGovUserSpan = document.getElementById("boundGovUserSpan");
  const btnConfirmNewIdentity = document.getElementById("btnConfirmNewIdentity");

  // المنصات والربط الوسيط
  const portalChips = Array.from(document.querySelectorAll(".portal-chip"));
  const btnOpenSelectedPortal = document.getElementById("btnOpenSelectedPortal");
  const singleCaseActionDesc = document.getElementById("singleCaseActionDesc");
  const taradhiConfidentialBanner = document.getElementById("taradhiConfidentialBanner");
  const ancillaryLinkBox = document.getElementById("ancillaryLinkBox");
  const ancillaryRoleExplain = document.getElementById("ancillaryRoleExplain");
  const parentCaseLinkInput = document.getElementById("parentCaseLinkInput");
  const targetStageLinkSelect = document.getElementById("targetStageLinkSelect");

  let isWorking = false;
  let latestHarvestData = null;
  let currentActiveProfileId = "individual";
  let currentActiveProfileName = "ناجز أفراد";
  let currentUserRole = "lawyer";
  let activeSelectedPortal = null;

  const PORTAL_SHORT_LABELS = {
    najiz: "ناجز",
    moeen: "معين",
    taradhi: "تراضي",
    khibrah: "خبرة",
    admin_exec: "التنفيذ الإداري",
    infath: "إنفاذ",
    efaa: "إيفاء"
  };

  const ANCILLARY_EXPLANATIONS = {
    taradhi: "مرحلة مصالحة تمهيدية أو صلح تنفيذي — تُربط ببداية القضية الأم وجرافها",
    khibrah: "إجراء خبرة وسيط أثناء نظر الدعوى — يُربط برقم القضية الأم والجلسة الصادر فيها الندب",
    admin_exec: "مرحلة تنفيذ إداري لاحقة للحكم — تُربط كامتداد تنفيذي بعد عقدة الحكم في القضية الأم",
    infath: "إجراء تصفية أو مزاد قضائي تابع — يُربط بمرحلة التنفيذ أو القضية المحال منها",
    efaa: "أصل مخالفة إدارية سابقة للتظلم — تُربط كقرار محل طعن في بداية القضية"
  };

  // ─── ١. إدارة المظهر (داكن / فاتح) ───
  function applyTheme(theme) {
    const resolved = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", resolved);
    if (iconSun && iconMoon) {
      iconSun.classList.toggle("hidden", resolved === "light");
      iconMoon.classList.toggle("hidden", resolved === "dark");
    }
  }

  chrome.storage.local.get(["nezamy_popup_theme", "nezamy_auto_local_save"], (st) => {
    applyTheme(st.nezamy_popup_theme || "dark");
    if (chkAutoLocalDriveSave && typeof st.nezamy_auto_local_save === "boolean") {
      chkAutoLocalDriveSave.checked = st.nezamy_auto_local_save;
    }
    if (onboardLocalSaveChk && typeof st.nezamy_auto_local_save === "boolean") {
      onboardLocalSaveChk.checked = st.nezamy_auto_local_save;
    }
  });

  if (btnThemeToggle) {
    btnThemeToggle.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") || "dark";
      const next = cur === "dark" ? "light" : "dark";
      applyTheme(next);
      chrome.storage.local.set({ nezamy_popup_theme: next });
    });
  }

  if (chkAutoLocalDriveSave) {
    chkAutoLocalDriveSave.addEventListener("change", () => {
      chrome.storage.local.set({ nezamy_auto_local_save: chkAutoLocalDriveSave.checked });
    });
  }

  // ─── ٢. التهيئة الأولى والاقتران بنقرة واحدة ───
  function applyRoleDefaults(role) {
    currentUserRole = role || "lawyer";
    if (!profileScopeSelect) return;
    if (currentUserRole === "client") {
      profileScopeSelect.value = "individual";
    } else if (currentUserRole === "corporate") {
      profileScopeSelect.value = "business";
    }
    checkProfileScopeMatch();
  }

  if (btnPairNezamyOneClick) {
    btnPairNezamyOneClick.addEventListener("click", () => {
      if (pairBtnLabel) pairBtnLabel.innerText = "جاري الاقتران الآمن بحسابك...";
      chrome.runtime.sendMessage({ type: "PAIR_WITH_NEZAMY" }, (res) => {
        if (res && res.ok) {
          if (pairBtnLabel) {
            pairBtnLabel.innerText = res.openedTab
              ? "تم فتح نظامي لإتمام الربط الأول"
              : "تم ربط حسابك في نظامي بنجاح";
          }
          showLog(res.message || "تم الربط بنجاح.", "success");
        } else {
          if (pairBtnLabel) pairBtnLabel.innerText = "ربط تلقائي بحسابي في نظامي الآن";
          showLog(res?.error || "يمكنك المتابعة الآن وستُحفظ السحبات في طابور المزامنة الآمن.", "normal");
        }
      });
    });
  }

  if (btnFinishOnboarding) {
    btnFinishOnboarding.addEventListener("click", () => {
      const chosenRole = onboardRoleSelect ? onboardRoleSelect.value : "lawyer";
      const dualBackup = onboardDualBackupChk ? onboardDualBackupChk.checked : true;
      const autoLocalSave = onboardLocalSaveChk ? onboardLocalSaveChk.checked : false;
      if (chkNezamyDualBackup) chkNezamyDualBackup.checked = dualBackup;
      if (chkAutoLocalDriveSave) chkAutoLocalDriveSave.checked = autoLocalSave;

      chrome.runtime.sendMessage(
        {
          type: "COMPLETE_ONBOARDING",
          userRole: chosenRole,
          dualBackup,
          autoLocalSave
        },
        () => {
          if (onboardingModal) onboardingModal.classList.add("hidden");
          applyRoleDefaults(chosenRole);
          refreshStatus();
        }
      );
    });
  }

  if (btnReopenOnboarding) {
    btnReopenOnboarding.addEventListener("click", () => {
      settingsDrawer.classList.add("hidden");
      if (onboardingModal) onboardingModal.classList.remove("hidden");
    });
  }

  if (btnFlushQueueNow) {
    btnFlushQueueNow.addEventListener("click", () => {
      btnFlushQueueNow.innerText = "جاري الرفع...";
      chrome.runtime.sendMessage({ type: "FLUSH_SYNC_QUEUE" }, (res) => {
        btnFlushQueueNow.innerText = "رفع الآن";
        if (res && res.flushed > 0) {
          showLog(`تمت مزامنة (${res.flushed}) حزم محفوظة إلى مساحتك المعزولة في نظامي بنجاح.`, "success");
        } else {
          showLog("لا يزال الاتصال بمنصة نظامي قيد الانتظار؛ بياناتك محفوظة بأمان داخل الإضافة ولن تضيع.", "normal");
        }
        refreshStatus();
      });
    });
  }

  if (btnConfirmNewIdentity) {
    btnConfirmNewIdentity.addEventListener("click", () => {
      const newName = liveGovUserSpan ? liveGovUserSpan.innerText : "";
      chrome.runtime.sendMessage({ type: "CONFIRM_GOV_IDENTITY", userName: newName }, () => {
        if (identityGuardBanner) identityGuardBanner.classList.add("hidden");
        refreshStatus();
      });
    });
  }

  // ─── ٣. فحص وتبديل الصفة في ناجز ───
  function checkProfileScopeMatch() {
    if (!profileScopeSelect || !profileMismatchNotice) return;
    const selected = profileScopeSelect.value;
    if (selected === "auto") {
      profileMismatchNotice.classList.add("hidden");
      return;
    }

    if (currentActiveProfileId && selected !== currentActiveProfileId) {
      profileMismatchNotice.classList.remove("hidden");
      noticeCurrentProfile.innerText = currentActiveProfileName;
      const targetLabels = {
        lawyer: "ناجز محامين",
        individual: "ناجز أفراد",
        business: "ناجز أعمال"
      };
      noticeTargetProfile.innerText = targetLabels[selected] || selected;
    } else {
      profileMismatchNotice.classList.add("hidden");
    }
  }

  if (profileScopeSelect) {
    profileScopeSelect.addEventListener("change", checkProfileScopeMatch);
  }

  function requestSwitchProfile(targetKey) {
    if (!targetKey || targetKey === "auto") {
      targetKey = currentActiveProfileId === "lawyer" ? "individual" : "lawyer";
    }
    const targetNames = {
      lawyer: "ناجز محامين",
      individual: "ناجز أفراد",
      business: "ناجز أعمال"
    };
    showLog(`جاري إرسال طلب التبديل إلى صفة (${targetNames[targetKey] || targetKey})...`, "normal");

    chrome.runtime.sendMessage(
      {
        type: "SWITCH_NAJIZ_PROFILE",
        targetProfile: targetKey
      },
      (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          showLog("تعذر التبديل التلقائي: " + (res?.error || "يرجى التبديل من القائمة المنسدلة أعلى الصفحة."), "error");
        } else {
          showLog(`تم التبديل إلى (${targetNames[targetKey] || targetKey}) بنجاح؛ جاري تحديث الحالة...`, "success");
          setTimeout(refreshStatus, 1400);
        }
      }
    );
  }

  if (btnSwitchActiveProfile) {
    btnSwitchActiveProfile.addEventListener("click", () => {
      const selected = profileScopeSelect ? profileScopeSelect.value : "auto";
      const target =
        selected !== "auto" && selected !== currentActiveProfileId
          ? selected
          : currentActiveProfileId === "lawyer"
            ? "individual"
            : "lawyer";
      requestSwitchProfile(target);
    });
  }

  if (btnQuickSwitchMatch) {
    btnQuickSwitchMatch.addEventListener("click", () => {
      const selected = profileScopeSelect ? profileScopeSelect.value : "lawyer";
      requestSwitchProfile(selected);
    });
  }

  // ─── ٤. محدد المنصات السبع والربط الإجرائي ───
  function setSelectedPortalUI(portalKey) {
    activeSelectedPortal = portalKey;
    if (govPortalSelect) govPortalSelect.value = portalKey;
    portalChips.forEach((chip) => {
      chip.classList.toggle("active", chip.dataset.portal === portalKey);
    });

    const isNajiz = portalKey === "najiz";
    const isAncillary = Boolean(ANCILLARY_EXPLANATIONS[portalKey]);

    if (taradhiConfidentialBanner) {
      taradhiConfidentialBanner.classList.toggle("hidden", portalKey !== "taradhi");
    }

    if (ancillaryLinkBox) {
      ancillaryLinkBox.classList.toggle("hidden", !isAncillary);
      if (isAncillary && ancillaryRoleExplain) {
        ancillaryRoleExplain.innerText = ANCILLARY_EXPLANATIONS[portalKey];
      }
    }

    if (wekalatSection) {
      wekalatSection.classList.toggle("hidden", !isNajiz);
    }
    if (btnSwitchActiveProfile) btnSwitchActiveProfile.classList.toggle("hidden", !isNajiz);
    if (profileScopeSelect && profileScopeSelect.parentElement) {
      profileScopeSelect.parentElement.classList.toggle("hidden", !isNajiz);
    }
    if (!isNajiz && profileMismatchNotice) {
      profileMismatchNotice.classList.add("hidden");
    }

    if (singleCaseActionDesc) {
      const descs = {
        najiz: "سحب شامل للقضية المعروضة في التبويب المفتوح أو البحث عنها برقمها مباشرة.",
        moeen: "سحب قضية إدارية من جدول قضاياي في معين (#/inquiry/mycases) برقمها أو أول قضية.",
        khibrah: "سحب مهمة أو تقرير الخبرة من (khibrah.sa) وربطه تلقائياً بالقضية الأم وجرافها.",
        taradhi: "سحب طلب أو محضر المصالحة من (taradhi.moj.gov.sa) مع تفعيل وسم سرية المداولات تلقائياً.",
        admin_exec: "سحب طلب التنفيذ الإداري من (tanfeeth.bog.gov.sa) وربطه بالحكم أو القضية الأم."
      };
      singleCaseActionDesc.innerText =
        descs[portalKey] || `سحب السجل الإجرائي من (${PORTAL_SHORT_LABELS[portalKey] || "المنصة"}) وربطه بالقضية الأم.`;
    }

    if (manualCaseKeyInput) {
      const placeholders = {
        najiz: "رقم القضية (مثال: 4400000000) أو اتركه فارغاً للمعروضة...",
        moeen: "رقم القضية الإدارية في معين (مثال: 1234/1/ق)...",
        khibrah: "رقم مهمة الخبرة أو رقم القضية المرتبطة...",
        taradhi: "رقم طلب المصالحة أو وثيقة الصلح...",
        admin_exec: "رقم طلب التنفيذ الإداري أو رقم الحكم..."
      };
      manualCaseKeyInput.placeholder = placeholders[portalKey] || "رقم الطلب أو السجل...";
    }
  }

  portalChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const targetPortal = chip.dataset.portal;
      setSelectedPortalUI(targetPortal);
      refreshStatus(targetPortal);
    });
  });

  if (btnOpenSelectedPortal) {
    btnOpenSelectedPortal.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "OPEN_PORTAL_URL", portal: activeSelectedPortal || "najiz" });
    });
  }

  // ─── ٥. عرض إيصال المزامنة التفصيلي والسجل ───
  function renderSyncReceipt(metrics, customTitle = null) {
    if (!syncReceiptCard || !metrics) return;
    syncReceiptCard.classList.remove("hidden");
    if (receiptTitleText) {
      receiptTitleText.innerText = customTitle || `اكتملت المزامنة من ${metrics.portalShortName || "المنصة"}`;
    }
    if (receiptCasesCount) receiptCasesCount.innerText = String(metrics.casesCount ?? 0);
    if (receiptSessionsCount) receiptSessionsCount.innerText = String(metrics.sessionsCount ?? 0);
    if (receiptMinutesCount) receiptMinutesCount.innerText = String(metrics.minutesCount ?? 0);
    if (receiptAttachmentsCount) receiptAttachmentsCount.innerText = String(metrics.attachmentsCount ?? 0);

    if (receiptCloudBadge && receiptDestinationNote) {
      if (metrics.syncState === "synced_cloud") {
        receiptCloudBadge.innerText = "تم التسكين في نظامي";
        receiptCloudBadge.classList.remove("queued");
        receiptDestinationNote.innerText = metrics.localSaved
          ? "تم التسكين في مساحتك السحابية المعزولة في «نظامي» (المستندات والأرشيف + جراف القضية) وحفظ نسخة محلية على جهازك."
          : "تم التسكين في مساحتك السحابية المعزولة في «نظامي» (تبويب المستندات والأرشيف + الجلسات وجراف القضية).";
      } else if (metrics.syncState === "queued_outbox") {
        receiptCloudBadge.innerText = "في طابور المزامنة الآمن";
        receiptCloudBadge.classList.add("queued");
        receiptDestinationNote.innerText =
          "حُفظت الحزمة كاملة في طابور المزامنة المحلي المشفر، وستُرفع تلقائياً إلى مساحتك في «نظامي» فور توفر الاتصال.";
      } else {
        receiptCloudBadge.innerText = "أرشيف محلي";
        receiptCloudBadge.classList.add("queued");
        receiptDestinationNote.innerText = "حُفظت الحزمة محلياً وفق اختيارك دون رفعها إلى السحابة.";
      }
    }
  }

  function renderHarvestPreview(data) {
    if (!data) return;
    latestHarvestData = data;
    if (jsonPreview) {
      jsonPreview.classList.remove("hidden");
      jsonPreview.textContent = JSON.stringify(data, null, 2);
    }
    if (exportActions) {
      exportActions.classList.remove("hidden");
    }
  }

  function showLog(message, type = "normal", previewData = null) {
    let finalMsg = message;
    if (
      typeof finalMsg === "string" &&
      (finalMsg.includes("Receiving end does not exist") || finalMsg.includes("Could not establish connection"))
    ) {
      finalMsg = "تنبيه: يرجى تحديث تبويب البوابة المفتوح (F5) لتنشيط قارئ الصفحة ثم أعد المحاولة.";
      type = "error";
    }

    logSection.classList.remove("hidden");
    logContent.className = `log-content ${type}`;
    logContent.innerText = finalMsg;
    if (previewData) {
      renderHarvestPreview(previewData);
    }
  }

  function setNajizStatus(connected, text) {
    statusBadge.className = `status-card ${connected ? "connected" : "disconnected"}`;
    statusText.innerText = text;
  }

  function setBusy(busy, targetBtn = null) {
    isWorking = busy;
    btnSyncCurrent.disabled = busy;
    btnSyncAll.disabled = busy;
    if (btnSyncWekalat) btnSyncWekalat.disabled = busy;

    if (targetBtn) {
      const spinner = targetBtn.querySelector(".btn-spinner");
      const btnText = targetBtn.querySelector(".btn-text");
      if (spinner) spinner.classList.toggle("hidden", !busy);
      if (btnText && busy) {
        btnText.dataset.original = btnText.innerText;
        btnText.innerText = `جاري السحب الشامل من ${PORTAL_SHORT_LABELS[activeSelectedPortal || "najiz"] || "المنصة"}...`;
      } else if (btnText && btnText.dataset.original) {
        btnText.innerText = btnText.dataset.original;
      }
    }
  }

  // ─── ٦. فحص الحالة العامة عند فتح الإضافة ───
  function refreshStatus(portalOverride = null) {
    const requestedPortal = portalOverride || activeSelectedPortal || undefined;
    chrome.runtime.sendMessage({ type: "CHECK_STATUS", portal: requestedPortal }, (response) => {
      if (chrome.runtime.lastError || !response || !response.ok) {
        setNajizStatus(false, "تعذر الاتصال بمحرك الإضافة الخلفي");
        if (najizProfileCard) najizProfileCard.classList.add("hidden");
        return;
      }

      if (response.onboardingDone === false && onboardingModal) {
        onboardingModal.classList.remove("hidden");
      }
      if (response.userRole) {
        currentUserRole = response.userRole;
        if (onboardRoleSelect) onboardRoleSelect.value = response.userRole;
      }
      if (typeof response.syncEnabled === "boolean" && chkNezamyDualBackup) {
        chkNezamyDualBackup.checked = response.syncEnabled;
      }
      if (typeof response.autoLocalSave === "boolean" && chkAutoLocalDriveSave) {
        chkAutoLocalDriveSave.checked = response.autoLocalSave;
      }

      if (pendingQueueBanner && pendingQueueCount) {
        const qCount = Number(response.pendingQueueCount || 0);
        pendingQueueCount.innerText = String(qCount);
        pendingQueueBanner.classList.toggle("hidden", qCount === 0);
      }

      if (identityGuardBanner) {
        if (response.identityMismatch && response.userName && response.boundGovIdentity) {
          if (liveGovUserSpan) liveGovUserSpan.innerText = response.userName;
          if (boundGovUserSpan) boundGovUserSpan.innerText = response.boundGovIdentity;
          identityGuardBanner.classList.remove("hidden");
        } else {
          identityGuardBanner.classList.add("hidden");
        }
      }

      const pKey = response.detectedPortal || requestedPortal || "najiz";
      setSelectedPortalUI(pKey);
      const pLabel = response.portalShortName || PORTAL_SHORT_LABELS[pKey] || "المنصة";

      if (response.hasNajizTab) {
        if (btnOpenSelectedPortal) btnOpenSelectedPortal.classList.add("hidden");
        if (response.tabLoggedIn) {
          setNajizStatus(true, `متصل بتبويب ${pLabel} — الجلسة نشطة وجاهزة للمزامنة`);
        } else {
          setNajizStatus(true, `تم رصد تبويب ${pLabel} — تأكد من تسجيل الدخول ثم ابدأ السحب`);
        }

        if (response.userName || response.activeProfile) {
          currentActiveProfileId = response.activeProfileId || "individual";
          currentActiveProfileName = response.activeProfile || "ناجز أفراد";

          if (najizProfileCard) {
            najizProfileCard.classList.remove("hidden");
            profileUserName.innerText = "مرحباً / " + (response.userName || "مستخدم المنصة");
            profileActiveBadge.innerText = currentActiveProfileName;
            checkProfileScopeMatch();
          }
        }
      } else {
        if (btnOpenSelectedPortal) btnOpenSelectedPortal.classList.remove("hidden");
        setNajizStatus(false, `لا يوجد تبويب مفتوح لـ (${pLabel}) — اضغط «فتح المنصة» بالأعلى`);
        if (najizProfileCard) najizProfileCard.classList.add("hidden");
      }

      if (response.serverUrl && serverUrlInput) serverUrlInput.value = response.serverUrl;
      if (response.lastSync && lastSyncTime) {
        lastSyncTime.innerText = new Date(response.lastSync).toLocaleTimeString("ar-SA");
      }
      if (response.lastHarvest && !latestHarvestData) {
        latestHarvestData = response.lastHarvest;
      }
    });
  }

  // ─── ٧. تنفيذ السحب الشامل بنقرة واحدة ───
  btnSyncCurrent.addEventListener("click", () => {
    if (isWorking) return;
    const manualKey = (manualCaseKeyInput.value || "").trim();
    setBusy(true, btnSyncCurrent);
    const portalLabel = PORTAL_SHORT_LABELS[activeSelectedPortal || "najiz"] || "المنصة";
    showLog(`جاري سحب ومزامنة بيانات القضية من ${portalLabel}...`, "normal");

    const scope = profileScopeSelect ? profileScopeSelect.value : "auto";
    const includeAttachments = chkIncludeAttachments ? chkIncludeAttachments.checked : true;
    const nezamyBackupConsent = chkNezamyDualBackup ? chkNezamyDualBackup.checked : true;
    const autoFolderSave = chkAutoLocalDriveSave ? chkAutoLocalDriveSave.checked : false;

    if (activeSelectedPortal && activeSelectedPortal !== "najiz") {
      const parentCaseCode = parentCaseLinkInput ? (parentCaseLinkInput.value || "").trim() : "";
      const linkedStageType = targetStageLinkSelect ? targetStageLinkSelect.value : "auto";
      chrome.runtime.sendMessage(
        {
          type: "SYNC_PORTAL_RECORDS",
          portal: activeSelectedPortal,
          caseCode: manualKey || "",
          parentCaseCode,
          linkedStageType,
          limit: 1,
          includeAttachments,
          nezamyBackupConsent,
          autoFolderSave
        },
        (res) => {
          setBusy(false, btnSyncCurrent);
          if (chrome.runtime.lastError || !res || !res.ok) {
            showLog("تعذر السحب: " + (res?.error || `فشل القراءة من ${portalLabel}`), "error");
          } else if (res.syncedCount === 0) {
            showLog(`لم يُعثر على سجل مطابق في التبويب المفتوح لـ (${portalLabel}). تأكد من اكتمال تحميل الجدول.`, "normal", res.data);
          } else {
            const c = res.data?.casesList?.[0] || {};
            const linkNote = c.relatedParentCaseCode
              ? `\nمرتبط بالقضية الأم رقم (${c.relatedParentCaseCode}) على جراف القضية.`
              : "";
            if (res.receiptMetrics) renderSyncReceipt(res.receiptMetrics);
            showLog(
              `تم سحب السجل (${c.recordNumber || c.caseCode || ""}) من ${portalLabel} بنجاح.\nالجهة: ${c.courtName || portalLabel} | الحالة: ${c.caseStatusName || "قيد الإجراء"}${linkNote}`,
              "success",
              res.data
            );
            refreshStatus(activeSelectedPortal);
          }
        }
      );
      return;
    }

    chrome.runtime.sendMessage(
      {
        type: "SYNC_CASE",
        objectKey: manualKey || undefined,
        profileScope: scope,
        includeAttachments,
        nezamyBackupConsent,
        autoFolderSave
      },
      (res) => {
        setBusy(false, btnSyncCurrent);
        if (chrome.runtime.lastError || !res || !res.ok) {
          const err = res?.error || chrome.runtime.lastError?.message || "فشل السحب من التبويب المفتوح";
          showLog("تعذر السحب: " + err, "error");
        } else {
          const summary = res.bundleSummary || {};
          const caseTitle = summary.caseCode ? `رقم ${summary.caseCode}` : summary.objectKey;
          const sideLabel = summary.detectedClientSide === "defendant" ? "تمثيل جانب المدعى عليه" : "تمثيل جانب المدعي";
          if (res.receiptMetrics) renderSyncReceipt(res.receiptMetrics, `تمت مزامنة القضية ${caseTitle}`);
          showLog(
            `اكتمل السحب الشامل للقضية (${caseTitle}) بنجاح (${sideLabel}).\nالنوع: ${summary.caseTypeName || "دعوى قضائية"} | الأطراف: ${summary.partiesCount || 0} | الجلسات: ${summary.sessionsCount || 0} | الضبوط: ${summary.minutesCount || 0} | المرفقات السداسية: ${summary.attachmentsCount || 0}`,
            "success",
            res.bundle
          );
          refreshStatus();
        }
      }
    );
  });

  // السحب المجمع المفلتر بنقرة واحدة
  btnSyncAll.addEventListener("click", () => {
    if (isWorking) return;
    setBusy(true, btnSyncAll);

    const statusFilter = caseStatusFilter ? caseStatusFilter.value : "active";
    const limit = caseBatchLimit ? caseBatchLimit.value : "10";
    const partyKeyword = filterPartyName ? (filterPartyName.value || "").trim() : "";
    const scope = profileScopeSelect ? profileScopeSelect.value : "auto";
    const includeAttachments = chkIncludeAttachments ? chkIncludeAttachments.checked : true;
    const nezamyBackupConsent = chkNezamyDualBackup ? chkNezamyDualBackup.checked : true;
    const autoFolderSave = chkAutoLocalDriveSave ? chkAutoLocalDriveSave.checked : false;

    const portalLabel = PORTAL_SHORT_LABELS[activeSelectedPortal || "najiz"] || "ناجز";
    showLog(`جاري السحب المجمع الشامل من ${portalLabel} (بحد أقصى ${limit} قضايا)...`, "normal");

    const isNonNajiz = activeSelectedPortal && activeSelectedPortal !== "najiz";
    chrome.runtime.sendMessage(
      {
        type: isNonNajiz ? "SYNC_PORTAL_RECORDS" : "SYNC_ALL_CASES",
        portal: activeSelectedPortal || "najiz",
        parentCaseCode: parentCaseLinkInput ? (parentCaseLinkInput.value || "").trim() : "",
        linkedStageType: targetStageLinkSelect ? targetStageLinkSelect.value : "auto",
        statusFilter,
        limit,
        partyKeyword,
        profileScope: scope,
        includeAttachments,
        nezamyBackupConsent,
        autoFolderSave
      },
      (res) => {
        setBusy(false, btnSyncAll);
        if (chrome.runtime.lastError || !res || !res.ok) {
          showLog("تعذر السحب المجمع: " + (res?.error || chrome.runtime.lastError?.message || "حدث خطأ غير متوقع"), "error");
        } else {
          const totalInNajiz = res.totalInNajiz || res.total || 0;
          if (res.syncedCount === 0) {
            showLog(`لم يُعثر على قضايا مطابقة للفلاتر المحددة (من أصل ${totalInNajiz} مسجلة في الحساب).`, "normal", res.data);
          } else {
            if (res.receiptMetrics) renderSyncReceipt(res.receiptMetrics, `تمت مزامنة ${res.syncedCount} قضايا دفعة واحدة`);
            showLog(
              `تم سحب ومزامنة (${res.syncedCount}) قضايا من إجمالي (${totalInNajiz}) في ${portalLabel} وتصنيفها تلقائياً.`,
              "success",
              res.data
            );
          }
          refreshStatus();
        }
      }
    );
  });

  // سحب الوكالات الشرعية بنقرة واحدة
  if (btnSyncWekalat) {
    btnSyncWekalat.addEventListener("click", () => {
      if (isWorking) return;
      setBusy(true, btnSyncWekalat);
      showLog("جاري سحب ومزامنة الوكالات الشرعية...", "normal");

      const scope = profileScopeSelect ? profileScopeSelect.value : "auto";
      const nezamyBackupConsent = chkNezamyDualBackup ? chkNezamyDualBackup.checked : true;
      const autoFolderSave = chkAutoLocalDriveSave ? chkAutoLocalDriveSave.checked : false;

      chrome.runtime.sendMessage(
        {
          type: "SYNC_WEKALAT",
          profileScope: scope,
          nezamyBackupConsent,
          autoFolderSave
        },
        (res) => {
          setBusy(false, btnSyncWekalat);
          if (chrome.runtime.lastError || !res || !res.ok) {
            showLog("تعذر سحب الوكالات: " + (res?.error || chrome.runtime.lastError?.message || "فشل الاستعلام"), "error");
          } else {
            const asAgentCount = Array.isArray(res.wekalat?.asAgent) ? res.wekalat.asAgent.length : 0;
            const asPrincipalCount = Array.isArray(res.wekalat?.asPrincipal) ? res.wekalat.asPrincipal.length : 0;
            renderSyncReceipt(
              {
                portalShortName: "الوكالات",
                casesCount: asAgentCount + asPrincipalCount,
                sessionsCount: asAgentCount,
                minutesCount: asPrincipalCount,
                attachmentsCount: 0,
                syncState: !nezamyBackupConsent
                  ? "local_only"
                  : res.result?.ok
                    ? "synced_cloud"
                    : "queued_outbox",
                localSaved: Boolean(res.localArchive?.saved)
              },
              `تمت مزامنة ${asAgentCount + asPrincipalCount} وكالة شرعية`
            );
            showLog(`تم سحب الوكالات الشرعية بنجاح — بصفتك وكيلاً: ${asAgentCount} | بصفتك موكلاً: ${asPrincipalCount}`, "success", res.wekalat);
            refreshStatus();
          }
        }
      );
    });
  }

  // تصدير ونسخ JSON
  btnDownloadJson.addEventListener("click", () => {
    if (!latestHarvestData) return;
    const blob = new Blob([JSON.stringify(latestHarvestData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeSelectedPortal || "najiz"}-sync-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  btnCopyJson.addEventListener("click", async () => {
    if (!latestHarvestData) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(latestHarvestData, null, 2));
      const originalText = btnCopyJson.innerText;
      btnCopyJson.innerText = "تم النسخ";
      setTimeout(() => {
        btnCopyJson.innerText = originalText;
      }, 1800);
    } catch (_) {
      showLog("تعذر النسخ التلقائي؛ يمكنك تنزيل ملف JSON مباشرة.", "normal");
    }
  });

  // درج الإعدادات
  btnSettings.addEventListener("click", () => {
    settingsDrawer.classList.toggle("hidden");
  });

  btnCloseSettings.addEventListener("click", () => {
    settingsDrawer.classList.add("hidden");
  });

  btnSaveSettings.addEventListener("click", () => {
    const serverUrl = (serverUrlInput.value || "").trim();
    const apiKey = (apiKeyInput.value || "").trim();
    const syncEnabled = chkNezamyDualBackup ? chkNezamyDualBackup.checked : true;
    const autoLocalSave = chkAutoLocalDriveSave ? chkAutoLocalDriveSave.checked : false;

    chrome.runtime.sendMessage(
      {
        type: "SAVE_CONFIG",
        serverUrl,
        apiKey,
        syncEnabled,
        autoLocalSave
      },
      (res) => {
        if (res && res.ok) {
          settingsDrawer.classList.add("hidden");
          showLog("تم حفظ إعدادات الربط بنجاح.", "success");
          refreshStatus();
        } else {
          showLog("تعذر حفظ الإعدادات: " + (res?.error || ""), "error");
        }
      }
    );
  });

  // التشغيل الأولي
  refreshStatus();
});
