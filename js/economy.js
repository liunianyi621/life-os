    const PRIORITY_TASK_REWARD = SETTINGS_DEFAULTS.economy.priorityReward;
    const PRIORITY_TASK_PENALTY = SETTINGS_DEFAULTS.economy.priorityPenalty;

    function priorityTaskSettlementAmount(status, timestamp = new Date()) {
      if (status === "done") return parseCoinAmount(economyRules(timestamp).priorityReward);
      if (status === "failed") return parseCoinAmount(economyRules(timestamp).priorityPenalty);
      return 0;
    }

    function applyCoinBalanceDelta(amount) {
      state.coins = parseCoinAmount((Number(state.coins) || 0) + parseCoinAmount(amount));
      return state.coins;
    }

    function removeCoinHistoryByIds(historyIds = []) {
      const ids = historyIds instanceof Set ? historyIds : new Set(historyIds);
      if (!ids.size) return;
      state.history = state.history.filter(item => !ids.has(item.id));
    }

    function recordCoinEvent({
      type,
      amount = 0,
      date = dateKey(),
      timestamp = new Date().toISOString(),
      source = null,
      category = null,
      action = null,
      entityType = null,
      affectsBehaviorScore = true,
      history = {}
    }) {
      const historyId = history.id || createId("history");
      const coinDelta = parseCoinAmount(amount);
      const entry = {
        ...(typeof dayMode==='function'?{dayMode:dayMode(history.date||date)}:{}),
        ...history,
        id: historyId,
        type,
        coinDelta,
        date: history.date || date,
        timestamp: history.timestamp || timestamp
      };
      const eventSource = source || entry.source;
      const eventAction = action || entry.action;
      const eventEntityType = entityType || entry.entityType;
      const isRewardEvent = isRewardPageEvent({
        ...entry,
        source: eventSource || entry.source,
        category: category || entry.category,
        action: eventAction || entry.action,
        entityType: eventEntityType || entry.entityType,
        affectsBehaviorScore: affectsBehaviorScore !== false && entry.affectsBehaviorScore !== false
      });
      if (isRewardEvent) {
        entry.source = "rewards";
        entry.category = category || entry.category || "reward_spending";
        entry.action = eventAction || type || "reward_action";
        entry.entityType = eventEntityType || "reward_fund";
        entry.affectsBehaviorScore = false;
      } else {
        if (isHabitPerformanceTransaction(entry)) {
          entry.source = eventSource || "behavior";
          entry.category = category || entry.category || "habit_performance";
          entry.action = eventAction || type;
          entry.entityType = eventEntityType || behaviorEntityTypeForEvent(type);
        } else {
          if (eventSource) entry.source = eventSource;
          if (category || entry.category) entry.category = category || entry.category;
          if (eventAction) entry.action = eventAction;
          if (eventEntityType) entry.entityType = eventEntityType;
        }
        entry.affectsBehaviorScore = affectsBehaviorScore !== false && entry.affectsBehaviorScore !== false;
      }
      applyCoinBalanceDelta(coinDelta);
      state.history.unshift(entry);
      return {
        historyId,
        entry,
        amount: coinDelta,
        date: entry.date,
        timestamp: entry.timestamp
      };
    }

    function recordRewardCoinEvent(options = {}) {
      const history = options.history || {};
      return recordCoinEvent({
        ...options,
        source: "rewards",
        category: "reward_spending",
        action: options.action || history.action || options.type || "reward_action",
        entityType: options.entityType || history.entityType || "reward_fund",
        affectsBehaviorScore: false,
        history
      });
    }

    function undoCoinEvent({ coinDelta = 0, historyIds = null, historyId = null, removeHistory = true }) {
      const ids = historyIds || (historyId ? [historyId] : []);
      if (removeHistory) removeCoinHistoryByIds(ids);
      return applyCoinBalanceDelta(-parseCoinAmount(coinDelta));
    }

    function summaryTotals() {
      if (!state.history.length) {
        return {
          completedTasks: state.totals.completedTasks || 0,
          coinsSpent: state.totals.coinsSpent || 0,
          coinsPenalty: state.totals.coinsPenalty || 0
        };
      }

      return state.history.reduce((totals, item) => {
        if (item.type === "task_completed" || item.type === "habit_completed") {
          totals.completedTasks += 1;
        }
        if (item.type === "task_completed") {
          totals.taskDurationSeconds += taskDurationSecondsFromItem(item);
          totals.earnedTaskCoins += taskEarnedCoinsFromItem(item);
        }
        if (item.type === "reward_redeemed") {
          totals.coinsSpent += parseAmount(item.cost);
        }
        if (item.type === "fund_deposit") {
          totals.coinsSpent += parseCoinAmount(item.amount);
        }
        if (item.type === "task_failed" || item.type === "habit_failed") {
          totals.coinsPenalty += parseCoinAmount(item.coins);
        }
        if (item.type === "task_missed" || item.type === "bad_habit") {
          totals.coinsPenalty += parseAmount(item.coins);
        }
        if (item.type === "priority_task_penalty") {
          totals.coinsPenalty += parseCoinAmount(item.coins);
        }
        return totals;
      }, {
        completedTasks: 0,
        coinsSpent: 0,
        coinsPenalty: 0,
        taskDurationSeconds: 0,
        earnedTaskCoins: 0
      });
    }

    function formatBalanceAmount(value){const integer=Math.trunc(Number(value)||0);return new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0}).format(integer===0?0:integer);}
    function setCoinReadouts(value) {
      const formatted = formatBalanceAmount(value);
      [els.homeCoins, els.badCoins, els.rewardCoins, els.statCoins].forEach(target => {
        if (target) target.textContent = formatted;
      });
    }

    function animateCoinBalance(from, to, duration = 720) {
      const targets = [els.homeCoins, els.badCoins, els.rewardCoins, els.statCoins].filter(Boolean);
      targets.forEach(target => {
        target.classList.remove("coin-pulse-positive", "coin-pulse-negative", "coin-pulse-gold");
        void target.offsetWidth;
        target.classList.add("coin-pulse-gold");
      });

      const now = window.performance?.now ? () => window.performance.now() : () => Date.now();
      const frame = window.requestAnimationFrame
        ? callback => window.requestAnimationFrame(callback)
        : callback => setTimeout(() => callback(now()), 16);
      const start = now();
      const change = to - from;
      const tick = timestamp => {
        if (state.coins !== to) {
          setCoinReadouts(state.coins);
          return;
        }
        const progress = Math.min(1, (timestamp - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        setCoinReadouts(parseCoinAmount(from + change * eased));
        if (progress < 1) frame(tick);
        else setCoinReadouts(to);
      };
      frame(tick);
    }

    function updatePrimaryReadouts() {
      const streak = currentStreak();
      const activeCount = activeTasksToday().length;
      const totals = summaryTotals();
      setCoinReadouts(state.coins);
      if (els.homeStreak) els.homeStreak.textContent = formatNumber(streak);
      if (els.todayTaskCount) els.todayTaskCount.textContent = `${activeCount} 项`;
      if (els.statStreak) els.statStreak.textContent = formatNumber(streak);
      if (els.statCompleted) els.statCompleted.textContent = formatNumber(totals.completedTasks);
      if (els.statCoins) els.statCoins.textContent = formatBalanceAmount(state.coins);
      if (els.statSpent) els.statSpent.textContent = formatNumber(totals.coinsSpent);
      if (els.statPenalty) els.statPenalty.textContent = formatNumber(totals.coinsPenalty);
    }

    // Legacy callers remain safe; tasks no longer have a start/timer phase.
    function startTask() { return false; }

    function finishTask(taskId, sourceEl = null) {
      return completeTask(taskId, sourceEl);
    }

    function saveTaskAction(previousState) {
      try { saveState(); return true; }
      catch (error) {
        state = JSON.parse(previousState);
        render();
        showToast("保存失败，请重试");
        return false;
      }
    }

    function completeTask(taskId, sourceEl = null) {
      if (runAutomaticChecks({ showToast: false })) render();
      const task = todayTasks().find(item => item.id === taskId);
      if (!task || taskIsSettled(task) || (typeof vacationDay==='function'&&vacationDay()) || (taskAutomaticFailureEnabled(task) && taskSlotExpired(task))) return;
      const habitId = taskHabitId(task);
      const habitDate = taskSettlementDay(task);
      if (habitId && (habitCompletedOnDate(habitId, habitDate) || habitFailedOnDate(habitId, habitDate))) return;
      const before = JSON.stringify(state);

      const today = dateKey();
      const completedAt = new Date().toISOString();
      const earnedCoins = taskRewardAmount(task);
      const previousTask = taskPreviousState(task);
      const previousProgress = progressSnapshot(today, task.id);
      const previousHabitProgress = habitId ? habitProgressSnapshot(habitDate, habitId) : null;
      state.tasks = state.tasks.map(item => (
        item.id === taskId
          ? {
              ...item,
              status: TASK_STATUS.COMPLETED,
              isRunning: false,
              timerStartedAt: null,
              endTime: completedAt,
              durationMinutes: 0,
              durationSeconds: 0,
              earnedCoins,
              updatedAt: completedAt
            }
          : item
      ));
      state.completions[today] = state.completions[today] || {};
      state.completions[today][taskId] = true;
      state.taskResults[today] = state.taskResults[today] || {};
      state.taskResults[today][taskId] = "completed";
      if (habitId) {
        state.habitCompletions[habitDate] = state.habitCompletions[habitDate] || {};
        state.habitCompletions[habitDate][habitId] = true;
      }
      state.totals.completedTasks = (Number(state.totals.completedTasks) || 0) + 1;
      state.totals.earnedTaskCoins = parseCoinAmount((Number(state.totals.earnedTaskCoins) || 0) + earnedCoins);
      updateStreakForCompletion(today);
      const coinEvent = recordCoinEvent({
        type: "task_completed",
        amount: earnedCoins,
        date: today,
        timestamp: completedAt,
        history: {
          taskId: task.id,
          ...(habitId ? { habitId, habitDate } : {}),
          name: task.name,
          coins: earnedCoins,
          earnedCoins,
          durationMinutes: 0,
          durationSeconds: 0,
          startTime: null,
          endTime: completedAt
        }
      });
      const historyId = coinEvent.historyId;
      const memoSnapshot = typeof consumeMemoForCompletedTask === "function"
        ? consumeMemoForCompletedTask(task)
        : null;
      clearNextStepForTask(taskId);
      if (!saveTaskAction(before)) return;
      updatePrimaryReadouts();
      scheduleRender(0);
      showTaskRewardToast({
        earnedCoins,
        undoData: {
          type: "task_completed",
          name: task.name,
          historyId,
          taskId: task.id,
          date: today,
          amount: earnedCoins,
          durationSeconds: 0,
          previousTask,
          previousProgress,
          habitId,
          habitDate,
          previousHabitProgress,
          memoSnapshot
        }
      });
    }

    function completePriorityTask(day = dateKey(), sourceEl = null) {
      if(typeof vacationDay==='function'&&vacationDay(day))return false;
      if(typeof prioritySourceImported==="function" && prioritySourceImported(day)) return completeDailyTask(state.unifiedPriorities.imports[unifiedSourceKey(day)],sourceEl);
      const date = normalizeReviewDateKey(day);
      const task = priorityTaskForDate(date);
      if (!task || task.status !== "pending") return;

      const completedAt = new Date().toISOString();
      const previousTask = priorityTaskSnapshot(task);
      const ruleTime = new Date(Math.min(Date.now(), settlementDayEnd(date).getTime()));
      const amount = priorityTaskSettlementAmount("done", ruleTime);
      ensurePriorityTasks()[date] = {
        ...task,
        status: "done",
        completedAt,
        rewardHistoryId: null,
        updatedAt: completedAt
      };
      const coinEvent = recordCoinEvent({
        type: "priority_task_reward",
        amount,
        date,
        timestamp: completedAt,
        source: "behavior",
        category: "habit_performance",
        action: "priority_task_reward",
        entityType: "priority_task",
        history: {
          name: task.title,
          coins: amount,
          rewardAmount: amount,
          settlementRule: "fixed_priority_reward"
        }
      });
      const historyId = coinEvent.historyId;
      ensurePriorityTasks()[date].rewardHistoryId = historyId;
      saveState();
      updatePrimaryReadouts();
      prepareActionCard(sourceEl);
      if (sourceEl) sourceEl.classList.add("task-exit-success");
      showCoinFeedback(amount, "positive", sourceEl, { flash: false });
      scheduleRender(sourceEl ? 380 : 0);
      showUndoToast({
        type: "priority_task_reward",
        name: task.title,
        historyId,
        date,
        amount,
        previousTask
      }, {
        icon: "checkmark.circle",
        lines: [
          "✓ 已完成今天最重要的一件事",
          `获得 ${formatNumber(amount)} 金币`
        ],
        undoLabel: "撤回",
        duration: 5000,
        iconTone: "positive"
      });
    }

    function failPriorityTask(day = dateKey(), sourceEl = null) {
      if(typeof prioritySourceImported==="function" && prioritySourceImported(day)) return false;
      const date = normalizeReviewDateKey(day);
      const task = priorityTaskForDate(date);
      if (!task || task.status !== "pending") return;

      const failedAt = new Date().toISOString();
      const previousTask = priorityTaskSnapshot(task);
      const ruleTime = new Date(Math.min(Date.now(), settlementDayEnd(date).getTime()));
      const amount = priorityTaskSettlementAmount("failed", ruleTime);
      ensurePriorityTasks()[date] = {
        ...task,
        status: "failed",
        failedAt,
        settledPenalty: true,
        penaltyHistoryId: null,
        updatedAt: failedAt
      };
      const coinEvent = recordCoinEvent({
        type: "priority_task_penalty",
        amount: -amount,
        date,
        timestamp: failedAt,
        source: "behavior",
        category: "habit_performance",
        action: "priority_task_penalty",
        entityType: "priority_task",
        history: {
          name: task.title,
          coins: amount,
          rewardAmount: economyRules(ruleTime).priorityReward,
          penaltyAmount: amount,
          settlementRule: "fixed_priority_penalty"
        }
      });
      const historyId = coinEvent.historyId;
      ensurePriorityTasks()[date].penaltyHistoryId = historyId;
      state.totals.coinsPenalty = parseCoinAmount((Number(state.totals.coinsPenalty) || 0) + amount);
      saveState();
      updatePrimaryReadouts();
      prepareActionCard(sourceEl);
      if (sourceEl) sourceEl.classList.add("task-exit-failure");
      showCoinFeedback(amount, "negative", sourceEl, { flash: false });
      scheduleRender(sourceEl ? 380 : 0);
      showUndoToast({
        type: "priority_task_penalty",
        name: task.title,
        historyIds: [historyId],
        priorityEntries: [{ historyId, date, amount, previousTask }],
        amount
      }, {
        icon: "xmark.circle",
        lines: [
          "今天最重要的一件事未完成",
          `扣除 ${formatNumber(amount)} 金币`
        ],
        undoLabel: "撤回",
        duration: 5000,
        iconTone: "negative"
      });
    }

    function completeHabit(habitId, sourceEl = null, expectedDate = null) {
      runAutomaticChecks({ showToast: false });
      const today = dateKey();
      if (expectedDate && expectedDate !== today) return;
      const habit = state.habits.find(item => item.id === habitId);
      if (!habit || !habitActiveOnDate(habit, today) || habitCompletedOnDate(habitId, today) || habitFailedOnDate(habitId, today)) return;
      const linkedTask = state.tasks.find(task => taskHabitId(task) === habitId && taskSettlementDay(task) === today && !taskIsSettled(task));
      if (linkedTask && !dailyHabitSystemEnabled()) return completeTask(linkedTask.id, sourceEl);
      const before = JSON.stringify(state);

      const amount = habitRewardAmount(habit);
      const previousProgress = habitProgressSnapshot(today, habit.id);
      state.habitCompletions[today] = state.habitCompletions[today] || {};
      state.habitCompletions[today][habitId] = true;
      updateStreakForCompletion(today);
      const coinEvent = recordCoinEvent({
        type: "habit_completed",
        date: today,
        amount,
        history: {
          habitId: habit.id,
          name: habit.name,
          coins: amount
        }
      });
      const historyId = coinEvent.historyId;
      if (state.currentFocus?.habitId === habitId && state.currentFocus.localDateKey === today) state.currentFocus = null;
      if (!saveTaskAction(before)) return;
      updatePrimaryReadouts();
      if (typeof renderFocusTask === "function") renderFocusTask();
      if (sourceEl && typeof animateHabitCompletion === "function") animateHabitCompletion(sourceEl);
      else render();
      showUndoToast({
        type: "habit_completed",
        name: habit.name,
        historyId,
        habitId: habit.id,
        date: today,
        amount,
        previousProgress
      }, {
        icon: "checkmark.circle",
        lines: [
          `获得 ${formatCoinAmount(amount)} 金币`,
          "习惯已完成",
          `当前金币 ${formatCoinAmount(state.coins)}`
        ],
        undoLabel: "撤回",
        duration: 5000,
        iconTone: "positive"
      });
    }

    function failTask(taskId, sourceEl = null, options = {}) {
      const automatic = options.automatic === true;
      const now = options.now instanceof Date ? options.now : new Date();
      if (!automatic && runAutomaticChecks({ showToast: false })) render();
      const task = (automatic ? state.tasks : todayTasks()).find(item => item.id === taskId);
      if (!task || taskIsSettled(task) || (typeof vacationDay==='function'&&vacationDay(taskSettlementDay(task)||dateKey(now)))) return;
      if (automatic && !taskAutomaticFailureEnabled(task)) return;
      if (automatic && taskAutoFailedOnDate(task.id, taskSettlementDay(task), buildSettledEventKeys())) return;
      const before = automatic ? null : JSON.stringify(state);
      const habitId = taskHabitId(task);
      if (habitId) {
        const habit = state.habits.find(item => item.id === habitId) || { id: habitId, name: task.name };
        const entry = settleHabitFailure(habit, taskSettlementDay(task), buildSettledEventKeys(), now, automatic,
          automatic ? taskSlotDeadline(task) : now);
        if (automatic) {
          if (entry) {
            const history = state.history.find(item => item.id === entry.historyId);
            if (history) Object.assign(history, { reason: "slot_deadline", deadline: taskSlotDeadline(task).toISOString() });
          }
          return entry ? { habitEntry: entry } : null;
        }
        if (!entry || !saveTaskAction(before)) return;
        render();
        showUndoToast({ type: "habit_auto_failed", habitEntries: [entry], historyId: entry.historyId, amount: entry.amount }, { message: "习惯未完成" });
        return;
      }

      const today = automatic ? taskSettlementDay(task) : dateKey();
      const rewardAmount = taskRewardAmount(task);
      const ruleTime = automatic ? taskSlotDeadline(task) : now;
      const amount = getIncompletePenalty(rewardAmount, ruleTime);
      const endTime = now.toISOString();
      const actualStartTime = null;
      const durationSeconds = 0;
      const durationMinutes = 0;
      const actualDurationMs = 0;
      const previousTask = {
        status: task.status || "pending",
        startedAt: task.startedAt || null,
        actualStartTime: task.actualStartTime || null,
        timerStartedAt: task.timerStartedAt || null,
        startTime: task.startTime || null,
        isRunning: Boolean(task.isRunning),
        elapsedSeconds: Number(task.elapsedSeconds) || 0,
        endTime: task.endTime || null,
        actualEndTime: task.actualEndTime || null,
        actualDurationMs: task.actualDurationMs ?? null,
        durationMinutes: task.durationMinutes ?? null,
        durationSeconds: task.durationSeconds ?? null,
        earnedCoins: task.earnedCoins ?? null
      };

      state.tasks = state.tasks.map(item => (
        item.id === taskId
          ? {
              ...item,
              status: "failed",
              isRunning: false,
              timerStartedAt: null,
              endTime,
              actualEndTime: endTime,
              actualDurationMs,
              elapsedSeconds: durationSeconds,
              durationSeconds,
              durationMinutes,
              failedAt: endTime,
              updatedAt: endTime
            }
          : item
      ));
      state.taskResults[today] = state.taskResults[today] || {};
      state.taskResults[today][taskId] = "failed";
      state.totals.coinsPenalty = parseCoinAmount((Number(state.totals.coinsPenalty) || 0) + amount);
      const coinEvent = recordCoinEvent({
        type: "task_failed",
        amount: -amount,
        date: today,
        history: {
          taskId: task.id,
          name: task.name,
          coins: amount,
          rewardAmount,
          penaltyMultiplier: penaltyMultiplier(ruleTime),
          penaltyAmount: amount,
          startTime: actualStartTime,
          actualStartTime,
          endTime,
          actualEndTime: endTime,
          durationSeconds,
          durationMinutes,
          scheduledStart: task.scheduledStart || null,
          scheduledEnd: task.scheduledEnd || null,
          ...(automatic ? { reason: "slot_deadline", deadline: taskSlotDeadline(task).toISOString() } : {})
        }
      });
      const historyId = coinEvent.historyId;
      const memoSnapshot = typeof releaseMemoForTask === "function"
        ? releaseMemoForTask(task)
        : null;
      if (automatic) {
        ensureSettlementDayRecord("taskAutoFailures", today)[task.id] = historyId;
        return { taskEntry: { historyId, taskId: task.id, date: today, amount, rewardAmount,
          penaltyMultiplier: penaltyMultiplier(ruleTime), previousTask, memoSnapshot } };
      }
      if (!saveTaskAction(before)) return;
      updatePrimaryReadouts();
      prepareActionCard(sourceEl);
      if (sourceEl) sourceEl.classList.add("task-exit-penalty");
      showCoinFeedback(amount, "negative", sourceEl, { flash: false });
      scheduleRender(sourceEl ? 380 : 0);
      showUndoToast({
        type: "task_failed",
        name: task.name,
        historyId,
        taskId: task.id,
        date: today,
        amount,
        previousTask,
        memoSnapshot
      }, {
        icon: "xmark.circle",
        lines: [
          `扣除 ${formatCoinAmount(amount)} 金币`,
          "任务未完成",
          `当前金币 ${formatCoinAmount(state.coins)}`
        ],
        undoLabel: "撤回",
        duration: 5000
      });
    }

    function progressSnapshot(day, taskId = null) {
      return {
        taskResult: taskId ? state.taskResults?.[day]?.[taskId] || null : null,
        taskCompletion: taskId ? Boolean(state.completions?.[day]?.[taskId]) : false,
        streak: Number(state.streak) || 0,
        lastCompletedDate: state.lastCompletedDate || null
      };
    }

    function taskPreviousState(task) {
      return {
        status: task.status || "pending",
        startedAt: task.startedAt || null,
        actualStartTime: task.actualStartTime || null,
        timerStartedAt: task.timerStartedAt || null,
        startTime: task.startTime || null,
        isRunning: Boolean(task.isRunning),
        elapsedSeconds: Number(task.elapsedSeconds) || 0,
        lifecycleEvents: Array.isArray(task.lifecycleEvents) ? task.lifecycleEvents : [],
        endTime: task.endTime || null,
        actualEndTime: task.actualEndTime || null,
        actualDurationMs: task.actualDurationMs ?? null,
        durationMinutes: task.durationMinutes ?? null,
        durationSeconds: task.durationSeconds ?? null,
        earnedCoins: task.earnedCoins ?? null,
        failedAt: task.failedAt || null
      };
    }

    function habitProgressSnapshot(day, habitId) {
      return {
        habitCompletion: Boolean(state.habitCompletions?.[day]?.[habitId]),
        streak: Number(state.streak) || 0,
        lastCompletedDate: state.lastCompletedDate || null
      };
    }

    function removeDayValue(collection, day, id) {
      if (!state[collection]?.[day]) return;
      delete state[collection][day][id];
      if (!Object.keys(state[collection][day]).length) {
        delete state[collection][day];
      }
    }

    function restoreStreakSnapshot(snapshot) {
      if (!snapshot) return;
      state.streak = Number(snapshot.streak) || 0;
      state.lastCompletedDate = snapshot.lastCompletedDate || null;
    }

    function restoreTaskProgress(day, taskId, snapshot) {
      if (snapshot?.taskCompletion) {
        state.completions[day] = state.completions[day] || {};
        state.completions[day][taskId] = true;
      } else {
        removeDayValue("completions", day, taskId);
      }

      if (snapshot?.taskResult) {
        state.taskResults[day] = state.taskResults[day] || {};
        state.taskResults[day][taskId] = snapshot.taskResult;
      } else {
        removeDayValue("taskResults", day, taskId);
      }
      restoreStreakSnapshot(snapshot);
    }

    function restoreHabitProgress(day, habitId, snapshot) {
      if (snapshot?.habitCompletion) {
        state.habitCompletions[day] = state.habitCompletions[day] || {};
        state.habitCompletions[day][habitId] = true;
      } else {
        removeDayValue("habitCompletions", day, habitId);
      }
      restoreStreakSnapshot(snapshot);
    }

    function restoreTaskState(taskId, previousTask) {
      state.tasks = state.tasks.map(task => (
        task.id === taskId
          ? {
              ...task,
              status: previousTask?.status || "pending",
              startedAt: previousTask?.startedAt || null,
              actualStartTime: previousTask?.actualStartTime || null,
              timerStartedAt: previousTask?.timerStartedAt || null,
              startTime: previousTask?.startTime || null,
              isRunning: Boolean(previousTask?.isRunning),
              elapsedSeconds: Number(previousTask?.elapsedSeconds) || 0,
              lifecycleEvents: Array.isArray(previousTask?.lifecycleEvents) ? previousTask.lifecycleEvents : [],
              endTime: previousTask?.endTime || null,
              actualEndTime: previousTask?.actualEndTime || null,
              actualDurationMs: previousTask?.actualDurationMs ?? null,
              durationMinutes: previousTask?.durationMinutes ?? null,
              durationSeconds: previousTask?.durationSeconds ?? null,
              earnedCoins: previousTask?.earnedCoins ?? null,
              failedAt: previousTask?.failedAt || null,
              updatedAt: new Date().toISOString()
            }
          : task
      ));
    }

    function settleTaskSlotDeadlines(now = new Date()) {
      const taskEntries = [];
      const habitEntries = [];
      state.tasks.filter(task => !taskIsSettled(task) && taskAutomaticFailureEnabled(task) && taskSlotExpired(task, now)).forEach(task => {
        // Reuse the existing failure mutation; the caller saves the entire batch atomically.
        const result = failTask(task.id, null, { automatic: true, now });
        if (result?.taskEntry) taskEntries.push(result.taskEntry);
        if (result?.habitEntry) habitEntries.push(result.habitEntry);
      });
      return { taskEntries, habitEntries };
    }

    function runAutomaticChecks(options = {}) {
      if(typeof LifeOSPersistence!=='undefined' && !LifeOSPersistence.writable)return false;
      if (storageReadBlocked) return false;
      if (options.initializeDailyHabits) dailyHabitActivationRequested = true;
      const before = JSON.stringify(state);
      const { showToast: shouldShowToast = true } = options;
      const now = options.now instanceof Date ? options.now : new Date();
      let deadlines, settlementResult;
      try {
        if(state.dayModes!==undefined && (typeof modeDataValid!=='function' || !modeDataValid(state.dayModes)))throw Error('Invalid or unavailable day-mode data');
        const activated = dailyHabitActivationRequested ? activateDailyHabitSystem(now) : false;
        const modeObserved=typeof observeDayMode==='function' && observeDayMode(now);
        const unifiedChanged=typeof migrateUnifiedPriorities==="function" && (typeof vacationDay!=='function'||!vacationDay(dateKey(now))) && migrateUnifiedPriorities(now);
        const resting=typeof vacationDay==='function' && vacationDay(dateKey(now));
        deadlines = resting ? {taskEntries:[],habitEntries:[]} : settleTaskSlotDeadlines(now);
        settlementResult = runPendingSettlements({ now });
        settlementResult.changed ||= activated;
        settlementResult.changed ||= unifiedChanged;
        settlementResult.changed ||= modeObserved;
        if (typeof reconcileFocusSession === "function" && reconcileFocusSession(now)) settlementResult.changed = true;
        if (typeof syncWinStreak === "function" && syncWinStreak(now)) settlementResult.changed = true;
      } catch (error) {
        state = JSON.parse(before);
        console.error("LifeOS automatic check failed before saving", error);
        if (typeof reportAppFailure === "function") reportAppFailure("自动检查暂时未能完成，原数据未被重置。");
        return false;
      }
      const habitResult = settlementResult.habitFailures;
      const taskResult = settlementResult.taskFailures;
      const priorityResult = settlementResult.priorityFailures;
      for (const [result, entries] of [[habitResult, deadlines.habitEntries], [taskResult, deadlines.taskEntries]]) {
        result.entries.push(...entries);
        result.count += entries.length;
        result.totalPenalty = parseCoinAmount(result.totalPenalty + entries.reduce((sum, entry) => sum + entry.amount, 0));
        if (entries.length) settlementResult.changed = true;
      }
      if (!settlementResult.changed) return false;

      if (!saveTaskAction(before)) return false;
      updatePrimaryReadouts();

      if (
        shouldShowToast
        && priorityResult.count > 0
        && habitResult.count === 0
        && taskResult.count === 0
      ) {
        showUndoToast({
          type: "priority_task_penalty",
          historyIds: priorityResult.entries.map(entry => entry.historyId),
          priorityEntries: priorityResult.entries,
          amount: priorityResult.totalPenalty
        }, {
          icon: "xmark.circle",
          lines: [
            "今天最重要的一件事未完成",
            `扣除 ${formatNumber(priorityResult.totalPenalty)} 金币`
          ],
          undoLabel: "撤回",
          duration: 5000
        });
      } else if (shouldShowToast && (habitResult.count > 0 || taskResult.count > 0 || priorityResult.count > 0)) {
        const historyIds = [
          ...taskResult.entries.map(entry => entry.historyId),
          ...habitResult.entries.map(entry => entry.historyId),
          ...priorityResult.entries.map(entry => entry.historyId)
        ];
        const totalPenalty = parseCoinAmount(taskResult.totalPenalty + habitResult.totalPenalty + priorityResult.totalPenalty);
        const reasons = [
          taskResult.count > 0 ? "任务未完成" : "",
          habitResult.count > 0 ? "习惯未完成" : "",
          priorityResult.count > 0 ? "今天最重要的一件事未完成" : ""
        ].filter(Boolean).join(" / ");

        showUndoToast({
          type: "automatic_failures",
          historyIds,
          taskEntries: taskResult.entries,
          habitEntries: habitResult.entries,
          priorityEntries: priorityResult.entries,
          amount: totalPenalty
        }, {
          icon: "xmark.circle",
          lines: [
            `已自动扣除 ${formatCoinAmount(totalPenalty)} 金币`,
            `原因：${reasons}`,
            `当前金币 ${formatCoinAmount(state.coins)}`
          ].filter(Boolean),
          undoLabel: "撤回",
          duration: 5000
        });
      }

      return true;
    }

    function cloneForUndo(value) {
      if (value === undefined || value === null) return value;
      return JSON.parse(JSON.stringify(value));
    }

    function historyCoinDelta(item) {
      if (item?.coinDelta !== undefined && item.coinDelta !== null && item.coinDelta !== "") {
        return parseCoinAmount(item.coinDelta);
      }
      if (item?.type === "task_completed") return taskEarnedCoinsFromItem(item);
      if (item?.type === "habit_completed") return parseAmount(item.coins);
      if (item?.type === "review_reward") return parseCoinAmount(item.coins);
      if (item?.type === "priority_task_reward") return parseCoinAmount(item.coins);
      if (item?.type === "no_bad_habit_bonus") return parseCoinAmount(item.coins);
      if (item?.type === "task_failed" || item?.type === "habit_failed" || item?.type === "priority_task_penalty") {
        return -parseCoinAmount(item.coins);
      }
      if (item?.type === "task_missed" || item?.type === "bad_habit") return -parseAmount(item.coins);
      if (item?.type === "reward_redeemed") return -parseAmount(item.cost);
      if (item?.type === "fund_deposit") return -parseCoinAmount(item.amount);
      return 0;
    }

    function historyCorrectionName(item) {
      const names = {
        task_completed: "任务完成纠错",
        task_failed: "任务失败纠错",
        task_missed: "任务失败纠错",
        habit_completed: "习惯完成纠错",
        habit_failed: "习惯失败纠错",
        bad_habit: "坏习惯纠错",
        fund_deposit: "基金注入纠错",
        reward_redeemed: "奖励兑换纠错",
        review_reward: "复盘奖励纠错",
        priority_task_reward: "重点事项纠错",
        priority_task_penalty: "重点事项纠错",
        no_bad_habit_bonus: "无坏习惯奖励纠错"
      };
      return names[item?.type] || "当天记录纠错";
    }

    function correctionSnapshot(day, item = {}) {
      return {
        day,
        totals: cloneForUndo(state.totals),
        streak: Number(state.streak) || 0,
        lastCompletedDate: state.lastCompletedDate || null,
        task: item.taskId ? cloneForUndo(state.tasks.find(task => task.id === item.taskId)) : null,
        dailyTask: item.taskKind === "dailyTask" ? cloneForUndo((state.dailyTasks || []).find(task => task.id === item.taskId)) : null,
        taskResult: item.taskId ? cloneForUndo(state.taskResults?.[day]?.[item.taskId] || null) : null,
        taskCompletion: item.taskId ? Boolean(state.completions?.[day]?.[item.taskId]) : false,
        taskAutoFailure: item.taskId ? cloneForUndo(state.taskAutoFailures?.[day]?.[item.taskId] || null) : null,
        habitCompletion: item.habitId ? Boolean(state.habitCompletions?.[day]?.[item.habitId]) : false,
        habitFailure: item.habitId ? cloneForUndo(state.habitFailures?.[day]?.[item.habitId] || null) : null,
        priorityTask: cloneForUndo(priorityTaskForDate(day)),
        priorityPlan: cloneForUndo(state.priorityPlans?.[day]),
        review: cloneForUndo(state.dailyReviews?.[day]),
        reviewReward: cloneForUndo(state.reviewRewards?.[day]),
        fund: item.rewardId ? cloneForUndo(state.rewards.find(fund => fund.id === item.rewardId)) : null,
        achievement: item.achievementId ? cloneForUndo((state.achievements || []).find(achievement => achievement.id === item.achievementId)) : null
      };
    }

    function restoreCorrectionSnapshot(snapshot, item = {}) {
      if (!snapshot) return;
      if(snapshot.priorityPlan) {state.priorityPlans ||= {};state.priorityPlans[snapshot.day]=cloneForUndo(snapshot.priorityPlan);}
      state.totals = cloneForUndo(snapshot.totals) || state.totals;
      state.streak = Number(snapshot.streak) || 0;
      state.lastCompletedDate = snapshot.lastCompletedDate || null;

      if (item.taskKind === "dailyTask") {
        if (snapshot.dailyTask) state.dailyTasks = (state.dailyTasks || []).map(task => task.id === item.taskId ? cloneForUndo(snapshot.dailyTask) : task);
      } else if (item.taskId) {
        if (snapshot.task) {
          state.tasks = state.tasks.map(task => task.id === item.taskId ? { ...task, ...snapshot.task } : task);
          if (!state.tasks.some(task => task.id === item.taskId)) state.tasks.push(cloneForUndo(snapshot.task));
        }
        if (snapshot.taskResult) {
          state.taskResults[stagingDay(snapshot.day)] = state.taskResults[stagingDay(snapshot.day)] || {};
          state.taskResults[stagingDay(snapshot.day)][item.taskId] = snapshot.taskResult;
        } else {
          removeDayValue("taskResults", snapshot.day, item.taskId);
        }
        if (snapshot.taskCompletion) {
          state.completions[snapshot.day] = state.completions[snapshot.day] || {};
          state.completions[snapshot.day][item.taskId] = true;
        } else {
          removeDayValue("completions", snapshot.day, item.taskId);
        }
        if (snapshot.taskAutoFailure) {
          state.taskAutoFailures[snapshot.day] = state.taskAutoFailures[snapshot.day] || {};
          state.taskAutoFailures[snapshot.day][item.taskId] = snapshot.taskAutoFailure;
        } else {
          removeDayValue("taskAutoFailures", snapshot.day, item.taskId);
        }
      }

      if (item.habitId) {
        if (snapshot.habitCompletion) {
          state.habitCompletions[snapshot.day] = state.habitCompletions[snapshot.day] || {};
          state.habitCompletions[snapshot.day][item.habitId] = true;
        } else {
          removeDayValue("habitCompletions", snapshot.day, item.habitId);
        }
        if (snapshot.habitFailure) {
          state.habitFailures[snapshot.day] = state.habitFailures[snapshot.day] || {};
          state.habitFailures[snapshot.day][item.habitId] = snapshot.habitFailure;
        } else {
          removeDayValue("habitFailures", snapshot.day, item.habitId);
        }
      }

      restorePriorityTask(snapshot.day, snapshot.priorityTask);

      if (snapshot.review) {
        state.dailyReviews[snapshot.day] = cloneForUndo(snapshot.review);
      } else if (state.dailyReviews?.[snapshot.day]) {
        delete state.dailyReviews[snapshot.day];
      }
      state.reviewRewards = state.reviewRewards && typeof state.reviewRewards === "object" ? state.reviewRewards : {};
      if (snapshot.reviewReward) state.reviewRewards[snapshot.day] = snapshot.reviewReward;
      else delete state.reviewRewards[snapshot.day];

      if (item.rewardId && snapshot.fund) {
        state.rewards = state.rewards.map(fund => fund.id === item.rewardId ? cloneForUndo(snapshot.fund) : fund);
      }
      if (snapshot.achievement) {
        state.achievements = Array.isArray(state.achievements) ? state.achievements : [];
        if (!state.achievements.some(achievement => achievement.id === snapshot.achievement.id)) {
          state.achievements.unshift(cloneForUndo(snapshot.achievement));
        }
      }
    }

    function stagingDay(day) {
      return normalizeReviewDateKey(day);
    }

    function removeHistoryEntry(item) {
      removeCoinHistoryByIds([item.id]);
    }

    function insertHistoryEntries(entries = []) {
      state.history = [
        ...entries.map(cloneForUndo),
        ...state.history
      ].sort((left, right) => String(right.timestamp || "").localeCompare(String(left.timestamp || "")));
    }

    function resetTaskAfterRecordDeletion(item, day, preserveFailureSettlement = false) {
      if (!item.taskId) return;
      if (item.taskKind === "dailyTask") {
        const task = (state.dailyTasks || []).find(task => task.id === item.taskId);
        if (!task) return;
        if (preserveFailureSettlement || day !== dateKey()) {
          task.settlementHistoryId = null;
          task.historyCorrectedAt = new Date().toISOString();
        } else {
          task.status = "pending";
          delete task.settlementKey; delete task.settlementHistoryId; delete task.settledAt;
        }
        return;
      }
      removeDayValue("taskResults", day, item.taskId);
      removeDayValue("completions", day, item.taskId);
      if (preserveFailureSettlement) {
        state.taskAutoFailures = state.taskAutoFailures && typeof state.taskAutoFailures === "object" ? state.taskAutoFailures : {};
        state.taskAutoFailures[day] = state.taskAutoFailures[day] && typeof state.taskAutoFailures[day] === "object"
          ? state.taskAutoFailures[day]
          : {};
        state.taskAutoFailures[day][item.taskId] = state.taskAutoFailures[day][item.taskId] || `corrected:${item.id}`;
      } else {
        removeDayValue("taskAutoFailures", day, item.taskId);
      }
      state.tasks = state.tasks.map(task => (
        task.id === item.taskId
          ? {
              ...task,
              status: "pending",
              startedAt: null,
              actualStartTime: null,
              timerStartedAt: null,
              startTime: null,
              isRunning: false,
              elapsedSeconds: 0,
              endTime: null,
              durationMinutes: null,
              durationSeconds: null,
              earnedCoins: null,
              failedAt: null,
              updatedAt: new Date().toISOString()
            }
          : task
      ));
    }

    function applyHistoryRecordDeletion(item, day) {
      if (item.type === "task_completed") {
        resetTaskAfterRecordDeletion(item, day);
        if (item.habitId) removeDayValue("habitCompletions", item.habitDate || day, item.habitId);
      }
      if (item.type === "task_failed" || item.type === "task_missed") {
        resetTaskAfterRecordDeletion(item, day, true);
      }
      if (item.type === "habit_completed") {
        removeDayValue("habitCompletions", day, item.habitId);
      }
      if (item.type === "habit_failed") {
        state.habitFailures = state.habitFailures && typeof state.habitFailures === "object" ? state.habitFailures : {};
        state.habitFailures[day] = state.habitFailures[day] && typeof state.habitFailures[day] === "object"
          ? state.habitFailures[day]
          : {};
        state.habitFailures[day][item.habitId] = state.habitFailures[day][item.habitId] || `corrected:${item.id}`;
      }
      if (item.type === "priority_task_reward" || item.type === "priority_task_penalty") {
        if(item.priorityItemId) {
          const groupItem=state.priorityPlans?.[day]?.items.find(i=>i.id===item.priorityItemId);
          if(groupItem) Object.assign(groupItem,{status:"pending",historyId:null,failureReversed:true});
        }
        const task = priorityTaskForDate(day);
        if (task) {
          restorePriorityTask(day, {
            ...task,
            status: "pending",
            completedAt: null,
            failedAt: null,
            settledPenalty: item.type === "priority_task_penalty",
            rewardHistoryId: null,
            penaltyHistoryId: null,
            updatedAt: new Date().toISOString()
          });
        }
      }
      if (item.type === "review_reward") {
        state.reviewRewards = state.reviewRewards && typeof state.reviewRewards === "object" ? state.reviewRewards : {};
        if (state.reviewRewards[day] === item.id) delete state.reviewRewards[day];
      }
      if (item.type === "fund_deposit" && item.rewardId) {
        const amount = parseCoinAmount(item.amount);
        state.rewards = state.rewards.map(fund => {
          if (fund.id !== item.rewardId) return fund;
          const nextCurrentCoins = Math.max(0, parseCoinAmount(fundCurrentCoins(fund) - amount));
          const nextFund = {
            ...fund,
            currentCoins: nextCurrentCoins,
            updatedAt: new Date().toISOString()
          };
          if (nextCurrentCoins < fundTotalCoins(fund)) {
            nextFund.completedAt = null;
            nextFund.achievementId = null;
          }
          return nextFund;
        });
        if (item.achievementId) {
          state.achievements = (Array.isArray(state.achievements) ? state.achievements : [])
            .filter(achievement => achievement.id !== item.achievementId);
        }
      }
      if (item.type === "reward_redeemed") {
        state.totals.coinsSpent = Math.max(0, parseCoinAmount((Number(state.totals.coinsSpent) || 0) - parseAmount(item.cost)));
      }
      if (item.type === "fund_deposit") {
        state.totals.coinsSpent = Math.max(0, parseCoinAmount((Number(state.totals.coinsSpent) || 0) - parseCoinAmount(item.amount)));
      }
      if (item.type === "task_failed" || item.type === "task_missed" || item.type === "habit_failed" || item.type === "bad_habit" || item.type === "priority_task_penalty") {
        state.totals.coinsPenalty = Math.max(0, parseCoinAmount((Number(state.totals.coinsPenalty) || 0) - Math.abs(historyCoinDelta(item))));
      }
      if (item.type === "task_completed") {
        state.totals.completedTasks = Math.max(0, (Number(state.totals.completedTasks) || 0) - 1);
        state.totals.taskDurationSeconds = Math.max(0, (Number(state.totals.taskDurationSeconds) || 0) - taskDurationSecondsFromItem(item));
        state.totals.earnedTaskCoins = Math.max(0, parseCoinAmount((Number(state.totals.earnedTaskCoins) || 0) - taskEarnedCoinsFromItem(item)));
      }
    }

    function refreshAfterDayRecordCorrection(day) {
      saveState();
      updatePrimaryReadouts();
      renderHeatmap();
      renderHabitTrend(buildStatsRows(currentStatsRange));
      renderAchievements();
      renderRewards();
      renderTasks();
      renderHabits();
      renderPriorityTask();
      if (els.reviewDate && els.reviewDailyScore && els.reviewHistoryList) renderDailyReview();
      refreshCorrectedDayDetail(day);
    }

    function refreshCorrectedDayDetail(day) {
      if (!els.dayDetailBackdrop.classList.contains("hidden")) {
        if (dayHasEditableRecords(day)) {
          els.dayDetailContent.innerHTML = buildDayDetailHtml(day);
        } else {
          closeDayDetail();
        }
      }
    }

    function recordDeletionCorrection({ originalEntries, snapshot, amount, day, title, type = "day_record_delete" }) {
      const timestamp = new Date().toISOString();
      const correctionEvent = recordCoinEvent({
        type: "day_record_correction",
        amount,
        date: day,
        timestamp,
        history: {
          name: title,
          coins: Math.abs(amount),
          correctedHistoryIds: originalEntries.map(entry => entry.id)
        }
      });
      return {
        type,
        historyIds: [correctionEvent.historyId],
        correctionDelta: correctionEvent.amount,
        originalEntries: originalEntries.map(cloneForUndo),
        snapshot,
        date: day
      };
    }

    async function deleteHistoryDayRecord(historyId) {
      const item = state.history.find(entry => entry.id === historyId);
      if (!item) {
        showToast("找不到这条记录");
        return;
      }
      if (item.reversedSprintFailure) return;
      const sprintCorrection = typeof isSprintDeadlineFailure === "function" && isSprintDeadlineFailure(item);
      const day = item.date || dateKey();
      const confirmed = await askForConfirmation({
        title: sprintCorrection ? "将超时任务纠正为已完成？" : "撤销这条记录？",
        message: sprintCorrection ? "将返还原扣款，并发放该任务的完成奖励。" : "金币和统计数据会同步恢复。",
        confirmText: sprintCorrection ? "纠正为已完成" : "撤销记录"
      });
      if (!confirmed || !state.history.includes(item)) return;

      if (sprintCorrection) {
        const before = JSON.stringify(state);
        try {
          if (!correctSprintDeadlineFailure(item)) {
            showToast("无法核对原结算，本次未修改");
            return;
          }
        } catch (error) {
          state = JSON.parse(before);
          showToast("纠正未完成，请重试");
          return;
        }
        if (!saveTaskAction(before)) return;
        render();
        refreshCorrectedDayDetail(day);
        return;
      }

      const snapshot = correctionSnapshot(day, item);
      const originalEntries = [cloneForUndo(item)];
      const undoData = recordDeletionCorrection({
        originalEntries,
        snapshot,
        amount: -historyCoinDelta(item),
        day,
        title: historyCorrectionName(item)
      });
      removeHistoryEntry(item);
      applyHistoryRecordDeletion(item, day);

      refreshAfterDayRecordCorrection(day);
      showUndoToast(undoData, {
        icon: "checkmark.circle",
        lines: ["已删除记录", "已同步修正当天统计"],
        undoLabel: "撤回",
        duration: 5000,
        iconTone: "positive"
      });
    }

    async function deletePriorityDayRecord(dayKeyValue) {
      const day = normalizeReviewDateKey(dayKeyValue);
      const task = priorityTaskForDate(day);
      if (!task) {
        showToast("找不到这条记录");
        return;
      }
      const confirmed = await askForConfirmation({
        title: "撤销这条记录？",
        message: "金币和统计数据会同步恢复。",
        confirmText: "撤销记录"
      });
      if (!confirmed) return;

      const ids = [task.rewardHistoryId, task.penaltyHistoryId].filter(Boolean);
      const originalEntries = ids
        .map(id => state.history.find(entry => entry.id === id))
        .filter(Boolean)
        .map(cloneForUndo);
      const snapshot = correctionSnapshot(day, originalEntries[0] || {});
      snapshot.priorityTask = cloneForUndo(task);
      const amount = -parseCoinAmount(originalEntries.reduce((total, entry) => total + historyCoinDelta(entry), 0));
      const undoData = recordDeletionCorrection({
        originalEntries,
        snapshot,
        amount,
        day,
        title: "重点事项纠错"
      });
      removeCoinHistoryByIds(ids);
      originalEntries.forEach(entry => applyHistoryRecordDeletion(entry, day));
      restorePriorityTask(day, null);
      refreshAfterDayRecordCorrection(day);
      showUndoToast(undoData, {
        icon: "checkmark.circle",
        lines: ["已删除记录", "已同步修正当天统计"],
        undoLabel: "撤回",
        duration: 5000,
        iconTone: "positive"
      });
    }

    async function deleteReviewDayRecord(dayKeyValue) {
      const day = normalizeReviewDateKey(dayKeyValue);
      const review = state.dailyReviews?.[day];
      if (!review) {
        showToast("找不到这条记录");
        return;
      }
      const confirmed = await askForConfirmation({
        title: "撤销这条记录？",
        message: "金币和统计数据会同步恢复。",
        confirmText: "撤销记录"
      });
      if (!confirmed) return;

      const rewardHistoryId = state.reviewRewards?.[day];
      const originalEntries = rewardHistoryId
        ? [state.history.find(entry => entry.id === rewardHistoryId)].filter(Boolean).map(cloneForUndo)
        : [];
      const snapshot = correctionSnapshot(day, originalEntries[0] || {});
      snapshot.review = cloneForUndo(review);
      snapshot.reviewReward = cloneForUndo(rewardHistoryId);
      const amount = -parseCoinAmount(originalEntries.reduce((total, entry) => total + historyCoinDelta(entry), 0));
      const undoData = recordDeletionCorrection({
        originalEntries,
        snapshot,
        amount,
        day,
        title: "每日复盘纠错"
      });
      if (rewardHistoryId) removeCoinHistoryByIds([rewardHistoryId]);
      delete state.dailyReviews[day];
      state.reviewRewards = state.reviewRewards && typeof state.reviewRewards === "object" ? state.reviewRewards : {};
      delete state.reviewRewards[day];
      refreshAfterDayRecordCorrection(day);
      showUndoToast(undoData, {
        icon: "checkmark.circle",
        lines: ["已删除记录", "已同步修正当天统计"],
        undoLabel: "撤回",
        duration: 5000,
        iconTone: "positive"
      });
    }

    function deleteDayRecord(recordId) {
      const value = String(recordId || "");
      if (value.startsWith("priority:")) {
        deletePriorityDayRecord(value.slice("priority:".length));
        return;
      }
      if (value.startsWith("review:")) {
        deleteReviewDayRecord(value.slice("review:".length));
        return;
      }
      deleteHistoryDayRecord(value);
    }

    function deleteBadHabitRecord(historyId) {
      deleteDayRecord(historyId);
    }

    function updateStreakForCompletion(today) {
      if (state.lastCompletedDate === today) return;
      const previous = typeof previousStreakDay === "function" ? previousStreakDay(today) : shiftDateKey(today,-1);
      state.streak = state.lastCompletedDate === previous ? state.streak + 1 : 1;
      state.lastCompletedDate = today;
    }

    function triggerBadHabit(habitId, sourceEl = null) {
      const habit = state.badHabits.find(item => item.id === habitId);
      if (!habit) return;
      const amount = parseAmount(habit.penalty);
      if (!state.badHabits.some(item => item.id === habitId)) return;

      state.totals.coinsPenalty = parseCoinAmount((Number(state.totals.coinsPenalty) || 0) + amount);
      const coinEvent = recordCoinEvent({
        type: "bad_habit",
        amount: -amount,
        date: dateKey(),
        history: {
          habitId: habit.id,
          name: habit.name,
          coins: amount
        }
      });
      const historyId = coinEvent.historyId;
      saveState();
      updatePrimaryReadouts();
      showCoinFeedback(amount, "negative", sourceEl);
      scheduleRender(240);
      showUndoToast(
        {
          type: "bad_habit",
          historyId,
          amount
        },
        {
          icon: "minus.circle",
          message: "已扣除",
          undoLabel: "撤回",
          duration: 5000
        }
      );
    }

    function depositFund(rewardId, sourceEl = null, buttonEl = null) {
      const fund = state.rewards.find(item => item.id === rewardId);
      if (!fund) return;
      const totalCoins = fundTotalCoins(fund);
      const currentCoins = fundCurrentCoins(fund);
      const completionStateBeforeMigration = typeof fund.completedBeforePastCoinHistoryScaleMigration === "boolean"
        ? fund.completedBeforePastCoinHistoryScaleMigration
        : null;
      if (fundCompleted(fund)) {
        showInfoToast(["基金已完成", fund.name], 2200, "checkmark.circle");
        return;
      }

      const amountPerDeposit = fundAmountPerDeposit(fund);
      const amount = parseCoinAmount(Math.min(amountPerDeposit, totalCoins - currentCoins));
      if (amount <= 0) return;
      if (state.coins < amount) {
        showInfoToast([
          "金币不足",
          `还差 ${formatCoinAmount(amount - state.coins)} 金币`
        ], 2400);
        return;
      }

      const previousCoins = state.coins;
      const now = new Date().toISOString();
      const nextCoins = parseCoinAmount(currentCoins + amount);
      const completedNow = nextCoins >= totalCoins;
      const achievementId = completedNow ? createId("achievement") : null;
      state.achievements = Array.isArray(state.achievements) ? state.achievements : [];
      state.rewards = state.rewards.map(item => (
        item.id === rewardId
          ? {
              ...item,
              totalCoins,
              amountPerDeposit,
              currentCoins: nextCoins,
              completedBeforePastCoinHistoryScaleMigration: undefined,
              completedAt: completedNow ? now : item.completedAt || null,
              achievementId: completedNow ? achievementId : item.achievementId || null,
              updatedAt: now
            }
          : item
      ));
      if (completedNow) {
        state.achievements.unshift({
          id: achievementId,
          type: "fund_completed",
          rewardId,
          name: fund.name,
          totalCoins,
          completedAt: now,
          date: dateKey(new Date(now))
        });
      }
      state.totals.coinsSpent = parseCoinAmount((Number(state.totals.coinsSpent) || 0) + amount);
      const coinEvent = recordRewardCoinEvent({
        type: "fund_deposit",
        amount: -amount,
        date: dateKey(),
        timestamp: now,
        history: {
          rewardId,
          name: fund.name,
          amount,
          totalCoins,
          currentCoinsBefore: currentCoins,
          currentCoinsAfter: nextCoins,
          completionStateBeforeMigration,
          completed: completedNow,
          achievementId
        }
      });
      const historyId = coinEvent.historyId;
      saveState();
      const totals = summaryTotals();
      if (els.statSpent) els.statSpent.textContent = formatCoinAmount(totals.coinsSpent);
      if (els.statPenalty) els.statPenalty.textContent = formatCoinAmount(totals.coinsPenalty);
      if (sourceEl) {
        prepareActionCard(sourceEl);
        sourceEl.classList.remove("reward-redeemed");
        void sourceEl.offsetWidth;
        sourceEl.classList.add("reward-redeemed");
      }
      if (buttonEl) {
        buttonEl.classList.remove("reward-button-spend");
        void buttonEl.offsetWidth;
        buttonEl.classList.add("reward-button-spend");
      }
      animateCoinBalance(previousCoins, state.coins);
      showFundDepositFeedback(sourceEl);
      scheduleRender(840);
      showUndoToast({
        type: "fund_deposit",
        name: fund.name,
        historyId,
        rewardId,
        amount,
        currentCoinsBefore: currentCoins,
        currentCoinsAfter: nextCoins,
        completionStateBeforeMigration,
        completed: completedNow,
        achievementId
      }, {
        icon: completedNow ? "checkmark.circle" : "plus.circle",
        lines: [
          `✓ 已注入 ${formatCoinAmount(amount)} 金币`,
          fund.name,
          `进度：${formatFundCoins(nextCoins)} / ${formatFundCoins(totalCoins)}`
        ],
        undoLabel: "撤回",
        duration: 5000,
        iconTone: completedNow ? "positive" : ""
      });
      if (completedNow && typeof openFundCelebrationDialog === "function") {
        window.setTimeout(() => {
          const liveFund = state.rewards.find(item => item.id === rewardId);
          const achievementExists = (Array.isArray(state.achievements) ? state.achievements : [])
            .some(item => item.id === achievementId);
          if (liveFund && fundCompleted(liveFund) && achievementExists) {
            openFundCelebrationDialog(fund.name);
          }
        }, 520);
      }
    }
    function showFundDepositFeedback(sourceEl = null) {
      const rect = sourceEl ? sourceEl.getBoundingClientRect() : els.rewardCoins.getBoundingClientRect();
      const message = document.createElement("span");
      message.className = "floating-reward-message";
      message.textContent = "已注入";
      message.style.left = `${rect.left + rect.width / 2}px`;
      message.style.top = `${rect.top + 12}px`;
      document.body.appendChild(message);
      message.addEventListener("animationend", () => message.remove(), { once: true });
    }

    function showCoinFeedback(amount, tone = "negative", sourceEl = null, options = {}) {
      const pulseClass = tone === "positive" ? "coin-pulse-positive" : "coin-pulse-negative";
      [els.homeCoins, els.badCoins, els.rewardCoins, els.statCoins].forEach(target => {
        if (!target) return;
        target.classList.remove("coin-pulse-positive", "coin-pulse-negative");
        void target.offsetWidth;
        target.classList.add(pulseClass);
      });

      if (sourceEl && options.flash !== false) {
        const flashClass = tone === "positive" ? "flash-green" : "flash-red";
        sourceEl.classList.remove("flash-green", "flash-red");
        void sourceEl.offsetWidth;
        sourceEl.classList.add(flashClass);
      }

      const rect = sourceEl ? sourceEl.getBoundingClientRect() : els.homeCoins.getBoundingClientRect();
      const delta = document.createElement("span");
      delta.className = `floating-delta ${tone}`;
      delta.textContent = `${tone === "positive" ? "+" : "-"}${formatCoinAmount(amount)}`;
      delta.style.left = `${rect.left + rect.width / 2}px`;
      delta.style.top = `${rect.top + 14}px`;
      document.body.appendChild(delta);
      delta.addEventListener("animationend", () => delta.remove(), { once: true });
    }

    function showTaskRewardToast({ earnedCoins, undoData = null }) {
      if (undoData) {
        showUndoToast(undoData, {
          icon: "checkmark.circle",
          message: `已完成「${undoData.name || "任务"}」 · +${formatCoinAmount(earnedCoins)} 金币`,
          undoLabel: "撤回",
          duration: 5000,
          iconTone: "positive"
        });
        return;
      }

      clearPendingUndo(false);
      clearTimeout(showToast.timer);
      renderTopNotice({ message: `+${formatCoinAmount(earnedCoins)} 金币` });
      showToast.timer = setTimeout(() => hideTopNotice(), 2200);
    }

    function showInfoToast(lines, duration = 2200, icon = "") {
      if (pendingUndo) return;
      clearPendingUndo(false);
      clearTimeout(showToast.timer);
      renderTopNotice({
        message: lines.filter(Boolean).join(" · "),
        tone: icon === "xmark.circle" ? "error" : "neutral"
      });
      showToast.timer = setTimeout(() => hideTopNotice(), duration);
    }

    function clearPendingUndo(hideToast = false) {
      pendingUndo = null;
      if (typeof UndoController !== "undefined") UndoController.clear({ refresh: hideToast });
    }

    function undoFeedbackName(undoData) {
      if (undoData.name) return undoData.name;
      if (undoData.taskId) return state.tasks.find(item => item.id === undoData.taskId)?.name || "";
      if (undoData.habitId) return state.habits.find(item => item.id === undoData.habitId)?.name || "";
      if (undoData.rewardId) return state.rewards.find(item => item.id === undoData.rewardId)?.name || "";
      return "";
    }

    function undoFeedbackPresentation(undoData = {}, options = {}) {
      const amount = formatCoinAmount(Math.abs(parseCoinAmount(undoData.amount)));
      const name = undoFeedbackName(undoData);
      const named = fallback => name ? `「${name}」` : fallback;
      const presentations = {
        priority_item_completed: {message:"今日重点已完成",icon:"checkmark.circle",tone:"positive"},
        task_completed: { message: `已完成${named("任务")} · +${amount} 金币`, icon: "checkmark.circle", tone: "positive" },
        habit_completed: { message: `已完成${named("习惯")} · +${amount} 金币`, icon: "checkmark.circle", tone: "positive" },
        priority_task_reward: { message: `今日重点已完成 · +${amount} 金币`, icon: "checkmark.circle", tone: "positive" },
        task_failed: { message: `${named("任务")}未完成 · -${amount} 金币`, icon: "xmark.circle", tone: "negative" },
        task_auto_failed: { message: `${named("任务")}未完成 · -${amount} 金币`, icon: "xmark.circle", tone: "negative" },
        habit_auto_failed: { message: `习惯未完成 · -${amount} 金币`, icon: "minus.circle", tone: "negative" },
        priority_task_penalty: { message: `今日重点未完成 · -${amount} 金币`, icon: "xmark.circle", tone: "negative" },
        automatic_failures: { message: `未完成事项已结算 · -${amount} 金币`, icon: "minus.circle", tone: "negative" },
        fund_deposit: {
          message: undoData.completed ? `${named("基金")}已完成` : `已注入${named("基金")} · ${amount} 金币`,
          icon: undoData.completed ? "checkmark.circle" : "plus.circle",
          tone: undoData.completed ? "positive" : "neutral"
        },
        reward_redeemed: { message: `已兑换${named("奖励")} · -${amount} 金币`, icon: "minus.circle", tone: "negative" },
        bad_habit: { message: `已记录负向行为 · -${amount} 金币`, icon: "minus.circle", tone: "negative" },
        day_record_delete: { message: "已删除记录 · 已同步统计", icon: "minus.circle", tone: "neutral" }
      };
      if (presentations[undoData.type]) return presentations[undoData.type];

      const fallbackLines = (Array.isArray(options.lines) ? options.lines : [options.message || "操作已完成"])
        .map(line => String(line || "").replace(/^✓\s*/, "").trim())
        .filter(line => line && !line.startsWith("当前金币") && !line.startsWith("用时"));
      return {
        message: fallbackLines.join(" · ") || "操作已完成",
        icon: options.icon || "",
        tone: options.iconTone || "neutral"
      };
    }

    function undoTaskAnchor(undoData = {}) {
      const taskTypes = new Set(["task_failed"]);
      if (!taskTypes.has(undoData.type) || !undoData.taskId) return null;
      const task = state.tasks.find(item => item.id === undoData.taskId);
      return task ? { kind: "task", id: task.id, task: { ...task } } : null;
    }

    function contextualUndoLabel(undoData = {}) {
      if (undoData.type === "habit_task_scheduled" || undoData.type === "memo_task_scheduled") return "已安排";
      if (["workbench_completed", "priority_item_completed", "task_completed", "daily_task_completed", "memo_completed", "habit_completed"].includes(undoData.type)) return "已完成";
      if (undoData.type === "task_failed") return "未完成";
      return "操作已完成";
    }

    function contextualUndoAmount(undoData = {}) {
      const amount = Math.abs(parseCoinAmount(undoData.amount));
      if (!amount) return "";
      const positive = ["priority_item_completed", "task_completed", "daily_task_completed", "habit_completed", "priority_task_reward"].includes(undoData.type);
      return `${positive ? "+" : "-"}${formatCoinAmount(amount)} 金币`;
    }

    function showUndoToast(undoData, options = {}) {
      const {
        icon = "",
        message = "操作已执行",
        lines = null,
        iconTone = ""
      } = options;
      clearPendingUndo(false);
      clearTimeout(showToast.timer);
      pendingUndo = { ...undoData };
      const presentation = undoFeedbackPresentation(undoData, { icon, message, lines, iconTone });
      UndoController.show({
        actionId: `${undoData.type || "action"}:${undoData.taskId || undoData.historyId || Date.now()}`,
        label: contextualUndoLabel(undoData),
        amountLabel: contextualUndoAmount(undoData),
        tone: presentation.tone,
        anchor: undoTaskAnchor(undoData),
        undo: undoLastAction,
        onExpire: () => {
          pendingUndo = null;
        }
      });
    }

    function undoLastAction() {
      if (!pendingUndo) return;
      const undo = pendingUndo;
      clearPendingUndo(true);
      clearTimeout(scheduleRender.timer);
      if(undo.type==='workbench_completed') {
        try {if(!undoWorkbenchCompletion(undo))showToast('无法撤回');}
        catch(error){showUndoToast(undo);showToast(error.message);}return;
      }
      if(undo.type==="priority_item_completed") {undoPriorityItem(undo);return;}

      if (undo.type === "memo_completed") {
        if (!undoMemoCompletion(undo.memoSnapshot)) showUndoToast(undo, { message: "撤回失败，请重试" });
        return;
      }
      if (undo.type === "daily_task_completed") {
        undoDailyTaskCompletion(undo);
        return;
      }

      if (undo.type === "habit_task_scheduled") {
        const task = state.tasks.find(item => item.id === undo.taskId);
        if (!task) {
          showToast("无法撤回");
          return;
        }
        clearNextStepForTask(undo.taskId);
        state.tasks = state.tasks.filter(task => task.id !== undo.taskId);
        unmarkHabitScheduledAsTask(
          task.sourceHabitId || undo.habitId,
          undo.habitScheduleDate || task.sourceHabitScheduledDate || taskDate(task) || undo.date
        );
        saveState();
        render();
        showToast("已撤回", 1500);
        return;
      }

      if (undo.type === "memo_task_scheduled") {
        const task = state.tasks.find(item => item.id === undo.taskId);
        if (!task) {
          showToast("无法撤回");
          return;
        }
        clearNextStepForTask(undo.taskId);
        state.tasks = state.tasks.filter(item => item.id !== undo.taskId);
        if (typeof releaseMemoForTask === "function") releaseMemoForTask(task);
        saveState();
        render();
        showToast("已撤回", 1500);
        return;
      }

      const historyIds = new Set(undo.historyIds || (undo.historyId ? [undo.historyId] : []));
      const hasHistory = Array.from(historyIds).some(id => state.history.some(item => item.id === id));
      if (!hasHistory) {
        showToast("无法撤回");
        return;
      }

      const undoHistoryById = new Map(
        state.history
          .filter(item => historyIds.has(item.id))
          .map(item => [item.id, item])
      );
      const corrections = undo.type === "automatic_failures" && typeof isSprintDeadlineFailure === "function"
        ? [...undoHistoryById.values()].filter(isSprintDeadlineFailure) : [];
      if (corrections.length) {
        const before = JSON.stringify(state);
        try {
          for (const failure of corrections) {
            if (!correctSprintDeadlineFailure(failure)) throw Error("无法核对原结算");
            historyIds.delete(failure.id);
            undoHistoryById.delete(failure.id);
          }
          applyLedgerUndo({
            ...undo,
            taskEntries: (undo.taskEntries || []).filter(entry => historyIds.has(entry.historyId))
          }, historyIds, undoHistoryById);
        } catch (error) {
          state = JSON.parse(before);
          showToast("撤回未完成，请重试");
          return;
        }
        if (!saveTaskAction(before)) return;
        render();
        if (undo.date) refreshCorrectedDayDetail(undo.date);
        if (historyIds.size) showToast("已撤回", 1500);
        return;
      }
      applyLedgerUndo(undo, historyIds, undoHistoryById);
      saveState();
      render();
      if (undo.date) refreshCorrectedDayDetail(undo.date);
      showToast("已撤回", 1500);
    }

    function applyLedgerUndo(undo, historyIds, undoHistoryById) {
      removeCoinHistoryByIds(historyIds);
      if (undo.type === "task_failed" || undo.type === "task_auto_failed" || undo.type === "automatic_failures") {
        const entries = undo.taskEntries || undo.entries || (undo.taskId ? [undo] : []);
        let restoredAmount = 0;
        entries.forEach(entry => {
          if (entry.taskKind === "dailyTask") {
            const task = (state.dailyTasks || []).find(item => item.id === entry.taskId);
            if(task?.sprintWindow && task.localDateKey===dateKey()){
              state.dailyTasks=state.dailyTasks.map(item=>item.id===task.id?{...entry.previousTask,
                ...(Date.parse(entry.sprintDeadline)<=Date.now()?{reversedSprintDeadline:entry.sprintDeadline}:{})}:item);
            } else
            // Reversing a past-day penalty must not charge that obligation again.
            if (task) Object.assign(task, entry.previousTask, { settlementKey: dailyTaskSettlementKey(task),
              settlementHistoryId: null, settlementReversedAt: new Date().toISOString() });
          } else {
            removeDayValue("taskResults", entry.date, entry.taskId);
            restoreTaskState(entry.taskId, entry.previousTask);
            const restoredTask = state.tasks.find(task => task.id === entry.taskId);
            const failure = undoHistoryById.get(entry.historyId);
            if (failure?.reason === "slot_deadline" && restoredTask) {
              restoredTask.reversedFailureDeadline = failure.deadline;
              removeDayValue("taskAutoFailures", entry.date, entry.taskId);
            }
            if (entry.memoSnapshot && typeof restoreMemoSnapshot === "function") {
              restoreMemoSnapshot(entry.memoSnapshot);
            }
          }
          const historyEntry = undoHistoryById.get(entry.historyId);
          const actualAmount = historyEntry
            ? Math.abs(historyCoinDelta(historyEntry))
            : parseCoinAmount(entry.amount);
          restoredAmount = parseCoinAmount(restoredAmount + actualAmount);
        });
        undoCoinEvent({ coinDelta: -restoredAmount, removeHistory: false });
        state.totals.coinsPenalty = Math.max(0, parseCoinAmount((Number(state.totals.coinsPenalty) || 0) - restoredAmount));
      }
      if (undo.type === "habit_auto_failed" || undo.type === "automatic_failures") {
        const entries = undo.habitEntries || undo.entries || [];
        entries.forEach(entry => {
          (entry.taskEntries || []).forEach(taskEntry => {
            removeDayValue("taskResults", taskEntry.date, taskEntry.taskId);
            restoreTaskState(taskEntry.taskId, taskEntry.previousTask);
            const failure = undoHistoryById.get(entry.historyId);
            if (failure?.reason === "slot_deadline") {
              const restoredTask = state.tasks.find(task => task.id === taskEntry.taskId);
              if (restoredTask) restoredTask.reversedFailureDeadline = taskSlotDeadline(restoredTask)?.toISOString();
              removeDayValue("taskAutoFailures", taskEntry.date, taskEntry.taskId);
            }
          });
          if (entry.automatic === false || undoHistoryById.get(entry.historyId)?.reason === "slot_deadline") {
            removeDayValue("habitFailures", entry.date, entry.habitId);
          }
        });
        const restoredAmount = entries.reduce((total, entry) => {
          const historyEntry = undoHistoryById.get(entry.historyId);
          const actualAmount = historyEntry
            ? Math.abs(historyCoinDelta(historyEntry))
            : parseCoinAmount(entry.amount);
          return parseCoinAmount(total + actualAmount);
        }, 0);
        undoCoinEvent({ coinDelta: -restoredAmount, removeHistory: false });
        state.totals.coinsPenalty = Math.max(0, parseCoinAmount((Number(state.totals.coinsPenalty) || 0) - restoredAmount));
      }
      if (undo.type === "priority_task_penalty" || undo.type === "automatic_failures") {
        const entries = undo.priorityEntries || [];
        const restoredAmount = entries.reduce((total, entry) => {
          const historyEntry = undoHistoryById.get(entry.historyId);
          const actualAmount = historyEntry
            ? Math.abs(historyCoinDelta(historyEntry))
            : parseCoinAmount(entry.amount);
          return parseCoinAmount(total + actualAmount);
        }, 0);
        entries.forEach(entry => {
          if(entry.itemId) restorePriorityItem(entry,true);
          else restorePriorityTask(entry.date, entry.previousTask);
        });
        undoCoinEvent({ coinDelta: -restoredAmount, removeHistory: false });
        state.totals.coinsPenalty = Math.max(0, parseCoinAmount((Number(state.totals.coinsPenalty) || 0) - restoredAmount));

      }
      if (undo.type === "task_completed") {
        restoreTaskState(undo.taskId, undo.previousTask);
        restoreTaskProgress(undo.date, undo.taskId, undo.previousProgress);
        if (undo.habitId) restoreHabitProgress(undo.habitDate || undo.date, undo.habitId, undo.previousHabitProgress);
        if (undo.memoSnapshot && typeof restoreMemoSnapshot === "function") {
          restoreMemoSnapshot(undo.memoSnapshot);
        }
        undoCoinEvent({ coinDelta: undo.amount, removeHistory: false });
        state.totals.completedTasks = Math.max(0, (Number(state.totals.completedTasks) || 0) - 1);
        state.totals.taskDurationSeconds = Math.max(0, (Number(state.totals.taskDurationSeconds) || 0) - (Number(undo.durationSeconds) || 0));
        state.totals.earnedTaskCoins = Math.max(0, parseCoinAmount((Number(state.totals.earnedTaskCoins) || 0) - undo.amount));
      }
      if (undo.type === "habit_completed") {
        restoreHabitProgress(undo.date, undo.habitId, undo.previousProgress);
        undoCoinEvent({ coinDelta: undo.amount, removeHistory: false });
      }
      if (undo.type === "priority_task_reward") {
        restorePriorityTask(undo.date, undo.previousTask);
        const historyEntry = undoHistoryById.get(undo.historyId);
        const actualAmount = historyEntry
          ? Math.abs(historyCoinDelta(historyEntry))
          : parseCoinAmount(undo.amount);
        undoCoinEvent({ coinDelta: actualAmount, removeHistory: false });
      }
      if (undo.type === "bad_habit") {
        undoCoinEvent({ coinDelta: -undo.amount, removeHistory: false });
        state.totals.coinsPenalty = Math.max(0, parseCoinAmount((Number(state.totals.coinsPenalty) || 0) - undo.amount));
      }
      if (undo.type === "reward_redeemed") {
        undoCoinEvent({ coinDelta: -undo.amount, removeHistory: false });
        state.totals.coinsSpent = Math.max(0, parseCoinAmount((Number(state.totals.coinsSpent) || 0) - undo.amount));
      }
      if (undo.type === "fund_deposit") {
        undoCoinEvent({ coinDelta: -undo.amount, removeHistory: false });
        state.totals.coinsSpent = Math.max(0, parseCoinAmount((Number(state.totals.coinsSpent) || 0) - undo.amount));
        state.rewards = state.rewards.map(fund => (
          fund.id === undo.rewardId
            ? {
                ...fund,
                currentCoins: fundCurrentCoins({ ...fund, currentCoins: undo.currentCoinsBefore }),
                completedBeforePastCoinHistoryScaleMigration: typeof undo.completionStateBeforeMigration === "boolean"
                  ? undo.completionStateBeforeMigration
                  : undefined,
                completedAt: undo.completed ? null : fund.completedAt || null,
                achievementId: undo.completed ? null : fund.achievementId || null,
                updatedAt: new Date().toISOString()
              }
            : fund
        ));
        if (undo.achievementId) {
          state.achievements = (Array.isArray(state.achievements) ? state.achievements : [])
            .filter(item => item.id !== undo.achievementId);
        }
        if (undo.completed && typeof closeFundCelebrationDialog === "function") {
          closeFundCelebrationDialog();
        }
      }
      if (undo.type === "day_record_delete") {
        undoCoinEvent({ coinDelta: undo.correctionDelta, removeHistory: false });
        insertHistoryEntries(undo.originalEntries || []);
        restoreCorrectionSnapshot(undo.snapshot, (undo.originalEntries || [])[0] || { date: undo.date });
      }

    }
