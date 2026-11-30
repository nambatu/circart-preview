// CIRCArt — card packs.
//
// Packs live in docs/packs/<id>.json (built from src/packs/*.json). They are
// rewards you unlock. Since task 69 (30 Nov 2026) you can play them in three ways:
//   · alone: Gallery → Packs → "Play this pack" (only that pack's cards);
//   · solo on top of the base deck: pick packs on the solo card on Home
//     (the choice is remembered on this phone);
//   · in games with friends: the host adds packs in the lobby (the server deals them).
// Daily and Monthly Run always use the base deck only.
(function () {
    'use strict';

    const files = {};
    const SOLO_KEY = 'circart-solo-packs';
    let unlocked = [];          // [{id, title, title_de}] from my_packs()

    function load(id) {
        if (!files[id]) {
            files[id] = fetch('packs/' + encodeURIComponent(id) + '.json')
                .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
                .then(j => {
                    const cards = (j.cards || []).map(c => Object.assign({ pack: id }, c));
                    if (window.CircI18n && window.CircI18n.learnTrivia) window.CircI18n.learnTrivia(cards);
                    return cards;
                })
                .catch(() => { delete files[id]; return []; });
        }
        return files[id];
    }

    async function packCards(id) {
        const isDe = window.CircI18n && window.CircI18n.lang === 'de';
        return (await load(id)).map(c => (isDe && c.trivia_de ? Object.assign({}, c, { trivia: c.trivia_de }) : c));
    }

    function readSolo() {
        try {
            const v = JSON.parse(localStorage.getItem(SOLO_KEY) || '[]');
            return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
        } catch (e) { return []; }
    }
    function writeSolo(ids) {
        try { localStorage.setItem(SOLO_KEY, JSON.stringify(ids)); } catch (e) { /* ignore */ }
    }

    window.CircPacks = {
        setUnlocked(list) {
            unlocked = (list || []).filter(p => p && p.id);
        },
        unlocked: () => unlocked.slice(),
        // the packs picked for solo, limited to ones still unlocked
        soloPicks() {
            const have = new Set(unlocked.map(p => p.id));
            return readSolo().filter(id => have.has(id));
        },
        setSoloPicks(ids) { writeSolo((ids || []).filter(x => typeof x === 'string')); },
        cards: packCards,
        // load packs only so their German texts are known (games with friends)
        preload(ids) { (ids || []).forEach(id => { load(id); }); },
        async play(id, title) {
            const own = await packCards(id);
            if (own.length < 2) {
                if (window.CircShell && window.CircShell.toast && window.CircI18n) {
                    window.CircShell.toast(window.CircI18n.t('common.error'));
                }
                return;
            }
            window.CircGame.openSolo({
                rounds: window.CircShell.soloRounds(),
                cards: own,
                packId: id,
                packTitle: title || null,
            });
        },
    };
})();
