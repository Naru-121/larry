import { beforeEach, describe, expect, it } from 'vitest';
import {
  pageRequestFor, parseSession, serializeSession, useStore,
} from '../src/lib/store';
import type { AppFile } from '../src/types';

const file = (id: string, path: string, hash = `hash-${id}`, extra: Partial<AppFile> = {}): AppFile => ({
  id, path, name: path.split(/[\\/]/).pop() ?? path, hash, size: 1, page: 1, totalPages: 10,
  zoom: 1, fitWidth: true, darkMode: 1, rotation: 0, viewMode: 'single',
  markdown: null, pageMarkdown: {}, pageLabels: null, ...extra,
});

const st = () => useStore.getState();
const ids = () => st().files.map((f) => f.id);

function open(...files: AppFile[]) {
  files.forEach((f) => st().addFile(f));
}

beforeEach(() => {
  useStore.setState({ files: [], activeId: null, closed: [], pageRequest: null, back: [], forward: [] });
});

describe('moveFile', () => {
  it('reorders the tabs and keeps the active tab', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'), file('c', 'C:/c.pdf'));
    st().setActive('b');
    st().moveFile(0, 2);
    expect(ids()).toEqual(['b', 'c', 'a']);
    expect(st().activeId).toBe('b');
  });

  it('clamps the target and ignores a no-op move', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'));
    st().moveFile(0, 9);
    expect(ids()).toEqual(['b', 'a']);
    st().moveFile(1, 1);
    expect(ids()).toEqual(['b', 'a']);
  });
});

describe('closing several tabs', () => {
  it('close others keeps only the chosen tab, which becomes active', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'), file('c', 'C:/c.pdf'));
    st().setActive('c');
    st().closeOthers('b');
    expect(ids()).toEqual(['b']);
    expect(st().activeId).toBe('b');
    expect(st().closed.map((f) => f.id)).toEqual(['a', 'c']);
  });

  it('close to the right removes only the tabs after the chosen one', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'), file('c', 'C:/c.pdf'), file('d', 'C:/d.pdf'));
    st().setActive('a');
    st().closeToRight('b');
    expect(ids()).toEqual(['a', 'b']);
    expect(st().activeId).toBe('a');
    expect(st().closed.map((f) => f.id)).toEqual(['c', 'd']);
  });

  it('close to the right moves the active tab onto the chosen one when its own tab was removed', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'), file('c', 'C:/c.pdf'));
    st().setActive('c');
    st().closeToRight('b');
    expect(ids()).toEqual(['a', 'b']);
    expect(st().activeId).toBe('b');
  });
});

describe('reopen closed tab', () => {
  it('pops the most recently closed tab first', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'));
    st().closeFile('a');
    st().closeFile('b');
    expect(st().popClosed()?.path).toBe('C:/b.pdf');
    expect(st().popClosed()?.path).toBe('C:/a.pdf');
    expect(st().popClosed()).toBeNull();
  });

  it('keeps the reading place of a closed tab but not its text', () => {
    open(file('a', 'C:/a.pdf', 'h', { markdown: 'text', pageMarkdown: { 1: 'x' }, view: { page: 4, frac: 0.5, x: 0 } }));
    st().closeFile('a');
    const back = st().popClosed();
    expect(back?.view).toEqual({ page: 4, frac: 0.5, x: 0 });
    expect(back?.markdown).toBeNull();
    expect(back?.pageMarkdown).toEqual({});
  });
});

describe('page requests', () => {
  it('stamps the active file id, and only that document acts on it', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'));
    st().setActive('a');
    st().requestPage(5);
    const req = st().pageRequest;
    expect(req?.fileId).toBe('a');
    expect(req?.page).toBe(5);
    expect(pageRequestFor(st(), 'a')?.page).toBe(5);
    expect(pageRequestFor(st(), 'b')).toBeNull();
  });

  it('a tab switch leaves no stale request for the new Viewer to replay', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'));
    st().setActive('a');
    st().requestPage(7);
    st().setActive('b');
    expect(st().pageRequest).toBeNull();
    expect(pageRequestFor(st(), 'b')).toBeNull();
  });

  it('opening a file stamps no request, so its own view decides where it starts', () => {
    open(file('a', 'C:/a.pdf'));
    st().requestPage(3);
    st().addFile(file('b', 'C:/b.pdf'));
    expect(st().activeId).toBe('b');
    expect(st().pageRequest).toBeNull();
  });

  it('a background add keeps the active tab and its request', () => {
    open(file('a', 'C:/a.pdf'));
    st().requestPage(3);
    st().addFile(file('b', 'C:/b.pdf'), { background: true });
    expect(st().activeId).toBe('a');
    expect(pageRequestFor(st(), 'a')?.page).toBe(3);
  });
});

