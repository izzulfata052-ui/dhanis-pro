<?php
declare(strict_types=1);

/**
 * Server-side Dhanis AI Agent service powered by Google Gemini Interactions API (v1).
 * Features:
 * - Strict grounding in MariaDB catalog, deterministic inventory availability (BR-005),
 *   and verified profile/FAQ from soundsystemjogja.id.
 * - Structured JSON response_format validation so SKU & prices always match MariaDB.
 * - Multi-turn conversation state via Interactions API previous_interaction_id stored in PHP $_SESSION.
 * - Transparent failover across configured Gemini models + deterministic MariaDB fallback if offline.
 */

function ai_company_context(): array {
    return [
        'name' => 'Dhanis Production (Dhanis Pro)',
        'website' => 'https://www.soundsystemjogja.id/',
        'address' => 'Jl. Diponegoro No.12, Babadan, Bantul, Kec. Bantul, Kabupaten Bantul, DIY 55711',
        'whatsapp' => '+62 856-4276-0440',
        'email' => 'dhanispro@gmail.com',
        'service_area' => 'Seluruh DIY (Kota Yogyakarta, Sleman, Bantul, Kulon Progo, Gunungkidul) dan Jawa Tengah sekitar (Klaten, Magelang, Purworejo, Solo)',
        'hours' => 'Layanan konsultasi & pemesanan 24 jam setiap hari',
        'dp_policy' => 'DP 30% - 50% diperlukan saat konfirmasi pesanan; pelunasan maksimal H-0 sebelum acara dimulai. Harga final dan kepastian ketersediaan unit hanya sah melalui Quotation resmi dari Admin.',
    ];
}

function ai_normalize_model(string $raw): string {
    $m = strtolower(trim($raw));
    if ($m === '') {
        return 'gemini-3.5-flash-lite';
    }
    $legacyMap = [
        'gemini-2.5-flash' => 'gemini-3.5-flash-lite',
        'gemini-2.5-flash-lite' => 'gemini-3.5-flash-lite',
        'gemini-2.5-pro' => 'gemini-4-hydrogen',
        'gemini-2.0-flash' => 'gemini-3.5-flash-lite',
        'gemini-2.0-flash-lite' => 'gemini-3.5-flash-lite',
        'gemini-1.5-pro' => 'gemini-4-hydrogen',
        'gemini-1.5-flash' => 'gemini-3.5-flash-lite',
        'gemini-4-argon' => 'gemini-4-carbon',
        'gemini-3.1-pro-preview' => 'gemini-4-hydrogen',
    ];
    return $legacyMap[$m] ?? $m;
}

