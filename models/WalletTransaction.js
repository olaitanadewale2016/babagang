const mongoose = require('mongoose');
const { Schema } = mongoose;

const walletTransactionSchema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    counterpartyId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    nodeType: {
        type: String,
        enum: [
            'recharge', 'transfer', 'withdraw', 'package', 'ad', 'market', 'order',
            'funding', 'monetization', 'tip', 'paid_post', 'paid_chat', 'movie',
            'dating', 'commission', 'points', 'affiliate', 'bank_transfer', 'refund', 'admin',
        ],
        default: 'recharge',
        index: true,
    },
    nodeId: { type: Schema.Types.ObjectId, default: null },
    type: { type: String, enum: ['in', 'out'], default: 'in' },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'NGN' },
    gateway: { type: String, default: 'paystack' },
    reference: { type: String, default: '', index: true },
    status: { type: String, enum: ['pending', 'completed', 'approved', 'declined', 'failed'], default: 'completed', index: true },
    bankReceiptUrl: { type: String, default: '' },
    note: { type: String, default: '' },
    meta: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });

walletTransactionSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('WalletTransaction', walletTransactionSchema);
