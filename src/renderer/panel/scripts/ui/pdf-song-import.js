    // ── Lyrics from a PDF ──────────────────────────────────────────────────────────────────────────────
    // Imports ▸ Lyrics from PDF: reads the PDF (pdf.js, loaded only when needed), splits it into songs, and shows a
    // review list. A song the app already has, one the cloud library already has, or one repeated in the PDF is
    // switched off and marked, so only new songs are added. Parsing and duplicate rules: src/shared/pdf-songs.js.
    const pdfImport = { docs: [], rows: [], mode: 'titles', busy: false, token: 0, cloudCache: {}, warning: '' };

    function openPdfSongImport() {
      const input = document.getElementById('import-pdf-file');
      if (!input) return;
      input.value = '';
      input.click();
    }

    function loadPdfJs() {
      if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
      if (loadPdfJs.pending) return loadPdfJs.pending;
      loadPdfJs.pending = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = new URL('../../vendor/pdfjs/pdf.min.js', document.baseURI).href;
        script.onload = () => {
          const lib = window.pdfjsLib;
          if (!lib) { reject(new Error('The PDF reader did not start.')); return; }
          lib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.js', document.baseURI).href;
          resolve(lib);
        };
        script.onerror = () => { loadPdfJs.pending = null; reject(new Error('The PDF reader could not be loaded.')); };
        document.head.appendChild(script);
      });
      return loadPdfJs.pending;
    }

    async function readPdfPages(file) {
      const lib = await loadPdfJs();
      const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
      let doc;
      try { doc = await task.promise; } catch (error) {
        if (error && error.name === 'PasswordException') throw new Error(`${file.name} is password protected.`);
        throw new Error(`${file.name} could not be read as a PDF.`);
      }
      const pages = [];
      try {
        const count = Math.min(doc.numPages, 600);
        for (let n = 1; n <= count; n += 1) {
          const page = await doc.getPage(n);
          const content = await page.getTextContent();
          pages.push(window.SP_PDF_SONGS.extractPageLines(content.items));
          page.cleanup();
        }
      } finally { try { doc.destroy(); } catch (_) {} }
      return pages;
    }

    async function loadPdfSongFiles(fileList) {
      const files = Array.from(fileList || []).filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
      if (!files.length) return;
      if (!window.SP_PDF_SONGS) { showToast('The PDF import is not available.'); return; }
      pdfImport.docs = []; pdfImport.rows = []; pdfImport.warning = ''; pdfImport.cloudCache = {};
      pdfImport.busy = true;
      renderPdfImport(`Reading ${files.length === 1 ? files[0].name : files.length + ' PDFs'}…`);
      openModal('pdfImportModal');
      const unreadable = [];
      for (const file of files) {
        try {
          const pages = await readPdfPages(file);
          const text = pages.map((lines) => lines.map((l) => l.text).join('')).join('');
          if (text.replace(/\s/g, '').length < 12) { unreadable.push(`${file.name} has no text to read (a scanned or picture-only PDF). Text from pictures is not supported.`); continue; }
          const odd = (text.match(/[�-]/g) || []).length;
          if (odd / text.length > 0.2) pdfImport.warning = `Some text in ${file.name} did not come out as readable letters. This happens with older fonts (common for Tamil and Kannada). Check the list below, or copy and paste the lyrics instead.`;
          pdfImport.docs.push({ name: file.name, pages });
        } catch (error) { unreadable.push(error.message || `${file.name} could not be read.`); }
      }
      pdfImport.busy = false;
      if (unreadable.length) pdfImport.warning = [pdfImport.warning, ...unreadable].filter(Boolean).join(' ');
      rebuildPdfImportRows();
    }

    function rebuildPdfImportRows() {
      const token = ++pdfImport.token;
      const parsed = [];
      pdfImport.docs.forEach((doc) => {
        window.SP_PDF_SONGS.splitSongs(doc.pages, { mode: pdfImport.mode, fileName: doc.name }).forEach((song) => parsed.push({ ...song, file: doc.name }));
      });
      pdfImport.rows = parsed.map((song) => ({ ...song, include: true, status: 'new', match: '', cloud: 'unchecked' }));
      classifyPdfImportRows();
      renderPdfImport();
      checkPdfImportCloud(token);
    }

    // Compares every row with the songs in the app and with the rows above it
    function classifyPdfImportRows() {
      const result = window.SP_PDF_SONGS.classify(pdfImport.rows, typeof songs !== 'undefined' ? songs : []);
      pdfImport.rows.forEach((row, i) => {
        const r = result[i];
        const wasLocal = row.status === 'local' || row.status === 'file' || row.status === 'cloud';
        row.status = r.status; row.match = r.match;
        if (r.status !== 'new') row.include = false;
        else if (wasLocal) row.include = true;
        if (r.status === 'new' && row.cloud === 'found') { row.status = 'cloud'; row.match = ''; row.include = false; }
      });
    }

    // Songs the app has not got may be in the cloud library: those are skipped too. Four lookups at a time.
    async function checkPdfImportCloud(token) {
      const cloud = window.SP_SONG_CLOUD;
      const todo = pdfImport.rows.filter((row) => row.status === 'new');
      if (!cloud || !cloud.isEnabled()) { todo.forEach((row) => { row.cloud = 'off'; }); renderPdfImport(); return; }
      todo.forEach((row) => { row.cloud = 'checking'; });
      renderPdfImport();
      let next = 0;
      async function worker() {
        while (next < todo.length) {
          const row = todo[next++];
          if (token !== pdfImport.token) return;
          const id = cloud.docIdFor(row.title);
          try {
            if (!(id in pdfImport.cloudCache)) pdfImport.cloudCache[id] = await cloud.fetchSong(row.title);
            row.cloud = pdfImport.cloudCache[id] ? 'found' : 'none';
          } catch (_) { row.cloud = 'unknown'; }
          if (token !== pdfImport.token) return;
          if (row.cloud === 'found' && row.status === 'new') { row.status = 'cloud'; row.include = false; }
          renderPdfImport();
        }
      }
      await Promise.all([worker(), worker(), worker(), worker()]);
    }

    function setPdfImportMode(mode) {
      pdfImport.mode = mode;
      rebuildPdfImportRows();
    }

    function setPdfImportTitle(index, title) {
      const row = pdfImport.rows[index];
      if (!row) return;
      row.title = title;
      row.cloud = 'unchecked';
      classifyPdfImportRows();
      renderPdfImport();
      checkPdfImportCloud(pdfImport.token);
    }

    function togglePdfImportRow(index, on) {
      const row = pdfImport.rows[index];
      if (!row) return;
      row.include = !!on;
      renderPdfImport();
    }

    function pdfStatusLabel(row) {
      if (row.status === 'local') return { text: `Already in the app${row.match ? ': ' + row.match : ''}`, tone: 'skip' };
      if (row.status === 'cloud') return { text: 'Already in the cloud library', tone: 'skip' };
      if (row.status === 'file') return { text: `Repeated in this PDF${row.match ? ': ' + row.match : ''}`, tone: 'skip' };
      if (row.cloud === 'checking') return { text: 'New · checking the cloud library…', tone: 'wait' };
      if (row.cloud === 'unknown') return { text: 'New · cloud library could not be checked', tone: 'new' };
      return { text: 'New', tone: 'new' };
    }

    function renderPdfImport(message) {
      const body = document.getElementById('pdf-import-body');
      const foot = document.getElementById('pdf-import-summary');
      const add = document.getElementById('pdf-import-add');
      if (!body || !foot || !add) return;
      body.textContent = '';
      const modeSelect = document.getElementById('pdf-import-mode');
      if (modeSelect) modeSelect.value = pdfImport.mode;
      if (modeSelect) modeSelect.disabled = pdfImport.busy || !pdfImport.docs.length;
      const note = document.getElementById('pdf-import-warning');
      if (note) { note.textContent = pdfImport.warning; note.hidden = !pdfImport.warning; }
      if (message || pdfImport.busy) {
        const p = document.createElement('p'); p.className = 'pdf-import-empty'; p.textContent = message || 'Reading…'; body.appendChild(p);
        foot.textContent = ''; add.disabled = true; add.textContent = 'Add songs';
        return;
      }
      if (!pdfImport.rows.length) {
        const p = document.createElement('p'); p.className = 'pdf-import-empty';
        p.textContent = pdfImport.docs.length ? 'No songs were found. Try another way of splitting the PDF above.' : 'Nothing could be read from this PDF.';
        body.appendChild(p);
        foot.textContent = ''; add.disabled = true; add.textContent = 'Add songs';
        return;
      }
      pdfImport.rows.forEach((row, i) => {
        const label = pdfStatusLabel(row);
        const item = document.createElement('div');
        item.className = 'pdf-import-row' + (row.include ? '' : ' is-off');
        const check = document.createElement('input');
        check.type = 'checkbox'; check.checked = row.include; check.setAttribute('aria-label', 'Add ' + row.title);
        check.onchange = () => togglePdfImportRow(i, check.checked);
        const main = document.createElement('div'); main.className = 'pdf-import-main';
        const title = document.createElement('input');
        title.type = 'text'; title.className = 'pdf-import-title'; title.value = row.title; title.spellcheck = false;
        title.onchange = () => setPdfImportTitle(i, title.value.trim() || row.title);
        const preview = document.createElement('div'); preview.className = 'pdf-import-preview';
        const lines = row.content.split('\n').filter((l) => l.trim());
        preview.textContent = lines.slice(0, 2).join(' · ') + `   (${lines.length} lines, page ${row.firstPage}${row.lastPage > row.firstPage ? '–' + row.lastPage : ''})`;
        main.append(title, preview);
        const badge = document.createElement('span'); badge.className = 'pdf-import-badge is-' + label.tone; badge.textContent = label.text;
        item.append(check, main, badge);
        body.appendChild(item);
      });
      const chosen = pdfImport.rows.filter((r) => r.include && r.title.trim());
      const skipped = pdfImport.rows.length - chosen.length;
      foot.textContent = `${pdfImport.rows.length} found · ${chosen.length} to add · ${skipped} skipped`;
      add.disabled = !chosen.length;
      add.textContent = chosen.length === 1 ? 'Add 1 song' : `Add ${chosen.length} songs`;
    }

    function commitPdfImport() {
      const chosen = pdfImport.rows.filter((r) => r.include && r.title.trim());
      if (!chosen.length) return;
      let added = 0;
      chosen.forEach((row) => {
        const title = row.title.trim();
        // The list may have changed while the review was open
        if (songs.some((s) => window.SP_PDF_SONGS.titleKey(s.title) === window.SP_PDF_SONGS.titleKey(title) && row.status === 'new')) return;
        const now = Date.now();
        const newSong = {
          id: createId('song', title),
          title,
          content: row.content,
          text: row.content,
          searchableText: normalizeSearchText(`${title}\n${row.content}`),
          createdAt: now,
          updatedAt: now
        };
        songs.push(newSong);
        idbPut(STORE_SONGS, buildSongRecord(newSong, { isNew: true })).catch(() => {});
        // The app's normal saving sends it to the cloud library as add-only, so a song the library has is kept as it is
        added += 1;
      });
      const skipped = pdfImport.rows.length - added;
      closeModal('pdfImportModal');
      saveState();
      saveToStorageDebounced();
      renderSongs();
      ensureSelectionFallback();
      if (typeof updateFirstRunSetupVisibility === 'function') updateFirstRunSetupVisibility();
      showToast(`Added ${added} ${added === 1 ? 'song' : 'songs'}${skipped ? ` · skipped ${skipped}` : ''}`);
      pdfImport.docs = []; pdfImport.rows = [];
    }
