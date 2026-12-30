// Presenter view: a second window that shows both tracks of the scroller and
// can drive it. It owns no presentation state — it draws what the scroller
// window publishes and sends commands back. The messages are documented in
// app.js, under "Presenter link".

const PING_MS = 1000;
const LOST_AFTER_MS = 3500;      // no answer for this long: the scroller is gone
const MIN_ROW = 26;              // verse row height range, px
const MAX_ROW = 44;
const MIN_THUMB = 150;           // narrowest useful thumbnail, px
const THUMB_GAP = 8;
const THUMB_CHROME = 24;         // caption plus borders, px
const FORWARDED_KEYS = [' ', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'b', 'B', 'm', 'M', 't', 'T', '.'];

const channel = new BroadcastChannel('scripture-scroller');
const scrollers = new Map();     // id -> when it last answered
let linkedId = null;             // the scroller window we show and drive
let state = null;
let drawnDeck = '';              // what the tiles were built from
let drawnPosition = '';
let projectorWindow = window.opener;
let errorTimer = null;
// Media columns picked with the size slider; 0 means as many as fit best
let chosenColumns = Number(localStorage.getItem('presenter-media-columns')) || 0;

const $ = id => document.getElementById(id);
const sizeSlider = document.querySelector('#tile-size input');
const tracks = {
    scripture: { section: $('scripture'), items: $('scripture').querySelector('.items') },
    media: { section: $('media'), items: $('media').querySelector('.items') }
};

function send(message) {
    if (linkedId) channel.postMessage({ ...message, scroller: linkedId });
}

// Link to the scroller window
// ===========================

channel.addEventListener('message', ({ data }) => {
    if (!data.scroller) return; // another presenter's ping

    if (data.type === 'bye') {
        scrollers.delete(data.scroller);
        checkLink();
        return;
    }

    scrollers.set(data.scroller, Date.now());
    if (!linkedId) linkedId = data.scroller;
    if (data.scroller !== linkedId) return;

    if (data.type === 'state') {
        state = data;
        render();
    } else if (data.type === 'progress') {
        renderProgress(data.progress);
    } else if (data.type === 'error') {
        showError(data.message);
    }
});

function checkLink() {
    for (const [id, seen] of scrollers) {
        if (Date.now() - seen > LOST_AFTER_MS) scrollers.delete(id);
    }
    if (linkedId && !scrollers.has(linkedId)) {
        linkedId = null; // the next scroller to answer takes over
        channel.postMessage({ type: 'ping' });
    }
    renderLink();
}

setInterval(() => {
    channel.postMessage({ type: 'ping' });
    checkLink();
}, PING_MS);

$('link-button').addEventListener('click', () => {
    if (projectorWindow && projectorWindow.closed) projectorWindow = null;
    if (!linkedId) {
        projectorWindow = window.open('/', 'scripture-projector', 'popup,width=1280,height=720');
    } else if (projectorWindow) {
        projectorWindow.focus();
    } else {
        // Browsers only let a page raise windows it has a handle on
        showError('That window was opened separately, so it can’t be raised from here.');
    }
});

// Drawing
// =======

function render() {
    const deck = JSON.stringify([state.passages, state.media]);
    if (deck !== drawnDeck) {
        drawnDeck = deck;
        drawnPosition = '';
        buildTiles();
    }

    $('file-name').textContent = state.file ? state.file.replace(/\.json$/, '') : 'Default passages';
    drawTrack('scripture', state.passageIndex, state.passages.length);
    drawTrack('media', state.mediaIndex, state.media.length);
    renderProgress(state.progress);
    renderLink();

    // Follow along, but only on a move: pings mustn't undo a look ahead
    const position = [state.track, state.passageIndex, state.mediaIndex].join();
    if (position !== drawnPosition) {
        drawnPosition = position;
        followCurrent();
    }
}

function element(className, text = '', tag = 'span') {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
}

