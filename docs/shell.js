// CIRCArt — app shell: tabs, home, ranks, profile, theme, feedback, zoom,
// and the connection between the screens and the server (online.js).
//
// Works without online.js or without a connection: solo play, the gallery and
// the theme switch never depend on the server.

(function () {
    'use strict';

    const { t, esc, de } = window.CircI18n;
    const online = () => (window.CircOnline && window.CircOnline.available()) ? window.CircOnline : null;
    const safeUser = async o => { if (!o) return null; try { return await o.user(); } catch (e) { return null; } };
    const $ = id => document.getElementById(id);
    const store = {
        get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
    };
    const ROUNDS_KEY = 'circart-rounds';
    const VALID_ROUNDS = [5, 10, 15, 20];
    let selectedRounds = (() => {
        const n = Number(store.get(ROUNDS_KEY));
        return VALID_ROUNDS.includes(n) ? n : 10;
    })();

    // Multiplayer, daily challenge and leaderboards switch on here once their
    // screens are built (roadmap tasks 9–11). The server side is ready.
    const FEATURES = { daily: true, friends: true, leaderboards: true };

    // ─── theme ────────────────────────────────────────────────────────────
    const THEME_KEY = 'circart-theme';
    function applyTheme(choice) {
        if (choice === 'light' || choice === 'dark') document.documentElement.dataset.theme = choice;
        else delete document.documentElement.dataset.theme;
        const dark = choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.content = dark ? '#16140f' : '#fcfbf9';
    }
    const themeChoice = () => store.get(THEME_KEY) || 'system';
    applyTheme(themeChoice());
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(themeChoice()));

    function toast(msg) {
        const el = document.createElement('div');
        el.className = 'toast';
        el.setAttribute('role', 'status');
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 2600);
    }

    // ─── install ("Install app" in Profile) ───────────────────────────────
    // Chrome, Edge, Brave and Samsung Internet fire beforeinstallprompt; pwa.js
    // shows its banner from it. We keep the event too, so Profile can offer
    // the install later. Firefox and iPhone browsers never fire it: they get a
    // one-line how-to instead.
    let installEvt = null;
    window.addEventListener('beforeinstallprompt', e => { installEvt = e; });
    window.addEventListener('appinstalled', () => { installEvt = null; });
    const isInstalled = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
    function installHowTo() {
        const ua = navigator.userAgent;
        if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
            return /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua) ? t('install.iosOther') : t('install.ios');
        return t('install.menu');
    }

    // ─── tabs ─────────────────────────────────────────────────────────────
    const TAB_SCREENS = { play: 'start-screen', ranks: 'ranks-screen', gallery: 'gallery-screen', profile: 'profile-screen' };

    function showTab(name) {
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        $(TAB_SCREENS[name]).classList.add('active');
        if (name === 'play') renderHome();
        if (name === 'ranks') renderRanks();
        if (name === 'gallery') setGalleryView(galleryView);
        if (name === 'profile') renderProfile();
    }

    function syncTabs() {
        const active = document.querySelector('.screen.active');
        const tab = Object.keys(TAB_SCREENS).find(k => active && TAB_SCREENS[k] === active.id);
        document.body.classList.toggle('tabs-on', !!tab);
        document.querySelectorAll('.tabbar button').forEach(b => {
            if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
            else b.removeAttribute('aria-current');
        });
    }

    // ─── the back button / back swipe ─────────────────────────────────────
    // Android's back gesture and the browser's back button used to leave the
    // app and throw the game away. Now one extra history entry ("guard") sits
    // on top, and every back press lands here instead:
    //   open window (tutorial, zoom, feedback, sheets)  → close it
    //   solo game                                       → "Leave the game?"
    //   game with friends / daily / run                 → live game asks, the rest saves and goes home
    //   any other screen                                → home
    //   home                                            → hint; the next back closes the app
    function setupBack() {
        if (!window.history || !history.pushState) return;
        const isGuard = () => history.state && history.state.circart === 'guard';
        const arm = () => { if (!isGuard()) history.pushState({ circart: 'guard' }, ''); };
        history.replaceState({ circart: 'base' }, '');
        arm();
        let exitHint = false;
        // after the "press again to close" hint, any tap means "I'm staying"
        const rearm = () => { if (exitHint) { exitHint = false; arm(); } };
        ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, rearm, true));

        const visible = el => el && !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none';
        function closeTopWindow() {
            if (document.querySelector('.onb-overlay')) {
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                return true;
            }
            const zoom = $('zoom-modal');
            if (visible(zoom)) { $('close-zoom-btn').click(); return true; }
            const report = $('report-modal');
            if (visible(report)) { closeFeedback(); return true; }
            const sheets = [...document.querySelectorAll('body > .modal')].filter(visible);
            if (sheets.length) { sheets[sheets.length - 1].remove(); return true; }
            if (visible($('gallery-screen')) && closePackDetail()) return true;
            return false;
        }

        window.addEventListener('popstate', () => {
            if (closeTopWindow()) return arm();
            const active = document.querySelector('.screen.active');
            const id = active ? active.id : '';
            if (id === 'game-online-screen') { window.CircGame.leaveAsk(); return arm(); }
            if (id !== 'start-screen') { showTab('play'); return arm(); }
            // home: first back shows a hint and leaves the guard off,
            // so the next back really closes the app
            exitHint = true;
            toast(t('back.again'));
        });
    }

    // ─── home ─────────────────────────────────────────────────────────────
    let deck = null, deckP = null;
    async function loadDeck() {
        if (deck) return deck;
        if (!deckP) {
            deckP = fetch('artline.json', { cache: 'no-cache' })
                .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
                .then(d => { if (Array.isArray(d) && d.length) deck = d; return Array.isArray(d) ? d : []; })
                .catch(() => [])
                .finally(() => { deckP = null; });
        }
        return deckP;
    }

    let priceDeck = null, priceDeckP = null;
    async function loadPriceDeck() {
        if (priceDeck) return priceDeck;
        if (!priceDeckP) {
            priceDeckP = fetch('price-deck.json', { cache: 'no-cache' })
                .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
                .then(d => {
                    const list = Array.isArray(d) ? d : ((d && Array.isArray(d.cards)) ? d.cards : []);
                    if (list.length) priceDeck = list;
                    return list;
                })
                .catch(() => [])
                .finally(() => { priceDeckP = null; });
        }
        return priceDeckP;
    }

    const LOCAL_HIST_KEY = 'circart-local-history';
    const LOCAL_HIST_MAX = 50;
    function readLocalHistory() {
        try {
            const d = JSON.parse(store.get(LOCAL_HIST_KEY) || '[]');
            return Array.isArray(d) ? d : [];
        } catch (e) {
            return [];
        }
    }
    function pushLocalHistory(game) {
        if (!game || !Array.isArray(game.cards) || game.cards.length < 2) return;
        try {
            const list = readLocalHistory();
            const played = game.cards.slice(1);
            const correct = played.filter(c => c && c.correct).length;
            list.unshift({
                kind: game.mode === 'price' ? 'price' : 'solo',
                mode: game.mode || 'classic',
                score: Number(game.score) || 0,
                correct,
                total: played.length,
                best_streak: Number(game.bestStreak) || 0,
                finished_at: new Date().toISOString(),
                pack_title: game.packTitle || null,
            });
            store.set(LOCAL_HIST_KEY, JSON.stringify(list.slice(0, LOCAL_HIST_MAX)));
        } catch (e) { /* ignore */ }
    }
    function localPriceBest() {
        const items = readLocalHistory().filter(x => x && (x.kind === 'price' || x.mode === 'price'));
        if (!items.length) return null;
        return items.reduce((m, x) => Math.max(m, Number(x.score) || 0), 0);
    }

    async function renderHome() {
        if (online() && FEATURES.daily && !$('home-daily').firstElementChild) drawDaily($('home-daily'), online(), null, null);
        document.querySelectorAll('#round-chips .chip').forEach(c => {
            c.setAttribute('aria-pressed', String(Number(c.dataset.rounds) === selectedRounds));
        });

        // A different well-known work on the solo card each time you open the app.
        const img = $('home-hero-img');
        if (!img.dataset.set) {
            const cards = (await loadDeck()).filter(c => c.tier === 1 && c.image_local && c.visual_type === 'object');
            const c = cards[Math.floor(Math.random() * cards.length)];
            if (c) {
                img.src = c.image_local.replace(/\\/g, '/');
                img.alt = c.title;
                $('home-hero-caption').innerHTML = `<i>${esc(c.title)}</i><br>${esc(c.artist)}`;
                img.dataset.set = '1';
            }
        }

        const o = online();
        // no account on this device yet (first visit, or a stored login that broke):
        // make the silent guest account now, so the daily and everything else loads (Admin, 1 Dec)
        let u = await safeUser(o);
        if (!u && o && o.ensureGuest) { try { u = await o.ensureGuest(); } catch (e) { u = null; } }
        $('home-avatar').textContent = u ? (await profileName()).slice(0, 1).toUpperCase() : '?';
        renderDaily(o, u);
        renderStreak(o, u);
        renderRun(o, u);
        renderPrice(o, u);
        checkPacks(o, u);
        renderOnlineHome(o, u);
    }

    async function renderStreak(o, u) {
        if (!window.CircStreak) return;
        if (!o || !u || !o.myStreak) {
            window.CircStreak.renderHeaderStreak(null);
            return;
        }
        o.myStreak().then(s => window.CircStreak.renderHeaderStreak(s)).catch(() => window.CircStreak.renderHeaderStreak(null));
    }

    // ─── home: daily challenge + this month's challenge ───────────────────

    async function renderDaily(o, u) {
        const box = $('home-daily');
        if (!o || !FEATURES.daily) { box.innerHTML = ''; return; }
        // draw the card straight away so the page doesn't jump when the data arrives
        if (!box.firstElementChild) drawDaily(box, o, u, null);
        let d = null;
        if (u) { try { d = await o.dailySummary(); } catch (e) { d = null; } }
        if (d && o.dailyStory) { try { d.story = await o.dailyStory(); } catch (e) { d.story = null; } }
        drawDaily(box, o, u, d);
    }

    // ─── home: one card shape for everything ──────────────────────────────
    // eyebrow (+ something small on the right), title, one sentence, an
    // optional status line, the main button, and an optional footer row.
    function hcard(c) {
        return `
          <section class="panel hcard ${c.cls || ''}"><div class="hcard-body">
            <div class="hcard-top"><span class="eyebrow">${esc(c.eyebrow)}</span>${c.side ? `<span class="note">${esc(c.side)}</span>` : ''}</div>
            <h3 class="hcard-title">${esc(c.title)}</h3>
            ${c.text ? `<p class="hcard-text">${esc(c.text)}</p>` : ''}
            ${c.status ? `<p class="hcard-status">${c.status}</p>` : ''}
            ${c.button || ''}
            ${c.foot ? `<div class="hcard-foot">${c.foot}</div>` : ''}
          </div></section>`;
    }

    // "21 h" or "35 min": short enough for the top line of a card
    function shortUntil(iso, o) {
        const m = Math.max(0, Math.ceil((new Date(iso).getTime() - o.serverNow()) / 60000));
        return m >= 60 ? Math.floor(m / 60) + ' h' : m + ' min';
    }

    // ─── home: Monthly Run ─────────────────────────────────────────────────
    async function renderRun(o, u) {
        const box = $('home-run');
        if (!o || !FEATURES.daily) { box.innerHTML = ''; return; }
        if (!box.firstElementChild) drawRun(box, o, null);
        let r = null;
        if (u) { try { r = await o.runSummary(); } catch (e) { r = null; } }
        drawRun(box, o, r);
    }

    function drawRun(box, o, r) {
        const monthName = new Date().toLocaleString(window.CircI18n.lang, { month: 'long' }).toUpperCase();
        const pts = n => Number(n).toLocaleString();
        const status = !r ? ''
            : r.best == null ? esc(t('run.none', { days: r.days_left }))
            : esc(r.rank ? t('run.best', { score: pts(r.best), rank: r.rank, players: r.players })
                         : t('run.bestUnranked', { score: pts(r.best) }));
        box.innerHTML = hcard({
            eyebrow: t('run.eyebrow', { month: monthName }),
            side: r ? t('run.daysLeft', { days: r.days_left }) : '',
            title: r ? de(r, 'title') : t('run.short'),
            text: r ? de(r, 'description') : t('run.rules'),
            status,
            button: `<button class="btn primary block" data-run="play">${esc(r && r.active ? t('run.continue') : t('run.play'))}</button>`,
            foot: r && r.above ? `<span class="note">🎯 ${esc(t('run.above', { name: window.CircI18n.whoText(r.above.username), score: pts(r.above.value) }))}</span>` : '',
        });
        box.querySelector('[data-run="play"]').addEventListener('click', async e => {
            const b = e.currentTarget; b.disabled = true;
            try {
                const before = r && r.best;
                const g = await o.startRun();
                cachedProfile = null;
                window.CircGame.open(g.id, { prevBest: before == null ? null : before });
            } catch (err) { b.disabled = false; toast(err.message || t('common.error')); }
        });
    }

    // ─── home: Price Mode (Auction Prices) ───────────────────────────────
    async function renderPrice(o, u) {
        const box = $('home-price');
        if (!box) return;
        const localBest = localPriceBest();
        if (!box.firstElementChild) drawPrice(box, null, localBest);
        let s = null;
        if (o && u && o.priceSummary) {
            try { s = await o.priceSummary(); } catch (e) { s = null; }
        }
        drawPrice(box, s, localBest);
    }

    function drawPrice(box, summary, localBest) {
        if (!box) return;
        const rawBest = summary ? (summary.best ?? summary.best_score) : null;
        const serverBest = rawBest != null ? Number(rawBest) : null;
        const best = serverBest != null ? serverBest : localBest;
        const status = best == null
            ? esc(t('home.price.none'))
            : esc(t('home.price.best', { score: Number(best).toLocaleString() }));
        box.innerHTML = hcard({
            eyebrow: t('home.price.eyebrow'),
            title: t('home.price.title'),
            text: t('home.price.text'),
            status,
            button: `<button class="btn primary block" data-price="play">${esc(t('home.price.start'))}</button>`,
        });
        const btn = box.querySelector('[data-price="play"]');
        if (btn) {
            btn.addEventListener('click', async () => {
                btn.disabled = true;
                try {
                    const cards = await loadPriceDeck();
                    if (!cards || cards.length < 2) {
                        toast(t('price.noCards'));
                        return;
                    }
                    window.CircGame.openPrice(cards, { prevBest: best == null ? null : best });
                } finally {
                    btn.disabled = false;
                }
            });
        }
    }

    // ─── card packs: unlock check on home, the collection in the Gallery ──
    let packsCache = null;          // my_packs() result
    let galleryView = 'works';      // 'works' | 'packs' | 'styles' | 'likes'
    let openPack = null;            // pack id shown in detail, or null

    async function checkPacks(o, u) {
        if (!o || !o.myPacks || !window.CircPacks || !u) return;
        let packs;
        try { packs = await o.myPacks(); } catch (e) { return; }
        packsCache = packs;
        window.CircPacks.setUnlocked(packs.filter(p => p.unlocked));
        renderSoloPacks();
        const fresh = packs.filter(p => p.new);
        if (fresh.length) { fresh.forEach(p => toast(t('packs.new', { name: packText(p, 'title') }))); o.markPacksSeen().catch(() => {}); }
    }
    const packText = (p, k) => de(p, k);
    const packImg = c => (c.image_local || c.image || c.image_source || '').replace(/\\/g, '/');


    // ─── likes and the Favourites gallery (044, Admin 17 Dec) ─────────────
    // A card is liked by its id, by game + position, or by its picture; the server finds it.
    const likes = { ids: new Set(), imgs: new Set(), list: [], loading: null };
    const likeImgKey = src => String(src || '').split('?')[0].split('/').slice(-2).join('/');
    function loadLikes(force) {
        const o = online();
        if (!o || !o.myLikes) return Promise.resolve([]);
        if (likes.loading && !force) return likes.loading;
        likes.loading = (async () => {
            if (!(await safeUser(o)) && o.ensureGuest) { try { await o.ensureGuest(); } catch (e) { return []; } }
            const list = await o.myLikes();
            likes.list = Array.isArray(list) ? list : [];
            likes.ids = new Set(likes.list.map(x => x.source_id));
            likes.imgs = new Set(likes.list.map(x => likeImgKey(x.image_url)));
            refreshLikeButtons();
            return likes.list;
        })().catch(() => { likes.loading = null; return []; });
        return likes.loading;
    }
    const isLiked = tg => !!((tg.sid && likes.ids.has(tg.sid)) || (tg.img && likes.imgs.has(likeImgKey(tg.img))));
    function likeButton(tg, extraCls) {
        const on = isLiked(tg);
        return `<button type="button" class="like-btn${extraCls ? ' ' + extraCls : ''}" data-like
            ${tg.sid ? `data-like-sid="${esc(tg.sid)}"` : ''} ${tg.img ? `data-like-img="${esc(likeImgKey(tg.img))}"` : ''}
            ${tg.game ? `data-like-game="${esc(tg.game)}"` : ''} ${tg.position != null ? `data-like-pos="${esc(tg.position)}"` : ''}
            aria-pressed="${on}" aria-label="${esc(t('likes.label'))}">${on ? '♥' : '♡'}</button>`;
    }
    function refreshLikeButtons() {
        document.querySelectorAll('[data-like]').forEach(b => {
            const on = isLiked({ sid: b.dataset.likeSid, img: b.dataset.likeImg });
            b.setAttribute('aria-pressed', String(on));
            b.textContent = on ? '♥' : '♡';
        });
    }
    async function toggleLike(b) {
        const o = online();
        if (!o || !o.likeCard || b.dataset.busy) return;
        b.dataset.busy = '1';
        const on = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '♥' : '♡';
        try {
            if (!(await safeUser(o)) && o.ensureGuest) await o.ensureGuest();
            const ctx = { image: b.dataset.likeImg || null };
            if (b.dataset.likeGame) { ctx.game = b.dataset.likeGame; ctx.position = Number(b.dataset.likePos); }
            const r = await o.likeCard(b.dataset.likeSid || null, ctx, on);
            const img = b.dataset.likeImg;
            if (on) { likes.ids.add(r.source_id); if (img) likes.imgs.add(img); }
            else {
                likes.ids.delete(r.source_id);
                const hit = likes.list.find(x => x.source_id === r.source_id);
                if (hit) likes.imgs.delete(likeImgKey(hit.image_url));
                if (img) likes.imgs.delete(img);
            }
            likes.loading = null;                 // the Favourites list reloads next time
            refreshLikeButtons();
            toast(t(on ? 'likes.added' : 'likes.removed'));
        } catch (e) {
            b.setAttribute('aria-pressed', String(!on)); b.textContent = !on ? '♥' : '♡';
            toast(errText(e));
        } finally { delete b.dataset.busy; }
    }
    document.addEventListener('click', e => {
        const b = e.target.closest && e.target.closest('[data-like]');
        if (!b) return;
        e.preventDefault(); e.stopPropagation();
        toggleLike(b);
    }, true);

    async function renderLikes() {
        const box = $('gallery-likes');
        if (!box) return;
        box.innerHTML = `<p class="muted" style="padding:1rem;text-align:center">${esc(t('gallery.loading'))}</p>`;
        const list = await loadLikes(true);
        if (galleryView !== 'likes') return;
        if (!list.length) { box.innerHTML = `<p class="muted" style="padding:1rem 0;text-align:center">${esc(t('likes.empty'))}</p>`; return; }
        box.innerHTML = `<p class="note gallery-count">${esc(list.length === 1 ? t('likes.countOne') : t('likes.count', { n: list.length }))}</p>
          <div class="gallery-grid">${list.map(c => `<div class="gallery-card">
            <img src="${esc(c.image_url || '')}" class="zoomable-img" alt="${esc(c.title)}" loading="lazy">
            <div class="gallery-details"><h3>${esc(c.title)}</h3><p>${esc(c.artist)}</p><p class="year">${esc(c.year)}</p></div>
            ${likeButton({ sid: c.source_id, img: c.image_url }, 'gc-like')}</div>`).join('')}</div>`;
    }

    function setGalleryView(v) {
        galleryView = v;
        document.querySelectorAll('#gallery-seg [data-gview]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.gview === v)));
        $('gallery-grid').classList.toggle('hidden', v !== 'works');
        if ($('gallery-count')) $('gallery-count').classList.toggle('hidden', v !== 'works');
        $('gallery-packs').classList.toggle('hidden', v !== 'packs');
        if ($('gallery-styles')) $('gallery-styles').classList.toggle('hidden', v !== 'styles');
        if ($('gallery-likes')) $('gallery-likes').classList.toggle('hidden', v !== 'likes');
        if (v === 'likes') renderLikes();
        if (v === 'works' && window.CircCollection) window.CircCollection.renderGallery($('gallery-grid'));
        if (v === 'packs') renderGalleryPacks();
        if (v === 'styles' && window.CircStyles) window.CircStyles.renderGuide($('gallery-styles'));
    }

    // Home → Solo: tick unlocked packs to shuffle them into the base deck (task 69)
    function renderSoloPacks() {
        const box = $('solo-packs');
        if (!box || !window.CircPacks || !window.CircPacks.unlocked) return;
        const list = window.CircPacks.unlocked();
        box.classList.toggle('hidden', !list.length);
        if (!list.length) { box.innerHTML = ''; return; }
        const picked = new Set(window.CircPacks.soloPicks());
        box.innerHTML = `<div class="row" style="justify-content:space-between;align-items:baseline">
              <span class="label" id="solo-packs-label">${esc(t('solo.packsLabel'))}</span>
              <span class="note">${esc(picked.size ? t('solo.packsOn', { n: picked.size }) : t('solo.packsOff'))}</span></div>
            <div class="chips solo-pack-chips" role="group" aria-labelledby="solo-packs-label">${list.map(p =>
                `<button type="button" class="chip" data-solo-pack="${esc(p.id)}" aria-pressed="${picked.has(p.id)}">${esc(packText(p, 'title'))}</button>`).join('')}</div>`;
        box.querySelectorAll('[data-solo-pack]').forEach(b => b.addEventListener('click', () => {
            const id = b.dataset.soloPack;
            if (picked.has(id)) picked.delete(id); else picked.add(id);
            window.CircPacks.setSoloPicks([...picked]);
            renderSoloPacks();
        }));
    }

    async function renderGalleryPacks() {
        const box = $('gallery-packs');
        const o = online();
        const u = await safeUser(o);
        if (!packsCache && u) await checkPacks(o, u);
        const packs = packsCache || [];
        if (!packs.length || !window.CircPacks) {
            box.innerHTML = `<p class="note gp-empty">${esc(t('gallery.empty'))}</p>`;
            return;
        }
        const cards = {};
        await Promise.all(packs.map(async p => { cards[p.id] = await window.CircPacks.cards(p.id); }));
        const pack = openPack && packs.find(p => p.id === openPack);
        if (pack) return drawPackDetail(box, pack, cards[pack.id]);
        openPack = null;

        const status = p => p.unlocked
            ? `<span class="note gp-ok">✓ ${esc(t('gallery.unlocked'))}</span>`
            : `<span class="note">${esc(t('packs.locked', { task: packText(p, 'unlock_text') }))} · ${esc(t('packs.progress', { n: p.progress, total: p.needed }))}</span>
               <div class="pack-bar"><span style="width:${p.needed ? Math.round(100 * p.progress / p.needed) : 0}%"></span></div>`;
        box.innerHTML = `<div class="gp-list">
            ${packs.map(p => {
                const cover = (cards[p.id] || []).filter(c => packImg(c)).sort((a, b) => (a.tier || 3) - (b.tier || 3)).slice(0, 3);
                return `<button class="panel gp-tile ${p.unlocked ? '' : 'locked'}" data-open-pack="${esc(p.id)}">
                  <span class="gp-cover">${cover.map(c => `<img src="${esc(packImg(c))}" alt="" loading="lazy">`).join('')}
                    ${p.unlocked ? '' : '<span class="gp-lock" aria-hidden="true">🔒</span>'}</span>
                  <span class="gp-body">
                    <span class="row" style="justify-content:space-between;align-items:baseline">
                      <b class="serif gp-title">${esc(packText(p, 'title'))}</b>
                      <span class="note">${esc(t('packs.cards', { n: (cards[p.id] || []).length || p.cards }))}</span></span>
                    <span class="muted gp-desc">${esc(packText(p, 'description'))}</span>
                    ${status(p)}
                  </span></button>`;
            }).join('')}
          </div>`;
        box.querySelectorAll('[data-open-pack]').forEach(b => b.addEventListener('click', () => {
            openPack = b.dataset.openPack; renderGalleryPacks();
            const sc = box.closest('.gallery-main'); if (sc) sc.scrollTop = 0;
        }));
    }

    function drawPackDetail(box, p, cards) {
        const list = (cards || []).slice().sort((a, b) => (a.year || 0) - (b.year || 0));
        box.innerHTML = `<div class="gp-detail">
            <button class="btn link gp-back" data-pack-back>‹ ${esc(t('gallery.allPacks'))}</button>
            <h2 class="serif gp-h">${esc(packText(p, 'title'))}</h2>
            <p class="muted">${esc(packText(p, 'description'))}</p>
            ${p.unlocked
              ? `<button class="btn primary block" data-pack-play="${esc(p.id)}" ${list.length ? '' : 'disabled'}>${esc(t('packs.play'))}</button>`
              : `<div class="gp-need"><span class="note">${esc(t('packs.locked', { task: packText(p, 'unlock_text') }))} · ${esc(t('packs.progress', { n: p.progress, total: p.needed }))}</span>
                 <div class="pack-bar"><span style="width:${p.needed ? Math.round(100 * p.progress / p.needed) : 0}%"></span></div>
                 <span class="note">${esc(t('gallery.lockedHint'))}</span></div>`}
          </div>
          <div class="gallery-grid gp-grid ${p.unlocked ? '' : 'locked'}">
            ${list.map(c => p.unlocked
              ? `<div class="gallery-card"><img src="${esc(packImg(c))}" class="zoomable-img" alt="${esc(c.title)}" loading="lazy">
                   <div class="gallery-details"><h3>${esc(c.title)}</h3><p>${esc(c.artist)}</p><p class="year">${esc(c.year)}</p></div></div>`
              : `<div class="gallery-card gp-secret" aria-hidden="true"><img src="${esc(packImg(c))}" alt="" loading="lazy">
                   <div class="gallery-details"><h3>?</h3></div></div>`).join('')}
          </div>`;
        box.querySelector('[data-pack-back]').addEventListener('click', closePackDetail);
        const play = box.querySelector('[data-pack-play]');
        if (play) play.addEventListener('click', () => {
            // Close the pack page first and leave the Gallery, so the game opens
            // on its own full screen instead of below the gallery (task 35).
            const id = play.dataset.packPlay;
            openPack = null;
            const sc = box.closest('.gallery-main'); if (sc) sc.scrollTop = 0;
            window.CircPacks.play(id, packText(p, 'title'));
        });
    }
    function closePackDetail() {
        if (!openPack) return false;
        openPack = null; renderGalleryPacks();
        return true;
    }

    function drawDaily(box, o, u, d) {
        const status = d ? d.status : 'not_started';
        const me = d && d.me;
        const hard = d && d.yesterdays_hardest;
        const done = status === 'done';
        const btn = done
            ? `<button class="btn quiet block" data-daily="results">${esc(t('game.results'))}</button>`
            : `<button class="btn primary block" data-daily="play">${esc(status === 'in_progress' ? t('home.daily.continue') : t('home.daily.play'))}</button>`;
        const result = done && me ? esc(me.rank
            ? t('home.daily.done', { score: me.score.toLocaleString(), rank: me.rank })
            : t('home.daily.doneUnranked', { score: me.score.toLocaleString() })) : '';
        box.innerHTML = hcard({
            cls: 'strong',
            eyebrow: d && d.story ? t('story.eyebrow') : t('home.daily.eyebrow', { no: d ? d.challenge_no : '·' }),
            side: d ? t('home.daily.newIn', { time: shortUntil(d.resets_at, o) }) : '',
            title: d && d.story ? de(d.story, 'title') : t('home.daily.title'),
            text: done ? '' : d && d.story ? de(d.story, 'intro') : t('home.daily.sub'),
            status: result,
            button: btn,
            foot: hard ? `<div class="row" style="gap:10px">
                ${hard.image_url ? `<img src="${esc(hard.image_url)}" alt="" class="hcard-thumb">` : ''}
                <span class="note"><b>${esc(t('home.daily.hardest'))}</b><br>${esc(t('home.daily.hardestPct', { title: hard.title, pct: hard.percent_right }))} (${esc(hard.year)})</span></div>` : '',
        });
        box.querySelectorAll('[data-daily]').forEach(b => b.addEventListener('click', async () => {
            b.disabled = true;
            try {
                const g = await o.playDaily();
                cachedProfile = null;
                window.CircGame.open(g.id, { challengeNo: g.challenge_no });
            } catch (e) { b.disabled = false; toast(e.message || t('common.error')); }
        }));
    }

    // ─── home: games with friends & direct invites ────────────────────────
    let homeOnlineSeq = 0;

    function normalizeFriendsRes(res) {
        const out = { friends: [], incoming: [], outgoing: [] };
        if (!res) return out;
        const normItem = (x) => {
            if (!x) return null;
            if (typeof x === 'string') return { username: x, displayName: x, streak: 0 };
            const username = String(x.username || x.friend_username || x.handle || '').trim();
            if (!username) return null;
            const rawName = String(x.display_name || x.name || username).trim();
            return {
                username,
                displayName: rawName || username,
                streak: Number(x.daily_streak ?? x.streak ?? 0) || 0,
            };
        };
        if (Array.isArray(res)) {
            res.forEach(row => {
                const item = normItem(row);
                if (!item) return;
                const st = row.status || 'accepted';
                if (st === 'accepted' || st === 'friend') out.friends.push(item);
                else if (st === 'pending') {
                    const dir = row.direction || (row.is_requester || row.outgoing ? 'outgoing' : 'incoming');
                    if (dir === 'outgoing') out.outgoing.push(item);
                    else out.incoming.push(item);
                }
            });
            return out;
        }
        const pushAll = (src, dest) => (src || []).forEach(x => { const item = normItem(x); if (item) dest.push(item); });
        pushAll(res.friends || res.accepted, out.friends);
        pushAll(res.incoming || res.pending_in || res.requests, out.incoming);
        pushAll(res.outgoing || res.pending_out || res.sent, out.outgoing);
        return out;
    }

    function renderInvitesBox(ibox, o, invites) {
        if (!ibox) return;
        if (!invites || !invites.length) { ibox.innerHTML = ''; return; }
        const modeWord = (inv) => {
            const m = inv.challenge_kind || inv.mode || inv.game_kind || inv.challenge_mode || inv.kind || '';
            if (m === 'daily_score') return t('invites.modeDaily');
            if (m === 'run_score') return t('invites.modeRun');
            if (m === 'price_score') return t('invites.modePrice');
            const isLive = (inv.game_kind || inv.mode) === 'live' || Number(inv.cards_per_turn) === 1;
            return isLive ? t('invites.modeLive') : t('invites.modeAsync');
        };
        const msgFor = (inv) => {
            const sender = inv.from_username || inv.sender_username || inv.inviter_username || inv.from_name || inv.username || inv.from || '';
            const k = inv.challenge_kind || inv.kind || inv.type || '';
            const m = inv.mode || inv.challenge_mode || '';
            const isScore = ['daily_score', 'run_score', 'price_score'].includes(k) || ['daily_score', 'run_score', 'price_score'].includes(m);
            if (isScore) {
                const sc = inv.target_score ?? inv.score ?? inv.value ?? 0;
                return t('invites.scoreMsg', { name: sender, score: Number(sc).toLocaleString(), mode: modeWord(inv) });
            }
            return t('invites.gameMsg', { name: sender, mode: modeWord(inv) });
        };
        ibox.innerHTML = `
          <h2 class="label home-label row">${esc(t('invites.title'))}<span class="badge">${invites.length}</span></h2>
          <div class="inv-list">
            ${invites.map(inv => `
              <section class="panel inv-card" data-inv-id="${esc(inv.id)}">
                <div class="inv-top"><p class="inv-msg">${esc(msgFor(inv))}</p></div>
                <div class="inv-acts">
                  <button type="button" class="btn primary inv-btn" data-inv-accept="${esc(inv.id)}">${esc(t('invites.accept'))}</button>
                  <button type="button" class="btn quiet inv-btn" data-inv-decline="${esc(inv.id)}">${esc(t('invites.decline'))}</button>
                </div>
              </section>`).join('')}
          </div>`;
        ibox.querySelectorAll('[data-inv-accept], [data-inv-decline]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const accept = btn.hasAttribute('data-inv-accept');
                const id = accept ? btn.dataset.invAccept : btn.dataset.invDecline;
                const card = btn.closest('.inv-card');
                const inv = invites.find(x => String(x.id) === String(id)) || {};
                const btns = card ? [...card.querySelectorAll('button')] : [btn];
                btns.forEach(b => { b.disabled = true; });
                try {
                    const res = await o.respondGameInvite(id, accept);
                    if (!accept) {
                        toast(t('invites.declined'));
                        renderOnlineHome(o, await safeUser(o));
                        return;
                    }
                    const invMode = inv.challenge_kind || inv.mode || inv.challenge_mode || inv.kind || '';
                    const rMode = (res && (res.challenge_kind || res.mode || res.kind)) || invMode;
                    const gid = (res && (res.game_id || res.id)) || inv.game_id;
                    if (gid && rMode !== 'daily_score' && rMode !== 'run_score' && rMode !== 'price_score') {
                        cachedProfile = null;
                        window.CircGame.open(gid);
                        return;
                    }
                    if (rMode === 'daily_score') {
                        const g = await o.playDaily();
                        cachedProfile = null;
                        window.CircGame.open(g.id, { challengeNo: g.challenge_no });
                    } else if (rMode === 'run_score') {
                        const g = await o.startRun();
                        cachedProfile = null;
                        window.CircGame.open(g.id);
                    } else if (rMode === 'price_score') {
                        const cards = await loadPriceDeck();
                        if (!cards || cards.length < 2) {
                            toast(t('price.noCards'));
                            btns.forEach(b => { b.disabled = false; });
                            return;
                        }
                        window.CircGame.openPrice(cards, { prevBest: localPriceBest() });
                    } else {
                        renderOnlineHome(o, await safeUser(o));
                    }
                } catch (err) {
                    btns.forEach(b => { b.disabled = false; });
                    toast(errText(err));
                }
            });
        });
    }

    async function renderOnlineHome(o, u) {
        const seq = ++homeOnlineSeq;
        const box = $('home-online');
        const ibox = $('home-invites');
        const gbox = $('home-games');
        if (!o || !FEATURES.friends) {
            box.innerHTML = '';
            if (ibox) ibox.innerHTML = '';
            if (gbox) gbox.innerHTML = '';
            return;
        }
        let games = [], invites = [];
        if (u) {
            const p = cachedProfile || await o.getProfile().catch(() => null);
            if (seq !== homeOnlineSeq) return;
            if (p) cachedProfile = p;
            const canInvite = !!(p && !p.is_guest && p.username && o.myGameInvites);
            const [gRes, iRes] = await Promise.all([
                o.myGames().catch(() => []),
                canInvite ? o.myGameInvites().catch(() => []) : Promise.resolve([]),
            ]);
            if (seq !== homeOnlineSeq) return;
            games = Array.isArray(gRes) ? gRes : [];
            invites = Array.isArray(iRes) ? iRes : [];
        }
        renderInvitesBox(ibox, o, invites);
        const mine = games.filter(g => !g.dropped);
        const cutoff = o.serverNow() - 24 * 60 * 60 * 1000;
        const active = mine.filter(g => g.status !== 'finished');
        const recentDone = mine
            .filter(g => g.status === 'finished' && (!g.finished_at || new Date(g.finished_at).getTime() >= cutoff))
            .sort((a, b) => (b.finished_at ? new Date(b.finished_at).getTime() : 0) - (a.finished_at ? new Date(a.finished_at).getTime() : 0))
            .slice(0, 2);
        const shown = [...active, ...recentDone];
        const turns = active.filter(g => g.my_turn).length;
        const left = iso => {
            const m = Math.max(0, Math.ceil((new Date(iso).getTime() - o.serverNow()) / 60000));
            return m >= 60 ? Math.floor(m / 60) + ' h' : m + ' min';
        };
        const names = g => g.others.length === 0 ? t('home.waitingFriends')
            : g.others.length <= 2 ? g.others.join(' & ') : g.others.slice(0, 2).join(', ') + ' +' + (g.others.length - 2);
        const info = g => g.status === 'lobby' ? t('home.lobbyInfo', { code: g.code })
            : g.status === 'finished' ? t('home.finished', { rank: g.my_rank || '–' })
            : g.kind === 'live' ? t('home.liveNow')
            : g.my_turn ? t('home.turnInfo', { turn: g.turn, turns: g.turns, left: left(g.turn_deadline) })
            : t('home.waitingOthers', { turn: g.turn, turns: g.turns });

        gbox.innerHTML = shown.length ? `
          <h2 class="label home-label row">${esc(t('home.yourGamesLabel'))}${turns ? `<span class="badge">${turns}</span>` : ''}</h2>
          <div class="home-games">
            ${shown.map(g => `<button class="game-row" data-game="${esc(g.id)}">
                <span style="flex:1;min-width:0"><b style="display:block">${esc(names(g))}</b>
                  <span class="note">${esc(info(g))}</span></span>
                ${g.my_turn ? `<span class="badge">${esc(t('game.yourTurn'))}</span>` : ''}</button>`).join('')}
          </div>` : '';
        box.innerHTML = hcard({
            eyebrow: t('home.friends.eyebrow'),
            title: t('friends.title'),
            text: t('home.friends.text'),
            button: `<button class="btn primary block" id="home-friends">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.8 3 2.6 3.5 5.2"/></svg>
              ${esc(t('home.friends.start'))}</button>`,
            foot: `<form class="row" id="home-join" style="margin:0">
              <label class="note" for="home-code" style="flex-shrink:0">${esc(t('home.code.label'))}</label>
              <input id="home-code" class="input code-input" maxlength="4" placeholder="ABCD" autocomplete="off" autocapitalize="characters">
              <button class="btn quiet" type="submit">${esc(t('home.code.join'))}</button>
            </form>`,
        });
        gbox.querySelectorAll('[data-game]').forEach(b => b.addEventListener('click', () => window.CircGame.open(b.dataset.game)));
        $('home-friends').addEventListener('click', () => friendsSheet());
        $('home-join').addEventListener('submit', e => { e.preventDefault(); joinByCode($('home-code').value); });
    }

    function sheet(html) {
        const m = document.createElement('div');
        m.className = 'modal';
        m.innerHTML = `<div class="modal-content" role="dialog" aria-modal="true" style="display:flex;flex-direction:column;gap:12px">${html}
            <button class="btn link" data-close>${esc(t('common.close'))}</button></div>`;
        m.addEventListener('click', e => { if (e.target === m || e.target.hasAttribute('data-close')) m.remove(); });
        document.body.appendChild(m);
        return m;
    }

    // server error → text in the player's language (falls back to online.js's English text)
    function errText(e) {
        const k = 'err.' + (e && e.code);
        const s = t(k);
        return s && s !== k ? s : (e && e.message) || t('common.error');
    }
    const isDefaultName = n => !n || /^Guest [0-9]+$/.test(n);
    // a first username from the name someone already uses ("Alex M." → "AlexM.")
    const suggestUsername = n => isDefaultName(n) ? '' : String(n).replace(/[^A-Za-z0-9_.]/g, '').slice(0, 20);

    async function currentName() {
        const o = online();
        return (o && await o.user()) ? await profileName() : '';
    }

    async function friendsSheet(opts) {
        const preselect = new Set((opts && Array.isArray(opts.preselect)) ? opts.preselect : []);
        const name = await currentName();
        const m = sheet(`
          <h2 class="serif" style="font-size:24px">${esc(t('friends.title'))}</h2>
          <p class="muted" style="font-size:14px">${esc(t('friends.text'))}</p>
          ${isDefaultName(name === '?' ? '' : name) ? `<label class="label" for="fs-name">${esc(t('friends.name'))}</label>
          <input id="fs-name" class="input" maxlength="24" autocomplete="nickname">` : ''}
          <button class="choice strong" data-kind="live"><span class="ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M13 2.5L4.5 13.5H11l-1 8 8.5-11H12z"/></svg></span>
            <span><b>${esc(t('friends.live'))}</b><br><span class="note">${esc(t('friends.liveText'))}</span></span></button>
          <button class="choice" data-kind="async"><span class="ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg></span>
            <span><b>${esc(t('friends.async'))}</b><br><span class="note">${esc(t('friends.asyncText'))}</span></span></button>
          <div id="fs-direct"></div>`);
        m.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', async () => {
            b.disabled = true;
            try {
                const g = await online().createGame(b.dataset.kind, { displayName: (m.querySelector('#fs-name') ? m.querySelector('#fs-name').value.trim() : '') || null });
                m.remove();
                cachedProfile = null;
                window.CircGame.open(g.id);
            } catch (e) { b.disabled = false; toast(errText(e)); }
        }));

        const o = online();
        const u = await safeUser(o);
        if (!o || !u || !o.myFriends || !o.inviteFriendsToGame || !m.isConnected) return;
        const p = cachedProfile || await o.getProfile().catch(() => null);
        if (!m.isConnected || !p || p.is_guest || !p.username) return;
        const fr = normalizeFriendsRes(await o.myFriends().catch(() => null));
        if (!m.isConnected || !fr.friends.length) return;

        const directBox = m.querySelector('#fs-direct');
        if (!directBox) return;
        let invKind = 'async';
        const myPacks = window.CircPacks && window.CircPacks.unlocked ? window.CircPacks.unlocked() : [];
        directBox.innerHTML = `
          <div class="fr-direct">
            <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px">
              <span class="label" style="margin:0">${esc(t('invites.pickFriends'))}</span>
              <div class="seg" role="group" aria-label="${esc(t('invites.pickFriends'))}">
                <button type="button" data-inv-kind="async" aria-pressed="true">${esc(t('invites.modeAsync'))}</button>
                <button type="button" data-inv-kind="live" aria-pressed="false">${esc(t('invites.modeLive'))}</button>
              </div>
            </div>
            <div class="fr-pick-chips">
              ${fr.friends.map(f => `<button type="button" class="chip fr-pick-chip" data-inv-friend="${esc(f.username)}" aria-pressed="${preselect.has(f.username)}">${esc(f.displayName)}</button>`).join('')}
            </div>
            ${myPacks.length ? `<span class="label" style="margin:0">${esc(t('game.packsTitle'))}</span>
            <div class="chips fr-pick-chips" role="group" aria-label="${esc(t('game.packsTitle'))}">
              ${myPacks.map(p => `<button type="button" class="chip" data-inv-pack="${esc(p.id)}" aria-pressed="false">${esc(packText(p, 'title'))}</button>`).join('')}
            </div>` : ''}
            <button type="button" class="btn primary block" data-send-inv>${esc(t('invites.sendInvite'))}</button>
          </div>`;

        directBox.querySelectorAll('[data-inv-kind]').forEach(b => b.addEventListener('click', () => {
            invKind = b.dataset.invKind;
            directBox.querySelectorAll('[data-inv-kind]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.invKind === invKind)));
        }));
        directBox.querySelectorAll('[data-inv-pack]').forEach(b => b.addEventListener('click', () => {
            b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
        }));
        directBox.querySelectorAll('[data-inv-friend]').forEach(b => b.addEventListener('click', () => {
            b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
        }));
        const sendBtn = directBox.querySelector('[data-send-inv]');
        if (sendBtn) sendBtn.addEventListener('click', async () => {
            const usernames = [...directBox.querySelectorAll('[data-inv-friend][aria-pressed="true"]')].map(b => b.dataset.invFriend);
            if (!usernames.length) { toast(t('invites.pickPrompt')); return; }
            sendBtn.disabled = true;
            try {
                const res = await o.inviteFriendsToGame(usernames, {
                    kind: invKind,
                    cardCount: invKind === 'live' ? 10 : 12,
                    cardsPerTurn: invKind === 'live' ? 1 : 3,
                });
                m.remove();
                cachedProfile = null;
                toast(t('invites.sentMsg'));
                const gid = (res && (res.game_id || res.id)) || (typeof res === 'string' ? res : null);
                const packs = [...directBox.querySelectorAll('[data-inv-pack][aria-pressed="true"]')].map(b => b.dataset.invPack);
                if (gid && packs.length && o.setGamePacks) await o.setGamePacks(gid, packs).catch(e => toast(errText(e)));
                if (gid) window.CircGame.open(gid);
                else renderHome();
            } catch (e) {
                sendBtn.disabled = false;
                toast(errText(e));
            }
        });
    }

    async function joinByCode(code) {
        code = (code || '').trim().toUpperCase();
        const o = online();
        if (!o || code.length !== 4) return;
        const go = async name => {
            try { const id = await o.joinGame(code, name); cachedProfile = null; window.CircGame.open(id); }
            catch (e) { toast(errText(e)); }
        };
        if (await o.user()) return go(null);
        // first time: ask for a name before joining
        const m = sheet(`<h2 class="serif" style="font-size:22px">${esc(t('game.joinWith'))} ${esc(code)}</h2>
          <label class="label" for="js-name">${esc(t('friends.name'))}</label>
          <input id="js-name" class="input" maxlength="24" autocomplete="nickname">
          <button class="btn primary block" id="js-go">${esc(t('home.code.join'))}</button>`);
        m.querySelector('#js-name').focus();
        m.querySelector('#js-go').addEventListener('click', () => { const n = m.querySelector('#js-name').value.trim(); m.remove(); go(n || null); });
    }

    let cachedProfile = null;
    async function profileName() {
        try { cachedProfile = cachedProfile || await online().getProfile(); return cachedProfile.display_name || '?'; }
        catch (e) { return '?'; }
    }

    // ─── ranks: leaderboards + your stats ─────────────────────────────────
    let ranksTab = 'today';
    let ranksScope = 'all';
    let ranksSeq = 0;

    async function renderRanks() {
        const box = $('ranks-body');
        const o = online();
        if (!o) { box.innerHTML = `<p class="muted">${esc(t('ranks.offline'))}</p>`; return; }
        // first visit without any account: make the silent guest account (like the first
        // online game does), so new players see the boards right away (Admin, 30 Nov)
        let u = await safeUser(o);
        if (!u) { try { u = await o.ensureGuest(); } catch (e) { u = null; } }
        if (!u) { box.innerHTML = `<p class="muted">${esc(t('ranks.offline'))}</p>`; return; }
        const tabs = ['today', 'month', 'price', 'allTime'];
        const scopes = ['all', 'friends'];
        box.innerHTML = `
          <div class="ranks-controls">
            <div class="seg" role="group" aria-label="${esc(t('ranks.title'))}">
              ${tabs.map(k => `<button data-rt="${k}" aria-pressed="${ranksTab === k}">${esc(t('ranks.' + k))}</button>`).join('')}
            </div>
            <div class="seg ranks-scope" role="group" aria-label="${esc(t('friends.cardTitle'))}">
              ${scopes.map(s => `<button data-rscope="${s}" aria-pressed="${ranksScope === s}">${esc(t('ranks.scope' + (s === 'all' ? 'All' : 'Friends')))}</button>`).join('')}
            </div>
          </div>
          <div id="ranks-board" style="margin-top:12px"><p class="muted">…</p></div>
          <div id="ranks-stats" style="margin-top:20px"></div>`;
        box.querySelectorAll('[data-rt]').forEach(b => b.addEventListener('click', () => { ranksTab = b.dataset.rt; renderRanks(); }));
        box.querySelectorAll('[data-rscope]').forEach(b => b.addEventListener('click', () => { ranksScope = b.dataset.rscope; renderRanks(); }));
        renderBoard(o);
        renderStats(o);
    }

    function boardList(entries, value, emptyKey) {
        if (!entries.length) return `<p class="muted">${esc(t(emptyKey || 'ranks.nobody'))}</p>`;
        return `<ol class="go-stand">${entries.map(e => `
            <li class="${e.is_me ? 'me' : ''}"><span class="go-rank" style="width:28px">${e.rank}</span>
              <span class="go-name">${window.CircI18n.who(e.username)}${e.is_me ? ' ' + esc(t('game.you')) : ''}</span>
              <span class="go-pts">${esc(value(e))}</span></li>`).join('')}</ol>`;
    }

    const MEDALS = ['🥇', '🥈', '🥉'];
    const monthLabel = iso => new Date(iso + 'T12:00:00').toLocaleString(window.CircI18n.lang, { month: 'long', year: 'numeric' });

    // last month's podium (from 010); hidden while there's nothing to show
    function winnersStrip(w) {
        if (!w || !w.entries || !w.entries.length) return '';
        return `<section class="panel winners" style="margin-bottom:10px">
            <div class="eyebrow">${esc(t('ranks.winnersTitle', { month: monthLabel(w.month) }))}</div>
            <div class="note">${esc(de(w, 'title'))}</div>
            <ol>${w.entries.map(e => `<li class="${e.is_me ? 'me' : ''}"><span class="medal">${MEDALS[e.rank - 1] || e.rank}</span>
              <b>${window.CircI18n.who(e.username)}</b><span class="go-pts">${Number(e.value).toLocaleString()}</span></li>`).join('')}</ol></section>`;
    }

    // Hall of fame (task 67): every finished month's podium, newest first; accounts only
    function hallOfFame(h) {
        if (!Array.isArray(h) || !h.length) return '';
        return `<section class="panel hall" style="margin-top:14px" id="ranks-hall">
            <div><h2 class="label">${esc(t('ranks.hallTitle'))}</h2><p class="note">${esc(t('ranks.hallNote'))}</p></div>
            ${h.map(m => `<div class="hall-month"><div class="eyebrow">${esc(monthLabel(m.month))}</div>
              <div class="note">${esc(de(m, 'title'))}</div>
              <ol>${(m.entries || []).map(e => `<li class="${e.is_me ? 'me' : ''}"><span class="medal">${MEDALS[e.rank - 1] || e.rank}</span>
                <b>${window.CircI18n.who(e.username)}</b><span class="go-pts">${Number(e.value).toLocaleString()}</span></li>`).join('')}</ol></div>`).join('')}
          </section>`;
    }

    async function renderBoard(o) {
        const mySeq = ++ranksSeq;
        const el = $('ranks-board');
        const pts = n => t('ranks.pts', { n: Number(n).toLocaleString() });
        try {
            const p = cachedProfile || await o.getProfile().catch(() => null);
            if (mySeq !== ranksSeq) return;
            if (p) cachedProfile = p;
            if (ranksScope === 'friends' && o.friendsLeaderboard) {
                if (!p || p.is_guest || !p.username) {
                    el.innerHTML = `<p class="muted">${esc(t('friends.needAccount'))}</p>`;
                    return;
                }
                const b = await o.friendsLeaderboard(ranksTab);
                if (mySeq !== ranksSeq) return;
                const entries = (b && b.entries) || [];
                const val = e => e.value ?? e.score ?? e.points ?? e.best ?? 0;
                const onlyMe = entries.length <= 1 && entries.every(e => e.is_me);
                let noFriends = (b && b.friends_count === 0) || !entries.length;
                if (entries.length === 1 && entries[0].is_me && b.friends_count == null && o.myFriends) {
                    const fr = normalizeFriendsRes(await o.myFriends().catch(() => null));
                    if (mySeq !== ranksSeq) return;
                    noFriends = fr.friends.length === 0;
                }
                const emptyKey = noFriends ? 'ranks.noFriendsYet' : 'ranks.nobody';
                if (ranksTab === 'today') {
                    const head = b && b.challenge_no != null ? `<p class="note" style="margin-bottom:8px">${esc(t('game.daily', { no: b.challenge_no }))}</p>` : '';
                    el.innerHTML = `${head}${boardList(entries, e => pts(e.score ?? val(e)), emptyKey)}`;
                } else if (ranksTab === 'month') {
                    const fmt = v => b && b.metric === 'accuracy' ? v + '%' : b && (b.metric === 'best_streak' || b.metric === 'artists_named') ? String(v) : pts(v);
                    const head = b && b.title ? `<section class="panel" style="padding:14px;margin-bottom:10px">
                        <b class="serif" style="font-size:18px">${esc(de(b, 'title'))}</b>
                        ${b.description ? `<p class="note">${esc(de(b, 'description'))}${b.days_left != null ? ` · ${esc(t('ranks.daysLeft', { n: b.days_left }))}` : ''}</p>` : ''}</section>` : '';
                    el.innerHTML = `${head}${boardList(entries, e => fmt(val(e)), emptyKey)}`;
                } else if (ranksTab === 'price') {
                    el.innerHTML = `<p class="note" style="margin-bottom:8px">${esc(t('ranks.priceInfo'))}</p>
                      ${boardList(entries, e => pts(val(e)), emptyKey)}`;
                } else {
                    el.innerHTML = `${boardList(entries, e => pts(e.points ?? val(e)), emptyKey)}`;
                }
                if (entries.length && noFriends && onlyMe) {
                    el.insertAdjacentHTML('beforeend', `<p class="note" style="margin-top:8px">${esc(t('ranks.noFriendsYet'))}</p>`);
                }
                return;
            }
            if (ranksTab === 'today') {
                const b = await o.dailyLeaderboard();
                if (mySeq !== ranksSeq) return;
                el.innerHTML = `<p class="note" style="margin-bottom:8px">${esc(t('game.daily', { no: b.challenge_no }))} · ${esc(b.players === 1 ? t('ranks.players1') : t('ranks.players', { n: b.players }))}</p>
                  ${boardList(b.entries, e => pts(e.score))}`;
            } else if (ranksTab === 'month') {
                const [b, w, hall] = await Promise.all([o.monthlyLeaderboard(), o.monthlyWinners ? o.monthlyWinners().catch(() => null) : null,
                                                        o.hallOfFame ? o.hallOfFame().catch(() => null) : null]);
                if (mySeq !== ranksSeq) return;
                const fmt = v => b.metric === 'accuracy' ? v + '%' : b.metric === 'best_streak' || b.metric === 'artists_named' ? String(v) : pts(v);
                b.me = b.me && b.me.ranked === false ? null : b.me;      // guests: their best shows on the home card
                el.innerHTML = `${winnersStrip(w)}<section class="panel" style="padding:14px;margin-bottom:10px">
                    <b class="serif" style="font-size:18px">${esc(de(b, 'title'))}</b>
                    <p class="note">${esc(de(b, 'description'))} · ${esc(t('ranks.daysLeft', { n: b.days_left }))}</p></section>
                  ${boardList(b.entries, e => fmt(e.value))}
                  ${b.me && !b.entries.some(e => e.is_me) ? `<p class="note" style="margin-top:8px">${esc(t('ranks.youRank', { rank: b.me.rank, value: fmt(b.me.value) }))}</p>` : ''}
                  ${hallOfFame(hall)}`;
            } else if (ranksTab === 'price') {
                const b = await o.priceLeaderboard();
                if (mySeq !== ranksSeq) return;
                const entries = (b && b.entries) || [];
                const val = e => e.value ?? e.score ?? e.best ?? e.points ?? 0;
                const meVal = b && b.me ? (b.me.value ?? b.me.score ?? b.me.best ?? b.me.points ?? null) : null;
                const head = b && b.players != null
                    ? `${t('ranks.priceInfo')} · ${b.players === 1 ? t('ranks.players1') : t('ranks.players', { n: b.players })}`
                    : t('ranks.priceInfo');
                el.innerHTML = `<p class="note" style="margin-bottom:8px">${esc(head)}</p>
                  ${boardList(entries, e => pts(val(e)))}
                  ${b && b.me && b.me.ranked !== false && !entries.some(e => e.is_me) && meVal != null ? `<p class="note" style="margin-top:8px">${esc(t('ranks.youRank', { rank: b.me.rank, value: pts(meVal) }))}</p>` : ''}`;
            } else {
                const b = await o.alltimeLeaderboard();
                if (mySeq !== ranksSeq) return;
                el.innerHTML = `${boardList(b.entries, e => pts(e.points))}
                  ${b.me && !b.entries.some(e => e.is_me) ? `<p class="note" style="margin-top:8px">${esc(t('ranks.youRank', { rank: b.me.rank, value: pts(b.me.points) }))}</p>` : ''}`;
            }
            if (p && (p.is_guest || !p.username)) el.insertAdjacentHTML('beforeend', `<p class="note" style="margin-top:8px">${esc(t('ranks.notRanked'))}</p>`);
        } catch (e) {
            if (mySeq !== ranksSeq) return;
            el.innerHTML = `<p class="muted">${esc(t('ranks.offline'))}</p>`;
        }
    }

    async function renderStats(o) {
        const el = $('ranks-stats');
        try {
            const s = await o.myStats();
            const solo = s.solo || {};
            const pct = v => v == null ? '–' : Math.round(v * 100) + '%';
            const online = s.cards_placed ? `
              <section class="panel" style="padding:16px;margin-bottom:14px">
                <h2 class="label" style="margin-bottom:12px">${esc(t('ranks.online'))}</h2>
                <div class="stats-grid">
                  <div class="stat"><b>${s.games_played}</b><span>${esc(t('ranks.games'))}</span></div>
                  <div class="stat"><b>${pct(s.accuracy)}</b><span>${esc(t('ranks.accuracy'))}</span></div>
                  <div class="stat"><b>${s.wins}</b><span>${esc(t('ranks.wins'))}</span></div>
                  <div class="stat"><b>${Number(s.total_points).toLocaleString()}</b><span>${esc(t('ranks.points'))}</span></div>
                  <div class="stat"><b>${s.best_streak}</b><span>${esc(t('ranks.bestStreak'))}</span></div>
                  <div class="stat"><b>${s.daily_streak}</b><span>${esc(t('ranks.dailyStreak'))}</span></div>
                </div></section>` : '';
            const soloBox = solo.games ? `
              <section class="panel" style="padding:16px">
                <h2 class="label" style="margin-bottom:12px">${esc(t('ranks.solo'))}</h2>
                <div class="stats-grid">
                  <div class="stat"><b>${solo.games}</b><span>${esc(t('ranks.games'))}</span></div>
                  <div class="stat"><b>${pct(solo.accuracy)}</b><span>${esc(t('ranks.accuracy'))}</span></div>
                  <div class="stat"><b>${solo.cards_placed}</b><span>${esc(t('ranks.cards'))}</span></div>
                  <div class="stat"><b>${solo.best_score}</b><span>${esc(t('ranks.bestScore'))}</span></div>
                  <div class="stat"><b>${solo.best_streak}</b><span>${esc(t('ranks.bestStreak'))}</span></div>
                  <div class="stat"><b>${solo.total_score}</b><span>${esc(t('ranks.points'))}</span></div>
                </div></section>` : '';
            el.innerHTML = online || soloBox
                ? `<h2 class="label" style="margin-bottom:10px">${esc(t('ranks.yourStats'))}</h2>${online}${soloBox}`
                : `<p class="muted">${esc(t('ranks.empty'))}</p>`;
        } catch (e) { el.innerHTML = ''; }
    }

    // ─── profile ──────────────────────────────────────────────────────────
    let deleteArmed = false, deleteTimer = null, profileSeq = 0;

    function normalizeHistoryRes(res, limit) {
        const items = Array.isArray(res) ? res : ((res && (res.items || res.games || res.entries)) || []);
        const hasMore = Array.isArray(res)
            ? items.length >= limit
            : (res && res.has_more != null ? !!res.has_more : items.length >= limit);
        return { items, hasMore };
    }

    function filterLocalHistory(kind, limit, offset) {
        const all = readLocalHistory();
        const filtered = !kind || kind === 'all' ? all : all.filter(item => {
            const k = item && (item.kind || item.mode || 'solo');
            if (kind === 'price') return k === 'price';
            if (kind === 'solo') return k === 'solo' || k === 'classic' || k === 'pack';
            return k === kind;
        });
        const items = filtered.slice(offset, offset + limit);
        return { items, hasMore: offset + items.length < filtered.length };
    }

    async function fetchHistoryPage(o, u, { kind = null, limit = 30, offset = 0 } = {}) {
        if (o && u && o.myHistory) {
            try {
                const res = await o.myHistory({ kind: !kind || kind === 'all' ? null : kind, limit, offset });
                return normalizeHistoryRes(res, limit);
            } catch (e) {
                /* fall back to local history */
            }
        }
        return filterLocalHistory(kind, limit, offset);
    }

    function historyRowParts(item) {
        const k = (item && (item.kind || item.mode)) || 'solo';
        let title;
        if (k === 'daily') title = item.challenge_no ? t('history.kind.dailyNo', { no: item.challenge_no }) : t('history.kind.daily');
        else if (k === 'run') title = t('history.kind.run');
        else if (k === 'price') title = t('history.kind.price');
        else if (k === 'live' || k === 'async' || k === 'friends') {
            title = (Array.isArray(item.others) && item.others.length)
                ? item.others.slice(0, 2).join(' & ')
                : (item.title || t('history.kind.friends'));
        } else {
            title = item.pack_title || de(item, 'title') || t('history.kind.solo');
        }

        const total = item.total ?? item.rounds ?? item.card_count ?? item.answered ?? null;
        const correct = item.correct ?? item.placements_correct ?? null;
        const rank = item.rank ?? item.final_rank ?? null;
        const score = item.score ?? 0;

        let mid = '';
        let right = '';
        if (k === 'price' || k === 'run') {
            right = t('history.right', { n: Number(score).toLocaleString() });
        } else {
            if (rank != null && (k === 'live' || k === 'async' || k === 'friends')) {
                mid = t('history.rank', { rank });
            } else if (correct != null && total != null && Number(total) > 0) {
                mid = `${correct}/${total}`;
            }
            right = Number(score).toLocaleString();
        }
        return { label: [title, mid].filter(Boolean).join(' · '), right };
    }

    function historyRowHtml(item) {
        const p = historyRowParts(item);
        return `<div class="hist-row"><span class="hist-lbl">${esc(p.label)}</span><b class="hist-val">${esc(p.right)}</b></div>`;
    }

    function weekMonday(d) {
        const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
        return x;
    }

    function weekLabelFor(iso) {
        const d = iso ? new Date(iso) : new Date();
        if (Number.isNaN(d.getTime())) return '';
        const mon = weekMonday(d);
        const nowMon = weekMonday(new Date());
        const lastMon = new Date(nowMon.getFullYear(), nowMon.getMonth(), nowMon.getDate() - 7);
        if (mon.getTime() === nowMon.getTime()) return t('history.thisWeek');
        if (mon.getTime() === lastMon.getTime()) return t('history.lastWeek');
        const lang = (window.CircI18n && window.CircI18n.lang) || 'en';
        const formatted = mon.toLocaleDateString(lang, { month: 'short', day: 'numeric' });
        return t('history.weekOf', { date: formatted });
    }

    function openHistoryModal(o, u) {
        const FILTERS = ['all', 'daily', 'run', 'price', 'friends', 'solo'];
        const m = document.createElement('div');
        m.className = 'modal';
        m.innerHTML = `<div class="modal-content hist-modal" role="dialog" aria-modal="true" style="display:flex;flex-direction:column;gap:12px">
          <div class="row" style="justify-content:space-between">
            <h2 class="serif" style="font-size:22px;margin:0">${esc(t('history.modalTitle'))}</h2>
            <button class="btn link" data-close style="padding:0 4px">${esc(t('common.close'))}</button>
          </div>
          <div class="chips hist-chips" role="group" aria-label="${esc(t('history.modalTitle'))}">
            ${FILTERS.map(f => `<button class="chip" data-hf="${f}" aria-pressed="${f === 'all'}">${esc(t('history.filter.' + f))}</button>`).join('')}
          </div>
          <div class="hist-modal-list" id="hist-modal-list"><p class="muted" style="text-align:center">…</p></div>
          <button class="btn quiet block hidden" id="hist-load-more" type="button">${esc(t('history.loadMore'))}</button>
        </div>`;
        m.addEventListener('click', e => {
            if (e.target === m || e.target.closest('[data-close]')) m.remove();
        });
        document.body.appendChild(m);

        let kind = 'all', offset = 0, loaded = [], seq = 0;
        const listEl = m.querySelector('#hist-modal-list');
        const moreBtn = m.querySelector('#hist-load-more');

        function renderGroups() {
            if (!loaded.length) {
                listEl.innerHTML = `<p class="muted" style="padding:12px 0;text-align:center">${esc(t('history.empty'))}</p>`;
                return;
            }
            const groups = [];
            let curLbl = null, curItems = [];
            loaded.forEach(item => {
                const lbl = weekLabelFor(item.finished_at || item.played_at || item.created_at || item.date);
                if (lbl !== curLbl) {
                    if (curItems.length) groups.push({ lbl: curLbl, items: curItems });
                    curLbl = lbl;
                    curItems = [item];
                } else {
                    curItems.push(item);
                }
            });
            if (curItems.length) groups.push({ lbl: curLbl, items: curItems });
            listEl.innerHTML = groups.map(g => `
              <div class="hist-group">
                ${g.lbl ? `<div class="label hist-wlbl">${esc(g.lbl)}</div>` : ''}
                <div class="hist-list">${g.items.map(historyRowHtml).join('')}</div>
              </div>`).join('');
        }

        async function loadPage(reset) {
            const mySeq = ++seq;
            if (reset) {
                offset = 0;
                loaded = [];
                listEl.innerHTML = `<p class="muted" style="text-align:center">…</p>`;
                moreBtn.classList.add('hidden');
            }
            moreBtn.disabled = true;
            try {
                const { items, hasMore } = await fetchHistoryPage(o, u, { kind, limit: 25, offset });
                if (mySeq !== seq || !m.isConnected) return;
                loaded = loaded.concat(items || []);
                offset += (items || []).length;
                renderGroups();
                moreBtn.classList.toggle('hidden', !hasMore);
            } finally {
                moreBtn.disabled = false;
            }
        }

        m.querySelectorAll('[data-hf]').forEach(b => b.addEventListener('click', () => {
            kind = b.dataset.hf;
            m.querySelectorAll('[data-hf]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.hf === kind)));
            loadPage(true);
        }));
        moreBtn.addEventListener('click', () => loadPage(false));
        loadPage(true);
        const closeBtn = m.querySelector('[data-close]');
        if (closeBtn) closeBtn.focus();
    }

    const BADGE_ICONS = {
        daily_streak: '🔥',
        perfect_daily: '🖼️',
        signature_spotter: '✍️',
        movement_maker: '🎨',
        photo_finish: '📸',
        storyteller: '📖',
        full_gallery: '🏛️',
        sharp_eye: '👁️',
        going_going_gone: '🔨',
        restorer: '🖌️',
        vernissage_guest: '🥂',
    };

    function badgeListHtml(bs, ach) {
        bs = bs || [];
        ach = ach || [];
        // streak badges come in tiers (7 / 30 / 100): show only the highest
        const top = ach.filter(a => a.key !== 'daily_streak' || !ach.some(x => x.key === 'daily_streak' && x.tier > a.tier));
        return [
            ...top.map(a => `<div class="badge-row"><span class="medal">${BADGE_ICONS[a.key] || '🏅'}</span>
              <span><b>${esc(t('badge.' + a.key + '.name'))}</b><br><span class="note">${esc(t('badge.' + a.key + '.line', { n: a.tier }))}</span></span></div>`),
            ...bs.map(b => `<div class="badge-row"><span class="medal">${MEDALS[b.rank - 1] || '🏅'}</span>
              <span><b>${esc(monthLabel(b.month))}</b> · ${esc(de(b, 'title'))}<br><span class="note">${esc(t('profile.badgeLine', { rank: b.rank, score: Number(b.value).toLocaleString() }))}</span></span></div>`),
        ].join('');
    }

    async function openScoreChallengeSheet(username, displayName, o) {
        const m = sheet(`<h2 class="serif" style="font-size:22px">${esc(t('friends.challengeTitle', { name: displayName }))}</h2>
          <p class="muted" style="font-size:14px">${esc(t('friends.challengePrompt', { name: displayName }))}</p>
          <div id="fr-chal-body"><p class="muted">…</p></div>`);
        const body = m.querySelector('#fr-chal-body');
        try {
            const [d, r, pr] = await Promise.all([
                o.dailySummary ? o.dailySummary().catch(() => null) : Promise.resolve(null),
                o.runSummary ? o.runSummary().catch(() => null) : Promise.resolve(null),
                o.priceSummary ? o.priceSummary().catch(() => null) : Promise.resolve(null),
            ]);
            if (!m.isConnected || !body) return;
            const opts = [];
            if (d && d.me && d.me.score != null) {
                opts.push({ mode: 'daily_score', score: Number(d.me.score), label: t('friends.challengeDaily', { score: Number(d.me.score).toLocaleString() }) });
            }
            if (r && r.best != null) {
                opts.push({ mode: 'run_score', score: Number(r.best), label: t('friends.challengeRun', { score: Number(r.best).toLocaleString() }) });
            }
            const priceBest = pr ? (pr.best ?? pr.best_score) : null;
            if (priceBest != null) {
                opts.push({ mode: 'price_score', score: Number(priceBest), label: t('friends.challengePrice', { score: Number(priceBest).toLocaleString() }) });
            }
            if (!opts.length) {
                body.innerHTML = `<p class="note">${esc(t('friends.noScoreYet'))}</p>`;
                return;
            }
            body.innerHTML = `<div class="fr-sheet-acts">${opts.map((x, idx) =>
                `<button type="button" class="btn quiet block" data-chal-idx="${idx}">${esc(x.label)}</button>`
            ).join('')}</div>`;
            body.querySelectorAll('[data-chal-idx]').forEach(btn => btn.addEventListener('click', async () => {
                const picked = opts[Number(btn.dataset.chalIdx)];
                if (!picked) return;
                body.querySelectorAll('button').forEach(b => { b.disabled = true; });
                try {
                    await o.sendScoreChallenge(username, picked.mode, picked.score);
                    m.remove();
                    toast(t('friends.challengeSent', { name: displayName }));
                } catch (e) {
                    body.querySelectorAll('button').forEach(b => { b.disabled = false; });
                    toast(errText(e));
                }
            }));
        } catch (e) {
            if (body) body.innerHTML = `<p class="note">${esc(errText(e))}</p>`;
        }
    }

    async function openFriendSheet(username, o) {
        o = o || online();
        if (!o || !o.friendProfile) return;
        const m = sheet(`<div id="fr-sheet-body" class="fr-sheet"><p class="muted" style="text-align:center">…</p></div>`);
        const body = m.querySelector('#fr-sheet-body');
        try {
            const res = await o.friendProfile(username);
            if (!m.isConnected || !body) return;
            const uname = (res && res.username) || username;
            const dname = (res && res.display_name) || uname;
            const st = (res && res.stats) || res || {};
            const pct = v => v == null ? '–' : Math.round((Number(v) > 1 ? Number(v) : Number(v) * 100)) + '%';
            const badgesHtml = badgeListHtml(res && res.badges, res && res.achievements);

            body.innerHTML = `
              <div class="fr-sheet-head">
                <span class="avatar" style="width:50px;height:50px;font-size:20px;display:flex;align-items:center;justify-content:center;cursor:default;flex-shrink:0" aria-hidden="true">${esc(dname.slice(0, 1).toUpperCase())}</span>
                <div style="min-width:0">
                  <h2 class="serif" style="font-size:22px;line-height:1.2;margin:0">${esc(dname)}</h2>
                  ${dname !== uname ? `<div class="note">@${esc(uname)}</div>` : ''}
                </div>
              </div>
              <div>
                <div class="label" style="margin-bottom:8px">${esc(t('friends.statsTitle'))}</div>
                <div class="fr-sheet-stats">
                  <div class="stat"><b>${Number(st.games_played ?? 0).toLocaleString()}</b><span>${esc(t('ranks.games'))}</span></div>
                  <div class="stat"><b>${pct(st.accuracy)}</b><span>${esc(t('ranks.accuracy'))}</span></div>
                  <div class="stat"><b>${Number(st.wins ?? 0).toLocaleString()}</b><span>${esc(t('ranks.wins'))}</span></div>
                  <div class="stat"><b>${Number(st.best_streak ?? 0).toLocaleString()}</b><span>${esc(t('ranks.bestStreak'))}</span></div>
                  <div class="stat"><b>${Number(st.daily_streak ?? 0).toLocaleString()}</b><span>${esc(t('ranks.dailyStreak'))}</span></div>
                  <div class="stat"><b>${st.best_run != null ? Number(st.best_run).toLocaleString() : '–'}</b><span>${esc(t('friends.bestRun'))}</span></div>
                  <div class="stat"><b>${st.best_price != null ? Number(st.best_price).toLocaleString() : '–'}</b><span>${esc(t('friends.bestPrice'))}</span></div>
                </div>
              </div>
              <div class="fr-sheet-badges">
                <div class="label">${esc(t('friends.badgesTitle'))}</div>
                ${badgesHtml || `<p class="note" style="margin:0">${esc(t('friends.noBadges'))}</p>`}
              </div>
              <div class="fr-sheet-acts">
                <button type="button" class="btn primary block" data-fr-invite>${esc(t('friends.inviteBtn'))}</button>
                ${o.sendScoreChallenge ? `<button type="button" class="btn quiet block" data-fr-challenge>${esc(t('friends.challengeBtn'))}</button>` : ''}
                <div class="fr-danger-row">
                  <button type="button" class="btn quiet danger" data-fr-remove>${esc(t('friends.remove'))}</button>
                  <button type="button" class="btn quiet danger" data-fr-block>${esc(t('friends.block'))}</button>
                </div>
              </div>`;

            const invBtn = body.querySelector('[data-fr-invite]');
            if (invBtn) invBtn.addEventListener('click', () => {
                m.remove();
                friendsSheet({ preselect: [uname] });
            });
            const chalBtn = body.querySelector('[data-fr-challenge]');
            if (chalBtn) chalBtn.addEventListener('click', () => {
                m.remove();
                openScoreChallengeSheet(uname, dname, o);
            });

            let armedAct = null, armTimer = null;
            const rmBtn = body.querySelector('[data-fr-remove]');
            const blBtn = body.querySelector('[data-fr-block]');
            const resetArm = () => {
                armedAct = null;
                clearTimeout(armTimer);
                armTimer = null;
                if (rmBtn) rmBtn.textContent = t('friends.remove');
                if (blBtn) blBtn.textContent = t('friends.block');
            };
            const handleDanger = async (isBlock, btn) => {
                const actKey = isBlock ? 'block' : 'remove';
                if (armedAct !== actKey) {
                    resetArm();
                    armedAct = actKey;
                    btn.textContent = t(isBlock ? 'friends.confirmBlock' : 'friends.confirmRemove', { name: dname });
                    armTimer = setTimeout(resetArm, 6000);
                    return;
                }
                clearTimeout(armTimer);
                if (rmBtn) rmBtn.disabled = true;
                if (blBtn) blBtn.disabled = true;
                try {
                    await o.removeFriend(uname, isBlock);
                    m.remove();
                    toast(t(isBlock ? 'friends.blocked' : 'friends.removed', { name: dname }));
                    if ($('profile-screen') && $('profile-screen').classList.contains('active')) renderProfile();
                    renderHome();
                } catch (e) {
                    if (rmBtn) rmBtn.disabled = false;
                    if (blBtn) blBtn.disabled = false;
                    resetArm();
                    toast(errText(e));
                }
            };
            if (rmBtn) rmBtn.addEventListener('click', () => handleDanger(false, rmBtn));
            if (blBtn) blBtn.addEventListener('click', () => handleDanger(true, blBtn));
        } catch (e) {
            if (body) body.innerHTML = `<p class="muted">${esc(errText(e))}</p>`;
        }
    }

    async function renderFriendsPanel(o, p, seq) {
        const el = $('pf-friends');
        if (!el || !o) return;
        if (!p || p.is_guest || !p.username) {
            el.innerHTML = `<section class="panel fr-panel">
              <h2 class="label" style="margin:0">${esc(t('friends.cardTitle'))}</h2>
              <p class="note" style="margin:0">${esc(t('friends.needAccount'))}</p>
            </section>`;
            return;
        }
        if (!o.myFriends) return;
        const raw = await o.myFriends().catch(() => null);
        if (seq !== profileSeq) return;
        const { friends, incoming, outgoing } = normalizeFriendsRes(raw);

        el.innerHTML = `<section class="panel fr-panel">
          <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
            <h2 class="label" style="margin:0">${esc(t('friends.cardTitle'))}</h2>
            <button type="button" class="btn quiet fr-copy-btn" id="pf-friend-copy">${esc(t('friends.copyLink'))}</button>
          </div>
          <form class="fr-add-form" id="pf-friend-form">
            <input id="pf-friend-add" class="fr-input" type="text" maxlength="20" autocapitalize="off" autocomplete="off" placeholder="${esc(t('friends.addPlaceholder'))}">
            <button class="btn quiet" type="submit" id="pf-friend-submit">${esc(t('friends.addBtn'))}</button>
          </form>
          ${incoming.length ? `
          <div class="fr-sub">
            <div class="label">${esc(t('friends.incoming'))}</div>
            ${incoming.map(r => `
              <div class="fr-req-row">
                <span class="fr-req-name">${esc(r.displayName)}</span>
                <div class="fr-req-acts">
                  <button type="button" class="btn primary fr-sm-btn" data-fr-acc="${esc(r.username)}">${esc(t('friends.accept'))}</button>
                  <button type="button" class="btn quiet fr-sm-btn" data-fr-dec="${esc(r.username)}">${esc(t('friends.decline'))}</button>
                </div>
              </div>`).join('')}
          </div>` : ''}
          ${friends.length ? `
          <div class="fr-list">
            ${friends.map(f => `
              <button type="button" class="fr-row" data-fr-open="${esc(f.username)}">
                <span class="avatar fr-av" aria-hidden="true">${esc(f.displayName.slice(0, 1).toUpperCase())}</span>
                <span class="fr-row-main"><b>${esc(f.displayName)}</b>${f.displayName !== f.username ? `<small class="note">@${esc(f.username)}</small>` : ''}</span>
                ${f.streak > 0 ? `<span class="fr-streak">🔥 ${f.streak}</span>` : ''}
                <span class="value" aria-hidden="true">›</span>
              </button>`).join('')}
          </div>` : `<p class="note" style="margin:0">${esc(t('friends.listEmpty'))}</p>`}
          ${outgoing.length ? `<p class="note" style="margin:0">${esc(t('friends.outgoing'))}: ${esc(outgoing.map(x => x.username).join(' · '))}</p>` : ''}
        </section>`;

        const copyBtn = $('pf-friend-copy');
        if (copyBtn) copyBtn.addEventListener('click', async () => {
            const url = new URL(location.origin + location.pathname);
            url.searchParams.set('friend', p.username);
            try {
                await navigator.clipboard.writeText(url.toString());
                toast(t('friends.linkCopied'));
            } catch (e) {
                sheet(`<h2 class="serif" style="font-size:20px">${esc(t('friends.copyLink'))}</h2>
                  <textarea class="input" rows="3" readonly style="height:auto;padding:10px">${esc(url.toString())}</textarea>`);
            }
        });

        const form = $('pf-friend-form');
        const addInput = $('pf-friend-add');
        const addSubmit = $('pf-friend-submit');
        if (form && addInput && addSubmit) {
            let busy = false;
            form.addEventListener('submit', async e => {
                e.preventDefault();
                if (busy) return;
                const target = addInput.value.trim();
                if (!target) return;
                busy = true;
                addSubmit.disabled = true;
                try {
                    await o.sendFriendRequest(target);
                    addInput.value = '';
                    toast(t('friends.requestSent', { name: target }));
                    renderFriendsPanel(o, p, seq);
                } catch (err) {
                    toast(errText(err));
                } finally {
                    busy = false;
                    addSubmit.disabled = false;
                }
            });
        }

        el.querySelectorAll('[data-fr-acc], [data-fr-dec]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const accept = btn.hasAttribute('data-fr-acc');
                const uname = accept ? btn.dataset.frAcc : btn.dataset.frDec;
                const row = btn.closest('.fr-req-row');
                const btns = row ? [...row.querySelectorAll('button')] : [btn];
                btns.forEach(b => { b.disabled = true; });
                try {
                    await o.respondFriendRequest(uname, accept);
                    renderFriendsPanel(o, p, seq);
                    renderHome();
                } catch (err) {
                    btns.forEach(b => { b.disabled = false; });
                    toast(errText(err));
                }
            });
        });

        el.querySelectorAll('[data-fr-open]').forEach(btn => {
            btn.addEventListener('click', () => openFriendSheet(btn.dataset.frOpen, o));
        });
    }

    async function renderProfile() {
        const seq = ++profileSeq;
        const box = $('profile-body');
        const o = online();
        const u = await safeUser(o);
        if (seq !== profileSeq) return;
        let p = null;
        if (u) { try { p = cachedProfile = await o.getProfile(); } catch (e) { p = null; } }
        if (seq !== profileSeq) return;
        const theme = themeChoice();

        const account = !o ? `<p class="note">${esc(t('profile.offline'))}</p>`
          : !u ? `
            <section class="panel strong" style="padding:16px;display:flex;flex-direction:column;gap:10px">
              <h2 style="font-size:18px">${esc(t('profile.signedOutTitle'))}</h2>
              <p class="muted" style="font-size:14px">${esc(t('profile.signedOutText'))}</p>
              ${signInButtons()}
            </section>`
          : `
            <div class="row" style="gap:14px">
              <span class="avatar" style="width:56px;height:56px;font-size:22px;display:flex;align-items:center;justify-content:center;cursor:default" aria-hidden="true">${esc((p && p.display_name || '?').slice(0, 1).toUpperCase())}</span>
              <div>
                <h1 class="serif" style="font-size:24px;line-height:1.2">${esc(p ? (!p.is_guest && p.username) || p.display_name : '')}</h1>
                <div class="muted" style="font-size:14px">${esc(p && p.is_guest ? t('profile.guestName') : t('profile.signedInAs'))}</div>
              </div>
            </div>
            ${p && p.is_guest ? `
            <section class="panel strong" style="padding:16px;display:flex;flex-direction:column;gap:10px">
              <h2 style="font-size:17px">${esc(t('profile.guestTitle'))}</h2>
              <p class="muted" style="font-size:14px">${esc(t('profile.guestText'))}</p>
              ${signInButtons()}
            </section>` : ''}
            <section class="panel" style="padding:16px;display:flex;flex-direction:column;gap:10px">
              <label class="label" for="pf-name">${esc(t('profile.yourName'))}</label>
              <div class="row"><input id="pf-name" class="input" maxlength="${p && !p.is_guest ? 20 : 24}" autocapitalize="off" autocomplete="nickname"
                     value="${esc(p ? (p.is_guest ? (isDefaultName(p.display_name) ? '' : p.display_name) : (p.username || suggestUsername(p.display_name))) : '')}">
                <button class="btn quiet" id="pf-name-save">${esc(t('profile.save'))}</button></div>
              <p class="note">${esc(t(p && !p.is_guest ? (p.username ? 'profile.nameHint' : 'profile.nameHintNew') : 'profile.nameHintGuest'))}</p>
            </section>`;

        box.innerHTML = `
          ${account}
          <div id="pf-friends"></div>
          <div id="pf-badges"></div>
          <div id="pf-history"></div>
          <section class="panel list" aria-label="Settings">
            <div><span>${esc(t('profile.appearance'))}</span>
              <span class="seg" role="group" aria-label="${esc(t('profile.appearance'))}">
                ${['system', 'light', 'dark'].map(k => `<button data-theme="${k}" aria-pressed="${theme === k}">${esc(t('profile.theme.' + k))}</button>`).join('')}
              </span></div>
            ${o && o.pushSupported && o.pushSupported() ? `<button id="pf-push"><span>${esc(t('profile.notifications'))}</span>
              <span class="value" id="pf-push-v">…</span></button>` : ''}
            <div><span>${esc(t('profile.language'))}</span>
              <span class="seg" role="group" aria-label="${esc(t('profile.language'))}">
                ${window.CircI18n.languages().map(l => `<button data-lang="${l.code}" aria-pressed="${l.code === window.CircI18n.lang}">${esc(l.name)}</button>`).join('')}
              </span></div>
          </section>
          <section class="panel list" aria-label="More">
            <button id="pf-feedback"><span>${esc(t('profile.feedback'))}</span><span class="value" aria-hidden="true">›</span></button>
            ${isInstalled() ? '' : `<button id="pf-install"><span>${esc(t('install.title'))}</span><span class="value" aria-hidden="true">⤓</span></button>`}
            ${window.CircOnboarding ? `<button id="pf-howto"><span>${esc(t('profile.howTo'))}</span><span class="value" aria-hidden="true">›</span></button>` : ''}
            ${document.querySelector('meta[name="circart-whatsnew"]') ? `<a id="pf-whatsnew" href="${esc(document.querySelector('meta[name="circart-whatsnew"]').content)}"><span>${esc(t('profile.whatsNew'))}</span><span class="value" aria-hidden="true">›</span></a>` : ''}
            <button id="pf-about"><span>${esc(t('profile.about'))}</span><span class="value" aria-hidden="true">›</span></button>
            <a id="pf-privacy" href="${window.CircI18n.lang === 'de' ? 'privacy-de.html' : 'privacy-en.html'}"><span>${esc(t('profile.privacy'))}</span><span class="value" aria-hidden="true">›</span></a>
            <a id="pf-impressum" href="impressum.html"><span>${esc(t('profile.impressum'))}</span><span class="value" aria-hidden="true">›</span></a>
            ${u && o && o.exportMyData ? `<button id="pf-export"><span>${esc(t('profile.export'))}</span><span class="value" aria-hidden="true">⤓</span></button>` : ''}
            ${u ? `<button id="pf-signout"><span>${esc(t('profile.signOut'))}</span></button>
                   <button id="pf-delete" class="danger"><span>${esc(deleteArmed ? t('profile.deleteConfirm') : t('profile.delete'))}</span></button>` : ''}
          </section>`;
        wireProfile(o);
        if (u && o) renderFriendsPanel(o, p, seq).catch(() => {});
        if (u && o.myBadges) Promise.all([o.myBadges().catch(() => []), o.myAchievements ? o.myAchievements().catch(() => []) : []]).then(([bs, ach]) => {
            if (seq !== profileSeq) return;
            const el = $('pf-badges');
            bs = bs || []; ach = ach || [];
            if (!el || (!bs.length && !ach.length)) return;
            el.innerHTML = `<section class="panel" style="padding:14px;display:flex;flex-direction:column;gap:8px">
              <h2 class="label">${esc(t('profile.badges'))}</h2>
              ${badgeListHtml(bs, ach)}
            </section>`;
        }).catch(() => {});

        fetchHistoryPage(o, u, { kind: null, limit: 3, offset: 0 }).then(({ items }) => {
            if (seq !== profileSeq) return;
            const el = $('pf-history');
            if (!el || !items || !items.length) return;
            el.innerHTML = `<section class="panel hist-card">
              <h2 class="label" style="margin:0">${esc(t('history.title'))}</h2>
              <div class="hist-list">${items.slice(0, 3).map(historyRowHtml).join('')}</div>
              <button class="btn quiet block" type="button" id="pf-history-all">${esc(t('history.seeAll'))}</button>
            </section>`;
            const allBtn = $('pf-history-all');
            if (allBtn) allBtn.addEventListener('click', () => openHistoryModal(o, u));
        }).catch(() => {});
    }

    function signInButtons() {
        return `
          <button class="btn outline block" id="pf-google">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M16.5 12H12"/></svg>
            ${esc(t('profile.google'))}</button>
          <div id="pf-email-box" class="hidden" style="display:flex;flex-direction:column;gap:8px">
            <label class="note" for="pf-email">${esc(t('profile.email'))}</label>
            <div class="row"><input id="pf-email" class="input" type="email" autocomplete="email" placeholder="${esc(t('profile.emailPlaceholder'))}">
              <button class="btn quiet" id="pf-email-send">${esc(t('profile.emailSend'))}</button></div>
            <div id="pf-code-box" class="hidden" style="display:flex;flex-direction:column;gap:8px">
              <p class="note" id="pf-code-note" role="status"></p>
              <label class="note" for="pf-code">${esc(t('profile.code'))}</label>
              <div class="row"><input id="pf-code" class="input" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="123456">
                <button class="btn quiet" id="pf-code-send">${esc(t('profile.codeSend'))}</button></div>
            </div>
          </div>
          <button class="btn link" id="pf-email-toggle">${esc(t('profile.email'))}</button>
          <p class="note" style="text-align:center;margin:0">${esc(t('profile.privacyNote'))} <a href="${window.CircI18n.lang === 'de' ? 'privacy-de.html' : 'privacy-en.html'}">${esc(t('profile.privacy'))}</a></p>`;
    }

    function wireProfile(o) {
        const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
        // one tap at a time: a second tap while the first is still busy is ignored (no double emails or saves)
        const guard = fn => { let busy = false; return async () => { if (busy) return; busy = true; try { await fn(); } catch (e) { toast(errText(e)); } finally { busy = false; } }; };

        document.querySelectorAll('#profile-body [data-lang]').forEach(b => b.addEventListener('click', () => {
            window.CircI18n.setLanguage(b.dataset.lang);
            syncPushLang();
            renderReportHint();
            renderProfile();
        }));
        document.querySelectorAll('#profile-body .seg button[data-theme]').forEach(b => b.addEventListener('click', () => {
            store.set(THEME_KEY, b.dataset.theme);
            applyTheme(b.dataset.theme);
            renderProfile();
        }));
        on('pf-feedback', openFeedback);
        if ($('pf-push')) {
            o.pushOn().then(v => { if ($('pf-push-v')) $('pf-push-v').textContent = t(v ? 'profile.notifOn' : 'profile.notifOff'); }).catch(() => {});
            on('pf-push', () => notifSheet(renderProfile));
        }
        on('pf-about', showAbout);
        on('pf-export', guard(async () => {
            const data = await o.exportMyData();
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
            const a = document.createElement('a');
            a.href = url; a.download = 'circart-my-data.json';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        }));
        on('pf-howto', () => window.CircOnboarding && window.CircOnboarding.show());
        on('pf-install', async () => {
            if (installEvt) {
                const ev = installEvt; installEvt = null;
                try { await ev.prompt(); } catch (e) { toast(installHowTo()); }
                return;
            }
            const m = sheet(`<h2 class="serif" style="font-size:22px">${esc(t('install.title'))}</h2>
              <p class="muted" style="font-size:15px">${esc(installHowTo())}</p>`);
            return m;
        });
        if (!o) return;
        on('pf-google', guard(() => o.signInWithGoogle()));
        on('pf-email-toggle', () => { $('pf-email-box').classList.remove('hidden'); $('pf-email-toggle').classList.add('hidden'); $('pf-email').focus(); });
        // email sign-in: send a code (and link), then type the code here.
        // The request is remembered for an hour, so the code field is still there when
        // you come back from the mail app, even if the phone reloaded the page (Admin, 1 Dec).
        const PENDING_KEY = 'circart-email-pending';
        const readPending = () => { try { const p = JSON.parse(store.get(PENDING_KEY) || 'null'); return p && Date.now() - p.at < 3600e3 ? p : null; } catch (e) { return null; } };
        const showCodeBox = p => {
            if (!$('pf-code-box')) return;
            $('pf-email-box').classList.remove('hidden');
            $('pf-email-toggle').classList.add('hidden');
            $('pf-email').value = p.email;
            $('pf-code-note').textContent = t(p.mode === 'existing' ? 'profile.codeSentExisting' : 'profile.codeSent');
            $('pf-code-box').classList.remove('hidden');
            $('pf-email-send').textContent = t('profile.emailResend');
        };
        let pending = readPending();
        if (pending) showCodeBox(pending);
        on('pf-email-send', guard(async () => {
            const email = $('pf-email').value.trim();
            const mode = await o.signInWithEmail(email);
            pending = { email, mode, at: Date.now() };
            store.set(PENDING_KEY, JSON.stringify(pending));
            showCodeBox(pending);
            $('pf-code').focus();
        }));
        on('pf-code-send', guard(async () => {
            const p = pending || readPending();
            if (!p) return;
            const r = await o.verifyEmailCode(p.email, $('pf-code').value, p.mode);
            try { localStorage.removeItem(PENDING_KEY); } catch (e) { /* ignore */ }
            pending = null;
            cachedProfile = null;
            toast(t(r && r.moved && r.moved.moved ? 'profile.signedInMoved' : 'profile.signedIn'));
            renderProfile();
        }));
        const codeInput = $('pf-code');
        if (codeInput) codeInput.addEventListener('keydown', e => { if (e.key === 'Enter') $('pf-code-send').click(); });
        // one name for everything: for accounts it is the username (leaderboards) and the name in games
        on('pf-name-save', guard(async () => {
            const v = $('pf-name').value.trim();
            const pr = cachedProfile;
            if (pr && !pr.is_guest) await o.updateProfile({ username: v, displayName: v });
            else await o.updateProfile({ displayName: v });
            cachedProfile = null; toast(t('profile.saved')); renderProfile();
        }));
        on('pf-signout', guard(async () => {
            deleteArmed = false;
            clearTimeout(deleteTimer);
            deleteTimer = null;
            await o.signOut();
            cachedProfile = null;
            renderProfile();
        }));
        on('pf-delete', guard(async () => {
            if (!deleteArmed) {
                deleteArmed = true;
                clearTimeout(deleteTimer);
                deleteTimer = setTimeout(() => {
                    deleteArmed = false;
                    deleteTimer = null;
                    const btn = $('pf-delete');
                    const span = btn && btn.querySelector('span');
                    if (span) span.textContent = t('profile.delete');
                    else if ($('profile-screen') && $('profile-screen').classList.contains('active')) renderProfile();
                }, 8000);
                renderProfile();
                return;
            }
            deleteArmed = false;
            clearTimeout(deleteTimer);
            deleteTimer = null;
            await o.deleteAccount();
            cachedProfile = null;
            renderProfile();
        }));
    }

    function showAbout() {
        const m = document.createElement('div');
        m.className = 'modal';
        m.innerHTML = `<div class="modal-content" role="dialog" aria-modal="true" aria-labelledby="about-h">
            <h2 id="about-h">${esc(t('about.title'))}</h2><p>${esc(t('about.text'))}</p>
            <div class="modal-actions"><button class="primary-btn small-btn">${esc(t('about.close'))}</button></div></div>`;
        m.addEventListener('click', e => { if (e.target === m || e.target.tagName === 'BUTTON') m.remove(); });
        document.body.appendChild(m);
        m.querySelector('button').focus();
    }

    // ─── feedback: save to the database, copy box + Imprint as the fallback ────────────
    let reportCtx = null;

    function resetFeedback() {
        const fb = $('report-fallback'), ft = $('report-fallback-text'), cb = $('report-copy-btn'), rt = $('report-text');
        if (fb) fb.classList.add('hidden');
        if (ft) ft.value = '';
        if (cb) cb.textContent = t('feedback.copy');
        if (rt) rt.value = '';
    }

    function closeFeedback() {
        const modal = $('report-modal');
        if (modal) modal.classList.add('hidden');
        resetFeedback();
        reportCtx = null;
    }

    function renderReportHint() {
        const hint = $('report-hint');
        if (!hint) return;
        const tpl = t('feedback.hint');
        const parts = tpl.split('{privacy}');
        const a = document.createElement('a');
        a.href = window.CircI18n.lang === 'de' ? 'privacy-de.html' : 'privacy-en.html';
        a.textContent = t('feedback.privacyLink');
        hint.textContent = '';
        hint.appendChild(document.createTextNode(parts[0]));
        hint.appendChild(a);
        if (parts.length > 1) hint.appendChild(document.createTextNode(parts.slice(1).join('')));
    }

    // opts.image: the picture the report is about (from the enlarged view), opts.topic: preselected topic
    function openFeedback(opts) {
        resetFeedback();
        renderReportHint();
        opts = (opts && !(opts instanceof Event)) ? opts : {};
        const inGame = $('game-online-screen') && $('game-online-screen').classList.contains('active');
        reportCtx = (inGame && window.CircGame && window.CircGame.reportContext) ? window.CircGame.reportContext() : null;
        if (opts.image) reportCtx = Object.assign({ revealed: false }, reportCtx || {}, { image: opts.image });
        if (opts.topic && $('report-topic')) $('report-topic').value = opts.topic;
        const ctxBox = $('report-card-context'), ctxSum = $('report-card-summary');
        if (reportCtx && (reportCtx.revealed || reportCtx.round != null || reportCtx.image) && ctxBox && ctxSum) {
            ctxSum.textContent = reportCtx.revealed
                ? ([reportCtx.title, reportCtx.artist, reportCtx.year].filter(Boolean).join(' · ') || t('feedback.currentCard'))
                : t('feedback.currentCard');
            ctxBox.classList.remove('hidden');
        } else if (ctxBox) {
            ctxBox.classList.add('hidden');
        }
        const modal = $('report-modal');
        if (modal) modal.classList.remove('hidden');
        if ($('report-text')) $('report-text').focus();
    }

    function buildReportEmailBody(text, topic, ctx) {
        const lines = [text, '', '---', 'Topic: ' + topic];
        if (ctx) {
            if (ctx.revealed) {
                if (ctx.title) lines.push('Card: ' + ctx.title);
                if (ctx.artist) lines.push('Artist: ' + ctx.artist);
                if (ctx.year != null) lines.push('Year: ' + ctx.year);
                if (ctx.movement) lines.push('Movement: ' + ctx.movement);
                if (ctx.medium) lines.push('Medium: ' + ctx.medium);
                if (ctx.location) lines.push('Location: ' + ctx.location);
                if (ctx.sourceId) lines.push('Card ID: ' + ctx.sourceId);
            }
            if (ctx.round != null && ctx.total != null) lines.push('Round: ' + ctx.round + ' of ' + ctx.total);
        }
        try { lines.push('Page: ' + (window.location.origin ? window.location.origin + window.location.pathname : window.location.pathname)); } catch (e) { /* ignore */ }
        return lines.join('\r\n');
    }

    function setupFeedback() {
        const modal = $('report-modal');
        if (!modal) return;
        renderReportHint();
        const cancel = $('cancel-report-btn'), send = $('send-report-btn'), copyBtn = $('report-copy-btn');
        if (cancel) cancel.addEventListener('click', closeFeedback);
        modal.addEventListener('click', e => { if (e.target === modal) closeFeedback(); });
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
                e.stopPropagation();
                closeFeedback();
            }
        }, true);

        if (send) {
            let busy = false;
            send.addEventListener('click', async () => {
                if (busy) return;
                const text = ($('report-text') ? $('report-text').value : '').trim();
                if (!text) { toast(t('feedback.empty')); return; }
                const topic = $('report-topic') ? $('report-topic').value : 'Something else';
                const o = online();
                if (o) {
                    busy = true;
                    send.disabled = true;
                    try {
                        // everything that identifies the card goes along (the server resolves game + position
                        // or the picture to the card); nothing is shown to the player before the reveal
                        const imgName = reportCtx && reportCtx.image ? String(reportCtx.image).split('?')[0].split('/').slice(-2).join('/') : null;
                        await o.sendFeedback(topic, text, (reportCtx && reportCtx.sourceId) || null, {
                            round: reportCtx ? reportCtx.round : null,
                            game: reportCtx ? reportCtx.game || null : null,
                            position: reportCtx ? reportCtx.position || null : null,
                            kind: reportCtx ? reportCtx.kind || null : null,
                            image: imgName,
                            screen: document.querySelector('.screen.active') ? document.querySelector('.screen.active').id : null,
                            page: location.pathname,
                            ua: navigator.userAgent.slice(0, 200),
                        });
                        closeFeedback();
                        toast(t('feedback.sent'));
                        return;
                    } catch (err) {
                        /* fall back to email below */
                    } finally {
                        busy = false;
                        send.disabled = false;
                    }
                }
                let subject = 'CIRCArt feedback: ' + topic;
                if (reportCtx && reportCtx.revealed && reportCtx.title) subject += ' \u2014 ' + reportCtx.title;
                const body = buildReportEmailBody(text, topic, reportCtx);
                if ($('report-fallback-text')) $('report-fallback-text').value = 'Subject: ' + subject + '\r\n\r\n' + body;
                if ($('report-fallback')) $('report-fallback').classList.remove('hidden');
            });
        }

        if (copyBtn) {
            copyBtn.addEventListener('click', async () => {
                const ft = $('report-fallback-text');
                if (!ft) return;
                try {
                    await navigator.clipboard.writeText(ft.value);
                    copyBtn.textContent = t('feedback.copied');
                } catch (e) {
                    ft.select();
                    copyBtn.textContent = t('feedback.copyManual');
                }
            });
        }
    }

    // ─── tap a painting to see it large (task 36) ─────────────────────────
    // Every card image opens the zoom window (#zoom-modal). On top of it:
    // pinch or double-tap to zoom, drag to look around, a tap closes it (when
    // not zoomed in), and so do ✕, Escape and the back swipe (setupBack).
    // A picture that fails to load (a dropped connection, a hiccup in the image
    // cache) gets two more tries instead of staying blank. Bug of 21 Nov: a card
    // stayed empty during a run, but showed when opened fullscreen, because the
    // fullscreen view asked for the same picture again. "?r=" skips the cached
    // failure; the site ignores it.
    document.addEventListener('error', e => {
        const img = e.target;
        if (!(img instanceof HTMLImageElement) || !img.src || img.src.startsWith('data:')) return;
        const tries = Number(img.dataset.retry || 0);
        if (tries >= 2) return;
        img.dataset.retry = String(tries + 1);
        setTimeout(() => {
            if (!img.isConnected) return;
            const u = new URL(img.src, location.href);
            u.searchParams.set('r', String(tries + 1));
            img.src = u.href;
        }, 700 * (tries + 1));
    }, true);

    const ZOOM_SEL = '.zoomable-img, .go-art img, .go-tl img, .go-story img, .go-bonus-art, .hcard-thumb';
    function setupZoom() {
        const modal = $('zoom-modal'), img = $('zoomed-image'), x = $('close-zoom-btn');
        if (!modal || !img) return;
        if (x) {
            x.setAttribute('role', 'button');
            x.setAttribute('tabindex', '0');
            x.setAttribute('aria-label', t('common.close'));
        }
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        // report a problem with this picture: the picture goes along with the report (Admin, 17 Dec)
        if (!$('zoom-report-btn')) {
            const rb = document.createElement('button');
            rb.id = 'zoom-report-btn'; rb.type = 'button'; rb.className = 'zoom-report';
            rb.textContent = t('feedback.reportPicture');
            rb.addEventListener('click', e => {
                e.stopPropagation();
                const src = img.currentSrc || img.src;
                if (x) x.click(); else modal.classList.add('hidden');
                openFeedback({ image: src, topic: 'Image problem' });
            });
            ['pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach(ev => rb.addEventListener(ev, e => e.stopPropagation()));
            modal.appendChild(rb);
        }
        if (!$('zoom-like-wrap')) {
            const lw = document.createElement('div');
            lw.id = 'zoom-like-wrap'; lw.className = 'zoom-like';
            ['pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach(ev => lw.addEventListener(ev, e => e.stopPropagation()));
            modal.appendChild(lw);
            new MutationObserver(() => {
                if (modal.classList.contains('hidden')) return;
                lw.innerHTML = likeButton({ img: img.currentSrc || img.src });
                loadLikes();
            }).observe(modal, { attributes: true, attributeFilter: ['class'] });
        }
        const Z = { s: 1, x: 0, y: 0 };
        const pts = new Map();
        let pinch = null, pan = null, down = null, lastTap = null, tapTimer = 0;
        const isOpen = () => !modal.classList.contains('hidden');
        const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

        function apply() {
            const W = modal.clientWidth, H = modal.clientHeight;
            const mx = Math.max(0, (img.offsetWidth * Z.s - W) / 2), my = Math.max(0, (img.offsetHeight * Z.s - H) / 2);
            Z.x = clamp(Z.x, -mx, mx); Z.y = clamp(Z.y, -my, my);
            if (Z.s <= 1.001) { Z.s = 1; Z.x = 0; Z.y = 0; }
            img.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`;
            modal.classList.toggle('zoomed', Z.s > 1);
        }
        // zoom to scale ns, keeping the point under (px, py) where it is
        function zoomAt(px, py, ns) {
            ns = clamp(ns, 1, 5);
            const r = modal.getBoundingClientRect();
            const ax = px - (r.left + r.width / 2), ay = py - (r.top + r.height / 2);
            Z.x = ax - (ax - Z.x) * ns / Z.s;
            Z.y = ay - (ay - Z.y) * ns / Z.s;
            Z.s = ns;
            apply();
        }
        function reset() { Z.s = 1; Z.x = 0; Z.y = 0; pts.clear(); pinch = pan = down = lastTap = null; clearTimeout(tapTimer); apply(); }
        function open(src, alt) {
            reset();
            img.src = src;
            img.alt = alt || '';
            modal.classList.remove('hidden');
            if (x) x.focus({ preventScroll: true });
        }
        function close() { reset(); modal.classList.add('hidden'); }

        // open: catch the tap before app.js's own handler on <body>
        document.addEventListener('click', e => {
            const el = e.target;
            if (modal.contains(el)) {
                // inside the window we decide (app.js would close on any backdrop tap)
                if (x && x.contains(el)) { e.stopPropagation(); close(); }
                else e.stopPropagation();
                return;
            }
            if (!(el instanceof HTMLImageElement) || !el.matches(ZOOM_SEL)) return;
            if (el.closest('button, a, .gp-secret') || !el.currentSrc && !el.src) return;
            e.preventDefault();
            e.stopPropagation();
            open(el.currentSrc || el.src, el.alt);
        }, true);
        if (x) x.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); close(); } });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); } }, true);

        const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
        modal.addEventListener('pointerdown', e => {
            if (x && x.contains(e.target)) return;
            try { modal.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            modal.classList.add('gesturing');
            if (pts.size === 1) { down = { x: e.clientX, y: e.clientY, t: Date.now() }; pan = { x: e.clientX, y: e.clientY }; }
            if (pts.size === 2) { const m = mid(); pinch = { d: m.d, s: Z.s, mx: m.x, my: m.y }; down = null; pan = null; }
        });
        modal.addEventListener('pointermove', e => {
            if (!pts.has(e.pointerId)) return;
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pinch && pts.size >= 2) {
                const m = mid();
                Z.x += m.x - pinch.mx; Z.y += m.y - pinch.my;
                pinch.mx = m.x; pinch.my = m.y;
                zoomAt(m.x, m.y, pinch.s * m.d / pinch.d);
            } else if (pan && pts.size === 1) {
                if (Z.s > 1) { Z.x += e.clientX - pan.x; Z.y += e.clientY - pan.y; apply(); }
                pan = { x: e.clientX, y: e.clientY };
            }
        });
        const up = e => {
            if (!pts.has(e.pointerId)) return;
            pts.delete(e.pointerId);
            if (pts.size === 1) { const p = [...pts.values()][0]; pan = { x: p.x, y: p.y }; pinch = null; }
            if (pts.size) return;
            modal.classList.remove('gesturing');
            pinch = null; pan = null;
            const d = down; down = null;
            if (e.type !== 'pointerup' || !d || Date.now() - d.t > 350 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) return;
            // a tap: two quick taps zoom in / out, one tap closes (unless zoomed in)
            if (lastTap && Date.now() - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
                clearTimeout(tapTimer); lastTap = null;
                if (Z.s > 1) { Z.s = 1; apply(); } else zoomAt(e.clientX, e.clientY, 2.5);
                return;
            }
            lastTap = { x: e.clientX, y: e.clientY, t: Date.now() };
            clearTimeout(tapTimer);
            tapTimer = setTimeout(() => { lastTap = null; if (Z.s === 1 && isOpen()) close(); }, 320);
        };
        modal.addEventListener('pointerup', up);
        modal.addEventListener('pointercancel', up);
        modal.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Z.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2)); }, { passive: false });
        modal.addEventListener('gesturestart', e => e.preventDefault());   // iOS: no page zoom behind the window
        modal.addEventListener('dragstart', e => e.preventDefault());
        // the back swipe clicks ✕ (setupBack); app.js hides the window, we reset the zoom
        new MutationObserver(() => { if (!isOpen() && Z.s !== 1) reset(); }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    }

    // ─── public shell API & start ─────────────────────────────────────────
    let serverSeen = new Set(), seenSeq = 0;
    function refreshServerSeen(o) {
        const seq = ++seenSeq;
        if (!o) { serverSeen = new Set(); return; }
        o.recentlySeen(24).then(ids => {
            if (seq !== seenSeq) return;
            serverSeen = ids ? new Set(ids) : new Set();
        }).catch(() => {});
    }

    // ─── notifications: settings sheet, daily reminder ask, game ask ──────────
    const REMIND_HOURS = [7, 9, 13, 18, 20];
    const REMIND_ASKED = 'circart-remind-asked';
    const hourLabel = h => String(h).padStart(2, '0') + ':00';
    // iPadOS reports itself as a Mac, so check for touch too
    const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    // browsers built into other apps (Instagram, WhatsApp, TikTok, …) can't show notifications
    const inAppBrowser = () => /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Snapchat|musical_ly|TikTok|BytedanceWebview|Line\/|LinkedInApp|Pinterest|; wv\)/i.test(navigator.userAgent);
    // why notifications can't be switched on here, as a text key (null = they can)
    function pushHint(o) {
        if (inAppBrowser()) return isIOS() ? 'push.inappIos' : 'push.inapp';
        if (!o.pushSupported() && isIOS()) return 'push.iphone';
        return null;
    }

    async function syncPushLang() {
        const o = online();
        try {
            if (!o || !o.pushSupported || !(await o.pushOn())) return;
            const s = await o.pushSettings();
            if (s && s.daily_hour != null) await o.setPushSettings(null, null, s.daily_hour, window.CircI18n.lang);
        } catch (e) { /* best effort */ }
    }

    async function notifSheet(after) {
        const o = online();
        if (!o) return;
        const on = await o.pushOn().catch(() => false);
        let st = { turns: true, invites: true, daily_hour: null };
        if (on) { try { st = Object.assign(st, await o.pushSettings()); } catch (e) { /* defaults */ } }
        const seg = (name, items, cur) => `<span class="seg" role="group" data-set="${name}">${items.map(([v, l]) =>
            `<button data-v="${v}" aria-pressed="${String(v) === String(cur)}">${esc(l)}</button>`).join('')}</span>`;
        const onOff = [['1', t('profile.notifOn')], ['0', t('profile.notifOff')]];
        const m = sheet(`<h2 class="serif" style="font-size:22px">${esc(t('notif.title'))}</h2>
          ${on ? `<div class="list" style="display:flex;flex-direction:column;gap:14px">
              <div class="row" style="justify-content:space-between;gap:10px"><span>${esc(t('notif.turns'))}</span>${seg('turns', onOff, st.turns ? '1' : '0')}</div>
              <div class="row" style="justify-content:space-between;gap:10px"><span>${esc(t('notif.invites'))}</span>${seg('invites', onOff, st.invites ? '1' : '0')}</div>
              <div style="display:flex;flex-direction:column;gap:8px"><span>${esc(t('notif.daily'))}</span>
                ${seg('daily', [['', t('notif.dailyOff')]].concat(REMIND_HOURS.map(h => [h, hourLabel(h)])), st.daily_hour == null ? '' : st.daily_hour)}</div>
            </div>
            <button class="btn link" data-act="alloff">${esc(t('notif.allOff'))}</button>`
          : `<p class="muted" style="font-size:14px">${esc(t('notif.offText'))}</p>
            <button class="btn primary block" data-act="turnon">${esc(t('notif.turnOn'))}</button>`}`);
        const save = async () => {
            await o.setPushSettings(st.turns, st.invites, st.daily_hour, window.CircI18n.lang);
            toast(t('notif.saved'));
        };
        m.querySelectorAll('[data-set] button').forEach(b => b.addEventListener('click', async () => {
            const set = b.closest('[data-set]');
            set.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
            const k = set.dataset.set, v = b.dataset.v;
            if (k === 'daily') st.daily_hour = v === '' ? null : Number(v);
            else st[k] = v === '1';
            try { await save(); } catch (e) { toast(errText(e)); }
        }));
        const act = m.querySelector('[data-act]');
        if (act) act.addEventListener('click', async () => {
            try {
                if (act.dataset.act === 'turnon') await o.enablePush();
                else await o.disablePush();
                m.remove();
                if (after) after();
                if (act.dataset.act === 'turnon') notifSheet(after);
            } catch (e) { toast(errText(e)); }
        });
    }

    // once per device, right after the first finished daily
    async function askDailyReminder() {
        const o = online();
        if (!o || !o.pushSupported) return;
        // 'never' = never ask again; a timestamp = "not now", ask again after a week
        const asked = store.get(REMIND_ASKED);
        if (asked === 'never' || (asked && Date.now() - Number(asked) < 7 * 864e5) || (asked && isNaN(Number(asked)))) return;
        const hint = pushHint(o);
        if (hint) {
            store.set(REMIND_ASKED, 'never');
            sheet(`<h2 class="serif" style="font-size:22px">${esc(t('remind.title'))}</h2>
                <p class="muted" style="font-size:14px">${esc(t(hint))}</p>`);
            return;
        }
        if (!o.pushSupported()) return;
        if (o.pushPermission() === 'denied') return;
        try { const s = (await o.pushOn()) ? await o.pushSettings() : null; if (s && s.daily_hour != null) return; } catch (e) { /* ask anyway */ }
        store.set(REMIND_ASKED, String(Date.now()));
        let hour = 18;
        const m = sheet(`<h2 class="serif" style="font-size:22px">${esc(t('remind.title'))}</h2>
          <p class="muted" style="font-size:14px">${esc(t('remind.text'))}</p>
          <span class="seg" role="group" aria-label="${esc(t('notif.daily'))}" style="align-self:center">${REMIND_HOURS.map(h =>
              `<button data-h="${h}" aria-pressed="${h === hour}">${hourLabel(h)}</button>`).join('')}</span>
          <button class="btn primary block" data-act="yes">${esc(t('remind.yes'))}</button>
          <button class="btn quiet block" data-close>${esc(t('remind.no'))}</button>
          <button class="btn link" data-act="never">${esc(t('remind.never'))}</button>`);
        const close = m.querySelector('.modal-content > [data-close]:last-child');
        if (close) close.remove();
        m.querySelector('[data-act="never"]').addEventListener('click', () => { store.set(REMIND_ASKED, 'never'); m.remove(); });
        m.querySelectorAll('[data-h]').forEach(b => b.addEventListener('click', () => {
            hour = Number(b.dataset.h);
            m.querySelectorAll('[data-h]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        }));
        m.querySelector('[data-act="yes"]').addEventListener('click', async () => {
            try {
                await o.enablePush();
                await o.setPushSettings(null, null, hour, window.CircI18n.lang);
                m.remove();
                toast(t('remind.done', { time: hourLabel(hour) }));
            } catch (e) { toast(errText(e)); }
        });
    }

    // a game with friends over several days: ask for notifications once per game
    async function askGamePush(gameId) {
        const o = online();
        if (!o || !o.pushSupported || !gameId) return;
        const key = 'circart-push-game-' + gameId;
        if (store.get(key)) return;
        const hint = pushHint(o);
        if (!o.pushSupported() && !hint) return;
        if (!hint && o.pushPermission() === 'denied') return;
        if (!hint && await o.pushOn().catch(() => false)) return;
        store.set(key, '1');
        const m = sheet(`<h2 class="serif" style="font-size:22px">${esc(t('push.gameTitle'))}</h2>
          <p class="muted" style="font-size:14px">${esc(hint ? t(hint) : t('push.gameText'))}</p>
          ${hint ? '' : `<button class="btn primary block" data-act="on">${esc(t('push.on'))}</button>`}`);
        const close = m.querySelector('[data-close]');
        if (close) close.textContent = t('push.later');
        const b = m.querySelector('[data-act="on"]');
        if (b) b.addEventListener('click', async () => {
            try { await o.enablePush(); m.remove(); toast(t('push.done')); }
            catch (e) { toast(errText(e)); }
        });
    }

    // back from Google with "this Google account already has a CIRCArt account":
    // one tap signs in to it (guest games from this device come along)
    function askGoogleSwitch() {
        const o = online();
        if (!o || !o.googleExistsPending || !o.googleExistsPending()) return;
        const m = sheet(`<h2 class="serif" style="font-size:22px">${esc(t('google.existsTitle'))}</h2>
          <p class="muted" style="font-size:14px">${esc(t('google.existsText'))}</p>
          <button class="btn primary block" data-act="google">${esc(t('profile.google'))}</button>`);
        m.querySelector('[data-act="google"]').addEventListener('click', () => {
            o.continueWithGoogle().catch(e => toast(errText(e)));
        });
    }

    window.CircLikes = { button: likeButton, load: loadLikes, isLiked };

    window.CircShell = {
        askDailyReminder, askGamePush,
        // Finished solo/price game → saved locally + queued for signed-in players.
        soloGameFinished(game) {
            pushLocalHistory(game);
            const o = online();
            if (o && game && game.cards && game.cards.length > 1) o.saveSoloGame(game);
        },
        // Cards this player saw on any device in the last day (artline ids).
        serverSeen: () => serverSeen,
        soloRounds: () => selectedRounds,
        loadDeck,
        openFeedback,
        showTab,
        toast,
        t,
    };

    async function handleFriendLink(username, o) {
        if (!/^[A-Za-z0-9_.]{3,20}$/.test(username)) {
            toast(t('err.username_invalid'));
            return;
        }
        const u = await safeUser(o);
        const p = u ? await o.getProfile().catch(() => null) : null;
        if (!u || !p || p.is_guest || !p.username) {
            showTab('profile');
            sheet(`<h2 class="serif" style="font-size:22px">${esc(t('friends.linkConfirmTitle', { name: username }))}</h2>
              <p class="muted" style="font-size:14px">${esc(t('friends.linkSignIn', { name: username }))}</p>`);
            return;
        }
        if (p.username.toLowerCase() === username.toLowerCase()) {
            toast(t('friends.linkSelf'));
            return;
        }
        const m = sheet(`
          <h2 class="serif" style="font-size:22px">${esc(t('friends.linkConfirmTitle', { name: username }))}</h2>
          <p class="muted" style="font-size:14px">${esc(t('friends.linkConfirmText', { name: username }))}</p>
          <button type="button" class="btn primary block" id="fr-link-send">${esc(t('friends.linkSend'))}</button>`);
        const sendBtn = m.querySelector('#fr-link-send');
        if (sendBtn) sendBtn.addEventListener('click', async () => {
            sendBtn.disabled = true;
            try {
                await o.sendFriendRequest(username);
                m.remove();
                toast(t('friends.requestSent', { name: username }));
                if ($('profile-screen') && $('profile-screen').classList.contains('active')) renderProfile();
            } catch (e) {
                sendBtn.disabled = false;
                toast(errText(e));
            }
        });
    }

    // ─── start ────────────────────────────────────────────────────────────
    function init() {
        window.CircI18n.apply();
        document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
        $('home-avatar').addEventListener('click', () => showTab('profile'));
        document.querySelectorAll('#round-chips .chip').forEach(c => c.addEventListener('click', () => {
            const n = Number(c.dataset.rounds);
            if (!VALID_ROUNDS.includes(n)) return;
            selectedRounds = n;
            store.set(ROUNDS_KEY, String(n));
            document.querySelectorAll('#round-chips .chip').forEach(b => {
                b.setAttribute('aria-pressed', String(Number(b.dataset.rounds) === selectedRounds));
            });
        }));
        $('start-btn').addEventListener('click', () => window.CircGame.openSolo({
            rounds: selectedRounds,
            addPacks: window.CircPacks && window.CircPacks.soloPicks ? window.CircPacks.soloPicks() : [],
        }));
        if ($('back-to-menu-btn')) $('back-to-menu-btn').addEventListener('click', () => showTab('play'));
        if ($('go-flag')) $('go-flag').addEventListener('click', openFeedback);
        setupFeedback();

        new MutationObserver(syncTabs).observe($('app'), { subtree: true, attributes: true, attributeFilter: ['class'] });
        document.querySelectorAll('#gallery-seg [data-gview]').forEach(b => b.addEventListener('click', () => setGalleryView(b.dataset.gview)));
        setupBack();
        setupZoom();
        syncTabs();
        renderHome();
        askGoogleSwitch();
        // first visit: a short "how to play" (once per device, never over an invite link)
        setTimeout(() => { if (window.CircOnboarding) window.CircOnboarding.maybeShow(); }, 600);

        document.addEventListener('circart:auth', e => {
            // only real sign-in changes redraw everything; "account updated" (e.g. the email
            // language saved while asking for a code) and token refreshes must not (Admin, 1 Dec)
            const ev = e && e.detail && e.detail.event;
            if (ev === 'USER_UPDATED' || ev === 'TOKEN_REFRESHED') return;
            cachedProfile = null;
            packsCache = null;
            likes.loading = null; likes.ids = new Set(); likes.imgs = new Set(); likes.list = [];
            if (window.CircPacks) { window.CircPacks.setUnlocked([]); renderSoloPacks(); }
            openPack = null;
            serverSeen = new Set();
            deleteArmed = false;
            clearTimeout(deleteTimer);
            deleteTimer = null;
            refreshServerSeen(online());
            if ($('profile-screen').classList.contains('active')) renderProfile();
            if ($('gallery-screen') && $('gallery-screen').classList.contains('active')) setGalleryView(galleryView);
            renderHome();
        });

        const o = online();
        refreshServerSeen(o);

        // A new version took over (sw.js skips waiting): reload so the page and its
        // files match again — straight away on a tab, otherwise after the game.
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            let pending = false;
            const tryReload = () => {
                const active = document.querySelector('.screen.active');
                if (!active || Object.values(TAB_SCREENS).includes(active.id)) location.reload();
                else pending = true;
            };
            navigator.serviceWorker.addEventListener('controllerchange', tryReload);
            new MutationObserver(() => { if (pending) tryReload(); })
                .observe($('app'), { subtree: true, attributes: true, attributeFilter: ['class'] });
        }

        // a tapped notification while the app is already open
        if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
            if (!e.data || e.data.type !== 'circart:open' || !e.data.url) return;
            let id = null;
            try {
                const target = new URL(e.data.url, location.href);
                if (target.origin !== location.origin) return;
                id = target.searchParams.get('game');
            } catch (err) {
                return;
            }
            if (id && o) window.CircGame.open(id);
        });

        // links to a game you're in: ?game=<id> (from a share or a notification)
        const gameId = new URLSearchParams(location.search).get('game');
        if (gameId && o && FEATURES.friends) {
            history.replaceState(history.state, '', location.pathname);
            o.user().then(u => u && o.getGame(gameId).then(() => window.CircGame.open(gameId)).catch(() => toast(t('game.notFound'))));
        }

        // invite links: ?join=K7Q2
        const code = new URLSearchParams(location.search).get('join');
        if (code && o && FEATURES.friends) {
            history.replaceState(history.state, '', location.pathname);
            joinByCode(code);
        }

        // friend links (?friend=<username>) & score challenge notifications (?friends=1)
        try {
            const curUrl = new URL(location.href);
            const friendUser = (curUrl.searchParams.get('friend') || '').trim();
            const hasFriendsFlag = curUrl.searchParams.has('friends');
            if (friendUser || hasFriendsFlag) {
                curUrl.searchParams.delete('friend');
                curUrl.searchParams.delete('friends');
                const clean = curUrl.pathname + (curUrl.searchParams.toString() ? '?' + curUrl.searchParams.toString() : '') + (curUrl.hash || '');
                if (window.history && history.replaceState) history.replaceState(history.state, '', clean);
            }
            if (friendUser && o && FEATURES.friends) handleFriendLink(friendUser, o);
        } catch (e) { /* ignore */ }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
