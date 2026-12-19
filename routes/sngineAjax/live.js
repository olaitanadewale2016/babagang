'use strict';

const { LiveStream } = require('../../models');
const { CHANNELS, triggerEvent } = require('../../config/pusher');
const { isOid } = require('../../services/sngineCoreService');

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
                const channelName = `grovia-live-${Date.now().toString(36)}`;
                const stream = await LiveStream.create({
                    hostId: viewer._id,
                    channelName,
                    title: String(body.title || `${viewer.firstName} is Live`),
                    isLive: true,
                });
                return res.json({ live_id: String(stream._id), channel: channelName, ok: true });
            }
            if (doAct === 'end' && isOid(body.post_id || body.id)) {
                await LiveStream.updateOne({ _id: body.post_id || body.id, hostId: viewer._id }, { $set: { isLive: false, endedAt: new Date() } });
                return res.json({ ok: true });
            }
            if (doAct === 'join' && isOid(body.post_id || body.id)) {
                await LiveStream.updateOne({ _id: body.post_id || body.id }, { $push: { viewers: { userId: viewer._id } } });
                return res.json({ ok: true });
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
        const streamId = String(body.live_id || body.id || '');
        if (isOid(streamId)) {
            const targetUid = String(body.user_id || '');
            const op = String(body.do || 'mute');
            if (isOid(targetUid)) {
                await LiveStream.updateOne(
                    { _id: streamId },
                    {
                        $push: {
                            restrictions: { userId: targetUid, type: op === 'ban' ? 'ban' : 'mute' },
                            moderationLogs: { moderatorId: viewer._id, targetUserId: targetUid, action: op },
                        },
                    }
                );
            }
        }
        return res.json({ ok: true });
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Live action failed.' });
    }
}

module.exports = { handleLiveAjax };
