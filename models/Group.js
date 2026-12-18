const mongoose = require('mongoose');
const { Schema } = mongoose;

const groupSchema = new Schema({
    name: { type: String, required: true, trim: true, maxlength: 140 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    description: { type: String, default: '', maxlength: 2000 },
    avatarMediaId: { type: Schema.Types.ObjectId, ref: 'MediaAsset', default: null },
    avatarUrl: { type: String, default: '/images/logo/13.svg' },
    coverUrl: { type: String, default: '/images/bg/01.jpg' },
    privacy: { type: String, enum: ['public', 'private'], default: 'public', index: true },
    category: { type: String, default: 'General', index: true },
    location: { type: String, default: '' },
    creatorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    isVerified: { type: Boolean, default: false },
    isSuspended: { type: Boolean, default: false },
    membersCount: { type: Number, default: 1, min: 0 },
    postsCount: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

groupSchema.index({ name: 'text', description: 'text', category: 'text' });

module.exports = mongoose.model('Group', groupSchema);
