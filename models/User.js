const mongoose = require('mongoose');
const { Schema } = mongoose;

const userSchema = new Schema({
    firstName: { type: String, required: true, trim: true, maxlength: 60 },
    lastName: { type: String, default: '', trim: true, maxlength: 60 },
    additionalName: { type: String, default: '', trim: true, maxlength: 60 },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    secondaryEmails: [{ type: String, lowercase: true, trim: true }],
    phones: [{ type: String, trim: true }],
    passwordHash: { type: String, required: true, select: false },

    // RBAC & Entitlements
    role: {
        type: String,
        enum: ['user', 'editor', 'moderator', 'admin', 'super_admin'],
        default: 'user',
        index: true,
    },
    customPermissions: [{ type: String }],
    deniedPermissions: [{ type: String }],
    status: {
        type: String,
        enum: ['active', 'suspended', 'banned', 'deactivated'],
        default: 'active',
        index: true,
    },
    suspendedUntil: { type: Date, default: null },
    statusReason: { type: String, default: '' },
    isVerifiedBadge: { type: Boolean, default: false },
    isFounder: { type: Boolean, default: false, index: true },
    planTier: { type: String, enum: ['free', 'pro'], default: 'free' },
    preferredLanguage: { type: String, enum: ['en', 'fr'], default: 'en' },
    preferredCurrency: { type: String, enum: ['', 'NGN', 'USD'], default: '' },
    timezone: { type: String, default: '', maxlength: 80 },
    isProfileLocked: { type: Boolean, default: false },

    // Profile & About
    headline: { type: String, default: '', maxlength: 140 },
    bio: { type: String, default: '', maxlength: 500 },
    avatarMediaId: { type: Schema.Types.ObjectId, ref: 'MediaAsset', default: null },
    avatarUrl: { type: String, default: '/images/avatar/placeholder.jpg' },
    coverMediaId: { type: Schema.Types.ObjectId, ref: 'MediaAsset', default: null },
    coverUrl: { type: String, default: '/images/bg/05.jpg' },
    birthday: { type: Date, default: null },
    relationshipStatus: { type: String, default: '' },
    designation: { type: String, default: '' },
    location: { type: String, default: '' },
    geo: {
        lat: { type: Number, default: null },
        lng: { type: Number, default: null },
        label: { type: String, default: '' },
        city: { type: String, default: '' },
        state: { type: String, default: '' },
        country: { type: String, default: '' },
        source: { type: String, enum: ['gps', 'browser', 'manual', 'ip', 'edge', ''], default: '' },
        accuracyMeters: { type: Number, default: null },
        updatedAt: { type: Date, default: null },
    },
    preferredGeo: {
        lat: { type: Number, default: null },
        lng: { type: Number, default: null },
        label: { type: String, default: '' },
        city: { type: String, default: '' },
        state: { type: String, default: '' },
        country: { type: String, default: '' },
        updatedAt: { type: Date, default: null },
    },
    workplaces: [{
        company: { type: String, required: true, trim: true },
        title: { type: String, default: '' },
        logoUrl: { type: String, default: '/images/logo/08.svg' },
        startDate: { type: String, default: '' },
        endDate: { type: String, default: 'Present' },
        isCurrent: { type: Boolean, default: false },
    }],
    educations: [{
        school: { type: String, required: true, trim: true },
        degree: { type: String, default: '' },
        fieldOfStudy: { type: String, default: '' },
        startYear: { type: String, default: '' },
        endYear: { type: String, default: '' },
    }],
    interests: [{ type: Schema.Types.ObjectId, ref: 'Page' }],
    searchHistory: [{
        query: { type: String, trim: true },
        searchedAt: { type: Date, default: Date.now },
    }],

    // Settings (6 tabs of settings.ejs)
    notificationPrefs: {
        likesAndComments: { type: Boolean, default: true },
        replyToComments: { type: Boolean, default: true },
        subscriptions: { type: Boolean, default: false },
        birthdays: { type: Boolean, default: true },
        events: { type: Boolean, default: true },
        emailEnabled: { type: Boolean, default: true },
        productEmails: { type: Boolean, default: true },
        feedbackEmails: { type: Boolean, default: false },
        emailFrequency: { type: String, enum: ['daily', 'weekly', 'periodically', 'off'], default: 'weekly' },
        pushNotifications: { type: Boolean, default: true },
        weeklySummary: { type: Boolean, default: false },
        mutedUserIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
        mutedTypes: [{ type: String }],
        dismissedCelebrationKeys: [{ type: String }],
    },
    privacyPrefs: {
        twoFactorEnabled: { type: Boolean, default: false },
        twoFactorSecretEncrypted: { type: String, default: '', select: false },
        twoFactorBackupCodes: [{ type: String, select: false }],
        allowTeamAdd: { type: Boolean, default: true },
        searchEngineIndexing: { type: Boolean, default: true },
        searchByEmail: { type: Boolean, default: false },
        permittedServices: [{ type: String }],
        saveSearchHistory: { type: Boolean, default: true },
        autoplayVideos: { type: Boolean, default: true },
        hideBirthday: { type: Boolean, default: false },
    },
    communicationPrefs: {
        connectionRequestPolicy: { type: String, enum: ['everyone', 'email_known', 'mutuals'], default: 'everyone' },
        messageRequestNotifications: { type: Boolean, default: true },
        allowGroupAddByConnections: { type: Boolean, default: true },
        allowSponsoredMessages: { type: Boolean, default: true },
    },
    messagingPrefs: {
        invitationsFromNetwork: { type: Boolean, default: true },
        replyToComments: { type: Boolean, default: false },
        pageActivityMessages: { type: Boolean, default: true },
        personaliseTips: { type: Boolean, default: true },
        readReceiptsAndTyping: { type: Boolean, default: true },
        messageSuggestions: { type: Boolean, default: true },
        messageNudges: { type: Boolean, default: true },
    },

    // Denormalized Counters
    postsCount: { type: Number, default: 0, min: 0 },
    followersCount: { type: Number, default: 0, min: 0 },
    followingCount: { type: Number, default: 0, min: 0 },
    connectionsCount: { type: Number, default: 0, min: 0 },

    // Security & Verification
    emailVerifiedAt: { type: Date, default: null },
    emailVerifyTokenHash: { type: String, default: '', select: false },
    passwordResetTokenHash: { type: String, default: '', select: false },
    passwordResetExpiresAt: { type: Date, default: null, select: false },
    failedLoginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, default: null, select: false },
    lastActiveAt: { type: Date, default: Date.now, index: true },
}, { timestamps: true });

userSchema.index({ firstName: 'text', lastName: 'text', username: 'text', headline: 'text', location: 'text' });

userSchema.virtual('fullName').get(function () {
    return [this.firstName, this.lastName].filter(Boolean).join(' ').trim();
});

module.exports = mongoose.model('User', userSchema);
