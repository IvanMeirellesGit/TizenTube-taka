import { configRead, configWrite } from '../config.js';
import { keywords, DEFAULT_TITLE_KEYWORDS } from '../features/keywordHider.js';
import { showToast } from './ytUI.js';
import resolveCommand from '../resolveCommand.js';
import { t } from 'i18next';

/**
 * keywordEditor.js — edit the title-keyword filter on the TV, without the
 * debug console. Plain DOM overlay (like stopTimer.js) with an on-screen
 * QWERTY keyboard; arrows move, OK selects, Back leaves.
 *
 * Saving always writes the full effective list into hiddenTitleKeywords
 * (replacing the built-in default list, as keywordHider.js documents) and
 * turns enableKeywordHider on. "Restore default list" writes [] which means
 * "use the built-in list" in keywordHider.js.
 */

const KEY_ROWS = [
    ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'],
    ['k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't'],
    ['u', 'v', 'w', 'x', 'y', 'z', '0', '1', '2', '3'],
    ['4', '5', '6', '7', '8', '9', '-', '_', '?', '!'],
    ['SPACE', 'DELETE', 'SAVE', 'CANCEL'],
];

const LEFT = 37, UP = 38, RIGHT = 39, DOWN = 40, ENTER = 13, BACKSPACE = 8;
const BACK_KEYS = [27, 461, 10009];

let root = null;
let state = null;

function add(parent, tag, style, text) {
    const el = document.createElement(tag);
    el.style.cssText = style;
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
}

function palett() {
    return {
        root: 'position:absolute;top:0;left:0;z-index:99997;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;',
        box: 'width:46em;max-height:82vh;padding:2.2em 2.6em;background:#212121;color:#fff;border-radius:1.5em;' +
            'box-shadow:0 24px 60px rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.12);' +
            'font:500 1.15em/1.35 Roboto,Arial,sans-serif;display:flex;flex-direction:column;gap:.7em;',
        title: 'font-size:1.6em;font-weight:700;text-align:center;',
        hint: 'font-size:.95em;color:#aaa;text-align:center;',
        list: 'overflow-y:auto;display:flex;flex-direction:column;gap:.35em;padding:.3em 0;',
        row: 'padding:.55em .9em;border-radius:.8em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;',
        input: 'min-height:2.2em;padding:.5em .8em;border-radius:.7em;background:#111;border:1px solid #444;' +
            'font:600 1.4em/1.3 monospace;white-space:pre-wrap;word-break:break-word;',
        keyRow: 'display:flex;justify-content:center;gap:.35em;margin-top:.35em;',
        key: 'min-width:2.3em;padding:.45em .25em;text-align:center;border-radius:.55em;font:600 1.15em/1.2 monospace;',
    };
}

function buildListStyles(p) {
    const rows = [];
    rows.push({ kind: 'add', label: t('keywordEditor.add') });
    for (const keyword of state.list) rows.push({ kind: 'remove', label: keyword });
    rows.push({ kind: 'restore', label: t('keywordEditor.restore') });
    state.rows = rows;
    if (state.index >= rows.length) state.index = Math.max(0, rows.length - 1);
}

function persistList(list) {
    configWrite('hiddenTitleKeywords', list);
    configWrite('enableKeywordHider', true);
}

function saveCurrentList() {
    persistList(state.list.slice());
    const effective = keywords();
    state.list = effective.slice();
    buildListStyles(palett());
}

function renderList(p) {
    state.mode = 'list';
    clear();
    const box = add(root, 'div', p.box);
    add(box, 'div', p.title, t('keywordEditor.title'));
    add(box, 'div', p.hint, t('keywordEditor.hintList'));
    state.listBox = add(box, 'div', p.list);
    renderListRows(p);
}

function renderListRows(p) {
    if (!state.listBox) return;
    state.listBox.innerHTML = '';
    const rows = state.rows || [];
    rows.forEach((row, i) => {
        const focused = i === state.index;
        const bg = focused ? '#fff' : '#2c2c2c';
        const fg = focused ? '#0f0f0f' : '#fff';
        const prefix = row.kind === 'add' ? '＋ ' : row.kind === 'restore' ? '↺ ' : '• ';
        const el = add(state.listBox, 'div', p.row + `background:${bg};color:${fg};`, prefix + row.label);
        if (row.kind === 'remove') el.title = row.label;
    });
    if (state.listBox.children[state.index] && state.listBox.children[state.index].scrollIntoView) {
        try { state.listBox.children[state.index].scrollIntoView({ block: 'nearest' }); } catch (_) { }
    }
}

function keyLabel(key) {
    if (key === 'SPACE') return t('keywordEditor.space');
    if (key === 'DELETE') return t('keywordEditor.deleteKey');
    if (key === 'SAVE') return t('keywordEditor.save');
    if (key === 'CANCEL') return t('keywordEditor.cancel');
    return key;
}

function renderKeyboard(p) {
    state.mode = 'keyboard';
    clear();
    const box = add(root, 'div', p.box);
    add(box, 'div', p.title, t('keywordEditor.add'));
    state.inputEl = add(box, 'div', p.input, state.input || ' ');
    add(box, 'div', p.hint, t('keywordEditor.hintKeyboard'));
    state.keyEls = [];
    KEY_ROWS.forEach((row, r) => {
        const rowEl = add(box, 'div', p.keyRow);
        row.forEach((key, c) => {
            const el = add(rowEl, 'div', p.key, keyLabel(key));
            state.keyEls.push({ el, r, c, key });
        });
    });
    renderKeyboardFocus(p);
}

function renderKeyboardFocus(p) {
    if (!state.keyEls) return;
    state.keyEls.forEach(({ el, r, c }) => {
        const focused = r === state.row && c === state.col;
        el.style.background = focused ? '#fff' : '#2c2c2c';
        el.style.color = focused ? '#0f0f0f' : '#fff';
    });
    if (state.inputEl) state.inputEl.textContent = state.input ? state.input : ' ';
}

function clear() {
    if (!root) return;
    root.innerHTML = '';
}

function close() {
    detachKeys();
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = null;
    state = null;
    try { resolveCommand({ signalAction: { signal: 'POPUP_BACK' } }); } catch (_) { }
}

function activateListRow(p) {
    const row = state.rows[state.index];
    if (!row) return;
    if (row.kind === 'add') {
        state.input = '';
        state.row = 0;
        state.col = 0;
        renderKeyboard(p);
        return;
    }
    if (row.kind === 'remove') {
        const next = state.list.slice();
        next.splice(state.index - 1, 1);
        persistList(next);
        state.list = keywords().slice();
        state.index = Math.min(state.index, state.list.length + 1);
        buildListStyles(p);
        renderListRows(p);
        return;
    }
    if (row.kind === 'restore') {
        configWrite('hiddenTitleKeywords', []);
        state.list = DEFAULT_TITLE_KEYWORDS.slice();
        state.index = 0;
        buildListStyles(p);
        renderListRows(p);
        showToast(t('keywordEditor.title'), t('keywordEditor.restored'));
    }
}

function activateKey(p) {
    const row = KEY_ROWS[state.row];
    const key = row[state.col];
    if (!key) return;
    if (key === 'SPACE') {
        state.input += ' ';
    } else if (key === 'DELETE') {
        state.input = state.input.slice(0, -1);
    } else if (key === 'CANCEL') {
        state.list = keywords().slice();
        buildListStyles(p);
        renderList(p);
        return;
    } else if (key === 'SAVE') {
        const word = String(state.input || '').trim().toLowerCase();
        if (!word) return;
        const list = state.list.slice();
        if (list.indexOf(word) === -1) list.push(word);
        persistList(list);
        state.list = keywords().slice();
        state.index = 0;
        buildListStyles(p);
        renderList(p);
        return;
    } else {
        state.input += key;
    }
    renderKeyboardFocus(p);
}

function onKeyDown(evt) {
    if (!root || !state) return;
    const code = evt.keyCode;
    evt.preventDefault();
    evt.stopImmediatePropagation();
    const p = palett();
    if (state.mode === 'list') {
        const rows = state.rows || [];
        if (code === UP) {
            state.index = (state.index - 1 + rows.length) % rows.length;
            renderListRows(p);
        } else if (code === DOWN) {
            state.index = (state.index + 1) % rows.length;
            renderListRows(p);
        } else if (code === ENTER) {
            activateListRow(p);
        } else if (BACK_KEYS.indexOf(code) !== -1) {
            close();
        }
        return;
    }
    // keyboard mode
    const rowLen = KEY_ROWS[state.row].length;
    if (code === LEFT) {
        state.col = (state.col - 1 + rowLen) % rowLen;
        renderKeyboardFocus(p);
    } else if (code === RIGHT) {
        state.col = (state.col + 1) % rowLen;
        renderKeyboardFocus(p);
    } else if (code === UP) {
        state.row = Math.max(0, state.row - 1);
        state.col = Math.min(state.col, KEY_ROWS[state.row].length - 1);
        renderKeyboardFocus(p);
    } else if (code === DOWN) {
        state.row = Math.min(KEY_ROWS.length - 1, state.row + 1);
        state.col = Math.min(state.col, KEY_ROWS[state.row].length - 1);
        renderKeyboardFocus(p);
    } else if (code === ENTER) {
        activateKey(p);
    } else if (code === BACKSPACE) {
        state.input = String(state.input || '').slice(0, -1);
        renderKeyboardFocus(p);
    } else if (BACK_KEYS.indexOf(code) !== -1) {
        state.list = keywords().slice();
        buildListStyles(p);
        renderList(p);
    }
}

function onKeyUp(evt) {
    if (!root) return;
    evt.preventDefault();
    evt.stopImmediatePropagation();
}

function detachKeys() {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
}

export function showKeywordEditor() {
    if (root) return;
    const p = palett();
    root = add(document.body, 'div', p.root);
    root.id = 'tt-keyword-editor';
    root.style.width = `${window.innerWidth}px`;
    root.style.height = `${window.innerHeight}px`;
    state = {
        mode: 'list',
        list: keywords().slice(),
        index: 0,
        rows: [],
        input: '',
        row: 0,
        col: 0,
    };
    buildListStyles(p);
    renderList(p);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
}
