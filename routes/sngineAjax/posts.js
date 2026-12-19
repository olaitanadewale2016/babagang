'use strict';

const {
    Post,
    Comment,
    Reaction,
    SavedPost,
    HiddenPost,
    User,
    Page,
    Group,
    Event,
    BlogPost,
    MarketProduct,
    JobListing,
    CourseListing,
    FundingCampaign,
    OfferListing,
    Notification,
    SystemCatalog,
} = require('../../models');
const {
    isOid,
    toSnginePost,
    toSngineComment,
    getNewsfeedPosts,
    formatCategory,
    formatCountry,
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

function extractPhotoUrls(raw) {
    const parsed = parseJsonSafe(raw, null);
    const urls = [];
    if (Array.isArray(parsed)) {
        for (const item of parsed) {
            const u = typeof item === 'string' ? item : (item && (item.source || item.url));
            if (u) urls.push(u);
        }
    } else if (parsed && typeof parsed === 'object') {
        for (const val of Object.values(parsed)) {
            const u = typeof val === 'string' ? val : (val && (val.source || val.url));
            if (u) urls.push(u);
        }
    } else if (typeof raw === 'string' && raw.trim() && !raw.trim().startsWith('{') && !raw.trim().startsWith('[')) {
        urls.push(raw.trim());
    }
    return urls;
}

async function resolveCategoryName(catVal, domain, fallback = 'General') {
    const raw = String(catVal || '').trim();
    if (!raw || raw.toLowerCase() === 'select category') return fallback;
    if (isOid(raw)) {
        const doc = await SystemCatalog.findById(raw).select('name').lean();
        if (doc && doc.name) return doc.name;
    }
    return raw;
}

async function getDomainCategories(domain) {
    const docs = await SystemCatalog.find({ catalogType: 'category', domain }).sort({ order: 1, name: 1 }).lean();
    return docs.map((c) => formatCategory(c));
}

async function getCurrenciesList() {
    const docs = await SystemCatalog.find({ catalogType: 'currency', enabled: true }).sort({ order: 1 }).lean();
    if (docs.length) {
        return docs.map((c) => ({
            currency_id: String(c._id),
            name: c.name,
            code: c.code || 'NGN',
            symbol: c.symbol || '₦',
        }));
    }
    return [
        { currency_id: 'NGN', name: 'Nigerian Naira', code: 'NGN', symbol: '₦' },
        { currency_id: 'USD', name: 'US Dollar', code: 'USD', symbol: '$' },
        { currency_id: 'EUR', name: 'Euro', code: 'EUR', symbol: '€' },
        { currency_id: 'GBP', name: 'British Pound', code: 'GBP', symbol: '£' },
        { currency_id: 'KES', name: 'Kenyan Shilling', code: 'KES', symbol: 'KSh' },
        { currency_id: 'GHS', name: 'Ghanaian Cedi', code: 'GHS', symbol: '₵' },
        { currency_id: 'ZAR', name: 'South African Rand', code: 'ZAR', symbol: 'R' },
    ];
}

function getShareTarget(body) {
    if (body.page || body.handle === 'page') return { share_to: 'page', share_to_id: String(body.page || body.id || '') };
    if (body.group || body.handle === 'group') return { share_to: 'group', share_to_id: String(body.group || body.id || '') };
    if (body.event || body.handle === 'event') return { share_to: 'event', share_to_id: String(body.event || body.id || '') };
    return { share_to: 'timeline', share_to_id: '' };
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
                    const isStaff = ['admin', 'super_admin', 'moderator'].includes(viewer.role);
                    const postFilter = isStaff ? { _id: pid } : { _id: pid, authorId: viewer._id };
                    const delPost = await Post.deleteOne(postFilter);
                    if (!delPost.deletedCount) {
                        // Also allow deleting universal listings (Blog, Job, Course, Funding, Offer, Product)
                        const sellerFilter = isStaff ? { _id: pid } : { _id: pid, sellerId: viewer._id };
                        await Promise.all([
                            BlogPost.deleteOne(postFilter),
                            JobListing.deleteOne(postFilter),
                            CourseListing.deleteOne(postFilter),
                            FundingCampaign.deleteOne(postFilter),
                            OfferListing.deleteOne(postFilter),
                            MarketProduct.deleteOne(sellerFilter),
                        ]);
                    }
                    return res.json({ ok: true, deleted: true, refresh: false });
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
                    const isStaff = ['admin', 'super_admin', 'moderator'].includes(viewer.role);
                    const cFilter = isStaff ? { _id: pid } : { _id: pid, authorId: viewer._id };
                    const existing = await Comment.findOne(cFilter).select('targetId targetType').lean();
                    if (existing) {
                        await Comment.deleteOne({ _id: pid });
                        if (existing.targetType === 'post') {
                            await Post.updateOne({ _id: existing.targetId, commentsCount: { $gt: 0 } }, { $inc: { commentsCount: -1 } }).catch(() => {});
                        }
                    }
                    return res.json({ ok: true });
                }
                return res.json({ ok: true });
            }

            case 'comment': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Please sign in to comment.' });
                const targetId = String(body.id || '');
                const message = String(body.message || '').trim();
                const photo = parseJsonSafe(body.photo, null);
                const voiceNote = parseJsonSafe(body.voice_note, null);
                const isReply = body.handle === 'comment';
                if (!isOid(targetId) || (!message && !photo && !voiceNote)) {
                    return res.json({ error: true, message: 'Comment cannot be empty.' });
                }
                const c = await Comment.create({
                    targetType: isReply ? 'comment' : 'post',
                    targetId,
                    authorId: viewer._id,
                    parentCommentId: isReply ? targetId : null,
                    content: message,
                    mediaUrl: (photo && photo.source) ? photo.source : (voiceNote && voiceNote.source ? voiceNote.source : ''),
                });
                if (!isReply) {
                    const postUpdated = await Post.findByIdAndUpdate(targetId, { $inc: { commentsCount: 1 } }).select('authorId').lean();
                    if (postUpdated && String(postUpdated.authorId) !== String(viewer._id)) {
                        await Notification.create({
                            recipientId: postUpdated.authorId,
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
                const commentObj = toSngineComment(pop, viewer._id, req.sngineStickers);
                const html = res.renderNovaHtml('__feeds_comment.tpl', { _comment: commentObj, _is_reply: isReply });
                return res.json({ comment: html, comment_id: String(c._id) });
            }

            case 'edit': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                const pid = String(body.id || '');
                const text = String(body.message || body.text || '').trim();
                const isStaff = ['admin', 'super_admin', 'moderator'].includes(viewer.role);
                const ownerFilter = isStaff ? { _id: pid } : { _id: pid, authorId: viewer._id };
                if (body.do === 'edit_post' && isOid(pid)) {
                    await Post.updateOne(ownerFilter, { $set: { content: text, hashtags: extractHashtags(text) } });
                    return res.json({ post: text });
                }
                if (body.do === 'edit_comment' && isOid(pid)) {
                    await Comment.updateOne(ownerFilter, { $set: { content: text } });
                    return res.json({ comment: text });
                }
                if (body.do === 'edit_privacy' && isOid(pid)) {
                    await Post.updateOne(ownerFilter, { $set: { audience: body.privacy || 'public' } });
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
                const [post, myPages, myGroups, myEvents] = await Promise.all([
                    isOid(pid) ? Post.findById(pid).populate('authorId', 'firstName lastName username avatarUrl').lean() : null,
                    Page.find({ ownerId: viewer._id }).limit(20).lean(),
                    Group.find({ creatorId: viewer._id }).limit(20).lean(),
                    Event.find({ creatorId: viewer._id }).limit(20).lean(),
                ]);
                const modalHtml = res.renderNovaHtml('ajax.share.publisher.tpl', {
                    post: post ? toSnginePost(post, { viewerId: String(viewer._id) }) : { post_id: pid },
                    pages: myPages.map((p) => ({ page_id: String(p._id), page_title: p.displayName || p.pageName || p.name })),
                    groups: myGroups.map((g) => ({ group_id: String(g._id), group_title: g.name })),
                    events: myEvents.map((e) => ({ event_id: String(e._id), event_title: e.title })),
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
                const q = String(body.query || body.term || '').replace(/^#/, '').toLowerCase();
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
                if (body.do === 'publish' && viewer) {
                    const prodObj = parseJsonSafe(body.product, body);
                    const name = String(prodObj.name || body.name || '').trim();
                    if (!name) return res.json({ error: true, message: 'Please enter a product name.' });
                    const category = await resolveCategoryName(prodObj.category || body.category, 'market', 'General');
                    const photos = extractPhotoUrls(body.photos || prodObj.photos);
                    const p = await MarketProduct.create({
                        sellerId: viewer._id,
                        name,
                        description: String(body.message || prodObj.message || body.description || '').trim(),
                        price: Math.max(0, Number(prodObj.price ?? body.price ?? 0)),
                        quantity: Math.max(1, Number(prodObj.quantity ?? body.quantity ?? 1)),
                        category,
                        condition: prodObj.status === 'old' || prodObj.status === 'used' ? 'used' : 'new',
                        status: 'available',
                        location: String(prodObj.location || body.location || viewer.location || 'Lagos, Nigeria').trim(),
                        photos: photos.length ? photos : ['/images/post/3by2/02.jpg'],
                        isDigital: Boolean(Number(prodObj.is_digital) === 1 || prodObj.is_digital === 'on' || prodObj.is_digital === 'true'),
                        digitalUrl: String(prodObj.product_url || ''),
                        digitalFile: String(prodObj.product_file || ''),
                    });
                    return res.json({ callback: `window.location.href = "/posts/${p._id}";`, product_id: String(p._id) });
                }
                if (body.do === 'edit' && viewer && isOid(body.post_id || body.id)) {
                    const prod = await MarketProduct.findById(body.post_id || body.id).lean();
                    const market_categories = await getDomainCategories('market');
                    return res.json({
                        modal: res.renderNovaHtml('ajax.product.editor.tpl', {
                            post: prod ? { post_id: String(prod._id), text_plain: prod.description, product: { name: prod.name, price: prod.price, quantity: prod.quantity, location: prod.location, status: prod.status, is_digital: prod.isDigital } } : { product: {} },
                            market_categories,
                        }),
                    });
                }
                // do === 'create' (or GET) -> render publisher modal!
                const market_categories = await getDomainCategories('market');
                const modal = res.renderNovaHtml('ajax.product.publisher.tpl', {
                    market_categories,
                    ...getShareTarget(body),
                });
                return res.json({ modal });
            }

            case 'job': {
                if (body.do === 'publish' && viewer) {
                    const title = String(body.title || '').trim();
                    if (!title) return res.json({ error: true, message: 'Please enter a job title.' });
                    const category = await resolveCategoryName(body.category, 'jobs', 'Technology');
                    const questions = [];
                    for (let i = 1; i <= 3; i++) {
                        const qt = String(body[`question_${i}_title`] || '').trim();
                        if (qt) {
                            questions.push({
                                type: String(body[`question_${i}_type`] || 'free_text'),
                                title: qt,
                                choices: String(body[`question_${i}_choices`] || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
                            });
                        }
                    }
                    const j = await JobListing.create({
                        authorId: viewer._id,
                        pageId: body.handle === 'page' && isOid(body.id) ? body.id : null,
                        title,
                        description: String(body.description || '').trim(),
                        category,
                        location: String(body.location || viewer.location || 'Lagos, Nigeria').trim(),
                        salaryMinimum: Math.max(0, Number(body.salary_minimum || 0)),
                        salaryMaximum: Math.max(0, Number(body.salary_maximum || 0)),
                        paySalaryPer: body.pay_salary_per || 'per_month',
                        jobType: body.type || 'full_time',
                        coverUrl: String(body.cover_image || body.cover || '/images/post/3by2/01.jpg'),
                        questions,
                    });
                    return res.json({ callback: `window.location.href = "/posts/${j._id}";`, job_id: String(j._id) });
                }
                if (body.do === 'apply' && viewer && isOid(body.post_id || body.id)) {
                    await JobListing.updateOne(
                        { _id: body.post_id || body.id },
                        {
                            $push: {
                                applications: {
                                    userId: viewer._id,
                                    name: body.name || viewer.fullName || `${viewer.firstName} ${viewer.lastName}`.trim(),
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
                if (body.do === 'application' && isOid(body.post_id || body.id)) {
                    const job = await JobListing.findById(body.post_id || body.id).lean();
                    return res.json({
                        modal: res.renderNovaHtml('ajax.job.apply.tpl', {
                            post: { post_id: String(job?._id || body.post_id || body.id), job: job ? { title: job.title, location: job.location, question_1_title: job.questions?.[0]?.title || '', question_2_title: job.questions?.[1]?.title || '', question_3_title: job.questions?.[2]?.title || '' } : {} },
                        }),
                    });
                }
                if (body.do === 'candidates' && isOid(body.post_id || body.id)) {
                    const job = await JobListing.findById(body.post_id || body.id).lean();
                    return res.json({
                        modal: res.renderNovaHtml('ajax.job.candidates.tpl', {
                            post_id: String(job?._id || ''),
                            candidates: (job?.applications || []).map((a) => ({
                                candidate_id: String(a._id),
                                name: a.name,
                                email: a.email,
                                phone: a.phone,
                                location: a.location,
                                work_place: a.workPlace,
                                work_position: a.workPosition,
                                applied_time: a.appliedAt ? new Date(a.appliedAt).toISOString() : '',
                            })),
                        }),
                    });
                }
                // do === 'create' -> render modal!
                const [jobs_categories, currencies] = await Promise.all([
                    getDomainCategories('jobs'),
                    getCurrenciesList(),
                ]);
                return res.json({
                    modal: res.renderNovaHtml('ajax.job.publisher.tpl', {
                        jobs_categories,
                        currencies,
                        ...getShareTarget(body),
                    }),
                });
            }

            case 'course': {
                if (body.do === 'publish' && viewer) {
                    const title = String(body.title || '').trim();
                    if (!title) return res.json({ error: true, message: 'Please enter a course title.' });
                    const category = await resolveCategoryName(body.category, 'courses', 'Technology');
                    const c = await CourseListing.create({
                        authorId: viewer._id,
                        pageId: body.handle === 'page' && isOid(body.id) ? body.id : null,
                        title,
                        description: String(body.description || '').trim(),
                        category,
                        location: String(body.location || viewer.location || 'Online / Lagos, Nigeria').trim(),
                        fees: Math.max(0, Number(body.fees || 0)),
                        startDate: body.start_date ? new Date(body.start_date) : undefined,
                        endDate: body.end_date ? new Date(body.end_date) : undefined,
                        coverUrl: String(body.cover_image || body.cover || '/images/post/3by2/02.jpg'),
                    });
                    return res.json({ callback: `window.location.href = "/posts/${c._id}";`, course_id: String(c._id) });
                }
                if (body.do === 'apply' && viewer && isOid(body.post_id || body.id)) {
                    await CourseListing.updateOne(
                        { _id: body.post_id || body.id },
                        { $push: { applications: { userId: viewer._id, name: body.name || viewer.fullName || `${viewer.firstName} ${viewer.lastName}`.trim(), email: body.email || viewer.email, phone: body.phone || '' } } }
                    );
                    return res.json({ success: true, message: 'Course enrollment submitted!' });
                }
                if (body.do === 'application' && isOid(body.post_id || body.id)) {
                    const course = await CourseListing.findById(body.post_id || body.id).lean();
                    return res.json({
                        modal: res.renderNovaHtml('ajax.course.apply.tpl', {
                            post: { post_id: String(course?._id || body.post_id || body.id), course: course ? { title: course.title, location: course.location, fees: course.fees } : {} },
                        }),
                    });
                }
                const [courses_categories, currencies] = await Promise.all([
                    getDomainCategories('courses'),
                    getCurrenciesList(),
                ]);
                return res.json({
                    modal: res.renderNovaHtml('ajax.course.publisher.tpl', {
                        courses_categories,
                        currencies,
                        ...getShareTarget(body),
                    }),
                });
            }

            case 'funding': {
                if (body.do === 'publish' && viewer) {
                    const title = String(body.title || '').trim();
                    const amount = Number(body.amount || 0);
                    if (!title) return res.json({ error: true, message: 'Please enter a campaign title.' });
                    if (amount <= 0) return res.json({ error: true, message: 'Please enter a valid target funding amount.' });
                    const category = await resolveCategoryName(body.category, 'funding', 'Community');
                    const f = await FundingCampaign.create({
                        authorId: viewer._id,
                        title,
                        description: String(body.description || '').trim(),
                        category,
                        amount,
                        coverUrl: String(body.cover_image || body.cover || '/images/post/3by2/03.jpg'),
                    });
                    return res.json({ callback: `window.location.href = "/posts/${f._id}";`, funding_id: String(f._id) });
                }
                const funding_categories = await getDomainCategories('funding');
                return res.json({
                    modal: res.renderNovaHtml('ajax.funding.publisher.tpl', {
                        funding_categories,
                        ...getShareTarget(body),
                    }),
                });
            }

            case 'offer': {
                if (body.do === 'publish' && viewer) {
                    const title = String(body.title || '').trim();
                    if (!title) return res.json({ error: true, message: 'Please enter the discounted items or services.' });
                    const category = await resolveCategoryName(body.category, 'offers', 'General');
                    const photos = extractPhotoUrls(body.photos);
                    const o = await OfferListing.create({
                        authorId: viewer._id,
                        pageId: body.handle === 'page' && isOid(body.id) ? body.id : null,
                        title,
                        description: String(body.description || '').trim(),
                        category,
                        discountType: body.discount_type || 'discount_percent',
                        discountPercent: Number(body.discount_percent || 10),
                        discountAmount: Number(body.discount_amount || 0),
                        buyX: Number(body.buy_x || 0),
                        getY: Number(body.get_y || 0),
                        spendX: Number(body.spend_x || 0),
                        amountY: Number(body.amount_y || 0),
                        price: Number(body.price || 0),
                        endDate: body.end_date ? new Date(body.end_date) : undefined,
                        thumbnailUrl: photos[0] || '/images/post/3by2/01.jpg',
                    });
                    return res.json({ callback: `window.location.href = "/posts/${o._id}";`, offer_id: String(o._id) });
                }
                const offers_categories = await getDomainCategories('offers');
                return res.json({
                    modal: res.renderNovaHtml('ajax.offer.publisher.tpl', {
                        offers_categories,
                        ...getShareTarget(body),
                    }),
                });
            }

            case 'rich_text': {
                if (body.do === 'publish' && viewer) {
                    const text = String(body.text || body.message || '').trim();
                    if (!text) return res.json({ error: true, message: 'Please write your post content.' });
                    const created = await Post.create({
                        authorId: viewer._id,
                        pageId: body.handle === 'page' && isOid(body.id) ? body.id : null,
                        groupId: body.handle === 'group' && isOid(body.id) ? body.id : null,
                        eventId: body.handle === 'event' && isOid(body.id) ? body.id : null,
                        type: 'text',
                        content: text,
                        hashtags: extractHashtags(text),
                        audience: ['public', 'friends', 'only_me'].includes(body.privacy) ? body.privacy : 'public',
                    });
                    await User.updateOne({ _id: viewer._id }, { $inc: { postsCount: 1 } });
                    return res.json({ callback: `window.location.href = "/posts/${created._id}";`, post_id: String(created._id) });
                }
                if (body.do === 'update' && viewer && isOid(body.post_id || body.id)) {
                    const text = String(body.text || body.message || '').trim();
                    await Post.updateOne({ _id: body.post_id || body.id, authorId: viewer._id }, { $set: { content: text } });
                    return res.json({ callback: `window.location.href = "/posts/${body.post_id || body.id}";` });
                }
                if (body.do === 'edit' && isOid(body.post_id || body.id)) {
                    const p = await Post.findById(body.post_id || body.id).lean();
                    return res.json({
                        modal: res.renderNovaHtml('ajax.rich_text.editor.tpl', {
                            post: p ? { post_id: String(p._id), text_plain: p.content } : { post_id: '', text_plain: '' },
                        }),
                    });
                }
                return res.json({
                    modal: res.renderNovaHtml('ajax.rich_text.publisher.tpl', {
                        ...getShareTarget(body),
                    }),
                });
            }

            case 'blog': {
                if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
                if (body.do === 'edit' && isOid(body.id)) {
                    const title = String(body.title || '').trim();
                    const htmlBody = String(body.text || body.body || '').trim();
                    if (!title) return res.json({ error: true, message: 'Please enter a blog title.' });
                    const category = await resolveCategoryName(body.category, 'blogs', 'Technology');
                    const tagsRaw = parseJsonSafe(body.tags, null);
                    const tags = Array.isArray(tagsRaw)
                        ? tagsRaw.map((t) => (typeof t === 'string' ? t : t.value)).filter(Boolean)
                        : String(body.tags || '').split(',').map((s) => s.trim()).filter(Boolean);
                    const updateData = {
                        title,
                        bodyHtml: htmlBody,
                        excerpt: htmlBody.replace(/<[^>]+>/g, '').slice(0, 180),
                        category,
                        tags,
                    };
                    if (body.cover) updateData.coverUrl = String(body.cover);
                    const updated = await BlogPost.findOneAndUpdate(
                        ['admin', 'super_admin', 'moderator'].includes(viewer.role) ? { _id: body.id } : { _id: body.id, authorId: viewer._id },
                        { $set: updateData },
                        { new: true }
                    );
                    if (!updated) return res.json({ error: true, message: 'Blog article not found.' });
                    return res.json({ callback: `window.location.href = "/blogs/${updated._id}/${updated.slug}";` });
                }
                if (body.do === 'delete' && isOid(body.id)) {
                    const filter = ['admin', 'super_admin', 'moderator'].includes(viewer.role) ? { _id: body.id } : { _id: body.id, authorId: viewer._id };
                    await BlogPost.deleteOne(filter);
                    return res.json({ callback: 'window.location.href = "/blogs";' });
                }
                // create (blogs.form.ejs submits to posts/blog.php?do=create)
                const title = String(body.title || '').trim();
                const htmlBody = String(body.text || body.body || '').trim();
                if (!title) return res.json({ error: true, message: 'Please enter a title for your blog article.' });
                if (!htmlBody) return res.json({ error: true, message: 'Please write the content of your blog article.' });
                const category = await resolveCategoryName(body.category, 'blogs', 'Technology');
                const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'article'}-${Date.now().toString(36)}`;
                const tagsRaw = parseJsonSafe(body.tags, null);
                const tags = Array.isArray(tagsRaw)
                    ? tagsRaw.map((t) => (typeof t === 'string' ? t : t.value)).filter(Boolean)
                    : String(body.tags || '').split(',').map((s) => s.trim()).filter(Boolean);
                const b = await BlogPost.create({
                    authorId: viewer._id,
                    title,
                    slug,
                    bodyHtml: htmlBody,
                    excerpt: htmlBody.replace(/<[^>]+>/g, '').slice(0, 180),
                    category,
                    tags,
                    coverUrl: String(body.cover || '/images/post/3by2/01.jpg'),
                });
                return res.json({ callback: `window.location.href = "/blogs/${b._id}/${b.slug}";`, blog_id: String(b._id) });
            }

            case 'who_reacts':
            case 'who_shares':
            case 'who_votes':
            case 'who_donates':
            case 'who_reviews': {
                const pid = String(body.post_id || body.comment_id || body.message_id || body.id || '');
                const rxDocs = isOid(pid)
                    ? await Reaction.find({ targetId: pid }).populate('userId', 'firstName lastName username avatarUrl isVerifiedBadge').limit(50).lean()
                    : [];
                const users = rxDocs.filter((r) => r.userId).map((r) => ({
                    user_id: String(r.userId._id),
                    user_name: r.userId.username,
                    user_firstname: r.userId.firstName || '',
                    user_lastname: r.userId.lastName || '',
                    user_fullname: `${r.userId.firstName || ''} ${r.userId.lastName || ''}`.trim() || r.userId.username,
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
                return res.json({ ok: true });

            default:
                return res.json({ ok: true });
        }
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Post action failed.' });
    }
}

module.exports = { handlePostsAjax };
