'use strict';

const {
    Post,
    Comment,
    Reaction,
    SavedPost,
    HiddenPost,
    User,
    BlogPost,
    MarketProduct,
    JobListing,
    CourseListing,
    FundingCampaign,
    OfferListing,
    Notification,
} = require('../../models');
const {
    isOid,
    toSnginePost,
    toSngineComment,
    getNewsfeedPosts,
} = require('../../services/sngineCoreService');
const { translateBiDirectional } = require('../../services/translationService');

function extractHashtags(text) {
    const matches = String(text || '').match(/#([a-zA-Z0-9_]{2,40})/g) || [];
    return [...new Set(matches.map((t) => t.slice(1).toLowerCase()))];
}

function parseJsonSafe(raw, fallback) {
    if (typeof raw === 'object' && raw !== null) return raw;
    try { return JSON.parse(String(raw || '')); } catch { return fallback; }
}

/**
 * Handles all 24 Sngine includes/ajax/posts/*.php actions:
 * post, publisher, reaction, comment, edit, share, filter, hashtags,
 * lightbox, lightbox-video, scraper, blog, product, job, course,
 * funding, offer, reel, rich_text,
 * who_reacts, who_shares, who_votes, who_donates, who_reviews.
 */
async function handlePostsAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;

    try {
        switch (action) {
            case 'post': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Please sign in to post.' });
                const message = String(body.message || body.text || '').trim();
                const photosObj = parseJsonSafe(body.photos, {});
                const videoObj = parseJsonSafe(body.video, null);
                const reelObj = parseJsonSafe(body.reel, null);
                const audioObj = parseJsonSafe(body.audio, null);
                const fileObj = parseJsonSafe(body.file, null);
                const linkObj = parseJsonSafe(body.link, null);
                const pollOptions = Array.isArray(body.poll_options)
                    ? body.poll_options.map((x) => String(x || '').trim()).filter(Boolean)
                    : [];

                const media = [];
                if (photosObj && typeof photosObj === 'object') {
                    for (const val of Object.values(photosObj)) {
                        const url = typeof val === 'string' ? val : (val && val.source);
                        if (url) media.push({ url, thumbUrl: url, mimeType: 'image/jpeg' });
                    }
                }
                if (videoObj && videoObj.source) {
                    media.push({ url: videoObj.source, thumbUrl: videoObj.thumbnail || '', mimeType: 'video/mp4' });
                }
                if (reelObj && reelObj.source) {
                    media.push({ url: reelObj.source, thumbUrl: reelObj.thumbnail || '', mimeType: 'video/mp4' });
                }

                let type = 'text';
                if (reelObj && reelObj.source) type = 'reel';
                else if (videoObj && videoObj.source) type = 'video';
                else if (media.length) type = 'photos';
                else if (pollOptions.length >= 2) type = 'poll';
                else if (body.colored_pattern) type = 'colored';
                else if (audioObj && audioObj.source) type = 'audio';
                else if (fileObj && fileObj.source) type = 'file';
                else if (linkObj && linkObj.source_url) type = 'link';

                const tr = message ? await translateBiDirectional(message).catch(() => ({ detectedLang: 'en', translations: {} })) : { detectedLang: 'en', translations: {} };

                const created = await Post.create({
                    authorId: viewer._id,
                    pageId: body.handle === 'page' && isOid(body.id) ? body.id : null,
                    groupId: body.handle === 'group' && isOid(body.id) ? body.id : null,
                    eventId: body.handle === 'event' && isOid(body.id) ? body.id : null,
                    type,
                    content: message,
                    detectedLang: tr.detectedLang || 'en',
                    translations: tr.translations || {},
                    hashtags: extractHashtags(message),
                    feelingActivity: body.feeling_value || body.feeling_action || '',
                    locationCheckIn: body.location || viewer.location || '',
                    geo: viewer.geo || {},
                    audience: ['public', 'friends', 'only_me'].includes(body.privacy) ? body.privacy : 'public',
                    media,
                    poll: pollOptions.length >= 2 ? { question: message, options: pollOptions.map((text) => ({ text, votesCount: 0 })) } : undefined,
                    coloredPatternId: isOid(body.colored_pattern) ? body.colored_pattern : null,
                    audioMeta: audioObj && audioObj.source ? { url: audioObj.source } : undefined,
                    fileMeta: fileObj && fileObj.source ? { url: fileObj.source, name: fileObj.name || 'File' } : undefined,
                    linkMeta: linkObj && linkObj.source_url ? { url: linkObj.source_url, host: linkObj.source_host || '', title: linkObj.source_title || '', text: linkObj.source_text || '', thumbnail: linkObj.source_thumbnail || '' } : undefined,
                    isAnonymous: body.is_anonymous === 'true' || body.is_anonymous === 'on',
                    isPaid: body.is_paid === 'true' || Number(body.post_price || 0) > 0,
                    paidPrice: Number(body.post_price || 0),
                    isScheduled: Boolean(body.schedule_date),
                    scheduledAt: body.schedule_date ? new Date(body.schedule_date) : null,
                });

                await User.updateOne({ _id: viewer._id }, { $inc: { postsCount: 1 } });
                const populated = await Post.findById(created._id).populate('authorId', 'firstName lastName username avatarUrl isVerifiedBadge planTier lastActiveAt').lean();
                const sngPost = toSnginePost(populated, { viewerId: String(viewer._id), viewerLang: req.viewerLang || 'en', isAdmin: ['admin', 'super_admin'].includes(viewer.role) });
                const html = res.renderNovaHtml('__feeds_post.tpl', { post: sngPost, standalone: false });
                return res.json({ post: html, post_id: String(created._id) });
            }

            case 'reaction': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Please sign in first.' });
                const doAct = String(body.do || '');
                const pid = String(body.id || '');
                if (!isOid(pid)) return res.json({ error: true, message: 'Invalid ID.' });

                if (doAct === 'react_post' || doAct === 'unreact_post') {
                    const rxType = String(body.reaction || 'like');
                    if (doAct === 'unreact_post') {
                        await Reaction.deleteOne({ userId: viewer._id, targetType: 'post', targetId: pid });
                    } else {
                        await Reaction.findOneAndUpdate(
                            { userId: viewer._id, targetType: 'post', targetId: pid },
                            { $set: { type: rxType } },
                            { upsert: true }
                        );
                    }
                    const count = await Reaction.countDocuments({ targetType: 'post', targetId: pid });
                    await Post.updateOne({ _id: pid }, { $set: { likesCount: count } });
                    return res.json({ ok: true, reactions_total_count: count });
                }

                if (doAct === 'save_post') {
                    await SavedPost.updateOne({ userId: viewer._id, postId: pid }, { $setOnInsert: { userId: viewer._id, postId: pid } }, { upsert: true });
                    return res.json({ ok: true, saved: true });
                }
                if (doAct === 'unsave_post') {
                    await SavedPost.deleteOne({ userId: viewer._id, postId: pid });
                    return res.json({ ok: true, saved: false });
                }
                if (doAct === 'hide_post') {
                    await HiddenPost.updateOne({ userId: viewer._id, postId: pid }, { $setOnInsert: { userId: viewer._id, postId: pid } }, { upsert: true });
                    return res.json({ ok: true, hidden: true });
                }
                if (doAct === 'unhide_post') {
                    await HiddenPost.deleteOne({ userId: viewer._id, postId: pid });
                    return res.json({ ok: true, hidden: false });
                }
                if (doAct === 'delete_post') {
                    const filter = ['admin', 'super_admin', 'moderator'].includes(viewer.role)
                        ? { _id: pid }
                        : { _id: pid, authorId: viewer._id };
                    await Post.deleteOne(filter);
                    return res.json({ ok: true, deleted: true });
                }
                if (doAct === 'pin_post' || doAct === 'unpin_post') {
                    await Post.updateOne({ _id: pid, authorId: viewer._id }, { $set: { isPinned: doAct === 'pin_post' } });
                    return res.json({ ok: true });
                }
                if (doAct === 'boost_post' || doAct === 'unboost_post') {
                    const filter = ['admin', 'super_admin', 'moderator'].includes(viewer.role)
                        ? { _id: pid }
                        : { _id: pid, authorId: viewer._id };
                    await Post.updateOne(filter, { $set: { isBoosted: doAct === 'boost_post' } });
                    return res.json({ ok: true, boosted: doAct === 'boost_post' });
                }
                if (doAct === 'disable_comments' || doAct === 'enable_comments') {
                    await Post.updateOne({ _id: pid, authorId: viewer._id }, { $set: { commentsDisabled: doAct === 'disable_comments' } });
                    return res.json({ ok: true });
                }
                if (doAct === 'add_vote') {
                    const post = await Post.findById(pid);
                    const optId = String(body.option_id || body.id_option || '');
                    if (post && post.poll && post.poll.options) {
                        const opt = post.poll.options.id(optId);
                        if (opt) {
                            const already = (post.poll.voters || []).some((v) => String(v.userId) === String(viewer._id));
                            if (!already) {
                                opt.votesCount = (opt.votesCount || 0) + 1;
                                post.poll.voters.push({ userId: viewer._id, optionId: opt._id });
                                await post.save();
                            }
                        }
                    }
                    return res.json({ ok: true });
                }
                if (doAct === 'react_comment' || doAct === 'unreact_comment') {
                    if (doAct === 'unreact_comment') await Reaction.deleteOne({ userId: viewer._id, targetType: 'comment', targetId: pid });
                    else await Reaction.findOneAndUpdate({ userId: viewer._id, targetType: 'comment', targetId: pid }, { $set: { type: body.reaction || 'like' } }, { upsert: true });
                    const cnt = await Reaction.countDocuments({ targetType: 'comment', targetId: pid });
                    await Comment.updateOne({ _id: pid }, { $set: { likesCount: cnt } });
                    return res.json({ ok: true });
                }
                if (doAct === 'delete_comment') {
                    await Comment.deleteOne({ _id: pid, authorId: viewer._id });
                    return res.json({ ok: true });
                }
                return res.json({ ok: true });
            }

            case 'comment': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Please sign in to comment.' });
                const targetId = String(body.id || '');
                const message = String(body.message || '').trim();
                const photo = parseJsonSafe(body.photo, null);
                if (!isOid(targetId) || (!message && !photo)) {
                    return res.json({ error: true, message: 'Comment cannot be empty.' });
                }
                const c = await Comment.create({
                    targetType: body.handle === 'comment' ? 'comment' : 'post',
                    targetId,
                    authorId: viewer._id,
                    parentCommentId: body.handle === 'comment' ? targetId : null,
                    content: message,
                    mediaUrl: photo && photo.source ? photo.source : '',
                });
                if (body.handle !== 'comment') {
                    await Post.updateOne({ _id: targetId }, { $inc: { commentsCount: 1 } });
                    const p = await Post.findById(targetId).select('authorId').lean();
                    if (p && String(p.authorId) !== String(viewer._id)) {
                        await Notification.create({
                            recipientId: p.authorId,
                            latestActorId: viewer._id,
                            actorIds: [viewer._id],
                            type: 'comment',
                            targetType: 'post',
                            targetId,
                            message: `${viewer.firstName} commented on your post`,
                            actionUrl: `/posts/${targetId}`,
                        }).catch(() => {});
                    }
                }
                const pop = await Comment.findById(c._id).populate('authorId', 'firstName lastName username avatarUrl isVerifiedBadge planTier').lean();
                const commentObj = toSngineComment(pop, viewer._id);
                const html = res.renderNovaHtml('__feeds_comment.tpl', { _comment: commentObj, _is_reply: body.handle === 'comment' });
                return res.json({ comment: html });
            }

            case 'edit': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const pid = String(body.id || '');
                const text = String(body.message || body.text || '').trim();
                if (body.do === 'edit_post' && isOid(pid)) {
                    await Post.updateOne({ _id: pid, authorId: viewer._id }, { $set: { content: text, hashtags: extractHashtags(text) } });
                    return res.json({ post: text });
                }
                if (body.do === 'edit_comment' && isOid(pid)) {
                    await Comment.updateOne({ _id: pid, authorId: viewer._id }, { $set: { content: text } });
                    return res.json({ comment: text });
                }
                if (body.do === 'edit_privacy' && isOid(pid)) {
                    await Post.updateOne({ _id: pid, authorId: viewer._id }, { $set: { audience: body.privacy || 'public' } });
                    return res.json({ ok: true });
                }
                return res.json({ ok: true });
            }

            case 'share': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const pid = String(body.post_id || body.id || '');
                if (body.do === 'publish' && isOid(pid)) {
                    const caption = String(body.message || '').trim();
                    const created = await Post.create({
                        authorId: viewer._id,
                        type: 'shared',
                        content: caption,
                        repostOfId: pid,
                        audience: 'public',
                    });
                    await Post.updateOne({ _id: pid }, { $inc: { sharesCount: 1 } });
                    return res.json({ success: true, message: 'Shared to your timeline!', post_id: String(created._id) });
                }
                const post = isOid(pid) ? await Post.findById(pid).populate('authorId', 'firstName lastName username avatarUrl').lean() : null;
                const modalHtml = res.renderNovaHtml('ajax.share.publisher.tpl', {
                    post: post ? toSnginePost(post, { viewerId: String(viewer._id) }) : { post_id: pid },
                    pages: [],
                    groups: [],
                    events: [],
                });
                return res.json({ modal: modalHtml });
            }

            case 'filter': {
                const posts = await getNewsfeedPosts(req, {
                    view: body.get || 'newsfeed',
                    filterType: body.filter || 'all',
                    authorId: body.id && body.get === 'posts_profile' ? body.id : null,
                    pageId: body.id && body.get === 'posts_page' ? body.id : null,
                    groupId: body.id && body.get === 'posts_group' ? body.id : null,
                    eventId: body.id && body.get === 'posts_event' ? body.id : null,
                });
                const html = posts.map((post) => res.renderNovaHtml('__feeds_post.tpl', { post, standalone: false })).join('\n');
                return res.json({ posts: html });
            }

            case 'hashtags': {
                const q = String(body.query || '').replace(/^#/, '').toLowerCase();
                const posts = await Post.find(q ? { hashtags: { $regex: `^${q}` } } : { hashtags: { $exists: true, $ne: [] } }).select('hashtags').limit(50).lean();
                const set = new Set();
                for (const p of posts) for (const h of p.hashtags || []) if (!q || h.startsWith(q)) set.add(h);
                return res.json({ hashtags: [...set].slice(0, 10) });
            }

            case 'lightbox':
            case 'lightbox-video': {
                const pid = String(body.id || '').split('_')[0];
                const post = isOid(pid)
                    ? await Post.findById(pid).populate('authorId', 'firstName lastName username avatarUrl isVerifiedBadge planTier').lean()
                    : null;
                const sngPost = post ? toSnginePost(post, { viewerId: viewer ? String(viewer._id) : null }) : null;
                const tpl = action === 'lightbox-video' ? 'ajax.lightbox.video.tpl' : 'ajax.lightbox.tpl';
                const html = res.renderNovaHtml(tpl, {
                    post: sngPost || {},
                    photo: sngPost && sngPost.photos && sngPost.photos[0] ? sngPost.photos[0] : { source: body.image || '' },
                    is_single: true,
                });
                return res.json({ lightbox: html });
            }

            case 'publisher': {
                const html = res.renderNovaHtml('ajax.publisher.tpl', { _handle: body.handle || 'me', _id: body.id || '' });
                return res.json({ modal: html });
            }

            case 'product': {
                if (body.do === 'create' && viewer) {
                    const p = await MarketProduct.create({
                        sellerId: viewer._id,
                        name: String(body.name || 'Product').trim(),
                        description: String(body.message || body.description || ''),
                        price: Number(body.price || 0),
                        quantity: Number(body.quantity || 1),
                        category: String(body.category || 'General'),
                        location: String(body.location || 'Lagos, Nigeria'),
                        isDigital: body.is_digital === 'on' || body.is_digital === 'true',
                    });
                    return res.json({ callback: `window.location.href = "/market";`, product_id: String(p._id) });
                }
                const modal = res.renderNovaHtml('ajax.product.publisher.tpl', { market_categories: [] });
                return res.json({ modal });
            }

            case 'job': {
                if (body.do === 'create' && viewer) {
                    const j = await JobListing.create({
                        authorId: viewer._id,
                        title: String(body.title || 'Job Opening').trim(),
                        description: String(body.description || ''),
                        category: String(body.category || 'Technology'),
                        location: String(body.location || 'Lagos, Nigeria'),
                        salaryMinimum: Number(body.salary_minimum || 0),
                        salaryMaximum: Number(body.salary_maximum || 0),
                        jobType: body.type || 'full_time',
                    });
                    return res.json({ callback: 'window.location.href = "/jobs";', job_id: String(j._id) });
                }
                if (body.do === 'apply' && viewer && isOid(body.post_id || body.id)) {
                    await JobListing.updateOne(
                        { _id: body.post_id || body.id },
                        {
                            $push: {
                                applications: {
                                    userId: viewer._id,
                                    name: body.name || viewer.fullName,
                                    email: body.email || viewer.email,
                                    phone: body.phone || '',
                                    location: body.location || viewer.location || '',
                                    workPlace: body.work_place || '',
                                    workPosition: body.work_position || '',
                                },
                            },
                        }
                    );
                    return res.json({ success: true, message: 'Application submitted successfully!' });
                }
                const tpl = body.do === 'application' ? 'ajax.job.apply.tpl' : 'ajax.job.publisher.tpl';
                return res.json({ modal: res.renderNovaHtml(tpl, { post: { job: {} }, jobs_categories: [] }) });
            }

            case 'course': {
                if (body.do === 'create' && viewer) {
                    const c = await CourseListing.create({
                        authorId: viewer._id,
                        title: String(body.title || 'Course').trim(),
                        description: String(body.description || ''),
                        category: String(body.category || 'Technology'),
                        location: String(body.location || 'Online / Lagos, Nigeria'),
                        fees: Number(body.fees || 0),
                    });
                    return res.json({ callback: 'window.location.href = "/courses";', course_id: String(c._id) });
                }
                if (body.do === 'apply' && viewer && isOid(body.post_id || body.id)) {
                    await CourseListing.updateOne(
                        { _id: body.post_id || body.id },
                        { $push: { applications: { userId: viewer._id, name: body.name || viewer.fullName, email: body.email || viewer.email, phone: body.phone || '' } } }
                    );
                    return res.json({ success: true, message: 'Course enrollment submitted!' });
                }
                return res.json({ modal: res.renderNovaHtml('ajax.course.publisher.tpl', { courses_categories: [] }) });
            }

            case 'funding': {
                if (body.do === 'create' && viewer) {
                    await FundingCampaign.create({
                        authorId: viewer._id,
                        title: String(body.title || 'Campaign').trim(),
                        description: String(body.description || ''),
                        amount: Number(body.amount || 10000),
                    });
                    return res.json({ callback: 'window.location.href = "/funding";' });
                }
                return res.json({ modal: res.renderNovaHtml('ajax.funding.publisher.tpl', {}) });
            }

            case 'offer': {
                if (body.do === 'create' && viewer) {
                    await OfferListing.create({
                        authorId: viewer._id,
                        title: String(body.title || 'Special Offer').trim(),
                        description: String(body.description || ''),
                        discountPercent: Number(body.discount_percent || 10),
                    });
                    return res.json({ callback: 'window.location.href = "/offers";' });
                }
                return res.json({ modal: res.renderNovaHtml('ajax.offer.publisher.tpl', { offers_categories: [] }) });
            }

            case 'blog': {
                if (body.do === 'create' && viewer) {
                    const title = String(body.title || 'Article').trim();
                    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
                    const b = await BlogPost.create({
                        authorId: viewer._id,
                        title,
                        slug,
                        body: String(body.text || ''),
                        excerpt: String(body.text || '').replace(/<[^>]+>/g, '').slice(0, 180),
                        category: String(body.category || 'Technology'),
                        coverUrl: body.cover || '/images/post/3by2/01.jpg',
                    });
                    return res.json({ callback: `window.location.href = "/blogs/${b.slug}";` });
                }
                return res.json({ success: true });
            }

            case 'who_reacts':
            case 'who_shares':
            case 'who_votes':
            case 'who_donates':
            case 'who_reviews': {
                const pid = String(body.post_id || body.id || '');
                const rxDocs = isOid(pid)
                    ? await Reaction.find({ targetType: 'post', targetId: pid }).populate('userId', 'firstName lastName username avatarUrl isVerifiedBadge').limit(50).lean()
                    : [];
                const users = rxDocs.filter((r) => r.userId).map((r) => ({
                    user_id: String(r.userId._id),
                    user_name: r.userId.username,
                    user_fullname: `${r.userId.firstName} ${r.userId.lastName}`.trim(),
                    user_picture: r.userId.avatarUrl || '/images/avatar/placeholder.jpg',
                    user_verified: Boolean(r.userId.isVerifiedBadge),
                    reaction: r.type || 'like',
                }));
                const modal = res.renderNovaHtml('ajax.who_reacts.tpl', { users, reaction_type: 'all' });
                return res.json({ modal });
            }

            case 'scraper': {
                const url = String(body.query || body.url || '').trim();
                let host = '';
                try { host = new URL(url).hostname; } catch { host = url; }
                return res.json({ link: { source_url: url, source_host: host, source_title: host, source_text: url, source_thumbnail: '' } });
            }

            case 'reel':
            case 'rich_text':
                return res.json({ ok: true });

            default:
                return res.json({ ok: true });
        }
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Post action failed.' });
    }
}

module.exports = { handlePostsAjax };
