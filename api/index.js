const app = require('../app');

module.exports = async (req, res) => {
    try {
        if (typeof app.ensureReady === 'function') {
            await app.ensureReady();
        }
    } catch (err) {
        console.error('[Vercel Entry] Initialization error:', err.message);
    }
    return app(req, res);
};
