/*
 * TODO-231: light/dark theme toggle.
 * AC-1 toggle button, AC-2 data-theme + CSS variables (no colours in JS), AC-3 localStorage.
 * AC-4 (added in chat, resolves the ticket's open question): with nothing stored the
 * theme is dark, and the operating system's colour-scheme setting is ignored.
 */
const fs = require('fs');
const path = require('path');
const { loadApp, APP_PATH, HTML_PATH } = require('./setup/loadApp');

const CSS_PATH = path.join(path.dirname(HTML_PATH), 'style.css');
const STORAGE_KEY = 'ops-theme';

/** Installs a fake window.matchMedia reporting the given system colour scheme. */
function mockSystemTheme(dark) {
  const listeners = [];
  const mql = {
    matches: dark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (type, fn) => { if (type === 'change') listeners.push(fn); },
    removeEventListener: () => {}
  };
  window.matchMedia = jest.fn(() => mql);
  return {
    change(nextDark) {
      mql.matches = nextDark;
      listeners.forEach((fn) => fn({ matches: nextDark }));
    }
  };
}

const html = () => document.documentElement;
const button = () => document.getElementById('theme-toggle');
const theme = () => html().getAttribute('data-theme');

beforeEach(() => {
  window.localStorage.clear();
  html().removeAttribute('data-theme');
  delete window.matchMedia;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('AC-1: toggle button', () => {
  test('there is a #theme-toggle button in the header', async () => {
    await loadApp();
    const el = button();
    expect(el).not.toBeNull();
    expect(el.tagName).toBe('BUTTON');
    expect(el.closest('#app-header')).not.toBeNull();
  });

  test('clicking switches between dark and light', async () => {
    await loadApp();
    expect(theme()).toBe('dark');
    button().click();
    expect(theme()).toBe('light');
    button().click();
    expect(theme()).toBe('dark');
  });

  test('the label names the theme you will get', async () => {
    await loadApp();
    expect(button().textContent.toLowerCase()).toContain('light');
    expect(button().textContent.toLowerCase()).not.toContain('dark');
    button().click();
    expect(button().textContent.toLowerCase()).toContain('dark');
    expect(button().textContent.toLowerCase()).not.toContain('light');
  });
});

describe('AC-4: dark by default, the system setting is ignored', () => {
  test('nothing stored -> dark', async () => {
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('system says light -> still dark', async () => {
    mockSystemTheme(false);
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('system says dark -> dark', async () => {
    mockSystemTheme(true);
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('the system setting is never consulted', async () => {
    mockSystemTheme(false);
    await loadApp();
    expect(window.matchMedia).not.toHaveBeenCalled();
  });

  test('a later system change does not move the theme', async () => {
    const system = mockSystemTheme(true);
    await loadApp();
    system.change(false);
    expect(theme()).toBe('dark');
    button().click(); // user picks light
    system.change(true);
    expect(theme()).toBe('light');
  });
});

describe('AC-3: persistence in localStorage', () => {
  test('clicking stores the chosen theme', async () => {
    await loadApp();
    button().click();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('light');
    button().click();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('dark');
  });

  test('a stored theme is restored on load and beats the default', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'light');
    await loadApp();
    expect(theme()).toBe('light');
    expect(button().textContent.toLowerCase()).toContain('dark');
  });

  test('a refresh keeps the pick', async () => {
    await loadApp();
    button().click(); // light
    html().removeAttribute('data-theme');
    await loadApp(); // second load = refresh
    expect(theme()).toBe('light');
  });

  test('an invalid stored value falls back to dark', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'purple');
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('unreadable storage does not break the page', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('unwritable storage still lets you toggle', async () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    await loadApp();
    button().click();
    expect(theme()).toBe('light');
  });
});

describe('AC-2: colours live in CSS variables, not in JavaScript', () => {
  const css = fs.readFileSync(CSS_PATH, 'utf8');
  const COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

  /** Rule blocks whose selector mentions data-theme, split into light and dark. */
  function themeBlocks() {
    const blocks = { light: [], dark: [] };
    const re = /^([^{}\n]*data-theme[^{}]*)\{([^}]*)\}/gm;
    let m;
    while ((m = re.exec(css)) !== null) {
      blocks[/data-theme="dark"/.test(m[1]) ? 'dark' : 'light'].push(m[2]);
    }
    return { blocks, stripped: css.replace(re, '') };
  }

  const varNames = (bodies) => [...new Set(bodies.join('\n').match(/--[\w-]+(?=\s*:)/g) || [])].sort();

  test('app.js contains no colour literals', () => {
    const source = fs.readFileSync(APP_PATH, 'utf8');
    expect(source).not.toMatch(COLOUR);
  });

  test('style.css defines a light and a dark block under data-theme', () => {
    const { blocks } = themeBlocks();
    expect(blocks.light.length).toBeGreaterThan(0);
    expect(blocks.dark.length).toBeGreaterThan(0);
  });

  test('light and dark define exactly the same variables', () => {
    const { blocks } = themeBlocks();
    const light = varNames(blocks.light);
    expect(light.length).toBeGreaterThan(5);
    expect(varNames(blocks.dark)).toEqual(light);
  });

  test('outside the theme blocks style.css has no colour literals', () => {
    const { stripped } = themeBlocks();
    expect(stripped).not.toMatch(COLOUR);
  });

  test('the chart rules use variables', () => {
    for (const selector of ['.chart-svg .bar', '.chart-svg .bar.warn', '.chart-svg .bar-label', '.chart-svg .bar-value']) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rule = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
      expect(rule).not.toBeNull();
      expect(rule[1]).toMatch(/fill:\s*var\(--/);
    }
  });
});
