import { useSyncExternalStore } from "react";

const KEY = "vinpoker.staff.selectedStaffId";

// Other tabs can be working in different clubs. Restore on load only.
function initialSelection(): string | null {
  try { return localStorage.getItem(KEY); }
  catch { return null; }
}

let selected = initialSelection();
const listeners = new Set<() => void>();

export function getSelectedStaffId(): string | null {
  return selected;
}

export function setSelectedStaffId(id: string | null): void {
  if (selected === id) return;
  selected = id;
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    // The active tab still works when storage is unavailable.
  }
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useSelectedStaffId(): string | null {
  return useSyncExternalStore(subscribe, getSelectedStaffId, getSelectedStaffId);
}
