// CIRCArt — daily streak badge (task 45). The Painting of the Week was removed on 30 Nov 2026 (task 68).
(function () {
    'use strict';

    const { t, esc } = window.CircI18n;
    const $ = id => document.getElementById(id);

    function openModal(html) {
        const m = document.createElement('div');
        m.className = 'modal';
        m.innerHTML = `<div class="modal-content" role="dialog" aria-modal="true" style="display:flex;flex-direction:column;gap:12px">${html}
            <button class="btn link" data-close>${esc(t('common.close'))}</button></div>`;
        m.addEventListener('click', e => {
            if (e.target === m || e.target.closest('[data-close]')) m.remove();
        });
        document.body.appendChild(m);
        const closeBtn = m.querySelector('[data-close]');
        if (closeBtn) closeBtn.focus();
        return m;
    }

    function openStreakPopover(data) {
        if (!data) return;
        const n = Number(data.streak ?? data.current ?? data.days ?? 0);
        if (n <= 0) return;
        const freeUsed = data.free_day_available !== undefined
            ? !data.free_day_available
            : Boolean(data.free_day_used ?? data.grace_used ?? data.used_free_day ?? data.free_used);
        const playedToday = Boolean(data.played_today ?? data.today_done ?? data.today);
        const title = n === 1 ? t('streak.modalTitle1') : t('streak.modalTitle', { n });

        openModal(`
          <div class="wk-streak-pop">
            <div class="wk-streak-flame" aria-hidden="true">🔥 ${n}</div>
            <h2 class="serif" style="font-size:24px;margin:0">${esc(title)}</h2>
            <p class="muted" style="font-size:14px;margin:0">${esc(t('streak.modalRule'))}</p>
            <div class="wk-streak-facts">
              <div class="note">${playedToday ? '✓ ' : ''}${esc(t(playedToday ? 'streak.todayDone' : 'streak.todayOpen'))}</div>
              <div class="note">${esc(t(freeUsed ? 'streak.freeUsed' : 'streak.freeAvailable'))}</div>
            </div>
          </div>`);
    }

    function renderHeaderStreak(streakData) {
        const btn = $('home-streak');
        if (!btn) return;
        const n = streakData ? Number(streakData.streak ?? streakData.current ?? streakData.days ?? 0) : 0;
        if (!streakData || n <= 0) {
            btn.classList.add('hidden');
            btn.textContent = '';
            btn._streakData = null;
            return;
        }
        btn._streakData = streakData;
        btn.textContent = '🔥 ' + n;
        btn.setAttribute('aria-label', t('streak.aria', { n }));
        btn.classList.remove('hidden');
        if (!btn.dataset.wired) {
            btn.dataset.wired = '1';
            btn.addEventListener('click', () => openStreakPopover(btn._streakData));
        }
    }

    window.CircStreak = { renderHeaderStreak };
})();
