'use strict';

const { Conversation, Message, User, UserSocialMeta } = require('../../models');
const { CHANNELS, triggerEvent } = require('../../config/pusher');
const { translateBiDirectional } = require('../../services/translationService');
const { isOid } = require('../../services/sngineCoreService');

function formatConversation(conv, viewerId) {
    const rawParts = Array.isArray(conv.participants) ? conv.participants : [];
    const participants = rawParts.map((p) => (p && p.userId && typeof p.userId === 'object' ? p.userId : null)).filter(Boolean);
    const others = participants.filter((p) => String(p._id) !== String(viewerId));
    const primary = others[0] || participants[0] || {};
    const name = conv.title || others.map((p) => `${p.firstName} ${p.lastName}`.trim() || p.username).join(', ') || 'Conversation';
    return {
        conversation_id: String(conv._id),
        name,
        name_list: name,
        multiple_recipients: others.length > 1,
        picture: primary.avatarUrl || '/images/avatar/placeholder.jpg',
        picture_left: others[0]?.avatarUrl || '/images/avatar/placeholder.jpg',
        picture_right: others[1]?.avatarUrl || '/images/avatar/placeholder.jpg',
        user_online: Boolean(primary.lastActiveAt && (Date.now() - new Date(primary.lastActiveAt).getTime()) < 600000),
        last_message: conv.lastMessageText || '',
        time: conv.lastMessageAt ? new Date(conv.lastMessageAt).toISOString() : new Date().toISOString(),
        seen: true,
        color: '#0f6fec',
        recipients: others.map((u) => ({
            user_id: String(u._id),
            user_name: u.username,
            user_fullname: `${u.firstName} ${u.lastName}`.trim() || u.username,
            user_picture: u.avatarUrl || '/images/avatar/placeholder.jpg',
        })),
    };
}

function formatMessage(m, viewerId, viewerLang = 'en') {
    const sender = m.senderId && typeof m.senderId === 'object' ? m.senderId : {};
    let bodyText = m.body || m.text || '';
    if (m.translations && viewerLang === 'fr' && m.translations.fr && m.detectedLang === 'en') bodyText = m.translations.fr;
    else if (m.translations && viewerLang === 'en' && m.translations.en && m.detectedLang === 'fr') bodyText = m.translations.en;

    return {
        message_id: String(m._id),
        conversation_id: String(m.conversationId),
        user_id: String(sender._id || m.senderId || ''),
        user_fullname: sender.firstName ? `${sender.firstName} ${sender.lastName || ''}`.trim() : 'Member',
        user_picture: sender.avatarUrl || '/images/avatar/placeholder.jpg',
        message: bodyText,
        image: m.mediaUrl || '',
        time: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
        is_mine: Boolean(viewerId && String(sender._id || m.senderId) === String(viewerId)),
        seen: Array.isArray(m.readBy) && m.readBy.length > 1,
    };
}

/**
 * Handles all 9 Sngine includes/ajax/chat/*.php actions:
 * post, messages, conversation, live, actions, call, search, publisher, product.
 */
