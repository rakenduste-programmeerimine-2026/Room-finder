<?php
/**
 * ASIO relay (#107). ASIO answers only Estonian addresses and Vercel runs in
 * Frankfurt, so the app sends its ASIO requests here and this script forwards
 * them from Estonia. It has no logic of its own: politeness rules, retries,
 * caching and parsing stay in the app (src/lib/asio/http.ts).
 *
 *   GET asio-relay.php?{ASIO's query string}
 *   X-Asio-Relay-Secret: {the shared secret}
 *   X-Asio-Relay-Timeout-Ms: {how long to wait for ASIO, optional}
 *
 * - Always forwards to ASIO's guest calendar; only the query string comes from
 *   the caller, so this is never an open proxy.
 * - Passes on ASIO's status, Content-Type and Retry-After, and the body as raw
 *   bytes (ASIO sends windows-1252; nothing is re-encoded).
 * - Its own answers carry X-Asio-Relay-Error: 401 wrong secret, 405 not GET,
 *   414 query too long, 500 not configured (no secret, or under 32 bytes), 502 ASIO unreachable, 504 ASIO too slow.
 * - Logs nothing.
 *
 * Settings come from the environment or from asio-relay.config.php in the
 * folder ABOVE this one, outside the web root (see relay/README.md).
 * The PHP version is kept to 7.4 syntax so it runs on any host's PHP.
 */

declare(strict_types=1);

// A notice printed into the answer would corrupt ASIO's bytes.
ini_set('display_errors', '0');
// Otherwise PHP adds "charset=UTF-8" to a text/* type ASIO sent without one.
ini_set('default_charset', '');

const ASIO_UPSTREAM = 'https://asio.tlu.ee/asio/kalenterit2/index.php';
const MAX_QUERY_BYTES = 2048;
const MIN_SECRET_BYTES = 32;
const CONNECT_TIMEOUT_MS = 3000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 14000;
const DEFAULT_TIMEOUT_MS = 7000;
const USER_AGENT = 'Room-finder (Tallinn University student project)';

/** Answers with the relay's own error and stops. */
function relay_fail(int $status, string $reason): void
{
    http_response_code($status);
    header('X-Asio-Relay-Error: ' . $reason);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    if ($status === 405) {
        header('Allow: GET');
    }
    echo $reason, "\n";
    exit;
}

/** @return array{secret: string, upstream: string} */
function relay_config(): array
{
    $file = getenv('ASIO_RELAY_CONFIG') ?: dirname(__DIR__) . '/asio-relay.config.php';
    $config = is_file($file) ? require $file : [];
    if (!is_array($config)) {
        $config = [];
    }
    $secret = getenv('ASIO_RELAY_SECRET') ?: ($config['secret'] ?? '');
    // Only the relay's own tests change the upstream (a local stand-in for ASIO).
    $upstream = getenv('ASIO_RELAY_UPSTREAM') ?: ASIO_UPSTREAM;
    return ['secret' => (string) $secret, 'upstream' => (string) $upstream];
}

/** The caller's wait in milliseconds, clamped; the default when it sent none. */
function relay_timeout_ms(): int
{
    $asked = $_SERVER['HTTP_X_ASIO_RELAY_TIMEOUT_MS'] ?? '';
    if (!is_string($asked) || !preg_match('/^\d{1,6}$/', $asked)) {
        return DEFAULT_TIMEOUT_MS;
    }
    return max(MIN_TIMEOUT_MS, min(MAX_TIMEOUT_MS, (int) $asked));
}

/** The app's own User-Agent, passed on; the relay's when the caller sent none. */
function relay_user_agent(): string
{
    $agent = $_SERVER['HTTP_USER_AGENT'] ?? '';
    return is_string($agent) && $agent !== '' ? substr($agent, 0, 200) : USER_AGENT;
}

$config = relay_config();
if (strlen($config['secret']) < MIN_SECRET_BYTES) {
    relay_fail(500, 'not-configured');
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    relay_fail(405, 'method-not-allowed');
}
$given = $_SERVER['HTTP_X_ASIO_RELAY_SECRET'] ?? '';
if (!is_string($given) || !hash_equals($config['secret'], $given)) {
    relay_fail(401, 'wrong-secret');
}
$query = (string) ($_SERVER['QUERY_STRING'] ?? '');
if (strlen($query) > MAX_QUERY_BYTES) {
    relay_fail(414, 'query-too-long');
}

$headers = [];
$curl = curl_init($query === '' ? $config['upstream'] : $config['upstream'] . '?' . $query);
curl_setopt_array($curl, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT_MS => CONNECT_TIMEOUT_MS,
    CURLOPT_TIMEOUT_MS => relay_timeout_ms(),
    CURLOPT_USERAGENT => relay_user_agent(),
    CURLOPT_HTTPHEADER => ['Accept: text/html'],
    // No CURLOPT_ENCODING: ASIO's bytes and headers are passed on exactly as sent.
    CURLOPT_HEADERFUNCTION => static function ($handle, string $line) use (&$headers): int {
        $parts = explode(':', $line, 2);
        if (count($parts) === 2) {
            $headers[strtolower(trim($parts[0]))] = trim($parts[1]);
        }
        return strlen($line);
    },
]);
$body = curl_exec($curl);
$errno = curl_errno($curl);
$status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);

if ($body === false || $errno !== 0 || $status === 0) {
    relay_fail($errno === CURLE_OPERATION_TIMEDOUT ? 504 : 502, $errno === CURLE_OPERATION_TIMEDOUT ? 'upstream-timeout' : 'upstream-unreachable');
}

http_response_code($status);
header('Content-Type: ' . ($headers['content-type'] ?? 'application/octet-stream'));
if (isset($headers['retry-after'])) {
    header('Retry-After: ' . $headers['retry-after']);
}
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
echo $body;
