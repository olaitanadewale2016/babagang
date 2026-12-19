const { normalizeLanguage, resolveLanguageMeta } = require('../config/i18n');

const memCache = new Map();
const MAX_CACHE_ENTRIES = 1500;

const FRENCH_MARKERS_RE = /\b(bonjour|salut|bonsoir|merci|beaucoup|comment|allez|vous|nous|avec|pour|dans|cette|sont|suis|etre|être|avoir|maison|ami|amis|demain|aujourd'hui|maintenant|toujours|très|bien|faire|fait|quel|quelle|qui|que|quoi|où|est-ce|parce|francais|français|événement|bienvenue|bonne|journée|publication|partager|nouvelle)\b|[àâäçéèêëîïôöùûüÿœæ]/i;
const ENGLISH_MARKERS_RE = /\b(the|and|for|with|this|that|from|you|are|was|were|have|has|will|would|could|should|what|where|when|how|hello|thanks|thank|please|friends|today|tomorrow|great|good|looking|sharing|meeting|community|welcome)\b/i;

function heuristicDetectLang(text) {
    const clean = String(text || '').trim();
    if (!clean || clean.length < 3) return null;
    if (FRENCH_MARKERS_RE.test(clean)) return 'fr';
    if (ENGLISH_MARKERS_RE.test(clean)) return 'en';
    return null;
}

function getAttributionLabel(sourceLang, targetLang) {
    const src = normalizeLanguage(sourceLang);
    const tgt = normalizeLanguage(targetLang);
    if (src === tgt) return '';
    if (tgt === 'fr') {
        return src === 'en' ? 'Traduit de l’anglais' : 'Traduit automatiquement';
    }
    return src === 'fr' ? 'Translated from French' : 'Translated from English';
}

function setCache(key, value) {
    if (memCache.size >= MAX_CACHE_ENTRIES) {
        const firstKey = memCache.keys().next().value;
        if (firstKey) memCache.delete(firstKey);
    }
    memCache.set(key, value);
}

/**
 * Translate text using Google Translate endpoint (`translate.googleapis.com/translate_a/single`)
 * with language detection, in-memory LRU caching, and graceful offline handling.
 */
async function translateWithGoogle(text, targetLang = 'en') {
    const input = String(text || '').trim();
    const meta = resolveLanguageMeta(targetLang);
    const target = meta.google || 'en';
    const targetShort = meta.short || 'en';
    if (!input || input.length < 2) {
        return { text: input, translated: false, sourceLang: targetShort, targetLang: targetShort, label: '' };
    }
    // Skip URLs/pure handles/numbers
    if (/^(https?:\/\/\S+|[@#\d\s.,!?-]+)$/i.test(input)) {
        return { text: input, translated: false, sourceLang: targetShort, targetLang: targetShort, label: '' };
    }

    const cacheKey = `${target}::${input}`;
    if (memCache.has(cacheKey)) {
        return memCache.get(cacheKey);
    }

    try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(input.slice(0, 2500))}`;
        const res = await fetch(url, {
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(4500),
        });
        if (res.ok) {
            const data = await res.json();
            const translatedParts = Array.isArray(data?.[0])
                ? data[0].map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('')
                : '';
            const rawDetected = String(data?.[2] || '').toLowerCase();
            const srcLang = rawDetected.split('-')[0] || '';
            const cleanOut = translatedParts.trim();

            if (
                cleanOut
                && cleanOut.toLowerCase() !== input.toLowerCase()
                && (!srcLang || srcLang !== targetShort)
            ) {
                const result = {
                    text: cleanOut,
                    translated: true,
                    sourceLang: srcLang || 'auto',
                    targetLang: targetShort,
                    label: getAttributionLabel(srcLang || 'en', targetShort),
                };
                setCache(cacheKey, result);
                return result;
            }
            const same = {
                text: input,
                translated: false,
                sourceLang: srcLang || targetShort,
                targetLang: targetShort,
                label: '',
            };
            setCache(cacheKey, same);
            return same;
        }
    } catch {
        // Offline or network timeout -> graceful non-blocking fallback
    }

    const guessed = heuristicDetectLang(input);
    const out = {
        text: input,
        translated: false,
        sourceLang: guessed || targetShort,
        targetLang: targetShort,
        label: '',
    };
    setCache(cacheKey, out);
    return out;
}

/**
 * Translate text into both EN and FR for real-time persistence (Posts, Comments, Messages)
 * so concurrent English and French viewers immediately see translated content without delays.
 */
async function translateBiDirectional(text, persistedDoc = null) {
    const clean = String(text || '').trim();
    if (!clean) return { detectedLang: '', translations: { en: '', fr: '' } };

    const existingDetected = persistedDoc?.detectedLang || '';
    const existingEn = persistedDoc?.translations?.en || '';
    const existingFr = persistedDoc?.translations?.fr || '';
    if (existingDetected && existingEn && existingFr) {
        return {
            detectedLang: existingDetected,
            translations: { en: existingEn, fr: existingFr },
        };
    }

    const [resEn, resFr] = await Promise.all([
        translateWithGoogle(clean, 'en'),
        translateWithGoogle(clean, 'fr'),
    ]);

    const detectedLang = normalizeLanguage(
        resEn.translated ? resEn.sourceLang : (resFr.translated ? resFr.sourceLang : resEn.sourceLang || heuristicDetectLang(clean) || 'en')
    );
    const translations = {};
    if (detectedLang === 'en' || resEn.translated) translations.en = resEn.text || clean;
    if (detectedLang === 'fr' || resFr.translated) translations.fr = resFr.text || clean;
    return {
        detectedLang,
        translations,
    };
}

/**
 * Resolve localized text + attribution info for a single persisted document (`Post`, `Comment`, `Message`).
 */
async function resolveTextForViewer(doc, fieldName, viewerLang = 'en', { persistModel = null } = {}) {
    const target = normalizeLanguage(viewerLang);
    const original = String(doc?.[fieldName] || '').trim();
    if (!original) {
        return {
            displayText: original,
            originalText: original,
            isTranslated: false,
            sourceLang: target,
            label: '',
        };
    }

    const cachedSrc = doc?.detectedLang ? normalizeLanguage(doc.detectedLang) : '';
    const cachedTrans = doc?.translations?.[target] || '';

    if (cachedSrc && cachedTrans && (cachedSrc === target || cachedTrans.toLowerCase() !== original.toLowerCase())) {
        const isTranslated = cachedSrc !== target && cachedTrans.toLowerCase() !== original.toLowerCase();
        return {
            displayText: isTranslated ? cachedTrans : original,
            originalText: original,
            isTranslated,
            sourceLang: cachedSrc,
            label: isTranslated ? getAttributionLabel(cachedSrc, target) : '',
        };
    }

    const live = await translateWithGoogle(original, target);
    const detected = normalizeLanguage(live.sourceLang || heuristicDetectLang(original) || target);
    if (persistModel && doc?._id && (fieldName === 'content' || fieldName === 'body')) {
        const patch = {
            detectedLang: detected,
        };
        if (live.translated || detected === target) {
            patch[`translations.${target}`] = live.text || original;
        }
        if (detected !== target) {
            patch[`translations.${detected}`] = original;
        }
        persistModel.updateOne({ _id: doc._id }, { $set: patch }).catch(() => {});
    }
    return {
        displayText: live.translated ? live.text : original,
        originalText: original,
        isTranslated: live.translated,
        sourceLang: detected,
        label: live.label || '',
    };
}

module.exports = {
    heuristicDetectLang,
    getAttributionLabel,
    translateWithGoogle,
    translateBiDirectional,
    resolveTextForViewer,
};
