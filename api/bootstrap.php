<?php
declare(strict_types=1);

// Safe local .env parser without exposing secrets in responses or logs.
function load_env_file(string $path): array {
    $vars = [];
    if (!is_file($path) || !is_readable($path)) {
        return $vars;
    }
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines)) {
        return $vars;
    }
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#') || !str_contains($trimmed, '=')) {
            continue;
        }
        [$k, $v] = explode('=', $trimmed, 2);
        $key = trim($k);
        $val = trim($v);
        if ((str_starts_with($val, '"') && str_ends_with($val, '"')) || (str_starts_with($val, "'") && str_ends_with($val, "'"))) {
            $val = substr($val, 1, -1);
        }
        $vars[$key] = $val;
    }
    return $vars;
}

$ENV_CONFIG = load_env_file(dirname(__DIR__) . '/.env');
$appEnv = strtolower($ENV_CONFIG['APP_ENV'] ?? 'local');
$appDebug = strtolower($ENV_CONFIG['APP_DEBUG'] ?? 'false') === 'true';

// Prevent accidental production run with local XAMPP defaults.
if ($appEnv === 'production' && ($ENV_CONFIG['DB_USERNAME'] ?? 'root') === 'root' && ($ENV_CONFIG['DB_PASSWORD'] ?? '') === '') {
    if (PHP_SAPI !== 'cli') {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
    }
    echo json_encode(['error' => ['code' => 'UNSAFE_ENV_CONFIG', 'message' => 'Unsafe database credentials for production mode.']]);
    exit;
}

date_default_timezone_set($ENV_CONFIG['APP_TIMEZONE'] ?? 'Asia/Jakarta');

if (PHP_SAPI !== 'cli') {
    ini_set('display_errors', '0');
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()');
    header('Cross-Origin-Opener-Policy: same-origin-allow-popups');
    header('Cross-Origin-Resource-Policy: same-origin');
    header('Cache-Control: no-store, no-cache, must-revalidate');
}

function env_val(string $key, string $default = ''): string {
    global $ENV_CONFIG;
    if (array_key_exists($key, $ENV_CONFIG) && $ENV_CONFIG[$key] !== '') {
        return $ENV_CONFIG[$key];
    }
    $sysVal = getenv($key);
    if (is_string($sysVal) && $sysVal !== '') {
        return $sysVal;
    }
    return $default;
}

function is_https_request(): bool {
    if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    if ((int)($_SERVER['SERVER_PORT'] ?? 0) === 443) {
        return true;
    }
    $fwdProto = strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''));
    if ($fwdProto === 'https') {
        return true;
    }
    $cfVisitor = strtolower((string)($_SERVER['HTTP_CF_VISITOR'] ?? ''));
    return $cfVisitor !== '' && str_contains($cfVisitor, '"https"');
}

