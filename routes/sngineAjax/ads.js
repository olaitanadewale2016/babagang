'use strict';

const { AdCampaign, Post, User, WalletTransaction } = require('../../models');
const { isOid } = require('../../services/sngineCoreService');

/**
 * Handles Sngine includes/ajax/ads/*.php (campaign.php, click.php)
 * blended with Grovia's affordable NGN/USD ad billing & boost-post engine.
 */
async function handleAdsAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;

    try {
        if (action === 'click') {
            const cid = String(body.id || '');
            if (isOid(cid)) {
                const ad = await AdCampaign.findById(cid);
                if (ad) {
                    const cost = Number(ad.billingRates?.costPerClick || 1);
                    ad.clicks = (ad.clicks || 0) + 1;
                    ad.spentAmount = Number(((ad.spentAmount || 0) + cost).toFixed(2));
                    await ad.save();
                }
            }
            return res.json({ ok: true });
        }

        if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });
        const doAct = String(body.do || 'create');
        const id = String(body.id || '');

        if (doAct === 'delete' && isOid(id)) {
            await AdCampaign.deleteOne({ _id: id, advertiserId: viewer._id });
            return res.json({ callback: 'window.location.href = "/ads";' });
        }

        if ((doAct === 'stop' || doAct === 'resume') && isOid(id)) {
            await AdCampaign.updateOne(
                { _id: id, advertiserId: viewer._id },
                { $set: { status: doAct === 'stop' ? 'paused' : 'approved' } }
            );
            return res.json({ callback: 'window.location.reload();' });
        }

        if (doAct === 'edit' && isOid(id)) {
            await AdCampaign.updateOne(
                { _id: id, advertiserId: viewer._id },
                {
                    $set: {
                        title: String(body.campaign_title || body.ads_title || 'Grovia Sponsored Campaign').trim(),
                        sponsorName: String(body.ads_title || viewer.fullName || 'Grovia Sponsor').trim(),
                        content: String(body.ads_description || body.content || ''),
                        imageUrl: String(body.ads_image || ''),
                        ctaUrl: String(body.ads_url || '/'),
                        budgetAmount: Math.max(100, Number(body.campaign_budget || body.budgetAmount || 500)),
                    },
                }
            );
            return res.json({ success: true, message: 'Campaign updated successfully!', callback: 'window.location.href = "/ads";' });
        }

        if (doAct === 'potential_reach') {
            const total = await User.countDocuments({ status: 'active' });
            return res.json({ reach: Math.max(total, 50) });
        }

        const budget = Math.max(100, Number(body.campaign_budget || body.budgetAmount || 500));
        const campaign = await AdCampaign.create({
            advertiserId: viewer._id,
            title: String(body.campaign_title || body.ads_title || 'Grovia Sponsored Campaign').trim(),
            sponsorName: String(body.ads_title || viewer.fullName || 'Grovia Sponsor').trim(),
            content: String(body.ads_description || body.content || ''),
            imageUrl: String(body.ads_image || ''),
            ctaLabel: String(body.cta_label || 'Learn more'),
            ctaUrl: String(body.ads_url || '/'),
            budgetAmount: budget,
            currency: req.viewerCurrency || 'NGN',
            billingRates: {
                costPerImpression: 0.05,
                costPerView: 0.10,
                costPerClick: 1,
                costPerEngagement: 0.5,
            },
            status: 'pending_review',
        });

        if (isOid(body.boost_post_id)) {
            await Post.updateOne({ _id: body.boost_post_id, authorId: viewer._id }, { $set: { isBoosted: true } });
        }

        await WalletTransaction.create({
            userId: viewer._id,
            nodeType: 'ad',
            nodeId: campaign._id,
            type: 'out',
            amount: budget,
            currency: campaign.currency,
            status: 'pending',
            note: `Ad campaign: ${campaign.title}`,
        }).catch(() => {});

        return res.json({ callback: 'window.location.href = "/ads";', campaign_id: String(campaign._id) });
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Ads action failed.' });
    }
}

module.exports = { handleAdsAjax };