function buildTiles() {
    tracks.scripture.items.replaceChildren(...state.passages.map(({ ref, opening }, index) => {
        const tile = makeTile('scripture', index);
        tile.title = `${ref} — ${opening}`;
        tile.append(element('number', index + 1), element('ref', ref), element('opening', opening),
            element('badge', '', 'kbd'), element('progress'));
        return tile;
    }));

    tracks.media.items.replaceChildren(...state.media.map(({ src, alt }, index) => {
        const tile = makeTile('media', index);
        tile.title = alt || '';
        const img = document.createElement('img');
        img.src = `passages/${src}`;
        img.alt = alt || `Slide ${index + 1}`;
        img.draggable = false;
        const caption = element('caption', '', 'div');
        caption.append(element('number', index + 1), element('badge', '', 'kbd'));
        tile.append(img, caption);
        return tile;
    }));

    document.querySelector('main').classList.toggle('no-media', state.media.length === 0);
    fitTracks();
}

function makeTile(track, index) {
    const tile = element('item', '', 'div');
    tile.setAttribute('role', 'button');
    tile.addEventListener('click', () => send({ type: 'goto', track, index }));
    return tile;
}

function drawTrack(track, current, count) {
    const { section, items } = tracks[track];
    section.classList.toggle('on-screen', state.track === track);
    section.querySelector('.count').textContent = count ? `${current + 1}/${count}` : '';
    section.querySelector('.live').textContent = state.black ? 'BLACK' : 'LIVE';

    [...items.children].forEach((tile, index) => {
        const keys = [];
        if (isTarget(state.nextOnSpace, track, index)) keys.push('SPACE');
        if (isTarget(state.nextOnSwitch, track, index)) keys.push('⇧M');
        tile.classList.toggle('current', index === current);
        tile.toggleAttribute('data-next', keys.length > 0);
        tile.querySelector('.badge').textContent = keys.join(' ');
    });
}

function isTarget(target, track, index) {
    return target !== null && target.track === track && target.index === index;
}

function renderProgress(progress) {
    [...tracks.scripture.items.children].forEach((tile, index) => {
        const width = index === state.passageIndex && progress !== null ? progress * 100 : 0;
        tile.querySelector('.progress').style.width = `${width}%`;
    });
}

function renderLink() {
    const linked = linkedId !== null && state !== null;
    const hidden = linked && !state.visible;
    document.body.classList.toggle('disconnected', !linked);
    document.body.classList.toggle('hidden-projector', hidden);
    document.body.classList.toggle('black', linked && state.black);
    $('link-text').textContent = !linked ? 'Projector window not open'
        : hidden ? 'Projector window is covered or minimized' : 'Projector connected';
    $('link-button').textContent = linked ? 'Show' : 'Launch';
    $('black-button').firstChild.textContent = linked && state.black ? 'Fade back up ' : 'Fade to black ';
    $('black-button').setAttribute('aria-pressed', String(linked && state.black));

    if (errorTimer !== null) return;
    $('notice').textContent = !linked ? ''
        : scrollers.size > 1 ? `${scrollers.size} scroller windows are open; only one follows this view. Close the extras.`
        : state.mode !== 'normal' ? 'Being edited in the scroller window; controls are paused.'
        : state.blanked ? 'Verses are dimmed (B)' : '';
}

function showError(message) {
    $('notice').textContent = message;
    clearTimeout(errorTimer);
    errorTimer = setTimeout(() => {
        errorTimer = null;
        renderLink();
    }, 5000);
}

