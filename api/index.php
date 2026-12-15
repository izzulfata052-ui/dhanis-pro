<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/ai_service.php';
require_once __DIR__ . '/operations_service.php';

start_secure_session();

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

// Normalize route suffix after /api/v1
$route = '/';
if (preg_match('#/api/v1(/.*)?$#', $uriPath, $m)) {
    $route = $m[1] ?? '/';
}
$route = rtrim($route, '/') ?: '/';

// Dummy bcrypt hash used to equalize verification timing when email is not found.
const DHANIS_DUMMY_BCRYPT = '$2y$11$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234';

try {
    $pdo = db();

    if ($method === 'GET' && ($route === '/' || $route === '/health')) {
        $authUser = current_auth_user();
        $pubProducts = (int)$pdo->query("SELECT COUNT(*) FROM equipment WHERE publish_status = 'Published' AND deleted_at IS NULL")->fetchColumn();
        $health = [
            'app' => env_val('APP_NAME', 'DhanisPro'),
            'status' => 'ok',
            'timezone' => date_default_timezone_get(),
            'published_products' => $pubProducts,
            'ai_llm_configured' => env_val('GEMINI_API_KEY', env_val('AI_API_KEY', '')) !== '',
            'ai_model' => ai_normalize_model(env_val('GEMINI_MODEL', env_val('AI_MODEL', 'gemini-3.5-flash-lite'))),
            'timestamp' => date(DATE_ATOM),
        ];
        if ($authUser !== null && in_array($authUser['role'], ['admin', 'owner'], true) && env_val('APP_ENV', 'local') === 'local') {
            $health['environment'] = 'local';
            $health['php_version'] = PHP_VERSION;
            $health['database'] = [
                'connected' => true,
                'server_version' => (string)$pdo->query('SELECT VERSION()')->fetchColumn(),
                'name' => (string)$pdo->query('SELECT DATABASE()')->fetchColumn(),
                'tables' => (int)$pdo->query('SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()')->fetchColumn(),
                'published_products' => $pubProducts,
            ];
        }
        json_ok($health);
    }

    if ($method === 'GET' && $route === '/auth/me') {
        $user = current_auth_user();
        if ($user !== null) {
            $err = validate_active_session_user($pdo, $user);
            if ($err !== null) {
                start_secure_session();
                json_ok([
                    'authenticated' => false,
                    'user' => null,
                    'csrf_token' => csrf_token(),
                    'reason' => $err['error'],
                ]);
            }
        }
        json_ok([
            'authenticated' => $user !== null,
            'user' => $user,
            'csrf_token' => csrf_token(),
        ]);
    }

    if ($method === 'POST' && $route === '/auth/login') {
        $body = read_json_body(8192);
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $password = (string)($body['password'] ?? '');

        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '') {
            json_err('INVALID_CREDENTIALS', 'Email dan kata sandi wajib diisi dengan format yang benar.', 422);
        }

        check_rate_limit($pdo, 'login_fail', 8, 300);

        $stmt = $pdo->prepare(
            "SELECT u.id, u.email, u.phone, u.password_hash, u.is_active,
                    r.code AS role_code, r.name AS role_name,
                    COALESCE(s.full_name, c.full_name, u.email) AS full_name,
                    c.organization_name, c.whatsapp_number
             FROM users u
             INNER JOIN roles r ON r.id = u.role_id
             LEFT JOIN staff s ON s.user_id = u.id AND s.deleted_at IS NULL
             LEFT JOIN customers c ON c.user_id = u.id AND c.deleted_at IS NULL
             WHERE LOWER(u.email) = :email AND u.deleted_at IS NULL
             LIMIT 1"
        );
        $stmt->execute([':email' => $email]);
        $row = $stmt->fetch();

        $hashToVerify = $row ? (string)$row['password_hash'] : DHANIS_DUMMY_BCRYPT;
        $passwordOk = password_verify($password, $hashToVerify);

        if (!$row || !$passwordOk) {
            record_rate_limit_hit($pdo, 'login_fail', 300);
            json_err('INVALID_CREDENTIALS', 'Email atau kata sandi tidak sesuai.', 401);
        }

        if ((int)$row['is_active'] !== 1) {
            json_err('ACCOUNT_DISABLED', 'Akun Anda saat ini dinonaktifkan. Hubungi Owner atau Administrator.', 403);
        }

        $portal = strtolower(trim((string)($body['portal'] ?? '')));
        if ($portal === 'internal' && (string)$row['role_code'] === 'customer') {
            json_err('PORTAL_ROLE_MISMATCH', 'Akun pelanggan tidak memiliki akses ke Portal Internal. Gunakan halaman login pada website utama.', 403);
        }
        if ($portal === 'customer' && in_array((string)$row['role_code'], ['admin', 'staff', 'owner'], true)) {
            json_err('PORTAL_ROLE_MISMATCH', 'Akun tim internal harus masuk melalui Portal Operasional terpisah (/admin/).', 403);
        }

        clear_rate_limit($pdo, 'login_fail');
        session_regenerate_id(true);
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));

        $authUser = [
            'id' => (string)$row['id'],
            'email' => (string)$row['email'],
            'role' => (string)$row['role_code'],
            'role_name' => (string)$row['role_name'],
            'full_name' => (string)$row['full_name'],
            'phone' => (string)($row['whatsapp_number'] ?: $row['phone'] ?: ''),
            'organization' => (string)($row['organization_name'] ?: ''),
        ];
        $_SESSION['auth_user'] = $authUser;
        $_SESSION['last_activity_at'] = time();

        $pdo->prepare('UPDATE users SET last_login_at = NOW() WHERE id = :id')->execute([':id' => $authUser['id']]);
        write_audit_log($pdo, $authUser, 'LOGIN_SUCCESS', 'users', $authUser['id'], null, ['role' => $authUser['role']]);

        json_ok([
            'authenticated' => true,
            'user' => $authUser,
            'csrf_token' => csrf_token(),
        ]);
    }

    if ($method === 'POST' && $route === '/auth/register') {
        enforce_rate_limit($pdo, 'register', 8, 900);
        $body = read_json_body(8192);
        $fullName = mb_substr(trim((string)($body['full_name'] ?? '')), 0, 120);
        $wa = mb_substr(trim((string)($body['whatsapp'] ?? '')), 0, 32);
        $waDigits = preg_replace('/\D+/', '', $wa) ?: '';
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $password = (string)($body['password'] ?? '');

        if ($fullName === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($waDigits) < 9 || strlen($waDigits) > 15 || strlen($password) < 8) {
            json_err('VALIDATION_ERROR', 'Lengkapi nama, WhatsApp (9-15 digit), email valid, dan kata sandi minimal 8 karakter.', 422);
        }

        $dup = $pdo->prepare('SELECT 1 FROM users WHERE LOWER(email) = :email LIMIT 1');
        $dup->execute([':email' => $email]);
        if ($dup->fetchColumn() !== false) {
            json_err('EMAIL_ALREADY_EXISTS', 'Alamat email ini sudah terdaftar. Silakan masuk dengan akun Anda.', 409);
        }

        $roleStmt = $pdo->query("SELECT id FROM roles WHERE code = 'customer' LIMIT 1");
        $custRoleId = (int)$roleStmt->fetchColumn();
        if ($custRoleId <= 0) {
            json_err('ROLE_CONFIG_ERROR', 'Konfigurasi peran customer tidak tersedia.', 500);
        }

        $uid = uuidv4();
        $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 11]);

        $pdo->beginTransaction();
        try {
            $pdo->prepare('INSERT INTO users (id, email, phone, password_hash, role_id, is_active, last_login_at) VALUES (:id, :email, :phone, :hash, :rid, 1, NOW())')
                ->execute([
                    ':id' => $uid,
                    ':email' => $email,
                    ':phone' => $wa,
                    ':hash' => $hash,
                    ':rid' => $custRoleId,
                ]);
            $pdo->prepare('INSERT INTO customers (id, user_id, full_name, organization_name, whatsapp_number, email, status) VALUES (:id, :uid, :fn, :org, :wa, :email, :st)')
                ->execute([
                    ':id' => uuidv4(),
                    ':uid' => $uid,
                    ':fn' => $fullName,
                    ':org' => mb_substr(trim((string)($body['organization'] ?? 'Individu')), 0, 120),
                    ':wa' => $wa,
                    ':email' => $email,
                    ':st' => 'Active',
                ]);
            write_audit_log($pdo, ['id' => $uid, 'role' => 'customer'], 'REGISTER_CUSTOMER', 'users', $uid, null, ['role' => 'customer']);
            $pdo->commit();
        } catch (Throwable $txErr) {
            $pdo->rollBack();
            throw $txErr;
        }

        session_regenerate_id(true);
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        $authUser = [
            'id' => $uid,
            'email' => $email,
            'role' => 'customer',
            'role_name' => 'Customer / Client',
            'full_name' => $fullName,
            'phone' => $wa,
            'organization' => mb_substr(trim((string)($body['organization'] ?? 'Individu')), 0, 120),
        ];
        $_SESSION['auth_user'] = $authUser;
        $_SESSION['last_activity_at'] = time();

        json_ok([
            'authenticated' => true,
            'user' => $authUser,
            'csrf_token' => csrf_token(),
        ], [], 201);
    }

    if ($method === 'POST' && $route === '/auth/logout') {
        $user = current_auth_user();
        if ($user !== null) {
            verify_csrf_header();
            write_audit_log($pdo, $user, 'LOGOUT', 'users', $user['id'], null, ['role' => $user['role']]);
        }
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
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
        session_destroy();
        json_ok(['authenticated' => false]);
    }

    if ($method === 'POST' && $route === '/auth/change-password') {
        ops_handle_change_password($pdo);
    }

    if ($method === 'GET' && $route === '/auth/my-bookings') {
        ops_handle_my_bookings($pdo);
    }

    if ($method === 'GET' && $route === '/portfolio') {
        ops_handle_public_portfolio($pdo);
    }

    if ($method === 'GET' && $route === '/categories') {
        $stmt = $pdo->query('SELECT id, slug, code, name, sort_order FROM equipment_categories WHERE is_active = 1 ORDER BY sort_order ASC');
        json_ok($stmt->fetchAll());
    }

    if ($method === 'GET' && $route === '/products') {
        $category = trim((string)($_GET['category'] ?? ''));
        $query = trim((string)($_GET['q'] ?? ''));
        $sql = "SELECT e.*, c.slug AS category_slug, c.code AS category_code, c.name AS category_label
                FROM equipment e
                INNER JOIN equipment_categories c ON c.id = e.category_id
                WHERE e.publish_status = 'Published' AND e.deleted_at IS NULL";
        $params = [];
        if ($category !== '' && $category !== 'all') {
            $sql .= ' AND c.slug = :cat';
            $params[':cat'] = $category;
        }
        if ($query !== '') {
            $sql .= ' AND (e.name LIKE :q OR e.sku LIKE :q OR e.brand LIKE :q OR e.description LIKE :q)';
            $params[':q'] = '%' . $query . '%';
        }
        $sql .= ' ORDER BY c.sort_order ASC, e.name ASC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = array_map(static function (array $r): array {
            return [
                'id' => $r['id'],
                'slug' => $r['slug'],
                'sku' => $r['sku'],
                'category' => $r['category_slug'],
                'categoryCode' => $r['category_code'],
                'categoryLabel' => $r['category_label'],
                'name' => $r['name'],
                'brand' => $r['brand'],
                'model' => $r['model'],
                'shortDesc' => $r['description'],
                'specs' => decode_json_col($r['specs_json']),
                'inclusions' => decode_json_col($r['inclusions_json']),
                'idealFor' => decode_json_col($r['ideal_for_json']),
                'images' => decode_json_col($r['image_urls_json']),
                'unitPrice' => (float)$r['unit_price'],
                'priceUnit' => $r['price_unit'],
                'showPrice' => (bool)$r['show_price'],
                'totalUnits' => (int)$r['total_units'],
                'dataOrigin' => $r['data_origin'],
            ];
        }, $stmt->fetchAll());
        json_ok($rows, ['total' => count($rows)]);
    }

    if ($method === 'GET' && preg_match('#^/products/([A-Za-z0-9_-]+)$#', $route, $m)) {
        $key = $m[1];
        $stmt = $pdo->prepare(
            "SELECT e.*, c.slug AS category_slug, c.code AS category_code, c.name AS category_label
             FROM equipment e
             INNER JOIN equipment_categories c ON c.id = e.category_id
             WHERE e.publish_status = 'Published' AND e.deleted_at IS NULL
               AND (e.id = :k1 OR e.slug = :k2 OR e.sku = :k3)
             LIMIT 1"
        );
        $stmt->execute([':k1' => $key, ':k2' => $key, ':k3' => $key]);
        $r = $stmt->fetch();
        if (!$r) {
            json_err('EQUIPMENT_NOT_FOUND', 'Peralatan tidak ditemukan pada katalog publik.', 404);
        }
        json_ok([
            'id' => $r['id'],
            'slug' => $r['slug'],
            'sku' => $r['sku'],
            'category' => $r['category_slug'],
            'categoryCode' => $r['category_code'],
            'categoryLabel' => $r['category_label'],
            'name' => $r['name'],
            'brand' => $r['brand'],
            'model' => $r['model'],
            'shortDesc' => $r['description'],
            'specs' => decode_json_col($r['specs_json']),
            'inclusions' => decode_json_col($r['inclusions_json']),
            'idealFor' => decode_json_col($r['ideal_for_json']),
            'images' => decode_json_col($r['image_urls_json']),
            'unitPrice' => (float)$r['unit_price'],
            'priceUnit' => $r['price_unit'],
            'showPrice' => (bool)$r['show_price'],
            'totalUnits' => (int)$r['total_units'],
        ]);
    }

    // Deterministic availability formula (BR-005)
    if ($method === 'GET' && $route === '/inventory/availability') {
        $equipKey = trim((string)($_GET['equipment_id'] ?? $_GET['sku'] ?? ''));
        $startDate = trim((string)($_GET['start_date'] ?? ''));
        $endDate = trim((string)($_GET['end_date'] ?? $startDate));
        if ($equipKey === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate) || $endDate < $startDate) {
            json_err('INVALID_DATE_RANGE', 'Parameter equipment_id/sku, start_date, dan end_date (YYYY-MM-DD) wajib valid.', 400);
        }
        $eqStmt = $pdo->prepare('SELECT id, sku, name, total_units, maintenance_units, damaged_units, buffer_units FROM equipment WHERE (id = :k1 OR slug = :k2 OR sku = :k3) AND deleted_at IS NULL LIMIT 1');
        $eqStmt->execute([':k1' => $equipKey, ':k2' => $equipKey, ':k3' => $equipKey]);
        $eq = $eqStmt->fetch();
        if (!$eq) {
            json_err('EQUIPMENT_NOT_FOUND', 'Unit peralatan tidak ditemukan.', 404);
        }
        $allocStmt = $pdo->prepare(
            "SELECT COALESCE(SUM(allocated_qty), 0)
             FROM equipment_availability
             WHERE equipment_id = :eid
               AND allocation_status IN ('Locked', 'Dispatched')
               AND NOT (end_date < :s OR start_date > :e)"
        );
        $allocStmt->execute([':eid' => $eq['id'], ':s' => $startDate, ':e' => $endDate]);
        $booked = (int)$allocStmt->fetchColumn();
        $available = max(
            0,
            (int)$eq['total_units'] - (int)$eq['maintenance_units'] - (int)$eq['damaged_units'] - (int)$eq['buffer_units'] - $booked
        );
        json_ok([
            'equipment_id' => $eq['id'],
            'sku' => $eq['sku'],
            'name' => $eq['name'],
            'date_range' => ['start_date' => $startDate, 'end_date' => $endDate],
            'total_units' => (int)$eq['total_units'],
            'maintenance_units' => (int)$eq['maintenance_units'],
            'damaged_units' => (int)$eq['damaged_units'],
            'buffer_units' => (int)$eq['buffer_units'],
            'confirmed_booked_units' => $booked,
            'available_units' => $available,
            'verified_at' => date(DATE_ATOM),
        ]);
    }

    if ($method === 'GET' && $route === '/bookings/track') {
        enforce_rate_limit($pdo, 'bookings_track', 20, 600);
        $code = strtoupper(trim((string)($_GET['code'] ?? '')));
        $waInput = preg_replace('/\D+/', '', (string)($_GET['wa'] ?? '')) ?: '';
        if ($code === '' || strlen($waInput) < 4) {
            json_err('INVALID_TRACK_PARAMS', 'Masukkan kode booking (contoh: BK-202612-001) dan minimal 4 digit terakhir nomor WhatsApp.', 422);
        }
        $stmt = $pdo->prepare(
            "SELECT b.id, b.booking_code, b.event_type, b.event_name, b.start_date, b.end_date,
                    b.event_time, b.venue_address, b.venue_type, b.estimated_guests, b.status, b.source, b.created_at,
                    c.full_name AS customer_name, c.organization_name, c.whatsapp_number
             FROM bookings b
             INNER JOIN customers c ON c.id = b.customer_id
             WHERE b.booking_code = :code AND b.deleted_at IS NULL
             LIMIT 1"
        );
        $stmt->execute([':code' => $code]);
        $row = $stmt->fetch();
        if (!$row) {
            json_err('BOOKING_NOT_FOUND', 'Kode booking atau nomor WhatsApp tidak cocok dengan data kami.', 404);
        }
        $storedDigits = preg_replace('/\D+/', '', (string)$row['whatsapp_number']) ?: '';
        $checkLen = min(strlen($waInput), strlen($storedDigits));
        $matched = $checkLen >= 4 && hash_equals(substr($storedDigits, -$checkLen), substr($waInput, -$checkLen));
        if (!$matched) {
            json_err('BOOKING_NOT_FOUND', 'Kode booking atau nomor WhatsApp tidak cocok dengan data kami.', 404);
        }
        $itemsStmt = $pdo->prepare(
            "SELECT bi.equipment_id, bi.custom_item_name, bi.requested_qty, bi.duration_units,
                    e.sku, e.name AS equipment_name, e.unit_price
             FROM booking_items bi
             LEFT JOIN equipment e ON e.id = bi.equipment_id
             WHERE bi.booking_id = :bid"
        );
        $itemsStmt->execute([':bid' => $row['id']]);
        $items = array_map(static function (array $it): array {
            return [
                'equipment_id' => $it['equipment_id'],
                'sku' => $it['sku'] ?? 'CUSTOM',
                'name' => $it['equipment_name'] ?? $it['custom_item_name'] ?? 'Perlengkapan Event',
                'qty' => (int)$it['requested_qty'],
                'duration' => (int)$it['duration_units'],
                'unit_price' => isset($it['unit_price']) ? (float)$it['unit_price'] : 0.0,
            ];
        }, $itemsStmt->fetchAll());

        $nameParts = preg_split('/\s+/', trim((string)$row['customer_name'])) ?: [];
        $maskedName = implode(' ', array_map(static function (string $part): string {
            if (strlen($part) <= 2) return $part;
            return substr($part, 0, 2) . str_repeat('*', max(2, strlen($part) - 2));
        }, $nameParts));

        json_ok([
            'booking_code' => $row['booking_code'],
            'customer_name_masked' => $maskedName,
            'organization_name' => $row['organization_name'],
            'event_type' => $row['event_type'],
            'event_name' => $row['event_name'],
            'start_date' => $row['start_date'],
            'end_date' => $row['end_date'],
            'venue_address' => $row['venue_address'],
            'venue_type' => $row['venue_type'],
            'estimated_guests' => (int)$row['estimated_guests'],
            'status' => $row['status'],
            'source' => $row['source'],
            'created_at' => $row['created_at'],
            'items' => $items,
        ]);
    }

    if ($method === 'GET' && $route === '/bookings') {
        ops_handle_list_bookings($pdo);
    }

    if ($method === 'POST' && $route === '/bookings') {
        enforce_rate_limit($pdo, 'bookings_create', 10, 900);
        $body = read_json_body(65536);
        $custName = mb_substr(trim((string)($body['customer_name'] ?? '')), 0, 120);
        $wa = mb_substr(trim((string)($body['whatsapp'] ?? '')), 0, 32);
        $waDigits = preg_replace('/\D+/', '', $wa) ?: '';
        $eventType = mb_substr(trim((string)($body['event_type'] ?? 'Acara Umum')), 0, 80);
        $eventName = mb_substr(trim((string)($body['event_name'] ?? $eventType)), 0, 140);
        $startDate = trim((string)($body['start_date'] ?? ''));
        $endDate = trim((string)($body['end_date'] ?? $startDate));
        $venue = mb_substr(trim((string)($body['venue_address'] ?? '')), 0, 255);

        $missing = [];
        if ($custName === '') $missing[] = 'customer_name';
        if ($wa === '') $missing[] = 'whatsapp';
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate)) $missing[] = 'start_date';
        if ($venue === '') $missing[] = 'venue_address';
        if ($missing !== []) {
            json_err('VALIDATION_ERROR', 'Field wajib belum lengkap.', 422, $missing);
        }
        if (strlen($waDigits) < 9 || strlen($waDigits) > 15) {
            json_err('INVALID_WHATSAPP', 'Format nomor WhatsApp harus 9 sampai 15 digit angka.', 422, ['whatsapp']);
        }
        if ($startDate < date('Y-m-d')) {
            json_err('PAST_DATE_NOT_ALLOWED', 'Tanggal mulai acara tidak boleh di masa lalu (BR-007).', 422);
        }
        $safeEndDate = preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate) && $endDate >= $startDate ? $endDate : $startDate;
        $authUser = current_auth_user();

        $pdo->beginTransaction();
        try {
            $custId = null;
            if ($authUser !== null && $authUser['role'] === 'customer') {
                $existingCust = $pdo->prepare('SELECT id FROM customers WHERE user_id = :uid AND deleted_at IS NULL LIMIT 1');
                $existingCust->execute([':uid' => $authUser['id']]);
                $foundCust = $existingCust->fetchColumn();
                if ($foundCust !== false) {
                    $custId = (string)$foundCust;
                    $pdo->prepare('UPDATE customers SET full_name = :n, organization_name = :o, whatsapp_number = :w WHERE id = :id')
                        ->execute([
                            ':n' => $custName,
                            ':o' => mb_substr(trim((string)($body['organization'] ?? 'Individu')), 0, 120),
                            ':w' => $wa,
                            ':id' => $custId,
                        ]);
                }
            }
            if ($custId === null) {
                $custId = uuidv4();
                $pdo->prepare('INSERT INTO customers (id, user_id, full_name, organization_name, whatsapp_number, email) VALUES (:id, :uid, :n, :o, :w, :e)')
                    ->execute([
                        ':id' => $custId,
                        ':uid' => ($authUser !== null && $authUser['role'] === 'customer') ? $authUser['id'] : null,
                        ':n' => $custName,
                        ':o' => mb_substr(trim((string)($body['organization'] ?? 'Individu')), 0, 120),
                        ':w' => $wa,
                        ':e' => mb_substr(trim((string)($body['email'] ?? (($authUser !== null && $authUser['role'] === 'customer') ? $authUser['email'] : ''))), 0, 120) ?: null,
                    ]);
            }

            $monthPrefix = sprintf('BK-%s-', date('Ym'));
            $maxSeqStmt = $pdo->prepare("SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(booking_code, '-', -1) AS UNSIGNED)), 0) FROM bookings WHERE booking_code LIKE :pfx");
            $maxSeqStmt->execute([':pfx' => $monthPrefix . '%']);
            $seq = (int)$maxSeqStmt->fetchColumn() + 1;
            $code = sprintf('%s%03d', $monthPrefix, $seq);
            $checkCode = $pdo->prepare('SELECT 1 FROM bookings WHERE booking_code = :code LIMIT 1');
            $checkCode->execute([':code' => $code]);
            if ($checkCode->fetchColumn() !== false) {
                $code = sprintf('%s%03d%02d', $monthPrefix, $seq, random_int(10, 99));
            }
            $bkId = uuidv4();
            $pdo->prepare(
                'INSERT INTO bookings (id, booking_code, customer_id, event_type, event_name, start_date, end_date, event_time, venue_address, venue_type, estimated_guests, available_power_watt, notes, status, source)
                 VALUES (:id, :code, :cid, :et, :en, :sd, :ed, :tm, :va, :vt, :g, :pw, :nt, :st, :src)'
            )->execute([
                ':id' => $bkId,
                ':code' => $code,
                ':cid' => $custId,
                ':et' => $eventType,
                ':en' => $eventName,
                ':sd' => $startDate,
                ':ed' => $safeEndDate,
                ':tm' => mb_substr(trim((string)($body['event_time'] ?? '')), 0, 40),
                ':va' => $venue,
                ':vt' => in_array((string)($body['venue_type'] ?? ''), ['Outdoor', 'Indoor'], true) ? (string)$body['venue_type'] : 'Outdoor',
                ':g' => min(100000, max(0, (int)($body['guests'] ?? 0))),
                ':pw' => min(1000000, max(0, (int)($body['power_watt'] ?? 0))),
                ':nt' => mb_substr(trim((string)($body['notes'] ?? '')), 0, 1000),
                ':st' => 'Submitted',
                ':src' => mb_substr(trim((string)($body['source'] ?? 'WebForm')), 0, 40),
            ]);

            $items = is_array($body['items'] ?? null) ? array_slice($body['items'], 0, 30) : [];
            $eqLookup = $pdo->prepare('SELECT id FROM equipment WHERE id = :k1 OR slug = :k2 OR sku = :k3 LIMIT 1');
            $itemIns = $pdo->prepare('INSERT INTO booking_items (id, booking_id, equipment_id, custom_item_name, requested_qty, duration_units) VALUES (:id, :bid, :eid, :cname, :qty, :dur)');
            $insertedItems = 0;
            foreach ($items as $it) {
                if (!is_array($it)) continue;
                $eqKey = trim((string)($it['equipment_id'] ?? $it['sku'] ?? ''));
                $eqId = null;
                if ($eqKey !== '') {
                    $eqLookup->execute([':k1' => $eqKey, ':k2' => $eqKey, ':k3' => $eqKey]);
                    $found = $eqLookup->fetchColumn();
                    if ($found !== false) $eqId = (string)$found;
                }
                $itemIns->execute([
                    ':id' => uuidv4(),
                    ':bid' => $bkId,
                    ':eid' => $eqId,
                    ':cname' => $eqId === null ? mb_substr(trim((string)($it['name'] ?? $eqKey)), 0, 140) : null,
                    ':qty' => min(50, max(1, (int)($it['qty'] ?? 1))),
                    ':dur' => min(30, max(1, (int)($it['duration'] ?? 1))),
                ]);
                $insertedItems++;
            }

            write_audit_log(
                $pdo,
                $authUser,
                'CREATE_BOOKING',
                'bookings',
                $code,
                null,
                ['status' => 'Submitted', 'start_date' => $startDate, 'items' => $insertedItems]
            );

            $pdo->commit();
            json_ok([
                'id' => $bkId,
                'booking_code' => $code,
                'status' => 'Submitted',
                'start_date' => $startDate,
                'end_date' => $safeEndDate,
                'item_count' => $insertedItems,
            ], [], 201);
        } catch (Throwable $txErr) {
            $pdo->rollBack();
            throw $txErr;
        }
    }

    if ($method === 'GET' && $route === '/internal/workspace') {
        ops_handle_internal_workspace($pdo);
    }

    if ($method === 'POST' && $route === '/quotations') {
        ops_handle_create_quotation($pdo);
    }

    if ($method === 'POST' && preg_match('#^/quotations/([A-Za-z0-9_-]+)/approve$#', $route, $m)) {
        ops_handle_approve_quotation($pdo, $m[1]);
    }

    if ($method === 'POST' && $route === '/rental-orders') {
        ops_handle_create_rental_order($pdo);
    }

    if ($method === 'PATCH' && preg_match('#^/rental-orders/([A-Za-z0-9_-]+)/prep$#', $route, $m)) {
        ops_handle_update_prep($pdo, $m[1]);
    }

    if ($method === 'POST' && preg_match('#^/rental-orders/([A-Za-z0-9_-]+)/dispatch$#', $route, $m)) {
        ops_handle_dispatch_order($pdo, $m[1]);
    }

    if ($method === 'POST' && preg_match('#^/rental-orders/([A-Za-z0-9_-]+)/return$#', $route, $m)) {
        ops_handle_return_order($pdo, $m[1]);
    }

    if ($method === 'POST' && preg_match('#^/rental-orders/([A-Za-z0-9_-]+)/schedule$#', $route, $m)) {
        ops_handle_save_order_schedule($pdo, $m[1]);
    }

    if ($method === 'POST' && preg_match('#^/maintenance/([A-Za-z0-9_-]+)/resolve$#', $route, $m)) {
        ops_handle_resolve_maintenance($pdo, $m[1]);
    }

    if ($method === 'POST' && $route === '/admin/bookings') {
        ops_handle_admin_create_booking($pdo);
    }

    if ($method === 'PATCH' && preg_match('#^/admin/bookings/([A-Za-z0-9_-]+)$#', $route, $m)) {
        ops_handle_admin_update_booking($pdo, $m[1]);
    }

    if ($method === 'POST' && preg_match('#^/admin/bookings/([A-Za-z0-9_-]+)/cancel$#', $route, $m)) {
        ops_handle_admin_cancel_booking($pdo, $m[1]);
    }

    if ($method === 'POST' && $route === '/invoices') {
        ops_handle_create_invoice($pdo);
    }

    if ($method === 'POST' && $route === '/payments/proof') {
        ops_handle_upload_payment_proof($pdo);
    }

    if ($method === 'GET' && preg_match('#^/payments/([A-Za-z0-9_-]+)/proof$#', $route, $m)) {
        ops_handle_serve_payment_proof($pdo, $m[1]);
    }

    if ($method === 'POST' && preg_match('#^/payments/([A-Za-z0-9_-]+)/reject$#', $route, $m)) {
        ops_handle_reject_payment($pdo, $m[1]);
    }

    if ($method === 'POST' && $route === '/payments') {
        ops_handle_verify_payment($pdo);
    }

    if ($method === 'GET' && $route === '/admin/equipment') {
        ops_handle_admin_equipment_list($pdo);
    }

    if ($method === 'POST' && $route === '/admin/equipment') {
        ops_handle_admin_equipment_create($pdo);
    }

    if ($method === 'POST' && preg_match('#^/admin/equipment/([A-Za-z0-9_-]+)/photo$#', $route, $m)) {
        ops_handle_admin_equipment_photo($pdo, $m[1]);
    }

    if ($method === 'PATCH' && preg_match('#^/admin/equipment/([A-Za-z0-9_-]+)$#', $route, $m)) {
        ops_handle_admin_equipment_patch($pdo, $m[1]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/equipment/([A-Za-z0-9_-]+)$#', $route, $m)) {
        ops_handle_admin_equipment_delete($pdo, $m[1]);
    }

    if ($method === 'POST' && $route === '/admin/portfolio') {
        ops_handle_admin_create_portfolio($pdo);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/portfolio/([A-Za-z0-9_-]+)$#', $route, $m)) {
        ops_handle_admin_delete_portfolio($pdo, $m[1]);
    }

    if ($method === 'GET' && $route === '/owner/users') {
        ops_handle_owner_users_list($pdo);
    }

    if ($method === 'POST' && $route === '/owner/users') {
        ops_handle_owner_create_user($pdo);
    }

    if ($method === 'POST' && preg_match('#^/owner/users/([A-Za-z0-9_-]+)/reset-password$#', $route, $m)) {
        ops_handle_owner_reset_password($pdo, $m[1]);
    }

    if ($method === 'PATCH' && preg_match('#^/owner/users/([A-Za-z0-9_-]+)$#', $route, $m)) {
        ops_handle_owner_user_patch($pdo, $m[1]);
    }

    if ($method === 'GET' && $route === '/owner/audit-logs') {
        ops_handle_owner_audit_logs($pdo);
    }

    if ($method === 'POST' && $route === '/ai/chat') {
        enforce_rate_limit($pdo, 'ai_chat', 20, 600);
        handle_ai_chat_request($pdo);
    }

    if ($method === 'POST' && $route === '/ai/stream') {
        enforce_rate_limit($pdo, 'ai_chat', 20, 600);
        handle_ai_stream_request($pdo);
    }

    if ($method === 'POST' && $route === '/ai/reset') {
        handle_ai_reset_request();
    }

    json_err('ROUTE_NOT_FOUND', "Endpoint {$method} /api/v1{$route} tidak ditemukan.", 404);
} catch (Throwable $e) {
    $isProd = strtolower(env_val('APP_ENV', 'local')) === 'production';
    $msg = (!$isProd && env_val('APP_DEBUG', 'false') === 'true') ? $e->getMessage() : 'Terjadi kesalahan internal server.';
    json_err('INTERNAL_SERVER_ERROR', $msg, 500);
}
