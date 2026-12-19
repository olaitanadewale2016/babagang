'use strict';

const { Story, MediaCatalog } = require('../../models');
const { isOid, getActiveStories } = require('../../services/sngineCoreService');

/**
 * Handles all 6 Sngine includes/ajax/stories/*.php actions:
 * publish, action, load, audience, highlights, music.
 * Preserves Grovia story rules: 24h auto-expiry, chronological recent-last,
 * video preview thumbnail, per-viewer blue->grey seen ring, viewer list + owner delete.
 */
async function handleStoriesAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;

    try {
        switch (action) {
            case 'publish': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (req.method === 'GET' || body.do === 'create') {
                    const modal = res.renderNovaHtml('ajax.story.publisher.tpl', {});
                    return res.json({ modal });
                }
                const mediaUrl = String(body.photo || body.video || body.source || '').trim();
                const previewUrl = String(body.thumbnail || body.preview || mediaUrl).trim();
                const isVideo = Boolean(body.video) || /\.(mp4|webm|mov)$/i.test(mediaUrl);
                if (!mediaUrl) return res.json({ error: true, message: 'Please upload a photo or video for your story.' });

                const now = new Date();
                const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
                const newItem = {
                    type: isVideo ? 'video' : 'photo',
                    url: mediaUrl,
                    previewUrl,
                    durationSec: isVideo ? 15 : 5,
                    caption: String(body.message || body.caption || ''),
                    audience: body.audience || 'public',
                    createdAt: now,
                    expiresAt,
                };

                let story = await Story.findOne({ authorId: viewer._id });
                if (!story) {
                    story = await Story.create({ authorId: viewer._id, items: [newItem], expiresAt });
                } else {
                    story.items.push(newItem);
                    story.expiresAt = expiresAt;
                    await story.save();
                }
                return res.json({ callback: 'window.location.reload();', story_id: String(story._id) });
            }

            case 'action': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const doAct = String(body.do || '');
                const storyId = String(body.story_id || body.id || '');
                const itemId = String(body.item_id || '');

                if (doAct === 'view' && isOid(storyId)) {
                    const story = await Story.findById(storyId);
                    if (story) {
                        for (const it of story.items) {
                            if (!itemId || String(it._id) === itemId) {
                                if (!it.seenByUserIds.some((u) => String(u) === String(viewer._id))) {
                                    it.seenByUserIds.push(viewer._id);
                                    it.views.push({ userId: viewer._id, viewedAt: new Date() });
                                }
                            }
                        }
                        await story.save();
                    }
                    return res.json({ ok: true });
                }

                if (doAct === 'delete' && isOid(storyId)) {
                    const story = await Story.findOne({ _id: storyId, authorId: viewer._id });
                    if (story) {
                        if (itemId) {
                            story.items = story.items.filter((it) => String(it._id) !== itemId);
                            if (story.items.length === 0) await Story.deleteOne({ _id: story._id });
                            else await story.save();
                        } else {
                            await Story.deleteOne({ _id: story._id });
                        }
                    }
                    return res.json({ callback: 'window.location.reload();' });
                }

                if (doAct === 'react' && isOid(storyId)) {
                    const story = await Story.findById(storyId);
                    if (story && story.items.length) {
                        const target = (itemId ? story.items.id(itemId) : story.items[story.items.length - 1]);
                        if (target) {
                            target.reactions.push({ userId: viewer._id, reaction: body.reaction || 'love' });
                            await story.save();
                        }
                    }
                    return res.json({ ok: true });
                }

                return res.json({ ok: true });
            }

            case 'load': {
                const { stories } = await getActiveStories(viewer ? String(viewer._id) : null);
                return res.json({ stories: stories.users });
            }

            case 'highlights': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (body.title) {
                    await MediaCatalog.create({
                        catalogType: 'story_highlight',
                        userId: viewer._id,
                        title: String(body.title).trim(),
                        image: body.cover || '',
                    });
                    return res.json({ success: true, message: 'Highlight created.' });
                }
                const list = await MediaCatalog.find({ catalogType: 'story_highlight', userId: viewer._id }).lean();
                return res.json({ highlights: list });
            }

            case 'music': {
                const tracks = await MediaCatalog.find({ catalogType: 'story_music', active: true }).lean();
                return res.json({ tracks });
            }

            case 'audience':
                return res.json({ ok: true });

            default:
                return res.json({ ok: true });
        }
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Story action failed.' });
    }
}

module.exports = { handleStoriesAjax };
