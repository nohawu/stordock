export const defaultLayout = { sidebarWidth: 248, inspectorWidth: 300, sidebarCollapsed: false };
export function readLayout() {
  try {
    const value = JSON.parse(localStorage.getItem('stordock-layout-prefs-v1') || '{}');
    return {
      sidebarWidth: clampWidth(value.sidebarWidth, 180, 420, 248),
      inspectorWidth: clampWidth(value.inspectorWidth, 260, 560, 300),
      sidebarCollapsed: value.sidebarCollapsed === true,
    };
  } catch {
    return defaultLayout;
  }
}
function clampWidth(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
export function fitLayout(
  width: number,
  sidebar: number,
  inspector: number,
  collapsed: boolean,
  details: boolean,
) {
  const available = Math.max(0, width - 420);
  const left =
    collapsed || available < 180
      ? 0
      : Math.min(sidebar, Math.max(180, available - (details && available >= 440 ? 260 : 0)));
  const right = details && available - left >= 260 ? Math.min(inspector, available - left) : 0;
  return { left, right };
}
