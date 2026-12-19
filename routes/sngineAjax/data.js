'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const {
    User,
    Post,
    Comment,
    Connection,
    Conversation,
    Notification,
    Message,
    Report,
    Page,
    Group,
    Event,
    MediaAsset,
} = require('../../models');
const { formatConversation, formatMessage, getUnreadConversationSet } = require('./chat');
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
                    const uploaded = await uploadBufferToR2(key, buf, mime);
                    publicUrl = uploaded.url || uploaded.publicUrl || '';
                } catch (r2Err) {
                    console.error('[R2 Upload Fallback]', r2Err?.message || r2Err);
                    // Local static fallback if R2 is not configured in local dev/CI
                    const localBase = process.env.VERCEL
                        ? path.join(os.tmpdir(), 'grovia-uploads', uploadType)
                        : path.resolve(__dirname, '..', '..', 'public', 'uploads', uploadType);
                    fs.mkdirSync(localBase, { recursive: true });
                    const localName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
                    fs.writeFileSync(path.join(localBase, localName), buf);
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

                if (getType === 'conversations' || getType === 'conversations_search') {
                    if (!viewer) return res.json({ data: '' });
                    const filterMode = String(body.filter || 'all').toLowerCase();
                    const q = String(body.query || '').trim();
                    const re = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
                    const convDocs = await Conversation.find({ 'participants.userId': viewer._id })
                        .populate('participants.userId', 'firstName lastName username avatarUrl lastActiveAt')
                        .sort({ lastMessageAt: -1 })
                        .skip(offset)
                        .limit(pageSize)
                        .lean();
                    const unreadSet = await getUnreadConversationSet(convDocs.map((c) => c._id), viewer._id);
                    const convs = convDocs
                        .map((c) => formatConversation(c, viewer._id, null, { unread: unreadSet.has(String(c._id)) }))
                        .filter((c) => {
                            if (filterMode === 'unread' && c.seen) return false;
                            if (filterMode === 'groups' && !c.multiple_recipients) return false;
                            if (re && !re.test(c.name) && !re.test(c.last_message_text || '')) return false;
                            return true;
                        });
                    const html = convs.map((c) => res.renderNovaHtml('__feeds_conversation.tpl', { conversation: c, _active_cid: body.active_cid || '' })).join('\n');
                    return res.json({ data: html, append: true });
                }

                if (getType === 'messages' && viewer && isOid(body.id)) {
                    const msgs = await Message.find({ conversationId: body.id })
                        .populate('senderId', 'firstName lastName username avatarUrl')
                        .sort({ createdAt: -1 })
                        .skip(offset)
                        .limit(25)
                        .lean();
                    const html = msgs.reverse().map((m) => {
                        const fm = formatMessage(m, viewer._id, req.viewerLang || 'en', req.sngineStickers);
                        return res.renderNovaHtml('__feeds_message.tpl', { message: fm, is_me: fm.is_mine });
                    }).join('\n');
                    return res.json({ data: html, append: false });
                }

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
                const [unreadNotifs, unreadMsgs, pendingReqs] = await Promise.all([
                    Notification.countDocuments({ recipientId: viewer._id, isRead: false }),
                    Message.countDocuments({ senderId: { $ne: viewer._id }, readBy: { $ne: viewer._id } }).catch(() => 0),
                    Connection.countDocuments({ recipientId: viewer._id, status: 'pending' }).catch(() => 0),
                ]);
                return res.json({
                    notifications_count: unreadNotifs,
                    conversations_count: Math.min(unreadMsgs, 99),
                    messages_count: Math.min(unreadMsgs, 99),
                    requests_count: pendingReqs,
                    last_request_id: 0,
                    last_notification_id: 0,
                    last_message_id: 0,
                });
            }

            case 'search': {
                const q = String(body.query || '').trim();
                if (!q) return res.json({ results: '' });
                const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
                const [users, pages, groups, events] = await Promise.all([
                    User.find({ $or: [{ firstName: re }, { lastName: re }, { username: re }] }).limit(5).lean(),
                    Page.find({ $or: [{ displayName: re }, { pageName: re }, { slug: re }] }).limit(3).lean(),
                    Group.find({ $or: [{ name: re }, { slug: re }] }).limit(3).lean(),
                    Event.find({ title: re }).limit(3).lean(),
                ]);
                const results = [
                    ...users.map((u) => ({ type: 'user', name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username, url: `/${u.username}`, picture: u.avatarUrl || '/images/avatar/placeholder.jpg', verified: Boolean(u.isVerifiedBadge) })),
                    ...pages.map((p) => ({ type: 'page', name: p.displayName || p.pageName || p.name || 'Page', url: `/pages/${p.slug}`, picture: p.avatarUrl || '/nova/images/blank/blank_page.png' })),
                    ...groups.map((g) => ({ type: 'group', name: g.name, url: `/groups/${g.slug}`, picture: g.avatarUrl || '/nova/images/blank/blank_group.png' })),
                    ...events.map((e) => ({ type: 'event', name: e.title, url: `/events/${e._id}`, picture: e.coverUrl || '/images/events/01.jpg' })),
                ];
                const html = res.renderNovaHtml('ajax.search.tpl', { results });
                return res.json({ results: html });
            }

            case 'dropdown': {
                if (!viewer) return res.json({ html: '', data: [] });
                const getWhat = String(body.get || 'notifications');

                if (getWhat === 'friend_requests') {
                    const reqDocs = await Connection.find({ recipientId: viewer._id, status: 'pending' })
                        .populate('requesterId', 'firstName lastName username avatarUrl isVerifiedBadge')
                        .sort({ createdAt: -1 })
                        .limit(15)
                        .lean();
                    const friendRequests = reqDocs.filter((r) => r.requesterId).map((r) => ({
                        id: String(r._id),
                        user_id: String(r.requesterId._id),
                        user_name: r.requesterId.username,
                        user_firstname: r.requesterId.firstName || '',
                        user_lastname: r.requesterId.lastName || '',
                        user_fullname: [r.requesterId.firstName, r.requesterId.lastName].filter(Boolean).join(' ') || r.requesterId.username,
                        user_picture: r.requesterId.avatarUrl || '/images/avatar/placeholder.jpg',
                        user_verified: Boolean(r.requesterId.isVerifiedBadge),
                    }));
                    const html = res.renderNovaHtml('_header.friend_requests.tpl', {
                        user: {
                            _logged_in: true,
                            _data: { ...(req.user || {}), user_id: String(viewer._id), friend_requests: friendRequests, user_live_requests_counter: friendRequests.length },
                        },
                    });
                    return res.json({ html, data: friendRequests });
                }

                if (getWhat === 'messages') {
                    const convDocs = await Conversation.find({ 'participants.userId': viewer._id })
                        .populate('participants.userId', 'firstName lastName username avatarUrl lastActiveAt')
                        .sort({ lastMessageAt: -1 })
                        .limit(15)
                        .lean();
                    const conversations = convDocs.map((c) => formatConversation(c, viewer._id));
                    const html = res.renderNovaHtml('_header.messages.tpl', {
                        user: {
                            _logged_in: true,
                            _data: { ...(req.user || {}), user_id: String(viewer._id), conversations, user_live_messages_counter: 0 },
                        },
                    });
                    return res.json({ html, data: conversations });
                }

                const notifs = await Notification.find({ recipientId: viewer._id })
                    .populate('latestActorId', 'firstName lastName username avatarUrl isVerifiedBadge')
                    .sort({ createdAt: -1 })
                    .limit(15)
                    .lean();
                const items = notifs.map((n) => ({
                    notification_id: String(n._id),
                    seen: Boolean(n.isRead),
                    url: n.actionUrl || '/',
                    message: n.message || 'Activity on your account',
                    icon: 'icon-[tabler--bell]',
                    time: n.createdAt ? new Date(n.createdAt).toISOString() : '',
                    user_fullname: n.latestActorId ? `${n.latestActorId.firstName} ${n.latestActorId.lastName}`.trim() : 'Grovia',
                    user_picture: n.latestActorId?.avatarUrl || '/images/avatar/placeholder.jpg',
                    user_verified: Boolean(n.latestActorId?.isVerifiedBadge),
                }));
                const html = res.renderNovaHtml('_header.notifications.tpl', {
                    user: {
                        _logged_in: true,
                        _data: { ...(req.user || {}), user_id: String(viewer._id), notifications: items, user_live_notifications_counter: items.filter((i) => !i.seen).length },
                    },
                });
                return res.json({ html, data: items });
            }

            case 'translate': {
                const nodeType = String(body.node_type || 'post');
                const nodeId = String(body.node_id || body.id || '');
                const field = String(body.field || '');
                const targetLang = req.sngineLangCode || req.viewerLang || 'en_us';

                let textSource = String(body.text || '').trim();
                let titleSource = '';
                let descSource = '';

                if (isOid(nodeId)) {
                    if (nodeType === 'post') {
                        const doc = await Post.findById(nodeId).select('content title').lean();
                        if (doc) {
                            textSource = textSource || doc.content || '';
                            titleSource = doc.title || '';
                        }
                    } else if (nodeType === 'message') {
                        const doc = await Message.findById(nodeId).select('body text').lean();
                        if (doc) textSource = textSource || doc.body || doc.text || '';
                    } else if (nodeType === 'page') {
                        const doc = await Page.findById(nodeId).select('name pageName about description').lean();
                        if (doc) {
                            titleSource = doc.name || doc.pageName || '';
                            descSource = doc.about || doc.description || '';
                        }
                    } else if (nodeType === 'group') {
                        const doc = await Group.findById(nodeId).select('name description').lean();
                        if (doc) {
                            titleSource = doc.name || '';
                            descSource = doc.description || '';
                        }
                    } else if (nodeType === 'event') {
                        const doc = await Event.findById(nodeId).select('title description').lean();
                        if (doc) {
                            titleSource = doc.title || '';
                            descSource = doc.description || '';
                        }
                    } else if (nodeType === 'user') {
                        const doc = await User.findById(nodeId).select('bio headline').lean();
                        if (doc) {
                            descSource = doc.bio || doc.headline || '';
                        }
                    }
                }

                const translations = {};
                let anyTranslated = false;

                if (field === 'title' && titleSource) {
                    const tr = await translateWithGoogle(titleSource, targetLang).catch(() => ({ text: titleSource, translated: false }));
                    translations.title = tr.text || titleSource;
                    anyTranslated = Boolean(tr.translated);
                } else if (field === 'description' && descSource) {
                    const tr = await translateWithGoogle(descSource, targetLang).catch(() => ({ text: descSource, translated: false }));
                    translations.description = tr.text || descSource;
                    anyTranslated = Boolean(tr.translated);
                } else {
                    if (textSource) {
                        const tr = await translateWithGoogle(textSource, targetLang).catch(() => ({ text: textSource, translated: false }));
                        translations.text = tr.text || textSource;
                        if (tr.translated) anyTranslated = true;
                    }
                    if (titleSource) {
                        const trTitle = await translateWithGoogle(titleSource, targetLang).catch(() => ({ text: titleSource, translated: false }));
                        translations.title = trTitle.text || titleSource;
                        if (trTitle.translated) anyTranslated = true;
                    }
                }

                return res.json({
                    success: true,
                    same: !anyTranslated && !Object.keys(translations).length,
                    translations,
                    translation: translations.text || translations.description || translations.title || textSource,
                });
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
