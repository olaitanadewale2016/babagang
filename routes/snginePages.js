'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const {
    User,
    Post,
    Page,
    Group,
    GroupMember,
    Event,
    EventRsvp,
    Conversation,
    Message,
    Notification,
    BlogPost,
    AdCampaign,
    WalletTransaction,
    PayoutRequest,
    ProPackage,
    MonetizationPlan,
    MarketProduct,
    JobListing,
    CourseListing,
    FundingCampaign,
    OfferListing,
    Forum,
    Movie,
    Game,
    DatingProfile,
    Merit,
    SupportTicket,
    DeveloperApp,
    StaticPage,
    SystemCatalog,
    UserSocialMeta,
    Follow,
    SessionActivity,
} = require('../models');
const {
    isOid,
    toSngineUser,
    toSnginePost,
    getViewerRelations,
    getActiveStories,
    getNewsfeedPosts,
    getNewsfeedSidebarContext,
} = require('../services/sngineCoreService');
const { formatConversation, formatMessage } = require('./sngineAjax/chat');
const { verifyPaystackTransaction } = require('../services/paystackService');

const router = express.Router();

// =========================================================================
// 1. NEWSFEED & DISCOVERY (/, /popular, /discover, /saved, /scheduled, /memories, /boosted/*, /stories/archive)
// =========================================================================
async function renderNewsfeedView(req, res, next, viewName = '') {
    try {
        const cfg = req.platformConfig || {};
        if (!req.user && cfg.showLandingPage && !viewName && req.path === '/') {
            return res.renderNova('index.tpl', { page: 'index', view: '', page_title: 'Grovia — Pan-African Student & Professional Network' });
        }
        const [posts, sidebar] = await Promise.all([
            getNewsfeedPosts(req, { view: viewName || 'newsfeed', limit: 10, offset: 0 }),
            getNewsfeedSidebarContext(req),
        ]);
        return res.renderNova('index.tpl', {
            ...sidebar,
            page: 'index',
            view: viewName,
            posts,
            page_title: viewName ? `${viewName.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} — Grovia` : 'Grovia',
        });
    } catch (err) {
        return next(err);
    }
}

router.get('/', (req, res, next) => renderNewsfeedView(req, res, next, ''));
router.get('/recent', (req, res, next) => renderNewsfeedView(req, res, next, ''));
router.get('/popular', (req, res, next) => renderNewsfeedView(req, res, next, 'popular'));
router.get('/discover', (req, res, next) => renderNewsfeedView(req, res, next, 'discover'));
router.get('/saved', requireAuth, (req, res, next) => renderNewsfeedView(req, res, next, 'saved'));
router.get('/scheduled', requireAuth, (req, res, next) => renderNewsfeedView(req, res, next, 'scheduled'));
router.get('/memories', requireAuth, (req, res, next) => renderNewsfeedView(req, res, next, 'memories'));
router.get('/stories/archive', requireAuth, (req, res, next) => renderNewsfeedView(req, res, next, 'stories_archive'));
router.get('/boosted/posts', requireAuth, (req, res, next) => renderNewsfeedView(req, res, next, 'boosted_posts'));
router.get('/boosted/pages', requireAuth, (req, res, next) => renderNewsfeedView(req, res, next, 'boosted_pages'));
router.get('/boosted/groups', requireAuth, (req, res, next) => renderNewsfeedView(req, res, next, 'boosted_groups'));
router.get('/boosted/events', requireAuth, (req, res, next) => renderNewsfeedView(req, res, next, 'boosted_events'));

// =========================================================================
// 2. AUTHENTICATION (/signin, /signup, /signout, /reset, /activation, /started + Grovia aliases)
// =========================================================================
router.get(['/signin', '/sign-in'], (req, res) => {
    if (req.user) return res.redirect('/');
    return res.renderNova('sign.tpl', { page: 'sign', do: 'in', page_title: 'Sign In — Grovia' });
});
router.get(['/signup', '/sign-up'], (req, res) => {
    if (req.user) return res.redirect('/');
    return res.renderNova('sign.tpl', { page: 'sign', do: 'up', page_title: 'Create Account — Grovia' });
});
router.get(['/reset', '/forgot-password'], (req, res) => {
    return res.renderNova('reset.tpl', { page: 'reset', page_title: 'Reset Password — Grovia' });
});
router.get('/activation', requireAuth, (req, res) => {
    return res.renderNova('activation.tpl', { page: 'activation', page_title: 'Account Activation — Grovia' });
});
router.get('/started', requireAuth, (req, res) => {
    return res.renderNova('started.tpl', { page: 'started', page_title: 'Get Started — Grovia' });
});
router.get('/signout', (req, res) => {
    req.session.destroy(() => {
        res.clearCookie('social.sid');
        res.clearCookie('grovia.sid');
        return res.redirect('/signin');
    });
});

// =========================================================================
// 3. MESSAGING (/messages, /messages/:cid, /messaging alias)
// =========================================================================
async function renderMessagesPage(req, res, next) {
    try {
        const convs = await Conversation.find({ 'participants.userId': req.user._id })
            .populate('participants.userId', 'firstName lastName username avatarUrl lastActiveAt')
            .sort({ lastMessageAt: -1 })
            .limit(40)
            .lean();
        const formattedConvs = convs.map((c) => formatConversation(c, req.user._id));
        const activeCid = req.params.cid && isOid(req.params.cid) ? req.params.cid : (formattedConvs[0]?.conversation_id || '');
        const activeConv = formattedConvs.find((c) => c.conversation_id === activeCid) || null;
        let messages = [];
        if (activeCid && isOid(activeCid)) {
            const rawMsgs = await Message.find({ conversationId: activeCid }).populate('senderId', 'firstName lastName username avatarUrl').sort({ createdAt: 1 }).limit(80).lean();
            messages = rawMsgs.map((m) => formatMessage(m, req.user._id, req.viewerLang || 'en'));
        }
        return res.renderNova('messages.tpl', {
            page: 'messages',
            view: activeConv ? '' : 'new',
            conversations: formattedConvs,
            conversation: activeConv,
            messages,
            page_title: 'Messages — Grovia',
        });
    } catch (err) {
        return next(err);
    }
}
router.get(['/messages', '/messages/:cid', '/messaging'], requireAuth, renderMessagesPage);

