(() => {
  'use strict';

  function formatTime(seconds) {
    const t = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = String(t % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  function resolveTitle(audio) {
    const labelledBy = (audio.getAttribute('aria-labelledby') || '').trim();
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map(id => document.getElementById(id)?.textContent || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) return text;
    }
    const label = (audio.getAttribute('aria-label') || '').trim();
    return label || 'Spoken biography';
  }

  function enhancePlayer(wrapper) {
    if (wrapper.dataset.bioReady === '1') return;
    const audio = wrapper.querySelector('audio');
    if (!audio) return;
    wrapper.dataset.bioReady = '1';

    const title = resolveTitle(audio);
    const fallbackDuration = Number(audio.dataset.duration) || 0;
    let pendingSeek = null;

    const controls = document.createElement('div');
    controls.className = 'iw-bio-controls';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'iw-bio-play';
    playBtn.setAttribute('aria-pressed', 'false');
    playBtn.setAttribute('aria-label', `Play ${title}`);

    const icon = document.createElement('span');
    icon.className = 'iw-bio-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '▶';
    playBtn.append(icon);

    const scrubWrap = document.createElement('div');
    scrubWrap.className = 'iw-bio-scrub';

    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'iw-bio-range';
    range.min = '0';
    range.step = '1';
    range.value = '0';
    range.setAttribute('aria-label', `Seek within ${title}`);
    scrubWrap.append(range);

    const time = document.createElement('span');
    time.className = 'iw-bio-time';
    time.setAttribute('aria-hidden', 'true');

    const status = document.createElement('p');
    status.className = 'iw-bio-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    controls.append(playBtn, scrubWrap, time);
    wrapper.insertBefore(controls, audio);
    wrapper.append(status);

    function getDuration() {
      return Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : fallbackDuration;
    }

    function updateProgress() {
      const dur = getDuration();
      const rawCurrent = pendingSeek !== null ? pendingSeek : (audio.currentTime || 0);
      const current = dur > 0 ? Math.min(rawCurrent, dur) : Math.max(0, rawCurrent);
      range.max = dur > 0 ? String(Math.ceil(dur)) : '0';
      range.value = String(Math.floor(current));
      range.setAttribute('aria-valuetext', `${formatTime(current)} of ${formatTime(dur)}`);
      time.textContent = `${formatTime(current)} / ${formatTime(dur)}`;
    }

    function syncPlayState() {
      const playing = !audio.paused && !audio.ended;
      playBtn.setAttribute('aria-pressed', String(playing));
      playBtn.setAttribute('aria-label', `${playing ? 'Pause' : 'Play'} ${title}`);
      icon.textContent = playing ? 'Ⅱ' : '▶';
    }

    function showFallback(message) {
      status.textContent = message;
      audio.hidden = false;
      syncPlayState();
    }

    playBtn.addEventListener('click', () => {
      if (audio.paused || audio.ended) {
        status.textContent = '';
        const promise = audio.play();
        if (promise && typeof promise.catch === 'function') {
          promise.catch(() => {
            showFallback('Unable to start playback. Try the standard audio player below.');
          });
        }
      } else {
        audio.pause();
      }
    });

    range.addEventListener('input', () => {
      const dur = getDuration();
      const target = Math.min(dur || 0, Math.max(0, Number(range.value) || 0));
      if (audio.readyState === 0) {
        pendingSeek = target;
        audio.preload = 'metadata';
        audio.load();
        updateProgress();
      } else {
        audio.currentTime = target;
        updateProgress();
      }
    });

    audio.addEventListener('loadedmetadata', () => {
      if (pendingSeek !== null) {
        const dur = getDuration();
        audio.currentTime = dur > 0 ? Math.min(pendingSeek, dur) : pendingSeek;
        pendingSeek = null;
      }
      updateProgress();
    });

    audio.addEventListener('timeupdate', updateProgress);
    audio.addEventListener('durationchange', updateProgress);
    audio.addEventListener('seeked', updateProgress);

    audio.addEventListener('play', () => {
      status.textContent = '';
      syncPlayState();
    });
    audio.addEventListener('pause', syncPlayState);
    audio.addEventListener('ended', syncPlayState);
    audio.addEventListener('error', () => {
      showFallback('Recording unavailable right now. Standard audio controls shown below.');
    });

    audio.hidden = true;
    updateProgress();
    syncPlayState();
  }

  document.querySelectorAll('.iw-bio-player').forEach(enhancePlayer);
})();
