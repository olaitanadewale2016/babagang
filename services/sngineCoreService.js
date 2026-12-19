'use strict';

const mongoose = require('mongoose');
const {
    User,
    Post,
    Comment,
    Reaction,
    SavedPost,
    HiddenPost,
    Follow,
    Connection,
    Story,
    Album,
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
    MediaCatalog,
    SystemCatalog,
    ProPackage,
    MarketProduct,
    JobListing,
    CourseListing,
    FundingCampaign,
    OfferListing,
    Forum,
    Merit,
    Gift,
    LiveStream,
} = require('../models');

const FEELINGS = [
    { action: 'happy', text: 'Happy', icon: 'happy', placeholder: '' },
    { action: 'loved', text: 'Loved', icon: 'loved', placeholder: '' },
    { action: 'excited', text: 'Excited', icon: 'excited', placeholder: '' },
    { action: 'blessed', text: 'Blessed', icon: 'blessed', placeholder: '' },
    { action: 'grateful', text: 'Grateful', icon: 'grateful', placeholder: '' },
    { action: 'motivated', text: 'Motivated', icon: 'motivated', placeholder: '' },
    { action: 'proud', text: 'Proud', icon: 'proud', placeholder: '' },
    { action: 'celebrating', text: 'Celebrating', icon: 'celebrating', placeholder: '' },
    { action: 'strong', text: 'Strong', icon: 'strong', placeholder: '' },
    { action: 'sad', text: 'Sad', icon: 'sad', placeholder: '' },
    { action: 'tired', text: 'Tired', icon: 'tired', placeholder: '' },
];

const FEELING_TYPES = [
    { action: 'watching', text: 'Watching', icon: 'watching', placeholder: 'What are you watching?' },
    { action: 'playing', text: 'Playing', icon: 'playing', placeholder: 'What are you playing?' },
    { action: 'listening', text: 'Listening to', icon: 'listening', placeholder: 'What are you listening to?' },
    { action: 'reading', text: 'Reading', icon: 'reading', placeholder: 'What are you reading?' },
    { action: 'traveling', text: 'Traveling to', icon: 'traveling', placeholder: 'Where are you traveling?' },
    { action: 'attending', text: 'Attending', icon: 'attending', placeholder: 'What are you attending?' },
    { action: 'celebrating', text: 'Celebrating', icon: 'celebrating', placeholder: 'What are you celebrating?' },
];

function isOid(v) {
    return mongoose.Types.ObjectId.isValid(String(v || ''));
}

