'use strict';

const bcrypt = require('bcryptjs');
const {
    User,
    Follow,
    Connection,
    Notification,
    SessionActivity,
    PayoutRequest,
    MarketProduct,
    Gift,
    Merit,
    SpamControl,
    UserSocialMeta,
    Page,
    Group,
    GroupMember,
    Event,
    EventRsvp,
    CelebrationWish,
    SystemCatalog,
} = require('../../models');
const { isOid, toSngineUser, getViewerRelations } = require('../../services/sngineCoreService');
const { hasMinRole } = require('../../config/permissions');

const USER_SETTINGS_SEARCH_INDEX = [
    { title: 'Account Settings', url: '/settings/account', keywords: 'username email password' },
    { title: 'Edit Profile', url: '/settings/profile', keywords: 'name bio work education location social' },
    { title: 'Security & Password', url: '/settings/security/password', keywords: '2fa sessions password' },
    { title: 'Privacy', url: '/settings/privacy', keywords: 'lock profile birthday search indexing' },
    { title: 'Notifications', url: '/settings/notifications', keywords: 'alerts email sound push' },
    { title: 'Blocking', url: '/settings/blocking', keywords: 'blocked users unblock' },
    { title: 'Membership & Pro', url: '/settings/membership', keywords: 'pro verified package' },
    { title: 'Monetization', url: '/settings/monetization', keywords: 'subscriptions plans earnings' },
    { title: 'Wallet & Payouts', url: '/wallet', keywords: 'paystack balance withdraw' },
    { title: 'Verification Badge', url: '/settings/verification', keywords: 'blue tick verified' },
    { title: 'Affiliates', url: '/settings/affiliates', keywords: 'referral link earn' },
    { title: 'Points', url: '/settings/points', keywords: 'rewards points' },
    { title: 'Addresses', url: '/settings/addresses', keywords: 'shipping address' },
    { title: 'Invitations', url: '/settings/invitations', keywords: 'invite code' },
    { title: 'Your Information', url: '/settings/information', keywords: 'download export data' },
    { title: 'Delete Account', url: '/settings/delete', keywords: 'close delete account' },
];

/**
 * Handles all 34 Sngine includes/ajax/users/*.php actions:
 * connect, settings, settings_search_index, image_change, image_crop, image_delete,
 * image_position, popover, autocomplete, mentions, tagify, search, notifications,
 * mutual_friends, birthdays, gifts, merits, addresses, invitations, orders, shopping,
 * shortcuts, session, switch, login_as, verify, withdraw, information, delete,
 * location, photos, push_notifications, spam_appeal, started.
 */