// =========================================================================
// 4. PEOPLE, CONNECTIONS, SEARCH, NOTIFICATIONS, BIRTHDAYS
// =========================================================================
router.get(['/people', '/people/:view', '/connections'], async (req, res, next) => {
    try {
        const view = req.params.view || '';
        const viewerId = req.user ? String(req.user._id) : null;
        const rels = await getViewerRelations(viewerId);
        const { storyUserSet, unviewedStorySet } = await getActiveStories(viewerId);
        let filter = viewerId ? { _id: { $ne: viewerId }, status: 'active' } : { status: 'active' };
        if (view === 'friends' && viewerId) filter._id = { $in: [...rels.friendsSet].filter(isOid) };
        else if (view === 'friend_requests' && viewerId) filter._id = { $in: [...rels.recvReqSet].filter(isOid) };
        else if (view === 'sent_requests' && viewerId) filter._id = { $in: [...rels.sentReqSet].filter(isOid) };
        else if (view === 'followers' && viewerId) filter._id = { $in: [...rels.followersSet].filter(isOid) };
        else if (view === 'followings' && viewerId) filter._id = { $in: [...rels.followingSet].filter(isOid) };

        const docs = await User.find(filter).sort({ followersCount: -1, createdAt: -1 }).limit(60).lean();
        const people = docs.map((u) => toSngineUser(u, { ...rels, storyUserSet, unviewedStorySet }));
        return res.renderNova('people.tpl', {
            page: 'people',
            view,
            people,
            page_title: 'People — Grovia',
        });
    } catch (err) {
        return next(err);
    }
});

router.get(['/search', '/search/hashtag/:tag', '/search/:query'], async (req, res, next) => {
    try {
        const query = String(req.params.tag || req.params.query || req.query.q || '').trim();
        const isHashtag = Boolean(req.params.tag);
        const re = query ? new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
        const [posts, users, pages, groups, events] = await Promise.all([
            query ? getNewsfeedPosts(req, isHashtag ? { hashtag: query } : {}) : Promise.resolve([]),
            re ? User.find({ $or: [{ firstName: re }, { lastName: re }, { username: re }] }).limit(20).lean() : Promise.resolve([]),
            re ? Page.find({ name: re }).limit(12).lean() : Promise.resolve([]),
            re ? Group.find({ name: re }).limit(12).lean() : Promise.resolve([]),
            re ? Event.find({ title: re }).limit(12).lean() : Promise.resolve([]),
        ]);
        return res.renderNova('search.tpl', {
            page: 'search',
            query,
            is_hashtag: isHashtag,
            results: {
                posts: isHashtag ? posts : posts.filter((p) => !re || re.test(p.text || '')),
                users: users.map((u) => toSngineUser(u)),
                pages: pages.map((p) => ({ page_id: String(p._id), page_name: p.slug, page_title: p.name, page_picture: p.avatarUrl || '/images/logo/08.svg', page_likes: p.followersCount || 0 })),
                groups: groups.map((g) => ({ group_id: String(g._id), group_name: g.slug, group_title: g.name, group_picture: g.avatarUrl || '/images/logo/08.svg', group_members: g.membersCount || 0 })),
                events: events.map((e) => ({ event_id: String(e._id), event_title: e.title, event_cover: e.coverUrl || '/images/events/01.jpg' })),
            },
            page_title: query ? `Search: ${query} — Grovia` : 'Search — Grovia',
        });
    } catch (err) {
        return next(err);
    }
});