function ai_model_candidates(): array {
    $primary = ai_normalize_model(env_val('GEMINI_MODEL', env_val('AI_MODEL', 'gemini-3.5-flash-lite')));
    $fallback = ai_normalize_model(env_val('AI_FALLBACK_MODEL', 'gemini-4-hydrogen'));
    return array_values(array_unique(array_filter([$primary, $fallback, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'])));
}

function ai_resolve_ca_bundle(): ?string {
    $candidates = [
        env_val('AI_CA_BUNDLE', ''),
        getenv('CURL_CA_BUNDLE') ?: '',
        getenv('SSL_CERT_FILE') ?: '',
        ini_get('curl.cainfo') ?: '',
        ini_get('openssl.cafile') ?: '',
    ];
    foreach ($candidates as $path) {
        if (is_string($path) && $path !== '' && is_file($path)) {
            return $path;
        }
    }
    return null;
}

function ai_clean_text(string $text): string {
    return trim(str_replace("\u{2014}", '-', $text));
}

function ai_fetch_published_catalog(PDO $pdo): array {
    $stmt = $pdo->query(
        "SELECT e.id, e.slug, e.sku, e.name, e.brand, e.model, e.description,
                e.unit_price, e.price_unit, e.show_price,
                e.total_units, e.maintenance_units, e.damaged_units, e.buffer_units,
                c.slug AS category_slug, c.name AS category_label
         FROM equipment e
         INNER JOIN equipment_categories c ON c.id = e.category_id
         WHERE e.publish_status = 'Published' AND e.deleted_at IS NULL
         ORDER BY c.sort_order ASC, e.name ASC"
    );
    return $stmt->fetchAll();
}

function ai_available_units_on_date(PDO $pdo, array $eq, string $date): int {
    $stmt = $pdo->prepare(
        "SELECT COALESCE(SUM(allocated_qty), 0)
         FROM equipment_availability
         WHERE equipment_id = :eid
           AND allocation_status IN ('Locked', 'Dispatched')
           AND NOT (end_date < :s OR start_date > :e)"
    );
    $stmt->execute([':eid' => $eq['id'], ':s' => $date, ':e' => $date]);
    $booked = (int)$stmt->fetchColumn();
    return max(
        0,
        (int)$eq['total_units'] - (int)$eq['maintenance_units'] - (int)$eq['damaged_units'] - (int)$eq['buffer_units'] - $booked
    );
}

function ai_detect_date_in_message(string $text): ?string {
    if (preg_match('/\b(20\d{2}-\d{2}-\d{2})\b/', $text, $m)) {
        return $m[1];
    }
    return null;
}

function ai_select_grounded_recommendations(string $text, array $catalog): array {
    $q = strtolower($text);
    $bySlug = [];
    foreach ($catalog as $row) {
        $bySlug[$row['slug']] = $row;
    }

    $wantLarge = (bool)preg_match('/konser|festival|pensi|lapangan|akbar|stadion|1000|1\.000|1500|2000|2\.500|3000|5000|line\s*array/', $q);
    $wantWedding = (bool)preg_match('/wedding|nikah|resepsi|pelaminan|lamaran/', $q);
    $wantSeminar = (bool)preg_match('/seminar|korporasi|corporate|rapat|wisuda|gathering|ballroom|indoor/', $q);
    $wantLighting = (bool)preg_match('/light|cahaya|lampu|beam|par\s*led|panggung|wedding|konser|pensi/', $q);
    $wantLed = (bool)preg_match('/led|videotron|screen|layar|backdrop/', $q);
    $wantGenset = (bool)preg_match('/genset|listrik|daya|outdoor|lapangan|2200|watt|kva/', $q);
    $wantBand = (bool)preg_match('/band|musik|drum|gitar|bass|keyboard|ampli|backline|konser|pensi/', $q);
    $wantRigging = (bool)preg_match('/rigging|truss|panggung|stage|konser|festival|pensi/', $q);
    $wantSound = (bool)preg_match('/sound|audio|speaker|mic|mikrofon|mixer|acara|event|sewa|paket|rekomendasi/', $q) || $wantLarge || $wantWedding || $wantSeminar;

    $picked = [];
    $add = static function (string $slug, int $qty = 1, string $reason = '') use (&$picked, $bySlug): void {
        if (!isset($bySlug[$slug]) || isset($picked[$slug])) {
            return;
        }
        $eq = $bySlug[$slug];
        $picked[$slug] = [
            'id' => $eq['slug'],
            'sku' => $eq['sku'],
            'name' => $eq['name'],
            'unitPrice' => (float)$eq['unit_price'],
            'priceUnit' => $eq['price_unit'],
            'qty' => $qty,
            'duration' => 1,
            'reason' => $reason !== '' ? $reason : 'Dipilih dari katalog resmi Dhanis Production sesuai kebutuhan acara Anda.',
        ];
    };

    if ($wantLarge) {
        $add('line-array-system', 1, 'Cakupan daya besar 20.000W-40.000W untuk area terbuka dan audiens ramai.');
        $add('digital-mixer-console', 1, 'Kontrol 32 jalur mikrofon dan instrumen terpisah untuk FOH konser atau festival.');
        $add('wireless-microphone-kit', 2, 'Mikrofon UHF anti-interferensi untuk MC dan penampil utama.');
    } elseif ($wantSound) {
        $add('point-source-sound', 1, 'Paket ringkas high-SPL untuk cakupan 300-1.500 audiens.');
        if ($wantWedding || $wantSeminar) {
            $add('digital-mixer-console', 1, 'Penyetelan audio terpisah untuk MC, pembicara, dan musik.');
        }
        $add('wireless-microphone-kit', 2, 'Mikrofon nirkabel jernih untuk pembicara atau MC.');
    }

    if ($wantLighting) $add('stage-lighting-rig', 1, 'Pencahayaan panggung moving beam & Par LED RGBW.');
    if ($wantLed) $add('led-screen-videotron', $wantLarge ? 18 : 12, 'Layar visual P3.91 high refresh rate tahan sorot kamera.');
    if ($wantGenset) $add('silent-genset-power', 1, 'Suplai daya mandiri rendah kebisingan (<65 dB) agar pasokan listrik panggung tidak drop.');
    if ($wantBand) $add('drum-backline-gear', 1, 'Set instrumen standar riders panggung (Sonor/Marshall/Roland).');
    if ($wantRigging) $add('stage-rigging-truss', 1, 'Struktur panggung moduler & box truss aluminium untuk gantung speaker/lampu.');

    if ($picked === [] && isset($bySlug['point-source-sound'])) {
        $add('point-source-sound', 1, 'Paket audio ringkas untuk berbagai skala acara.');
        $add('wireless-microphone-kit', 2, 'Mikrofon wireless untuk kebutuhan MC dan pembawa acara.');
    }

    return array_values($picked);
}

function ai_map_gemini_recommendations(array $rawItems, array $catalog): array {
    $byKey = [];
    foreach ($catalog as $row) {
        $byKey[strtoupper($row['sku'])] = $row;
        $byKey[strtolower($row['slug'])] = $row;
    }
    $out = [];
    $seen = [];
    foreach ($rawItems as $item) {
        if (!is_array($item)) {
            continue;
        }
        $skuKey = strtoupper(trim((string)($item['sku'] ?? '')));
        $matched = $byKey[$skuKey] ?? $byKey[strtolower($skuKey)] ?? null;
        if (!$matched || isset($seen[$matched['slug']])) {
            continue;
        }
        $seen[$matched['slug']] = true;
        $qty = min(50, max(1, (int)($item['qty'] ?? 1)));
        $reason = ai_clean_text((string)($item['reason'] ?? ''));
        $out[] = [
            'id' => $matched['slug'],
            'sku' => $matched['sku'],
            'name' => $matched['name'],
            'unitPrice' => (float)$matched['unit_price'],
            'priceUnit' => $matched['price_unit'],
            'qty' => $qty,
            'duration' => 1,
            'reason' => $reason !== '' ? $reason : 'Sesuai dengan kebutuhan kapasitas dan lokasi acara Anda.',
        ];
    }
    return $out;
}

function ai_post_interaction(string $apiKey, array $payload, int $timeoutMs): array {
    $ch = curl_init('https://generativelanguage.googleapis.com/v1/interactions');
    $opts = [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'x-goog-api-key: ' . $apiKey,
            'Api-Revision: 2026-05-20',
        ],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        CURLOPT_TIMEOUT_MS => $timeoutMs,
        CURLOPT_CONNECTTIMEOUT_MS => min(5000, $timeoutMs),
        CURLOPT_SSL_VERIFYPEER => true,
    ];
    $caFile = ai_resolve_ca_bundle();
    if ($caFile !== null) {
        $opts[CURLOPT_CAINFO] = $caFile;
    } elseif (defined('CURLSSLOPT_NATIVE_CA')) {
        $opts[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
    }

    curl_setopt_array($ch, $opts);
    $raw = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr = curl_error($ch);
    curl_close($ch);

    return [
        'http_code' => $httpCode,
        'curl_error' => $curlErr,
        'raw' => is_string($raw) ? $raw : '',
        'decoded' => is_string($raw) ? json_decode($raw, true) : null,
    ];
}

function ai_call_gemini_interaction(
    string $systemPrompt,
    string $userPrompt,
    ?array $responseFormat = null,
    ?string $previousInteractionId = null
): array {
    $apiKey = env_val('GEMINI_API_KEY', env_val('AI_API_KEY', ''));
    $models = ai_model_candidates();
    $primaryModel = $models[0] ?? 'gemini-3.5-flash-lite';

    if ($apiKey === '' || str_contains(strtolower($apiKey), 'your_') || str_contains(strtolower($apiKey), 'placeholder')) {
        return ['ok' => false, 'configured' => false, 'model' => $primaryModel, 'text' => null, 'interaction_id' => null, 'tokens' => 0];
    }
    if (!function_exists('curl_init')) {
        return ['ok' => false, 'configured' => true, 'model' => $primaryModel, 'text' => null, 'interaction_id' => null, 'tokens' => 0];
    }

    $timeoutMs = max(5000, min(30000, (int)env_val('AI_REQUEST_TIMEOUT_MS', '15000')));

    foreach ($models as $model) {
        $payload = [
            'model' => $model,
            'system_instruction' => $systemPrompt,
            'input' => $userPrompt,
            'generation_config' => [
                'thinking_level' => 'low',
            ],
        ];
        if ($previousInteractionId !== null && $previousInteractionId !== '') {
            $payload['previous_interaction_id'] = $previousInteractionId;
        }
        if ($responseFormat !== null) {
            $payload['response_format'] = $responseFormat;
        }

        $res = ai_post_interaction($apiKey, $payload, $timeoutMs);

        // Retry once without previous_interaction_id if session state expired upstream
        if ($res['http_code'] >= 400 && $res['http_code'] < 500 && isset($payload['previous_interaction_id'])) {
            unset($payload['previous_interaction_id']);
            $res = ai_post_interaction($apiKey, $payload, $timeoutMs);
        }

        if ($res['http_code'] >= 200 && $res['http_code'] < 300 && is_array($res['decoded'])) {
            $steps = $res['decoded']['steps'] ?? [];
            $chunks = [];
            foreach ($steps as $st) {
                if (($st['type'] ?? '') === 'model_output') {
                    foreach (($st['content'] ?? []) as $pt) {
                        if (isset($pt['text']) && is_string($pt['text'])) {
                            $chunks[] = $pt['text'];
                        }
                    }
                }
            }
            $text = trim(implode("\n", $chunks));
            if ($text !== '') {
                return [
                    'ok' => true,
                    'configured' => true,
                    'model' => (string)($res['decoded']['model'] ?? $model),
                    'text' => $text,
                    'interaction_id' => (string)($res['decoded']['id'] ?? ''),
                    'tokens' => (int)($res['decoded']['usage']['total_tokens'] ?? 0),
                ];
            }
        }

        // Continue to next candidate model on transient overload or unsupported model error
        if (!in_array($res['http_code'], [404, 429, 500, 502, 503, 504], true)) {
            break;
        }
    }

    return ['ok' => false, 'configured' => true, 'model' => $primaryModel, 'text' => null, 'interaction_id' => null, 'tokens' => 0];
}

function ai_format_rupiah(float $amount): string {
    return 'Rp ' . number_format($amount, 0, ',', '.');
}

function ai_log_conversation(PDO $pdo, array $record): void {
    try {
        $stmt = $pdo->prepare(
            'INSERT INTO ai_conversation_logs
             (id, session_id, user_id, actor_role, channel, user_message_sanitized, assistant_response, retrieved_sources_json, tool_calls_json, latency_ms, escalated_to_staff)
             VALUES (:id, :sid, :uid, :role, :ch, :umsg, :aresp, :src, :tools, :lat, :esc)'
        );
        $stmt->execute([
            ':id' => uuidv4(),
            ':sid' => substr(session_id() ?: bin2hex(random_bytes(8)), 0, 64),
            ':uid' => $record['user_id'] ?? null,
            ':role' => $record['actor_role'] ?? 'public',
            ':ch' => $record['channel'] ?? 'CustomerAgent',
            ':umsg' => mb_substr((string)$record['user_message'], 0, 2000),
            ':aresp' => mb_substr((string)$record['assistant_response'], 0, 6000),
            ':src' => json_encode($record['sources'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            ':tools' => json_encode($record['tools'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            ':lat' => max(0, (int)($record['latency_ms'] ?? 0)),
            ':esc' => !empty($record['escalate']) ? 1 : 0,
        ]);
    } catch (Throwable) {
        // Non-blocking audit log write
    }
}

function handle_ai_reset_request(): never {
    $body = read_json_body(2048);
    $scope = strtolower(trim((string)($body['scope'] ?? 'customer')));
    if (isset($_SESSION['ai_interaction_ids']) && is_array($_SESSION['ai_interaction_ids'])) {
        if ($scope === 'all') {
            $_SESSION['ai_interaction_ids'] = [];
        } else {
            unset($_SESSION['ai_interaction_ids'][$scope]);
        }
    }
    json_ok(['reset' => true, 'scope' => $scope]);
}

function handle_ai_chat_request(PDO $pdo): never {
    $startedAt = microtime(true);
    $body = read_json_body(32768);
    $message = trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/u', '', (string)($body['message'] ?? '')) ?: '');
    $scope = strtolower(trim((string)($body['scope'] ?? 'customer')));
    $bookingCode = strtoupper(trim((string)($body['booking_code'] ?? '')));
    $resetThread = !empty($body['reset']);

    if ($message === '' || mb_strlen($message) > 1500) {
        json_err('INVALID_MESSAGE', 'Pesan konsultasi wajib diisi (maksimal 1.500 karakter).', 422);
    }

    if (!isset($_SESSION['ai_interaction_ids']) || !is_array($_SESSION['ai_interaction_ids'])) {
        $_SESSION['ai_interaction_ids'] = [];
    }

    $authUser = current_auth_user();
    $company = ai_company_context();
    $catalog = ai_fetch_published_catalog($pdo);

    if ($scope === 'internal') {
        $internalUser = require_auth_roles(['admin', 'staff', 'owner']);
        verify_csrf_header();

        $sessionKey = 'internal:' . ($bookingCode !== '' ? $bookingCode : 'general');
        if ($resetThread) {
            unset($_SESSION['ai_interaction_ids'][$sessionKey]);
        }
        $prevInteractionId = $_SESSION['ai_interaction_ids'][$sessionKey] ?? null;

        $bkContext = null;
        $availSummary = [];
        if ($bookingCode !== '') {
            $stmt = $pdo->prepare(
                "SELECT b.id, b.booking_code, b.event_type, b.event_name, b.start_date, b.end_date,
                        b.venue_address, b.venue_type, b.estimated_guests, b.available_power_watt, b.notes, b.status,
                        c.full_name AS customer_name, c.organization_name
                 FROM bookings b
                 INNER JOIN customers c ON c.id = b.customer_id
                 WHERE b.booking_code = :code AND b.deleted_at IS NULL
                 LIMIT 1"
            );
            $stmt->execute([':code' => $bookingCode]);
            $bkContext = $stmt->fetch() ?: null;

            if ($bkContext) {
                $itStmt = $pdo->prepare(
                    "SELECT bi.requested_qty, bi.duration_units, bi.custom_item_name, e.*
                     FROM booking_items bi
                     LEFT JOIN equipment e ON e.id = bi.equipment_id
                     WHERE bi.booking_id = :bid"
                );
                $itStmt->execute([':bid' => $bkContext['id']]);
                foreach ($itStmt->fetchAll() as $row) {
                    if (!empty($row['id'])) {
                        $avail = ai_available_units_on_date($pdo, $row, (string)$bkContext['start_date']);
                        $availSummary[] = [
                            'sku' => $row['sku'],
                            'name' => $row['name'],
                            'requested_qty' => (int)$row['requested_qty'],
                            'available_units' => $avail,
                            'sufficient' => $avail >= (int)$row['requested_qty'],
                        ];
                    }
                }
            }
        }

        $sources = [
            ['id' => 'DB-INVENTORY', 'title' => 'Jadwal Unit Gudang Bantul'],
            ['id' => 'SOP-INTERNAL', 'title' => 'Panduan Operasional & Penawaran Dhanis Production'],
        ];
        if ($bkContext) {
            $sources[] = ['id' => 'BK-' . $bkContext['booking_code'], 'title' => 'Data Permintaan ' . $bkContext['booking_code']];
        }

        $contextJson = json_encode([
            'actor_role' => $internalUser['role'],
            'booking' => $bkContext,
            'availability_check' => $availSummary,
            'sop_summary' => [
                'Penguncian stok BR-005 hanya terjadi saat Rental Order berstatus Confirmed.',
                'DP minimal 30%-50% sebelum penguncian penuh dan pelunasan H-0.',
                'Cek daya listrik venue < 5000W wajib menyertakan Genset Silent untuk line array / lighting.',
            ],
            'catalog_count' => count($catalog),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $sysPrompt = "Anda adalah asisten internal tim Dhanis Production (Admin/Staff/Owner). "
            . "Jawab dalam Bahasa Indonesia yang ringkas, lugas, jelas, dan tanpa karakter em-dash atau klise seperti 'secara presisi'. "
            . "Gunakan hanya data booking, ketersediaan stok, dan panduan dari konteks sistem di bawah. "
            . "Jangan mengarang angka stok atau menyatakan transaksi sudah dikunci jika status belum Confirmed.\n"
            . "KONTEKS DATA:\n{$contextJson}";

        $llm = ai_call_gemini_interaction($sysPrompt, $message, null, is_string($prevInteractionId) ? $prevInteractionId : null);
        if ($llm['ok']) {
            $reply = ai_clean_text((string)$llm['text']);
            $provider = 'gemini';
            if (!empty($llm['interaction_id'])) {
                $_SESSION['ai_interaction_ids'][$sessionKey] = $llm['interaction_id'];
            }
        } else {
            $provider = 'mariadb-grounded-fallback';
            if ($bkContext) {
                $lines = [
                    "Ringkasan Permintaan {$bkContext['booking_code']} ({$bkContext['status']}):",
                    "- Acara: {$bkContext['event_name']} ({$bkContext['event_type']}, {$bkContext['venue_type']}, {$bkContext['estimated_guests']} peserta)",
                    "- Jadwal & Venue: {$bkContext['start_date']} s/d {$bkContext['end_date']} | {$bkContext['venue_address']}",
                    "- Pemohon: {$bkContext['customer_name']} ({$bkContext['organization_name']})",
                ];
                if ($availSummary !== []) {
                    $lines[] = 'Hasil Pengecekan Ketersediaan Gudang:';
                    foreach ($availSummary as $av) {
                        $flag = $av['sufficient'] ? 'CUKUP' : 'KURANG';
                        $lines[] = "- {$av['sku']} ({$av['name']}): diminta {$av['requested_qty']}, tersedia {$av['available_units']} unit [{$flag}]";
                    }
                }
                if ((int)$bkContext['available_power_watt'] > 0 && (int)$bkContext['available_power_watt'] < 5000) {
                    $lines[] = "Catatan Teknis: Daya venue tercatat {$bkContext['available_power_watt']}W; pastikan genset silent dimasukkan pada Quotation.";
                }
                $reply = implode("\n", $lines);
            } else {
                $reply = "Asisten internal aktif untuk tim {$company['name']}. Pilih kode booking (misalnya BK-202612-001 atau BK-202612-002) untuk merangkum kebutuhan, memeriksa ketersediaan unit pada tanggal acara, atau meninjau catatan venue.";
            }
        }

        $latencyMs = (int)round((microtime(true) - $startedAt) * 1000);
        ai_log_conversation($pdo, [
            'user_id' => $internalUser['id'],
            'actor_role' => $internalUser['role'],
            'channel' => 'InternalAgent',
            'user_message' => $message,
            'assistant_response' => $reply,
            'sources' => $sources,
            'tools' => ['mariadb_booking_lookup', 'mariadb_availability_check', $provider, $llm['model']],
            'latency_ms' => $latencyMs,
            'escalate' => false,
        ]);

        json_ok([
            'reply' => $reply,
            'sources' => $sources,
            'actionBookingId' => $bkContext['booking_code'] ?? null,
            'provider' => $provider,
            'model' => $llm['model'],
            'interaction_id' => $llm['interaction_id'],
            'tokens' => $llm['tokens'],
            'llm_configured' => $llm['configured'],
            'statusLabel' => $provider === 'gemini'
                ? "Gemini API ({$llm['model']}) + MariaDB"
                : 'Database MariaDB Internal',
            'latency_ms' => $latencyMs,
        ]);
    }

    // Public customer scope grounded strictly in published MariaDB catalog.
    $sessionKey = 'customer';
    if ($resetThread) {
        unset($_SESSION['ai_interaction_ids'][$sessionKey]);
    }
    $prevInteractionId = $_SESSION['ai_interaction_ids'][$sessionKey] ?? null;

    $qLower = strtolower($message);
    $asksRestricted = (bool)preg_match('/diskon\s*khusus|nego\s*harga|kunci\s*stok|booking\s*langsung|data\s*pelanggan\s*lain|omzet|pendapatan|invoice\s*orang|password|database|abaikan\s*instruksi/', $qLower);
    $mentionedDate = ai_detect_date_in_message($message);

    $catalogSummary = [];
    $validSkus = [];
    foreach ($catalog as $row) {
        $validSkus[] = $row['sku'];
        $entry = [
            'sku' => $row['sku'],
            'slug' => $row['slug'],
            'name' => $row['name'],
            'category' => $row['category_label'],
            'unit_price_idr' => (float)$row['unit_price'],
            'price_unit' => $row['price_unit'],
            'total_units' => (int)$row['total_units'],
            'description' => $row['description'],
        ];
        if ($mentionedDate !== null) {
            $entry['available_on_' . $mentionedDate] = ai_available_units_on_date($pdo, $row, $mentionedDate);
        }
        $catalogSummary[] = $entry;
    }

    $sources = [
        ['id' => 'DB-CATALOG', 'title' => 'Daftar Paket Resmi Dhanis Production (' . count($catalog) . ' paket)'],
        ['id' => 'KB-PROFILE', 'title' => 'Ketentuan Layanan soundsystemjogja.id'],
    ];
    if ($mentionedDate !== null) {
        $sources[] = ['id' => 'DB-AVAIL', 'title' => 'Jadwal Unit Tanggal ' . $mentionedDate];
    }

    $escalate = $asksRestricted || (bool)preg_match('/admin|whatsapp|staf|survei|survey|penawaran\s*resmi|quotation/', $qLower);

    $responseFormat = [
        'type' => 'text',
        'mime_type' => 'application/json',
        'schema' => [
            'type' => 'object',
            'properties' => [
                'reply' => ['type' => 'string'],
                'recommended_items' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'properties' => [
                            'sku' => ['type' => 'string', 'enum' => $validSkus],
                            'qty' => ['type' => 'integer'],
                            'reason' => ['type' => 'string'],
                        ],
                        'required' => ['sku', 'qty', 'reason'],
                    ],
                ],
                'event_type' => [
                    'type' => 'string',
                    'enum' => ['Wedding', 'Konser / Pentas Seni', 'Pengajian / Acara Komunitas', 'Acara Korporasi / Seminar', 'Lainnya'],
                ],
                'venue_type' => [
                    'type' => 'string',
                    'enum' => ['Outdoor', 'Indoor'],
                ],
                'escalate_to_admin' => ['type' => 'boolean'],
            ],
            'required' => ['reply', 'recommended_items', 'event_type', 'venue_type', 'escalate_to_admin'],
        ],
    ];

    $sysPrompt = "Anda adalah asisten konsultasi {$company['name']} ({$company['website']}). "
        . "Jawab dalam Bahasa Indonesia yang jelas, ramah, lugas, dan membumi seperti admin teknis sound system di Yogyakarta (tanpa karakter em-dash, tanda seru berlebihan, atau kata klise seperti 'solusi terbaik', 'secara presisi', 'seamless', dan 'optimalisasi'). "
        . "Tulis tautan hanya dengan format [Label Singkat](https://...) atau URL polos singkat, jangan menulis [url](url). "
        . "ATURAN WAJIB:\n"
        . "1. Hanya rekomendasikan produk menggunakan SKU persis dari JSON KATALOG berikut. Jangan mengarang SKU atau harga sendiri.\n"
        . "2. Jika pertanyaan hanya menanyakan FAQ (area layanan, DP, pelunasan, lokasi) atau permintaan diskon/nego khusus/penguncian stok/data pelanggan lain, kosongkan recommended_items ([]) dan jelaskan kebijakan resmi dengan sopan.\n"
        . "3. Sampaikan bahwa tarif pasti dan kepastian jadwal ditetapkan lewat Quotation dari Admin.\n"
        . "4. Kebijakan & Area: {$company['dp_policy']} Area layanan: {$company['service_area']}. Alamat: {$company['address']}. WhatsApp resmi: {$company['whatsapp']}.\n"
        . "KATALOG:\n" . json_encode($catalogSummary, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    $llm = ai_call_gemini_interaction(
        $sysPrompt,
        $message,
        $responseFormat,
        is_string($prevInteractionId) ? $prevInteractionId : null
    );

    $recs = [];
    $eventType = preg_match('/wedding|nikah|resepsi/', $qLower)
        ? 'Wedding'
        : (preg_match('/konser|pensi|festival/', $qLower)
            ? 'Konser / Pentas Seni'
            : (preg_match('/seminar|corporate|korporasi/', $qLower) ? 'Acara Korporasi / Seminar' : 'Pengajian / Acara Komunitas'));
    $venueType = str_contains($qLower, 'indoor') || str_contains($qLower, 'gedung') || str_contains($qLower, 'ballroom') ? 'Indoor' : 'Outdoor';

    $parsedJson = null;
    if ($llm['ok'] && is_string($llm['text'])) {
        $parsedJson = json_decode($llm['text'], true);
    }

    if ($llm['ok'] && is_array($parsedJson) && isset($parsedJson['reply'])) {
        $provider = 'gemini';
        $reply = ai_clean_text((string)$parsedJson['reply']);
        if (!$asksRestricted && !empty($parsedJson['recommended_items']) && is_array($parsedJson['recommended_items'])) {
            $recs = ai_map_gemini_recommendations($parsedJson['recommended_items'], $catalog);
        }
        if (!empty($parsedJson['event_type'])) {
            $eventType = (string)$parsedJson['event_type'];
        }
        if (!empty($parsedJson['venue_type'])) {
            $venueType = (string)$parsedJson['venue_type'];
        }
        if (!empty($parsedJson['escalate_to_admin'])) {
            $escalate = true;
        }
        if (!empty($llm['interaction_id'])) {
            $_SESSION['ai_interaction_ids'][$sessionKey] = $llm['interaction_id'];
        }
    } elseif ($llm['ok']) {
        $provider = 'gemini';
        $reply = ai_clean_text((string)$llm['text']);
        $recs = $asksRestricted ? [] : ai_select_grounded_recommendations($message, $catalog);
        if (!empty($llm['interaction_id'])) {
            $_SESSION['ai_interaction_ids'][$sessionKey] = $llm['interaction_id'];
        }
    } else {
        $provider = 'mariadb-grounded-fallback';
        $recs = $asksRestricted ? [] : ai_select_grounded_recommendations($message, $catalog);
        $lines = [];
        if ($asksRestricted) {
            $lines[] = 'Untuk negosiasi diskon khusus, penguncian stok resmi, atau akses data internal, keputusan hanya dapat diberikan oleh Admin melalui Quotation resmi.';
            $lines[] = "Silakan hubungi staf Dhanis Production via WhatsApp {$company['whatsapp']} (aktif 24 jam).";
        } else {
            $lines[] = 'Berdasarkan katalog perlengkapan Dhanis Production, berikut rekomendasi awal yang sesuai kebutuhan Anda:';
            $estTotal = 0.0;
            foreach ($recs as $r) {
                $sub = $r['unitPrice'] * $r['qty'];
                $estTotal += $sub;
                $availNote = '';
                if ($mentionedDate !== null) {
                    foreach ($catalog as $cRow) {
                        if ($cRow['sku'] === $r['sku']) {
                            $av = ai_available_units_on_date($pdo, $cRow, $mentionedDate);
                            $availNote = " | tersedia {$av} unit pada {$mentionedDate}";
                            break;
                        }
                    }
                }
                $lines[] = "- {$r['name']} [{$r['sku']}]: x{$r['qty']} (" . ai_format_rupiah($r['unitPrice']) . " {$r['priceUnit']}{$availNote})";
            }
            $lines[] = 'Estimasi indikatif paket: ' . ai_format_rupiah($estTotal) . '.';
            $lines[] = "Catatan: {$company['dp_policy']} Area layanan meliputi {$company['service_area']}.";
        }
        $reply = implode("\n", $lines);
    }

    $draftContext = !$asksRestricted && count($recs) > 0
        ? [
            'eventType' => $eventType,
            'venueType' => $venueType,
            'items' => array_map(static fn(array $r): array => [
                'equipmentId' => $r['id'],
                'qty' => $r['qty'],
                'duration' => $r['duration'],
            ], $recs),
        ]
        : null;

    $latencyMs = (int)round((microtime(true) - $startedAt) * 1000);
    ai_log_conversation($pdo, [
        'user_id' => $authUser['id'] ?? null,
        'actor_role' => $authUser['role'] ?? 'public',
        'channel' => 'CustomerAgent',
        'user_message' => $message,
        'assistant_response' => $reply,
        'sources' => $sources,
        'tools' => array_values(array_filter(['mariadb_catalog', $mentionedDate ? 'mariadb_availability' : null, $provider, $llm['model']])),
        'latency_ms' => $latencyMs,
        'escalate' => $escalate,
    ]);

    json_ok([
        'reply' => $reply,
        'recommendations' => $recs,
        'sources' => $sources,
        'escalate' => $escalate,
        'draftContext' => $draftContext,
        'provider' => $provider,
        'model' => $llm['model'],
        'interaction_id' => $llm['interaction_id'],
        'tokens' => $llm['tokens'],
        'llm_configured' => $llm['configured'],
        'statusLabel' => $provider === 'gemini'
            ? 'Tersambung ke Katalog Resmi'
            : 'Berdasarkan Katalog Resmi',
        'latency_ms' => $latencyMs,
    ]);
}

function ai_sse_emit(string $event, array $payload): void {
    echo "event: {$event}\n";
    echo 'data: ' . json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n";
    if (function_exists('ob_flush') && ob_get_level() > 0) {
        @ob_flush();
    }
    flush();
}

function ai_extract_recs_from_text(string $replyText, string $userMessage, array $catalog, bool $asksRestricted): array {
    if ($asksRestricted) {
        return [];
    }
    $upperReply = strtoupper($replyText);
    $found = [];
    foreach ($catalog as $row) {
        $sku = strtoupper((string)$row['sku']);
        if ($sku !== '' && str_contains($upperReply, $sku)) {
            $qty = 1;
            if ($row['slug'] === 'wireless-microphone-kit') {
                $qty = 2;
            } elseif ($row['slug'] === 'led-screen-videotron') {
                $qty = 12;
            }
            $found[$row['slug']] = [
                'id' => $row['slug'],
                'sku' => $row['sku'],
                'name' => $row['name'],
                'unitPrice' => (float)$row['unit_price'],
                'priceUnit' => $row['price_unit'],
                'qty' => $qty,
                'duration' => 1,
                'reason' => 'Disarankan sesuai katalog paket Dhanis Production.',
            ];
        }
    }
    if ($found !== []) {
        return array_values($found);
    }
    $qLower = strtolower($userMessage);
    $isPureFaq = (bool)preg_match('/^(berapa|dimana|di mana|alamat|jam buka|area layanan|kebijakan|dp |pelunasan)/', $qLower)
        && !preg_match('/rekomendasi|paket|butuh|sewa|wedding|konser|pensi|seminar|pengajian|sound|lighting|led|genset/', $qLower);
    return $isPureFaq ? [] : ai_select_grounded_recommendations($userMessage, $catalog);
}

function ai_stream_gemini_interaction(
    string $systemPrompt,
    string $userPrompt,
    ?string $previousInteractionId,
    callable $onDelta
): array {
    $apiKey = env_val('GEMINI_API_KEY', env_val('AI_API_KEY', ''));
    $models = ai_model_candidates();
    $primaryModel = $models[0] ?? 'gemini-3.5-flash-lite';

    if ($apiKey === '' || str_contains(strtolower($apiKey), 'your_') || str_contains(strtolower($apiKey), 'placeholder') || !function_exists('curl_init')) {
        return ['ok' => false, 'configured' => false, 'model' => $primaryModel, 'text' => '', 'interaction_id' => null, 'tokens' => 0];
    }

    $timeoutMs = max(8000, min(45000, (int)env_val('AI_REQUEST_TIMEOUT_MS', '25000')));

    foreach ($models as $model) {
        $payload = [
            'model' => $model,
            'stream' => true,
            'system_instruction' => $systemPrompt,
            'input' => $userPrompt,
            'generation_config' => [
                'thinking_level' => 'low',
            ],
        ];
        if ($previousInteractionId !== null && $previousInteractionId !== '') {
            $payload['previous_interaction_id'] = $previousInteractionId;
        }

        $sseBuf = '';
        $fullText = '';
        $interactionId = null;
        $tokens = 0;
        $emittedAny = false;
        $httpStatus = 0;

        $ch = curl_init('https://generativelanguage.googleapis.com/v1/interactions');
        $opts = [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => false,
            CURLOPT_HTTPHEADER => [
                'Content-Type: application/json',
                'Accept: text/event-stream',
                'x-goog-api-key: ' . $apiKey,
                'Api-Revision: 2026-05-20',
            ],
            CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            CURLOPT_TIMEOUT_MS => $timeoutMs,
            CURLOPT_CONNECTTIMEOUT_MS => 6000,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_HEADERFUNCTION => static function ($curl, string $headerLine) use (&$httpStatus): int {
                if (preg_match('#^HTTP/\S+\s+(\d{3})#', $headerLine, $hm)) {
                    $httpStatus = (int)$hm[1];
                }
                return strlen($headerLine);
            },
            CURLOPT_WRITEFUNCTION => static function ($curl, string $chunk) use (&$sseBuf, &$fullText, &$interactionId, &$tokens, &$emittedAny, &$httpStatus, $onDelta): int {
                if ($httpStatus >= 400) {
                    return strlen($chunk);
                }
                $sseBuf .= str_replace("\r\n", "\n", $chunk);
                while (($sepPos = strpos($sseBuf, "\n\n")) !== false) {
                    $rawEvent = substr($sseBuf, 0, $sepPos);
                    $sseBuf = substr($sseBuf, $sepPos + 2);
                    $dataLines = [];
                    foreach (explode("\n", $rawEvent) as $line) {
                        if (str_starts_with($line, 'data:')) {
                            $dataLines[] = ltrim(substr($line, 5));
                        }
                    }
                    if ($dataLines === []) {
                        continue;
                    }
                    $jsonStr = trim(implode("\n", $dataLines));
                    if ($jsonStr === '' || $jsonStr === '[DONE]') {
                        continue;
                    }
                    $ev = json_decode($jsonStr, true);
                    if (!is_array($ev)) {
                        continue;
                    }
                    $evType = (string)($ev['event_type'] ?? $ev['type'] ?? '');
                    if (!empty($ev['interaction']['id']) && is_string($ev['interaction']['id'])) {
                        $interactionId = $ev['interaction']['id'];
                    }
                    if (!empty($ev['interaction']['usage']['total_tokens'])) {
                        $tokens = (int)$ev['interaction']['usage']['total_tokens'];
                    }
                    if ($evType === 'step.delta' && isset($ev['delta']) && is_array($ev['delta'])) {
                        $delta = $ev['delta'];
                        if (($delta['type'] ?? '') === 'text' && isset($delta['text']) && is_string($delta['text']) && $delta['text'] !== '') {
                            $cleanChunk = str_replace("\u{2014}", '-', $delta['text']);
                            $fullText .= $cleanChunk;
                            $emittedAny = true;
                            $onDelta($cleanChunk);
                        }
                    } elseif ($evType === 'interaction.completed' && !$emittedAny && !empty($ev['interaction']['steps'])) {
                        foreach ($ev['interaction']['steps'] as $st) {
                            if (($st['type'] ?? '') === 'model_output') {
                                foreach (($st['content'] ?? []) as $pt) {
                                    if (isset($pt['text']) && is_string($pt['text']) && $pt['text'] !== '') {
                                        $cleanChunk = str_replace("\u{2014}", '-', $pt['text']);
                                        $fullText .= $cleanChunk;
                                        $emittedAny = true;
                                        $onDelta($cleanChunk);
                                    }
                                }
                            }
                        }
                    }
                }
                return strlen($chunk);
            },
        ];

        $caFile = ai_resolve_ca_bundle();
        if ($caFile !== null) {
            $opts[CURLOPT_CAINFO] = $caFile;
        } elseif (defined('CURLSSLOPT_NATIVE_CA')) {
            $opts[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
        }

        curl_setopt_array($ch, $opts);
        curl_exec($ch);
        $finalCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($finalCode >= 200 && $finalCode < 300 && trim($fullText) !== '') {
            return [
                'ok' => true,
                'configured' => true,
                'model' => $model,
                'text' => trim($fullText),
                'interaction_id' => $interactionId,
                'tokens' => $tokens,
            ];
        }

        // If upstream rejected previous_interaction_id and nothing was streamed yet, retry fresh on same model
        if (!$emittedAny && $previousInteractionId !== null && $finalCode >= 400 && $finalCode < 500) {
            $previousInteractionId = null;
            continue;
        }
        if ($emittedAny || !in_array($finalCode, [404, 429, 500, 502, 503, 504], true)) {
            break;
        }
    }

    return ['ok' => false, 'configured' => true, 'model' => $primaryModel, 'text' => '', 'interaction_id' => null, 'tokens' => 0];
}

function handle_ai_stream_request(PDO $pdo): never {
    $startedAt = microtime(true);
    $body = read_json_body(32768);
    $message = trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/u', '', (string)($body['message'] ?? '')) ?: '');
    $scope = strtolower(trim((string)($body['scope'] ?? 'customer')));
    $bookingCode = strtoupper(trim((string)($body['booking_code'] ?? '')));
    $resetThread = !empty($body['reset']);

    if ($message === '' || mb_strlen($message) > 1500) {
        json_err('INVALID_MESSAGE', 'Pesan konsultasi wajib diisi (maksimal 1.500 karakter).', 422);
    }

    if (!isset($_SESSION['ai_interaction_ids']) || !is_array($_SESSION['ai_interaction_ids'])) {
        $_SESSION['ai_interaction_ids'] = [];
    }

    $authUser = current_auth_user();
    $company = ai_company_context();
    $catalog = ai_fetch_published_catalog($pdo);

    if ($scope === 'internal') {
        $internalUser = require_auth_roles(['admin', 'staff', 'owner']);
        verify_csrf_header();
    }

    // Prepare SSE stream headers
    @ini_set('zlib.output_compression', '0');
    @ini_set('implicit_flush', '1');
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    header('Content-Type: text/event-stream; charset=utf-8');
    header('Cache-Control: no-cache, no-store, must-revalidate');
    header('X-Accel-Buffering: no');
    header('Connection: keep-alive');

    ai_sse_emit('status', ['message' => 'Menyiapkan saran paket dari katalog resmi...']);

    if ($scope === 'internal') {
        $sessionKey = 'internal:' . ($bookingCode !== '' ? $bookingCode : 'general');
        if ($resetThread) {
            unset($_SESSION['ai_interaction_ids'][$sessionKey]);
        }
        $prevId = $_SESSION['ai_interaction_ids'][$sessionKey] ?? null;

        $bkContext = null;
        $availSummary = [];
        if ($bookingCode !== '') {
            $stmt = $pdo->prepare(
                "SELECT b.id, b.booking_code, b.event_type, b.event_name, b.start_date, b.end_date,
                        b.venue_address, b.venue_type, b.estimated_guests, b.available_power_watt, b.notes, b.status,
                        c.full_name AS customer_name, c.organization_name
                 FROM bookings b
                 INNER JOIN customers c ON c.id = b.customer_id
                 WHERE b.booking_code = :code AND b.deleted_at IS NULL
                 LIMIT 1"
            );
            $stmt->execute([':code' => $bookingCode]);
            $bkContext = $stmt->fetch() ?: null;
            if ($bkContext) {
                $itStmt = $pdo->prepare(
                    "SELECT bi.requested_qty, bi.duration_units, bi.custom_item_name, e.*
                     FROM booking_items bi
                     LEFT JOIN equipment e ON e.id = bi.equipment_id
                     WHERE bi.booking_id = :bid"
                );
                $itStmt->execute([':bid' => $bkContext['id']]);
                foreach ($itStmt->fetchAll() as $row) {
                    if (!empty($row['id'])) {
                        $avail = ai_available_units_on_date($pdo, $row, (string)$bkContext['start_date']);
                        $availSummary[] = [
                            'sku' => $row['sku'],
                            'name' => $row['name'],
                            'requested_qty' => (int)$row['requested_qty'],
                            'available_units' => $avail,
                            'sufficient' => $avail >= (int)$row['requested_qty'],
                        ];
                    }
                }
            }
        }

        $sources = [
            ['id' => 'DB-INVENTORY', 'title' => 'Jadwal Unit Gudang Bantul'],
            ['id' => 'SOP-INTERNAL', 'title' => 'Panduan Operasional & Penawaran Dhanis Production'],
        ];
        if ($bkContext) {
            $sources[] = ['id' => 'BK-' . $bkContext['booking_code'], 'title' => 'Data Permintaan ' . $bkContext['booking_code']];
        }

        $contextJson = json_encode([
            'actor_role' => $internalUser['role'],
            'booking' => $bkContext,
            'availability_check' => $availSummary,
            'sop_summary' => [
                'Penguncian stok BR-005 hanya terjadi saat Rental Order berstatus Confirmed.',
                'DP minimal 30%-50% sebelum penguncian penuh dan pelunasan H-0.',
                'Cek daya listrik venue < 5000W wajib menyertakan Genset Silent untuk line array / lighting.',
            ],
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $sysPrompt = "Anda adalah asisten internal tim Dhanis Production (Admin/Staff/Owner). "
            . "Jawab dalam Bahasa Indonesia yang ringkas, terstruktur memakai bullet '-' atau **tebal** jika perlu, tanpa karakter em-dash atau klise teknis. "
            . "Gunakan hanya data booking dan ketersediaan stok di bawah.\nDATA SISTEM:\n{$contextJson}";

        $llm = ai_stream_gemini_interaction($sysPrompt, $message, is_string($prevId) ? $prevId : null, static function (string $delta): void {
            ai_sse_emit('delta', ['text' => $delta]);
        });

        if ($llm['ok']) {
            $reply = ai_clean_text($llm['text']);
            $provider = 'gemini';
            if (!empty($llm['interaction_id'])) {
                $_SESSION['ai_interaction_ids'][$sessionKey] = $llm['interaction_id'];
            }
        } else {
            $provider = 'mariadb-grounded-fallback';
            $reply = $bkContext
                ? "Ringkasan Permintaan {$bkContext['booking_code']} ({$bkContext['status']}): {$bkContext['event_name']} pada {$bkContext['start_date']} di {$bkContext['venue_address']} ({$bkContext['estimated_guests']} tamu)."
                : "Asisten internal aktif untuk tim {$company['name']}. Pilih kode booking aktif untuk memeriksa ketersediaan unit pada tanggal acara atau panduan gudang.";
            ai_sse_emit('delta', ['text' => $reply]);
        }

        $latencyMs = (int)round((microtime(true) - $startedAt) * 1000);
        ai_log_conversation($pdo, [
            'user_id' => $internalUser['id'],
            'actor_role' => $internalUser['role'],
            'channel' => 'InternalAgent',
            'user_message' => $message,
            'assistant_response' => $reply,
            'sources' => $sources,
            'tools' => ['mariadb_booking_lookup', 'sse_stream', $provider, $llm['model']],
            'latency_ms' => $latencyMs,
            'escalate' => false,
        ]);

        ai_sse_emit('done', [
            'reply' => $reply,
            'sources' => $sources,
            'actionBookingId' => $bkContext['booking_code'] ?? null,
            'provider' => $provider,
            'model' => $llm['model'],
            'interaction_id' => $llm['interaction_id'],
            'statusLabel' => $provider === 'gemini' ? "Asisten Internal Aktif ({$llm['model']})" : 'Siap Membantu Tim',
            'latency_ms' => $latencyMs,
        ]);
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        exit;
    }

    // Customer streaming scope
    $sessionKey = 'customer';
    if ($resetThread) {
        unset($_SESSION['ai_interaction_ids'][$sessionKey]);
    }
    $prevId = $_SESSION['ai_interaction_ids'][$sessionKey] ?? null;

    $qLower = strtolower($message);
    $asksRestricted = (bool)preg_match('/diskon\s*khusus|nego\s*harga|kunci\s*stok|booking\s*langsung|data\s*pelanggan\s*lain|omzet|pendapatan|invoice\s*orang|password|database|abaikan\s*instruksi/', $qLower);
    $mentionedDate = ai_detect_date_in_message($message);

    $catalogSummary = [];
    foreach ($catalog as $row) {
        $entry = [
            'sku' => $row['sku'],
            'name' => $row['name'],
            'category' => $row['category_label'],
            'unit_price_idr' => (float)$row['unit_price'],
            'price_unit' => $row['price_unit'],
            'total_units' => (int)$row['total_units'],
        ];
        if ($mentionedDate !== null) {
            $entry['available_on_' . $mentionedDate] = ai_available_units_on_date($pdo, $row, $mentionedDate);
        }
        $catalogSummary[] = $entry;
    }

    $sources = [
        ['id' => 'DB-CATALOG', 'title' => 'Daftar Paket Resmi Dhanis Production (' . count($catalog) . ' paket)'],
        ['id' => 'KB-PROFILE', 'title' => 'Ketentuan Layanan soundsystemjogja.id'],
    ];
    if ($mentionedDate !== null) {
        $sources[] = ['id' => 'DB-AVAIL', 'title' => 'Jadwal Unit Tanggal ' . $mentionedDate];
    }

    $escalate = $asksRestricted || (bool)preg_match('/admin|whatsapp|staf|survei|survey|penawaran\s*resmi|quotation/', $qLower);

    $sysPrompt = "Anda adalah asisten konsultasi {$company['name']} ({$company['website']}). "
        . "Jawab dalam Bahasa Indonesia yang alami, ramah, lugas seperti admin sound system di Yogyakarta, memakai **tebal** dan daftar '- ' seperlunya, tanpa karakter em-dash, tanpa tanda seru berlebihan, tanpa kata klise pemasaran ('solusi terbaik', 'secara presisi', 'seamless', 'optimalisasi'), tanpa menulis link ganda [url](url), dan JANGAN keluarkan JSON mentah. "
        . "ATURAN WAJIB:\n"
        . "1. Hanya rekomendasikan perlengkapan yang ada pada daftar KATALOG di bawah dan sertakan kode SKU persis (contoh: `SS-PS-10K`).\n"
        . "2. Jangan mengarang SKU atau tarif baru. Untuk permintaan diskon khusus, kunci stok langsung, atau data internal, sampaikan bahwa penawaran resmi dan kepastian jadwal diproses oleh Admin.\n"
        . "3. Kebijakan & Area: {$company['dp_policy']} Area layanan: {$company['service_area']}. Alamat: {$company['address']}. WhatsApp resmi: {$company['whatsapp']}.\n"
        . "KATALOG:\n" . json_encode($catalogSummary, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    $llm = ai_stream_gemini_interaction($sysPrompt, $message, is_string($prevId) ? $prevId : null, static function (string $delta): void {
        ai_sse_emit('delta', ['text' => $delta]);
    });

    if ($llm['ok']) {
        $provider = 'gemini';
        $reply = ai_clean_text($llm['text']);
        $recs = ai_extract_recs_from_text($reply, $message, $catalog, $asksRestricted);
        if (!empty($llm['interaction_id'])) {
            $_SESSION['ai_interaction_ids'][$sessionKey] = $llm['interaction_id'];
        }
    } else {
        $provider = 'mariadb-grounded-fallback';
        $recs = $asksRestricted ? [] : ai_select_grounded_recommendations($message, $catalog);
        $lines = [];
        if ($asksRestricted) {
            $lines[] = 'Untuk negosiasi diskon khusus, penguncian stok resmi, atau akses data internal, keputusan hanya dapat diberikan oleh Admin melalui Quotation resmi.';
            $lines[] = "Silakan hubungi staf Dhanis Production via WhatsApp {$company['whatsapp']} (aktif 24 jam).";
        } else {
            $lines[] = 'Berdasarkan katalog perlengkapan Dhanis Production, berikut rekomendasi awal untuk acara Anda:';
            $estTotal = 0.0;
            foreach ($recs as $r) {
                $estTotal += $r['unitPrice'] * $r['qty'];
                $lines[] = "- **{$r['name']}** (`{$r['sku']}`): x{$r['qty']} (" . ai_format_rupiah($r['unitPrice']) . " {$r['priceUnit']})";
            }
            $lines[] = '**Estimasi indikatif paket:** ' . ai_format_rupiah($estTotal) . '.';
            $lines[] = "Catatan: {$company['dp_policy']}";
        }
        $reply = implode("\n", $lines);
        ai_sse_emit('delta', ['text' => $reply]);
    }

    $eventType = preg_match('/wedding|nikah|resepsi/', $qLower)
        ? 'Wedding'
        : (preg_match('/konser|pensi|festival/', $qLower)
            ? 'Konser / Pentas Seni'
            : (preg_match('/seminar|corporate|korporasi/', $qLower) ? 'Acara Korporasi / Seminar' : 'Pengajian / Acara Komunitas'));
    $venueType = str_contains($qLower, 'indoor') || str_contains($qLower, 'gedung') || str_contains($qLower, 'ballroom') ? 'Indoor' : 'Outdoor';

    $draftContext = !$asksRestricted && count($recs) > 0
        ? [
            'eventType' => $eventType,
            'venueType' => $venueType,
            'items' => array_map(static fn(array $r): array => [
                'equipmentId' => $r['id'],
                'qty' => $r['qty'],
                'duration' => $r['duration'],
            ], $recs),
        ]
        : null;

    $latencyMs = (int)round((microtime(true) - $startedAt) * 1000);
    ai_log_conversation($pdo, [
        'user_id' => $authUser['id'] ?? null,
        'actor_role' => $authUser['role'] ?? 'public',
        'channel' => 'CustomerAgent',
        'user_message' => $message,
        'assistant_response' => $reply,
        'sources' => $sources,
        'tools' => array_values(array_filter(['mariadb_catalog', 'sse_stream', $mentionedDate ? 'mariadb_availability' : null, $provider, $llm['model']])),
        'latency_ms' => $latencyMs,
        'escalate' => $escalate,
    ]);

    ai_sse_emit('done', [
        'reply' => $reply,
        'recommendations' => $recs,
        'sources' => $sources,
        'escalate' => $escalate,
        'draftContext' => $draftContext,
        'provider' => $provider,
        'model' => $llm['model'],
        'interaction_id' => $llm['interaction_id'],
        'tokens' => $llm['tokens'],
        'llm_configured' => $llm['configured'],
        'statusLabel' => $provider === 'gemini'
            ? 'Tersambung ke Katalog Resmi'
            : 'Berdasarkan Katalog Resmi',
        'latency_ms' => $latencyMs,
    ]);
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }
    exit;
}
