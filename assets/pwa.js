/* Roshan install and offline controls: no audio is requested without consent. */
(() => {
  'use strict';
  const cfg = window.RoshanPwa;
  if (!cfg || !window.isSecureContext || !/^https?:$/.test(location.protocol)) return;
  const root = new URL('../', document.currentScript.src);
  const {shellPrefix, shellCache, audioCache} = cfg.names(root);
  const capable = Boolean(navigator.serviceWorker && window.caches && window.crypto?.subtle);
  const absolute = (path) => new URL(path, root).href;
  const wholeMB = (bytes) => bytes < 1e6 ? Math.ceil(bytes/1000) + ' KB' : (bytes/1e6).toFixed(bytes<10e6?1:0) + ' MB';
  const standaloneMode = matchMedia('(display-mode: standalone)');
  const isStandalone = () => standaloneMode.matches || navigator.standalone === true;

  let promptEvent = null;
  let registration = null;
  let shellReady = false;
  let shellError = false;
  let controls = null;
  let running = null;
  let savedPaths = new Set(), catalogue = null, catalogueLoading = null, catalogueError = false;
  let chosen = null, selectionPath = [];
  const selectionKey = 'roshan-audio-scope:' + root.pathname;
  try {
    const restored = JSON.parse(localStorage.getItem(selectionKey)||'[]');
    if(Array.isArray(restored)&&restored.length<=3&&restored.every(x=>typeof x==='string'&&x.length<80)) selectionPath=restored;
  } catch {}
  let indexPromise = null;
  let status = '';
  let lastProgress = 0;

  // The browser can consume the prompt or signal acceptance before the Android install completes.
  // Only a standalone launch proves this window is running as the app.
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installInstructions = appleMobile
    ? 'Open in Safari, tap Share, then Add to Home Screen. If shown, leave Open as Web App enabled.'
    : 'In Chrome, open ⋮ and choose Install app or Add to Home screen if available. On desktop, also check for an install icon in the address bar.';
  let installMessage = '';
  let installAttempt = 0;
  const paintInstall = () => {
    if (!controls) return;
    const {install: button, installNote: note} = controls;
    const standalone = isStandalone();
    button.hidden = standalone;
    button.textContent = promptEvent ? 'Install Roshan' : 'How to install';
    note.textContent = standalone ? 'Running as the Roshan app.' : installMessage;
    note.hidden = !note.textContent;
  };
  function installAccepted() {
    installMessage = 'Install requested. Check for Roshan on your home screen or in your apps. If it isn’t there, you can try again. ' + installInstructions;
    paintInstall();
  }
  async function install() {
    if (isStandalone()) return;
    const event = promptEvent;
    if (!event) {
      installMessage = installInstructions;
      paintInstall();
      return;
    }
    promptEvent = null;
    const attempt = ++installAttempt;
    installMessage = installInstructions;
    // Keep the help available even if the browser never reports a choice.
    paintInstall();
    try {
      const result = await event.prompt();
      const choice = result?.outcome ? result : await event.userChoice;
      if (attempt !== installAttempt) return;
      if (choice?.outcome === 'accepted') installAccepted();
      else {
        installMessage = 'Install not confirmed. ' + installInstructions;
        paintInstall();
      }
    } catch {
      if (attempt !== installAttempt) return;
      installMessage = 'Install prompt unavailable. ' + installInstructions;
      paintInstall();
    }
  }
  window.addEventListener('beforeinstallprompt', event => {
    if (isStandalone()) return;
    event.preventDefault();
    promptEvent = event;
    paintInstall();
  });
  window.addEventListener('appinstalled', () => {
    // On Android WebAPK, this can mean the user accepted the dialog, not that the app exists yet.
    ++installAttempt;
    promptEvent = null;
    installAccepted();
  });
  standaloneMode.addEventListener?.('change', paintInstall);


  function draw() {
    if (!controls) return;
    paintInstall();
    controls.shell.textContent = !capable ? 'This browser does not support offline storage for Roshan.'
      : shellReady ? 'Study pages ready offline in this browser.'
      : shellError ? 'Could not prepare the offline app. Check storage and retry while online.'
      : 'Preparing the app for offline use. This does not download recordings.';
    controls.retryShell.hidden = !capable || !shellError || shellReady;
    const counts = scopeSummary(chosen);
    const offline = navigator.onLine === false;
    controls.audio.disabled = !shellReady || Boolean(running) || !counts.total || !counts.missing || offline;
    controls.audio.textContent = catalogueError ? 'Audio chooser unavailable'
      : !catalogue ? 'Loading choices…' : !counts.missing ? 'Selected audio ready offline'
      : (counts.saved ? 'Resume download' : 'Download selected audio') + ' (' + wholeMB(counts.bytes) + ')';
    controls.pause.hidden = !running;
    controls.remove.hidden = !savedPaths.size;
    controls.remove.disabled = Boolean(running);
    controls.reload.hidden = !catalogueError;
    for (const field of controls.fields) field.disabled = Boolean(running);
    controls.progress.max = counts.total || cfg.audioCount;
    controls.progress.value = counts.saved;
    controls.number.textContent = counts.total ? counts.saved.toLocaleString() + ' of '
      + counts.total.toLocaleString() + ' saved for ' + chosen.label + '. '
      + (counts.missing ? wholeMB(counts.bytes) + ' remaining.' : 'Ready offline.')
      : 'Choose a set of recordings.';
    controls.allSaved.textContent = savedPaths.size.toLocaleString() + ' of ' +
      cfg.audioCount.toLocaleString() + ' saved on this device.';
    controls.offlineHint.hidden = !offline || !counts.missing;
    controls.status.textContent = status;
  }

  function countPaths(keys) {
    return new Set(keys.map((key) => cfg.relative(root, key.url)).filter((name) => name && cfg.audioPath.test(name)));
  }

  async function refreshAudioCount() {
    if (!capable || running) return;
    try {
      savedPaths = await caches.has(audioCache)
        ? countPaths(await (await caches.open(audioCache)).keys()) : new Set();
    } catch {
      savedPaths = new Set();
    }
    draw();
  }

  function workerStatus(worker) {
    return new Promise((resolve) => {
      const {port1, port2} = new MessageChannel();
      const finish = (data) => {
        clearTimeout(timeout);
        port1.close();
        resolve(data);
      };
      const timeout = setTimeout(() => finish(null), 900);
      port1.onmessage = (event) => finish(event.data);
      try {
        worker.postMessage('roshan-offline-status-v1', [port2]);
      } catch {
        finish(null);
      }
    });
  }

  async function completeShellCache(name) {
    const marker = await caches.match(absolute(cfg.shellMarker), {cacheName: name});
    return Boolean(marker && await marker.text() === cfg.packVersion
      && await caches.match(absolute('Roshan.html'), {cacheName: name}));
  }

  async function checkShell() {
    try {
      const worker = navigator.serviceWorker.controller;
      const current = worker ? await workerStatus(worker) : null;
      shellReady = Boolean(worker && current?.ready && current.pack === cfg.packVersion);
      if (worker && !shellReady) {
        for (const cacheName of (await caches.keys()).filter((name) => name.startsWith(shellPrefix))) {
          if (await completeShellCache(cacheName)) { shellReady = true; break; }
        }
      }
      if (shellReady) shellError = false;
    } catch {
      shellReady = false;
      shellError = true;
    }
    draw();
  }

  async function register() {
    shellError = false;
    draw();
    try {
      registration = await navigator.serviceWorker.register(absolute('sw.js'), {scope: root.pathname, updateViaCache: 'none'});
      const watch = () => {
        const worker = registration.installing || registration.waiting;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'redundant' && !registration.active) {
            shellError = true;
            draw();
          }
          if (worker.state === 'activated') checkShell();
        });
      };
      registration.addEventListener('updatefound', watch);
      watch();
      await checkShell();
      if (registration.active && !shellReady && !(await completeShellCache(shellCache))) {
        // The browser may have evicted the shell but retained its worker registration.
        shellError = true;
        draw();
      }
    } catch {
      shellError = true;
      draw();
    }
  }

  async function retryShell() {
    if (registration?.active && !(await completeShellCache(shellCache))) {
      // This registration is only for the Roshan directory; retain app state and audio.
      await registration.unregister();
    }
    await register();
  }

  async function audioIndex(signal) {
    if (!indexPromise) {
      indexPromise = (async () => {
        const response = await fetch(absolute('pwa-media-index.json'), {
          cache: 'no-cache', redirect: 'error', signal,
        });
        if (response.status !== 200) throw new Error('The recording list could not be downloaded.');
        const list = await response.json();
        if (list.pack !== cfg.packVersion || list.bytes !== cfg.audioBytes
            || !Array.isArray(list.files) || list.files.length !== cfg.audioCount) {
          throw new Error('The recording list does not match this version of Roshan.');
        }
        const paths = new Set();
        let bytes = 0;
        for (const entry of list.files) {
          if (!Array.isArray(entry) || entry.length !== 3) throw new Error('Invalid recording list.');
          const [path, size, sha] = entry;
          if (typeof path !== 'string' || !cfg.audioPath.test(path) || paths.has(path)
              || !Number.isSafeInteger(size) || size < 1 || size > 3 * 1024 * 1024
              || typeof sha !== 'string' || !/^[a-f0-9]{64}$/.test(sha)) {
            throw new Error('Invalid recording list.');
          }
          paths.add(path);
          bytes += size;
        }
        if (bytes !== cfg.audioBytes) throw new Error('Invalid recording list size.');
        return list.files;
      })().catch((error) => {
        indexPromise = null;
        throw error;
      });
    }
    return indexPromise;
  }

  function scopeSummary(scope) {
    let saved=0,bytes=0;
    for (const [path,size] of scope?.entries || []) {
      if (savedPaths.has(path)) saved++; else bytes+=size;
    }
    const total=scope?.entries.length||0;
    return {saved, bytes, total, missing:total-saved};
  }

  async function loadCatalogue() {
    if (!capable || catalogue || catalogueLoading) return;
    catalogueError=false;
    catalogueLoading=(async()=>{
      try {
        const [entries,response]=await Promise.all([audioIndex(),fetch(absolute('pwa-audio-scopes.json'),{redirect:'error'})]);
        if(response.status!==200) throw Error('The recording choices could not be loaded.');
        const doc=await response.json(), ids=new Set();
        function node(raw,depth,parent) {
          if(depth>3||!raw||typeof raw.id!=='string'||ids.has(raw.id)||
            typeof raw.label!=='string'||!raw.label.trim()||raw.label.length>100||
            !Array.isArray(raw.items)||!raw.items.length||!Array.isArray(raw.children)||raw.children.length>50) throw Error('Invalid recording choices.');
          ids.add(raw.id);
          const items=new Set(raw.items);
          if(items.size!==raw.items.length||raw.items.some(i=>!Number.isInteger(i)||!entries[i]||(parent&&!parent.has(i)))) throw Error('Invalid recordings for this selection.');
          return {id:raw.id,label:raw.label,entries:raw.items.map(i=>entries[i]),children:raw.children.map(child=>node(child,depth+1,items))};
        }
        if(doc.version!==1||doc.pack!==cfg.packVersion||!Array.isArray(doc.curricula)||
           doc.curricula.map(c=>c.id).join(',')!=='wlc,chimishe') throw Error('Recording choices do not match this version.');
        catalogue=[{id:'all',label:'All recordings',entries,children:[]},...doc.curricula.map(c=>node(c,1,null))];
        drawChoices();
      } catch (error) {
        catalogueError=true;status='Could not load audio choices. Reconnect and retry.';
      } finally {
        catalogueLoading=null;draw();
      }
    })();
    return catalogueLoading;
  }

  function drawChoices() {
    if (!catalogue || !controls) return;
    let nodes=catalogue, next=[];
    controls.fields.forEach((field, depth) => {
      const label=field.parentElement;
      const current=nodes.find(n=>n.id===selectionPath[depth]);
      const opts=nodes.map(n=>new Option(n.label,n.id));
      if (depth && nodes.length) opts.unshift(new Option(depth===1?'Entire curriculum':'Entire section',''));
      field.replaceChildren(...opts);
      label.hidden=!nodes.length;
      if (depth===0) chosen=current||nodes[0];
      else if (current) chosen=current;
      if (current || depth===0) {next.push(chosen.id);field.value=chosen.id;nodes=chosen.children;}
      else nodes=[];
    });
    selectionPath=next;
    try {localStorage.setItem(selectionKey,JSON.stringify(next));} catch {}
    draw();
  }

  async function saveRecording(cache, [path, size, sha], signal) {
    const url = absolute(path);
    const response = await fetch(url, {cache: 'no-store', redirect: 'error', signal});
    if (response.status !== 200 || response.type === 'opaque') {
      throw new Error('A recording could not be downloaded. Resume when the connection is stable.');
    }
    const data = await response.arrayBuffer();
    if (data.byteLength !== size) throw new Error('A recording was incomplete. Resume to try it again.');
    const digest = await crypto.subtle.digest('SHA-256', data);
    const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (actual !== sha) throw new Error('A recording did not pass verification. Resume to try it again.');
    if (signal.aborted) throw new DOMException('Download paused', 'AbortError');
    await cache.put(url, new Response(data, {headers: {
      'Content-Type': cfg.mime[path.split('.').pop()],
      'Content-Length': String(size),
      'Accept-Ranges': 'bytes',
      'ETag': '"' + sha + '"',
    }}));
  }

  async function locked(action) {
    if (!navigator.locks) return action();
    return navigator.locks.request(audioCache, {ifAvailable: true}, async (lock) => {
      if (!lock) throw new Error('Audio is being prepared in another Roshan tab.');
      return action();
    });
  }

  async function download() {
    if (running || !shellReady || !chosen || navigator.onLine === false) return;
    const selection=chosen;
    const controller = new AbortController();
    running = controller;
    status = 'Checking available storage and saved recordings…';
    draw();
    try {
      await locked(async () => {
        const entries = selection.entries;
        const cache = await caches.open(audioCache);
        const saved = countPaths(await cache.keys());
        const missing = entries.filter(([path]) => !saved.has(path));
        savedPaths = saved;
        const bytes = missing.reduce((sum, [, size]) => sum + size, 0);
        if (!missing.length) {
          status = selection.label + ' is ready offline.';
          return;
        }
        const estimate = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => null) : null;
        if (estimate?.quota > 0 && Number.isFinite(estimate.usage)
            && bytes > estimate.quota - estimate.usage) {
          throw new Error('This browser has insufficient space for the remaining ' + wholeMB(bytes)
            + '. Free some space and resume.');
        }
        // Best effort only; lack of persistent storage is not a download failure.
        navigator.storage?.persist?.().catch(() => {});
        status = 'Downloading audio. Keep this tab open or pause and resume later.';
        draw();
        let next = 0;
        let failure = null;
        const worker = async () => {
          while (!controller.signal.aborted && next < missing.length) {
            const i = next++;
            try {
              await saveRecording(cache, missing[i], controller.signal);
              savedPaths.add(missing[i][0]);
              const now = performance.now();
              if (now - lastProgress > 250) {
                lastProgress = now;
                draw();
              }
            } catch (error) {
              if (!controller.signal.aborted) {
                failure = error;
                controller.abort();
              }
            }
          }
        };
        await Promise.all(Array.from({length: Math.min(missing.length, 4)}, worker));
        if (failure) throw failure;
        status = controller.signal.aborted
          ? 'Paused. Saved recordings will be kept.' : selection.label + ' is ready offline.';
      });
    } catch (error) {
      status = error.name === 'QuotaExceededError' ? 'Browser storage is full. Saved recordings are kept; free space and resume.'
        : controller.signal.aborted && error.name === 'AbortError' ? 'Paused. Saved recordings will be kept.'
        : error instanceof TypeError || error instanceof SyntaxError ? 'Audio preparation stopped. Check your connection and resume.'
        : error.message || 'Audio preparation stopped. Resume to try again.';
    } finally {
      running = null;
      await refreshAudioCount();
    }
  }

  async function removeAudio() {
    if (running || !confirm('Remove the downloaded Roshan audio from this device? Your study progress will stay.')) return;
    try {
      await locked(() => caches.delete(audioCache));
      status = 'Downloaded audio removed. Study progress was not changed.';
    } catch (error) {
      status = error.message || 'Audio could not be removed.';
    }
    await refreshAudioCount();
  }

  function element(tag, text, id) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (id) node.id = id;
    return node;
  }

  function mount() {
    const tools = document.querySelector('.top .tools');
    if (!tools) return;
    const trigger = element('button', 'Offline', 'roshan-offline');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'roshan-offline-dialog');
    const dialog = element('dialog', null, 'roshan-offline-dialog');
    dialog.setAttribute('aria-labelledby', 'roshan-offline-title');
    const header = element('header');
    header.className = 'roshan-offline-header';
    const close = element('button', 'Close');
    close.type = 'button';
    close.autofocus = true;
    header.append(element('h2', 'Offline', 'roshan-offline-title'), close);
    const panel = element('div');
    panel.className = 'roshan-offline-panel';
    panel.tabIndex = 0;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Offline audio and installation settings');
    const installButton = element('button', 'How to install', 'roshan-install');
    const installNote = element('p', null, 'roshan-install-note');
    installNote.setAttribute('role', 'status');
    installNote.hidden = true;
    installButton.setAttribute('aria-describedby', installNote.id);
    const shell = element('p', null, 'roshan-offline-shell');
    const retryShellButton = element('button', 'Retry offline setup', 'roshan-retry-shell');
    const progress = element('progress', null, 'roshan-offline-progress');
    progress.setAttribute('aria-label', 'Offline recording download progress');
    const number = element('p', null, 'roshan-offline-count');
    const statusLine = element('p', null, 'roshan-offline-status');
    statusLine.setAttribute('role', 'status');
    const fields=['Audio collection','Week or section','Chapter or module'].map((name,i)=>{
      const field=element('select',null,'roshan-audio-scope-'+i), lab=element('div');
      const caption=element('label',name);caption.htmlFor=field.id;
      lab.className='roshan-audio-field';
      lab.append(caption,field);
      field.addEventListener('change',()=>{
        selectionPath=selectionPath.slice(0,i);
        if(field.value) selectionPath.push(field.value);
        status='';drawChoices();
      });
      lab.hidden=true;return field;
    });
    const audio = element('button', 'Download selected audio', 'roshan-audio-download');
    const reload = element('button','Retry audio choices','roshan-audio-retry');
    reload.type='button';reload.addEventListener('click',loadCatalogue);
    const allSaved = element('p',null,'roshan-audio-total'), offlineHint=element('p','Reconnect to Wi-Fi to download more audio.');
    const pause = element('button', 'Pause download', 'roshan-audio-pause');
    const remove = element('button', 'Remove downloaded audio', 'roshan-audio-remove');
    for (const button of [installButton, retryShellButton, audio, pause, remove]) button.type = 'button';
    installButton.addEventListener('click', install);
    retryShellButton.addEventListener('click', () => retryShell().catch(() => {shellError = true; draw();}));
    audio.addEventListener('click', download);
    pause.addEventListener('click', () => running?.abort());
    remove.addEventListener('click', removeAudio);
    const note = element('p', 'Reading and the app work offline after setup. Download the recordings separately for offline listening.');
    panel.append(installButton, installNote, shell, retryShellButton, note, ...fields.map(f=>f.parentElement), number, audio, pause, progress, allSaved, offlineHint, statusLine, reload, remove);
    dialog.append(header, panel);
    document.body.append(dialog);
    tools.append(trigger);
    trigger.addEventListener('click', () => {
      if (dialog.open) return;
      dialog.showModal();
      panel.scrollTop = 0;
      if (capable) checkShell();
      refreshAudioCount();
      loadCatalogue();
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      if (trigger.getClientRects().length) trigger.focus({preventScroll:true});
    });
    controls = {install: installButton, installNote, shell, retryShell: retryShellButton,
      progress, number, status: statusLine, audio, pause, remove, reload, fields, allSaved, offlineHint};
    window.addEventListener('online',()=>{draw();if(dialog.open)loadCatalogue();});
    window.addEventListener('offline',draw);
    draw();
    refreshAudioCount();
  }

  if (capable) {
    navigator.serviceWorker.addEventListener('controllerchange', checkShell);
    checkShell();
    register();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
  else mount();
})();