function start_secure_session(): void {
    if (PHP_SAPI === 'cli' || session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.cookie_httponly', '1');
    session_name('DHANIS_SESSID');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'domain' => '',
        'secure' => is_https_request(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
    if (empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
}

function csrf_token(): string {
    if (empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function verify_csrf_header(): void {
    $expected = $_SESSION['csrf_token'] ?? '';
    $provided = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if (!is_string($expected) || $expected === '' || !hash_equals($expected, $provided)) {
        json_err('INVALID_CSRF_TOKEN', 'Token keamanan sesi tidak valid. Muat ulang halaman lalu coba kembali.', 403);
    }
}

function destroy_auth_session(): void {
    $_SESSION = [];
    if (PHP_SAPI !== 'cli' && ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 3600,
            'path' => $p['path'] ?: '/',
            'domain' => $p['domain'] ?: '',
            'secure' => (bool)$p['secure'],
            'httponly' => true,
            'samesite' => $p['samesite'] ?: 'Lax',
        ]);
    }
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_destroy();
    }
}

function validate_active_session_user(PDO $pdo, array $user): ?array {
    $idleLimit = 14400; // 4 jam batas tidak aktif
    $lastActivity = (int)($_SESSION['last_activity_at'] ?? 0);
    if ($lastActivity > 0 && (time() - $lastActivity) > $idleLimit) {
        destroy_auth_session();
        return ['error' => 'SESSION_EXPIRED', 'message' => 'Sesi login Anda telah berakhir karena tidak aktif selama 4 jam. Silakan masuk kembali.'];
    }
    $stmt = $pdo->prepare('SELECT is_active, deleted_at FROM users WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $user['id']]);
    $row = $stmt->fetch();
    if (!$row || $row['deleted_at'] !== null || (int)$row['is_active'] !== 1) {
        destroy_auth_session();
        return ['error' => 'ACCOUNT_DISABLED', 'message' => 'Akun Anda telah dinonaktifkan oleh Owner. Sesi dihentikan.'];
    }
    $_SESSION['last_activity_at'] = time();
    return null;
}

function current_auth_user(): ?array {
    $user = $_SESSION['auth_user'] ?? null;
    return is_array($user) && !empty($user['id']) && !empty($user['role']) ? $user : null;
}

function require_auth_roles(array $allowedRoles): array {
    $user = current_auth_user();
    if ($user === null) {
        json_err('UNAUTHORIZED', 'Autentikasi akun diperlukan untuk mengakses sumber daya ini.', 401);
    }
    $err = validate_active_session_user(db(), $user);
    if ($err !== null) {
        json_err($err['error'], $err['message'], 401);
    }
    if (!in_array($user['role'], $allowedRoles, true)) {
        json_err('FORBIDDEN', 'Peran akun Anda tidak memiliki izin untuk mengakses sumber daya ini.', 403);
    }
    return $user;
}

function read_json_body(int $maxBytes = 65536): array {
    $raw = file_get_contents('php://input') ?: '';
    if (strlen($raw) > $maxBytes) {
        json_err('PAYLOAD_TOO_LARGE', 'Ukuran data permintaan melebihi batas maksimal yang diizinkan.', 413);
    }
    $body = json_decode($raw, true);
    if (!is_array($body)) {
        json_err('INVALID_JSON', 'Body permintaan harus berupa JSON valid.', 400);
    }
    return $body;
}

function db(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $host = env_val('DB_HOST', '127.0.0.1');
    $port = env_val('DB_PORT', '3306');
    $name = env_val('DB_DATABASE', 'dhanis_pro');
    $charset = env_val('DB_CHARSET', 'utf8mb4');
    $user = env_val('DB_USERNAME', 'root');
    $pass = env_val('DB_PASSWORD', '');

    $dsn = "mysql:host={$host};port={$port};dbname={$name};charset={$charset}";
    $pdo = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $pdo;
}

function json_ok(mixed $data, array $meta = [], int $status = 200): never {
    http_response_code($status);
    $payload = ['data' => $data];
    if ($meta !== []) {
        $payload['meta'] = $meta;
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_err(string $code, string $message, int $status = 400, array $details = []): never {
    http_response_code($status);
    $error = ['code' => $code, 'message' => $message];
    if ($details !== []) {
        $error['details'] = $details;
    }
    echo json_encode(['error' => $error], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function uuidv4(): string {
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

function decode_json_col(?string $raw, array $fallback = []): array {
    if ($raw === null || $raw === '') {
        return $fallback;
    }
    $parsed = json_decode($raw, true);
    return is_array($parsed) ? $parsed : $fallback;
}

function client_ip(): string {
    $ip = trim((string)($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1'));
    return $ip !== '' ? substr($ip, 0, 45) : '127.0.0.1';
}

function rate_limit_key(string $bucket, ?string $identifier = null): string {
    $id = $identifier !== null && $identifier !== '' ? $identifier : client_ip();
    return substr($bucket . ':' . hash('sha256', strtolower($id)), 0, 128);
}

function check_rate_limit(PDO $pdo, string $bucket, int $maxHits, int $windowSec, ?string $identifier = null): void {
    $key = rate_limit_key($bucket, $identifier);
    $now = time();
    try {
        $stmt = $pdo->prepare('SELECT hit_count, window_reset_at FROM api_rate_limits WHERE rate_key = :k LIMIT 1');
        $stmt->execute([':k' => $key]);
        $row = $stmt->fetch();
        if ($row && (int)$row['window_reset_at'] > $now && (int)$row['hit_count'] >= $maxHits) {
            $retryAfter = max(1, (int)$row['window_reset_at'] - $now);
            if (PHP_SAPI !== 'cli') {
                header('Retry-After: ' . $retryAfter);
            }
            json_err(
                'RATE_LIMIT_EXCEEDED',
                "Terlalu banyak permintaan dalam waktu singkat. Coba lagi dalam {$retryAfter} detik.",
                429,
                ['retry_after_seconds' => $retryAfter, 'bucket' => $bucket]
            );
        }
    } catch (Throwable) {
        // Allow request if rate limit table has not yet been migrated.
    }
}

function record_rate_limit_hit(PDO $pdo, string $bucket, int $windowSec, ?string $identifier = null): void {
    $key = rate_limit_key($bucket, $identifier);
    $now = time();
    $resetAt = $now + max(10, $windowSec);
    try {
        $pdo->prepare(
            'INSERT INTO api_rate_limits (rate_key, hit_count, window_reset_at)
             VALUES (:k, 1, :r1)
             ON DUPLICATE KEY UPDATE
               hit_count = IF(window_reset_at <= :now1, 1, hit_count + 1),
               window_reset_at = IF(window_reset_at <= :now2, :r2, window_reset_at)'
        )->execute([
            ':k' => $key,
            ':r1' => $resetAt,
            ':now1' => $now,
            ':now2' => $now,
            ':r2' => $resetAt,
        ]);
    } catch (Throwable) {
        // Non-blocking if table unavailable.
    }
}

function clear_rate_limit(PDO $pdo, string $bucket, ?string $identifier = null): void {
    $key = rate_limit_key($bucket, $identifier);
    try {
        $pdo->prepare('DELETE FROM api_rate_limits WHERE rate_key = :k')->execute([':k' => $key]);
    } catch (Throwable) {
        // Non-blocking.
    }
}

function enforce_rate_limit(PDO $pdo, string $bucket, int $maxHits, int $windowSec, ?string $identifier = null): void {
    check_rate_limit($pdo, $bucket, $maxHits, $windowSec, $identifier);
    record_rate_limit_hit($pdo, $bucket, $windowSec, $identifier);
}

function ensure_storage_dir(string $subpath): string {
    $clean = trim(str_replace(['..', '\\'], ['', '/'], $subpath), '/');
    $full = dirname(__DIR__) . '/storage/' . $clean;
    if (!is_dir($full)) {
        mkdir($full, 0750, true);
    }
    return $full;
}

function next_doc_number(PDO $pdo, string $table, string $column, string $prefix): string {
    $monthPrefix = sprintf('%s-%s-', $prefix, date('Ym'));
    $stmt = $pdo->prepare("SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(`{$column}`, '-', -1) AS UNSIGNED)), 0) FROM `{$table}` WHERE `{$column}` LIKE :pfx");
    $stmt->execute([':pfx' => $monthPrefix . '%']);
    $seq = (int)$stmt->fetchColumn() + 1;
    $candidate = sprintf('%s%03d', $monthPrefix, $seq);
    $check = $pdo->prepare("SELECT 1 FROM `{$table}` WHERE `{$column}` = :c LIMIT 1");
    $check->execute([':c' => $candidate]);
    if ($check->fetchColumn() !== false) {
        $candidate = sprintf('%s%03d%02d', $monthPrefix, $seq, random_int(10, 99));
    }
    return $candidate;
}

function write_audit_log(
    PDO $pdo,
    ?array $actor,
    string $action,
    string $entityType,
    string $entityId,
    ?array $oldValues = null,
    ?array $newValues = null
): void {
    $pdo->prepare(
        'INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, old_values_json, new_values_json, ip_address)
         VALUES (:uid, :role, :act, :et, :eid, :ov, :nv, :ip)'
    )->execute([
        ':uid' => $actor['id'] ?? null,
        ':role' => $actor['role'] ?? 'customer',
        ':act' => $action,
        ':et' => $entityType,
        ':eid' => substr($entityId, 0, 64),
        ':ov' => $oldValues !== null ? json_encode($oldValues, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
        ':nv' => $newValues !== null ? json_encode($newValues, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
        ':ip' => client_ip(),
    ]);
}
