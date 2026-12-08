    const LIFEOS_BACKUP_VERSION = 1;
    const LIFEOS_BEFORE_IMPORT_KEY = `${STORAGE_KEY}-before-import`;
    const BACKUP_MAX_BYTES = 25 * 1024 * 1024;

    function backupObject(value) {
      return value !== null && typeof value === "object" && !Array.isArray(value);
    }

    function validateLifeOSBackup(backup) {
      const invalid = () => { throw new Error("备份格式或版本不受支持，当前数据未更改"); };
      if (!backupObject(backup) || backup.app !== "LifeOS" || backup.version !== LIFEOS_BACKUP_VERSION
        || backup.schemaVersion !== 1 || !Number.isFinite(Date.parse(backup.exportedAt))) invalid();
      const data = backup.data;
      if (!backupObject(data) || !Number.isFinite(data.coins)
        || data.pastCoinHistoryScaleMigrationVersion !== PAST_COIN_HISTORY_SCALE_MIGRATION_VERSION) invalid();
      // Require every current state container, including settlement markers; never fill missing history.
      for (const [key, value] of Object.entries(emptyState)) {
        if (key === "settings" && !(key in data)) continue; // Version 1 backups predate Settings.
        if (key === "currentFocus" && !(key in data)) continue;
        if (key === "dailyTasks" && !(key in data)) continue;
        if (key === "habitTimelineSchedulesByDate" && !(key in data)) continue;
        if (!(key in data)) invalid();
        if (Array.isArray(value) && !Array.isArray(data[key])) invalid();
        if (backupObject(value) && !backupObject(data[key])) invalid();
        if (typeof value === "number" && !Number.isFinite(data[key])) invalid();
      }
      const visit = value => {
        if (typeof value === "number" && !Number.isFinite(value)) invalid();
        if (!value || typeof value !== "object") return;
        for (const [key, child] of Object.entries(value)) {
          if (["__proto__", "prototype", "constructor"].includes(key)) invalid();
          visit(child);
        }
      };
      visit(data);
      if((data.workbench!==undefined || (data.dailyTasks||[]).some(t=>t.workbenchTaskId!==undefined))
        && (typeof validateWorkbenchState!=='function'||!validateWorkbenchState(data)))invalid();
      if(data.dayModes!==undefined && (typeof modeDataValid!=='function'||!modeDataValid(data.dayModes)))invalid();
      if(data.habits.some(h=>h.modeScope!==undefined&&!['normal','vacation'].includes(h.modeScope)))invalid();
      if(backup.legacyConflictCopies!==undefined && (!Array.isArray(backup.legacyConflictCopies)
        || backup.legacyConflictCopies.some(copy=>!backupObject(copy)||typeof copy.raw!=='string')))invalid();
      if(data.longTermGoals!==undefined && (!Array.isArray(data.longTermGoals) || data.longTermGoals.some(g=>!goalValid(g))
        || new Set(data.longTermGoals.map(g=>g.id)).size!==data.longTermGoals.length)) invalid();
      if (data.procrastinationMarkers !== undefined && (!Array.isArray(data.procrastinationMarkers)
        || new Set(data.procrastinationMarkers.map(e=>e?.id)).size !== data.procrastinationMarkers.length
        || data.procrastinationMarkers.some(e=>!backupObject(e) || typeof e.id!=="string" || !e.id
          || e.type!=="procrastination_marker" || !Number.isFinite(Date.parse(e.createdAt))
          || !/^\d{4}-\d{2}-\d{2}$/.test(e.localDateKey) || dateKey(dateFromKey(e.localDateKey))!==e.localDateKey
          || (e.localTime!==undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(e.localTime))
          || (e.revokedAt!==undefined && !Number.isFinite(Date.parse(e.revokedAt)))))) invalid();
      if(data.unifiedPriorities!==undefined && (!backupObject(data.unifiedPriorities) || data.unifiedPriorities.version!==1
        || !/^\d{4}-\d{2}-\d{2}$/.test(data.unifiedPriorities.from) || !backupObject(data.unifiedPriorities.imports)
        || dateKey(dateFromKey(data.unifiedPriorities.from))!==data.unifiedPriorities.from
        || Object.values(data.unifiedPriorities.imports).some(id=>typeof id!=="string")
        || (data.unifiedPriorities.protectedReviewKeys!==undefined && (!Array.isArray(data.unifiedPriorities.protectedReviewKeys)
          || data.unifiedPriorities.protectedReviewKeys.some(key=>typeof key!=="string"))))) invalid();
      if(data.priorityPlanVersion!==undefined && (!backupObject(data.priorityPlanVersion) || data.priorityPlanVersion.version!==1
        || typeof data.priorityPlanVersion.from!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(data.priorityPlanVersion.from)
        || dateKey(dateFromKey(data.priorityPlanVersion.from))!==data.priorityPlanVersion.from)) invalid();
      if(data.priorityPlans!==undefined && (!backupObject(data.priorityPlans) || Object.entries(data.priorityPlans).some(([day,g])=>
        !/^\d{4}-\d{2}-\d{2}$/.test(day) || !backupObject(g) || g.version!==1 || !Array.isArray(g.items) || g.items.length!==3
        || new Set(g.items.map(i=>i?.id)).size!==3 || g.items.some(i=>!backupObject(i) || typeof i.id!=="string" || typeof i.title!=="string"
          || !["pending","done","failed"].includes(i.status))))) invalid();
      if (data.winStreak !== undefined && typeof winExperimentValid === "function" && !winExperimentValid(data.winStreak)) invalid();
      if (data.currentFocus != null && !normalizeFocusSession(data.currentFocus)) invalid();
      if (data.dailyTasks !== undefined) {
        if (!Array.isArray(data.dailyTasks) || data.dailyTasks.some(task => !dailyTaskValid(task))
          || new Set(data.dailyTasks.map(task => task.id)).size !== data.dailyTasks.length) invalid();
      }
      if (data.dailyHabitSystem !== undefined) {
        const marker = data.dailyHabitSystem;
        if (!backupObject(marker) || marker.version !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(marker.activatedOn)
          || dateKey(dateFromKey(marker.activatedOn)) !== marker.activatedOn) invalid();
      }
      for (const habit of data.habits) {
        if (habit?.dailyRewardHistory !== undefined && (!Array.isArray(habit.dailyRewardHistory)
          || habit.dailyRewardHistory.some((revision, index, list) => !backupObject(revision)
            || !Number.isFinite(revision.coins) || revision.coins < 0
            || !/^\d{4}-\d{2}-\d{2}$/.test(revision.effectiveDate)
            || dateKey(dateFromKey(revision.effectiveDate)) !== revision.effectiveDate
            || (index > 0 && revision.effectiveDate < list[index - 1].effectiveDate)))) invalid();
      }
      if (data.settings !== undefined) {
        const rulesValid = rules => backupObject(rules)
          && backupObject(rules.economy) && backupObject(rules.settlement)
          && Object.entries(SETTINGS_CHOICES).every(([key, values]) => values.includes(rules.economy[key]))
          && Object.keys(SETTINGS_DEFAULTS.settlement).every(key => typeof rules.settlement[key] === "boolean");
        if (data.settings.version !== 1 || !rulesValid(data.settings) || !Array.isArray(data.settings.changes)
          || data.settings.changes.some(change => !rulesValid(change) || !Number.isFinite(Date.parse(change.effectiveAt)))) invalid();
        const changes = data.settings.changes;
        if (changes.some((change, index) => index > 0 && Date.parse(change.effectiveAt) < Date.parse(changes[index - 1].effectiveAt))) invalid();
        if (changes.length && JSON.stringify(normalizeRuleValues(changes.at(-1))) !== JSON.stringify(normalizeRuleValues(data.settings))) invalid();
      }
      for (const key of ["tasks", "habits", "badHabits", "calendarEvents", "notes", "memos", "rewards", "achievements", "history"]) {
        const ids = new Set();
        for (const record of data[key]) {
          if (!backupObject(record)) invalid();
          if (key === "history" && record.id == null) continue;
          if (typeof record.id !== "string" || !record.id || ids.has(record.id)) invalid();
          ids.add(record.id);
        }
      }
      for (const [key, field] of [["tasks", "name"], ["habits", "name"], ["memos", "text"], ["calendarEvents", "title"], ["rewards", "name"]]) {
        if (data[key].some(record => typeof record[field] !== "string")) invalid();
      }
      for (const key of Object.keys(emptyState.totals)) {
        if (!Number.isFinite(data.totals[key])) invalid();
      }
      for (const key of ["settledThroughDate", "fixedRewardRulesSince"]) {
        if (typeof data[key] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data[key])
          || dateKey(dateFromKey(data[key])) !== data[key]) invalid();
      }
      for (const key of ["dailyReviews", "priorityTaskByDate", "completions", "taskResults", "habitCompletions", "habitFailures", "taskAutoFailures"]) {
        if (Object.values(data[key]).some(value => !backupObject(value))) invalid();
      }
      for (const review of Object.values(data.dailyReviews)) {
        if (review.dailyScore != null && (!Number.isInteger(review.dailyScore) || review.dailyScore < 1 || review.dailyScore > 10)) invalid();
        if (["best", "mistake", "priority"].some(key => review[key] != null && typeof review[key] !== "string")) invalid();
      }
      if (Object.values(data.scheduledHabitIdsByDate).some(ids => !Array.isArray(ids) || ids.some(id => typeof id !== "string"))) invalid();
      if (data.habitTimelineSchedulesByDate !== undefined && Object.entries(data.habitTimelineSchedulesByDate).some(([day, entries]) =>
        !/^\d{4}-\d{2}-\d{2}$/.test(day) || dateKey(dateFromKey(day)) !== day || !Array.isArray(entries)
        || entries.some(entry => !backupObject(entry) || typeof entry.id !== "string" || !entry.id
          || typeof entry.habitId !== "string" || !entry.habitId || !Number.isInteger(entry.hour) || entry.hour < 0 || entry.hour > 23
          || typeof entry.createdAt !== "string" || !Number.isFinite(Date.parse(entry.createdAt)))
        || new Set(entries.map(entry => entry?.id)).size !== entries.length)) invalid();
      const candidate = JSON.parse(JSON.stringify(data));
      candidate.settings = normalizeSettings(candidate.settings);
      candidate.currentFocus = normalizeFocusSession(candidate.currentFocus);
      candidate.dailyTasks = candidate.dailyTasks || [];
      candidate.habitTimelineSchedulesByDate ||= {};
      return candidate;
    }

    function createLifeOSBackup() {
      if(typeof LifeOSPersistence!=='undefined' && !LifeOSPersistence.canRender)throw Error('原始存储尚未核对，不能把默认空状态导出为备份。');
      if(typeof LifeOSPersistence!=='undefined')LifeOSPersistence.assertWrite();
      if (storageReadBlocked) throw new Error("本机数据尚未成功读取，不能导出空白备份。原始数据仍保留。");
      return {
        app: "LifeOS", version: LIFEOS_BACKUP_VERSION, schemaVersion: 1,
        appVersion: "0.1.0", exportedAt: new Date().toISOString(),
        data: JSON.parse(JSON.stringify({ ...state, settings: currentSettings() })),
        ...(typeof LifeOSPersistence!=='undefined'?{legacyConflictCopies:LifeOSPersistence.conflicts()}:{} )
      };
    }

    function exportLifeOSBackup() {
      const backup = createLifeOSBackup();
      validateLifeOSBackup(backup);
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `LifeOS-Backup-${dateKey()}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function restoreLifeOSBackup(backup) {
      assertStorageWriter();
      const candidate = validateLifeOSBackup(backup);
      const serialized = JSON.stringify(candidate);
      const previous = storageReadBlocked ? localStorage.getItem(STORAGE_KEY) : JSON.stringify(state);
      // Both writes must succeed before memory changes. setItem is atomic for the main key.
      localStorage.setItem(LIFEOS_BEFORE_IMPORT_KEY, previous);
      if(typeof LifeOSPersistence!=='undefined')LifeOSPersistence.restoreConflicts(backup.legacyConflictCopies);
      if(typeof LifeOSPersistence!=='undefined')LifeOSPersistence.write(serialized);
      else localStorage.setItem(STORAGE_KEY, serialized);
      state = candidate;
      storageReadBlocked = false;
      storageRecoveryMessage = "";
    }

    async function importLifeOSBackup(file) {
      if (!file) return;
      try {
        if (file.size > BACKUP_MAX_BYTES) throw new Error("备份文件过大，当前数据未更改");
        const backup = JSON.parse(await file.text());
        validateLifeOSBackup(backup);
        const confirmed = await askForConfirmation({
          title: "恢复 LifeOS 备份？",
          message: "备份将替换本机当前数据。建议先导出当前备份；恢复前也会保留一份本机快照。",
          confirmText: "恢复备份"
        });
        if (!confirmed) return;
        restoreLifeOSBackup(backup);
        runAutomaticChecks({ initializeDailyHabits: true, showToast: false });
        pendingUndo = null;
        UndoController.clear({ refresh: false });
        render();
        showToast("备份已恢复");
      } catch (error) {
        showToast(error instanceof SyntaxError ? "备份不是有效 JSON，当前数据未更改" : "恢复失败，请检查备份格式与存储空间");
      }
    }