router.get('/notifications', requireAuth, async (req, res, next) => {
    try {
        const docs = await Notification.find({ recipientId: req.user._id }).populate('latestActorId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(60).lean();
        const notifications = docs.map((n) => ({
            notification_id: String(n._id),
            seen: Boolean(n.isRead),
            url: n.actionUrl || '/',
            message: n.message || 'Activity',
            time: n.createdAt ? new Date(n.createdAt).toISOString() : '',
            user_fullname: n.latestActorId ? `${n.latestActorId.firstName} ${n.latestActorId.lastName}`.trim() : 'Grovia',
            user_picture: n.latestActorId?.avatarUrl || '/images/avatar/placeholder.jpg',
        }));
        return res.renderNova('notifications.tpl', { page: 'notifications', notifications, page_title: 'Notifications — Grovia' });
    } catch (err) {
        return next(err);
    }
});

router.get(['/birthdays', '/celebration'], async (req, res, next) => {
    try {
        const users = await User.find({ status: 'active', 'privacyPrefs.hideBirthday': { $ne: true } }).limit(30).lean();
        const list = users.map((u) => toSngineUser(u));
        return res.renderNova('birthdays.tpl', { page: 'birthdays', birthdays_today: list.slice(0, 5), birthdays_upcoming: list.slice(5, 15), page_title: 'Birthdays — Grovia' });
    } catch (err) {
        return next(err);
    }
});

// =========================================================================
// 5. POSTS, PHOTOS, REELS, WATCH, SHARE, EMBED
// =========================================================================
router.get('/posts/:id', async (req, res, next) => {
    try {
        if (!isOid(req.params.id)) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Post Not Found — Grovia' }, 404);
        const doc = await Post.findById(req.params.id).populate('authorId', 'firstName lastName username avatarUrl isVerifiedBadge planTier').lean();
        if (!doc) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Post Not Found — Grovia' }, 404);
        const post = toSnginePost(doc, { viewerId: req.user ? String(req.user._id) : null, viewerLang: req.viewerLang || 'en' });
        return res.renderNova('post.tpl', { page: 'post', post, page_title: `${post.post_author_name} on Grovia` });
    } catch (err) {
        return next(err);
    }
});

router.get('/photos/:id', async (req, res, next) => {
    try {
        const pid = String(req.params.id || '').split('_')[0];
        const doc = isOid(pid) ? await Post.findById(pid).populate('authorId', 'firstName lastName username avatarUrl').lean() : null;
        const post = doc ? toSnginePost(doc, { viewerId: req.user ? String(req.user._id) : null }) : {};
        return res.renderNova('photo.tpl', { page: 'photo', post, photo: (post.photos && post.photos[0]) || {}, page_title: 'Photo — Grovia' });
    } catch (err) {
        return next(err);
    }
});

router.get(['/reels', '/reels/:id'], async (req, res, next) => {
    try {
        const posts = await getNewsfeedPosts(req, { view: 'reels', limit: 20 });
        return res.renderNova('reels.tpl', { page: 'reels', posts, page_title: 'Reels — Grovia' });
    } catch (err) {
        return next(err);
    }
});

router.get(['/watch', '/videos', '/post-videos'], async (req, res, next) => {
    try {
        const posts = await getNewsfeedPosts(req, { view: 'watch', limit: 20 });
        const categories = (await SystemCatalog.find({ catalogType: 'category', domain: 'videos' }).sort({ order: 1 }).lean()).map((c) => ({ category_id: String(c._id), category_name: c.name }));
        return res.renderNova('watch.tpl', { page: 'watch', posts, categories, page_title: 'Watch — Grovia' });
    } catch (err) {
        return next(err);
    }
});

router.get('/share', (req, res) => res.renderNova('share.tpl', { page: 'share', url: req.query.url || '', page_title: 'Share on Grovia' }));
router.get('/embed/:id', async (req, res) => {
    const doc = isOid(req.params.id) ? await Post.findById(req.params.id).populate('authorId', 'firstName lastName username avatarUrl').lean() : null;
    const post = doc ? toSnginePost(doc, {}) : {};
    return res.renderNova('embed.tpl', { page: 'embed', post, page_title: 'Grovia Embed' });
});

// =========================================================================
// 6. COMMUNITIES: PAGES, GROUPS, EVENTS, FORUMS, MERITS
// =========================================================================
router.get('/pages', async (req, res, next) => {
    try {
        const docs = await Page.find().sort({ followersCount: -1 }).limit(60).lean();
        const pages = docs.map((p) => ({ page_id: String(p._id), page_name: p.slug, page_title: p.name, page_picture: p.avatarUrl || '/images/logo/08.svg', page_cover: p.coverUrl || '', page_likes: p.followersCount || 0, page_verified: Boolean(p.isVerified), category_name: p.category || 'General' }));
        return res.renderNova('pages.tpl', { page: 'pages', view: req.query.view || '', pages, page_title: 'Pages — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/pages/:slug', '/pages/:slug/:view'], async (req, res, next) => {
    try {
        const doc = await Page.findOne({ slug: req.params.slug }).lean() || (isOid(req.params.slug) ? await Page.findById(req.params.slug).lean() : null);
        if (!doc) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Page Not Found — Grovia' }, 404);
        const posts = await getNewsfeedPosts(req, { pageId: doc._id });
        const spage = {
            page_id: String(doc._id),
            page_name: doc.slug,
            page_title: doc.name,
            page_description: doc.about || '',
            page_picture: doc.avatarUrl || '/images/logo/08.svg',
            page_cover: doc.coverUrl || '',
            page_likes: doc.followersCount || 0,
            page_verified: Boolean(doc.isVerified),
            i_admin: Boolean(req.user && String(doc.ownerId) === String(req.user._id)),
            photos: [], albums: [], videos: [], reels: [], reviews: [], events: [], subscribers: [],
        };
        return res.renderNova('page.tpl', { page: 'page', view: req.params.view || '', spage, posts, page_title: `${doc.name} — Grovia` });
    } catch (err) { return next(err); }
});

router.get('/groups', async (req, res, next) => {
    try {
        const docs = await Group.find().sort({ membersCount: -1 }).limit(60).lean();
        const groups = docs.map((g) => ({ group_id: String(g._id), group_name: g.slug, group_title: g.name, group_picture: g.avatarUrl || '/images/logo/08.svg', group_cover: g.coverUrl || '', group_members: g.membersCount || 0, group_privacy: g.privacy || 'public' }));
        return res.renderNova('groups.tpl', { page: 'groups', view: req.query.view || '', groups, page_title: 'Groups — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/groups/:slug', '/groups/:slug/:view'], async (req, res, next) => {
    try {
        const doc = await Group.findOne({ slug: req.params.slug }).lean() || (isOid(req.params.slug) ? await Group.findById(req.params.slug).lean() : null);
        if (!doc) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Group Not Found — Grovia' }, 404);
        const [posts, members] = await Promise.all([
            getNewsfeedPosts(req, { groupId: doc._id }),
            GroupMember.find({ groupId: doc._id }).populate('userId', 'firstName lastName username avatarUrl isVerifiedBadge').limit(30).lean(),
        ]);
        const group = {
            group_id: String(doc._id),
            group_name: doc.slug,
            group_title: doc.name,
            group_description: doc.description || '',
            group_picture: doc.avatarUrl || '/images/logo/08.svg',
            group_cover: doc.coverUrl || '',
            group_members: doc.membersCount || members.length,
            group_privacy: doc.privacy || 'public',
            i_admin: Boolean(req.user && String(doc.creatorId) === String(req.user._id)),
            i_joined: Boolean(req.user && members.some((m) => m.userId && String(m.userId._id) === String(req.user._id))),
            members: members.filter((m) => m.userId).map((m) => toSngineUser(m.userId)),
            photos: [], albums: [], videos: [], reels: [], reviews: [],
        };
        return res.renderNova('group.tpl', { page: 'group', view: req.params.view || '', group, posts, page_title: `${doc.name} — Grovia` });
    } catch (err) { return next(err); }
});

router.get('/events', async (req, res, next) => {
    try {
        const docs = await Event.find().sort({ startAt: 1 }).limit(60).lean();
        const events = docs.map((e) => ({ event_id: String(e._id), event_title: e.title, event_cover: e.coverUrl || '/images/events/01.jpg', event_location: e.location || 'Lagos, Nigeria', event_start_date: e.startDate || '', event_interested: e.interestedCount || 0, event_going: e.goingCount || 0 }));
        return res.renderNova('events.tpl', { page: 'events', view: req.query.view || '', events, page_title: 'Events — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/events/:id', '/events/:id/:view'], async (req, res, next) => {
    try {
        const doc = isOid(req.params.id) ? await Event.findById(req.params.id).lean() : await Event.findOne({ slug: req.params.id }).lean();
        if (!doc) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Event Not Found — Grovia' }, 404);
        const [posts, rsvps] = await Promise.all([
            getNewsfeedPosts(req, { eventId: doc._id }),
            EventRsvp.find({ eventId: doc._id }).populate('userId', 'firstName lastName username avatarUrl').limit(30).lean(),
        ]);
        const event = {
            event_id: String(doc._id),
            event_title: doc.title,
            event_description: doc.description || '',
            event_cover: doc.coverUrl || '/images/events/01.jpg',
            event_location: doc.location || 'Lagos, Nigeria',
            event_start_date: doc.startDate || '',
            event_end_date: doc.endDate || doc.startDate || '',
            event_going: doc.goingCount || 0,
            event_interested: doc.interestedCount || 0,
            i_admin: Boolean(req.user && String(doc.creatorId) === String(req.user._id)),
            members: rsvps.filter((r) => r.userId).map((r) => toSngineUser(r.userId)),
            photos: [], albums: [], videos: [], reels: [], reviews: [],
        };
        return res.renderNova('event.tpl', { page: 'event', view: req.params.view || '', event, posts, page_title: `${doc.title} — Grovia` });
    } catch (err) { return next(err); }
});

router.get(['/forums', '/forums/:view', '/forums/:view/:id'], async (req, res, next) => {
    try {
        const forums = await Forum.find().populate('threads.authorId', 'firstName lastName username avatarUrl').sort({ order: 1 }).lean();
        const mapped = forums.map((f) => ({
            forum_id: String(f._id),
            forum_name: f.name,
            forum_description: f.description,
            total_threads: (f.threads || []).length,
            total_replies: (f.threads || []).reduce((s, t) => s + (t.replies || []).length, 0),
            childs: [],
            threads: (f.threads || []).map((t) => ({
                thread_id: String(t._id),
                title: t.title,
                text: t.text,
                views: t.views || 0,
                replies: (t.replies || []).length,
                time: t.createdAt ? new Date(t.createdAt).toISOString() : '',
                author_name: t.authorId ? `${t.authorId.firstName} ${t.authorId.lastName}`.trim() : 'Member',
            })),
        }));
        return res.renderNova('forums.tpl', { page: 'forums', view: req.params.view || '', forums: mapped, page_title: 'Forums — Grovia' });
    } catch (err) { return next(err); }
});

router.get('/merits', async (req, res, next) => {
    try {
        const merits = await Merit.find().populate('senderId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(30).lean();
        return res.renderNova('merits.tpl', { page: 'merits', merits, page_title: 'Merits — Grovia' });
    } catch (err) { return next(err); }
});

// =========================================================================
// 7. COMMERCE, OPPORTUNITIES, ECONOMY (Market, Jobs, Courses, Funding, Offers, Wallet, Ads, Packages)
// =========================================================================
router.get(['/market', '/market/:view', '/market/:view/:param'], async (req, res, next) => {
    try {
        const products = await MarketProduct.find().populate('sellerId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(60).lean();
        const categories = (await SystemCatalog.find({ catalogType: 'category', domain: 'market' }).sort({ order: 1 }).lean()).map((c) => ({ category_id: String(c._id), category_name: c.name }));
        const rows = products.map((p) => ({
            post_id: String(p._id),
            product: {
                product_id: String(p._id),
                name: p.name,
                price: p.price,
                quantity: p.quantity,
                location: p.location,
                status: p.status,
                available: p.quantity > 0,
                photos: (p.photos || []).map((s) => ({ source: s })),
            },
            photos: (p.photos || []).map((s) => ({ source: s })),
            text: p.description,
        }));
        return res.renderNova('market.tpl', { page: 'market', view: req.params.view || '', rows, categories, page_title: 'Marketplace — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/jobs', '/jobs/category/:cat'], async (req, res, next) => {
    try {
        const jobs = await JobListing.find({ available: true }).populate('authorId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(60).lean();
        const categories = (await SystemCatalog.find({ catalogType: 'category', domain: 'jobs' }).sort({ order: 1 }).lean()).map((c) => ({ category_id: String(c._id), category_name: c.name }));
        const rows = jobs.map((j) => ({
            post_id: String(j._id),
            job: {
                title: j.title,
                location: j.location,
                salary_minimum: j.salaryMinimum,
                salary_maximum: j.salaryMaximum,
                pay_salary_per_meta: j.paySalaryPer,
                type_meta: j.jobType,
                cover_image: j.coverImage,
                available: j.available,
            },
            text: j.description,
        }));
        return res.renderNova('jobs.tpl', { page: 'jobs', view: '', rows, categories, page_title: 'Jobs & Internships — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/courses', '/courses/category/:cat'], async (req, res, next) => {
    try {
        const courses = await CourseListing.find({ available: true }).populate('authorId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(60).lean();
        const categories = (await SystemCatalog.find({ catalogType: 'category', domain: 'courses' }).sort({ order: 1 }).lean()).map((c) => ({ category_id: String(c._id), category_name: c.name }));
        const rows = courses.map((c) => ({
            post_id: String(c._id),
            course: { title: c.title, location: c.location, fees: c.fees, cover_image: c.coverImage, available: c.available },
            text: c.description,
        }));
        return res.renderNova('courses.tpl', { page: 'courses', view: '', rows, categories, page_title: 'Courses — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/funding', '/funding/:id'], async (req, res, next) => {
    try {
        const funds = await FundingCampaign.find().populate('authorId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(40).lean();
        const rows = funds.map((f) => ({
            post_id: String(f._id),
            funding: {
                title: f.title,
                amount: f.amount,
                raised_amount: f.raisedAmount,
                funding_completion: Math.min(100, Math.round(((f.raisedAmount || 0) / (f.amount || 1)) * 100)),
                cover_image: f.coverImage,
            },
            text: f.description,
        }));
        return res.renderNova('funding.tpl', { page: 'funding', view: '', rows, page_title: 'Funding — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/offers', '/offers/category/:cat'], async (req, res, next) => {
    try {
        const offers = await OfferListing.find().sort({ createdAt: -1 }).limit(40).lean();
        const rows = offers.map((o) => ({ post_id: String(o._id), offer: { title: o.title, thumbnail: o.thumbnail, discount_percent: o.discountPercent, price: o.price }, text: o.description }));
        return res.renderNova('offers.tpl', { page: 'offers', view: '', rows, page_title: 'Offers — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/wallet', '/wallet/:view'], requireAuth, async (req, res, next) => {
    try {
        let wallet_replenish_amount = 0;
        const ref = String(req.query.ref || req.query.reference || '').trim();
        if (ref) {
            const pendingTx = await WalletTransaction.findOne({ reference: ref, userId: req.user._id, status: 'pending' });
            if (pendingTx) {
                let paidOk = false;
                try {
                    const ver = await verifyPaystackTransaction(ref);
                    if (ver && ver.paid) paidOk = true;
                } catch {
                    // If Paystack test/manual verification is pending, leave untouched
                }
                if (paidOk) {
                    pendingTx.status = 'completed';
                    await pendingTx.save();
                    if (pendingTx.nodeType === 'packages' && isOid(pendingTx.nodeId)) {
                        const pkg = await ProPackage.findById(pendingTx.nodeId).lean();
                        if (pkg) {
                            await User.updateOne(
                                { _id: req.user._id },
                                {
                                    $set: {
                                        planTier: 'pro',
                                        packageId: pkg._id,
                                        isVerifiedBadge: Boolean(pkg.verificationBadgeEnabled),
                                        packageSubscribedAt: new Date(),
                                    },
                                    $inc: { pointsBalance: Number(pkg.pointsBonus || 0) },
                                }
                            );
                        }
                    } else {
                        await User.updateOne({ _id: req.user._id }, { $inc: { walletBalance: Number(pendingTx.amount || 0) } });
                        req.user.walletBalance = Number(req.user.walletBalance || 0) + Number(pendingTx.amount || 0);
                    }
                    wallet_replenish_amount = Number(pendingTx.amount || 0);
                }
            }
        }

        const txns = await WalletTransaction.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(50).lean();
        const payouts = await PayoutRequest.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(30).lean();
        return res.renderNova('wallet.tpl', {
            page: 'wallet',
            view: req.params.view || '',
            wallet_replenish_amount: wallet_replenish_amount || Number(req.query.replenished || 0),
            wallet_transfer_amount: Number(req.query.transferred || 0),
            wallet_package_payment_amount: Number(req.query.pkg_paid || 0),
            transactions: txns.length ? txns.map((t) => ({
                transaction_id: String(t._id),
                node_type: t.nodeType || 'recharge',
                type: t.type || 'in',
                amount: Number(t.amount || 0),
                date: t.createdAt ? new Date(t.createdAt).toISOString() : new Date().toISOString(),
            })) : null,
            payments: payouts.length ? payouts.map((p) => ({
                payment_id: String(p._id),
                amount: p.amount,
                method: p.method,
                method_value: p.methodValue,
                status: p.status === 'paid' ? 1 : (p.status === 'declined' ? -1 : 0),
                time: p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : '',
            })) : null,
            page_title: 'Wallet — Grovia',
        });
    } catch (err) { return next(err); }
});

router.get(['/ads', '/ads/:view', '/ads/:view/:id'], requireAuth, async (req, res, next) => {
    try {
        const view = req.params.view || '';
        const [campaigns, countries, genders, myPages, myGroups, myEvents] = await Promise.all([
            AdCampaign.find({ advertiserId: req.user._id }).sort({ createdAt: -1 }).limit(50).lean(),
            SystemCatalog.find({ catalogType: 'country', enabled: { $ne: false } }).sort({ order: 1 }).lean(),
            SystemCatalog.find({ catalogType: 'gender' }).sort({ order: 1 }).lean(),
            Page.find({ ownerId: req.user._id }).limit(20).lean(),
            Group.find({ creatorId: req.user._id }).limit(20).lean(),
            Event.find({ creatorId: req.user._id }).limit(20).lean(),
        ]);
        let editCampaign = null;
        if (view === 'edit' && isOid(req.params.id)) {
            const c = await AdCampaign.findOne({ _id: req.params.id, advertiserId: req.user._id }).lean();
            if (c) {
                editCampaign = {
                    campaign_id: String(c._id),
                    campaign_title: c.title,
                    campaign_start_date: c.createdAt ? new Date(c.createdAt).toISOString().slice(0, 16) : '',
                    campaign_end_date: c.endsAt ? new Date(c.endsAt).toISOString().slice(0, 16) : '',
                    campaign_budget: c.budgetAmount || 500,
                    campaign_bidding: c.biddingType || 'click',
                    ads_title: c.sponsorName || c.title,
                    ads_description: c.content || '',
                    ads_url: c.ctaUrl || '/',
                    ads_image: c.imageUrl || '',
                    ads_type: 'url',
                    ads_placement: 'newsfeed',
                };
            }
        }
        return res.renderNova('ads.tpl', {
            page: 'ads',
            view,
            campaign: editCampaign,
            countries: countries.map((c) => ({ country_id: String(c._id), country_name: c.name, country_code: c.code })),
            genders: genders.map((g) => ({ gender_id: String(g._id), gender_name: g.name })),
            pages: myPages.map((p) => ({ page_id: String(p._id), page_title: p.name })),
            groups: myGroups.map((g) => ({ group_id: String(g._id), group_title: g.name })),
            events: myEvents.map((e) => ({ event_id: String(e._id), event_title: e.title })),
            campaigns: campaigns.map((c) => ({
                campaign_id: String(c._id),
                campaign_title: c.title,
                campaign_budget: c.budgetAmount || 0,
                campaign_spend: c.spentAmount || 0,
                campaign_views: c.impressions || c.views || 0,
                campaign_clicks: c.clicks || 0,
                campaign_is_approved: c.status === 'approved',
                campaign_is_declined: c.status === 'rejected',
                campaign_is_active: c.status === 'approved',
            })),
            page_title: 'Ads Manager — Grovia',
        });
    } catch (err) { return next(err); }
});

router.get('/packages', async (req, res, next) => {
    try {
        const pkgs = await ProPackage.find({ active: true }).sort({ order: 1 }).lean();
        const formattedPkgs = pkgs.map((p, idx) => ({
            package_id: String(p._id),
            name: p.name,
            price: Number(p.price || 0),
            period_num: p.periodNum || 1,
            period: p.period || 'month',
            color: p.color || '#0f6fec',
            icon: p.icon || '/nova/images/svg/modules/pro.svg',
            package_popular: idx === 1,
            custom_description: p.customDescription || '',
            verification_badge_enabled: Boolean(p.verificationBadgeEnabled),
            free_points: Number(p.pointsBonus || 0),
            boost_posts_enabled: Boolean(p.boostPostsEnabled),
            boost_posts: Number(p.boostPostsLimit || 0),
            boost_pages_enabled: Boolean(p.boostPagesEnabled),
            boost_pages: Number(p.boostPagesLimit || 0),
            boost_groups_enabled: Boolean(p.boostGroupsEnabled),
            boost_groups: Number(p.boostGroupsLimit || 0),
            boost_events_enabled: Boolean(p.boostEventsEnabled),
            boost_events: Number(p.boostEventsLimit || 0),
            pages_permission: true,
            groups_permission: true,
            events_permission: true,
            reels_permission: true,
            blogs_permission: true,
            market_permission: true,
            jobs_permission: true,
            courses_permission: true,
            funding_permission: true,
            offers_permission: true,
            live_permission: true,
            monetization_permission: true,
            ai_permission: true,
        }));
        return res.renderNova('packages.tpl', {
            page: 'packages',
            view: 'packages',
            highlight: Boolean(req.query.highlight),
            packages: formattedPkgs,
            packages_count: formattedPkgs.length,
            page_title: 'Grovia Pro Packages',
        });
    } catch (err) { return next(err); }
});

// =========================================================================
// 8. LIVE, MOVIES, GAMES, DATING, BLOGS, SUPPORT, DEVELOPERS, DIRECTORY, STATIC, CONTACTS, GET-APP
// =========================================================================
router.get('/live', requireAuth, (req, res) => res.renderNova('live.tpl', { page: 'live', page_title: 'Go Live — Grovia' }));

async function handleMoviesPage(req, res, next) {
    try {
        const genreDocs = await SystemCatalog.find({ catalogType: 'category', domain: 'movies' }).sort({ order: 1 }).lean();
        const genres = genreDocs.map((g) => ({
            genre_id: String(g._id),
            genre_name: g.name,
            genre_url: g.code || g.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            genre_description: g.description || '',
        }));
        const genreByName = new Map(genres.map((g) => [g.genre_name.toLowerCase(), g]));
        const mapMovie = (m) => ({
            movie_id: String(m._id),
            title: m.title,
            title_url: m.slug || String(m._id),
            description: m.description || '',
            poster: m.poster || '/images/events/02.jpg',
            source: m.source || '',
            source_type: m.sourceType || 'youtube',
            stars: m.stars || '',
            release_year: m.releaseYear || 2026,
            duration: m.duration || 90,
            is_paid: Boolean(m.isPaid && m.price > 0),
            price: Number(m.price || 0),
            views: Number(m.views || 0),
            can_watch: !m.isPaid || !m.price || Boolean(req.user && (m.purchasedBy || []).some((p) => String(p.userId) === String(req.user._id))),
            genres_list: (m.genres || []).map((gn) => genreByName.get(String(gn).toLowerCase()) || { genre_id: gn, genre_name: gn, genre_url: String(gn).toLowerCase() }),
        });

        const paramId = req.params.id || '';
        const isGenreView = req.path.includes('/movies/genre/');
        if (paramId && !isGenreView) {
            const doc = isOid(paramId) ? await Movie.findById(paramId) : await Movie.findOne({ slug: paramId });
            if (!doc) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Movie Not Found — Grovia' }, 404);
            doc.views = (doc.views || 0) + 1;
            await doc.save().catch(() => {});
            const movie = mapMovie(doc.toObject());
            return res.renderNova('movies.tpl', { page: 'movies', view: 'movie', movie, genres, page_title: `${movie.title} — Grovia Movies` });
        }

        const q = String(req.query.query || '').trim();
        const filter = {};
        let activeGenre = null;
        if (isGenreView) {
            activeGenre = genres.find((g) => g.genre_id === paramId || g.genre_url === req.params.slug || g.genre_url === paramId) || null;
            if (activeGenre) filter.genres = activeGenre.genre_name;
        }
        if (q) {
            const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [{ title: re }, { description: re }, { stars: re }];
        }
        const docs = await Movie.find(filter).sort({ views: -1, createdAt: -1 }).limit(60).lean();
        const mapped = docs.map(mapMovie);
        const isHome = !isGenreView && !q && !req.query.sort;
        const genreRows = genres.map((g) => ({
            genre: g,
            movies: mapped.filter((m) => m.genres_list.some((mg) => mg.genre_name.toLowerCase() === g.genre_name.toLowerCase())),
        })).filter((r) => r.movies.length > 0);

        return res.renderNova('movies.tpl', {
            page: 'movies',
            view: isGenreView ? 'genre' : '',
            home: isHome,
            genre: activeGenre,
            genres,
            movies: mapped.length ? mapped : null,
            hero_movies: mapped.slice(0, 4),
            row_trending: mapped.slice(0, 8),
            row_recent: [...mapped].reverse().slice(0, 8),
            genre_rows: genreRows,
            total: mapped.length,
            browse_query: q,
            search_clear_url: '/movies',
            page_title: activeGenre ? `${activeGenre.genre_name} Movies — Grovia` : 'Movies — Grovia',
        });
    } catch (err) { return next(err); }
}
router.get(['/movies', '/movies/genre/:id', '/movies/genre/:id/:slug', '/movies/:id', '/movies/:id/:slug'], handleMoviesPage);

async function handleGamesPage(req, res, next) {
    try {
        const genreDocs = await SystemCatalog.find({ catalogType: 'category', domain: 'games' }).sort({ order: 1 }).lean();
        const genres = genreDocs.map((g) => ({
            genre_id: String(g._id),
            genre_name: g.name,
            genre_url: g.code || g.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            genre_description: g.description || '',
        }));
        const genreByName = new Map(genres.map((g) => [g.genre_name.toLowerCase(), g]));
        const mapGame = (g) => {
            const pCount = Math.max(12, (g.players || []).length * 17 + 24);
            return {
                game_id: String(g._id),
                title: g.title,
                title_url: g.slug || String(g._id),
                description: g.description || '',
                thumbnail: g.thumbnail || '/images/post/4by3/01.jpg',
                source: g.source || 'https://play2048.co/',
                players: pCount,
                players_text: `${pCount}`,
                genres_list: (g.genres || []).map((gn) => genreByName.get(String(gn).toLowerCase()) || { genre_id: gn, genre_name: gn, genre_url: String(gn).toLowerCase() }),
            };
        };

        const paramId = req.params.id || '';
        const isPlayedView = req.path === '/games/played';
        const isGenreView = req.path.includes('/games/genre/');

        if (paramId && !isPlayedView && !isGenreView) {
            const doc = isOid(paramId) ? await Game.findById(paramId) : await Game.findOne({ slug: paramId });
            if (!doc) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Game Not Found — Grovia' }, 404);
            if (req.user) {
                const already = (doc.players || []).some((p) => String(p.userId) === String(req.user._id));
                if (!already) {
                    doc.players.push({ userId: req.user._id, lastPlayedAt: new Date() });
                    await doc.save().catch(() => {});
                }
            }
            const game = mapGame(doc.toObject());
            return res.renderNova('games.tpl', { page: 'games', view: 'game', game, genres, page_title: `${game.title} — Grovia Games` });
        }

        const q = String(req.query.query || '').trim();
        const filter = {};
        let activeGenre = null;
        if (isPlayedView && req.user) {
            filter['players.userId'] = req.user._id;
        } else if (isGenreView) {
            activeGenre = genres.find((g) => g.genre_id === paramId || g.genre_url === req.params.slug || g.genre_url === paramId) || null;
            if (activeGenre) filter.genres = activeGenre.genre_name;
        }
        if (q) {
            const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [{ title: re }, { description: re }];
        }
        const docs = await Game.find(filter).sort({ createdAt: -1 }).limit(60).lean();
        const mapped = docs.map(mapGame);
        const playedDocs = req.user ? await Game.find({ 'players.userId': req.user._id }).limit(12).lean() : [];
        const isHome = !isPlayedView && !isGenreView && !q && !req.query.sort;
        const genreRows = genres.map((g) => ({
            genre: g,
            games: mapped.filter((m) => m.genres_list.some((mg) => mg.genre_name.toLowerCase() === g.genre_name.toLowerCase())),
        })).filter((r) => r.games.length > 0);

        return res.renderNova('games.tpl', {
            page: 'games',
            view: isPlayedView ? 'played' : (isGenreView ? 'genre' : ''),
            home: isHome,
            genre: activeGenre,
            genres,
            games: mapped.length ? mapped : null,
            hero_games: mapped.slice(0, 4),
            row_popular: mapped.slice(0, 8),
            row_recent: [...mapped].reverse().slice(0, 8),
            row_played: playedDocs.length ? playedDocs.map(mapGame) : mapped.slice(0, 4),
            genre_rows: genreRows,
            total: mapped.length,
            browse_query: q,
            search_clear_url: '/games',
            page_title: activeGenre ? `${activeGenre.genre_name} Games — Grovia` : 'Games — Grovia',
        });
    } catch (err) { return next(err); }
}
router.get(['/games', '/games/played', '/games/genre/:id', '/games/genre/:id/:slug', '/games/:id', '/games/:id/:slug'], handleGamesPage);

router.get(['/dating', '/dating/:view'], requireAuth, async (req, res, next) => {
    try {
        const profiles = await DatingProfile.find({ active: true, userId: { $ne: req.user._id } }).populate('userId', 'firstName lastName username avatarUrl location headline').limit(20).lean();
        return res.renderNova('dating.tpl', { page: 'dating', view: req.params.view || '', profiles, page_title: 'Dating — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/blogs', '/blogs/new', '/blogs/category/:catId', '/blogs/category/:catId/:catSlug', '/blogs/:slug', '/blogs/:id/:slug'], async (req, res, next) => {
    try {
        const blogCats = (await SystemCatalog.find({ catalogType: 'category', domain: 'blogs' }).sort({ order: 1 }).lean()).map((c) => ({
            category_id: String(c._id),
            category_name: c.name,
            category_url: c.code || c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        }));
        if (req.path === '/blogs/new') return res.renderNova('blogs.tpl', { page: 'blogs', view: 'new', blogs_categories: blogCats, page_title: 'Write Article — Grovia' });
        if (req.params.catId) {
            const catRe = new RegExp(String(req.params.catSlug || req.params.catId).replace(/[-_]+/g, ' '), 'i');
            const docs = await BlogPost.find({ category: catRe }).populate('authorId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(40).lean();
            const articles = docs.map((b) => ({ post_id: String(b._id), title: b.title, title_url: b.slug || String(b._id), text_snippet: b.excerpt || '', cover: b.coverUrl || '/images/post/3by2/01.jpg', category_name: b.category || 'General', views: b.viewsCount || 0, time: b.createdAt ? new Date(b.createdAt).toISOString() : '' }));
            return res.renderNova('blogs.tpl', { page: 'blogs', view: 'category', articles, blogs_categories: blogCats, page_title: 'Blogs — Grovia' });
        }
        const lookupId = req.params.id || req.params.slug;
        if (lookupId) {
            const b = (isOid(lookupId) ? await BlogPost.findById(lookupId).populate('authorId', 'firstName lastName username avatarUrl').lean() : null)
                || await BlogPost.findOne({ slug: req.params.slug || lookupId }).populate('authorId', 'firstName lastName username avatarUrl').lean();
            if (!b) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Article Not Found — Grovia' }, 404);
            return res.renderNova('blogs.tpl', { page: 'blogs', view: 'article', article: { post_id: String(b._id), title: b.title, text: b.body, cover: b.coverUrl, category_name: b.category, views: b.viewsCount || 0 }, blogs_categories: blogCats, page_title: `${b.title} — Grovia` });
        }
        const docs = await BlogPost.find().populate('authorId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(40).lean();
        const articles = docs.map((b) => ({ post_id: String(b._id), title: b.title, title_url: b.slug || String(b._id), text_snippet: b.excerpt || '', cover: b.coverUrl || '/images/post/3by2/01.jpg', category_name: b.category || 'General', views: b.viewsCount || 0, time: b.createdAt ? new Date(b.createdAt).toISOString() : '' }));
        return res.renderNova('blogs.tpl', { page: 'blogs', view: '', articles, blogs_categories: blogCats, page_title: 'Blogs — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/support', '/support/tickets', '/support/tickets/:id'], requireAuth, async (req, res, next) => {
    try {
        const tickets = await SupportTicket.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(40).lean();
        return res.renderNova('support.tpl', { page: 'support', view: req.params.id ? 'ticket' : '', tickets, page_title: 'Support Center — Grovia' });
    } catch (err) { return next(err); }
});

router.get(['/developers', '/developers/:view', '/developers/:view/:id'], requireAuth, async (req, res, next) => {
    try {
        const apps = await DeveloperApp.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean();
        return res.renderNova('developers.tpl', {
            page: 'developers',
            view: req.params.view || '',
            apps: apps.map((a) => ({ app_id: String(a._id), app_auth_id: a.appAuthId, app_auth_secret: a.appAuthSecret, app_name: a.name, app_domain: a.domain, app_icon: a.icon || '/images/pwa/icon-192.png' })),
            page_title: 'Grovia Developers',
        });
    } catch (err) { return next(err); }
});

router.get('/api/oauth', requireAuth, async (req, res) => {
    const app = req.query.app_id ? await DeveloperApp.findOne({ appAuthId: req.query.app_id }).lean() : null;
    return res.renderNova('app_oauth.tpl', { page: 'app_oauth', app: app ? { app_id: String(app._id), app_name: app.name, app_icon: app.icon || '/images/pwa/icon-192.png' } : {}, page_title: 'Authorize App — Grovia' });
});

router.get(['/directory', '/directory/:view'], async (req, res, next) => {
    try {
        const [users, pages, groups, events] = await Promise.all([
            User.find({ status: 'active' }).limit(20).lean(),
            Page.find().limit(20).lean(),
            Group.find().limit(20).lean(),
            Event.find().limit(20).lean(),
        ]);
        return res.renderNova('directory.tpl', { page: 'directory', view: req.params.view || '', rows: users.map((u) => toSngineUser(u)), pages, groups, events, page_title: 'Directory — Grovia' });
    } catch (err) { return next(err); }
});

router.get('/static/:url', async (req, res) => {
    const doc = await StaticPage.findOne({ itemType: 'static_page', url: req.params.url }).lean();
    if (!doc) return res.status(404).renderNova('404.tpl', { page: '404', page_title: 'Page Not Found — Grovia' }, 404);
    return res.renderNova('static.tpl', { page: 'static', static_page: { page_title: doc.title, page_text: doc.text }, page_title: `${doc.title} — Grovia` });
});

router.get('/contacts', (req, res) => res.renderNova('contact.tpl', { page: 'contact', page_title: 'Contact Grovia' }));
router.get('/privacy-and-terms', (req, res) => {
    return res.renderNova('static.tpl', {
        page: 'static',
        static_page: {
            page_title: 'Grovia Privacy Policy & Terms of Service',
            page_text: req.platformConfig?.privacyTermsHtml || '<p>Grovia protects your personal data, encrypted sessions, and community safety across all Pan-African campuses and workspaces. You retain full ownership of your posts, media, and messages.</p>',
        },
        page_title: 'Privacy & Terms — Grovia',
    });
});
router.get('/get-app', (req, res) => {
    if (!req.platformConfig?.showAppDownloadPage && (!req.user || !['admin', 'super_admin'].includes(req.user.role))) {
        return res.redirect('/');
    }
    return res.renderNova('apps.tpl', { page: 'apps', page_title: 'Install Grovia App' });
});
router.get('/offline', (req, res) => res.render('offline'));

// =========================================================================
// 9. ALL 21 USER SETTINGS TABS (/settings, /settings/:view, /settings/:view/:sub_view)
// =========================================================================
router.get(['/settings', '/settings/:view', '/settings/:view/:sub_view'], requireAuth, async (req, res, next) => {
    try {
        const view = req.params.view || '';
        const subView = req.params.sub_view || '';
        const [sessions, blocks, addresses, plans] = await Promise.all([
            SessionActivity.find({ userId: req.user._id }).sort({ lastSeenAt: -1 }).limit(20).lean(),
            req.user.blockedUserIds?.length ? User.find({ _id: { $in: req.user.blockedUserIds } }).lean() : Promise.resolve([]),
            UserSocialMeta.find({ metaType: 'user_address', userId: req.user._id }).lean(),
            MonetizationPlan.find({ creatorId: req.user._id }).lean(),
        ]);
        return res.renderNova('settings.tpl', {
            page: 'settings',
            view,
            sub_view: subView,
            sessions: sessions.map((s) => ({ session_id: String(s._id), user_browser: s.userAgent || 'Browser', user_os: s.device || 'Web', user_ip: s.ip || '', session_date: s.lastSeenAt ? new Date(s.lastSeenAt).toISOString() : '' })),
            blocks: blocks.map((b) => toSngineUser(b)),
            addresses: addresses.map((a) => ({ address_id: String(a._id), address_title: a.title, ...(a.data || {}) })),
            monetization_plans: plans.map((p) => ({ plan_id: String(p._id), title: p.title, price: p.price, period_num: p.periodNum, period: p.period })),
            page_title: 'Settings — Grovia',
        });
    } catch (err) { return next(err); }
});

// =========================================================================
// 10. SEO & SYSTEM ROUTES (/sitemap.xml, /robots.txt, /llms.txt)
// =========================================================================
router.get('/robots.txt', (req, res) => {
    res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /admincp\nDisallow: /modcp\nSitemap: /sitemap.xml\n');
});
router.get('/llms.txt', (req, res) => {
    res.type('text/plain').send('# Grovia\nGrovia is the Pan-African social network for students, creators, and professionals.\n');
});
router.get('/sitemap.xml', (req, res) => {
    const host = `${req.protocol}://${req.get('host')}`;
    const urls = ['/', '/people', '/pages', '/groups', '/events', '/jobs', '/courses', '/market', '/forums', '/blogs'];
    const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${host}${u}</loc></url>`).join('')}</urlset>`;
    res.type('application/xml').send(xml);
});

// =========================================================================
// 11. USER PROFILES (/my-profile, /u/:username, /:username, /:username/:view)
// =========================================================================
async function renderProfileView(req, res, next, usernameParam, viewParam = '') {
    try {
        const cleanUser = String(usernameParam || '').toLowerCase().trim();
        const target = await User.findOne({ username: cleanUser }).lean();
        if (!target) return next();

        const viewerId = req.user ? String(req.user._id) : null;
        const rels = await getViewerRelations(viewerId);
        const { storyUserSet, unviewedStorySet } = await getActiveStories(viewerId);
        const [posts, followersDocs, followingDocs] = await Promise.all([
            getNewsfeedPosts(req, { authorId: target._id, view: 'posts_profile' }),
            Follow.find({ targetType: 'user', targetId: target._id }).populate('followerId', 'firstName lastName username avatarUrl isVerifiedBadge').limit(40).lean(),
            Follow.find({ followerId: target._id, targetType: 'user' }).select('targetId').limit(40).lean(),
        ]);
        const followingIds = followingDocs.map((f) => f.targetId).filter(Boolean);
        const followingUsers = followingIds.length ? await User.find({ _id: { $in: followingIds } }).select('firstName lastName username avatarUrl isVerifiedBadge').lean() : [];

        const relOpts = { ...rels, storyUserSet, unviewedStorySet };
        const profile = {
            ...toSngineUser(target, relOpts),
            followers: followersDocs.filter((f) => f.followerId).map((f) => toSngineUser(f.followerId, relOpts)),
            followings: followingUsers.map((u) => toSngineUser(u, relOpts)),
            friends: followersDocs.filter((f) => f.followerId).map((f) => toSngineUser(f.followerId, relOpts)),
            photos: posts.flatMap((p) => p.photos || []).slice(0, 12),
            albums: [],
            videos: posts.filter((p) => p.video).map((p) => p.video),
            reels: posts.filter((p) => p.reel).map((p) => p.reel),
            pages: [],
            groups: [],
            events: [],
        };

        return res.renderNova('profile.tpl', {
            page: 'profile',
            view: viewParam,
            profile,
            posts,
            pinned_post: posts.find((p) => p.is_pinned) || null,
            page_title: `${profile.user_fullname} (@${profile.user_name}) — Grovia`,
        });
    } catch (err) {
        return next(err);
    }
}

router.get('/my-profile', requireAuth, (req, res, next) => renderProfileView(req, res, next, req.user.username, ''));
router.get('/u/:username', (req, res, next) => renderProfileView(req, res, next, req.params.username, ''));
router.get('/:username', (req, res, next) => {
    const seg = String(req.params.username || '');
    if (/^(api|auth|includes|content|nova|images|css|js|uploads|pusher|admincp|modcp|admin|favicon|manifest|sw\.js)/i.test(seg)) return next();
    return renderProfileView(req, res, next, seg, '');
});
router.get('/:username/:view', (req, res, next) => {
    const seg = String(req.params.username || '');
    if (/^(api|auth|includes|content|nova|images|css|js|uploads|pusher|admincp|modcp|admin)/i.test(seg)) return next();
    return renderProfileView(req, res, next, seg, req.params.view || '');
});

module.exports = router;
