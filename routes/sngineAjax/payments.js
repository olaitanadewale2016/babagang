'use strict';

const {
    User,
    Post,
    Movie,
    WalletTransaction,
    ProPackage,
    MonetizationPlan,
    FundingCampaign,
    MarketProduct,
} = require('../../models');
const { initializePaystackTransaction } = require('../../services/paystackService');
const { isOid } = require('../../services/sngineCoreService');

/**
 * Handles ALL Sngine payments & monetization AJAX actions:
 * paystack, wallet, bank, trial, tips, plans, monetization.
 */
async function handlePaymentsAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;
    if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });

    try {
        // 1. Free package activation (Try Now)
        if (action === 'trial' || body.do === 'try_package') {
            const pid = String(body.package_id || body.id || '');
            const pkg = isOid(pid) ? await ProPackage.findById(pid) : null;
            if (!pkg) return res.json({ error: true, message: 'Package not found.' });
            if (Number(pkg.price || 0) > 0) return res.json({ error: true, message: 'This package requires payment.' });
            await User.updateOne(
                { _id: viewer._id },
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
            return res.json({ callback: 'window.location.href = "/settings/membership";' });
        }

        // 2. Bank Transfer submission (goes to AdminCP -> /admincp/bank for approval!)
        if (action === 'bank') {
            const amount = Math.max(100, Number(body.price || body.amount || 1000));
            const receipt = String(body.bank_receipt || body.receipt || body.reference || body.photo || '').trim();
            if (!receipt) return res.json({ error: true, message: 'Please provide your transfer reference or receipt.' });
            await WalletTransaction.create({
                userId: viewer._id,
                nodeType: 'bank_transfer',
                nodeId: isOid(body.id) ? body.id : null,
                type: 'in',
                amount,
                currency: req.viewerCurrency || 'NGN',
                gateway: 'bank',
                bankReceiptUrl: receipt,
                reference: `GRV-BNK-${Date.now().toString(36).toUpperCase()}`,
                status: 'pending',
                note: `Bank transfer (${body.handle || 'wallet'})`,
            });
            return res.json({ success: true, message: 'Bank transfer submitted! An administrator will verify and credit your account shortly.' });
        }

        // 3. Paystack online checkout
        if (action === 'paystack' || body.method === 'paystack') {
            const amount = Math.max(100, Number(body.price || body.amount || 1000));
            const currency = req.viewerCurrency || req.platformConfig?.payments?.currency || 'NGN';
            const ref = `GRV-PAY-${Date.now().toString(36).toUpperCase()}`;
            await WalletTransaction.create({
                userId: viewer._id,
                nodeType: body.handle || 'recharge',
                nodeId: isOid(body.id) ? body.id : null,
                type: 'in',
                amount,
                currency,
                gateway: 'paystack',
                reference: ref,
                status: 'pending',
            });
            try {
                const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
                const host = req.headers['x-forwarded-host'] || req.get('host');
                const init = await initializePaystackTransaction({
                    email: viewer.email,
                    amount,
                    currency,
                    reference: ref,
                    callbackUrl: `${proto}://${host}/wallet?ref=${encodeURIComponent(ref)}`,
                });
                if (init && init.authorizationUrl) {
                    return res.json({ callback: `window.location.href = ${JSON.stringify(init.authorizationUrl)};` });
                }
            } catch (payErr) {
                return res.json({
                    error: true,
                    message: payErr.message || 'Paystack checkout is not configured yet. Please use Wallet or Bank Transfer, or configure Paystack keys in AdminCP -> Payments.',
                });
            }
            return res.json({ success: true, message: 'Payment reference created.', reference: ref });
        }

        // 4. Tips to creators
        if (action === 'tips' || body.do === 'send_tip') {
            const amount = Number(body.amount || body.price || 0);
            const targetId = String(body.id || body.user_id || '');
            if (amount <= 0 || !isOid(targetId)) return res.json({ error: true, message: 'Enter a valid tip amount.' });
            const freshMe = await User.findById(viewer._id);
            if ((freshMe.walletBalance || 0) < amount) return res.json({ error: true, message: 'Insufficient wallet balance. Add funds to your wallet first.' });
            const commissionPct = Number(req.platformConfig?.sngineOptions?.tips_commission || 5);
            const creatorNet = Number((amount * (1 - commissionPct / 100)).toFixed(2));
            await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -amount } });
            await User.updateOne({ _id: targetId }, { $inc: { monetizationBalance: creatorNet } });
            await WalletTransaction.create({ userId: viewer._id, counterpartyId: targetId, nodeType: 'tip', type: 'out', amount, status: 'completed' });
            return res.json({ success: true, message: `Tip sent successfully!` });
        }

        // 5. Wallet operations (transfer, package buy, donate, paid post, movie buy, monetization subscribe, marketplace, credit withdrawals)
        if (action === 'wallet' || action === 'wallet_transfer') {
            const doAct = String(body.do || action);
            const freshMe = await User.findById(viewer._id);
            const amount = Number(body.amount || body.price || 0);

            if (doAct === 'wallet_transfer') {
                if (amount <= 0) return res.json({ error: true, message: 'Enter a valid amount.' });
                let targetUser = isOid(body.send_to_id) ? await User.findById(body.send_to_id) : null;
                if (!targetUser && body.send_to) {
                    const q = String(body.send_to).trim().toLowerCase();
                    targetUser = await User.findOne({ $or: [{ username: q }, { email: q }] });
                }
                if (!targetUser) return res.json({ error: true, message: 'Recipient user not found.' });
                if (String(targetUser._id) === String(viewer._id)) return res.json({ error: true, message: 'You cannot transfer to yourself.' });
                if ((freshMe.walletBalance || 0) < amount) return res.json({ error: true, message: 'Insufficient wallet balance.' });
                await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -amount } });
                await User.updateOne({ _id: targetUser._id }, { $inc: { walletBalance: amount } });
                await WalletTransaction.create([
                    { userId: viewer._id, counterpartyId: targetUser._id, nodeType: 'transfer', type: 'out', amount, status: 'completed' },
                    { userId: targetUser._id, counterpartyId: viewer._id, nodeType: 'transfer', type: 'in', amount, status: 'completed' },
                ]);
                return res.json({ callback: `window.location.href = "/wallet?transferred=${amount}";` });
            }

            if (doAct === 'wallet_package_payment' && isOid(body.package_id || body.id)) {
                const pkg = await ProPackage.findById(body.package_id || body.id);
                if (!pkg) return res.json({ error: true, message: 'Package not found.' });
                const total = Number(pkg.price || 0);
                if ((freshMe.walletBalance || 0) < total) {
                    return res.json({ error: true, message: 'Insufficient wallet balance. Recharge via Paystack or Bank Transfer first.' });
                }
                await User.updateOne(
                    { _id: viewer._id },
                    {
                        $inc: { walletBalance: -total, pointsBalance: Number(pkg.pointsBonus || 0) },
                        $set: {
                            planTier: 'pro',
                            packageId: pkg._id,
                            isVerifiedBadge: Boolean(pkg.verificationBadgeEnabled),
                            packageSubscribedAt: new Date(),
                        },
                    }
                );
                await WalletTransaction.create({ userId: viewer._id, nodeType: 'package', nodeId: pkg._id, type: 'out', amount: total, status: 'completed' });
                return res.json({ callback: `window.location.href = "/wallet?pkg_paid=${total}";` });
            }

            if (doAct === 'wallet_donate' && isOid(body.post_id || body.id)) {
                if (amount <= 0) return res.json({ error: true, message: 'Invalid donation amount.' });
                if ((freshMe.walletBalance || 0) < amount) return res.json({ error: true, message: 'Insufficient wallet balance.' });
                await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -amount } });
                await FundingCampaign.updateOne(
                    { _id: body.post_id || body.id },
                    { $inc: { raisedAmount: amount }, $push: { donors: { userId: viewer._id, amount } } }
                );
                await WalletTransaction.create({ userId: viewer._id, nodeType: 'donate', nodeId: body.post_id || body.id, type: 'out', amount, status: 'completed' });
                return res.json({ callback: 'window.location.reload();' });
            }

            if (doAct === 'wallet_movie_payment' && isOid(body.id)) {
                const movie = await Movie.findById(body.id);
                if (!movie) return res.json({ error: true, message: 'Movie not found.' });
                const price = Number(movie.price || 0);
                if ((freshMe.walletBalance || 0) < price) return res.json({ error: true, message: 'Insufficient wallet balance.' });
                await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -price } });
                movie.purchasedBy.push({ userId: viewer._id, purchasedAt: new Date() });
                await movie.save();
                await WalletTransaction.create({ userId: viewer._id, nodeType: 'movie', nodeId: movie._id, type: 'out', amount: price, status: 'completed' });
                return res.json({ callback: 'window.location.reload();' });
            }

            if (doAct === 'wallet_paid_post' && isOid(body.id || body.post_id)) {
                const post = await Post.findById(body.id || body.post_id);
                if (!post) return res.json({ error: true, message: 'Post not found.' });
                const price = Number(post.paidPrice || amount || 0);
                if ((freshMe.walletBalance || 0) < price) return res.json({ error: true, message: 'Insufficient wallet balance.' });
                await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -price } });
                await User.updateOne({ _id: post.authorId }, { $inc: { monetizationBalance: price } });
                await WalletTransaction.create({ userId: viewer._id, counterpartyId: post.authorId, nodeType: 'paid_post', nodeId: post._id, type: 'out', amount: price, status: 'completed' });
                return res.json({ callback: 'window.location.reload();' });
            }

            if (doAct === 'wallet_monetization_payment' && isOid(body.id)) {
                const plan = await MonetizationPlan.findById(body.id);
                if (!plan) return res.json({ error: true, message: 'Subscription plan not found.' });
                const price = Number(plan.price || 0);
                if ((freshMe.walletBalance || 0) < price) return res.json({ error: true, message: 'Insufficient wallet balance.' });
                await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -price } });
                await User.updateOne({ _id: plan.creatorId }, { $inc: { monetizationBalance: price } });
                await WalletTransaction.create({ userId: viewer._id, counterpartyId: plan.creatorId, nodeType: 'subscribe', nodeId: plan._id, type: 'out', amount: price, status: 'completed' });
                return res.json({ callback: 'window.location.reload();' });
            }

            if (doAct === 'wallet_marketplace') {
                const prods = await MarketProduct.find({ 'cartItems.userId': viewer._id });
                const total = prods.reduce((s, p) => {
                    const it = p.cartItems.find((c) => String(c.userId) === String(viewer._id));
                    return s + (p.price || 0) * (it ? it.quantity : 1);
                }, 0);
                if (total > 0 && (freshMe.walletBalance || 0) < total) {
                    return res.json({ error: true, message: 'Insufficient wallet balance.' });
                }
                if (total > 0) {
                    await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -total } });
                    await WalletTransaction.create({ userId: viewer._id, nodeType: 'marketplace', type: 'out', amount: total, status: 'completed' });
                }
                return res.json({ callback: 'window.location.href = "/market/orders";' });
            }

            // Credit-to-Wallet transfers (Affiliates, Points, Market, Funding, Monetization)
            const creditMap = {
                wallet_withdraw_affiliates: { field: 'affiliateBalance', node: 'affiliates', rate: 1 },
                wallet_withdraw_points: { field: 'pointsBalance', node: 'points', rate: 1 / Math.max(1, Number(req.platformConfig?.sngineOptions?.points_per_currency || 100)) },
                wallet_withdraw_market: { field: 'marketBalance', node: 'market', rate: 1 },
                wallet_withdraw_funding: { field: 'fundingBalance', node: 'funding', rate: 1 },
                wallet_withdraw_monetization: { field: 'monetizationBalance', node: 'monetization', rate: 1 },
            };
            if (creditMap[doAct]) {
                const cfg = creditMap[doAct];
                const avail = Number(freshMe[cfg.field] || 0);
                if (amount <= 0 || amount > avail) return res.json({ error: true, message: 'Insufficient credit balance.' });
                const credited = Number((amount * cfg.rate).toFixed(2));
                await User.updateOne({ _id: viewer._id }, { $inc: { [cfg.field]: -amount, walletBalance: credited } });
                await WalletTransaction.create({ userId: viewer._id, nodeType: cfg.node, type: 'in', amount: credited, status: 'completed' });
                return res.json({ callback: `window.location.href = "/wallet?replenished=${credited}";` });
            }

            return res.json({ success: true, message: 'Wallet transaction processed.' });
        }

        // 6. Creator Monetization Plans CRUD
        if (action === 'plans' || action === 'monetization' || action === 'controller') {
            if (body.do === 'add') {
                await MonetizationPlan.create({
                    creatorId: viewer._id,
                    nodeId: viewer._id,
                    nodeType: body.node_type || 'user',
                    title: String(body.title || 'VIP Supporter').trim(),
                    price: Number(body.price || 1000),
                    periodNum: Number(body.period_num || 1),
                    period: body.period || 'month',
                    customDescription: String(body.custom_description || ''),
                });
                return res.json({ callback: 'window.location.reload();' });
            }
            if (body.do === 'edit' && isOid(body.id)) {
                await MonetizationPlan.updateOne(
                    { _id: body.id, creatorId: viewer._id },
                    {
                        $set: {
                            title: String(body.title || 'VIP Supporter').trim(),
                            price: Number(body.price || 1000),
                            periodNum: Number(body.period_num || 1),
                            period: body.period || 'month',
                            customDescription: String(body.custom_description || ''),
                        },
                    }
                );
                return res.json({ callback: 'window.location.reload();' });
            }
            if (body.do === 'delete' && isOid(body.id)) {
                await MonetizationPlan.deleteOne({ _id: body.id, creatorId: viewer._id });
                return res.json({ callback: 'window.location.reload();' });
            }
            const plans = await MonetizationPlan.find({ active: true }).limit(20).lean();
            const modal = res.renderNovaHtml('ajax.monetization.plans.tpl', {
                monetization_plans: plans.map((p) => ({
                    plan_id: String(p._id),
                    title: p.title,
                    price: p.price,
                    discounted_price: p.discountedPrice || 0,
                    period_num: p.periodNum,
                    period: p.period,
                    custom_description: p.customDescription,
                })),
            });
            return res.json({ modal });
        }

        return res.json({ ok: true });
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Payment action failed.' });
    }
}

module.exports = { handlePaymentsAjax };
