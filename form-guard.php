<?php
/**
 * Help Me Gator — spam protection for the contact form.
 *
 * Two layers, all on our own server, nothing loaded from another company:
 *
 * 1. A small puzzle the visitor's browser solves in the background
 *    (form-check.js). A bot that just posts the form has no answer and is refused.
 * 2. A look at what was written. Anything that reads like spam is still
 *    delivered, with SPAM_TAG in the subject so a mailbox filter can file it.
 *    Nothing is ever thrown away on a guess.
 *
 * The signing key and the list of used answers live OUTSIDE the web folder and
 * are made automatically. This repo is public: never commit them.
 *
 * If that folder cannot be used, the form still sends (see hmg_check). A missed
 * customer costs more than one spam.
 */

const HMG_TTL  = 7200;     // seconds a puzzle is good for
const HMG_MAX  = 100000;   // the answer is between 0 and this
const SPAM_TAG = '[SPAM?]';

/** Private folder next to public_html, or null when it cannot be used. */
function hmg_dir() {
    $dir = getenv('HMG_DATA_DIR') ?: dirname(__DIR__) . '/.helpmegator';
    if (!is_dir($dir . '/used')) {
        @mkdir($dir . '/used', 0700, true);
    }
    return is_dir($dir . '/used') && is_writable($dir . '/used') ? $dir : null;
}

/** The signing key, made on first use. null when it cannot be read or made. */
function hmg_key() {
    $dir = hmg_dir();
    if ($dir === null) return null;

    $file = $dir . '/key';
    if (!file_exists($file)) {
        // Written whole, then moved in place without replacing a key that got there first.
        $tmp = $dir . '/key.' . bin2hex(random_bytes(6));
        if (@file_put_contents($tmp, bin2hex(random_bytes(32))) !== false) {
            @chmod($tmp, 0600);
            if (!@link($tmp, $file) && !file_exists($file)) @rename($tmp, $file);
            @unlink($tmp);
        }
        clearstatcache();
    }
    $key = @file_get_contents($file);
    return is_string($key) && strlen($key) === 64 ? $key : null;
}

function hmg_target($seed, $number) {
    return hash('sha256', $seed . '.' . $number);
}

function hmg_sign($seed, $target, $key) {
    return hash_hmac('sha256', 'contact-form|' . $seed . '|' . $target, $key);
}

/** A new puzzle, or null when the check is not available. */
function hmg_puzzle() {
    $key = hmg_key();
    if ($key === null) return null;

    $seed   = bin2hex(random_bytes(12)) . '.' . (time() + HMG_TTL);
    $target = hmg_target($seed, random_int(0, HMG_MAX));
    return ['seed' => $seed, 'target' => $target, 'sig' => hmg_sign($seed, $target, $key), 'max' => HMG_MAX];
}

/** 'ok', 'refused', or 'unavailable' when our own side is broken (send it anyway). */
function hmg_check($answer) {
    $key = hmg_key();
    if ($key === null) return 'unavailable';

    if (!is_string($answer)
        || !preg_match('/^([0-9a-f]{24})\.(\d{10})\.(\d{1,9})\.([0-9a-f]{64})$/D', $answer, $m)) {
        return 'refused';
    }
    $seed = $m[1] . '.' . $m[2];
    if (!hash_equals(hmg_sign($seed, hmg_target($seed, (int) $m[3]), $key), $m[4])) return 'refused';
    if ((int) $m[2] <= time()) return 'refused';

    // One answer, one message. Mode "x" fails when the file is already there.
    $used = hmg_dir() . '/used/' . $m[1];
    $fh = @fopen($used, 'x');
    if ($fh === false) {
        clearstatcache();
        return file_exists($used) ? 'refused' : 'unavailable';
    }
    fclose($fh);

    foreach (glob(hmg_dir() . '/used/*') ?: [] as $old) {
        if (@filemtime($old) < time() - HMG_TTL) @unlink($old);
    }
    return 'ok';
}

/**
 * Why a message looks like spam, as short plain reasons. Empty = looks fine.
 * One or two links are fine: the form asks for sites people like.
 */
function hmg_spam_reasons(array $f) {
    $why = [];
    $all = implode("\n", $f);

    if (preg_match('/<\s*(a|img|script|iframe)\b|\bhref\s*=|\[(url|link|img)\b/i', $all)) {
        $why[] = 'web code in the message';
    }
    $odd = preg_match_all('/[\p{Cyrillic}\p{Han}\p{Hiragana}\p{Katakana}\p{Hangul}\p{Arabic}\p{Hebrew}\p{Thai}]/u', $all);
    if ($odd === false) {
        $why[] = 'unreadable text';
    } elseif ($odd >= 5) {
        $why[] = 'not in English';
    }
    if (preg_match_all('~https?://~i', $f['message']) >= 3) {
        $why[] = 'lots of links';
    }
    if (preg_match('~https?://|www\.|\.(com|net|org|ru|info|xyz|top)\b~i', $f['name'])) {
        $why[] = 'web address in the name';
    }
    // How sellers and scammers talk, not how a customer asks for the same thing.
    $pitches = [
        'guest post', 'link insertion', 'backlink', 'domain authority', 'first page of google',
        'page 1 of google', 'page one of google', 'boost your (ranking|traffic|website|seo)',
        'increase your (ranking|traffic|sales|visibility)', 'we (offer|provide|specialize in) .{0,40}(seo|marketing|leads|web design|web development|app development)',
        'seo (package|audit|expert|agency|proposal)', 'errors? on your (web ?site|site)', 'your website .{0,40}(not ranking|is missing|could be losing)',
        'white ?label', 'outsourc', 'virtual assistant', '(send|bring|get|deliver) you .{0,30}leads', '(quick|fast|instant|approved for) .{0,20}(loan|funding)', 'merchant cash',
        'casino', 'online betting', 'crypto(currency)? (invest|trad)', 'forex', 'dark ?(web|net)', 'viagra', 'cialis',
        't\.me\/', 'wa\.me\/', 'unsubscribe', 'opt[- ]out',
        // Fake investors who think we remove alligators. A real wildlife company can still ask for a website.
        'gator removal', 'family office', 'back(s|ing)? (local )?wildlife control',
    ];
    if (preg_match('/' . implode('|', $pitches) . '/i', $all)) {
        $why[] = 'reads like a sales pitch or scam';
    }
    return $why;
}
