    function settlementIdentity(kind, entityId, day) {
      return entityId ? `${kind}:${entityId}:${day}` : `${kind}:${day}`;
    }

    function taskFailureSettlementIdentity(taskId, day) {
      return settlementIdentity("task-failure", taskId, day);
    }

    function habitFailureSettlementIdentity(habitId, day) {
      return settlementIdentity("habit-incomplete", habitId, day);
    }

    function priorityFailureSettlementIdentity(day) {
      return settlementIdentity("priority-incomplete", null, day);
    }

    function settlementIdentityFromHistory(item) {
      const day = String(item?.date || "");
      if (!day) return null;
      if (item.taskKind === "dailyTask" && item.taskId && ["task_completed", "task_failed"].includes(item.type)) {
        return settlementIdentity("daily-task", item.taskId, day);
      }
      if ((item.type === "task_failed" || item.type === "task_missed") && item.taskId) {
        return taskFailureSettlementIdentity(item.taskId, day);
      }
      if (item.type === "habit_failed" && item.habitId) {
        return habitFailureSettlementIdentity(item.habitId, day);
      }
      if (item.type === "priority_task_penalty") {
        return priorityFailureSettlementIdentity(day);
      }
      return null;
    }

    function buildSettledEventKeys() {
      const keys = new Set();
      // Existing history remains authoritative when legacy auxiliary maps are incomplete.
      (Array.isArray(state.history) ? state.history : []).forEach(item => {
        const identity = settlementIdentityFromHistory(item);
        if (identity) keys.add(identity);
      });

      Object.entries(state.taskAutoFailures || {}).forEach(([day, failures]) => {
        Object.keys(failures || {}).forEach(taskId => {
          keys.add(taskFailureSettlementIdentity(taskId, day));
        });
      });
      Object.entries(state.taskResults || {}).forEach(([day, results]) => {
        Object.entries(results || {}).forEach(([taskId, result]) => {
          if (result === "failed") keys.add(taskFailureSettlementIdentity(taskId, day));
        });
      });
      Object.entries(state.habitFailures || {}).forEach(([day, failures]) => {
        Object.keys(failures || {}).forEach(habitId => {
          keys.add(habitFailureSettlementIdentity(habitId, day));
        });
      });
      Object.entries(ensurePriorityTasks()).forEach(([day, task]) => {
        if (task?.settledPenalty || task?.status === "failed") {
          keys.add(priorityFailureSettlementIdentity(day));
        }
      });
      return keys;
    }

    function ensureSettlementDayRecord(collection, day) {
      state[collection] = state[collection] && typeof state[collection] === "object" ? state[collection] : {};
      state[collection][day] = state[collection][day] && typeof state[collection][day] === "object" ? state[collection][day] : {};
      return state[collection][day];
    }

    function ensureFixedRewardRules(now = new Date()) {
      if (state.fixedRewardRulesSince) return false;
      // Never back-charge the previous template-only period on upgrade.
      state.fixedRewardRulesSince = dateKey(now);
      state.settledThroughDate = shiftDateKey(state.fixedRewardRulesSince, -1);
      return true;
    }

    function settleHabitFailure(habit, day, settledEventKeys = buildSettledEventKeys(), now = new Date(), automatic = true,
      ruleTime = new Date(Math.min(now.getTime(), settlementDayEnd(day).getTime()))) {
      if(typeof habitAppliesToDay==='function'&&!habitAppliesToDay(habit,day))return null;
      const identity = habitFailureSettlementIdentity(habit.id, day);
      if (habitCompletedOnDate(habit.id, day) || habitFailedOnDate(habit.id, day) || settledEventKeys.has(identity)) return null;
      const rewardAmount = habitRewardAmount(habit, day, now);
      const multiplier = dailyHabitSystemEnabled() ? 10 : penaltyMultiplier(ruleTime);
      const amount = parseCoinAmount(rewardAmount * multiplier);
      const taskEntries = state.tasks.filter(task => !dailyHabitSystemEnabled() && taskHabitId(task) === habit.id
        && taskSettlementDay(task) === day && !taskIsSettled(task))
        .map(task => ({ taskId: task.id, date: day, previousTask: taskPreviousState(task) }));
      const failedAt = now.toISOString();
      const coinEvent = recordCoinEvent({
        type: "habit_failed", amount: -amount, date: day, timestamp: failedAt,
        history: { habitId: habit.id, name: habit.name, coins: amount, rewardAmount,
          penaltyMultiplier: multiplier, penaltyAmount: amount,
          reason: automatic ? "day_end" : "manual", linkedTaskIds: taskEntries.map(entry => entry.taskId) }
      });
      ensureSettlementDayRecord("habitFailures", day)[habit.id] = coinEvent.historyId;
      taskEntries.forEach(entry => {
        const task = state.tasks.find(task => task.id === entry.taskId);
        Object.assign(task, { status: "failed", isRunning: false, timerStartedAt: null, failedAt, updatedAt: failedAt });
        ensureSettlementDayRecord("taskResults", day)[task.id] = "failed";
      });
      state.totals.coinsPenalty = parseCoinAmount((Number(state.totals.coinsPenalty) || 0) + amount);
      settledEventKeys.add(identity);
      return { habitId: habit.id, date: day, amount, historyId: coinEvent.historyId, taskEntries, automatic };
    }

    function settleMissedHabits(day = yesterdayKey(), settledEventKeys = buildSettledEventKeys(), now = new Date()) {
      const entries = [];
      if (!state.fixedRewardRulesSince || day < state.fixedRewardRulesSince) return { count: 0, totalPenalty: 0, entries };
      if (dailyHabitSystemEnabled() && day < state.dailyHabitSystem.activatedOn) return { count: 0, totalPenalty: 0, entries };
      if (!dailyHabitSystemEnabled() && (!currentSettings().settlement.autoFailHabitsDaily || !settingsAt(settlementDayEnd(day)).settlement.autoFailHabitsDaily)) {
        return { count: 0, totalPenalty: 0, entries };
      }
      state.habits.filter(habit => habitActiveOnDate(habit, day)).forEach(habit => {
        // A reversed slot failure leaves this day's obligation available for completion.
        if (!dailyHabitSystemEnabled() && state.tasks.some(task => taskHabitId(task) === habit.id && taskSettlementDay(task) === day
          && !taskIsSettled(task) && taskDeadlineFailureReversed(task))) return;
        const entry = settleHabitFailure(habit, day, settledEventKeys, now);
        if (entry) entries.push(entry);
      });
      return { count: entries.length, totalPenalty: entries.reduce((sum, entry) => sum + entry.amount, 0), entries };
    }

    function settleMissedHabitsThroughDate(lastDay = yesterdayKey(), settledEventKeys = buildSettledEventKeys(), now = new Date()) {
      const entries = [];
      let checkedThroughChanged = false;
      let day = state.settledThroughDate ? shiftDateKey(state.settledThroughDate, 1) : state.fixedRewardRulesSince;
      if (day < state.fixedRewardRulesSince) day = state.fixedRewardRulesSince;
      while (day && day <= lastDay) {
        entries.push(...settleMissedHabits(day, settledEventKeys, now).entries);
        state.settledThroughDate = day;
        checkedThroughChanged = true;
        day = shiftDateKey(day, 1);
      }
      return {
        count: entries.length,
        totalPenalty: entries.reduce((sum, entry) => sum + entry.amount, 0),
        entries,
        checkedThroughChanged
      };
    }

    function taskAutoFailedOnDate(taskId, day, settledEventKeys = null) {
      if (state.taskAutoFailures?.[day]?.[taskId]) return true;
      return Boolean(settledEventKeys?.has(taskFailureSettlementIdentity(taskId, day)));
    }

    function settleTimedTaskTimeouts(now = new Date(), settledEventKeys = buildSettledEventKeys()) {
      const today = dateKey(now);
      const entries = [];
      let totalPenalty = 0;

      state.tasks.forEach(task => {
        const taskDay = taskSettlementDay(task);
        if (!state.fixedRewardRulesSince || !taskDay || taskDay >= today) return;
        if (!taskAutomaticFailureEnabled(task)) return;
        if (taskHabitId(task) && state.habits.some(habit => habit.id === taskHabitId(task))) return; // Share the habit's daily identity while its definition exists.
        if (taskIsSettled(task)) return;
        if (taskAutoFailedOnDate(task.id, taskDay, settledEventKeys)) return;

        const identity = taskFailureSettlementIdentity(task.id, taskDay);
        const rewardAmount = taskRewardAmount(task);
        const ruleTime = taskSlotDeadline(task) || settlementDayEnd(taskDay);
        const amount = getIncompletePenalty(rewardAmount, ruleTime);
        const failedAt = now.toISOString();
        const previousTask = taskPreviousState(task);

        state.tasks = state.tasks.map(item => (
          item.id === task.id
            ? {
                ...item,
                status: "failed",
                isRunning: false,
                timerStartedAt: null,
                failedAt,
                updatedAt: failedAt
              }
            : item
        ));
        state.taskResults[taskDay] = state.taskResults[taskDay] || {};
        state.taskResults[taskDay][task.id] = "failed";
        state.totals.coinsPenalty = parseCoinAmount((Number(state.totals.coinsPenalty) || 0) + amount);
        const coinEvent = recordCoinEvent({
          type: "task_failed",
          amount: -amount,
          date: taskDay,
          timestamp: failedAt,
          history: {
            taskId: task.id,
            name: task.name,
            coins: amount,
            rewardAmount,
            penaltyMultiplier: penaltyMultiplier(ruleTime),
            penaltyAmount: amount,
            reason: "day_end"
          }
        });
        const historyId = coinEvent.historyId;
        const memoSnapshot = typeof releaseMemoForTask === "function" ? releaseMemoForTask(task) : null;
        ensureSettlementDayRecord("taskAutoFailures", taskDay)[task.id] = historyId;
        settledEventKeys.add(identity);
        entries.push({
          historyId,
          taskId: task.id,
          date: taskDay,
          amount,
          rewardAmount,
          penaltyMultiplier: penaltyMultiplier(ruleTime),
          previousTask,
          memoSnapshot
        });
        totalPenalty = parseCoinAmount(totalPenalty + amount);
      });

      return { count: entries.length, totalPenalty, entries };
    }

    function settleMissedPriorityTasks(now = new Date(), settledEventKeys = buildSettledEventKeys()) {
      const today = dateKey(now);
      const tasksByDate = ensurePriorityTasks();
      const entries = [];
      let totalPenalty = 0;

      Object.entries(tasksByDate).forEach(([day, task]) => {
        if(typeof vacationDay==='function'&&vacationDay(day))return;
        if(typeof prioritySourceImported==="function" && prioritySourceImported(day)) return;
        if (!task || day >= today) return;
        if (task.status !== "pending") return;
        if (task.settledPenalty) return;

        const identity = priorityFailureSettlementIdentity(day);
        if (settledEventKeys.has(identity)) return;

        const ruleTime = settlementDayEnd(day);
        const amount = priorityTaskSettlementAmount("failed", ruleTime);
        const failedAt = now.toISOString();
        const previousTask = priorityTaskSnapshot(task);
        const coinEvent = recordCoinEvent({
          type: "priority_task_penalty",
          amount: -amount,
          date: day,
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

        tasksByDate[day] = {
          ...task,
          status: "failed",
          failedAt,
          settledPenalty: true,
          penaltyHistoryId: historyId,
          updatedAt: failedAt
        };
        state.totals.coinsPenalty = parseCoinAmount((Number(state.totals.coinsPenalty) || 0) + amount);
        settledEventKeys.add(identity);
        entries.push({
          historyId,
          date: day,
          amount,
          previousTask
        });
        totalPenalty = parseCoinAmount(totalPenalty + amount);
      });

      return { count: entries.length, totalPenalty, entries };
    }

    function settleDailyTask(task, outcome, now = new Date(), settledKeys = buildSettledEventKeys(), options = {}) {
      if (typeof dailyTaskSettled !== "function" || dailyTaskSettled(task, settledKeys)) return null;
      const day = dateKey(now);
      const sprint=Boolean(task.sprintWindow),deadline=task.sprintWindow?.endsAt;
      if(typeof vacationDay==='function' && vacationDay(task.localDateKey))return null;
      const exemptDeadline=sprint && typeof deadlineExemptByDayMode==='function' && deadlineExemptByDayMode(task.localDateKey,deadline);
      if(outcome==='completed') {
        if(task.localDateKey!==day)return null;
        if(sprint && Date.parse(deadline)<=now.getTime() && task.reversedSprintDeadline!==deadline && !exemptDeadline)return null;
      }
      else if(outcome!=='failed' || (sprint ? !options.manual && (Date.parse(deadline)>now.getTime() || task.reversedSprintDeadline===deadline || exemptDeadline) : task.localDateKey>=day))return null;
      const entry = recordDailyTaskSettlement(task, outcome, now, options);
      settledKeys.add(dailyTaskSettlementKey(task));
      return entry;
    }

    function recordDailyTaskSettlement(task, outcome, now, options = {}) {
      const sprint = Boolean(task.sprintWindow), deadline = task.sprintWindow?.endsAt;
      const previousTask = cloneForUndo(task);
      const amount = outcome === "completed" ? task.reward : task.penalty;
      const key = dailyTaskSettlementKey(task);
      const timestamp = now.toISOString();
      const event = recordCoinEvent({ type: outcome === "completed" ? "task_completed" : "task_failed",
        amount: outcome === "completed" ? amount : -amount, date: task.localDateKey, timestamp,
        history: { taskKind: "dailyTask", taskId: task.id, name: task.name, coins: amount,
          rewardAmount: task.reward, penaltyAmount: task.penalty, penaltyMultiplier: task.ruleVersion===2 ? 4 : 10,
          settlementKey: key, reason: outcome === "failed" ? sprint ? options.manual?'manual':'sprint_deadline' : "day_end" : "completed",
          ...(sprint?{deadline,scheduledStart:task.sprintWindow.startsAt}:{}),
          ...(outcome === "completed" ? { earnedCoins: amount, durationSeconds: 0, durationMinutes: 0 } : {}),
          ...(options.reversedSprintFailure ? { reversedSprintFailure: options.reversedSprintFailure } : {}) } });
      Object.assign(task, { status: outcome, settlementKey: key, settlementHistoryId: event.historyId,
        settledAt: timestamp, updatedAt: timestamp });
      if (outcome === "completed") {
        state.totals.completedTasks = (Number(state.totals.completedTasks) || 0) + 1;
        state.totals.earnedTaskCoins = parseCoinAmount((Number(state.totals.earnedTaskCoins) || 0) + amount);
        if (!options.reversedSprintFailure || task.localDateKey === dateKey(now)) updateStreakForCompletion(task.localDateKey);
      } else state.totals.coinsPenalty = parseCoinAmount((Number(state.totals.coinsPenalty) || 0) + amount);
      return { taskKind: "dailyTask", taskId: task.id, date: task.localDateKey, amount, historyId: event.historyId, previousTask,
        ...(sprint?{sprintDeadline:deadline}:{}) };
    }

    function isSprintDeadlineFailure(entry) {
      return entry?.type === "task_failed" && entry.taskKind === "dailyTask" && entry.reason === "sprint_deadline";
    }

    // Only run inside a rollback-protected write. Keep the original debit in
    // the completion audit, not as an active failure or a second earned event.
    function correctSprintDeadlineFailure(failure, now = new Date()) {
      if (!isSprintDeadlineFailure(failure) || !state.history.includes(failure)) return false;
      const task = state.dailyTasks.find(item => item.id === failure.taskId);
      const key = task && dailyTaskSettlementKey(task);
      const refund = -historyCoinDelta(failure);
      if (!task?.sprintWindow || !dailyTaskValid(task) || task.status !== "failed"
        || task.settlementHistoryId !== failure.id || task.settlementKey !== key
        || failure.date !== task.localDateKey || failure.settlementKey !== key
        || failure.deadline !== task.sprintWindow.endsAt || Date.parse(failure.timestamp) < Date.parse(failure.deadline)
        || !Number.isFinite(Date.parse(failure.timestamp)) || refund < 0
        || state.history.some(entry => entry !== failure && (settlementIdentityFromHistory(entry) === key
          || (entry.type === "day_record_correction" && Array.isArray(entry.correctedHistoryIds)
            && entry.correctedHistoryIds.includes(failure.id))))) return false;
      removeCoinHistoryByIds([failure.id]);
      applyCoinBalanceDelta(refund);
      state.totals.coinsPenalty = Math.max(0, parseCoinAmount((Number(state.totals.coinsPenalty) || 0) - refund));
      recordDailyTaskSettlement(task, "completed", now, {
        reversedSprintFailure: { original: cloneForUndo(failure), refundedCoins: refund }
      });
      return true;
    }

    function runPendingSettlements(options = {}) {
      const now = options.now instanceof Date ? options.now : new Date();
      if (typeof vacationDay === "function" && vacationDay(dateKey(now))) {
        const empty = () => ({ count: 0, totalPenalty: 0, entries: [] });
        return { habitFailures: empty(), taskFailures: empty(), priorityFailures: empty(), changed: false };
      }
      const activated = ensureFixedRewardRules(now);
      const lastHabitDay = options.lastHabitDay || shiftDateKey(dateKey(now), -1);
      const settledEventKeys = buildSettledEventKeys();
      const habitFailures = settleMissedHabitsThroughDate(lastHabitDay, settledEventKeys, now);
      const taskFailures = settleTimedTaskTimeouts(now, settledEventKeys);
      if (typeof dailyTaskValid === "function") (state.dailyTasks || []).forEach(task => {
        const entry = settleDailyTask(task, "failed", now, settledEventKeys);
        if (entry) {
          taskFailures.entries.push(entry); taskFailures.count++;
          taskFailures.totalPenalty = parseCoinAmount(taskFailures.totalPenalty + entry.amount);
        }
      });
      const priorityFailures = settleMissedPriorityTasks(now, settledEventKeys);
      if(typeof settlePriorityPlans==="function") settlePriorityPlans(now,priorityFailures);
      const priorityActivated=typeof activatePriorityPlan==="function" && activatePriorityPlan(now);
      const changed = activated || priorityActivated || habitFailures.count > 0
        || taskFailures.count > 0
        || priorityFailures.count > 0
        || habitFailures.checkedThroughChanged;

      return {
        habitFailures,
        taskFailures,
        priorityFailures,
        changed
      };
    }