async function handleChatAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;
    if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });

    try {
        switch (action) {
            case 'post': {
                let cid = String(body.conversation_id || '');
                const recipients = Array.isArray(body.recipients)
                    ? body.recipients.filter(isOid)
                    : (typeof body.recipients === 'string' && body.recipients ? JSON.parse(body.recipients || '[]').filter(isOid) : []);

                let conv = isOid(cid) ? await Conversation.findById(cid) : null;
                if (!conv && recipients.length) {
                    const allIds = [...new Set([String(viewer._id), ...recipients])];
                    conv = await Conversation.findOne({ 'participants.userId': { $all: allIds }, participants: { $size: allIds.length } });
                    if (!conv) {
                        conv = await Conversation.create({
                            type: allIds.length > 2 ? 'group' : 'direct',
                            participants: allIds.map((uid) => ({ userId: uid, role: uid === String(viewer._id) ? 'admin' : 'member' })),
                        });
                    }
                    cid = String(conv._id);
                }
                if (!conv) return res.json({ error: true, message: 'Select a recipient to start a conversation.' });

                const text = String(body.message || '').trim();
                const photoObj = typeof body.photo === 'string' ? (() => { try { return JSON.parse(body.photo); } catch { return { source: body.photo }; } })() : body.photo;
                const mediaUrl = photoObj && photoObj.source ? photoObj.source : '';
                if (!text && !mediaUrl) return res.json({ error: true, message: 'Message cannot be empty.' });

                const tr = text ? await translateBiDirectional(text).catch(() => ({ detectedLang: 'en', translations: {} })) : { detectedLang: 'en', translations: {} };
                const msg = await Message.create({
                    conversationId: conv._id,
                    senderId: viewer._id,
                    body: text,
                    mediaUrl,
                    detectedLang: tr.detectedLang || 'en',
                    translations: tr.translations || {},
                    readBy: [viewer._id],
                });

                conv.lastMessageText = text || '[Attachment]';
                conv.lastMessageAt = new Date();
                conv.lastSenderId = viewer._id;
                await conv.save();

                // Broadcast over Pusher Channels for real-time Vercel delivery
                const payload = {
                    conversationId: cid,
                    messageId: String(msg._id),
                    senderId: String(viewer._id),
                    senderName: `${viewer.firstName} ${viewer.lastName}`.trim(),
                    senderAvatar: viewer.avatarUrl || '/images/avatar/placeholder.jpg',
                    body: text,
                    mediaUrl,
                    createdAt: msg.createdAt.toISOString(),
                };
                if (typeof triggerEvent === 'function') {
                    await triggerEvent(CHANNELS.conversation(cid), 'message:new', payload).catch(() => {});
                    for (const p of conv.participants || []) {
                        const pid = String(p.userId || p);
                        if (pid !== String(viewer._id)) {
                            await triggerEvent(CHANNELS.user(pid), 'message:notify', payload).catch(() => {});
                        }
                    }
                }

                const populatedMsg = await Message.findById(msg._id).populate('senderId', 'firstName lastName username avatarUrl').lean();
                const fmt = formatMessage(populatedMsg, viewer._id, req.viewerLang || 'en');
                return res.json({
                    conversation_id: cid,
                    last_message_id: String(msg._id),
                    message: fmt,
                });
            }

            case 'messages':
            case 'conversation': {
                const cid = String(body.conversation_id || body.id || '');
                if (!isOid(cid)) return res.json({ conversation: null, messages: [] });
                const conv = await Conversation.findById(cid).populate('participants.userId', 'firstName lastName username avatarUrl lastActiveAt').lean();
                if (!conv) return res.json({ conversation: null, messages: [] });
                const msgs = await Message.find({ conversationId: cid }).populate('senderId', 'firstName lastName username avatarUrl').sort({ createdAt: 1 }).limit(80).lean();
                await Message.updateMany({ conversationId: cid, readBy: { $ne: viewer._id } }, { $addToSet: { readBy: viewer._id } }).catch(() => {});
                return res.json({
                    conversation: formatConversation(conv, viewer._id),
                    messages: msgs.map((m) => formatMessage(m, viewer._id, req.viewerLang || 'en')),
                });
            }

            case 'live': {
                const cid = String(body.conversation_id || '');
                if (body.typing && isOid(cid) && typeof triggerEvent === 'function') {
                    await triggerEvent(CHANNELS.conversation(cid), 'typing', {
                        userId: String(viewer._id),
                        name: viewer.firstName,
                        isTyping: body.typing === 'true' || body.typing === '1',
                    }).catch(() => {});
                }
                const convs = await Conversation.find({ 'participants.userId': viewer._id })
                    .populate('participants.userId', 'firstName lastName username avatarUrl lastActiveAt')
                    .sort({ lastMessageAt: -1 })
                    .limit(20)
                    .lean();
                return res.json({
                    conversations: convs.map((c) => formatConversation(c, viewer._id)),
                });
            }

            case 'actions': {
                const doAct = String(body.do || '');
                const cid = String(body.conversation_id || body.id || '');
                if (isOid(cid)) {
                    if (doAct === 'delete') {
                        await Conversation.updateOne({ _id: cid, 'participants.userId': viewer._id }, { $set: { 'participants.$.isDeletedForUser': true } });
                    } else if (doAct === 'mute') {
                        await Conversation.updateOne({ _id: cid, 'participants.userId': viewer._id }, { $set: { 'participants.$.isMuted': true } });
                    } else if (doAct === 'archive') {
                        await Conversation.updateOne({ _id: cid, 'participants.userId': viewer._id }, { $set: { 'participants.$.isArchived': true } });
                    }
                }
                return res.json({ ok: true });
            }

            case 'call': {
                const doAct = String(body.do || '');
                const callType = String(body.type || 'video');
                const targetId = String(body.id || body.user_id || body.conversation_id || '');
                const roomId = `grovia-call-${Date.now().toString(36)}`;
                if (doAct === 'create_call' && targetId) {
                    await UserSocialMeta.create({
                        metaType: 'call_log',
                        userId: viewer._id,
                        targetUserId: isOid(targetId) ? targetId : null,
                        title: callType,
                        code: roomId,
                        status: 'ringing',
                    }).catch(() => {});
                    if (typeof triggerEvent === 'function' && isOid(targetId)) {
                        await triggerEvent(CHANNELS.user(targetId), 'call:incoming', {
                            roomId,
                            callType,
                            callerId: String(viewer._id),
                            callerName: `${viewer.firstName} ${viewer.lastName}`.trim(),
                            callerAvatar: viewer.avatarUrl || '/images/avatar/placeholder.jpg',
                        }).catch(() => {});
                    }
                    return res.json({ ok: true, call_id: roomId, room: roomId, type: callType });
                }
                if (doAct === 'decline_call' || doAct === 'end_call') {
                    if (typeof triggerEvent === 'function' && isOid(targetId)) {
                        await triggerEvent(CHANNELS.user(targetId), 'call:ended', {
                            by: String(viewer._id),
                            roomId: body.call_id || '',
                        }).catch(() => {});
                    }
                    return res.json({ ok: true, ended: true });
                }
                return res.json({ ok: true });
            }

            case 'search': {
                const q = String(body.query || '').trim();
                const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
                const users = await User.find({ _id: { $ne: viewer._id }, $or: [{ firstName: re }, { lastName: re }, { username: re }] }).limit(12).lean();
                return res.json({
                    users: users.map((u) => ({
                        user_id: String(u._id),
                        user_name: u.username,
                        user_fullname: `${u.firstName} ${u.lastName}`.trim(),
                        user_picture: u.avatarUrl || '/images/avatar/placeholder.jpg',
                    })),
                });
            }

            case 'publisher':
            case 'product':
                return res.json({ ok: true });

            default:
                return res.json({ ok: true });
        }
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Chat action failed.' });
    }
}

module.exports = { handleChatAjax, formatConversation, formatMessage };
