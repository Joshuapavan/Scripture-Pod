    // ── Background tab ──────────────────────────────────────────────────────────
    // Silent videos that loop on a screen of their own, for an LED wall behind the stage: one video, or a playlist
    // that fades from one video into the next. The videos stay where they are on disk (the app remembers where) and
    // the wall window plays them through the local server. If the wall's screen is unplugged the window closes and
    // comes back when the screen does.
    const BG_VIDEOS_KEY = 'scripturePod.bgVideos.v1';
    const BG_WALL_KEY = 'scripturePod.bgWall.v1';
    const bgWall = {
      fit: 'cover', fade: 2, screenId: '', playlist: [], last: [], autostart: false,
      // Verses and lyrics over the wall, unless unticked. live: the wall is in use in this run (its screen was chosen,
      // the box ticked or something played), so the window is kept open; the position is a % of the screen
      words: true, live: false,
      // mirror: the chosen screen is a copy of the monitor (else the wall's own look). ledLive: that copy is showing
      mirror: false, ledLive: false,
      // over: a video playing on the LED keeps playing when words go on air, with the monitor's words over it
      over: true,
      // Stop was pressed for the LED screen: projecting does not reopen it in this run
      ledStopped: false,
      // how the words look on the wall, as the monitors have it
      align: 'center', valign: 'center', size: 100, color: '#ffffff', background: '#000000', wordsX: 0, wordsY: 0, slide: { text: '', ref: '' },
      font: '', width: 90,
      // runtime
      desired: null, playingIds: [], playingId: '', playingName: '', url: '', blank: false, dropped: false, urls: {}, missing: {}
    };

    function loadBgVideos() { try { return JSON.parse(localStorage.getItem(BG_VIDEOS_KEY) || '[]'); } catch (e) { return []; } }
    function saveBgVideos(list) { try { localStorage.setItem(BG_VIDEOS_KEY, JSON.stringify(list)); } catch (e) { /* storage unavailable */ } }
    try {
      const saved = JSON.parse(localStorage.getItem(BG_WALL_KEY) || '{}');
      ['fit', 'fade', 'screenId', 'playlist', 'last', 'autostart', 'words', 'wordsX', 'wordsY', 'align', 'valign', 'size', 'color', 'background', 'mirror', 'over', 'font', 'width'].forEach((k) => { if (saved[k] != null) bgWall[k] = saved[k]; });
      // the LED became its own output: a copy of the monitor saved before that is not carried over
      if (saved.v !== 2) bgWall.mirror = false;
    } catch (e) { /* defaults */ }
    function saveBgWallSettings() {
      try {
        localStorage.setItem(BG_WALL_KEY, JSON.stringify({ v: 2, width: bgWall.width, font: bgWall.font, fit: bgWall.fit, fade: bgWall.fade, screenId: bgWall.screenId, playlist: bgWall.playlist, last: bgWall.last, autostart: bgWall.autostart, words: bgWall.words, wordsX: bgWall.wordsX, wordsY: bgWall.wordsY, align: bgWall.align, valign: bgWall.valign, size: bgWall.size, color: bgWall.color, background: bgWall.background, mirror: bgWall.mirror, over: bgWall.over }));
      } catch (e) { /* storage unavailable */ }
    }

    async function bgWallOpen() {
      try { return !!(window.BSPDesktop && await window.BSPDesktop.isWallOpen()); } catch (e) { return false; }
    }

    // ── Lyrics on the wall ──
    // The words of a slide as plain text, from the message the displays get; null when the message carries none
    function wallSlideFrom(msg) {
      if (!msg) return null;
      if (msg.type === 'CLEAR') return { text: '', ref: '' };
      if (msg.type === 'SYNC_STATE') {
        const state = msg.state || {};
        return state.kind === 'clear' ? { text: '', ref: '' } : wallSlideFrom({ ...(state.payload || {}), type: 'UPDATE' });
      }
      const stage = msg.type === 'UPDATE' ? msg.stage : null;
      if (!stage) return null;
      const lines = Array.isArray(stage.lines) ? stage.lines.slice(stage.activeStart, stage.activeEnd + 1) : null;
      return { text: lines && lines.length ? lines.join('\n') : String(stage.current || ''), ref: stage.ref || '' };
    }

    async function pushWallWords() {
      if (!(await bgWallOpen())) return;
      // With the monitor copy chosen the words come only with the monitor's view, never on top of a video
      const slide = !bgWall.mirror && bgWall.words ? bgWall.slide : { text: '', ref: '' };
      window.BSPDesktop.sendToWall({ type: 'WALL_WORDS', text: slide.text, ref: slide.ref, x: bgWall.wordsX, y: bgWall.wordsY, align: bgWall.align, valign: bgWall.valign, size: bgWall.size, color: bgWall.color, background: bgWall.background, font: bgWall.font, width: bgWall.width });
      window.BSPDesktop.sendToWall({ type: 'WALL_OVER', on: !!(bgWall.mirror && bgWall.over && bgWall.desired) });
    }

    function sendWallWords(msg) {
      const slide = wallSlideFrom(msg);
      if (!slide) return;
      bgWall.slide = slide;
      pushWallWords();
    }

    // The wall with lyrics and no video is a black screen with the words on it
    async function openWallForWords() {
      if (await playDefaultVideo()) return;
      await window.BSPDesktop.openWall({ displayId: bgWall.screenId, urls: [], fit: bgWall.fit, fade: bgWall.fade });
      setTimeout(pushWallWords, 800);
    }

    // What the LED shows when no Media item is on it: the video played last, else the playlist
    async function playDefaultVideo() {
      // a copy of the monitor without "video behind the words" has the monitor's background instead
      if (bgWall.mirror && !bgWall.over) return false;
      if (bgWall.desired || (typeof streamMedia !== 'undefined' && streamMedia.wall)) return false;
      const ids = bgWall.last.length ? bgWall.last : bgWall.playlist;
      return ids.length ? startBgWall(ids, { quiet: true }) : false;
    }

    async function setWallWords(on) {
      bgWall.words = !!on;
      bgWall.live = bgWall.words || !!bgWall.desired;
      saveBgWallSettings();
      if (bgWall.words && !(await bgWallOpen())) await openWallForWords();
      else if (!bgWall.words && !bgWall.desired) await window.BSPDesktop.closeWall();
      else await pushWallWords();
      renderBackground();
    }

    function setWallLook(key, value) {
      bgWall[key] = key === 'size' ? Math.max(50, Math.min(200, Number(value) || 100))
        : key === 'width' ? Math.max(30, Math.min(100, Number(value) || 90)) : String(value);
      saveBgWallSettings();
      pushWallWords();
    }

    function setWallWordsPosition(axis, value) {
      bgWall[axis === 'y' ? 'wordsY' : 'wordsX'] = Math.max(-50, Math.min(50, Math.round(Number(value) || 0)));
      saveBgWallSettings();
      pushWallWords();
    }

    // ── LED screen as a copy of the monitor ──
    // One window for the LED screen: it shows either videos or the monitor's own view, and is never reopened to switch
    async function ledOpen() {
      return bgWall.ledLive && await bgWallOpen();
    }

    // A verse or lyric going on air takes the LED screen, in the window already there: the monitor copy (words with
    // their background) or, with the wall's own look, its words in place of media sent to it
    function wallSwitchFor(msg, state) {
      const stage = msg && msg.type === 'UPDATE' ? msg.stage : null;
      if (!stage || !(stage.current || (stage.lines && stage.lines.length)) || !(state.screenId || state.wallOpen) || state.ledStopped) return '';
      // words over the video: it keeps playing and the wall window draws them
      if (state.mirror && state.over && state.video && state.wallOpen) return '';
      if (state.mirror) return state.wallOpen && state.ledLive ? '' : 'copy';
      if (!state.words) return '';
      return state.media || !state.wallOpen ? 'words' : '';
    }

    let wallSwitching = false;
    async function wallShowWordsNow(msg) {
      const B = window.BSPDesktop;
      if (!B || wallSwitching || bgWall.ledStopped) return;
      wallSwitching = true;
      try {
        const media = typeof streamMedia !== 'undefined' && !!streamMedia.wall;
        const action = wallSwitchFor(msg, { screenId: bgWall.screenId, ledStopped: bgWall.ledStopped, mirror: bgWall.mirror, words: bgWall.words, media, over: bgWall.over, video: !!bgWall.desired, wallOpen: await bgWallOpen(), ledLive: bgWall.ledLive });
        if (action && (!bgWall.screenId || ((await B.getDisplays()) || []).some((s) => String(s.id) === String(bgWall.screenId)))) {
          if (action === 'copy') await showLedCopy();
          else {
            bgWall.live = true;
            if (media) { streamMedia.wall = ''; bgWall.playingName = ''; }
            if (await bgWallOpen()) { if (media) await B.sendToWall({ type: 'WALL_STOP' }); await playDefaultVideo(); await pushWallWords(); }
            else await openWallForWords();
          }
        }
      } catch (e) { console.warn('The LED screen could not be switched to the words', e); }
      wallSwitching = false;
    }

    function forgetWallVideo() {
      bgWall.desired = null; bgWall.playingIds = []; bgWall.playingId = ''; bgWall.playingName = ''; bgWall.url = '';
      if (typeof streamMedia !== 'undefined') streamMedia.wall = '';
    }

    async function showLedCopy() {
      // "Screen: automatic" is enough when the window is already open
      if (!bgWall.screenId && !(await bgWallOpen())) return;
      bgWall.ledStopped = false;
      forgetWallVideo();
      bgWall.ledLive = true; bgWall.blank = false; bgWall.dropped = false;
      const B = window.BSPDesktop;
      // with "video behind the words" the background video is what shows, with the words over it
      if (bgWall.over && await playDefaultVideo()) return;
      if (!(await bgWallOpen())) {
        await B.openWall({ displayId: bgWall.screenId, urls: [], fit: bgWall.fit, fade: bgWall.fade });
        setTimeout(() => { if (bgWall.ledLive) B.sendToWall({ type: 'WALL_MONITOR', on: true }); }, 800);
      } else {
        await B.sendToWall({ type: 'WALL_MONITOR', on: true });
        await B.sendToWall({ type: 'BLANK_SCREEN', on: false });
      }
      renderBackground();
    }

    async function hideLedCopy() {
      bgWall.ledLive = false;
      try { await window.BSPDesktop.closeWall(); } catch (e) { /* already closed */ }
      renderBackground();
    }

    async function setWallMirror(on) {
      bgWall.mirror = !!on;
      saveBgWallSettings();
      if (bgWall.mirror) await showLedCopy();
      else {
        // The window stays: only what it shows changes
        bgWall.ledLive = false;
        if (await bgWallOpen()) await window.BSPDesktop.sendToWall({ type: 'WALL_MONITOR', on: false });
        if (bgWall.words && bgWall.screenId) {
          bgWall.live = true;
          if (await bgWallOpen()) await pushWallWords();
          else await openWallForWords();
        }
      }
      renderBackground();
    }

    async function setWallOver(on) {
      bgWall.over = !!on;
      saveBgWallSettings();
      await pushWallWords();
      renderBackground();
    }

    // The LED button beside Monitor: opens or closes the LED output
    async function syncLedButton() {
      const b = document.getElementById('lyrics-output-led-btn');
      if (!b) return;
      const open = await bgWallOpen();
      b.classList.toggle('active', open);
      b.setAttribute('aria-pressed', open ? 'true' : 'false');
    }
    async function toggleLedOutput() {
      if (await bgWallOpen()) { bgWall.ledStopped = true; await stopBgWall(); }
      else {
        const screens = (window.BSPDesktop && await window.BSPDesktop.getDisplays()) || [];
        if (!screens.some((s) => String(s.id) === String(bgWall.screenId))) {
          showToast('Choose the LED screen first');
          openBackgroundWorkspace();
          return;
        }
        bgWall.ledStopped = false; bgWall.live = true;
        if (bgWall.mirror) await showLedCopy();
        else if (!(bgWall.last.length && await startBgWall(bgWall.last, { quiet: true }))) await openWallForWords();
      }
      await syncLedButton();
      renderBackground();
    }
    setInterval(syncLedButton, 1500);

    // A small picture of the LED screen: drag the block (or use the arrow keys) to place the lyrics
    function wallPlacePad(onMove) {
      const pad = document.createElement('div');
      pad.tabIndex = 0;
      pad.setAttribute('role', 'application');
      pad.setAttribute('aria-label', 'Lyrics position on the LED. Drag, or use the arrow keys.');
      pad.style.cssText = 'position:relative;width:320px;max-width:100%;aspect-ratio:16/9;background:#000;border:1px solid #666;border-radius:6px;overflow:hidden;cursor:move;touch-action:none;';
      const block = document.createElement('div');
      block.textContent = 'Lyrics';
      block.style.cssText = 'position:absolute;transform:translate(-50%,-50%);padding:6px 14px;border:1px dashed #fff;border-radius:4px;color:#fff;font-size:12px;white-space:nowrap;pointer-events:none;';
      pad.appendChild(block);
      // where the words sit before they are moved
      const base = () => ({ x: { left: 25, right: 75 }[bgWall.align] || 50, y: { top: 15, bottom: 85 }[bgWall.valign] || 50 });
      const draw = () => { const b = base(); block.style.left = (b.x + bgWall.wordsX) + '%'; block.style.top = (b.y + bgWall.wordsY) + '%'; };
      const move = (x, y) => { setWallWordsPosition('x', x); setWallWordsPosition('y', y); draw(); if (onMove) onMove(); };
      const toPointer = (e) => {
        const r = pad.getBoundingClientRect();
        const b = base();
        move((e.clientX - r.left) / r.width * 100 - b.x, (e.clientY - r.top) / r.height * 100 - b.y);
      };
      pad.onpointerdown = (e) => { pad.setPointerCapture(e.pointerId); pad.focus(); toPointer(e); };
      pad.onpointermove = (e) => { if (pad.hasPointerCapture(e.pointerId)) toPointer(e); };
      pad.onkeydown = (e) => {
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();  // the arrow keys also move slides
        move(bgWall.wordsX + step[0], bgWall.wordsY + step[1]);
      };
      draw();
      pad.draw = draw;
      return pad;
    }

    async function bgVideoUrl(item) {
      if (bgWall.urls[item.id]) return bgWall.urls[item.id];
      // The bridge throws the app's message when the file is gone or is not a video
      try {
        const r = await window.BSPDesktop.registerMediaFile({ path: item.path });
        if (r && r.url) { bgWall.urls[item.id] = r.url; delete bgWall.missing[item.id]; return r.url; }
        bgWall.missing[item.id] = (r && r.error) || 'Missing';
      } catch (e) {
        bgWall.missing[item.id] = (e && e.message) || 'Missing';
      }
      return '';
    }

    async function addBgVideos() {
      if (!window.BSPDesktop || typeof window.BSPDesktop.pickVideoFiles !== 'function') { showToast('Adding videos needs the desktop app'); return; }
      const r = await window.BSPDesktop.pickVideoFiles();
      const list = loadBgVideos();
      let added = 0;
      const picked = [];
      ((r && r.files) || []).forEach((f) => {
        const known = list.find((x) => x.path === f.path);
        if (known) { picked.push(known.id); return; }
        list.push({ id: 'bg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), path: f.path, name: f.name || 'Video' });
        picked.push(list[list.length - 1].id);
        added++;
      });
      saveBgVideos(list);
      if (added) showToast(added === 1 ? 'Video added' : added + ' videos added');
      renderBackground();
      return picked;
    }

    // Pick a video and put it straight on the wall, behind the words
    async function addAndPlayBgVideo() {
      const ids = await addBgVideos();
      if (ids && ids.length) await startBgWall(ids);
    }

    function removeBgVideo(id) {
      const wasPlaying = bgWall.playingIds.includes(id);
      saveBgVideos(loadBgVideos().filter((x) => x.id !== id));
      bgWall.playlist = bgWall.playlist.filter((x) => x !== id);
      bgWall.last = bgWall.last.filter((x) => x !== id);
      delete bgWall.urls[id];
      saveBgWallSettings();
      if (wasPlaying) dropWallVideo();
      renderBackground();
    }

    function toggleBgPlaylist(id) {
      bgWall.playlist = bgWall.playlist.includes(id) ? bgWall.playlist.filter((x) => x !== id) : [...bgWall.playlist, id];
      saveBgWallSettings();
      renderBackground();
    }

    function moveBgPlaylist(id, step) {
      const list = bgWall.playlist.slice();
      const at = list.indexOf(id);
      const to = at + step;
      if (at < 0 || to < 0 || to >= list.length) return;
      [list[at], list[to]] = [list[to], list[at]];
      bgWall.playlist = list;
      saveBgWallSettings();
      renderBackground();
    }

    // Play these videos in order, looping; two or more fade into each other
    async function startBgWall(ids, opts = {}) {
      const items = ids.map((id) => loadBgVideos().find((x) => x.id === id)).filter(Boolean);
      const urls = [];
      const used = [];
      for (const item of items) {
        const url = await bgVideoUrl(item);
        if (url) { urls.push(url); used.push(item); }
      }
      if (!urls.length) { if (!opts.quiet) showToast(items.length ? 'Those videos could not be played' : 'Choose a video first'); renderBackground(); return false; }
      const B = window.BSPDesktop;
      bgWall.ledLive = false;
      bgWall.live = true;
      bgWall.ledStopped = false;
      bgWall.desired = used.map((x) => x.id);
      bgWall.playingIds = bgWall.desired.slice();
      bgWall.playingId = used[0].id;
      bgWall.playingName = used.length > 1 ? `Playlist: ${used.map((x) => x.name).join(' → ')}` : used[0].name;
      bgWall.url = urls[0];
      bgWall.blank = false;
      bgWall.dropped = false;
      bgWall.last = bgWall.desired.slice();
      saveBgWallSettings();
      if (await bgWallOpen()) await B.sendToWall({ type: 'WALL_SRC', urls, fit: bgWall.fit, fade: bgWall.fade });
      else await B.openWall({ displayId: bgWall.screenId, urls, fit: bgWall.fit, fade: bgWall.fade });
      setTimeout(pushWallWords, 800);
      renderBackground();
      return true;
    }

    const playBgVideo = (id) => startBgWall([id]);
    const playBgPlaylist = () => startBgWall(bgWall.playlist);
    const resumeBgWall = () => startBgWall(bgWall.last);

    // Takes the video off the LED but leaves its window open, showing the words or the plain background
    async function dropWallVideo() {
      forgetWallVideo();
      bgWall.blank = false; bgWall.dropped = false;
      if (await bgWallOpen()) {
        bgWall.live = true;
        await window.BSPDesktop.sendToWall({ type: 'WALL_STOP' });
        if (!(await playDefaultVideo())) {
          if (bgWall.mirror) await showLedCopy();
          else await pushWallWords();
        }
      }
      renderBackground();
    }

    async function stopBgWall() {
      bgWall.desired = null; bgWall.playingIds = []; bgWall.playingId = ''; bgWall.playingName = ''; bgWall.url = ''; bgWall.blank = false; bgWall.dropped = false;
      bgWall.stopping = true;
      bgWall.ledLive = false;
      bgWall.live = false;
      try { await window.BSPDesktop.closeWall(); } catch (e) { /* already closed */ }
      bgWall.stopping = false;
      renderBackground();
    }

    async function setBgWallScreen(id) {
      bgWall.screenId = id; saveBgWallSettings();
      const B = window.BSPDesktop;
      // An open window is moved, keeping what it shows
      const open = await bgWallOpen();
      if (open) await B.openWall({ displayId: id, urls: [], fit: bgWall.fit, fade: bgWall.fade });
      if (bgWall.desired) {
        if (!open) await startBgWall(bgWall.desired, { quiet: true });
      } else if (bgWall.mirror) {
        // Choosing the LED screen is enough: the monitor's picture shows on it
        if (id) await showLedCopy();
      } else if (bgWall.words && (id || bgWall.live)) {
        // Choosing the LED screen is enough: verses and lyrics show on it from here on
        bgWall.live = true;
        if (open) await pushWallWords(); else await openWallForWords();
      }
      renderBackground();
    }

    async function setBgWallFit(fit) {
      bgWall.fit = fit === 'contain' ? 'contain' : 'cover'; saveBgWallSettings();
      if (await bgWallOpen()) window.BSPDesktop.sendToWall({ type: 'WALL_FIT', fit: bgWall.fit });
    }

    async function setBgWallFade(sec) {
      bgWall.fade = Number(sec) || 0; saveBgWallSettings();
      // The fade is read when the list starts, so a playing list restarts with the new fade
      if (bgWall.desired && bgWall.desired.length > 1) await startBgWall(bgWall.desired, { quiet: true });
    }

    function setBgWallAutostart(on) { bgWall.autostart = !!on; saveBgWallSettings(); }

    async function toggleBgWallBlank() {
      bgWall.blank = !bgWall.blank;
      if (await bgWallOpen()) window.BSPDesktop.sendToWall({ type: 'BLANK_SCREEN', on: bgWall.blank });
      renderBackground();
    }

    // Watches the wall: when its screen is unplugged the window closes (so the video never lands on the wrong screen)
    // and the same videos start again on that screen when it returns
    async function watchBgWall() {
      const B = window.BSPDesktop;
      // The monitor copy closes with its screen and comes back with it
      if (B && bgWall.ledLive && !bgWall.recovering) {
        bgWall.recovering = true;
        try {
          const present = ((await B.getDisplays()) || []).some((s) => String(s.id) === String(bgWall.screenId));
          const open = await bgWallOpen();
          if (open && !present) { await B.closeWall(); bgWall.dropped = true; showToast('LED screen disconnected. It starts again when the screen is back.'); }
          else if (!open && present) { bgWall.dropped = false; await showLedCopy(); }
          else if (open) await B.sendToWall({ type: 'WALL_MONITOR', on: true });
        } catch (e) { /* the app bridge is not ready */ }
        bgWall.recovering = false;
      }
      if (bgWall.ledLive) return;
      if (!B || (!bgWall.desired && !(bgWall.live && bgWall.words && !bgWall.mirror)) || bgWall.stopping || bgWall.recovering) return;
      bgWall.recovering = true;
      try {
        const screens = (await B.getDisplays()) || [];
        const present = !bgWall.screenId || screens.some((s) => String(s.id) === String(bgWall.screenId));
        const open = await bgWallOpen();
        if (open && !present) {
          await B.closeWall();
          bgWall.dropped = true;
          showToast('Background screen disconnected. It starts again when the screen is back.');
        } else if (!open && present) {
          const wasDropped = bgWall.dropped;
          if (bgWall.desired) await startBgWall(bgWall.desired, { quiet: true });
          else { bgWall.dropped = false; await openWallForWords(); }
          if (wasDropped) showToast('Background screen is back, playing again.');
        } else if (open) await pushWallWords();  // a reopened or slow window gets the words
      } catch (e) { /* the app bridge is not ready */ }
      bgWall.recovering = false;
    }
    setInterval(watchBgWall, 3000);
    // Start by itself when the app opens, if that is switched on
    setTimeout(() => {
      if (!bgWall.autostart || bgWall.desired) return;
      if (bgWall.mirror && bgWall.screenId && !(bgWall.over && bgWall.last.length)) { bgWall.ledLive = true; return; }  // the watch opens it
      if (bgWall.last.length) startBgWall(bgWall.last, { quiet: true });
      else if (bgWall.words && bgWall.screenId) bgWall.live = true;  // the watch opens it when the screen is there
    }, 7000);

    async function renderBackground() {
      const host = document.getElementById('background-view');
      if (!host) return;
      const B = window.BSPDesktop;
      const open = await bgWallOpen();
      const led = await ledOpen();
      let screens = [];
      try { screens = (B && B.getDisplays ? await B.getDisplays() : []) || []; } catch (e) { /* no screens */ }
      const list = loadBgVideos();
      const sig = JSON.stringify([open, led, bgWall.font, bgWall.mirror, bgWall.over, bgWall.playingIds, bgWall.blank, bgWall.fit, bgWall.fade, bgWall.screenId, bgWall.playlist, bgWall.autostart, bgWall.dropped, bgWall.words, screens.map((s) => s.id + s.label), list.map((x) => x.id), Object.keys(bgWall.missing)]);
      if (host.dataset.sig === sig) return;
      // a control in use is left alone; the position picture does not count, its settings change from the lists
      if (host.contains(document.activeElement) && (document.activeElement.tagName === 'SELECT' || ['range', 'color'].includes(document.activeElement.type))) return;
      host.dataset.sig = sig;

      const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
      const btn = (label, title, fn, cls) => { const b = mk('button', 'bg-btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; if (title) b.title = title; b.onclick = fn; return b; };
      host.textContent = '';
      const head = mk('div', 'bg-head');
      head.appendChild(mk('h1', '', 'Wall/LED'));
      head.appendChild(mk('p', '', 'Verses, lyrics and looping videos on a screen of their own, without sound: an LED wall or screen behind the stage. Anything you send to the wall from the Media tab shows here too.'));
      host.appendChild(head);

      // Wall controls
      const wall = mk('div', 'bg-wall');
      const top = mk('div', 'bg-wall-top');
      const on = open || led;
      const state = bgWall.dropped ? 'WAITING FOR SCREEN' : (on ? (bgWall.blank ? 'BLANK' : (led ? 'ON' : 'PLAYING')) : 'STOPPED');
      top.appendChild(mk('span', 'bg-pill' + (on && !bgWall.blank ? ' is-on' : ''), state));
      top.appendChild(mk('strong', '', bgWall.dropped ? 'The LED screen is not connected' : (led ? 'Copy of the monitor' : (bgWall.playingName || 'No video playing'))));
      wall.appendChild(top);
      const controls = mk('div', 'bg-controls');
      const scr = mk('select');
      scr.setAttribute('aria-label', 'Screen for the background');
      scr.appendChild(new Option('Screen: automatic', ''));
      screens.forEach((s, i) => scr.appendChild(new Option(`${s.label || 'Screen ' + (i + 1)} · ${s.width}×${s.height}`, String(s.id))));
      scr.value = bgWall.screenId;
      scr.onchange = () => setBgWallScreen(scr.value);
      controls.appendChild(scr);
      const copying = bgWall.mirror && (led || !open);
      if (copying) {
        // The copy takes the monitor's background, so the video is added to the monitor
        if (bgWall.over) controls.appendChild(btn('Add background video', 'Choose a video to loop on the LED', addAndPlayBgVideo, 'is-primary'));
        else controls.appendChild(btn('Add background video', 'Choose a looping video for the monitor and LED', addMonitorBackgroundVideo, 'is-primary'));
        controls.appendChild(btn('Background settings', 'Colour, image or video behind the words', () => { openModal('settingsModal'); switchSettingsTab('background'); }));
        if (led) {
          controls.appendChild(btn(bgWall.blank ? 'Show' : 'Blank', 'Black out the LED screen', toggleBgWallBlank));
          controls.appendChild(btn('Stop', 'Close the LED screen', () => { bgWall.ledStopped = true; hideLedCopy(); }, 'is-stop'));
        } else if (bgWall.screenId) controls.appendChild(btn('Show the monitor on the LED', '', showLedCopy, 'is-primary'));
      } else controls.appendChild(btn('Add background video', 'Choose a video and play it on the wall', addAndPlayBgVideo, 'is-primary'));
      const fit = mk('select');
      fit.setAttribute('aria-label', 'How the video fills the screen');
      fit.appendChild(new Option('Fill the screen (crop edges)', 'cover'));
      fit.appendChild(new Option('Fit inside (black bars)', 'contain'));
      fit.value = bgWall.fit;
      fit.onchange = () => setBgWallFit(fit.value);
      controls.appendChild(fit);
      if (open) {
        controls.appendChild(btn(bgWall.blank ? 'Show' : 'Blank', 'Black out the wall without stopping the video', toggleBgWallBlank));
        controls.appendChild(btn('Stop', 'Close the background screen', () => { bgWall.ledStopped = true; stopBgWall(); }, 'is-stop'));
      } else if (bgWall.last.length && !bgWall.dropped) {
        controls.appendChild(btn('Play last again', 'Start what played last time', resumeBgWall, 'is-primary'));
      }
      controls.appendChild(btn('Identify screens', 'Show a number on every screen', () => B && B.identifyScreens && B.identifyScreens()));
      wall.appendChild(controls);
      const auto = mk('label', 'bg-auto');
      const autoBox = document.createElement('input');
      autoBox.type = 'checkbox'; autoBox.checked = !!bgWall.autostart;
      autoBox.onchange = () => setBgWallAutostart(autoBox.checked);
      auto.append(autoBox, document.createTextNode(' Start the last video when the app opens'));
      wall.appendChild(auto);
      const copy = mk('label', 'bg-auto');
      const copyBox = document.createElement('input');
      copyBox.type = 'checkbox'; copyBox.checked = bgWall.mirror;
      copyBox.onchange = () => setWallMirror(copyBox.checked);
      copy.append(copyBox, document.createTextNode(' Copy the look of the Monitor instead of the LED\'s own'));
      wall.appendChild(copy);
      if (bgWall.mirror) {
        const over = mk('label', 'bg-auto');
        const overBox = document.createElement('input');
        overBox.type = 'checkbox'; overBox.checked = bgWall.over;
        overBox.onchange = () => setWallOver(overBox.checked);
        over.append(overBox, document.createTextNode(' Keep the LED video playing behind the words (video only when there are none)'));
        wall.appendChild(over);
      }
      if (bgWall.mirror && !bgWall.screenId) wall.appendChild(mk('p', 'bg-note', 'Choose the LED screen above. Words, background, alignment and clock then match the monitor.'));
      const words = mk('label', 'bg-auto');
      const wordsBox = document.createElement('input');
      wordsBox.type = 'checkbox'; wordsBox.checked = bgWall.words;
      wordsBox.onchange = () => setWallWords(wordsBox.checked);
      words.append(wordsBox, document.createTextNode(' Show verses and lyrics on the wall'));
      // The wall's own words and look apply only when it is not copying the monitor
      if (!bgWall.mirror) wall.appendChild(words);
      if (!bgWall.mirror && bgWall.words) {
        const look = mk('div', 'bg-controls');
        const field = (label, input) => { const row = mk('label', 'bg-auto', label + ' '); row.appendChild(input); look.appendChild(row); };
        const choice = (key, options) => {
          const s = mk('select');
          options.forEach(([v, l]) => s.appendChild(new Option(l, v)));
          s.value = String(bgWall[key]);
          s.onchange = () => { setWallLook(key, s.value); const h = document.getElementById('background-view'); h.dataset.sig = ''; s.blur(); renderBackground(); };
          return s;
        };
        const colour = (key) => {
          const i = document.createElement('input');
          i.type = 'color'; i.value = bgWall[key];
          i.oninput = () => setWallLook(key, i.value);
          return i;
        };
        // the picture follows Align and Height
        field('Align', choice('align', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]));
        field('Height', choice('valign', [['top', 'Top'], ['center', 'Middle'], ['bottom', 'Bottom']]));
        const fonts = document.getElementById('font-family');
        field('Font', choice('font', [['', 'System'], ...Array.from(fonts ? fonts.options : []).map((o) => [o.value, o.textContent.trim()])]));
        field('Text size', choice('size', [['60', '60%'], ['80', '80%'], ['100', '100%'], ['125', '125%'], ['150', '150%'], ['200', '200%']]));
        field('Text colour', colour('color'));
        field('Background colour', colour('background'));
        wall.appendChild(look);
        if (!open) wall.appendChild(mk('p', 'bg-note', 'Choose the LED screen above to show verses and lyrics on it.'));
        const place = mk('div', 'bg-controls');
        const ranges = {};
        const pad = wallPlacePad(() => { ranges.x.value = String(bgWall.wordsX); ranges.y.value = String(bgWall.wordsY); });
        [['x', 'Left / right (X)', bgWall.wordsX], ['y', 'Up / down (Y)', bgWall.wordsY], ['width', 'Text width', bgWall.width]].forEach(([axis, label, value]) => {
          const row = mk('label', 'bg-auto', label + ' ');
          const range = document.createElement('input');
          range.type = 'range'; range.step = '1';
          range.min = axis === 'width' ? '30' : '-50'; range.max = axis === 'width' ? '100' : '50';
          range.value = String(value);
          range.oninput = () => {
            if (axis === 'width') setWallLook('width', range.value);
            else { setWallWordsPosition(axis, range.value); pad.draw(); }
          };
          ranges[axis] = range;
          row.appendChild(range);
          place.appendChild(row);
        });
        place.appendChild(btn('Reset position', 'Centre the lyrics at the usual width', () => {
          setWallWordsPosition('x', 0); setWallWordsPosition('y', 0); setWallLook('width', 90);
          ranges.x.value = '0'; ranges.y.value = '0'; ranges.width.value = '90'; pad.draw();
        }));
        wall.appendChild(mk('p', 'bg-note', 'Drag the block to move song lyrics on the LED. Bible verses are not moved.'));
        wall.appendChild(pad);
        wall.appendChild(place);
      }
      host.appendChild(wall);

      // Playlist
      const names = Object.fromEntries(list.map((x) => [x.id, x.name]));
      const plist = mk('div', 'bg-wall');
      const ptop = mk('div', 'bg-wall-top');
      ptop.appendChild(mk('strong', '', 'Playlist'));
      ptop.appendChild(mk('span', 'bg-note', bgWall.playlist.length ? `${bgWall.playlist.length} video${bgWall.playlist.length === 1 ? '' : 's'}, played in this order and repeated` : 'Add videos below with "+ Playlist"'));
      plist.appendChild(ptop);
      if (bgWall.playlist.length) {
        const chips = mk('div', 'bg-chips');
        bgWall.playlist.forEach((id, n) => {
          const chip = mk('span', 'bg-chip');
          chip.appendChild(mk('i', '', String(n + 1)));
          chip.appendChild(document.createTextNode(names[id] || 'Missing'));
          const l = btn('◀', 'Earlier', () => moveBgPlaylist(id, -1), 'is-tiny');
          const r = btn('▶', 'Later', () => moveBgPlaylist(id, 1), 'is-tiny');
          const x = btn('×', 'Take it out of the playlist', () => toggleBgPlaylist(id), 'is-tiny');
          chip.append(l, r, x);
          chips.appendChild(chip);
        });
        plist.appendChild(chips);
        const prow = mk('div', 'bg-controls');
        prow.appendChild(btn('Play playlist', 'Play these videos in order', playBgPlaylist, 'is-primary'));
        if (bgWall.playlist.length > 1) {
          const fade = mk('select');
          fade.setAttribute('aria-label', 'Fade between videos');
          [['0', 'Cut (no fade)'], ['1', 'Fade 1 second'], ['2', 'Fade 2 seconds'], ['3', 'Fade 3 seconds'], ['5', 'Fade 5 seconds']].forEach(([v, l]) => fade.appendChild(new Option(l, v)));
          fade.value = String(bgWall.fade);
          fade.onchange = () => setBgWallFade(fade.value);
          prow.appendChild(fade);
        }
        plist.appendChild(prow);
      }
      host.appendChild(plist);

      // Library
      const libHead = mk('div', 'bg-lib-head');
      libHead.appendChild(mk('h2', '', 'Videos'));
      libHead.appendChild(btn('Add videos', 'Choose video files from this computer', addBgVideos, 'is-primary'));
      host.appendChild(libHead);
      const grid = mk('div', 'bg-grid');
      if (!list.length) grid.appendChild(mk('div', 'bg-empty', 'No videos yet. Add an mp4, mov or webm file; it stays where it is and is not copied.'));
      for (const item of list) {
        const isPlaying = bgWall.playingIds.includes(item.id);
        const card = mk('div', 'bg-card' + (isPlaying ? ' is-playing' : ''));
        const thumb = mk('div', 'bg-thumb');
        const url = await bgVideoUrl(item).catch(() => '');
        if (url) {
          const v = document.createElement('video');
          v.muted = true; v.preload = 'metadata'; v.playsInline = true; v.src = url + '#t=1';
          thumb.appendChild(v);
        } else thumb.appendChild(mk('span', '', bgWall.missing[item.id] || 'Missing'));
        card.appendChild(thumb);
        card.appendChild(mk('div', 'bg-name', item.name));
        const row = mk('div', 'bg-card-actions');
        row.appendChild(btn(isPlaying && bgWall.playingIds.length === 1 ? 'Playing' : 'Play on wall', '', () => playBgVideo(item.id), 'is-primary'));
        row.appendChild(btn(bgWall.playlist.includes(item.id) ? '✓ Playlist' : '+ Playlist', 'Add to or take out of the playlist', () => toggleBgPlaylist(item.id)));
        row.appendChild(btn('Remove', 'Take it off this list (the file is kept)', () => removeBgVideo(item.id)));
        card.appendChild(row);
        grid.appendChild(card);
      }
      host.appendChild(grid);
    }

    function openBackgroundWorkspace() {
      document.body.classList.remove('overlays-workspace-active', 'displays-workspace-active', 'media-workspace-active');
      document.body.classList.add('background-workspace-active');
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-background'));
      if (typeof updateBottomNavSidebarButtons === 'function') updateBottomNavSidebarButtons('background');
      const host = document.getElementById('background-view');
      if (host) host.dataset.sig = '';
      renderBackground();
    }
    setInterval(() => { if (document.body.classList.contains('background-workspace-active')) renderBackground(); }, 2000);
