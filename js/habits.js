    let dailyHabitActivationRequested = false;

    function dailyHabitSystemEnabled() {
      return state.dailyHabitSystem?.version === 1;
    }

    function storedHabitReward(habit) {
      const value = Number(habit?.coins ?? habit?.reward);
      return Number.isFinite(value) && value >= 0 ? parseCoinAmount(value) : currentSettings().economy.habitReward;
    }

    function activateDailyHabitSystem(now = new Date()) {
      if (dailyHabitSystemEnabled()) return false;
      const day = dateKey(now);
      state.dailyHabitSystem = { version: 1, activatedOn: day };
      state.habits.forEach(habit => {
        habit.dailyRewardHistory = [{ effectiveDate: day, coins: storedHabitReward(habit) }];
      });
      // The new commitment period starts today, never by back-charging old templates.
      if (!state.fixedRewardRulesSince) state.fixedRewardRulesSince = day;
      state.settledThroughDate = [state.settledThroughDate || "", shiftDateKey(day, -1)].sort().at(-1);
      return true;
    }

    function habitRewardAmount(habit, day = dateKey(), now = new Date()) {
      if (dailyHabitSystemEnabled()) {
        const revisions = Array.isArray(habit?.dailyRewardHistory) ? habit.dailyRewardHistory : [];
        const revision = revisions.filter(item => item && item.effectiveDate <= day).at(-1);
        return revision ? storedHabitReward(revision) : storedHabitReward(habit);
      }
      const linked = state.tasks.find(task => taskHabitId(task) === habit?.id && taskSettlementDay(task) === day);
      if (linked) return taskRewardAmount(linked);
      return economyRules(new Date(Math.min(now.getTime(), settlementDayEnd(day).getTime()))).habitReward;
    }

    function saveHabit(habitData) {
      if(typeof vacationDay==='function' && vacationDay())return;
      if(editingId && typeof habitAppliesToDay==='function' && !state.habits.some(h=>h.id===editingId&&habitAppliesToDay(h,dateKey()))){showToast('模式已变化，请重新打开习惯');return;}
      const coins = Number(habitData.coins);
      if (!Number.isFinite(coins) || coins < 0 || coins * 10 > Number.MAX_SAFE_INTEGER) {
        showToast("请输入有效的奖励金额"); return;
      }
      habitData = { ...habitData, coins: parseCoinAmount(coins) };
      if (!habitData.name) {
        showToast("请输入习惯名称");
        return;
      }
      runAutomaticChecks({ showToast: false });
      const before = JSON.stringify(state);
      const today = dateKey();
      if (editingId) {
        state.habits = state.habits.map(habit => (
          habit.id === editingId
            ? { ...habit, ...habitData, updatedAt: new Date().toISOString(), dailyRewardHistory: [
                ...(habit.dailyRewardHistory || []).filter(item => item.effectiveDate < today),
                { effectiveDate: today, coins: habitData.coins }
              ] }
            : habit
        ));
        showToast("习惯已更新");
      } else {
        state.habits.push({
          ...(typeof dayMode==='function'?{modeScope:'normal'}:{}),
          id: createId("habit"),
          ...habitData,
          createdDate: today,
          dailyRewardHistory: [{ effectiveDate: today, coins: habitData.coins }],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        showToast("习惯已创建");
      }
      if (!saveTaskAction(before)) return;
      closeSheet();
      render();
    }

    function saveBadHabit(habitData) {
      if (!habitData.name) {
        showToast("请输入习惯名称");
        return;
      }
      if (editingId) {
        state.badHabits = state.badHabits.map(habit => (
          habit.id === editingId
            ? { ...habit, ...habitData, updatedAt: new Date().toISOString() }
            : habit
        ));
        showToast("坏习惯已更新");
      } else {
        state.badHabits.push({
          id: createId("bad"),
          ...habitData,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        showToast("坏习惯已创建");
      }
      saveState();
      closeSheet();
      render();
    }
    function habitCompletedOnDate(habitId, day) {
      return Boolean(state.habitCompletions?.[day]?.[habitId])
        || state.history.some(item => item.habitId === habitId && (item.habitDate || item.date) === day
          && ["habit_completed", "task_completed"].includes(item.type))
        || state.tasks.some(task => taskHabitId(task) === habitId && (task.sourceHabitScheduledDate || taskDate(task)) === day
          && (String(task.status).toLowerCase() === "completed"
            || state.history.some(item => item.taskId === task.id && item.type === "task_completed")));
    }

    function habitCompletedToday(habitId) {
      return habitCompletedOnDate(habitId, dateKey());
    }

    function habitFailedOnDate(habitId, day) {
      return Boolean(state.habitFailures?.[day]?.[habitId])
        || state.history.some(item => item.habitId === habitId && (item.habitDate || item.date) === day
          && ["habit_failed", "task_failed"].includes(item.type))
        || state.tasks.some(task => taskHabitId(task) === habitId && (task.sourceHabitScheduledDate || taskDate(task)) === day
          && (String(task.status).toLowerCase() === "failed"
            || state.history.some(item => item.taskId === task.id && ["task_failed", "task_missed"].includes(item.type))));
    }

    function habitActiveOnDate(habit, day) {
      if(typeof habitAppliesToDay==='function' && !habitAppliesToDay(habit,day))return false;
      const created = new Date(habit.createdAt || "");
      const createdDate = habit.createdDate || (!Number.isNaN(created.getTime()) ? dateKey(created) : "");
      return habit.active !== false && habit.archived !== true && (!createdDate || createdDate <= day)
        && (!habit.deletedDate || day < habit.deletedDate);
    }

    function scheduledHabitDateKey(day = dateKey()) {
      const candidate = String(day || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return dateKey();
      return dateKey(dateFromKey(candidate)) === candidate ? candidate : dateKey();
    }

    function scheduledHabitIdsForDate(day = dateKey()) {
      const ids = state.scheduledHabitIdsByDate?.[scheduledHabitDateKey(day)];
      return new Set(Array.isArray(ids) ? ids.map(id => String(id)).filter(Boolean) : []);
    }

    function habitTimelineEntries(day = dateKey(), hour = null) {
      const entries = Array.isArray(state.habitTimelineSchedulesByDate?.[scheduledHabitDateKey(day)])
        ? state.habitTimelineSchedulesByDate[scheduledHabitDateKey(day)] : [];
      return entries.map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => Number.isInteger(entry?.hour) && (hour === null || entry.hour === hour))
        .sort((a, b) => (Number.isFinite(a.entry.order) ? a.entry.order : a.index)
          - (Number.isFinite(b.entry.order) ? b.entry.order : b.index))
        .map(({ entry }) => entry);
    }

    function saveHabitTimelineChange(day, before) {
      if (!saveTaskAction(before)) return false;
      render();
      return true;
    }

    function scheduleHabitOnTimeline(habitId, day, hour) {
      const habit = state.habits.find(item => item.id === String(habitId));
      const range = state.dayModes?.sprintRanges?.[day];
      if (!habit || day !== dateKey() || dayMode() !== "sprint" || !habitActiveOnDate(habit, day)
        || !sprintRangeValid(range) || !Number.isInteger(hour) || hour < range.startHour || hour >= range.endHour) return false;
      if (habitScheduledAsTaskOnDate(habit.id, day) || habitTimelineEntries(day).some(entry => entry.habitId === habit.id)) return false;
      const before = JSON.stringify(state);
      state.habitTimelineSchedulesByDate ||= {};
      const entries = habitTimelineEntries(day);
      const order = entries.filter(entry => entry.hour === hour).length;
      state.habitTimelineSchedulesByDate[day] = [...entries, {
        id: createId("habit-schedule"), habitId: habit.id, habitName: habit.name, hour, order, completed: false,
        createdAt: new Date().toISOString()
      }];
      return saveHabitTimelineChange(day, before);
    }

    function normalizeHabitTimelineOrder(entries, hours) {
      const nextOrder = new Map();
      return entries.map(entry => {
        if (!hours.has(entry.hour)) return entry;
        const order = nextOrder.get(entry.hour) || 0;
        nextOrder.set(entry.hour, order + 1);
        return { ...entry, order };
      });
    }

    function moveHabitTimelineSchedule(scheduleId, day, hour, targetId = null, after = false) {
      const scheduledDay = scheduledHabitDateKey(day);
      const range = state.dayModes?.sprintRanges?.[scheduledDay];
      if (scheduledDay !== dateKey() || dayMode() !== "sprint" || !sprintRangeValid(range)
        || !Number.isInteger(hour) || hour < range.startHour || hour >= range.endHour) return false;
      const entries = habitTimelineEntries(scheduledDay).slice();
      const sourceIndex = entries.findIndex(entry => entry.id === String(scheduleId));
      if (sourceIndex < 0) return false;
      if (targetId && String(targetId) === String(scheduleId) && entries[sourceIndex].hour === hour) return false;
      const [source] = entries.splice(sourceIndex, 1);
      const targetIndex = targetId ? entries.findIndex(entry => entry.id === String(targetId) && entry.hour === hour) : -1;
      const insertionIndex = targetIndex >= 0 ? targetIndex + (after ? 1 : 0)
        : entries.filter(entry => entry.hour === hour).length;
      const targetEntries = entries.filter(entry => entry.hour === hour);
      const beforeTarget = targetEntries[insertionIndex] || null;
      const absoluteIndex = beforeTarget ? entries.indexOf(beforeTarget) : entries.length;
      const moved = { ...source, hour };
      entries.splice(absoluteIndex, 0, moved);
      const before = JSON.stringify(state);
      state.habitTimelineSchedulesByDate[scheduledDay] = normalizeHabitTimelineOrder(entries, new Set([source.hour, hour]));
      return saveHabitTimelineChange(scheduledDay, before);
    }

    function reorderHabitTimelineSchedule(scheduleId, day, targetId, after = false) {
      const scheduledDay = scheduledHabitDateKey(day);
      if (scheduledDay !== dateKey() || dayMode() !== "sprint") return false;
      const entries = habitTimelineEntries(scheduledDay).slice();
      const source = entries.find(entry => entry.id === String(scheduleId));
      const target = entries.find(entry => entry.id === String(targetId));
      if (!source || !target || source.id === target.id || source.hour !== target.hour) return false;
      const sameHour = entries.filter(entry => entry.hour === source.hour && entry.id !== source.id);
      const targetIndex = sameHour.findIndex(entry => entry.id === target.id);
      sameHour.splice(targetIndex + (after ? 1 : 0), 0, source);
      let cursor = 0;
      const reordered = entries.map(entry => entry.hour === source.hour ? { ...sameHour[cursor++], order: cursor - 1 } : entry);
      const before = JSON.stringify(state);
      state.habitTimelineSchedulesByDate[scheduledDay] = reordered;
      return saveHabitTimelineChange(scheduledDay, before);
    }

    function toggleHabitTimelineSchedule(scheduleId, day = dateKey()) {
      const scheduledDay = scheduledHabitDateKey(day);
      if (scheduledDay !== dateKey()) return false;
      const entry = habitTimelineEntries(scheduledDay).find(item => item.id === String(scheduleId));
      if (!entry) return false;
      const habit = state.habits.find(item => item.id === entry.habitId);
      if (!habit || habitCompletedOnDate(habit.id, scheduledDay) || habitFailedOnDate(habit.id, scheduledDay)) return false;
      completeHabit(habit.id, null, scheduledDay);
      return habitCompletedOnDate(habit.id, scheduledDay);
    }

    function deleteHabitTimelineSchedule(scheduleId, day = dateKey()) {
      const scheduledDay = scheduledHabitDateKey(day);
      if (scheduledDay !== dateKey()) return false;
      const entries = habitTimelineEntries(scheduledDay);
      const removed = entries.find(entry => entry.id === String(scheduleId));
      if (!removed) return false;
      const before = JSON.stringify(state);
      state.habitTimelineSchedulesByDate[scheduledDay] = normalizeHabitTimelineOrder(
        entries.filter(entry => entry.id !== String(scheduleId)), new Set(entries.map(entry => entry.hour))
      );
      if (!state.habitTimelineSchedulesByDate[scheduledDay].length) delete state.habitTimelineSchedulesByDate[scheduledDay];
      return saveHabitTimelineChange(scheduledDay, before);
    }

    function habitScheduledAsTaskOnDate(habitId, day = dateKey()) {
      return scheduledHabitIdsForDate(day).has(String(habitId));
    }

    function markHabitScheduledAsTask(habitId, day = dateKey()) {
      const scheduledDay = scheduledHabitDateKey(day);
      const habitKey = String(habitId || "");
      if (!habitKey || habitScheduledAsTaskOnDate(habitKey, scheduledDay)) return false;
      state.scheduledHabitIdsByDate = state.scheduledHabitIdsByDate && typeof state.scheduledHabitIdsByDate === "object"
        ? state.scheduledHabitIdsByDate
        : {};
      state.scheduledHabitIdsByDate[scheduledDay] = [...scheduledHabitIdsForDate(scheduledDay), habitKey];
      return true;
    }

    function unmarkHabitScheduledAsTask(habitId, day = dateKey()) {
      const scheduledDay = scheduledHabitDateKey(day);
      const habitKey = String(habitId || "");
      const current = scheduledHabitIdsForDate(scheduledDay);
      if (!habitKey || !current.delete(habitKey)) return false;
      if (current.size) state.scheduledHabitIdsByDate[scheduledDay] = [...current];
      else delete state.scheduledHabitIdsByDate[scheduledDay];
      return true;
    }

    function habitsDueToday() {
      return state.habits.filter(habit => habitActiveOnDate(habit, dateKey()));
    }

    function visibleHabitsToday() {
      const today = dateKey();
      const scheduled = new Set(habitTimelineEntries(today).map(entry => entry.habitId));
      if (dailyHabitSystemEnabled()) return habitsDueToday().filter(habit => (
        !habitCompletedOnDate(habit.id, today) && !scheduled.has(habit.id) && !habitScheduledAsTaskOnDate(habit.id, today)
      ));
      return state.habits.filter(habit => (
        habitActiveOnDate(habit, today)
        && !habitCompletedOnDate(habit.id, today)
        && !habitFailedOnDate(habit.id, today)
        && !habitScheduledAsTaskOnDate(habit.id, today)
        && !scheduled.has(habit.id)
      ));
    }
    function deleteHabit(habitId) {
      if(typeof habitAppliesToDay==='function'&&!state.habits.some(h=>h.id===habitId&&habitAppliesToDay(h,dateKey())))return;
      runAutomaticChecks({ showToast: false });
      const before = JSON.stringify(state);
      state.habits = state.habits.map(habit => habit.id === habitId ? { ...habit, deletedDate: dateKey() } : habit);
      if (state.currentFocus?.habitId === habitId) state.currentFocus = null;
      if (!saveTaskAction(before)) return;
      closeSheet();
      render();
      showToast("习惯已移除");
    }

    function reorderHabit(habitId, targetId, after = false) {
      if (habitId === targetId) return false;
      if(typeof habitAppliesToDay==='function' && ![habitId,targetId].every(id=>state.habits.some(h=>h.id===id && habitAppliesToDay(h,dateKey()))))return false;
      const habit = state.habits.find(item => item.id === habitId);
      if (!habit || !state.habits.some(item => item.id === targetId)) return false;
      const before = JSON.stringify(state);
      const ordered = state.habits.filter(item => item.id !== habitId);
      ordered.splice(ordered.findIndex(item => item.id === targetId) + (after ? 1 : 0), 0, habit);
      state.habits = ordered;
      if (!saveTaskAction(before)) return false;
      render();
      return true;
    }

    function moveHabit(habitId, direction) {
      const habits = visibleHabitsToday();
      const index = habits.findIndex(item => item.id === habitId);
      const target = habits[index + direction];
      if (target) reorderHabit(habitId, target.id, direction > 0);
    }

    function deleteBadHabit(habitId) {
      state.badHabits = state.badHabits.filter(habit => habit.id !== habitId);
      saveState();
      closeSheet();
      render();
      showToast("坏习惯已移除");
    }