describe('dedupe and ids', () => {
  it('two paths with the same content get different ids and both survive closing one', () => {
    const one = file(crypto.randomUUID(), 'C:/one/paper.pdf', 'same-hash');
    const two = file(crypto.randomUUID(), 'D:/two/paper-copy.pdf', 'same-hash');
    expect(one.id).not.toBe(two.id);
    open(one, two);
    expect(st().files).toHaveLength(2);
    st().closeFile(one.id);
    expect(ids()).toEqual([two.id]);
    expect(st().activeId).toBe(two.id);
  });

  it('opening a path that is already open focuses its tab instead of adding one', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'));
    st().addFile(file('x', 'C:/a.pdf'));
    expect(ids()).toEqual(['a', 'b']);
    expect(st().activeId).toBe('a');
  });
});

describe('sortFiles', () => {
  it('puts the tabs in the given path order, unknown tabs last', () => {
    open(file('a', 'C:/a.pdf'), file('b', 'C:/b.pdf'), file('c', 'C:/c.pdf'), file('n', 'C:/new.pdf'));
    st().sortFiles(['C:/c.pdf', 'C:/a.pdf', 'C:/b.pdf']);
    expect(ids()).toEqual(['c', 'a', 'b', 'n']);
  });
});

describe('session serialisation', () => {
  it('round-trips the tab order, the active tab and each tab\'s place and settings', () => {
    const files = [
      file('a', 'C:/a.pdf', 'h1', { zoom: 1.25, fitWidth: false, darkMode: 2, rotation: 90, viewMode: 'double', view: { page: 4, frac: 0.25, x: 0.1 } }),
      file('b', 'D:/b.pdf'),
    ];
    const parsed = parseSession(serializeSession(files, 'b'));
    expect(parsed.active).toBe(1);
    expect(parsed.tabs).toEqual([
      { path: 'C:/a.pdf', view: { page: 4, frac: 0.25, x: 0.1 }, zoom: 1.25, fitWidth: false, darkMode: 2, rotation: 90, viewMode: 'double' },
      { path: 'D:/b.pdf', zoom: 1, fitWidth: true, darkMode: 1, rotation: 0, viewMode: 'single' },
    ]);
  });

  it('ignores garbage and gives an empty session', () => {
    const empty = { tabs: [], active: 0 };
    for (const raw of ['', 'not json', '{not json', 'null', '[1,2]', '"text"', '{"tabs":"x"}', '{}', null, undefined]) {
      expect(parseSession(raw as string | null | undefined)).toEqual(empty);
    }
  });

  it('drops broken tabs and moves the active index with the survivors', () => {
    const raw = JSON.stringify({
      tabs: [{ path: '' }, 42, { path: 'C:/keep.pdf', zoom: 'big' }, { path: 'C:/last.pdf', rotation: 45, darkMode: 9 }],
      active: 3,
    });
    const parsed = parseSession(raw);
    expect(parsed.tabs.map((t) => t.path)).toEqual(['C:/keep.pdf', 'C:/last.pdf']);
    expect(parsed.active).toBe(1);
    expect(parsed.tabs[0].zoom).toBe(1);
    expect(parsed.tabs[1].rotation).toBe(0);
    expect(parsed.tabs[1].darkMode).toBe(2);
  });

  it('an out-of-range active index falls back to the first tab', () => {
    const parsed = parseSession(JSON.stringify({ tabs: [{ path: 'C:/a.pdf' }], active: 5 }));
    expect(parsed.active).toBe(0);
  });
});