// Size rows and thumbnails so the whole service fits without scrolling, if it can
function fitTracks() {
    if (!state) return;
    const root = document.documentElement.style;

    const rows = tracks.scripture.items;
    const rowHeight = Math.floor((rows.clientHeight - 8) / Math.max(state.passages.length, 1));
    root.setProperty('--row-height', `${Math.min(Math.max(rowHeight, MIN_ROW), MAX_ROW)}px`);

    const width = tracks.media.items.clientWidth - 16;
    const height = tracks.media.items.clientHeight - 8;
    let columns = 2;
    while (true) {
        const next = (width - THUMB_GAP * columns) / (columns + 1);
        const thumb = (width - THUMB_GAP * (columns - 1)) / columns;
        const needed = Math.ceil(state.media.length / columns) * (thumb * 9 / 16 + THUMB_CHROME + THUMB_GAP) - THUMB_GAP;
        if (needed <= height || next < MIN_THUMB) break;
        columns++;
    }

    // The slider counts columns removed from the best fit, so every step
    // visibly enlarges the tiles whatever the window size
    const shown = chosenColumns ? Math.min(chosenColumns, columns) : columns;
    root.setProperty('--columns', shown);
    sizeSlider.max = columns - 1;
    sizeSlider.value = columns - shown;
}

sizeSlider.addEventListener('input', () => {
    const removed = Number(sizeSlider.value);
    chosenColumns = removed ? Number(sizeSlider.max) + 1 - removed : 0;
    localStorage.setItem('presenter-media-columns', chosenColumns);
    fitTracks();
    followCurrent('instant');
});
sizeSlider.addEventListener('change', () => sizeSlider.blur());

function followCurrent(behavior = 'smooth') {
    for (const { items } of Object.values(tracks)) {
        const current = items.querySelector('.current');
        if (!current || items.scrollHeight <= items.clientHeight) continue;
        const offset = current.getBoundingClientRect().top - items.getBoundingClientRect().top + items.scrollTop;
        items.scrollTo({ top: offset - items.clientHeight / 3, behavior });
    }
}

window.addEventListener('resize', () => {
    fitTracks();
    followCurrent();
});

// Controls
// ========

// Clicking must never leave focus on a button, or Space would press it again
// (the size slider is exempt: preventing its mousedown would stop it dragging)
document.addEventListener('mousedown', event => {
    if (event.target !== sizeSlider) event.preventDefault();
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeFileMenu();
    if (event.metaKey || event.ctrlKey || event.altKey || !FORWARDED_KEYS.includes(event.key)) return;
    event.preventDefault();
    send({ type: 'key', phase: 'down', key: event.key, shiftKey: event.shiftKey, repeat: event.repeat });
});

document.addEventListener('keyup', event => {
    if (!FORWARDED_KEYS.includes(event.key)) return;
    event.preventDefault();
    send({ type: 'key', phase: 'up', key: event.key, shiftKey: event.shiftKey, repeat: false });
});

// A held ↓ whose keyup we'd never see must not keep scrolling
window.addEventListener('blur', () => send({ type: 'release' }));
window.addEventListener('pagehide', () => send({ type: 'release' }));

$('black-button').addEventListener('click', () => send({ type: 'black' }));

function closeFileMenu() {
    $('file-list').hidden = true;
    $('file-button').setAttribute('aria-expanded', 'false');
}

$('file-button').addEventListener('click', async () => {
    const list = $('file-list');
    if (!list.hidden) {
        closeFileMenu();
        return;
    }
    list.replaceChildren(element('', linkedId ? 'Loading…' : 'Launch the projector window first.', 'p'));
    list.hidden = false;
    $('file-button').setAttribute('aria-expanded', 'true');
    if (!linkedId) return;

    try {
        const response = await fetch('/api/passages');
        if (!response.ok) throw new Error(`Server returned ${response.status}`);
        const { files } = await response.json();
        // Dated names, so reverse order puts the newest service first
        list.replaceChildren(...files.sort().reverse().map(filename => {
            const button = element(state && filename === state.file ? 'current' : '', filename.replace(/\.json$/, ''), 'button');
            button.addEventListener('click', () => {
                closeFileMenu();
                send({ type: 'load', filename });
            });
            return button;
        }));
    } catch (error) {
        console.error('Error loading file list:', error);
        list.replaceChildren(element('', 'Could not load the list. Is the server running?', 'p'));
    }
});

document.addEventListener('click', event => {
    if (!$('file-menu').contains(event.target)) closeFileMenu();
});

channel.postMessage({ type: 'ping' });
