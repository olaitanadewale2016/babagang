'use strict';

const { DatingProfile, User } = require('../../models');
const { isOid, toSngineUser } = require('../../services/sngineCoreService');

function buildDatingCard(u, dp) {
    const su = toSngineUser(u);
    const photos = dp && Array.isArray(dp.photos) && dp.photos.length
        ? dp.photos.map((p) => (typeof p === 'string' ? p : p.url)).filter(Boolean)
        : [su.user_picture];
    const birthYear = u.birthday ? new Date(u.birthday).getFullYear() : 1998;
    const age = Math.max(18, Math.min(80, new Date().getFullYear() - birthYear));
    return {
        ...su,
        id: su.user_id,
        user_id: su.user_id,
        age,
        bio: (dp && dp.bio) || u.bio || 'Student & builder on Grovia',
        city: (dp && dp.city) || u.location || 'Lagos, Nigeria',
        distance: 5,
        photos,
        interests: (dp && Array.isArray(dp.interests) ? dp.interests : []),
    };
}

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
            const doAct = String(body.do || 'save');
            if (doAct === 'photo_add' && body.source) {
                const dp = await DatingProfile.findOneAndUpdate(
                    { userId: viewer._id },
                    { $push: { photos: { url: String(body.source), order: 0 } } },
                    { upsert: true, new: true }
                );
                const last = dp.photos[dp.photos.length - 1];
                return res.json({ ok: true, id: last ? String(last._id) : '', source: body.source });
            }
            if (doAct === 'photo_delete' && isOid(body.id)) {
                await DatingProfile.updateOne({ userId: viewer._id }, { $pull: { photos: { _id: body.id } } });
                return res.json({ ok: true });
            }
            if (doAct === 'photos_sort') {
                return res.json({ ok: true });
            }
            if (doAct === 'status') {
                await DatingProfile.findOneAndUpdate(
                    { userId: viewer._id },
                    { $set: { active: body.status !== 'paused' && body.status !== 'off' } },
                    { upsert: true }
                );
                return res.json({ ok: true, callback: 'window.location.reload();' });
            }
            if (doAct === 'delete') {
                await DatingProfile.deleteOne({ userId: viewer._id });
                return res.json({ callback: 'window.location.href = "/dating";' });
            }

            const interestsRaw = body.interests || body['interests[]'];
            const interests = Array.isArray(interestsRaw)
                ? interestsRaw.map(String)
                : (typeof interestsRaw === 'string' && interestsRaw ? interestsRaw.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

            const setFields = {
                bio: String(body.bio || body.about || '').trim(),
                gender: String(body.gender || viewer.gender || ''),
                lookingFor: String(body.looking_for || body.gender_preference || 'all'),
                minAge: Math.max(18, Number(body.min_age || 18)),
                maxAge: Math.min(99, Number(body.max_age || 50)),
                city: String(body.city || viewer.location || 'Lagos'),
                active: true,
            };
            if (interests) setFields.interests = interests;

            await DatingProfile.findOneAndUpdate(
                { userId: viewer._id },
                { $set: setFields },
                { upsert: true, new: true }
            );
            return res.json({ success: true, message: 'Dating profile saved.', callback: 'window.location.href = "/dating";' });
        }

        if (action === 'swipe') {
            const doAct = String(body.do || 'swipe');
            if (doAct === 'deck') {
                const excludeRaw = body.exclude || body['exclude[]'] || [];
                const excludeIds = (Array.isArray(excludeRaw) ? excludeRaw : [excludeRaw]).filter(isOid);
                excludeIds.push(String(viewer._id));
                const [users, dps] = await Promise.all([
                    User.find({ _id: { $nin: excludeIds }, status: 'active' }).limit(10).lean(),
                    DatingProfile.find({ userId: { $nin: excludeIds } }).lean(),
                ]);
                const dpByUser = new Map(dps.map((d) => [String(d.userId), d]));
                const cardsList = users.map((u) => buildDatingCard(u, dpByUser.get(String(u._id))));
                const html = cardsList.length ? res.renderNovaHtml('ajax.dating.cards.tpl', { cards: cardsList }) : '';
                return res.json({ cards: html, exhausted: cardsList.length < 10 });
            }

            if (doAct === 'rewind') {
                await DatingProfile.updateOne({ userId: viewer._id }, { $pop: { swipes: 1 } });
                return res.json({ ok: true, callback: 'window.location.reload();' });
            }

            const targetId = String(body.target_id || body.user_id || body.id || '');
            const rawAction = String(body.action || 'like');
            const swipeType = rawAction === 'super' ? 'superlike' : (['like', 'pass', 'superlike'].includes(rawAction) ? rawAction : 'like');
            let matched = false;
            let me = null;
            if (isOid(targetId)) {
                me = await DatingProfile.findOneAndUpdate(
                    { userId: viewer._id },
                    { $push: { swipes: { targetUserId: targetId, action: swipeType } } },
                    { upsert: true, new: true }
                );
                if (swipeType === 'like' || swipeType === 'superlike') {
                    const other = await DatingProfile.findOne({ userId: targetId, 'swipes.targetUserId': viewer._id, 'swipes.action': { $in: ['like', 'superlike'] } });
                    if (other) {
                        matched = true;
                        me.matches.push({ userId: targetId });
                        await me.save();
                        other.matches.push({ userId: viewer._id });
                        await other.save();
                    }
                }
            }
            return res.json({
                ok: true,
                matched,
                balance: {
                    super_likes: me ? (me.superLikesCount ?? 5) : 5,
                    swipes_left: 50,
                },
            });
        }

        if (action === 'purchase') {
            await DatingProfile.findOneAndUpdate(
                { userId: viewer._id },
                { $inc: { superLikesCount: 5 }, $push: { purchases: { itemType: body.do || body.item || 'boost', amount: Number(body.amount || 500) } } },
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
