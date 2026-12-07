const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const DEFAULT_WIDTH = 1480;
const DEFAULT_HEIGHT = 940;
const MIN_WIDTH = 960;
const MIN_HEIGHT = 640;

function validBounds(bounds, screen) {
  if (!bounds || typeof bounds !== 'object') return null;
  const width = Number(bounds.width);
  const height = Number(bounds.height);
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < MIN_WIDTH ||
    height < MIN_HEIGHT
  )
    return null;
  const x = Number(bounds.x);
  const y = Number(bounds.y);
  const hasPos = Number.isFinite(x) && Number.isFinite(y);
  if (!hasPos)
    return { width: Math.round(width), height: Math.round(height), maximized: !!bounds.maximized };
  if (screen) {
    const display = screen.getDisplayMatching({
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height),
    });
    const area = display?.workArea;
    if (area) {
      const visibleX = x + width > area.x + 80 && x < area.x + area.width - 80;
      const visibleY = y + height > area.y + 80 && y < area.y + area.height - 80;
      if (!visibleX || !visibleY) {
        return {
          width: Math.min(Math.round(width), area.width),
          height: Math.min(Math.round(height), area.height),
          maximized: !!bounds.maximized,
        };
      }
    }
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
    maximized: !!bounds.maximized,
  };
}

function loadWindowState(userDataDir, screen) {
  const file = path.join(userDataDir, 'window-state.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const parsed = validBounds(raw, screen);
    if (parsed) return parsed;
  } catch {
    /* First run or corrupt file falls back safely to defaults. */
  }
  return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, maximized: false };
}

function attachWindowState(win, userDataDir) {
  const file = path.join(userDataDir, 'window-state.json');
  let timer = null;
  let lastNormalBounds = win.getBounds();

  const capture = () => {
    if (win.isDestroyed()) return null;
    const maximized = win.isMaximized();
    if (!maximized && !win.isMinimized()) lastNormalBounds = win.getBounds();
    return {
      x: lastNormalBounds.x,
      y: lastNormalBounds.y,
      width: Math.max(MIN_WIDTH, lastNormalBounds.width),
      height: Math.max(MIN_HEIGHT, lastNormalBounds.height),
      maximized,
    };
  };

  const persist = () => {
    timer = null;
    const state = capture();
    if (!state) return;
    void fsp
      .mkdir(path.dirname(file), { recursive: true })
      .then(() => fsp.writeFile(file, JSON.stringify(state, null, 2), 'utf8'))
      .catch(() => {});
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(persist, 400);
  };

  win.on('resize', schedule);
  win.on('move', schedule);
  win.on('maximize', schedule);
  win.on('unmaximize', schedule);
  win.on('close', () => {
    if (timer) clearTimeout(timer);
    const state = capture();
    if (!state) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
    } catch {
      /* Ignore write errors on shutdown. */
    }
  });
}

module.exports = { loadWindowState, attachWindowState, validBounds };
