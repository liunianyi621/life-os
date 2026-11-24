let markerLastSubmit = -Infinity;

function procrastinationEvents(day) {
  return (Array.isArray(state.procrastinationMarkers) ? state.procrastinationMarkers : [])
    .filter(e => e && e.type === "procrastination_marker" && !e.revokedAt && (!day || e.localDateKey === day));
}

function recordProcrastination(now = new Date()) {
  const elapsed = Date.now() - markerLastSubmit;
  if (elapsed >= 0 && elapsed < 2000) return null;
  const previous = state.procrastinationMarkers;
  if (previous !== undefined && !Array.isArray(previous)) return null;
  const event = { id: createId("marker"), type: "procrastination_marker", createdAt: now.toISOString(),
    localDateKey: dateKey(now), localTime: `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}` };
  state.procrastinationMarkers = [...(previous || []), event];
  try { saveState(); }
  catch { state.procrastinationMarkers = previous; return null; }
  markerLastSubmit = Date.now();
  return event;
}

function revokeProcrastination(id) {
  const event = procrastinationEvents().find(e => e.id === id);
  if (!event) return false;
  event.revokedAt = new Date().toISOString();
  try { saveState(); }
  catch { delete event.revokedAt; return false; }
  return true;
}

function procrastinationDays(now = new Date()) {
  const today = dateKey(now);
  return Array.from({length:28}, (_,i) => {
    const day = shiftDateKey(today,i-27);
    return {day,count:procrastinationEvents(day).length};
  });
}