async function handleUsersAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;

    try {
        switch (action) {
            case 'connect': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const doAct = String(body.do || '');
                const id = String(body.id || '');
                if (!isOid(id)) return res.json({ error: true, message: 'Invalid target ID.' });

                if (doAct === 'follow') {
                    if (String(viewer._id) !== id) {
                        const existing = await Follow.findOne({ followerId: viewer._id, targetType: 'user', targetId: id });
                        if (!existing) {
                            await Follow.create({ followerId: viewer._id, targetType: 'user', targetId: id });
                            await User.updateOne({ _id: viewer._id }, { $inc: { followingCount: 1 } });
                            await User.updateOne({ _id: id }, { $inc: { followersCount: 1 } });
                            await Notification.create({
                                recipientId: id,
                                latestActorId: viewer._id,
                                actorIds: [viewer._id],
                                type: 'follow',
                                message: `${viewer.firstName} started following you`,
                                actionUrl: `/${viewer.username}`,
                            }).catch(() => {});
                        }
                    }
                    return res.json({ ok: true, following: true });
                }

                if (doAct === 'unfollow') {
                    const targetUser = await User.findById(id).select('role isFounder').lean();
                    const allowUnfollowAdmin = Boolean(req.platformConfig && req.platformConfig.allowUnfollowAdmin);
                    if (targetUser && (targetUser.isFounder || targetUser.role === 'super_admin' || targetUser.role === 'admin') && !allowUnfollowAdmin) {
                        return res.json({
                            error: true,
                            message: 'Following the Grovia Founder/Admin cannot be removed.',
                            callback: 'modal("#modal-message", { title: "Notice", message: "Following the Grovia Founder/Admin cannot be removed." });',
                        });
                    }
                    const deleted = await Follow.deleteOne({ followerId: viewer._id, targetType: 'user', targetId: id });
                    if (deleted.deletedCount > 0) {
                        await User.updateOne({ _id: viewer._id, followingCount: { $gt: 0 } }, { $inc: { followingCount: -1 } });
                        await User.updateOne({ _id: id, followersCount: { $gt: 0 } }, { $inc: { followersCount: -1 } });
                    }
                    return res.json({ ok: true, following: false });
                }

                if (doAct === 'friend-add') {
                    if (String(viewer._id) === id) return res.json({ ok: true });
                    const existingConn = await Connection.findOne({
                        $or: [
                            { requesterId: viewer._id, recipientId: id },
                            { requesterId: id, recipientId: viewer._id },
                        ],
                    });
                    if (!existingConn) {
                        await Connection.create({ requesterId: viewer._id, recipientId: id, status: 'pending' });
                        await Notification.create({
                            recipientId: id,
                            latestActorId: viewer._id,
                            actorIds: [viewer._id],
                            type: 'friend_request',
                            message: `${viewer.firstName || viewer.username} sent you a friend request`,
                            actionUrl: '/people/friend_requests',
                        }).catch(() => {});
                    }
                    // Auto-follow when adding friend (Sngine parity)
                    const hasFollow = await Follow.findOne({ followerId: viewer._id, targetType: 'user', targetId: id });
                    if (!hasFollow) {
                        await Follow.create({ followerId: viewer._id, targetType: 'user', targetId: id }).catch(() => {});
                        await User.updateOne({ _id: viewer._id }, { $inc: { followingCount: 1 } }).catch(() => {});
                        await User.updateOne({ _id: id }, { $inc: { followersCount: 1 } }).catch(() => {});
                    }
                    return res.json({ ok: true, status: 'pending' });
                }
                if (doAct === 'friend-accept') {
                    const updated = await Connection.findOneAndUpdate(
                        { requesterId: id, recipientId: viewer._id, status: 'pending' },
                        { $set: { status: 'accepted' } },
                        { new: true }
                    );
                    if (updated) {
                        await User.updateMany({ _id: { $in: [viewer._id, id] } }, { $inc: { connectionsCount: 1 } }).catch(() => {});
                        // Mutual follow
                        const hasFollow = await Follow.findOne({ followerId: viewer._id, targetType: 'user', targetId: id });
                        if (!hasFollow) {
                            await Follow.create({ followerId: viewer._id, targetType: 'user', targetId: id }).catch(() => {});
                            await User.updateOne({ _id: viewer._id }, { $inc: { followingCount: 1 } }).catch(() => {});
                            await User.updateOne({ _id: id }, { $inc: { followersCount: 1 } }).catch(() => {});
                        }
                        await Notification.create({
                            recipientId: id,
                            latestActorId: viewer._id,
                            actorIds: [viewer._id],
                            type: 'friend_accept',
                            message: `${viewer.firstName || viewer.username} accepted your friend request`,
                            actionUrl: `/${viewer.username}`,
                        }).catch(() => {});
                    }
                    return res.json({ ok: true, status: 'accepted' });
                }
                if (doAct === 'friend-decline' || doAct === 'friend-cancel' || doAct === 'friend-remove') {
                    const existingAccepted = await Connection.findOne({
                        $or: [
                            { requesterId: viewer._id, recipientId: id, status: 'accepted' },
                            { requesterId: id, recipientId: viewer._id, status: 'accepted' },
                        ],
                    }).lean();
                    await Connection.deleteMany({ $or: [{ requesterId: viewer._id, recipientId: id }, { requesterId: id, recipientId: viewer._id }] });
                    if (existingAccepted) {
                        await User.updateMany({ _id: { $in: [viewer._id, id] }, connectionsCount: { $gt: 0 } }, { $inc: { connectionsCount: -1 } }).catch(() => {});
                    }
                    return res.json({ ok: true });
                }

                if (doAct === 'block') {
                    await User.updateOne({ _id: viewer._id }, { $addToSet: { blockedUserIds: id } });
                    await Follow.deleteMany({ $or: [{ followerId: viewer._id, targetId: id }, { followerId: id, targetId: viewer._id }] });
                    return res.json({ callback: 'window.location.href = "/";' });
                }
                if (doAct === 'unblock') {
                    await User.updateOne({ _id: viewer._id }, { $pull: { blockedUserIds: id } });
                    return res.json({ callback: 'window.location.reload();' });
                }

                if (doAct === 'poke') {
                    await UserSocialMeta.create({ metaType: 'poke', userId: viewer._id, targetUserId: id });
                    await Notification.create({ recipientId: id, latestActorId: viewer._id, actorIds: [viewer._id], type: 'celebration', message: `${viewer.firstName} poked you`, actionUrl: `/${viewer.username}` }).catch(() => {});
                    return res.json({ ok: true });
                }

                // Page / Group / Event quick membership toggles
                if (doAct === 'page-like' || doAct === 'page-unlike') {
                    if (doAct === 'page-like') {
                        await UserSocialMeta.updateOne({ metaType: 'page_like', userId: viewer._id, nodeId: id }, { $setOnInsert: { metaType: 'page_like', userId: viewer._id, nodeId: id } }, { upsert: true });
                        await Page.updateOne({ _id: id }, { $inc: { followersCount: 1 } });
                    } else {
                        await UserSocialMeta.deleteOne({ metaType: 'page_like', userId: viewer._id, nodeId: id });
                        await Page.updateOne({ _id: id, followersCount: { $gt: 0 } }, { $inc: { followersCount: -1 } });
                    }
                    return res.json({ ok: true });
                }
                if (doAct === 'group-join' || doAct === 'group-leave') {
                    if (doAct === 'group-join') {
                        await GroupMember.updateOne({ groupId: id, userId: viewer._id }, { $setOnInsert: { groupId: id, userId: viewer._id, role: 'member', status: 'active' } }, { upsert: true });
                        await Group.updateOne({ _id: id }, { $inc: { membersCount: 1 } });
                    } else {
                        await GroupMember.deleteOne({ groupId: id, userId: viewer._id });
                        await Group.updateOne({ _id: id, membersCount: { $gt: 0 } }, { $inc: { membersCount: -1 } });
                    }
                    return res.json({ ok: true });
                }
                if (doAct === 'event-go' || doAct === 'event-ungo' || doAct === 'event-interest' || doAct === 'event-uninterest') {
                    const status = doAct.includes('go') ? 'going' : 'interested';
                    if (doAct.includes('-un')) {
                        await EventRsvp.deleteOne({ eventId: id, userId: viewer._id });
                    } else {
                        await EventRsvp.findOneAndUpdate({ eventId: id, userId: viewer._id }, { $set: { status } }, { upsert: true });
                    }
                    const goingCount = await EventRsvp.countDocuments({ eventId: id, status: 'going' });
                    const interestedCount = await EventRsvp.countDocuments({ eventId: id, status: 'interested' });
                    await Event.updateOne({ _id: id }, { $set: { goingCount, interestedCount } });
                    return res.json({ ok: true });
                }

                return res.json({ ok: true });
            }

            case 'settings': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const edit = String(body.edit || '');
                const u = await User.findById(viewer._id).select('+passwordHash');
                if (!u) return res.json({ error: true, message: 'User not found.' });

                if (edit === 'username' && body.username) {
                    u.username = String(body.username).toLowerCase().replace(/[^a-z0-9._-]/g, '');
                } else if (edit === 'email' && body.email) {
                    u.email = String(body.email).toLowerCase().trim();
                } else if (edit === 'password') {
                    const cur = String(body.current || '');
                    const nextPw = String(body.new || '');
                    if (!nextPw || nextPw.length < 8) return res.json({ error: true, message: 'New password must be at least 8 characters.' });
                    if (cur && !(await bcrypt.compare(cur, u.passwordHash))) {
                        return res.json({ error: true, message: 'Current password is incorrect.' });
                    }
                    u.passwordHash = await bcrypt.hash(nextPw, 10);
                } else if (edit === 'basic') {
                    if (body.first_name) u.firstName = String(body.first_name).trim();
                    if (body.last_name !== undefined) u.lastName = String(body.last_name).trim();
                    if (body.gender !== undefined) {
                        let gVal = String(body.gender || '').trim();
                        if (isOid(gVal)) {
                            const gDoc = await SystemCatalog.findById(gVal).select('name').lean();
                            if (gDoc && gDoc.name) gVal = gDoc.name;
                        }
                        if (gVal && gVal !== 'none') u.gender = gVal;
                    }
                    if (body.country !== undefined) {
                        let cVal = String(body.country || '').trim();
                        if (isOid(cVal)) {
                            const cDoc = await SystemCatalog.findById(cVal).select('name').lean();
                            if (cDoc && cDoc.name) cVal = cDoc.name;
                        }
                        if (cVal && cVal !== 'none') u.country = cVal;
                    }
                    if (body.relationship !== undefined) u.relationshipStatus = String(body.relationship);
                    if (body.biography !== undefined) u.bio = String(body.biography);
                    if (body.website !== undefined) u.website = String(body.website);
                    if (body.birth_year && body.birth_month && body.birth_day) {
                        u.birthday = new Date(`${body.birth_year}-${String(body.birth_month).padStart(2, '0')}-${String(body.birth_day).padStart(2, '0')}`);
                    }
                } else if (edit === 'work') {
                    u.designation = String(body.work_title || '');
                    if (body.work_place) {
                        u.workplaces = [{ company: String(body.work_place), title: String(body.work_title || ''), isCurrent: true }];
                    }
                } else if (edit === 'location') {
                    u.location = String(body.city || '');
                    u.hometown = String(body.hometown || '');
                } else if (edit === 'education') {
                    if (body.edu_school) {
                        u.educations = [{ school: String(body.edu_school), degree: String(body.edu_major || ''), endYear: String(body.edu_class || '') }];
                    }
                } else if (edit === 'social') {
                    u.socialLinks = {
                        facebook: String(body.facebook || ''),
                        twitter: String(body.twitter || ''),
                        youtube: String(body.youtube || ''),
                        instagram: String(body.instagram || ''),
                        linkedin: String(body.linkedin || ''),
                        tiktok: String(body.tiktok || ''),
                        github: String(body.github || ''),
                    };
                } else if (edit === 'privacy') {
                    u.isProfileLocked = body.user_privacy_basic === 'me';
                    if (body.hide_birthday !== undefined) u.privacyPrefs.hideBirthday = body.hide_birthday === 'on';
                } else if (edit === 'profile_lock') {
                    u.isProfileLocked = body.locked === '1' || body.locked === 1 || body.locked === true;
                    await u.save();
                    return res.json({ callback: 'window.location.reload();' });
                } else if (edit === 'monetization') {
                    u.monetizationEnabled = body.user_monetization_enabled === 'on' || body.user_monetization_enabled === 'true';
                    u.monetizationChatPrice = Number(body.user_monetization_chat_price || 0);
                    u.monetizationCallPrice = Number(body.user_monetization_call_price || 0);
                } else if (edit === 'notifications') {
                    u.notificationPrefs.emailEnabled = body.email_post_likes === 'on' || body.email_enabled === 'on';
                }
                await u.save();
                return res.json({ success: true, message: 'Your settings have been saved.' });
            }

            case 'settings_search_index':
                return res.json({ items: USER_SETTINGS_SEARCH_INDEX });

            case 'image_change':
            case 'image_crop':
            case 'image_position': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const img = String(body.image || body.source || '').trim();
                const handle = String(body.handle || 'picture-user');
                if (img) {
                    if (handle.includes('cover')) await User.updateOne({ _id: viewer._id }, { $set: { coverUrl: img } });
                    else await User.updateOne({ _id: viewer._id }, { $set: { avatarUrl: img } });
                }
                return res.json({ callback: 'window.location.reload();' });
            }

            case 'image_delete': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const handle = String(body.handle || 'picture-user');
                if (handle.includes('cover')) await User.updateOne({ _id: viewer._id }, { $set: { coverUrl: '' } });
                else await User.updateOne({ _id: viewer._id }, { $set: { avatarUrl: '/images/avatar/placeholder.jpg' } });
                return res.json({ callback: 'window.location.reload();' });
            }

            case 'popover': {
                const uid = String(body.uid || body.id || '');
                const target = isOid(uid) ? await User.findById(uid).lean() : null;
                if (!target) return res.json({ popover: '' });
                const rels = await getViewerRelations(viewer ? String(viewer._id) : null);
                const html = res.renderNovaHtml('ajax.popover.tpl', { type: 'user', profile: toSngineUser(target, rels) });
                return res.json({ popover: html });
            }

            case 'autocomplete':
            case 'mentions':
            case 'tagify':
            case 'search': {
                const q = String(body.query || body.term || '').trim();
                const re = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
                let skippedIds = [];
                if (body.skipped_ids) {
                    try { skippedIds = JSON.parse(String(body.skipped_ids)).filter(isOid); } catch {}
                }
                const filter = {};
                if (re) filter.$or = [{ firstName: re }, { lastName: re }, { username: re }];
                if (skippedIds.length) filter._id = { $nin: skippedIds };
                const list = await User.find(filter).limit(12).lean();
                const users = list.map((u) => ({
                    id: String(u._id),
                    user_id: String(u._id),
                    user_name: u.username,
                    username: u.username,
                    user_firstname: u.firstName || '',
                    user_lastname: u.lastName || '',
                    user_picture: u.avatarUrl || '/images/avatar/placeholder.jpg',
                    value: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username,
                    name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username,
                    avatar: u.avatarUrl || '/images/avatar/placeholder.jpg',
                }));
                if (action === 'autocomplete') {
                    const html = users.length
                        ? res.renderNovaHtml('ajax.autocomplete.tpl', { users, type: body.type || 'single' })
                        : '';
                    return res.json({ autocomplete: html, data: users, users });
                }
                if (action === 'tagify') {
                    // user.js line 1089 runs JSON.parse(response.list)!
                    return res.json({ list: JSON.stringify(users) });
                }
                if (action === 'mentions') {
                    return res.json({ list: users, users });
                }
                return res.json({ data: users, users });
            }

            case 'notifications': {
                if (!viewer) return res.json({ ok: true });
                await Notification.updateMany({ recipientId: viewer._id, isRead: false }, { $set: { isRead: true } });
                return res.json({ ok: true });
            }

            case 'login_as': {
                if (!viewer || !hasMinRole(viewer, 'admin')) return res.status(403).json({ error: true, message: 'Admin required.' });
                const targetId = String(body.user_id || body.id || '');
                if (isOid(targetId)) {
                    req.session.impersonatorId = String(viewer._id);
                    req.session.userId = targetId;
                }
                return res.json({ callback: 'window.location.href = "/";' });
            }

            case 'switch': {
                if (req.session.impersonatorId) {
                    req.session.userId = req.session.impersonatorId;
                    delete req.session.impersonatorId;
                }
                return res.json({ callback: 'window.location.href = "/admincp/users";' });
            }

            case 'session': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (body.handle === 'all') await SessionActivity.deleteMany({ userId: viewer._id });
                else if (isOid(body.id)) await SessionActivity.deleteOne({ _id: body.id, userId: viewer._id });
                return res.json({ callback: 'window.location.reload();' });
            }

            case 'verify': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                await UserSocialMeta.create({
                    metaType: 'verification_request',
                    userId: viewer._id,
                    nodeId: viewer._id,
                    nodeType: body.node || 'user',
                    photoUrl: body.photo || '',
                    passportUrl: body.passport || '',
                    message: String(body.message || ''),
                    status: 'pending',
                });
                return res.json({ success: true, message: 'Verification request submitted for admin review!' });
            }

            case 'withdraw': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const amount = Number(body.amount || 0);
                if (amount <= 0) return res.json({ error: true, message: 'Enter a valid withdrawal amount.' });
                const source = String(body.type || 'wallet');
                const balFieldMap = {
                    wallet: 'walletBalance',
                    affiliates: 'affiliateBalance',
                    funding: 'fundingBalance',
                    market: 'marketBalance',
                    monetization: 'monetizationBalance',
                };
                const balField = balFieldMap[source] || 'walletBalance';
                const u = await User.findById(viewer._id);
                if (!u || Number(u[balField] || 0) < amount) {
                    return res.json({ error: true, message: 'Insufficient balance for this withdrawal request.' });
                }
                u[balField] = Number(u[balField] || 0) - amount;
                await u.save();
                await PayoutRequest.create({
                    userId: viewer._id,
                    source,
                    amount,
                    method: body.method || 'bank',
                    methodValue: String(body.method_value || ''),
                    status: 'pending',
                });
                return res.json({ success: true, message: 'Withdrawal request submitted!' });
            }

            case 'addresses': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (body.do === 'add') {
                    await UserSocialMeta.create({
                        metaType: 'user_address',
                        userId: viewer._id,
                        title: String(body.title || 'Home'),
                        data: { country: body.country || 'Nigeria', city: body.city || 'Lagos', zip: body.zip || '', phone: body.phone || '', address: body.address || '' },
                    });
                    return res.json({ callback: 'window.location.reload();' });
                }
                if (body.do === 'delete' && isOid(body.id)) {
                    await UserSocialMeta.deleteOne({ _id: body.id, userId: viewer._id });
                    return res.json({ callback: 'window.location.reload();' });
                }
                return res.json({ modal: res.renderNovaHtml('ajax.addresses.add.tpl', {}) });
            }

            case 'shopping': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const pid = String(body.product_id || body.id || '');
                if (body.do === 'add' && isOid(pid)) {
                    await MarketProduct.updateOne({ _id: pid }, { $push: { cartItems: { userId: viewer._id, quantity: 1 } } });
                    return res.json({ ok: true, message: 'Added to cart!' });
                }
                if (body.do === 'remove' && isOid(pid)) {
                    await MarketProduct.updateOne({ _id: pid }, { $pull: { cartItems: { userId: viewer._id } } });
                    return res.json({ callback: 'window.location.reload();' });
                }
                if (body.do === 'checkout') {
                    const prods = await MarketProduct.find({ 'cartItems.userId': viewer._id });
                    for (const p of prods) {
                        const myItem = p.cartItems.find((c) => String(c.userId) === String(viewer._id));
                        const qty = myItem ? myItem.quantity : 1;
                        p.orders.push({
                            orderHash: `GRV-${Date.now().toString(36).toUpperCase()}`,
                            buyerId: viewer._id,
                            quantity: qty,
                            total: p.price * qty,
                            shippingAddress: String(body.shipping_address || 'Lagos, Nigeria'),
                            status: 'placed',
                        });
                        p.cartItems = p.cartItems.filter((c) => String(c.userId) !== String(viewer._id));
                        await p.save();
                    }
                    return res.json({ callback: 'window.location.href = "/market/orders";' });
                }
                return res.json({ ok: true });
            }

            case 'merits': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (body.do === 'publish') {
                    const catDocs = await SystemCatalog.find({ catalogType: 'category', domain: 'merits' }).sort({ order: 1, name: 1 }).lean();
                    const merits_categories = catDocs.map((c) => ({
                        category_id: String(c._id),
                        category_name: c.name,
                        category_description: c.description || '',
                    }));
                    const modal = res.renderNovaHtml('ajax.merits.publisher.tpl', {
                        merits_categories,
                        category_id: body.category_id || '',
                    });
                    return res.json({ modal });
                }
                if (body.do === 'send') {
                    const rawRecip = body.recepients || body.recipients || body.recipient_id || [];
                    let recipients = [];
                    const lookupTerms = [];
                    const collectEntry = (entry) => {
                        if (!entry) return;
                        if (typeof entry === 'object') {
                            const cand = String(entry.id || entry.user_id || '').trim();
                            if (isOid(cand)) { recipients.push(cand); return; }
                            const val = String(entry.value || entry.username || entry.name || '').trim();
                            if (val) lookupTerms.push(val);
                            return;
                        }
                        const s = String(entry).trim();
                        if (isOid(s)) recipients.push(s);
                        else if (s) lookupTerms.push(s);
                    };
                    if (Array.isArray(rawRecip)) {
                        rawRecip.forEach(collectEntry);
                    } else if (typeof rawRecip === 'string' && rawRecip.trim()) {
                        try {
                            const parsed = JSON.parse(rawRecip);
                            if (Array.isArray(parsed)) parsed.forEach(collectEntry);
                            else collectEntry(parsed);
                        } catch {
                            rawRecip.split(',').forEach(collectEntry);
                        }
                    }
                    if (!recipients.length && lookupTerms.length) {
                        for (const term of lookupTerms) {
                            const clean = term.replace(/^@/, '').trim();
                            if (!clean) continue;
                            const parts = clean.split(/\s+/);
                            const re = new RegExp(`^${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
                            const found = await User.findOne({
                                $or: [
                                    { username: re },
                                    ...(parts.length >= 2 ? [{ firstName: new RegExp(parts[0], 'i'), lastName: new RegExp(parts.slice(1).join(' '), 'i') }] : [{ firstName: re }]),
                                ],
                            }).select('_id').lean();
                            if (found) recipients.push(String(found._id));
                        }
                    }
                    recipients = [...new Set(recipients.filter((r) => isOid(r) && r !== String(viewer._id)))];
                    if (!recipients.length) {
                        return res.json({ error: true, message: 'Please select at least one member to send a merit to.' });
                    }
                    // Verify monthly merit balance
                    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
                    const maxPerCycle = Number(req.platformConfig?.sngineOptions?.merits_peroid_max || 5);
                    const sentThisMonth = await Merit.countDocuments({ senderId: viewer._id, createdAt: { $gte: startOfMonth } });
                    if (sentThisMonth >= maxPerCycle) {
                        return res.json({ error: true, message: `You have used all ${maxPerCycle} merits for this cycle.` });
                    }
                    let catName = String(body.category || '').trim();
                    if (!catName) {
                        return res.json({ error: true, message: 'Please select a merit category.' });
                    }
                    if (isOid(catName)) {
                        const cDoc = await SystemCatalog.findById(catName).select('name').lean();
                        if (cDoc && cDoc.name) catName = cDoc.name;
                    }
                    await Merit.create({
                        senderId: viewer._id,
                        recipientIds: recipients,
                        category: catName,
                        message: String(body.message || '').trim(),
                        imageUrl: String(body.image || ''),
                    });
                    for (const rid of recipients) {
                        await Notification.create({
                            recipientId: rid,
                            latestActorId: viewer._id,
                            actorIds: [viewer._id],
                            type: 'celebration',
                            message: `${viewer.firstName || viewer.username} sent you a "${catName}" merit!`,
                            actionUrl: '/merits',
                        }).catch(() => {});
                    }
                    return res.json({ success: true, message: 'Merit sent successfully!', callback: 'window.location.reload();' });
                }
                return res.json({ ok: true });
            }

            case 'gifts': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const giftId = String(body.gift || body.gift_id || '');
                const targetUid = String(body.uid || body.user_id || '');
                if (body.do === 'send') {
                    if (!isOid(giftId)) return res.json({ error: true, message: 'Please select a gift to send.' });
                    if (!isOid(targetUid)) return res.json({ error: true, message: 'Recipient not found.' });
                    const gift = await Gift.findById(giftId);
                    if (!gift) return res.json({ error: true, message: 'Gift not found.' });
                    gift.sentRecords.push({ fromUserId: viewer._id, toUserId: targetUid, sentAt: new Date() });
                    await gift.save();
                    await Notification.create({
                        recipientId: targetUid,
                        latestActorId: viewer._id,
                        actorIds: [viewer._id],
                        type: 'celebration',
                        message: `${viewer.firstName} sent you a gift!`,
                        actionUrl: `/${viewer.username}`,
                    }).catch(() => {});
                    return res.json({ success: true, message: 'Gift sent successfully!' });
                }
                const gifts = await Gift.find().lean();
                return res.json({ gifts });
            }

            case 'birthdays': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (isOid(body.uid)) {
                    await CelebrationWish.create({
                        senderId: viewer._id,
                        recipientId: body.uid,
                        occasionType: 'birthday',
                        message: String(body.message || 'Happy Birthday!'),
                    }).catch(() => {});
                }
                return res.json({ success: true, message: 'Birthday wish sent!' });
            }

            case 'invitations': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const code = `GRV-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
                await UserSocialMeta.create({ metaType: 'invitation_code', userId: viewer._id, code, status: 'unused' });
                return res.json({ code, success: true });
            }

            case 'location': {
                if (viewer && body.lat && body.lng) {
                    await User.updateOne({ _id: viewer._id }, {
                        $set: {
                            'geo.lat': Number(body.lat),
                            'geo.lng': Number(body.lng),
                            'geo.city': String(body.city || ''),
                            'geo.country': String(body.country || ''),
                            'geo.updatedAt': new Date(),
                        },
                    });
                }
                return res.json({ ok: true });
            }

            case 'spam_appeal': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                await SpamControl.create({ recordType: 'appeal', userId: viewer._id, message: String(body.message || ''), status: 'pending' });
                return res.json({ success: true, message: 'Appeal submitted for review.' });
            }

            case 'delete': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (viewer.isFounder) return res.json({ error: true, message: 'Founder account cannot be self-deleted.' });
                await User.updateOne({ _id: viewer._id }, { $set: { status: 'deactivated' } });
                req.session.destroy(() => {});
                return res.json({ callback: 'window.location.href = "/signin";' });
            }

            case 'mutual_friends': {
                const targetUid = String(body.uid || body.id || '');
                if (!viewer || !isOid(targetUid)) return res.json({ ok: true, users: [] });
                const [myFollows, theirFollows] = await Promise.all([
                    Follow.find({ followerId: viewer._id, targetType: 'user' }).select('targetId').lean(),
                    Follow.find({ followerId: targetUid, targetType: 'user' }).select('targetId').lean(),
                ]);
                const mySet = new Set(myFollows.map((f) => String(f.targetId)));
                const mutualIds = theirFollows.map((f) => String(f.targetId)).filter((id) => mySet.has(id));
                const users = mutualIds.length ? await User.find({ _id: { $in: mutualIds } }).limit(50).lean() : [];
                const rels = await getViewerRelations(String(viewer._id));
                const mapped = users.map((u) => toSngineUser(u, rels));
                return res.json({ ok: true, users: mapped });
            }

            case 'shortcuts': {
                if (viewer) {
                    await UserSocialMeta.findOneAndUpdate(
                        { metaType: 'user_shortcuts', userId: viewer._id },
                        { $set: { data: { main: body.main || '', more: body.more || '', bottom: body.bottom || '' } } },
                        { upsert: true }
                    ).catch(() => {});
                }
                return res.json({ ok: true, success: true, callback: 'window.location.reload();' });
            }

            case 'orders':
            case 'information':
            case 'photos':
            case 'push_notifications':
            case 'started':
                return res.json({ ok: true, success: true });

            default:
                return res.json({ ok: true });
        }
    } catch (err) {
        return res.json({ error: true, message: err.message || 'User action failed.' });
    }
}

module.exports = { handleUsersAjax };
