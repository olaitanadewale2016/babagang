'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
    User,
    Post,
    Comment,
    Notification,
    Message,
    Report,
    Page,
    Group,
    Event,
    MediaAsset,
} = require('../../models');
const { uploadBufferToR2 } = require('../../config/r2');
const { CHAT_IMAGE_MIMES } = require('../../services/mediaService');
const { translateWithGoogle } = require('../../services/translationService');
const { isOid, getNewsfeedPosts } = require('../../services/sngineCoreService');

function collectUploadedFiles(reqFiles) {
    if (!reqFiles || typeof reqFiles !== 'object') return [];
    const out = [];
    for (const val of Object.values(reqFiles)) {
        if (Array.isArray(val)) out.push(...val);
        else if (val && val.data) out.push(val);
    }
    return out;
}

/**
 * Handles all 9 Sngine includes/ajax/data/*.php actions:
 * load, live, search, dropdown, upload, translate, report, delete, reset.
 */
async function handleDataAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const viewer = req.user || null;

    try {
        if (action === 'upload') {
            if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
            const files = collectUploadedFiles(req.files);
            if (!files.length) return res.json({ error: true, message: 'No file received.' });

            const body = { ...(req.query || {}), ...(req.body || {}) };
            const uploadType = String(body.type || 'photos');
            const handle = String(body.handle || 'publisher');
            const allowChatFiles = Boolean(req.platformConfig?.chatSettings?.allowOtherFileTypes);

            const results = [];
            for (const f of files) {
                const origName = f.name || f.originalname || 'upload.bin';
                const mime = f.mimetype || 'application/octet-stream';
                const buf = f.data || f.buffer;
                if (handle === 'chat' && !allowChatFiles && !CHAT_IMAGE_MIMES.includes(mime)) {
                    return res.json({ error: true, message: 'Only image attachments are currently enabled in chat.' });
                }
                const ext = path.extname(origName).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
                const key = `${uploadType}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}${ext}`;
                let publicUrl = '';
                try {
                    const uploaded = await uploadBufferToR2({ key, buffer: buf, contentType: mime });
                    publicUrl = uploaded.url || uploaded.publicUrl || '';
                } catch {
                    // Local static fallback if R2 is not configured in local dev/CI
                    const localDir = path.resolve(__dirname, '..', '..', 'public', 'uploads', uploadType);
                    fs.mkdirSync(localDir, { recursive: true });
                    const localName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
                    fs.writeFileSync(path.join(localDir, localName), buf);
                    publicUrl = `/uploads/${uploadType}/${localName}`;
                }

                await MediaAsset.create({
                    ownerId: viewer._id,
                    purpose: handle === 'chat' ? 'chat' : 'post',
                    storageKey: key,
                    url: publicUrl,
                    mimeType: mime,
                    sizeBytes: f.size || (buf ? buf.length : 0),
                }).catch(() => {});

                results.push({ source: publicUrl, blur: 0, name: origName });
            }

            if (body.multiple === 'true') {
                const map = {};
                results.forEach((r, idx) => { map[idx] = r; });
                return res.json({ files: map });
            }
            return res.json({ file: results[0].source, source: results[0].source, name: results[0].name });
        }

        const body = { ...(req.query || {}), ...(req.body || {}) };

        switch (action) {
            case 'load': {
                const getType = String(body.get || 'newsfeed');
                const pageSize = 10;
                const offset = Math.max(0, Number(body.offset || 0)) * pageSize;
                const posts = await getNewsfeedPosts(req, {
                    view: getType,
                    limit: pageSize,
                    offset,
                    authorId: getType === 'posts_profile' ? body.id : null,
                    pageId: getType === 'posts_page' ? body.id : null,
                    groupId: getType === 'posts_group' ? body.id : null,
                    eventId: getType === 'posts_event' ? body.id : null,
                    hashtag: getType === 'posts_hashtag' ? body.id : null,
                });
                const html = posts.map((post) => res.renderNovaHtml('__feeds_post.tpl', { post, standalone: false, _get: getType })).join('\n');
                return res.json({ data: html, append: true });
            }

            case 'live': {
                if (!viewer) return res.json({ ok: true });
                await User.updateOne({ _id: viewer._id }, { $set: { lastActiveAt: new Date() } }).catch(() => {});
                const [unreadNotifs, unreadMsgs] = await Promise.all([
                    Notification.countDocuments({ recipientId: viewer._id, isRead: false }),
                    Message.countDocuments({ senderId: { $ne: viewer._id }, readBy: { $ne: viewer._id } }).catch(() => 0),
                ]);
                return res.json({
                    notifications_count: unreadNotifs,
                    messages_count: Math.min(unreadMsgs, 99),
                    requests_count: 0,
                });
            }

            case 'search': {
                const q = String(body.query || '').trim();
                if (!q) return res.json({ results: '' });
                const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
                const [users, pages, groups, events] = await Promise.all([
                    User.find({ $or: [{ firstName: re }, { lastName: re }, { username: re }] }).limit(5).lean(),
                    Page.find({ name: re }).limit(3).lean(),
                    Group.find({ name: re }).limit(3).lean(),
                    Event.find({ title: re }).limit(3).lean(),
                ]);
                const results = [
                    ...users.map((u) => ({ type: 'user', name: `${u.firstName} ${u.lastName}`.trim(), url: `/${u.username}`, picture: u.avatarUrl || '/images/avatar/placeholder.jpg', verified: Boolean(u.isVerifiedBadge) })),
                    ...pages.map((p) => ({ type: 'page', name: p.name, url: `/pages/${p.slug}`, picture: p.avatarUrl || '/images/logo/08.svg' })),
                    ...groups.map((g) => ({ type: 'group', name: g.name, url: `/groups/${g.slug}`, picture: g.avatarUrl || '/images/logo/08.svg' })),
                    ...events.map((e) => ({ type: 'event', name: e.title, url: `/events/${e._id}`, picture: e.coverUrl || '/images/events/01.jpg' })),
                ];
                const html = res.renderNovaHtml('ajax.search.tpl', { results });
                return res.json({ results: html });
            }

            case 'dropdown': {
                if (!viewer) return res.json({ data: '' });
                const notifs = await Notification.find({ recipientId: viewer._id })
                    .populate('latestActorId', 'firstName lastName username avatarUrl')
                    .sort({ createdAt: -1 })
                    .limit(15)
                    .lean();
                const items = notifs.map((n) => ({
                    notification_id: String(n._id),
                    seen: Boolean(n.isRead),
                    url: n.actionUrl || '/',
                    message: n.message || 'Activity on your account',
                    time: n.createdAt ? new Date(n.createdAt).toISOString() : '',
                    user_fullname: n.latestActorId ? `${n.latestActorId.firstName} ${n.latestActorId.lastName}`.trim() : 'Grovia',
                    user_picture: n.latestActorId?.avatarUrl || '/images/avatar/placeholder.jpg',
                }));
                return res.json({ data: items });
            }

            case 'translate': {
                const pid = String(body.id || '');
                const targetLang = req.viewerLang === 'fr' ? 'fr' : 'en';
                let sourceText = String(body.text || '');
                if (!sourceText && isOid(pid)) {
                    const post = await Post.findById(pid).select('content').lean();
                    if (post) sourceText = post.content || '';
                }
                const translated = sourceText ? await translateWithGoogle(sourceText, targetLang).catch(() => sourceText) : '';
                return res.json({ translation: translated });
            }

            case 'report': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (body.do === 'submit') {
                    await Report.create({
                        reporterId: viewer._id,
                        targetType: body.handle || 'post',
                        targetId: isOid(body.id) ? body.id : undefined,
                        reason: String(body.reason || body.category || 'Abuse / Policy Violation'),
                        details: String(body.reason || ''),
                        status: 'open',
                    });
                    return res.json({ success: true, message: 'Thank you. Your report has been submitted to Grovia moderators.' });
                }
                const modal = res.renderNovaHtml('ajax.report.publisher.tpl', { handle: body.handle || 'post', id: body.id || '', categories: [] });
                return res.json({ modal });
            }

            case 'delete': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const id = String(body.id || '');
                if (body.handle === 'post' && isOid(id)) await Post.deleteOne({ _id: id, authorId: viewer._id });
                else if (body.handle === 'comment' && isOid(id)) await Comment.deleteOne({ _id: id, authorId: viewer._id });
                return res.json({ ok: true });
            }

            case 'reset': {
                if (viewer && body.reset === 'notifications') {
                    await Notification.updateMany({ recipientId: viewer._id, isRead: false }, { $set: { isRead: true } });
                }
                return res.json({ ok: true });
            }

            default:
                return res.json({ ok: true });
        }
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Data action failed.' });
    }
}

module.exports = { handleDataAjax };
