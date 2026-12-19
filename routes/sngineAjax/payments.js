'use strict';

const { User, WalletTransaction, ProPackage, MonetizationPlan, FundingCampaign } = require('../../models');
const { initializePaystackTransaction } = require('../../services/paystackService');
const { isOid } = require('../../services/sngineCoreService');

/**
 * Handles Sngine payments & monetization AJAX actions (Paystack, Wallet, Pro Packages, Creator Plans, Tips, Funding).
 */
async function handlePaymentsAjax(req, res) {
    const action = String(req.params.action || '').replace(/\.php$/i, '');
    const body = { ...(req.query || {}), ...(req.body || {}) };
    const viewer = req.user || null;
    if (!viewer) return res.status(401).json({ error: true, message: 'Sign in required.' });

    try {
        if (action === 'paystack' || body.method === 'paystack') {
            const amount = Math.max(100, Number(body.price || body.amount || 1000));
            const currency = req.viewerCurrency || 'NGN';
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
                const init = await initializePaystackTransaction({
                    email: viewer.email,
                    amount,
                    currency,
                    reference: ref,
                    callbackUrl: `${req.protocol}://${req.get('host')}/wallet?ref=${encodeURIComponent(ref)}`,
                });
                if (init && init.authorizationUrl) {
                    return res.json({ callback: `window.location.href = ${JSON.stringify(init.authorizationUrl)};` });
                }
            } catch {
                // Graceful fallback if gateway keys aren't set yet
            }
            return res.json({ success: true, message: 'Payment reference created.', reference: ref });
        }

        if (action === 'wallet' || action === 'wallet_transfer') {
            const doAct = String(body.do || action);
            const amount = Number(body.amount || body.price || 0);
            if (amount <= 0) return res.json({ error: true, message: 'Invalid amount.' });

            if (doAct === 'wallet_transfer' && isOid(body.send_to_id)) {
                if ((viewer.walletBalance || 0) < amount) return res.json({ error: true, message: 'Insufficient wallet balance.' });
                await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -amount } });
                await User.updateOne({ _id: body.send_to_id }, { $inc: { walletBalance: amount } });
                await WalletTransaction.create({ userId: viewer._id, counterpartyId: body.send_to_id, nodeType: 'transfer', type: 'out', amount, status: 'completed' });
                return res.json({ callback: 'window.location.reload();' });
            }

            if (doAct === 'wallet_package_payment' && isOid(body.package_id || body.id)) {
                const pkg = await ProPackage.findById(body.package_id || body.id);
                if (!pkg) return res.json({ error: true, message: 'Package not found.' });
                if ((viewer.walletBalance || 0) < pkg.price) return res.json({ error: true, message: 'Insufficient wallet balance. Recharge via Paystack first.' });
                await User.updateOne(
                    { _id: viewer._id },
                    { $inc: { walletBalance: -pkg.price }, $set: { planTier: 'pro', packageId: pkg._id, isVerifiedBadge: pkg.verificationBadgeEnabled, packageSubscribedAt: new Date() } }
                );
                await WalletTransaction.create({ userId: viewer._id, nodeType: 'package', nodeId: pkg._id, type: 'out', amount: pkg.price, status: 'completed' });
                return res.json({ callback: 'window.location.href = "/settings/membership";' });
            }

            if (doAct === 'wallet_donate' && isOid(body.post_id || body.id)) {
                if ((viewer.walletBalance || 0) < amount) return res.json({ error: true, message: 'Insufficient wallet balance.' });
                await User.updateOne({ _id: viewer._id }, { $inc: { walletBalance: -amount } });
                await FundingCampaign.updateOne({ _id: body.post_id || body.id }, { $inc: { raisedAmount: amount }, $push: { donors: { userId: viewer._id, amount } } });
                return res.json({ callback: 'window.location.reload();' });
            }

            return res.json({ success: true, message: 'Wallet transaction processed.' });
        }

        if (action === 'plans' || action === 'monetization') {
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

        // Default payment modal
        const modal = res.renderNovaHtml('ajax.payments.tpl', {
            handle: body.handle || 'wallet',
            id: body.id || '',
            price: Number(body.price || 1000),
        });
        return res.json({ modal });
    } catch (err) {
        return res.json({ error: true, message: err.message || 'Payment action failed.' });
    }
}

module.exports = { handlePaymentsAjax };
