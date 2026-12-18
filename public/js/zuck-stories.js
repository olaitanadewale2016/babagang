// Smart Zuck.js stories loader backed by MongoDB /api/stories + per-item seen tracking

(function () {
    'use strict';

    const storiesEl = document.getElementById('stories');
    if (!storiesEl || typeof Zuck === 'undefined') return;

    let storiesInstance = null;
    const seenSyncCache = new Set();
    const storyItemsLookup = new Map();

    function getCurrentUserId() {
        return document.querySelector('meta[name="current-user-id"]')?.getAttribute('content') || '';
    }

    function getActiveSlideIndex(storyId) {
        const activeEl = document.querySelector(`#zuck-modal .story-viewer[data-story-id="${storyId}"] .slides .item.active`);
        if (activeEl) {
            const parsed = parseInt(activeEl.getAttribute('data-index') || '', 10);
            if (Number.isFinite(parsed) && parsed >= 0) return parsed;
        }
        const st = storiesInstance?.data?.[storyId];
        return typeof st?.currentItem === 'number' ? st.currentItem : 0;
    }

    function markItemSeenAt(storyId, idx) {
        const rawList = storyItemsLookup.get(String(storyId)) || [];
        const rawItem = rawList[idx];
        const itemId = rawItem?.id;
        if (!storyId || !itemId) return;

        rawItem.seen = true;
        const zItems = storiesInstance?.data?.[storyId]?.items;
        if (Array.isArray(zItems) && zItems[idx]) {
            zItems[idx].seen = true;
        }
        const allSeen = rawList.length > 0 && rawList.every((it) => Boolean(it.seen));
        if (allSeen) {
            if (storiesInstance?.data?.[storyId]) storiesInstance.data[storyId].seen = true;
            const cardEl = storiesEl.querySelector(`.story[data-id="${storyId}"]`);
            if (cardEl) cardEl.classList.add('seen');
        }

        if (!getCurrentUserId()) return;
        const key = `${storyId}:${itemId}`;
        if (seenSyncCache.has(key)) return;
        seenSyncCache.add(key);

        const csrf = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
        fetch(`/api/stories/${encodeURIComponent(storyId)}/items/${encodeURIComponent(itemId)}/seen`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Content-Type': 'application/json',
                ...(csrf ? { 'x-csrf-token': csrf } : {}),
            },
            body: JSON.stringify({}),
        }).catch(() => {});
    }

    function buildStories(items) {
        const timestamp = () => Math.floor(Date.now() / 1000);
        storyItemsLookup.clear();
        const mapped = (items || []).map((s) => {
            const sid = String(s.id);
            const storyItems = (s.items || []).map((it) => ({
                id: String(it.id),
                type: it.type || 'photo',
                length: it.length || 5,
                src: it.src,
                preview: it.preview || it.src,
                link: it.link || '',
                linkText: it.linkText || '',
                seen: Boolean(it.seen),
                time: it.time || timestamp(),
            }));
            storyItemsLookup.set(sid, storyItems.map((it) => ({ ...it })));
            const unseen = storyItems.some((it) => !it.seen);
            return {
                id: sid,
                photo: s.photo || '/images/avatar/07.jpg',
                name: s.name || 'User',
                link: s.link || '#',
                lastUpdated: s.lastUpdated || timestamp(),
                seen: storyItems.length ? !unseen : false,
                items: storyItems,
            };
        });

        storiesEl.innerHTML = '';
        storiesInstance = new Zuck('stories', {
            backNative: false,
            previousTap: true,
            skin: 'snapgram',
            autoFullSize: false,
            avatars: false,
            paginationArrows: true,
            list: false,
            cubeEffect: true,
            localStorage: false,
            stories: mapped,
            callbacks: {
                onOpen(storyId, callback) {
                    const rawList = storyItemsLookup.get(String(storyId)) || [];
                    const firstUnseenIdx = rawList.findIndex((it) => !it.seen);
                    if (storiesInstance?.data?.[storyId]) {
                        storiesInstance.data[storyId].currentItem = firstUnseenIdx >= 0 ? firstUnseenIdx : 0;
                    }
                    callback();
                    markItemSeenAt(storyId, getActiveSlideIndex(storyId));
                },
                onView(storyId) {
                    markItemSeenAt(storyId, getActiveSlideIndex(storyId));
                },
                onNavigateItem(storyId, _nextItemId, callback) {
                    callback();
                    markItemSeenAt(storyId, getActiveSlideIndex(storyId));
                },
                onEnd(storyId, callback) {
                    markItemSeenAt(storyId, getActiveSlideIndex(storyId));
                    callback();
                },
                onClose(storyId, callback) {
                    markItemSeenAt(storyId, getActiveSlideIndex(storyId));
                    callback();
                },
            },
        });
    }

    async function loadStories() {
        try {
            const res = await fetch('/api/stories');
            const data = await res.json();
            if (data.ok && Array.isArray(data.stories) && data.stories.length > 0) {
                buildStories(data.stories);
                return;
            }
        } catch (err) {
            // Fall through to empty state
        }
        buildStories([]);
    }

    window.reloadSocialStories = loadStories;

    window.openSocialStory = function openSocialStory(storyId, fallbackUrl) {
        if (storyId) {
            const trigger = storiesEl.querySelector(`.story[data-id="${storyId}"] .item-link`)
                || storiesEl.querySelector(`.story[data-id="${storyId}"] > a`);
            if (trigger) {
                trigger.click();
                return true;
            }
        }
        if (fallbackUrl) {
            window.location.href = fallbackUrl;
        }
        return false;
    };

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.js-play-story');
        if (!btn) return;
        const storyId = btn.dataset.storyId;
        const fallback = btn.dataset.fallbackUrl || btn.getAttribute('href');
        if (storyId && storiesEl.querySelector(`.story[data-id="${storyId}"]`)) {
            e.preventDefault();
            window.openSocialStory(storyId, fallback);
        }
    });

    loadStories();
})();
