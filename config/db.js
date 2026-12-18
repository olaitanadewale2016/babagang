const mongoose = require('mongoose');
const env = require('./env');

let connected = false;
let connectPromise = null;

async function connectDB() {
    if (!env.mongodbUri) {
        console.warn('[DB] MONGODB_URI is not set. Running in unconfigured DB mode (set MONGODB_URI in .env).');
        return false;
    }

    if (mongoose.connection.readyState === 1) {
        connected = true;
        return true;
    }

    if (connectPromise) {
        return connectPromise;
    }

    connectPromise = (async () => {
        try {
            mongoose.set('strictQuery', true);
            await mongoose.connect(env.mongodbUri, {
                maxPoolSize: process.env.VERCEL ? 10 : 20,
                serverSelectionTimeoutMS: 8000,
            });
            connected = true;
            console.log('[DB] Connected to MongoDB');
            return true;
        } catch (err) {
            connected = false;
            console.error('[DB] MongoDB connection error:', err.message);
            return false;
        } finally {
            connectPromise = null;
        }
    })();

    return connectPromise;
}

function isDbConnected() {
    return connected && mongoose.connection.readyState === 1;
}

async function disconnectDB() {
    connectPromise = null;
    if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
        connected = false;
    }
}

module.exports = { connectDB, isDbConnected, disconnectDB, mongoose };
