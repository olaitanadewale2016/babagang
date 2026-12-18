const mongoose = require('mongoose');
const { Schema } = mongoose;

const pageSchema = new Schema({
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    roles: [{
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        role: { type: String, enum: ['owner', 'editor', 'analyst'], default: 'editor' },
    }],
    pageName: { type: String, required: true, trim: true, maxlength: 140 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    displayName: { type: String, required: true, trim: true, maxlength: 140 },
    email: { type: String, required: true, lowercase: true, trim: true },
    category: { type: String, required: true, trim: true, index: true },
    websiteUrl: { type: String, default: '' },
    phone: { type: String, default: '' },
    about: { type: String, default: '', maxlength: 300 },
    socialLinks: {
        facebook: { type: String, default: '' },
        twitter: { type: String, default: '' },
        instagram: { type: String, default: '' },
        pinterest: { type: String, default: '' },
    },
    avatarUrl: { type: String, default: '/images/logo/04.svg' },
    coverUrl: { type: String, default: '/images/bg/01.jpg' },
    isVerified: { type: Boolean, default: false },
    isSuspended: { type: Boolean, default: false },
    followersCount: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

pageSchema.index({ pageName: 'text', displayName: 'text', category: 'text', about: 'text' });

module.exports = mongoose.model('Page', pageSchema);
