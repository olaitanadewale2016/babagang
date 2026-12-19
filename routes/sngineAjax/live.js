'use strict';

const crypto = require('crypto');
const { LiveStream, Post, Comment, UserSocialMeta } = require('../../models');
const { CHANNELS, triggerEvent } = require('../../config/pusher');
const { isOid, toSngineComment } = require('../../services/sngineCoreService');

/**
 * Handles all 2 Sngine includes/ajax/live/*.php actions: reaction.php, moderate.php.
 */
async function handleLiveAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;
    if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });

    try {
        if (action === 'reaction') {
            const doAct = String(body.do || '');

            if (doAct === 'start') {
                const title = String(body.title || `${viewer.firstName} is Live on Grovia`).trim();
                const channelName = String(body.channel_name || `grovia-live-${Date.now().toString(36)}`);
                const post = await Post.create({
                    authorId: viewer._id,
                    pageId: body.node === 'page' && isOid(body.node_id) ? body.node_id : null,
                    groupId: body.node === 'group' && isOid(body.node_id) ? body.node_id : null,
                    eventId: body.node === 'event' && isOid(body.node_id) ? body.node_id : null,
                    type: 'live',
                    content: `${title}${body.description ? '\n' + String(body.description).trim() : ''}`,
                    audience: body.privacy === 'friends' ? 'friends' : 'public',
                    isPaid: body.is_paid === 'true' || body.is_paid === true,
                    paidPrice: Number(body.post_price || 0),
                    media: body.video_thumbnail
                        ? [{ url: body.video_thumbnail, thumbUrl: body.video_thumbnail, mimeType: 'image/jpeg' }]
                        : [],
                });
                const stream = await LiveStream.create({
                    postId: post._id,
                    hostId: viewer._id,
                    channelName,
                    title,
                    description: String(body.description || '').trim(),
                    categoryId: String(body.category_id || ''),
                    videoThumbnail: String(body.video_thumbnail || ''),
                    isLive: true,
                    startedAt: new Date(),
                });
                return res.json({
                    post_id: String(post._id),
                    live_id: String(stream._id),
                    channel: channelName,
                    ok: true,
                });
            }

            if (doAct === 'end') {
                const pid = String(body.post_id || body.id || '');
                if (isOid(pid)) {
                    await LiveStream.updateMany(
                        { $or: [{ _id: pid }, { postId: pid }], hostId: viewer._id },
                        { $set: { isLive: false, endedAt: new Date() } }
                    );
                }
                return res.json({ ok: true });
            }

            if (doAct === 'join') {
                const pid = String(body.post_id || body.id || '');
                if (isOid(pid)) {
                    await LiveStream.updateOne(
                        { $or: [{ _id: pid }, { postId: pid }] },
                        { $addToSet: { viewers: { userId: viewer._id } } }
                    ).catch(() => {});
                }
                return res.json({ ok: true });
            }

            if (doAct === 'leave') {
                const pid = String(body.post_id || body.id || '');
                if (isOid(pid)) {
                    await LiveStream.updateOne(
                        { $or: [{ _id: pid }, { postId: pid }] },
                        { $pull: { viewers: { userId: viewer._id } } }
                    ).catch(() => {});
                }
                return res.json({ ok: true });
            }

            if (doAct === 'stats') {
                const pid = String(body.post_id || body.id || '');
                const stream = isOid(pid)
                    ? await LiveStream.findOne({ $or: [{ _id: pid }, { postId: pid }] }).lean()
                    : null;
                if (!stream) return res.json({ live_count: 0, live_ended: true, comments: '' });
                const commentTargetId = stream.postId || stream._id;
                const lastCommentId = isOid(body.last_comment_id) ? body.last_comment_id : null;
                const cQuery = { targetType: 'post', targetId: commentTargetId };
                if (lastCommentId) cQuery._id = { $gt: lastCommentId };
                const newComments = await Comment.find(cQuery)
                    .populate('authorId', 'firstName lastName username avatarUrl isVerifiedBadge planTier')
                    .sort({ createdAt: 1 })
                    .limit(20)
                    .lean();
                const html = newComments.length
                    ? res.renderNovaHtml('ajax.live.comments.tpl', {
                        comments: newComments.map((c) => toSngineComment(c, viewer._id)),
                    })
                    : '';
                return res.json({
                    live_count: Math.max(1, (stream.viewers || []).length),
                    live_ended: !stream.isLive,
                    comments: html,
                });
            }

            if (doAct === 'rtmp_prepare' || doAct === 'rtmp_reset') {
                const streamKey = `grv_${crypto.randomBytes(12).toString('hex')}`;
                return res.json({
                    rtmp_url: 'rtmps://live.mygrovia.com/app',
                    stream_key: streamKey,
                    ok: true,
                });
            }

            if (isOid(body.id) && typeof triggerEvent === 'function') {
                await triggerEvent(CHANNELS.conversation(String(body.id)), 'live:reaction', {
                    userId: String(viewer._id),
                    reaction: body.reaction || 'love',
                }).catch(() => {});
            }
            return res.json({ ok: true });
        }

        // moderate.php
        const op = String(body.do || '');
        const hostType = String(body.host_type || 'user');
        const hostId = String(body.host_id || viewer._id);

        if (op === 'settings') {
            const meta = await UserSocialMeta.findOne({ metaType: 'live_mod_settings', userId: viewer._id }).lean();
            const settings = (meta && meta.data) || { slow_mode: 0, blocked_words: '', links_blocked: false, repeats_blocked: false, rules: '' };
            const modal = res.renderNovaHtml('ajax.live.settings.tpl', {
                host_type: hostType,
                host_id: hostId,
                settings,
            });
            return res.json({ modal });
        }

        if (op === 'save_settings') {
            await UserSocialMeta.findOneAndUpdate(
                { metaType: 'live_mod_settings', userId: viewer._id },
                {
                    $set: {
                        data: {
                            slow_mode: Number(body.slow_mode || 0),
                            blocked_words: String(body.blocked_words || ''),
                            links_blocked: body.links_blocked === 'on' || body.links_blocked === 'true',
                            repeats_blocked: body.repeats_blocked === 'on' || body.repeats_blocked === 'true',
                            rules: String(body.rules || ''),
                        },
                    },
                },
                { upsert: true }
            );
            return res.json({ success: true, message: 'Live moderation settings saved!' });
        }

        const streamId = String(body.live_id || body.post_id || body.id || '');
        if (isOid(streamId)) {
            const targetUid = String(body.user_id || '');
            if (isOid(targetUid)) {
                await LiveStream.updateOne(
                    { $or: [{ _id: streamId }, { postId: streamId }] },
                    {
                        $push: {
                            restrictions: { userId: targetUid, type: op === 'ban' ? 'ban' : 'mute' },
                            moderationLogs: { moderatorId: viewer._id, targetUserId: targetUid, action: op || 'mute' },
                        },
                    }
                );
            }
        }
        return res.json({ ok: true, success: true });
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Live action failed.' });
    }
}

module.exports = { handleLiveAjax };
