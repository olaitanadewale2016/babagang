'use strict';

const { DatingProfile } = require('../../models');
const { isOid } = require('../../services/sngineCoreService');

/**
 * Handles all 3 Sngine includes/ajax/dating/*.php actions: profile.php, swipe.php, purchase.php.
 */
async function handleDatingAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;
    if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });

    try {
        if (action === 'profile') {
            await DatingProfile.findOneAndUpdate(
                { userId: viewer._id },
                {
                    $set: {
                        bio: String(body.bio || ''),
                        gender: String(body.gender || viewer.gender || ''),
                        lookingFor: String(body.looking_for || 'all'),
                        minAge: Number(body.min_age || 18),
                        maxAge: Number(body.max_age || 50),
                        city: String(body.city || viewer.location || 'Lagos'),
                        active: true,
                    },
                },
                { upsert: true, new: true }
            );
            return res.json({ success: true, message: 'Dating profile saved.' });
        }

        if (action === 'swipe') {
            const targetId = String(body.target_id || body.user_id || body.id || '');
            const swipeType = ['like', 'pass', 'superlike'].includes(body.action) ? body.action : 'like';
            if (isOid(targetId)) {
                const me = await DatingProfile.findOneAndUpdate(
                    { userId: viewer._id },
                    { $push: { swipes: { targetUserId: targetId, action: swipeType } } },
                    { upsert: true, new: true }
                );
                if (swipeType === 'like' || swipeType === 'superlike') {
                    const other = await DatingProfile.findOne({ userId: targetId, 'swipes.targetUserId': viewer._id, 'swipes.action': { $in: ['like', 'superlike'] } });
                    if (other) {
                        me.matches.push({ userId: targetId });
                        await me.save();
                        other.matches.push({ userId: viewer._id });
                        await other.save();
                        return res.json({ ok: true, matched: true });
                    }
                }
            }
            return res.json({ ok: true, matched: false });
        }

        if (action === 'purchase') {
            await DatingProfile.findOneAndUpdate(
                { userId: viewer._id },
                { $inc: { superLikesCount: 5 }, $push: { purchases: { itemType: body.item || 'boost', amount: Number(body.amount || 500) } } },
                { upsert: true }
            );
            return res.json({ success: true, message: 'Dating perk activated!' });
        }

        return res.json({ ok: true });
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Dating action failed.' });
    }
}

module.exports = { handleDatingAjax };
