'use strict';

const { Page, Group, GroupMember, Event, EventRsvp, Review, UserSocialMeta, SystemCatalog } = require('../../models');
const { isOid, toSngineUser } = require('../../services/sngineCoreService');

function slugify(str) {
    return `${String(str || 'item').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'}-${Date.now().toString(36).slice(-4)}`;
}

/**
 * Handles all 8 Sngine includes/ajax/modules/*.php actions:
 * add, create, delete, invites, review, share, who_interested, who_members.
 */
async function handleModulesAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;

    try {
        switch (action) {
            case 'add': {
                const type = String(body.type || 'page');
                const tplMap = { page: 'ajax.page.publisher.tpl', group: 'ajax.group.publisher.tpl', event: 'ajax.event.publisher.tpl' };
                const domainMap = { page: 'pages', group: 'groups', event: 'events' };
                const catDocs = await SystemCatalog.find({ catalogType: 'category', domain: domainMap[type] || 'pages' }).sort({ order: 1 }).lean();
                const categories = catDocs.map((c) => ({ category_id: String(c._id), category_name: c.name }));
                const modal = res.renderNovaHtml(tplMap[type] || 'ajax.page.publisher.tpl', { categories });
                return res.json({ modal });
            }

            case 'create': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const type = String(body.type || body.do || 'page');
                if (type === 'page') {
                    const name = String(body.title || 'New Page').trim();
                    const slug = body.username ? String(body.username).toLowerCase().replace(/[^a-z0-9._-]/g, '') : slugify(name);
                    const p = await Page.create({
                        ownerId: viewer._id,
                        name,
                        slug,
                        category: String(body.category || 'Technology'),
                        about: String(body.description || ''),
                        location: String(body.location || 'Lagos, Nigeria'),
                    });
                    return res.json({ path: `/pages/${p.slug}`, callback: `window.location.href = "/pages/${p.slug}";` });
                }
                if (type === 'group') {
                    const name = String(body.title || 'New Group').trim();
                    const slug = body.username ? String(body.username).toLowerCase().replace(/[^a-z0-9._-]/g, '') : slugify(name);
                    const g = await Group.create({
                        creatorId: viewer._id,
                        name,
                        slug,
                        category: String(body.category || 'General'),
                        description: String(body.description || ''),
                        privacy: body.privacy === 'secret' || body.privacy === 'closed' ? 'private' : 'public',
                        membersCount: 1,
                    });
                    await GroupMember.create({ groupId: g._id, userId: viewer._id, role: 'admin', status: 'active' }).catch(() => {});
                    return res.json({ path: `/groups/${g.slug}`, callback: `window.location.href = "/groups/${g.slug}";` });
                }
                if (type === 'event') {
                    const title = String(body.title || 'New Event').trim();
                    const e = await Event.create({
                        creatorId: viewer._id,
                        title,
                        slug: slugify(title),
                        description: String(body.description || ''),
                        category: String(body.category || 'Technology'),
                        location: String(body.location || 'Landmark Centre, Victoria Island, Lagos, Nigeria'),
                        startDate: String(body.start_date || new Date().toISOString().slice(0, 10)),
                        startTime: String(body.start_time || '10:00 AM'),
                        startAt: body.start_date ? new Date(body.start_date) : new Date(),
                        coverUrl: body.cover || '/images/events/01.jpg',
                    });
                    await EventRsvp.create({ eventId: e._id, userId: viewer._id, status: 'going' }).catch(() => {});
                    return res.json({ path: `/events/${e._id}`, callback: `window.location.href = "/events/${e._id}";` });
                }
                return res.json({ ok: true });
            }

            case 'delete': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const id = String(body.id || '');
                if (isOid(id)) {
                    if (body.handle === 'page') await Page.deleteOne({ _id: id, ownerId: viewer._id });
                    else if (body.handle === 'group') await Group.deleteOne({ _id: id, creatorId: viewer._id });
                    else if (body.handle === 'event') await Event.deleteOne({ _id: id, creatorId: viewer._id });
                }
                return res.json({ callback: 'window.location.href = "/";' });
            }

            case 'review': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (body.do === 'publish' && isOid(body.id)) {
                    await Review.create({
                        nodeId: body.id,
                        nodeType: body.type || 'page',
                        userId: viewer._id,
                        rate: Math.min(5, Math.max(1, Number(body.rating || 5))),
                        review: String(body.review || ''),
                    });
                    return res.json({ success: true, message: 'Review published!' });
                }
                return res.json({ modal: res.renderNovaHtml('ajax.review.publisher.tpl', { node_id: body.id || '', node_type: body.type || 'page' }) });
            }

            case 'invites': {
                if (viewer && isOid(body.id) && isOid(body.uid)) {
                    await UserSocialMeta.create({
                        metaType: body.handle === 'group' ? 'group_invite' : 'page_invite',
                        userId: viewer._id,
                        targetUserId: body.uid,
                        nodeId: body.id,
                        nodeType: body.handle || 'page',
                    }).catch(() => {});
                }
                return res.json({ ok: true });
            }

            case 'who_interested': {
                const eid = String(body.id || '');
                if (!isOid(eid)) return res.json({ ok: true, users: [] });
                const rsvps = await EventRsvp.find({ eventId: eid }).populate('userId', 'firstName lastName username avatarUrl isVerifiedBadge planTier').limit(50).lean();
                const users = rsvps.filter((r) => r.userId).map((r) => toSngineUser(r.userId));
                return res.json({ ok: true, users });
            }

            case 'who_members': {
                const gid = String(body.id || '');
                if (!isOid(gid)) return res.json({ ok: true, users: [] });
                const members = await GroupMember.find({ groupId: gid }).populate('userId', 'firstName lastName username avatarUrl isVerifiedBadge planTier').limit(50).lean();
                const users = members.filter((m) => m.userId).map((m) => toSngineUser(m.userId));
                return res.json({ ok: true, users });
            }

            case 'share':
                return res.json({ ok: true, users: [] });

            default:
                return res.json({ ok: true });
        }
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Community action failed.' });
    }
}

module.exports = { handleModulesAjax };
