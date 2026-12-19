'use strict';

const {
    ProPackage,
    SystemCatalog,
    MediaCatalog,
    Forum,
    JobListing,
    CourseListing,
    MarketProduct,
    FundingCampaign,
    OfferListing,
    Gift,
    StaticPage,
    SpamControl,
} = require('../models');

async function seedSngineDefaults(founderUser, demoUsers = []) {
    const authorId = founderUser?._id;
    const altUserId = (demoUsers[0] && demoUsers[0]._id) || authorId;

    // 1. Pro Packages
    if (await ProPackage.countDocuments() === 0) {
        await ProPackage.insertMany([
            {
                name: 'Grovia Student Plus',
                slug: 'student-plus',
                price: 1500,
                currency: 'NGN',
                periodNum: 1,
                period: 'month',
                color: '#0f6fec',
                verificationBadgeEnabled: true,
                boostPostsEnabled: true,
                boostPostsLimit: 3,
                boostPagesEnabled: true,
                boostPagesLimit: 1,
                pointsBonus: 250,
                customDescription: 'Verified badge, AI study & career tools, and 3 boosted posts per month.',
                order: 1,
            },
            {
                name: 'Grovia Pro Creator',
                slug: 'pro-creator',
                price: 5000,
                currency: 'NGN',
                periodNum: 1,
                period: 'month',
                color: '#FF442A',
                verificationBadgeEnabled: true,
                boostPostsEnabled: true,
                boostPostsLimit: 15,
                boostPagesEnabled: true,
                boostPagesLimit: 5,
                boostGroupsEnabled: true,
                boostGroupsLimit: 3,
                boostEventsEnabled: true,
                boostEventsLimit: 5,
                pointsBonus: 1000,
                customDescription: 'Full creator monetization, verified badge, priority reach, and unlimited communities.',
                order: 2,
            },
            {
                name: 'Grovia Enterprise',
                slug: 'enterprise',
                price: 15000,
                currency: 'NGN',
                periodNum: 1,
                period: 'year',
                color: '#10b981',
                verificationBadgeEnabled: true,
                boostPostsEnabled: true,
                boostPostsLimit: 100,
                boostPagesEnabled: true,
                boostPagesLimit: 20,
                boostGroupsEnabled: true,
                boostGroupsLimit: 10,
                boostEventsEnabled: true,
                boostEventsLimit: 20,
                pointsBonus: 5000,
                customDescription: 'Built for universities, startups, recruiters, and pan-African organizations.',
                order: 3,
            },
        ]);
    }

    // 2. System Catalogs (Countries, Currencies, Genders, Languages, Reactions, Categories)
    if (await SystemCatalog.countDocuments({ catalogType: 'currency' }) === 0) {
        await SystemCatalog.insertMany([
            { catalogType: 'currency', code: 'NGN', name: 'Nigerian Naira', symbol: '₦', rate: 1, isDefault: true, order: 1 },
            { catalogType: 'currency', code: 'USD', name: 'US Dollar', symbol: '$', rate: 1600, isDefault: false, order: 2 },
            { catalogType: 'currency', code: 'GHS', name: 'Ghanaian Cedi', symbol: '₵', rate: 105, isDefault: false, order: 3 },
            { catalogType: 'currency', code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', rate: 12.4, isDefault: false, order: 4 },
            { catalogType: 'currency', code: 'ZAR', name: 'South African Rand', symbol: 'R', rate: 88, isDefault: false, order: 5 },
            { catalogType: 'currency', code: 'XOF', name: 'West African CFA', symbol: 'CFA', rate: 2.6, isDefault: false, order: 6 },
        ]);
    }

    if (await SystemCatalog.countDocuments({ catalogType: 'country' }) === 0) {
        await SystemCatalog.insertMany([
            { catalogType: 'country', code: 'NG', name: 'Nigeria', phoneCode: '+234', vatPercent: 7.5, isDefault: true, order: 1 },
            { catalogType: 'country', code: 'GH', name: 'Ghana', phoneCode: '+233', vatPercent: 15, order: 2 },
            { catalogType: 'country', code: 'KE', name: 'Kenya', phoneCode: '+254', vatPercent: 16, order: 3 },
            { catalogType: 'country', code: 'ZA', name: 'South Africa', phoneCode: '+27', vatPercent: 15, order: 4 },
            { catalogType: 'country', code: 'SN', name: 'Senegal', phoneCode: '+221', vatPercent: 18, order: 5 },
            { catalogType: 'country', code: 'CI', name: "Côte d'Ivoire", phoneCode: '+225', vatPercent: 18, order: 6 },
            { catalogType: 'country', code: 'CM', name: 'Cameroon', phoneCode: '+237', vatPercent: 19.25, order: 7 },
            { catalogType: 'country', code: 'RW', name: 'Rwanda', phoneCode: '+250', vatPercent: 18, order: 8 },
            { catalogType: 'country', code: 'EG', name: 'Egypt', phoneCode: '+20', vatPercent: 14, order: 9 },
            { catalogType: 'country', code: 'GB', name: 'United Kingdom', phoneCode: '+44', vatPercent: 20, order: 10 },
            { catalogType: 'country', code: 'US', name: 'United States', phoneCode: '+1', vatPercent: 0, order: 11 },
        ]);
    }

    if (await SystemCatalog.countDocuments({ catalogType: 'gender' }) === 0) {
        await SystemCatalog.insertMany([
            { catalogType: 'gender', code: 'male', name: 'Male', order: 1 },
            { catalogType: 'gender', code: 'female', name: 'Female', order: 2 },
            { catalogType: 'gender', code: 'other', name: 'Other', order: 3 },
        ]);
    }

    if (await SystemCatalog.countDocuments({ catalogType: 'language' }) === 0) {
        await SystemCatalog.insertMany([
            { catalogType: 'language', code: 'en_us', name: 'English', dir: 'LTR', image: '/nova/images/flags/gb.svg', isDefault: true, order: 1 },
            { catalogType: 'language', code: 'fr_fr', name: 'Français', dir: 'LTR', image: '/nova/images/flags/fr.svg', isDefault: false, order: 2 },
        ]);
    }

    if (await SystemCatalog.countDocuments({ catalogType: 'reaction' }) === 0) {
        await SystemCatalog.insertMany([
            { catalogType: 'reaction', code: 'like', name: 'Like', color: '#0f6fec', image: '/nova/images/reactions/like.png', order: 1 },
            { catalogType: 'reaction', code: 'love', name: 'Love', color: '#f25268', image: '/nova/images/reactions/love.png', order: 2 },
            { catalogType: 'reaction', code: 'haha', name: 'Haha', color: '#f3b715', image: '/nova/images/reactions/haha.png', order: 3 },
            { catalogType: 'reaction', code: 'yay', name: 'Yay', color: '#f3b715', image: '/nova/images/reactions/yay.png', order: 4 },
            { catalogType: 'reaction', code: 'wow', name: 'Wow', color: '#f3b715', image: '/nova/images/reactions/wow.png', order: 5 },
            { catalogType: 'reaction', code: 'sad', name: 'Sad', color: '#f3b715', image: '/nova/images/reactions/sad.png', order: 6 },
            { catalogType: 'reaction', code: 'angry', name: 'Angry', color: '#e74c3c', image: '/nova/images/reactions/angry.png', order: 7 },
        ]);
    }

    if (await SystemCatalog.countDocuments({ catalogType: 'category' }) === 0) {
        const domainCats = {
            pages: ['Technology', 'Education', 'Business & Startups', 'Design & Creative', 'News & Media', 'Entertainment'],
            groups: ['Campus & Students', 'Software Engineering', 'Product & Design', 'Founders & Startups', 'Career & Internships', 'Finance & Fintech'],
            events: ['Technology', 'Career Fair', 'Workshop & Bootcamp', 'Business & Networking', 'Music & Arts', 'Education'],
            blogs: ['Technology', 'Career Advice', 'Campus Life', 'Engineering', 'Startups', 'Design'],
            market: ['Electronics & Laptops', 'Books & Study Notes', 'Fashion & Apparel', 'Digital Templates', 'Campus Essentials', 'Services'],
            jobs: ['Software Engineering', 'Product Design', 'Data & AI', 'Marketing & Growth', 'Finance & Ops', 'Internships & Graduate'],
            courses: ['Web & Mobile Dev', 'Data Science & AI', 'UI/UX Design', 'Business & Finance', 'Cloud & DevOps', 'Exam Prep'],
            funding: ['Tuition & Scholarships', 'Student Research', 'Community Projects', 'Startup Prototype', 'Medical & Relief'],
            offers: ['Student Discounts', 'Tech Gear Deals', 'Course Vouchers', 'Event Tickets'],
            videos: ['Tech & Coding', 'Education', 'Campus Vlogs', 'Career Talks', 'Entertainment'],
            live: ['Coding Live', 'Career Q&A', 'Campus Events', 'Founders Fireside'],
            merits: ['Helpful Mentor', 'Top Contributor', 'Brilliant Solution', 'Team Player', 'Community Builder'],
            reports: ['Spam or Scam', 'Harassment or Hate', 'Misinformation', 'Inappropriate Content', 'Copyright Violation'],
            apps: ['Education', 'Productivity', 'Developer Tools', 'Social & Communication'],
        };
        const rows = [];
        for (const [domain, names] of Object.entries(domainCats)) {
            names.forEach((name, idx) => {
                rows.push({
                    catalogType: 'category',
                    domain,
                    code: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
                    name,
                    order: idx + 1,
                });
            });
        }
        await SystemCatalog.insertMany(rows);
    }

    // 3. Colored Post Patterns
    if (await MediaCatalog.countDocuments({ catalogType: 'colored_pattern' }) === 0) {
        await MediaCatalog.insertMany([
            { catalogType: 'colored_pattern', title: 'Grovia Sunset', patternType: 'color', backgroundColor1: '#FF442A', backgroundColor2: '#f97316', textColor: '#ffffff', order: 1 },
            { catalogType: 'colored_pattern', title: 'Ocean Pulse', patternType: 'color', backgroundColor1: '#0f6fec', backgroundColor2: '#06b6d4', textColor: '#ffffff', order: 2 },
            { catalogType: 'colored_pattern', title: 'Emerald Campus', patternType: 'color', backgroundColor1: '#059669', backgroundColor2: '#10b981', textColor: '#ffffff', order: 3 },
            { catalogType: 'colored_pattern', title: 'Midnight Indigo', patternType: 'color', backgroundColor1: '#1e1b4b', backgroundColor2: '#4338ca', textColor: '#ffffff', order: 4 },
            { catalogType: 'colored_pattern', title: 'Royal Berry', patternType: 'color', backgroundColor1: '#7e22ce', backgroundColor2: '#ec4899', textColor: '#ffffff', order: 5 },
        ]);
    }

    // 4. Gifts
    if (await Gift.countDocuments() === 0) {
        await Gift.insertMany([
            { title: 'Coffee Boost', image: '/nova/images/reactions/yay.png', price: 200 },
            { title: 'Golden Star', image: '/nova/images/reactions/love.png', price: 500 },
            { title: 'Crown Respect', image: '/nova/images/reactions/wow.png', price: 1000 },
        ]);
    }

    // 5. Forums, Jobs, Courses, Market, Funding, Offers (Pan-African student & pro examples)
    if (authorId && await Forum.countDocuments() === 0) {
        const rootTech = await Forum.create({
            name: 'Engineering & Software',
            slug: 'engineering-software',
            description: 'Ask technical questions, share Node.js / AI / mobile projects, and review code with peers across Africa.',
            order: 1,
            threads: [{
                authorId,
                title: 'Welcome to Grovia Engineering Forums — Introduce Your Stack!',
                text: 'Share what you are currently building, your university or company, and any technical blockers we can help solve together.',
                views: 42,
            }],
        });
        await Forum.create({
            name: 'Scholarships, NYSC & Career Prep',
            slug: 'scholarships-career-prep',
            description: 'CV reviews, graduate trainee tips, remote job prep, and Pan-African scholarship announcements.',
            order: 2,
            threads: [{
                authorId: altUserId,
                title: '2026 Tech Internships & Graduate Roles Thread (Lagos, Nairobi, Accra, Remote)',
                text: 'Drop verified internship links and interview experiences below to help final-year students land strong offers.',
                views: 87,
            }],
        });
        void rootTech;
    }

    if (authorId && await JobListing.countDocuments() === 0) {
        await JobListing.insertMany([
            {
                authorId,
                title: 'Full-Stack Node.js Engineer (Remote / Lagos)',
                description: 'Build high-performance web applications serving students and professionals across Africa using Node.js, Express, MongoDB, and Cloudflare.',
                category: 'Software Engineering',
                location: 'Victoria Island, Lagos, Nigeria',
                salaryMinimum: 450000,
                salaryMaximum: 850000,
                currency: 'NGN',
                paySalaryPer: 'per_month',
                jobType: 'full_time',
                coverImage: '/images/post/3by2/01.jpg',
            },
            {
                authorId: altUserId,
                title: 'Product Design Intern (UI/UX)',
                description: 'Join a fast-moving Lagos fintech design team for a 6-month paid internship with mentorship and portfolio reviews.',
                category: 'Internships & Graduate',
                location: 'Yaba, Lagos, Nigeria',
                salaryMinimum: 180000,
                salaryMaximum: 250000,
                currency: 'NGN',
                paySalaryPer: 'per_month',
                jobType: 'internship',
                coverImage: '/images/post/3by2/02.jpg',
            },
        ]);
    }

    if (authorId && await CourseListing.countDocuments() === 0) {
        await CourseListing.insertMany([
            {
                authorId,
                title: 'Modern Full-Stack JavaScript & Cloud Deployment',
                description: 'Hands-on cohort covering Express 5, MongoDB Atlas, Cloudflare R2, Pusher Realtime, and Vercel Serverless.',
                category: 'Web & Mobile Dev',
                location: 'Online · Live Weekly Labs',
                fees: 25000,
                currency: 'NGN',
                coverImage: '/images/events/01.jpg',
            },
            {
                authorId: altUserId,
                title: 'Practical Data Analytics & Python for African Markets',
                description: 'Master SQL, Python pandas, and executive dashboards using real fintech and telecom datasets.',
                category: 'Data Science & AI',
                location: 'Online / Ikeja Hub, Lagos',
                fees: 15000,
                currency: 'NGN',
                coverImage: '/images/events/02.jpg',
            },
        ]);
    }

    if (authorId && await MarketProduct.countDocuments() === 0) {
        await MarketProduct.insertMany([
            {
                sellerId: altUserId,
                name: 'Complete Software Engineering Interview Prep Kit (PDF + Notion)',
                description: 'Curated DSA notes, system design templates, and CV checklists used by engineers across Lagos, Nairobi, and London.',
                price: 5000,
                currency: 'NGN',
                quantity: 50,
                category: 'Digital Templates',
                condition: 'new',
                isDigital: true,
                location: 'Lagos, Nigeria',
                photos: ['/images/post/4by3/01.jpg'],
            },
            {
                sellerId: authorId,
                name: 'USB-C Ergonomic Laptop Stand (Aluminum)',
                description: 'Foldable aluminum stand ideal for campus libraries, coworking hubs, and remote work setups.',
                price: 18500,
                currency: 'NGN',
                quantity: 12,
                category: 'Electronics & Laptops',
                condition: 'new',
                location: 'Ikeja, Lagos, Nigeria',
                photos: ['/images/post/4by3/02.jpg'],
            },
        ]);
    }

    if (authorId && await FundingCampaign.countDocuments() === 0) {
        await FundingCampaign.create({
            authorId,
            title: 'Grovia Campus Laptop Micro-Grants 2026',
            description: 'Helping 25 high-performing Computer Science undergraduates across Nigerian universities get refurbished coding laptops.',
            category: 'Tuition & Scholarships',
            amount: 2500000,
            raisedAmount: 840000,
            currency: 'NGN',
            coverImage: '/images/events/03.jpg',
        });
    }

    if (authorId && await OfferListing.countDocuments() === 0) {
        await OfferListing.create({
            authorId,
            title: '30% Off Student Coworking Pass — Yaba Tech Hub',
            description: 'Present your verified Grovia profile at reception to unlock 30% off monthly hot-desk access with fiber Wi-Fi and backup power.',
            category: 'Student Discounts',
            discountType: 'discount_percent',
            discountPercent: 30,
            price: 20000,
            thumbnail: '/images/events/04.jpg',
        });
    }

    // 6. Static Pages & Default Anti-Spam Rules
    if (await StaticPage.countDocuments({ itemType: 'static_page' }) === 0) {
        await StaticPage.insertMany([
            { itemType: 'static_page', url: 'about', title: 'About Grovia', text: '<p>Grovia is the Pan-African social network built for students, creators, and professionals to connect, learn, discover jobs, and grow communities together.</p>', order: 1 },
            { itemType: 'static_page', url: 'privacy', title: 'Privacy Policy', text: '<p>Your privacy and data ownership come first at Grovia. View our full Legal Center at <a href="/privacy-and-terms">/privacy-and-terms</a>.</p>', order: 2 },
            { itemType: 'static_page', url: 'terms', title: 'Terms of Service', text: '<p>By using Grovia you agree to respectful community conduct, authentic profiles, and zero spam. Full details at <a href="/privacy-and-terms">/privacy-and-terms</a>.</p>', order: 3 },
        ]);
    }

    if (await SpamControl.countDocuments({ recordType: 'rule' }) === 0) {
        await SpamControl.insertMany([
            { recordType: 'rule', ruleKey: 'rapid_posts', title: 'Rapid Post Flood Protection', actionType: 'post', threshold: 10, windowMinutes: 5, enabled: true },
            { recordType: 'rule', ruleKey: 'mass_messages', title: 'Unsolicited Mass Messaging Limit', actionType: 'message', threshold: 25, windowMinutes: 10, enabled: true },
            { recordType: 'rule', ruleKey: 'friend_spam', title: 'Rapid Follow / Request Burst', actionType: 'follow', threshold: 30, windowMinutes: 10, enabled: true },
        ]);
    }
}

module.exports = { seedSngineDefaults };
