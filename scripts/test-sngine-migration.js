#!/usr/bin/env node
'use strict';

const http = require('http');
const { MongoMemoryServer } = require('mongodb-memory-server');

async function request(baseUrl, reqPath, opts = {}) {
    const method = opts.method || 'GET';
    const headers = { ...(opts.headers || {}) };
    if (opts.cookie) headers.Cookie = opts.cookie;
    let body = opts.body;
    if (body && typeof body === 'object' && !(body instanceof Buffer)) {
        body = JSON.stringify(body);
        headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${reqPath}`, {
        method,
        headers,
        body,
        redirect: 'manual',
    });
    const setCookies = typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
    const text = await res.text();
    return { status: res.status, headers: res.headers, setCookies, text };
}

function mergeCookies(prev, setCookies) {
    const jar = new Map();
    if (prev) {
        prev.split(';').forEach((kv) => {
            const idx = kv.indexOf('=');
            if (idx > 0) jar.set(kv.slice(0, idx).trim(), kv.slice(idx + 1).trim());
        });
    }
    for (const sc of setCookies || []) {
        const first = sc.split(';')[0];
        const idx = first.indexOf('=');
        if (idx > 0) jar.set(first.slice(0, idx).trim(), first.slice(idx + 1).trim());
    }
    return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function extractCsrf(html) {
    const m = html.match(/<meta\s+name="csrf-token"\s+content="([^"]+)"/i)
        || html.match(/var\s+secret\s*=\s*"([^"]+)"/i);
    return m ? m[1] : '';
}

async function main() {
    const mongod = await MongoMemoryServer.create({
        binary: { version: '7.0.14' },
        instance: { dbName: 'grovia_nova_e2e', launchTimeout: 30000 },
    });
    process.env.MONGODB_URI = mongod.getUri('grovia_nova_e2e');
    process.env.NODE_ENV = 'test';
    process.env.VERCEL = '';

    const { connectDB } = require('../config/db');
    await connectDB();

    const { seed } = require('./seed');
    await seed({ disconnectAfter: false });

    const app = require('../app');
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    console.log(`[E2E] Grovia Nova test server listening on ${baseUrl}`);

    const failures = [];
    const assert = (cond, msg) => {
        if (!cond) {
            failures.push(msg);
            console.error('  [FAIL]', msg);
        }
    };

    try {
        // 1. Static assets & logos
        const assets = [
            '/images/logo.svg',
            '/images/logo-dark.svg',
            '/images/favicon.svg',
            '/content/themes/nova/dist/assets/app-QhYeJuic.css',
            '/content/themes/nova/dist/assets/admin-KjyQ82_d.css',
            '/content/themes/nova/dist/assets/heroui-D-310QVN.css',
            '/includes/assets/js/core/core.js',
            '/js/grovia-nova-bridge.js',
            '/sw.js',
            '/manifest.webmanifest',
        ];
        for (const a of assets) {
            const r = await request(baseUrl, a);
            assert(r.status === 200 && r.text.length > 50, `Asset ${a} failed: status=${r.status}, len=${r.text.length}`);
        }
        console.log(`[E2E] Static Nova & Grovia assets checked (${assets.length}).`);

        // 2. Guest pages
        const guestPages = [
            '/', '/signin', '/signup', '/reset', '/people', '/pages', '/groups', '/events',
            '/jobs', '/courses', '/market', '/funding', '/offers', '/forums', '/blogs',
            '/packages', '/directory', '/contacts', '/privacy-and-terms', '/offline',
            '/robots.txt', '/llms.txt', '/sitemap.xml',
        ];
        let cookie = '';
        let csrf = '';
        for (const p of guestPages) {
            const r = await request(baseUrl, p, { cookie });
            cookie = mergeCookies(cookie, r.setCookies);
            if (!csrf) csrf = extractCsrf(r.text);
            assert(r.status === 200, `Guest page ${p} returned ${r.status}`);
            assert(!r.text.includes('nova partial error'), `Guest page ${p} had partial render error`);
            if (p === '/') {
                assert(r.text.includes('images/logo.svg'), 'Home page missing Grovia logo.svg');
                assert(!/Powered by Sngine|content="Sngine"/i.test(r.text), 'Home page leaked Sngine brand');
            }
        }
        console.log(`[E2E] Guest pages checked (${guestPages.length}).`);

        // 3. Sign in as Founder Admin via Sngine AJAX endpoint
        const signinPage = await request(baseUrl, '/signin', { cookie });
        cookie = mergeCookies(cookie, signinPage.setCookies);
        csrf = extractCsrf(signinPage.text) || csrf;

        const loginRes = await request(baseUrl, '/includes/ajax/core/signin.php', {
            method: 'POST',
            cookie,
            headers: { 'X-CSRF-Token': csrf },
            body: { username_email: 'admin@babagang.app', password: 'megamisAma@#' },
        });
        cookie = mergeCookies(cookie, loginRes.setCookies);
        const loginJson = JSON.parse(loginRes.text || '{}');
        assert(loginRes.status === 200 && !loginJson.error && Boolean(loginJson.callback), `Admin AJAX signin failed: ${loginRes.text.slice(0, 200)}`);

        // Refresh CSRF after login session upgrade
        const authedHome = await request(baseUrl, '/', { cookie });
        cookie = mergeCookies(cookie, authedHome.setCookies);
        csrf = extractCsrf(authedHome.text) || csrf;
        assert(authedHome.status === 200 && authedHome.text.includes('Olaitan'), 'Authenticated Nova home failed or missing Founder name');
        assert(authedHome.text.includes('</main>'), 'Nova home missing closing </main> (site_shell scope broken)');
        assert(authedHome.text.includes('js_site-bottom-bar'), 'Nova home missing mobile bottom bar');
        assert(authedHome.text.includes('lg:sticky lg:top-22'), 'Nova home missing sticky left sidebar');
        assert(authedHome.text.includes('xl:sticky xl:bottom-4'), 'Nova home missing sticky right sidebar');
        assert(authedHome.text.includes('class="post-actions'), 'Nova home missing post-actions (can_get_details)');
        assert(!authedHome.text.includes('missing nova partial'), 'Nova home has missing partial(s)');

        // Test infinite scroll load_more (data/load.php)
        const loadMoreRes = await request(baseUrl, '/includes/ajax/data/load.php', {
            method: 'POST',
            cookie,
            headers: { 'X-CSRF-Token': csrf },
            body: { get: 'newsfeed', filter: 'all', offset: 1 },
        });
        const loadMoreJson = JSON.parse(loadMoreRes.text || '{}');
        assert(loadMoreRes.status === 200 && loadMoreJson.append === true && typeof loadMoreJson.data === 'string', `Infinite scroll data/load.php failed: ${loadMoreRes.text.slice(0, 180)}`);
        console.log('[E2E] Admin AJAX login, authenticated Nova home parity, sticky shell, and infinite scroll verified.');

        // 4. Authenticated user & settings routes
        const userPages = [
            '/popular', '/discover', '/saved', '/scheduled', '/memories', '/messages',
            '/notifications', '/birthdays', '/reels', '/watch', '/wallet', '/ads',
            '/live', '/support', '/developers', '/my-profile', '/settings',
            '/settings/account', '/settings/profile', '/settings/security', '/settings/privacy',
            '/settings/notifications', '/settings/blocking', '/settings/membership',
            '/settings/monetization', '/settings/verification', '/settings/affiliates',
            '/settings/points', '/settings/addresses', '/settings/invitations',
            '/settings/information', '/settings/delete',
        ];
        for (const p of userPages) {
            const r = await request(baseUrl, p, { cookie });
            assert(r.status === 200, `Auth page ${p} returned ${r.status}`);
            assert(!r.text.includes('nova partial error'), `Auth page ${p} had partial error`);
        }
        console.log(`[E2E] Authenticated Nova pages & settings checked (${userPages.length}).`);

        // 5. ALL 143+ AdminCP routes from inventory!
        const adminInv = require('../migration/admin-routes-inventory.json');
        const adminPaths = ['/admincp', ...adminInv.routes.map((r) => `/admincp/${r}`)];
        let adminOk = 0;
        for (const p of adminPaths) {
            const r = await request(baseUrl, p, { cookie });
            if (r.status === 200 && !r.text.includes('nova partial error')) {
                adminOk += 1;
            } else {
                const snippet = r.text.match(/<!-- nova partial error[^>]+-->/)?.[0] || r.text.slice(0, 140);
                assert(false, `AdminCP route ${p} failed: status=${r.status} | ${snippet}`);
            }
        }
        console.log(`[E2E] AdminCP routes verified: ${adminOk}/${adminPaths.length} returned HTTP 200 cleanly.`);

        // Check AdminCP dashboard has real ApexCharts JSON
        const dashRes = await request(baseUrl, '/admincp', { cookie });
        assert(dashRes.text.includes('id="admin-dashboard-data"'), 'AdminCP dashboard missing #admin-dashboard-data JSON');
        assert(dashRes.text.includes('admin-chart-growth'), 'AdminCP dashboard missing growth chart');
        assert(dashRes.text.includes('images/logo.svg'), 'AdminCP sidebar missing Grovia logo');

        // 6. Live AJAX CRUD & API tests
        const createPostRes = await request(baseUrl, '/includes/ajax/posts/post.php', {
            method: 'POST',
            cookie,
            headers: { 'X-CSRF-Token': csrf },
            body: { message: 'Hello Grovia Nova E2E! #GroviaAfrica', privacy: 'public' },
        });
        const createdPost = JSON.parse(createPostRes.text || '{}');
        assert(createPostRes.status === 200 && Boolean(createdPost.post_id), `Create post AJAX failed: ${createPostRes.text.slice(0, 200)}`);

        const reactRes = await request(baseUrl, '/includes/ajax/posts/reaction.php', {
            method: 'POST',
            cookie,
            headers: { 'X-CSRF-Token': csrf },
            body: { do: 'react_post', id: createdPost.post_id, reaction: 'love' },
        });
        assert(reactRes.status === 200 && JSON.parse(reactRes.text || '{}').ok === true, `React AJAX failed: ${reactRes.text}`);

        const commentRes = await request(baseUrl, '/includes/ajax/posts/comment.php', {
            method: 'POST',
            cookie,
            headers: { 'X-CSRF-Token': csrf },
            body: { handle: 'post', id: createdPost.post_id, message: 'Awesome Nova post!' },
        });
        assert(commentRes.status === 200 && Boolean(JSON.parse(commentRes.text || '{}').comment), `Comment AJAX failed: ${commentRes.text.slice(0, 200)}`);

        const adminIdxRes = await request(baseUrl, '/includes/ajax/admin/settings_search_index.php', { cookie });
        assert(adminIdxRes.status === 200 && (JSON.parse(adminIdxRes.text || '{}').items || []).length >= 20, 'Admin Ctrl+K search index failed');

        const adminSaveRes = await request(baseUrl, '/includes/ajax/admin/settings.php', {
            method: 'POST',
            cookie,
            headers: { 'X-CSRF-Token': csrf },
            body: { allow_unfollow_admin: 'false', movies_enabled: 'false' },
        });
        assert(adminSaveRes.status === 200 && JSON.parse(adminSaveRes.text || '{}').success === true, `Admin settings save failed: ${adminSaveRes.text}`);

        const mobileRes = await request(baseUrl, '/api/v1/app/settings');
        const mobileJson = JSON.parse(mobileRes.text || '{}');
        assert(mobileRes.status === 200 && mobileJson.app_name === 'Grovia', `Mobile API /api/v1/app/settings failed: ${mobileRes.text}`);

        console.log('[E2E] All AJAX CRUD & Mobile API checks completed.');
    } finally {
        server.close();
        const { disconnectDB } = require('../config/db');
        await disconnectDB().catch(() => {});
        await mongod.stop();
    }

    if (failures.length) {
        console.error(`\n[E2E] FAILED with ${failures.length} error(s).`);
        process.exit(1);
    }
    console.log('\n[E2E] ALL SNGINE x GROVIA MIGRATION TESTS PASSED (100%)!');
    process.exit(0);
}

main().catch((err) => {
    console.error('[E2E Fatal]', err);
    process.exit(1);
});