function toSngineUser(u, opts = {}) {
    if (!u) return null;
    const fullName = [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username || 'Member';
    const uid = String(u._id);
    const onlineCutoff = Date.now() - 10 * 60 * 1000;
    return {
        user_id: uid,
        user_name: u.username,
        user_firstname: u.firstName || '',
        user_lastname: u.lastName || '',
        user_fullname: fullName,
        user_picture: u.avatarUrl || '/images/avatar/placeholder.jpg',
        user_cover: u.coverUrl || '',
        user_verified: Boolean(u.isVerifiedBadge || u.planTier === 'pro'),
        user_subscribed: u.planTier === 'pro',
        user_is_online: Boolean(u.lastActiveAt && new Date(u.lastActiveAt).getTime() >= onlineCutoff),
        user_biography: u.bio || '',
        user_work_title: u.designation || u.headline || '',
        user_work_place: (u.workplaces && u.workplaces[0] && u.workplaces[0].company) || '',
        user_current_city: u.location || '',
        user_hometown: u.hometown || '',
        user_country: u.geo?.country || 'Nigeria',
        user_gender: u.gender || '',
        user_birthdate: u.privacyPrefs?.hideBirthday ? '' : (u.birthday ? new Date(u.birthday).toISOString().slice(0, 10) : ''),
        user_website: u.website || '',
        user_followers_count: u.followersCount || 0,
        user_following_count: u.followingCount || 0,
        user_friends_count: u.connectionsCount || 0,
        user_posts_count: u.postsCount || 0,
        user_is_founder: Boolean(u.isFounder),
        i_follow: Boolean(opts.followingSet && opts.followingSet.has(uid)),
        follows_me: Boolean(opts.followersSet && opts.followersSet.has(uid)),
        we_friends: Boolean(opts.friendsSet && opts.friendsSet.has(uid)),
        i_request: Boolean(opts.sentReqSet && opts.sentReqSet.has(uid)),
        he_request: Boolean(opts.recvReqSet && opts.recvReqSet.has(uid)),
        connection: opts.friendsSet?.has(uid) ? 'friend' : (opts.sentReqSet?.has(uid) ? 'cancel' : (opts.recvReqSet?.has(uid) ? 'request' : 'add')),
        mutual_friends_count: 0,
        has_story: Boolean(opts.storyUserSet && opts.storyUserSet.has(uid)),
        has_unviewed_story: Boolean(opts.unviewedStorySet && opts.unviewedStorySet.has(uid)),
    };
}

function toSngineComment(c, viewerId) {
    const author = c.authorId && typeof c.authorId === 'object' ? c.authorId : null;
    const fullName = author ? ([author.firstName, author.lastName].filter(Boolean).join(' ') || author.username) : 'Member';
    return {
        comment_id: String(c._id),
        node_id: String(c.targetId || ''),
        node_type: c.targetType || 'post',
        user_id: author ? String(author._id) : String(c.authorId || ''),
        author_name: fullName,
        author_url: author ? `/${author.username}` : '/',
        author_picture: author?.avatarUrl || '/images/avatar/placeholder.jpg',
        author_verified: Boolean(author?.isVerifiedBadge || author?.planTier === 'pro'),
        text: c.content || '',
        text_plain: c.content || '',
        image: c.mediaUrl || '',
        time: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
        reactions_total_count: c.likesCount || 0,
        i_react: false,
        i_reaction: '',
        replies: 0,
        edit_comment: Boolean(viewerId && author && String(author._id) === String(viewerId)),
        delete_comment: Boolean(viewerId && author && String(author._id) === String(viewerId)),
    };
}

function toSnginePost(p, ctx = {}) {
    const author = p.authorId && typeof p.authorId === 'object' ? p.authorId : null;
    const pid = String(p._id);
    const authorIdStr = author ? String(author._id) : String(p.authorId || '');
    const fullName = author ? ([author.firstName, author.lastName].filter(Boolean).join(' ') || author.username) : 'Grovia Member';
    const viewerId = ctx.viewerId ? String(ctx.viewerId) : null;
    const viewerLang = ctx.viewerLang || 'en';

    // Grovia EN <-> FR auto-translation metadata
    let displayText = p.content || '';
    let translatedFrom = '';
    if (p.translations && viewerLang === 'fr' && p.translations.fr && p.detectedLang === 'en') {
        displayText = p.translations.fr;
        translatedFrom = 'en';
    } else if (p.translations && viewerLang === 'en' && p.translations.en && p.detectedLang === 'fr') {
        displayText = p.translations.en;
        translatedFrom = 'fr';
    }

    const mediaList = Array.isArray(p.media) ? p.media : [];
    const photos = mediaList
        .filter((m) => !String(m.mimeType || '').startsWith('video/'))
        .map((m, idx) => ({
            photo_id: `${pid}_${idx}`,
            post_id: pid,
            source: m.url,
            blur: false,
        }));
    const firstVideo = mediaList.find((m) => String(m.mimeType || '').startsWith('video/'));

    let postType = p.type || '';
    if (postType === 'text') postType = '';
    else if (postType === 'photo' || (photos.length > 0 && !postType)) postType = 'photos';
    else if (postType === 'video' || firstVideo) postType = p.type === 'reel' ? 'reel' : 'video';

    const myReaction = ctx.reactionMap ? ctx.reactionMap.get(pid) : null;
    const isSaved = ctx.savedSet ? ctx.savedSet.has(pid) : false;
    const postComments = (ctx.commentsMap && ctx.commentsMap.get(pid)) || [];

    const reactionsSummary = {
        like: p.reactionsBreakdown?.like || p.likesCount || 0,
        love: p.reactionsBreakdown?.love || 0,
        haha: p.reactionsBreakdown?.haha || 0,
        yay: 0,
        wow: p.reactionsBreakdown?.wow || 0,
        sad: p.reactionsBreakdown?.sad || 0,
        angry: 0,
    };
    const totalReactions = Math.max(
        p.likesCount || 0,
        Object.values(reactionsSummary).reduce((a, b) => a + b, 0)
    );
    const fmtNum = (n) => {
        const v = Number(n) || 0;
        if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
        if (v >= 1e3) return `${(v / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
        return String(v);
    };
    const safeHtmlText = String(displayText || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\r?\n/g, '<br>')
        .replace(/#([a-zA-Z0-9_]{2,40})/g, '<a href="/search/hashtag/$1">#$1</a>');
    const translatedHint = translatedFrom
        ? `<div class="mt-1.5 text-xs text-base-content/50">${viewerLang === 'fr' ? (translatedFrom === 'en' ? 'Traduit de l’anglais' : '') : (translatedFrom === 'fr' ? 'Translated from French' : '')}</div>`
        : '';

    const hasStory = Boolean(ctx.storyUserSet && ctx.storyUserSet.has(authorIdStr));
    const hasUnviewedStory = Boolean(ctx.unviewedStorySet && ctx.unviewedStorySet.has(authorIdStr));
    const commentsTotal = Math.max(p.commentsCount || 0, postComments.length);
    const sharesTotal = p.sharesCount || 0;
    const viewsTotal = p.viewsCount || 0;

    const out = {
        post_id: pid,
        post_type: postType,
        can_get_details: true,
        needs_pro_package: false,
        needs_permission: false,
        needs_payment: false,
        user_id: authorIdStr,
        user_type: p.pageId ? 'page' : 'user',
        post_author_id: authorIdStr,
        post_author_name: p.sponsoredMeta?.sponsorName || fullName,
        post_author_url: author ? `/${author.username}` : '/',
        post_author_picture: p.sponsoredMeta?.sponsorLogoUrl || author?.avatarUrl || '/images/avatar/placeholder.jpg',
        post_author_verified: Boolean(author?.isVerifiedBadge || author?.planTier === 'pro'),
        post_author_online: Boolean(author?.lastActiveAt && (Date.now() - new Date(author.lastActiveAt).getTime()) < 600000),
        user_subscribed: Boolean(author?.planTier === 'pro'),
        package_name: author?.planTier === 'pro' ? 'Grovia Pro' : '',
        i_follow_author: Boolean(!viewerId || viewerId === authorIdStr || (ctx.followingSet && ctx.followingSet.has(authorIdStr))),
        author_story: hasStory ? (hasUnviewedStory ? 'unseen' : 'seen') : '',
        text: safeHtmlText + translatedHint,
        text_plain: p.content || '',
        translated_from: translatedFrom,
        time: p.createdAt ? new Date(p.createdAt).toISOString() : new Date().toISOString(),
        privacy: p.audience === 'only_me' ? 'me' : (p.audience || 'public'),
        location: p.locationCheckIn || p.geo?.label || '',
        feeling_action: p.feelingActivity ? 'Feeling' : '',
        feeling_value: p.feelingActivity || '',
        feeling_icon: (p.feelingActivity || '').toLowerCase(),
        is_anonymous: Boolean(p.isAnonymous),
        is_pinned: Boolean(p.isPinned),
        boosted: Boolean(p.isBoosted || p.type === 'sponsored'),
        is_sponsored: p.type === 'sponsored',
        sponsored_meta: p.sponsoredMeta || null,
        photo_layout: 'classic',
        photos,
        photos_num: photos.length,
        video: firstVideo ? {
            video_id: pid,
            source: firstVideo.url,
            thumbnail: firstVideo.thumbUrl || '/images/post/3by2/01.jpg',
            views: viewsTotal,
            width: 1280,
            height: 720,
        } : null,
        reel: (postType === 'reel' && firstVideo) ? {
            reel_id: pid,
            source: firstVideo.url,
            thumbnail: firstVideo.thumbUrl || '/images/post/3by2/01.jpg',
            views: viewsTotal,
        } : null,
        poll: p.poll && p.poll.options && p.poll.options.length ? {
            poll_id: pid,
            votes: p.poll.options.reduce((s, o) => s + (o.votesCount || 0), 0),
            options: p.poll.options.map((o) => {
                const total = p.poll.options.reduce((s, x) => s + (x.votesCount || 0), 0) || 1;
                return {
                    option_id: String(o._id),
                    text: o.text,
                    votes: o.votesCount || 0,
                    percentage: Math.round(((o.votesCount || 0) / total) * 100),
                    checked: Boolean(viewerId && (p.poll.voters || []).some((v) => String(v.userId) === viewerId && String(v.optionId) === String(o._id))),
                };
            }),
        } : null,
        link: p.linkMeta && p.linkMeta.url ? {
            source_url: p.linkMeta.url,
            source_host: p.linkMeta.host || '',
            source_title: p.linkMeta.title || '',
            source_text: p.linkMeta.text || '',
            source_thumbnail: p.linkMeta.thumbnail || '',
        } : null,
        audio: p.audioMeta && p.audioMeta.url ? { source: p.audioMeta.url } : null,
        file: p.fileMeta && p.fileMeta.url ? { source: p.fileMeta.url, name: p.fileMeta.name || 'Attachment' } : null,
        reactions: reactionsSummary,
        reactions_total_count: totalReactions,
        reactions_total_count_formatted: fmtNum(totalReactions),
        i_react: Boolean(myReaction),
        i_reaction: myReaction || '',
        comments: commentsTotal,
        comments_formatted: fmtNum(commentsTotal),
        post_comments: postComments,
        shares: sharesTotal,
        shares_formatted: fmtNum(sharesTotal),
        views: viewsTotal,
        views_formatted: fmtNum(viewsTotal),
        comments_disabled: Boolean(p.commentsDisabled),
        i_save: isSaved,
        manage_post: Boolean(viewerId && (viewerId === authorIdStr || ctx.isAdmin)),
        author_id: authorIdStr,
        source: ctx.source || 'newsfeed',
        custom_fields: { basic: [] },
        origin: null,
    };

    if (p.repostOfId && typeof p.repostOfId === 'object' && p.repostOfId._id) {
        out.post_type = 'shared';
        out.origin = toSnginePost(p.repostOfId, { ...ctx, commentsMap: null });
    }

    return out;
}

async function getViewerRelations(viewerId) {
    const empty = {
        followingSet: new Set(),
        followersSet: new Set(),
        friendsSet: new Set(),
        sentReqSet: new Set(),
        recvReqSet: new Set(),
        hiddenPostIds: [],
        savedSet: new Set(),
    };
    if (!viewerId || !isOid(viewerId)) return empty;

    const [following, followers, connections, hidden, saved] = await Promise.all([
        Follow.find({ followerId: viewerId, targetType: 'user' }).select('targetId').lean(),
        Follow.find({ targetType: 'user', targetId: viewerId }).select('followerId').lean(),
        Connection.find({ $or: [{ requesterId: viewerId }, { recipientId: viewerId }] }).lean(),
        HiddenPost.find({ userId: viewerId }).select('postId').lean(),
        SavedPost.find({ userId: viewerId }).select('postId').lean(),
    ]);

    for (const f of following) empty.followingSet.add(String(f.targetId));
    for (const f of followers) empty.followersSet.add(String(f.followerId));
    for (const c of connections) {
        const other = String(c.requesterId) === String(viewerId) ? String(c.recipientId) : String(c.requesterId);
        if (c.status === 'accepted') empty.friendsSet.add(other);
        else if (c.status === 'pending') {
            if (String(c.requesterId) === String(viewerId)) empty.sentReqSet.add(other);
            else empty.recvReqSet.add(other);
        }
    }
    empty.hiddenPostIds = hidden.map((h) => h.postId);
    for (const s of saved) empty.savedSet.add(String(s.postId));
    return empty;
}

/**
 * Fetch 24-hour active stories preserving Grovia's rules:
 * - Only active (< 24h) items
 * - Chronological order (oldest first, most recent last!)
 * - Video items carry previewUrl thumbnail
 * - Per-viewer blue vs grey seen ring state
 */
async function getActiveStories(viewerId) {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const docs = await Story.find({ updatedAt: { $gte: cutoff } })
        .populate('authorId', 'firstName lastName username avatarUrl isVerifiedBadge planTier')
        .sort({ updatedAt: -1 })
        .limit(40)
        .lean();

    const users = [];
    let mine = null;
    const storyUserSet = new Set();
    const unviewedStorySet = new Set();

    for (const doc of docs) {
        if (!doc.authorId) continue;
        const activeItems = (doc.items || [])
            .filter((it) => !it.isArchived && (!it.createdAt || new Date(it.createdAt) >= cutoff))
            .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)); // oldest -> recent last!
        if (!activeItems.length) continue;

        const uid = String(doc.authorId._id);
        storyUserSet.add(uid);
        const allSeen = viewerId
            ? activeItems.every((it) => (it.seenByUserIds || []).some((sid) => String(sid) === String(viewerId)))
            : false;
        if (!allSeen) unviewedStorySet.add(uid);

        const latest = activeItems[activeItems.length - 1];
        const fullName = [doc.authorId.firstName, doc.authorId.lastName].filter(Boolean).join(' ') || doc.authorId.username;
        const previewSrc = latest.previewUrl || latest.url || '';

        const entry = {
            story_id: String(doc._id),
            user_id: uid,
            user_name: doc.authorId.username,
            user_fullname: fullName,
            user_firstname: doc.authorId.firstName || fullName,
            user_picture: doc.authorId.avatarUrl || '/images/avatar/placeholder.jpg',
            user_verified: Boolean(doc.authorId.isVerifiedBadge || doc.authorId.planTier === 'pro'),
            photo: previewSrc,
            preview: previewSrc,
            type: latest.type || 'photo',
            is_video: latest.type === 'video',
            seen: allSeen,
            unviewed: !allSeen,
            items_count: activeItems.length,
            items: activeItems.map((it) => ({
                item_id: String(it._id),
                type: it.type || 'photo',
                src: it.url,
                preview: it.previewUrl || it.url,
                length: it.durationSec || 5,
                link: it.link || '',
                linkText: it.linkText || '',
                caption: it.caption || '',
                time: it.createdAt ? Math.floor(new Date(it.createdAt).getTime() / 1000) : Math.floor(Date.now() / 1000),
                views_count: (it.views || []).length || (it.seenByUserIds || []).length,
            })),
        };
        if (viewerId && uid === String(viewerId)) mine = entry;
        else users.push(entry);
    }

    return {
        stories: { mine, users, has_more: false },
        storyUserSet,
        unviewedStorySet,
    };
}

/**
 * Location-aware & recency-aware feed query matching Grovia's Facebook-style ranking + owner's latest post first.
 */
async function getNewsfeedPosts(req, opts = {}) {
    const viewerId = req.user ? String(req.user._id) : null;
    const rels = await getViewerRelations(viewerId);
    const limit = Math.min(Number(opts.limit || 15), 40);
    const offset = Math.max(Number(opts.offset || 0), 0);
    const view = opts.view || 'newsfeed';

    const filter = { isHiddenByMod: { $ne: true }, isPending: { $ne: true } };
    if (rels.hiddenPostIds.length) filter._id = { $nin: rels.hiddenPostIds };
    if (opts.authorId && isOid(opts.authorId)) filter.authorId = opts.authorId;
    if (opts.pageId && isOid(opts.pageId)) filter.pageId = opts.pageId;
    if (opts.groupId && isOid(opts.groupId)) filter.groupId = opts.groupId;
    if (opts.eventId && isOid(opts.eventId)) filter.eventId = opts.eventId;
    if (opts.filterType && opts.filterType !== 'all') filter.type = opts.filterType;
    if (opts.hashtag) filter.hashtags = String(opts.hashtag).toLowerCase().replace(/^#/, '');

    if (view === 'saved' && viewerId) {
        filter._id = { $in: [...rels.savedSet].filter(isOid) };
    } else if (view === 'scheduled' && viewerId) {
        filter.authorId = viewerId;
        filter.isScheduled = true;
    } else if (view === 'boosted_posts') {
        filter.$or = [{ isBoosted: true }, { type: 'sponsored' }];
    } else if (view === 'watch') {
        filter.$or = [{ type: 'video' }, { 'media.mimeType': /^video\//i }];
    } else if (view === 'reels') {
        filter.$or = [{ type: 'reel' }, { type: 'video' }];
    }

    const sort = view === 'popular' ? { engagementScore: -1, likesCount: -1, createdAt: -1 } : { createdAt: -1 };
    const [rawPosts, activeStoriesMeta] = await Promise.all([
        Post.find(filter)
            .populate('authorId', 'firstName lastName username avatarUrl isVerifiedBadge planTier lastActiveAt')
            .populate({
                path: 'repostOfId',
                populate: { path: 'authorId', select: 'firstName lastName username avatarUrl isVerifiedBadge planTier' },
            })
            .sort(sort)
            .skip(offset)
            .limit(limit)
            .lean(),
        getActiveStories(viewerId),
    ]);

    // Soft location-aware boost for Facebook-like relevance (never drops posts, just gently elevates local match when city matches)
    const viewerCity = (req.viewerGeo?.city || req.user?.geo?.city || '').toLowerCase();
    let ordered = rawPosts;
    if (view === 'newsfeed' && viewerCity && offset === 0) {
        const nowMs = Date.now();
        ordered = [...rawPosts].sort((a, b) => {
            const aMineFresh = viewerId && String(a.authorId?._id) === viewerId && (nowMs - new Date(a.createdAt).getTime()) < 120000;
            const bMineFresh = viewerId && String(b.authorId?._id) === viewerId && (nowMs - new Date(b.createdAt).getTime()) < 120000;
            if (aMineFresh !== bMineFresh) return aMineFresh ? -1 : 1;
            const aLocal = String(a.locationCheckIn || a.geo?.city || '').toLowerCase().includes(viewerCity) ? 1 : 0;
            const bLocal = String(b.locationCheckIn || b.geo?.city || '').toLowerCase().includes(viewerCity) ? 1 : 0;
            const aScore = new Date(a.createdAt).getTime() + aLocal * 3600000;
            const bScore = new Date(b.createdAt).getTime() + bLocal * 3600000;
            return bScore - aScore;
        });
    }

    // Interleave sponsored posts so ads never stack back-to-back without dropping any post
    const organic = ordered.filter((p) => p.type !== 'sponsored');
    const sponsored = ordered.filter((p) => p.type === 'sponsored');
    const interleaved = [];
    let sIdx = 0;
    for (let i = 0; i < organic.length; i += 1) {
        interleaved.push(organic[i]);
        if ((i + 1) % 5 === 0 && sIdx < sponsored.length) {
            interleaved.push(sponsored[sIdx++]);
        }
    }
    while (sIdx < sponsored.length) interleaved.push(sponsored[sIdx++]);
    const finalDocs = interleaved;
    const postIds = finalDocs.map((p) => p._id);

    const [myReactions, recentComments] = await Promise.all([
        viewerId
            ? Reaction.find({ userId: viewerId, targetType: 'post', targetId: { $in: postIds } }).lean()
            : Promise.resolve([]),
        Comment.find({ targetType: 'post', targetId: { $in: postIds }, parentCommentId: null })
            .populate('authorId', 'firstName lastName username avatarUrl isVerifiedBadge planTier')
            .sort({ createdAt: -1 })
            .limit(postIds.length * 3)
            .lean(),
    ]);

    const reactionMap = new Map(myReactions.map((r) => [String(r.targetId), r.type || 'like']));
    const commentsMap = new Map();
    for (const c of recentComments) {
        const k = String(c.targetId);
        if (!commentsMap.has(k)) commentsMap.set(k, []);
        if (commentsMap.get(k).length < 3) commentsMap.get(k).push(toSngineComment(c, viewerId));
    }

    const isAdmin = req.user && ['admin', 'super_admin', 'moderator'].includes(req.user.role);
    return finalDocs.map((p) => toSnginePost(p, {
        viewerId,
        viewerLang: req.viewerLang || 'en',
        reactionMap,
        savedSet: rels.savedSet,
        followingSet: rels.followingSet,
        storyUserSet: activeStoriesMeta.storyUserSet,
        unviewedStorySet: activeStoriesMeta.unviewedStorySet,
        commentsMap,
        isAdmin,
        source: view,
    }));
}

async function getNewsfeedSidebarContext(req) {
    const viewerId = req.user ? String(req.user._id) : null;
    const rels = await getViewerRelations(viewerId);
    const { stories, storyUserSet, unviewedStorySet } = await getActiveStories(viewerId);

    const [
        peopleDocs,
        proDocs,
        pagesDocs,
        groupsDocs,
        eventsDocs,
        blogsDocs,
        adsDocs,
        coloredPatterns,
        videoCats,
        hashtagPosts,
    ] = await Promise.all([
        User.find(viewerId ? { _id: { $ne: viewerId }, status: 'active' } : { status: 'active' }).sort({ followersCount: -1, createdAt: -1 }).limit(12).lean(),
        User.find({ planTier: 'pro', status: 'active' }).limit(8).lean(),
        Page.find().sort({ followersCount: -1 }).limit(6).lean(),
        Group.find().sort({ membersCount: -1 }).limit(6).lean(),
        Event.find().sort({ startAt: 1 }).limit(6).lean(),
        BlogPost.find().populate('authorId', 'firstName lastName username avatarUrl').sort({ createdAt: -1 }).limit(4).lean(),
        AdCampaign.find({ status: 'approved' }).sort({ createdAt: -1 }).limit(4).lean(),
        MediaCatalog.find({ catalogType: 'colored_pattern', active: true }).sort({ order: 1 }).lean(),
        SystemCatalog.find({ catalogType: 'category', domain: 'videos' }).sort({ order: 1 }).lean(),
        Post.find({ hashtags: { $exists: true, $ne: [] } }).select('hashtags').sort({ createdAt: -1 }).limit(100).lean(),
    ]);

    // Trending hashtags aggregation
    const tagCounts = {};
    for (const p of hashtagPosts) {
        for (const h of p.hashtags || []) tagCounts[h] = (tagCounts[h] || 0) + 1;
    }
    const trending_hashtags = Object.entries(tagCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([tag, count]) => ({ hashtag: tag, frequency: count }));

    const relOpts = { ...rels, storyUserSet, unviewedStorySet };

    return {
        stories,
        feelings: FEELINGS,
        feelings_types: FEELING_TYPES,
        colored_patterns: coloredPatterns.map((c) => ({
            pattern_id: String(c._id),
            type: c.patternType,
            background_color_1: c.backgroundColor1,
            background_color_2: c.backgroundColor2,
            background_image: c.image,
            text_color: c.textColor,
        })),
        videos_categories: videoCats.map((c) => ({ category_id: String(c._id), category_name: c.name })),
        new_people: peopleDocs.map((u) => toSngineUser(u, relOpts)),
        pro_members: proDocs.map((u) => toSngineUser(u, relOpts)),
        promoted_pages: pagesDocs.map((p) => ({
            page_id: String(p._id),
            page_name: p.slug,
            page_title: p.name,
            page_picture: p.avatarUrl || '/images/logo/08.svg',
            page_likes: p.followersCount || 0,
            page_verified: Boolean(p.isVerified),
            i_like: false,
        })),
        promoted_groups: groupsDocs.map((g) => ({
            group_id: String(g._id),
            group_name: g.slug,
            group_title: g.name,
            group_picture: g.avatarUrl || '/images/logo/08.svg',
            group_members: g.membersCount || 0,
            group_privacy: g.privacy || 'public',
        })),
        promoted_events: eventsDocs.map((e) => ({
            event_id: String(e._id),
            event_title: e.title,
            event_cover: e.coverUrl || '/images/events/01.jpg',
            event_start_date: e.startDate || '',
            event_interested: e.interestedCount || 0,
            event_going: e.goingCount || 0,
        })),
        latest_blogs: blogsDocs.map((b) => ({
            post_id: String(b._id),
            title: b.title,
            title_url: b.slug || String(b._id),
            cover: b.coverUrl || '/images/post/3by2/01.jpg',
            time: b.createdAt ? new Date(b.createdAt).toISOString() : '',
            category_name: b.category || 'General',
        })),
        ads_campaigns: adsDocs.map((a) => ({
            campaign_id: String(a._id),
            ads_title: a.title,
            ads_description: a.content || a.footerNote || '',
            ads_url: a.ctaUrl || '/ads',
            ads_image: a.imageUrl || '/images/post/3by2/02.jpg',
        })),
        trending_hashtags,
        birthdays_today: [],
        boosted_posts: [],
        boosted_pages: [],
        boosted_groups: [],
        boosted_events: [],
        newsfeed_widgets: [],
        top_merits_users: [],
    };
}

module.exports = {
    FEELINGS,
    FEELING_TYPES,
    isOid,
    toSngineUser,
    toSngineComment,
    toSnginePost,
    getViewerRelations,
    getActiveStories,
    getNewsfeedPosts,
    getNewsfeedSidebarContext,
};
