const mongoose = require('mongoose');
const { Schema } = mongoose;

const storySchema = new Schema({
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    items: [{
        mediaId: { type: Schema.Types.ObjectId, ref: 'MediaAsset' },
        type: { type: String, enum: ['photo', 'video'], default: 'photo' },
        url: { type: String, required: true },
        previewUrl: { type: String, default: '' },
        durationSec: { type: Number, default: 5 },
        link: { type: String, default: '' },
        linkText: { type: String, default: '' },
        seenByUserIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
        views: [{
            userId: { type: Schema.Types.ObjectId, ref: 'User' },
            viewedAt: { type: Date, default: Date.now },
        }],
        createdAt: { type: Date, default: Date.now },
        expiresAt: {
            type: Date,
            default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
    }],
    expiresAt: {
        type: Date,
        default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
        index: { expires: 0 },
    },
}, { timestamps: true });

module.exports = mongoose.model('Story', storySchema);
