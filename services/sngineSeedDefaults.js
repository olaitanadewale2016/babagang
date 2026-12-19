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
    Game,
    Movie,
    DatingProfile,
    Merit,
    Post,
    LiveStream,
    User,
    UserSocialMeta,
} = require('../models');
const { SNGINE_LANGUAGES } = require('../config/i18n');
const SNGINE_SEED_DATA = require('../config/sngine-seed-data.json');

async function seedSngineDefaults(founderUser, demoUsers = []) {
    if (!founderUser) {
        const users = await User.find().sort({ isFounder: -1, createdAt: 1 }).limit(10).lean();
        founderUser = users[0] || null;
        if (!demoUsers.length) demoUsers = users.slice(1);
    }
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

    // All 245 Sngine PHP countries with emoji flags & dial codes
    const existingCountries = await SystemCatalog.countDocuments({ catalogType: 'country' });
    if (existingCountries < SNGINE_SEED_DATA.countries.length) {
        const bulkOps = SNGINE_SEED_DATA.countries.map((c) => ({
            updateOne: {
                filter: { catalogType: 'country', code: c.code },
                update: {
                    $set: {
                        name: c.name,
                        icon: c.flag,
                        phoneCode: c.phoneCode,
                        order: c.order,
                        enabled: true,
                    },
                    $setOnInsert: {
                        catalogType: 'country',
                        code: c.code,
                        vatPercent: c.code === 'NG' ? 7.5 : c.vatPercent,
                        isDefault: c.isDefault,
                    },
                },
                upsert: true,
            },
        }));
        await SystemCatalog.bulkWrite(bulkOps, { ordered: false }).catch(() => {});
    }

    // All 15 Sngine PHP dating interests with emoji icons
    const existingInterests = await SystemCatalog.countDocuments({ catalogType: 'dating_interest' });
    if (existingInterests < SNGINE_SEED_DATA.datingInterests.length) {
        const bulkOps = SNGINE_SEED_DATA.datingInterests.map((it) => ({
            updateOne: {
                filter: { catalogType: 'dating_interest', code: it.code },
                update: {
                    $setOnInsert: {
                        catalogType: 'dating_interest',
                        code: it.code,
                        name: it.name,
                        icon: it.icon,
                        order: it.order,
                        enabled: true,
                    },
                },
                upsert: true,
            },
        }));
        await SystemCatalog.bulkWrite(bulkOps, { ordered: false }).catch(() => {});
    }

    if (await SystemCatalog.countDocuments({ catalogType: 'gender' }) === 0) {
        await SystemCatalog.insertMany([
            { catalogType: 'gender', code: 'male', name: 'Male', order: 1 },
            { catalogType: 'gender', code: 'female', name: 'Female', order: 2 },
            { catalogType: 'gender', code: 'other', name: 'Other', order: 3 },
        ]);
    }

    const existingLangCount = await SystemCatalog.countDocuments({ catalogType: 'language' });
    if (existingLangCount < SNGINE_LANGUAGES.length) {
        for (let idx = 0; idx < SNGINE_LANGUAGES.length; idx += 1) {
            const lang = SNGINE_LANGUAGES[idx];
            await SystemCatalog.findOneAndUpdate(
                { catalogType: 'language', code: lang.code },
                {
                    $setOnInsert: {
                        catalogType: 'language',
                        code: lang.code,
                        name: lang.title,
                        dir: lang.dir,
                        image: lang.flag,
                        isDefault: Boolean(lang.default),
                        enabled: true,
                        order: idx + 1,
                    },
                },
                { upsert: true }
            );
        }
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

    // 3b. Official Chat & Comment Stickers (20 Sngine PNG stickers)
    if (await MediaCatalog.countDocuments({ catalogType: 'sticker' }) === 0) {
        const stickerRows = Array.from({ length: 20 }, (_, idx) => {
            const num = idx + 1;
            return {
                catalogType: 'sticker',
                title: `Sticker ${num}`,
                image: `/nova/images/stickers/${num}.png`,
                order: num,
            };
        });
        await MediaCatalog.insertMany(stickerRows);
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
    const defaultStaticPages = [
        { itemType: 'static_page', url: 'about', title: 'About Grovia', text: '<p>Grovia is the Pan-African social network built for students, creators, and professionals to connect, learn, discover jobs, and grow communities together.</p>', inFooter: true, order: 1 },
        { itemType: 'static_page', url: 'privacy', title: 'Privacy Policy', text: '<p>Your privacy and data ownership come first at Grovia. We encrypt sessions, protect your media on Cloudflare R2, and never sell your personal data.</p>', inFooter: true, order: 2 },
        { itemType: 'static_page', url: 'terms', title: 'Terms of Service', text: '<p>By using Grovia you agree to respectful community conduct, authentic profiles, and zero spam across all feeds, groups, pages, marketplace listings, and live streams.</p>', inFooter: true, order: 3 },
        { itemType: 'static_page', url: 'cookies', title: 'Cookie Policy', text: '<p>Grovia uses essential session, language preference, theme mode, and CSRF security cookies to keep your experience fast and secure.</p>', inFooter: true, order: 4 },
    ];
    for (const sp of defaultStaticPages) {
        await StaticPage.findOneAndUpdate(
            { itemType: 'static_page', url: sp.url },
            { $setOnInsert: sp },
            { upsert: true }
        ).catch(() => {});
    }

    // Official Sngine profile photo moderation decline reasons
    if (await UserSocialMeta.countDocuments({ metaType: 'profile_photo_reason' }) === 0) {
        await UserSocialMeta.insertMany(
            SNGINE_SEED_DATA.photoDeclineReasons.map((r) => ({ metaType: 'profile_photo_reason', title: r.title }))
        ).catch(() => {});
    }

    // 7. Games, Movies, Genres, Dating Profiles & Merits (Full Sngine PHP 5.1 module parity)
    if (await SystemCatalog.countDocuments({ catalogType: 'category', domain: 'games' }) < SNGINE_SEED_DATA.gamesGenres.length) {
        const bulkOps = SNGINE_SEED_DATA.gamesGenres.map((g) => ({
            updateOne: {
                filter: { catalogType: 'category', domain: 'games', code: g.code },
                update: {
                    $setOnInsert: {
                        catalogType: 'category',
                        domain: 'games',
                        code: g.code,
                        name: g.name,
                        description: g.description || `Top ${g.name.toLowerCase()} browser games on Grovia.`,
                        order: g.order,
                    },
                },
                upsert: true,
            },
        }));
        await SystemCatalog.bulkWrite(bulkOps, { ordered: false }).catch(() => {});
    }
    if (await SystemCatalog.countDocuments({ catalogType: 'category', domain: 'movies' }) < SNGINE_SEED_DATA.moviesGenres.length) {
        const bulkOps = SNGINE_SEED_DATA.moviesGenres.map((g) => ({
            updateOne: {
                filter: { catalogType: 'category', domain: 'movies', code: g.code },
                update: {
                    $setOnInsert: {
                        catalogType: 'category',
                        domain: 'movies',
                        code: g.code,
                        name: g.name,
                        description: g.description || `Curated ${g.name.toLowerCase()} titles on Grovia Cinema.`,
                        order: g.order,
                    },
                },
                upsert: true,
            },
        }));
        await SystemCatalog.bulkWrite(bulkOps, { ordered: false }).catch(() => {});
    }

    // Ensure official Sngine merits categories have images
    for (const mc of SNGINE_SEED_DATA.meritsCategories) {
        await SystemCatalog.findOneAndUpdate(
            { catalogType: 'category', domain: 'merits', code: mc.code },
            {
                $setOnInsert: {
                    catalogType: 'category',
                    domain: 'merits',
                    code: mc.code,
                    name: mc.name,
                    description: mc.description,
                    image: mc.image,
                    order: mc.order,
                },
            },
            { upsert: true }
        ).catch(() => {});
    }

    const defaultGames = [
        {
            title: '2048 Classic Puzzle',
            slug: '2048-classic-puzzle',
            description: 'Slide numbered tiles and merge matching numbers to reach the legendary 2048 tile. Fast, addictive brain workout between study sessions.',
            source: 'https://play2048.co/',
            thumbnail: '/images/post/4by3/01.jpg',
            genres: ['Puzzle', 'Strategy'],
        },
        {
            title: 'Hextris Arcade',
            slug: 'hextris-arcade',
            description: 'Fast-paced hexagonal block puzzle game inspired by Tetris. Rotate the hexagon to match 3 or more blocks of the same color.',
            source: 'https://hextris.io/',
            thumbnail: '/images/post/4by3/02.jpg',
            genres: ['Arcade', 'Puzzle'],
        },
        {
            title: 'Lichess Instant Chess',
            slug: 'lichess-instant-chess',
            description: 'Sharpen your tactical skills with classic strategy chess right inside Grovia — solve daily chess puzzles and challenge AI.',
            source: 'https://lichess.org/training/frame?theme=brown&bg=dark',
            thumbnail: '/images/post/4by3/03.jpg',
            genres: ['Board', 'Strategy'],
        },
        {
            title: 'Dino Runner Arcade',
            slug: 'dino-runner-arcade',
            description: 'Jump over obstacles, dodge hazards, and chase a new campus high score in this classic endless runner.',
            source: 'https://chromedino.com/',
            thumbnail: '/images/post/4by3/04.jpg',
            genres: ['Arcade', 'Action'],
        },
        {
            title: 'Sudoku Logic Master',
            slug: 'sudoku-logic-master',
            description: 'Classic 9x9 number placement puzzles from easy warm-ups to grandmaster logic grids.',
            source: 'https://sudoku.com/',
            thumbnail: '/images/post/4by3/05.jpg',
            genres: ['Puzzle', 'Board'],
        },
        {
            title: 'Flappy Cyber Dash',
            slug: 'flappy-cyber-dash',
            description: 'Tap with precision timing to navigate neon gates and compete for top leaderboard streaks.',
            source: 'https://flappybird.io/',
            thumbnail: '/images/events/01.jpg',
            genres: ['Arcade', 'Action'],
        },
        {
            title: 'Classic Pac-Man Maze',
            slug: 'classic-pac-man-maze',
            description: 'Chomp pellets, outsmart ghosts, and clear retro arcade mazes right in your browser.',
            source: 'https://freepacman.org/',
            thumbnail: '/images/events/02.jpg',
            genres: ['Arcade', 'Adventure'],
        },
        {
            title: 'Solitaire Klondike',
            slug: 'solitaire-klondike',
            description: 'Relax and build descending card stacks in this timeless browser solitaire edition.',
            source: 'https://www.solitr.com/',
            thumbnail: '/images/events/03.jpg',
            genres: ['Card', 'Casual'],
        },
        {
            title: 'Checkers Pro Arena',
            slug: 'checkers-pro-arena',
            description: 'Classic draughts strategy board game with crisp touch and mouse controls.',
            source: 'https://cardgames.io/checkers/',
            thumbnail: '/images/events/04.jpg',
            genres: ['Board', 'Strategy'],
        },
        {
            title: 'Minesweeper Classic',
            slug: 'minesweeper-classic',
            description: 'Use deductive logic to flag hidden mines and sweep the board in record time.',
            source: 'https://minesweeper.online/',
            thumbnail: '/images/post/3by2/01.jpg',
            genres: ['Puzzle', 'Casual'],
        },
    ];
    for (const g of defaultGames) {
        await Game.findOneAndUpdate({ slug: g.slug }, { $setOnInsert: g }, { upsert: true }).catch(() => {});
    }

    if (await Movie.countDocuments() === 0) {
        await Movie.insertMany([
            {
                title: 'Building Africa’s Tech Future (Documentary)',
                slug: 'building-africas-tech-future',
                description: 'An inside look at student engineers, founders, and designers building resilient digital infrastructure across Lagos, Nairobi, and Accra.',
                source: 'https://www.youtube.com/embed/aqz-KE-bpKQ',
                sourceType: 'youtube',
                poster: '/images/events/02.jpg',
                genres: ['Documentary', 'Tech & Innovation'],
                stars: 'Lagos Builders Collective, Nairobi Founders',
                releaseYear: 2026,
                duration: 42,
                views: 318,
            },
            {
                title: 'Big Buck Bunny (Open Cinema HD)',
                slug: 'big-buck-bunny',
                description: 'Beloved open-source animated comedy short film from the Blender Foundation, playable natively inside Grovia Cinema.',
                source: 'https://www.youtube.com/embed/YE7VzlLtp-4',
                sourceType: 'youtube',
                poster: '/images/events/03.jpg',
                genres: ['Comedy', 'Short Films'],
                stars: 'Blender Studio',
                releaseYear: 2025,
                duration: 10,
                views: 540,
            },
            {
                title: 'Sintel — Fantasy Short Film',
                slug: 'sintel-fantasy-short',
                description: 'An acclaimed independent fantasy adventure short exploring loyalty, resilience, and courage.',
                source: 'https://www.youtube.com/embed/eRsGyueVLvQ',
                sourceType: 'youtube',
                poster: '/images/events/04.jpg',
                genres: ['Drama', 'Action', 'Short Films'],
                stars: 'Halina Reijn, Thom Hoffman',
                releaseYear: 2025,
                duration: 15,
                views: 412,
            },
            {
                title: 'Tears of Steel — Sci-Fi Showcase',
                slug: 'tears-of-steel',
                description: 'Live-action and VFX sci-fi short set in a futuristic metropolis where young engineers race to save humanity.',
                source: 'https://www.youtube.com/embed/R6MlUcmOul8',
                sourceType: 'youtube',
                poster: '/images/post/3by2/02.jpg',
                genres: ['Tech & Innovation', 'Action'],
                stars: 'Derek de Lint, Sergio Hasselbaink',
                releaseYear: 2025,
                duration: 12,
                views: 289,
            },
        ]);
    }

    if (authorId && demoUsers.length && await DatingProfile.countDocuments() === 0) {
        const datingRows = [founderUser, ...demoUsers].filter(Boolean).map((u) => ({
            userId: u._id,
            bio: u.bio || u.headline || 'Connecting with inspiring minds on Grovia.',
            gender: u.gender || 'other',
            lookingFor: 'all',
            minAge: 18,
            maxAge: 45,
            city: u.location || 'Lagos, Nigeria',
            photos: [{ url: u.avatarUrl || '/images/avatar/placeholder.jpg', order: 0 }],
            active: true,
        }));
        await DatingProfile.insertMany(datingRows).catch(() => {});
    }

    if (authorId && altUserId && await Merit.countDocuments() === 0) {
        await Merit.insertMany([
            {
                senderId: altUserId,
                recipientIds: [authorId],
                category: 'Community Builder',
                message: 'Thank you for leading Grovia and empowering students across campuses!',
            },
            {
                senderId: authorId,
                recipientIds: [altUserId],
                category: 'Helpful Mentor',
                message: 'Incredible full-stack engineering support and code reviews this week.',
            },
        ]).catch(() => {});
    }

    if (authorId && await Post.countDocuments({ type: 'reel' }) === 0) {
        await Post.insertMany([
            {
                authorId,
                type: 'reel',
                content: 'Day in the life building Grovia from Lagos — fast deploys, campus energy, and African tech magic! #GroviaReels #AfricaTech',
                hashtags: ['groviareels', 'africatech'],
                audience: 'public',
                media: [{ url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4', thumbUrl: '/images/post/3by2/01.jpg', mimeType: 'video/mp4' }],
                viewsCount: 245,
                likesCount: 18,
            },
            {
                authorId: altUserId,
                type: 'reel',
                content: '60-second UI/UX design tip for cleaner mobile apps #DesignTips #Grovia',
                hashtags: ['designtips', 'grovia'],
                audience: 'public',
                media: [{ url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4', thumbUrl: '/images/post/3by2/02.jpg', mimeType: 'video/mp4' }],
                viewsCount: 192,
                likesCount: 14,
            },
        ]).catch(() => {});
    }

    if (authorId && await Post.countDocuments({ type: 'video' }) === 0) {
        await Post.create({
            authorId,
            type: 'video',
            content: 'Full-Stack Architecture Walkthrough — Scaling Grovia on Node.js 22, MongoDB Atlas, and Cloudflare R2 #Engineering #Watch',
            hashtags: ['engineering', 'watch'],
            audience: 'public',
            media: [{ url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4', thumbUrl: '/images/events/02.jpg', mimeType: 'video/mp4' }],
            viewsCount: 410,
            likesCount: 31,
        }).catch(() => {});
    }

    if (authorId && await LiveStream.countDocuments() === 0) {
        const livePost = await Post.create({
            authorId,
            type: 'video',
            content: 'LIVE Q&A: Building Careers, Startups & Student Communities Across Africa 🚀',
            hashtags: ['grovia', 'live'],
            audience: 'public',
            media: [{ url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4', thumbUrl: '/images/events/01.jpg', mimeType: 'video/mp4' }],
            viewsCount: 84,
        }).catch(() => null);
        if (livePost) {
            await LiveStream.create({
                hostId: authorId,
                postId: livePost._id,
                title: 'Grovia Founders Live Fireside & Tech Q&A',
                category: 'Founders Fireside',
                channelName: `grovia-live-${Date.now().toString(36)}`,
                videoThumbnail: '/images/events/01.jpg',
                isLive: true,
                viewers: [{ userId: altUserId || authorId }],
            }).catch(() => {});
        }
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
