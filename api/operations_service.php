<?php
declare(strict_types=1);

/**
 * Operational REST Service for Dhanis Pro.
 * Implements MariaDB-backed workflows for Customer, Admin, Staff, and Owner:
 * - Booking items hydration & customer portal data
 * - Internal workspace hydration (with server-side RBAC field scrubbing for Staff)
 * - Quotations (create + approve)
 * - Rental Orders with atomic BR-005 availability lock (SELECT ... FOR UPDATE)
 * - Invoices & Payments + magic-byte verified payment proof upload/download
 * - Staff prep checklist, dispatch, return & automatic maintenance_records (BR-021)
 * - Admin Catalog CRUD & Owner User Management + Audit Logs
 */

function ops_fetch_booking_items_map(PDO $pdo, array $bookingIds): array {
    if ($bookingIds === []) {
        return [];
    }
    $placeholders = implode(',', array_fill(0, count($bookingIds), '?'));
    $stmt = $pdo->prepare(
        "SELECT bi.booking_id, bi.equipment_id, bi.custom_item_name, bi.requested_qty, bi.duration_units,
                e.slug, e.sku, e.name AS equipment_name, e.unit_price, e.price_unit
         FROM booking_items bi
         LEFT JOIN equipment e ON e.id = bi.equipment_id
         WHERE bi.booking_id IN ({$placeholders})"
    );
    $stmt->execute(array_values($bookingIds));
    $map = [];
    foreach ($stmt->fetchAll() as $row) {
        $bid = (string)$row['booking_id'];
        $map[$bid][] = [
            'equipmentId' => $row['slug'] ?: ($row['equipment_id'] ?: 'custom'),
            'dbEquipmentId' => $row['equipment_id'],
            'sku' => $row['sku'] ?: 'CUSTOM',
            'name' => $row['equipment_name'] ?: ($row['custom_item_name'] ?: 'Perlengkapan Event'),
            'qty' => (int)$row['requested_qty'],
            'duration' => (int)$row['duration_units'],
            'unitPrice' => isset($row['unit_price']) ? (float)$row['unit_price'] : 0.0,
            'priceUnit' => $row['price_unit'] ?: 'per event / hari',
        ];
    }
    return $map;
}

function ops_fetch_equipment_list(PDO $pdo, bool $includeDrafts = true, bool $hidePrices = false): array {
    $where = $includeDrafts ? 'e.deleted_at IS NULL' : "e.publish_status = 'Published' AND e.deleted_at IS NULL";
    $stmt = $pdo->query(
        "SELECT e.*, c.slug AS category_slug, c.code AS category_code, c.name AS category_label
         FROM equipment e
         INNER JOIN equipment_categories c ON c.id = e.category_id
         WHERE {$where}
         ORDER BY c.sort_order ASC, e.name ASC"
    );
    return array_map(static function (array $r) use ($hidePrices): array {
        $item = [
            'id' => $r['slug'],
            'dbId' => $r['id'],
            'slug' => $r['slug'],
            'sku' => $r['sku'],
            'category' => $r['category_slug'],
            'categoryCode' => $r['category_code'],
            'categoryLabel' => $r['category_label'],
            'name' => $r['name'],
            'brand' => $r['brand'] ?? '',
            'model' => $r['model'] ?? '',
            'shortDesc' => $r['description'] ?? '',
            'specs' => decode_json_col($r['specs_json']),
            'inclusions' => decode_json_col($r['inclusions_json']),
            'idealFor' => decode_json_col($r['ideal_for_json']),
            'images' => decode_json_col($r['image_urls_json']),
            'unitPrice' => $hidePrices ? 0.0 : (float)$r['unit_price'],
            'priceUnit' => $r['price_unit'],
            'showPrice' => $hidePrices ? false : (bool)$r['show_price'],
            'totalUnits' => (int)$r['total_units'],
            'maintenanceUnits' => (int)$r['maintenance_units'],
            'damagedUnits' => (int)$r['damaged_units'],
            'bufferUnits' => (int)$r['buffer_units'],
            'publishStatus' => $r['publish_status'],
            'dataOrigin' => $r['data_origin'] ?? '',
        ];
        return $item;
    }, $stmt->fetchAll());
}

function ops_format_bookings(PDO $pdo, array $rows, bool $hidePrices = false): array {
    $ids = array_map(static fn(array $r): string => (string)$r['id'], $rows);
    $itemsMap = ops_fetch_booking_items_map($pdo, $ids);
    return array_map(static function (array $r) use ($itemsMap, $hidePrices): array {
        $items = $itemsMap[(string)$r['id']] ?? [];
        if ($hidePrices) {
            $items = array_map(static function (array $it): array {
                $it['unitPrice'] = 0.0;
                return $it;
            }, $items);
        }
        return [
            'id' => $r['booking_code'],
            'dbId' => $r['id'],
            'booking_code' => $r['booking_code'],
            'customer_id' => $r['customer_id'] ?? null,
            'customerName' => $r['customer_name'] ?? 'Pelanggan',
            'customer_name' => $r['customer_name'] ?? 'Pelanggan',
            'organization' => $r['organization_name'] ?? 'Individu',
            'organization_name' => $r['organization_name'] ?? 'Individu',
            'whatsapp' => $r['whatsapp_number'] ?? '',
            'whatsapp_number' => $r['whatsapp_number'] ?? '',
            'email' => $r['customer_email'] ?? '',
            'eventType' => $r['event_type'] ?? 'Acara Event',
            'event_type' => $r['event_type'] ?? 'Acara Event',
            'eventName' => $r['event_name'] ?: ($r['event_type'] ?? 'Acara Event'),
            'event_name' => $r['event_name'] ?: ($r['event_type'] ?? 'Acara Event'),
            'startDate' => $r['start_date'],
            'start_date' => $r['start_date'],
            'endDate' => $r['end_date'] ?: $r['start_date'],
            'end_date' => $r['end_date'] ?: $r['start_date'],
            'eventTime' => $r['event_time'] ?: '-',
            'venue' => $r['venue_address'],
            'venue_address' => $r['venue_address'],
            'venueType' => $r['venue_type'] ?: 'Outdoor',
            'venue_type' => $r['venue_type'] ?: 'Outdoor',
            'guests' => (int)($r['estimated_guests'] ?? 0),
            'estimated_guests' => (int)($r['estimated_guests'] ?? 0),
            'powerWatt' => (int)($r['available_power_watt'] ?? 0),
            'available_power_watt' => (int)($r['available_power_watt'] ?? 0),
            'notes' => $r['notes'] ?? '',
            'status' => $r['status'] ?? 'Submitted',
            'source' => $r['source'] ?? 'WebForm',
            'created_at' => $r['created_at'] ?? null,
            'item_count' => count($items),
            'items' => $items,
            'syncedToDb' => true,
            'timeline' => [[
                'at' => $r['created_at'] ?? date('Y-m-d H:i'),
                'actor' => 'Database',
                'status' => $r['status'] ?? 'Submitted',
                'note' => 'Tercatat di MariaDB dhanis_pro',
            ]],
        ];
    }, $rows);
}

function ops_format_quotations(array $rows): array {
    return array_map(static function (array $r): array {
        return [
            'id' => $r['id'],
            'number' => $r['quotation_number'],
            'bookingId' => $r['booking_code'],
            'bookingDbId' => $r['booking_id'],
            'customerName' => $r['customer_name'] ?? 'Pelanggan',
            'organization' => $r['organization_name'] ?? 'Individu',
            'eventName' => $r['event_name'] ?? $r['event_type'] ?? '',
            'startDate' => $r['start_date'] ?? '',
            'endDate' => $r['end_date'] ?? '',
            'version' => (int)$r['version_no'],
            'items' => decode_json_col($r['items_snapshot_json']),
            'subtotal' => (float)$r['subtotal'],
            'additionalFees' => decode_json_col($r['additional_fees_json']),
            'discount' => (float)$r['discount_amount'],
            'discountReason' => $r['discount_reason'] ?? '',
            'grandTotal' => (float)$r['grand_total'],
            'dpPercent' => (int)$r['dp_percentage'],
            'validUntil' => $r['valid_until'],
            'terms' => $r['terms_text'] ?? '',
            'status' => $r['status'],
            'approvedAt' => $r['approved_at'],
            'createdAt' => $r['created_at'],
        ];
    }, $rows);
}

function ops_format_rental_orders(PDO $pdo, array $rows, bool $hidePrices = false): array {
    if ($rows === []) {
        return [];
    }
    $roIds = array_map(static fn(array $r): string => (string)$r['id'], $rows);
    $ph = implode(',', array_fill(0, count($roIds), '?'));
    $itStmt = $pdo->prepare(
        "SELECT roi.*, e.slug
         FROM rental_order_items roi
         LEFT JOIN equipment e ON e.id = roi.equipment_id
         WHERE roi.rental_order_id IN ({$ph})"
    );
    $itStmt->execute($roIds);
    $itemsByRo = [];
    foreach ($itStmt->fetchAll() as $it) {
        $itemsByRo[(string)$it['rental_order_id']][] = [
            'id' => $it['id'],
            'equipmentId' => $it['slug'] ?: $it['equipment_id'],
            'dbEquipmentId' => $it['equipment_id'],
            'sku' => $it['sku_snapshot'],
            'name' => $it['name_snapshot'],
            'qty' => (int)$it['qty'],
            'duration' => (int)$it['duration_units'],
            'unitPrice' => $hidePrices ? 0.0 : (float)$it['unit_price_snapshot'],
            'lineSubtotal' => $hidePrices ? 0.0 : (float)$it['line_subtotal'],
            'dispatchedQty' => (int)$it['dispatched_qty'],
            'returnedQty' => (int)$it['returned_qty'],
            'returnCondition' => $it['return_condition'],
        ];
    }

    $avStmt = $pdo->prepare(
        "SELECT ea.*, e.slug, e.sku, e.name AS equipment_name
         FROM equipment_availability ea
         LEFT JOIN equipment e ON e.id = ea.equipment_id
         WHERE ea.rental_order_id IN ({$ph})"
    );
    $avStmt->execute($roIds);
    $availByRo = [];
    foreach ($avStmt->fetchAll() as $av) {
        $availByRo[(string)$av['rental_order_id']][] = [
            'equipmentId' => $av['slug'] ?: $av['equipment_id'],
            'sku' => $av['sku'] ?? '',
            'name' => $av['equipment_name'] ?? '',
            'startDate' => $av['start_date'],
            'endDate' => $av['end_date'],
            'qty' => (int)$av['allocated_qty'],
            'status' => $av['allocation_status'],
        ];
    }

    return array_map(static function (array $r) use ($itemsByRo, $availByRo, $hidePrices): array {
        $roItems = $itemsByRo[(string)$r['id']] ?? [];
        $returnConds = [];
        foreach ($roItems as $it) {
            if (!empty($it['returnCondition'])) {
                $returnConds[$it['equipmentId']] = $it['returnCondition'];
            }
        }
        return [
            'id' => $r['id'],
            'orderNumber' => $r['order_number'],
            'bookingId' => $r['booking_code'],
            'quotationNumber' => $r['quotation_number'] ?? null,
            'customerName' => $r['customer_name'] ?? 'Pelanggan',
            'organization' => $r['organization_name'] ?? 'Individu',
            'whatsapp' => $r['whatsapp_number'] ?? '',
            'eventName' => $r['event_name'] ?? '',
            'eventType' => $r['event_type'] ?? '',
            'startDate' => $r['start_date'] ?? '',
            'endDate' => $r['end_date'] ?? ($r['start_date'] ?? ''),
            'eventTime' => $r['event_time'] ?? '-',
            'venue' => $r['venue_address'] ?? '',
            'venueType' => $r['venue_type'] ?? 'Outdoor',
            'status' => $r['status'],
            'subtotal' => $hidePrices ? 0.0 : (float)$r['subtotal'],
            'additionalFeesTotal' => $hidePrices ? 0.0 : (float)$r['additional_fees_total'],
            'discount' => $hidePrices ? 0.0 : (float)$r['discount_amount'],
            'grandTotal' => $hidePrices ? 0.0 : (float)$r['grand_total'],
            'confirmedAt' => $r['confirmed_at'],
            'prepChecked' => decode_json_col($r['prep_checked_json']),
            'dispatchedAt' => $r['dispatched_at'],
            'returnedAt' => $r['returned_at'],
            'items' => $roItems,
            'allocations' => $availByRo[(string)$r['id']] ?? [],
            'returnConditions' => $returnConds,
        ];
    }, $rows);
}

function ops_format_invoices(array $rows): array {
    return array_map(static function (array $r): array {
        return [
            'id' => $r['id'],
            'number' => $r['invoice_number'],
            'orderNumber' => $r['order_number'],
            'bookingId' => $r['booking_code'],
            'customerName' => $r['customer_name'] ?? 'Pelanggan',
            'organization' => $r['organization_name'] ?? 'Individu',
            'eventName' => $r['event_name'] ?? '',
            'type' => $r['invoice_type'],
            'totalAmount' => (float)$r['total_amount'],
            'dpRequired' => (float)$r['dp_required_amount'],
            'verifiedPaid' => (float)$r['verified_paid_amount'],
            'remainingAmount' => (float)$r['remaining_amount'],
            'paymentStatus' => $r['payment_status'],
            'dueDate' => $r['due_date'],
            'issuedAt' => $r['issued_at'],
        ];
    }, $rows);
}

function ops_format_payments(array $rows): array {
    return array_map(static function (array $r): array {
        $hasProof = !empty($r['proof_file_url']);
        return [
            'id' => $r['id'],
            'code' => $r['payment_code'],
            'receiptNumber' => $r['receipt_number'],
            'invoiceNumber' => $r['invoice_number'],
            'orderNumber' => $r['order_number'] ?? '',
            'bookingId' => $r['booking_code'] ?? '',
            'customerName' => $r['customer_name'] ?? 'Pelanggan',
            'stage' => $r['payment_stage'],
            'amount' => (float)$r['amount'],
            'date' => $r['payment_date'],
            'method' => $r['payment_method'],
            'reference' => $r['reference_no'],
            'hasProof' => $hasProof,
            'proofUrl' => $hasProof ? ('./api/v1/payments/' . rawurlencode((string)$r['payment_code']) . '/proof') : null,
            'status' => $r['verification_status'],
            'verifiedAt' => $r['verified_at'],
            'note' => $r['notes'] ?? '',
        ];
    }, $rows);
}

function ops_validate_and_store_proof(array $fileInfo): string {
    if (($fileInfo['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        json_err('UPLOAD_ERROR', 'Gagal mengunggah berkas bukti pembayaran. Pastikan ukuran <= 5 MB.', 422);
    }
    $size = (int)($fileInfo['size'] ?? 0);
    if ($size <= 0 || $size > 5 * 1024 * 1024) {
        json_err('INVALID_FILE_SIZE', 'Ukuran bukti pembayaran harus antara 1 byte sampai 5 MB.', 422);
    }
    $tmpPath = (string)($fileInfo['tmp_name'] ?? '');
    if ($tmpPath === '' || !is_file($tmpPath)) {
        json_err('UPLOAD_ERROR', 'Berkas sementara upload tidak ditemukan.', 422);
    }

    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime = $finfo ? (string)finfo_file($finfo, $tmpPath) : '';
    if ($finfo) {
        finfo_close($finfo);
    }
    $allowed = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'application/pdf' => 'pdf',
    ];
    if (!isset($allowed[$mime])) {
        json_err('INVALID_PROOF_FILE', 'Format bukti pembayaran harus JPG, PNG, WebP, atau PDF yang valid.', 422, ['detected_mime' => $mime]);
    }

    $dir = ensure_storage_dir('uploads/payments');
    $safeName = uuidv4() . '.' . $allowed[$mime];
    $destPath = $dir . DIRECTORY_SEPARATOR . $safeName;
    $moved = is_uploaded_file($tmpPath) ? move_uploaded_file($tmpPath, $destPath) : rename($tmpPath, $destPath);
    if (!$moved) {
        json_err('STORAGE_WRITE_FAILED', 'Gagal menyimpan berkas bukti pembayaran ke penyimpanan aman.', 500);
    }
    return 'storage/uploads/payments/' . $safeName;
}

function ops_recalculate_invoice_totals(PDO $pdo, string $invoiceId): array {
    $invStmt = $pdo->prepare('SELECT id, invoice_number, total_amount FROM invoices WHERE id = :id FOR UPDATE');
    $invStmt->execute([':id' => $invoiceId]);
    $inv = $invStmt->fetch();
    if (!$inv) {
        json_err('INVOICE_NOT_FOUND', 'Invoice tidak ditemukan.', 404);
    }
    $sumStmt = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE invoice_id = :iid AND verification_status = 'Verified'");
    $sumStmt->execute([':iid' => $invoiceId]);
    $verifiedPaid = (float)$sumStmt->fetchColumn();
    $total = (float)$inv['total_amount'];
    $remaining = max(0.0, $total - $verifiedPaid);
    $status = $verifiedPaid <= 0.0 ? 'Unpaid' : ($remaining <= 0.01 ? 'Paid' : 'Partially Paid');
    $pdo->prepare('UPDATE invoices SET verified_paid_amount = :vp, remaining_amount = :rem, payment_status = :st WHERE id = :id')
        ->execute([
            ':vp' => $verifiedPaid,
            ':rem' => $remaining,
            ':st' => $status,
            ':id' => $invoiceId,
        ]);
    return [
        'verifiedPaid' => $verifiedPaid,
        'remainingAmount' => $remaining,
        'paymentStatus' => $status,
    ];
}

function ops_handle_my_bookings(PDO $pdo): never {
    $user = require_auth_roles(['customer', 'admin', 'staff', 'owner']);
    $stmt = $pdo->prepare(
        "SELECT b.id, b.booking_code, b.customer_id, b.event_type, b.event_name, b.start_date, b.end_date,
                b.event_time, b.venue_address, b.venue_type, b.estimated_guests, b.available_power_watt,
                b.notes, b.status, b.source, b.created_at,
                c.full_name AS customer_name, c.organization_name, c.whatsapp_number, c.email AS customer_email
         FROM bookings b
         INNER JOIN customers c ON c.id = b.customer_id
         WHERE b.deleted_at IS NULL
           AND (c.user_id = :uid OR (c.email IS NOT NULL AND LOWER(c.email) = :email))
         ORDER BY b.created_at DESC
         LIMIT 50"
    );
    $stmt->execute([':uid' => $user['id'], ':email' => strtolower($user['email'])]);
    $bookings = ops_format_bookings($pdo, $stmt->fetchAll(), false);

    $bookingDbIds = array_map(static fn(array $b): string => (string)$b['dbId'], $bookings);
    $quotations = [];
    $rentalOrders = [];
    $invoices = [];
    $payments = [];

    if ($bookingDbIds !== []) {
        $ph = implode(',', array_fill(0, count($bookingDbIds), '?'));
        $qStmt = $pdo->prepare(
            "SELECT q.*, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date,
                    c.full_name AS customer_name, c.organization_name
             FROM quotations q
             INNER JOIN bookings b ON b.id = q.booking_id
             INNER JOIN customers c ON c.id = q.customer_id
             WHERE q.booking_id IN ({$ph})
             ORDER BY q.created_at DESC"
        );
        $qStmt->execute($bookingDbIds);
        $quotations = ops_format_quotations($qStmt->fetchAll());

        $roStmt = $pdo->prepare(
            "SELECT ro.*, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date,
                    b.event_time, b.venue_address, b.venue_type,
                    q.quotation_number, c.full_name AS customer_name, c.organization_name, c.whatsapp_number
             FROM rental_orders ro
             INNER JOIN bookings b ON b.id = ro.booking_id
             INNER JOIN customers c ON c.id = ro.customer_id
             LEFT JOIN quotations q ON q.id = ro.quotation_id
             WHERE ro.booking_id IN ({$ph})
             ORDER BY ro.confirmed_at DESC"
        );
        $roStmt->execute($bookingDbIds);
        $rentalOrders = ops_format_rental_orders($pdo, $roStmt->fetchAll(), false);

        $invStmt = $pdo->prepare(
            "SELECT i.*, ro.order_number, b.booking_code, b.event_name,
                    c.full_name AS customer_name, c.organization_name
             FROM invoices i
             INNER JOIN rental_orders ro ON ro.id = i.rental_order_id
             INNER JOIN bookings b ON b.id = ro.booking_id
             INNER JOIN customers c ON c.id = i.customer_id
             WHERE ro.booking_id IN ({$ph})
             ORDER BY i.issued_at DESC"
        );
        $invStmt->execute($bookingDbIds);
        $invoices = ops_format_invoices($invStmt->fetchAll());

        $payStmt = $pdo->prepare(
            "SELECT p.*, i.invoice_number, ro.order_number, b.booking_code, c.full_name AS customer_name
             FROM payments p
             INNER JOIN invoices i ON i.id = p.invoice_id
             INNER JOIN rental_orders ro ON ro.id = i.rental_order_id
             INNER JOIN bookings b ON b.id = ro.booking_id
             INNER JOIN customers c ON c.id = i.customer_id
             WHERE ro.booking_id IN ({$ph})
             ORDER BY p.created_at DESC"
        );
        $payStmt->execute($bookingDbIds);
        $payments = ops_format_payments($payStmt->fetchAll());
    }

    json_ok($bookings, [
        'total' => count($bookings),
        'quotations' => $quotations,
        'rental_orders' => $rentalOrders,
        'invoices' => $invoices,
        'payments' => $payments,
    ]);
}

function ops_handle_list_bookings(PDO $pdo): never {
    $user = require_auth_roles(['admin', 'staff', 'owner']);
    $hidePrices = $user['role'] === 'staff';
    $stmt = $pdo->query(
        "SELECT b.id, b.booking_code, b.customer_id, b.event_type, b.event_name, b.start_date, b.end_date,
                b.event_time, b.venue_address, b.venue_type, b.estimated_guests, b.available_power_watt, b.notes,
                b.status, b.source, b.created_at,
                c.full_name AS customer_name, c.organization_name, c.whatsapp_number, c.email AS customer_email
         FROM bookings b
         INNER JOIN customers c ON c.id = b.customer_id
         WHERE b.deleted_at IS NULL
         ORDER BY b.created_at DESC
         LIMIT 100"
    );
    $bookings = ops_format_bookings($pdo, $stmt->fetchAll(), $hidePrices);
    json_ok($bookings, ['total' => count($bookings)]);
}

function ops_handle_internal_workspace(PDO $pdo): never {
    $user = require_auth_roles(['admin', 'staff', 'owner']);
    $isStaff = $user['role'] === 'staff';
    $isOwner = $user['role'] === 'owner';

    $equipment = ops_fetch_equipment_list($pdo, true, $isStaff);

    $bkStmt = $pdo->query(
        "SELECT b.id, b.booking_code, b.customer_id, b.event_type, b.event_name, b.start_date, b.end_date,
                b.event_time, b.venue_address, b.venue_type, b.estimated_guests, b.available_power_watt, b.notes,
                b.status, b.source, b.created_at,
                c.full_name AS customer_name, c.organization_name, c.whatsapp_number, c.email AS customer_email
         FROM bookings b
         INNER JOIN customers c ON c.id = b.customer_id
         WHERE b.deleted_at IS NULL
         ORDER BY b.created_at DESC
         LIMIT 100"
    );
    $bookings = ops_format_bookings($pdo, $bkStmt->fetchAll(), $isStaff);

    $roStmt = $pdo->query(
        "SELECT ro.*, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date,
                b.event_time, b.venue_address, b.venue_type,
                q.quotation_number, c.full_name AS customer_name, c.organization_name, c.whatsapp_number
         FROM rental_orders ro
         INNER JOIN bookings b ON b.id = ro.booking_id
         INNER JOIN customers c ON c.id = ro.customer_id
         LEFT JOIN quotations q ON q.id = ro.quotation_id
         ORDER BY ro.confirmed_at DESC
         LIMIT 100"
    );
    $rentalOrders = ops_format_rental_orders($pdo, $roStmt->fetchAll(), $isStaff);

    $mntStmt = $pdo->query(
        "SELECT m.*, e.slug AS equipment_slug, e.sku, e.name AS equipment_name, ro.order_number
         FROM maintenance_records m
         INNER JOIN equipment e ON e.id = m.equipment_id
         LEFT JOIN rental_orders ro ON ro.id = m.rental_order_id
         ORDER BY m.started_at DESC
         LIMIT 100"
    );
    $maintenance = array_map(static function (array $m): array {
        return [
            'id' => $m['id'],
            'equipmentId' => $m['equipment_slug'],
            'sku' => $m['sku'],
            'equipmentName' => $m['equipment_name'],
            'orderNumber' => $m['order_number'],
            'qty' => (int)$m['affected_qty'],
            'issue' => $m['issue_description'],
            'status' => $m['maintenance_status'],
            'startedAt' => $m['started_at'],
            'resolvedAt' => $m['resolved_at'],
        ];
    }, $mntStmt->fetchAll());

    $quotations = [];
    $invoices = [];
    $payments = [];
    $customers = [];
    $auditLogs = [];
    $users = [];

    if (!$isStaff) {
        $qStmt = $pdo->query(
            "SELECT q.*, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date,
                    c.full_name AS customer_name, c.organization_name
             FROM quotations q
             INNER JOIN bookings b ON b.id = q.booking_id
             INNER JOIN customers c ON c.id = q.customer_id
             ORDER BY q.created_at DESC
             LIMIT 100"
        );
        $quotations = ops_format_quotations($qStmt->fetchAll());

        $invStmt = $pdo->query(
            "SELECT i.*, ro.order_number, b.booking_code, b.event_name,
                    c.full_name AS customer_name, c.organization_name
             FROM invoices i
             INNER JOIN rental_orders ro ON ro.id = i.rental_order_id
             INNER JOIN bookings b ON b.id = ro.booking_id
             INNER JOIN customers c ON c.id = i.customer_id
             ORDER BY i.issued_at DESC
             LIMIT 100"
        );
        $invoices = ops_format_invoices($invStmt->fetchAll());

        $payStmt = $pdo->query(
            "SELECT p.*, i.invoice_number, ro.order_number, b.booking_code, c.full_name AS customer_name
             FROM payments p
             INNER JOIN invoices i ON i.id = p.invoice_id
             INNER JOIN rental_orders ro ON ro.id = i.rental_order_id
             INNER JOIN bookings b ON b.id = ro.booking_id
             INNER JOIN customers c ON c.id = i.customer_id
             ORDER BY p.created_at DESC
             LIMIT 150"
        );
        $payments = ops_format_payments($payStmt->fetchAll());

        $custStmt = $pdo->query(
            "SELECT c.id, c.full_name, c.organization_name, c.whatsapp_number, c.email, c.status,
                    COUNT(b.id) AS booking_count, MAX(b.start_date) AS latest_event_date
             FROM customers c
             LEFT JOIN bookings b ON b.customer_id = c.id AND b.deleted_at IS NULL
             WHERE c.deleted_at IS NULL
             GROUP BY c.id
             ORDER BY c.created_at DESC
             LIMIT 100"
        );
        $customers = array_map(static fn(array $c): array => [
            'id' => $c['id'],
            'name' => $c['full_name'],
            'organization' => $c['organization_name'] ?: 'Individu',
            'whatsapp' => $c['whatsapp_number'],
            'email' => $c['email'] ?: '',
            'status' => $c['status'],
            'bookingCount' => (int)$c['booking_count'],
            'latestEventDate' => $c['latest_event_date'],
        ], $custStmt->fetchAll());

        $auditStmt = $pdo->query(
            "SELECT a.id, a.actor_role, a.action, a.entity_type, a.entity_id, a.new_values_json, a.created_at,
                    COALESCE(s.full_name, c.full_name, u.email, a.actor_role) AS actor_name
             FROM audit_logs a
             LEFT JOIN users u ON u.id = a.actor_user_id
             LEFT JOIN staff s ON s.user_id = u.id
             LEFT JOIN customers c ON c.user_id = u.id
             ORDER BY a.id DESC
             LIMIT 60"
        );
        $auditLogs = array_map(static fn(array $a): array => [
            'id' => (int)$a['id'],
            'at' => $a['created_at'],
            'actor' => $a['actor_name'],
            'role' => $a['actor_role'],
            'action' => $a['action'],
            'entityType' => $a['entity_type'],
            'entityId' => $a['entity_id'],
            'detail' => trim(($a['entity_type'] ?? '') . ' ' . ($a['entity_id'] ?? '') . ($a['new_values_json'] ? ' ' . $a['new_values_json'] : '')),
        ], $auditStmt->fetchAll());
    }

    if ($isOwner) {
        $uStmt = $pdo->query(
            "SELECT u.id, u.email, u.phone, u.is_active, u.last_login_at, u.created_at,
                    r.code AS role_code, r.name AS role_name,
                    COALESCE(s.full_name, c.full_name, u.email) AS full_name,
                    COALESCE(s.job_function, c.organization_name, r.name) AS unit_label
             FROM users u
             INNER JOIN roles r ON r.id = u.role_id
             LEFT JOIN staff s ON s.user_id = u.id AND s.deleted_at IS NULL
             LEFT JOIN customers c ON c.user_id = u.id AND c.deleted_at IS NULL
             WHERE u.deleted_at IS NULL
             ORDER BY r.id ASC, u.created_at ASC"
        );
        $users = array_map(static fn(array $u): array => [
            'id' => $u['id'],
            'email' => $u['email'],
            'phone' => $u['phone'] ?: '',
            'name' => $u['full_name'],
            'role' => $u['role_code'],
            'roleName' => $u['role_name'],
            'unit' => $u['unit_label'],
            'active' => (int)$u['is_active'] === 1,
            'lastLoginAt' => $u['last_login_at'],
        ], $uStmt->fetchAll());
    }

    json_ok([
        'role' => $user['role'],
        'equipment' => $equipment,
        'bookings' => $bookings,
        'quotations' => $quotations,
        'rentalOrders' => $rentalOrders,
        'invoices' => $invoices,
        'payments' => $payments,
        'maintenanceRecords' => $maintenance,
        'customers' => $customers,
        'auditLogs' => $auditLogs,
        'users' => $users,
    ]);
}

function ops_handle_create_quotation(PDO $pdo): never {
    $actor = require_auth_roles(['admin', 'owner']);
    verify_csrf_header();
    $body = read_json_body(32768);

    $bookingCode = strtoupper(trim((string)($body['booking_code'] ?? '')));
    if ($bookingCode === '') {
        json_err('VALIDATION_ERROR', 'booking_code wajib diisi.', 422);
    }

    $bkStmt = $pdo->prepare('SELECT * FROM bookings WHERE booking_code = :c AND deleted_at IS NULL LIMIT 1');
    $bkStmt->execute([':c' => $bookingCode]);
    $bk = $bkStmt->fetch();
    if (!$bk) {
        json_err('BOOKING_NOT_FOUND', "Permintaan sewa {$bookingCode} tidak ditemukan.", 404);
    }

    $itemsMap = ops_fetch_booking_items_map($pdo, [(string)$bk['id']]);
    $bkItems = $itemsMap[(string)$bk['id']] ?? [];
    if ($bkItems === []) {
        json_err('EMPTY_BOOKING_ITEMS', 'Permintaan sewa tidak memiliki item peralatan untuk dibuatkan quotation.', 422);
    }

    $subtotal = 0.0;
    $snapshot = [];
    foreach ($bkItems as $it) {
        $line = (float)$it['unitPrice'] * (int)$it['qty'] * (int)$it['duration'];
        $subtotal += $line;
        $snapshot[] = [
            'equipmentId' => $it['equipmentId'],
            'sku' => $it['sku'],
            'name' => $it['name'],
            'qty' => (int)$it['qty'],
            'duration' => (int)$it['duration'],
            'unitPrice' => (float)$it['unitPrice'],
        ];
    }

    $feeLabel = mb_substr(trim((string)($body['fee_label'] ?? 'Transportasi & Instalasi DIY')), 0, 120);
    $feeAmount = max(0.0, (float)($body['fee_amount'] ?? 0));
    $discount = max(0.0, (float)($body['discount'] ?? 0));
    $discountReason = mb_substr(trim((string)($body['discount_reason'] ?? '')), 0, 200);
    if ($discount > 0 && $discountReason === '') {
        json_err('DISCOUNT_REASON_REQUIRED', 'Alasan diskon wajib diisi apabila potongan harga lebih dari Rp 0.', 422);
    }
    $additionalFees = $feeAmount > 0 ? [['label' => $feeLabel ?: 'Biaya Tambahan', 'amount' => $feeAmount]] : [];
    $grandTotal = max(0.0, $subtotal + $feeAmount - $discount);
    $dpPercent = min(100, max(10, (int)($body['dp_percent'] ?? 40)));
    $validUntil = trim((string)($body['valid_until'] ?? date('Y-m-d', strtotime('+5 days'))));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $validUntil)) {
        $validUntil = date('Y-m-d', strtotime('+5 days'));
    }
    $terms = mb_substr(trim((string)($body['terms_text'] ?? 'Harga mencakup instalasi, pengujian audio/visual, operator standby, dan bongkar pasca acara. DP diperlukan untuk penguncian jadwal.')), 0, 1500);

    $pdo->beginTransaction();
    try {
        $verStmt = $pdo->prepare('SELECT COALESCE(MAX(version_no), 0) FROM quotations WHERE booking_id = :bid');
        $verStmt->execute([':bid' => $bk['id']]);
        $versionNo = (int)$verStmt->fetchColumn() + 1;

        $qtNumber = next_doc_number($pdo, 'quotations', 'quotation_number', 'QT');
        $qtId = uuidv4();
        $pdo->prepare(
            'INSERT INTO quotations
             (id, quotation_number, booking_id, customer_id, version_no, items_snapshot_json, subtotal, additional_fees_json, discount_amount, discount_reason, grand_total, dp_percentage, valid_until, terms_text, status, created_by)
             VALUES (:id, :num, :bid, :cid, :ver, :items, :sub, :fees, :disc, :dres, :gt, :dp, :vu, :terms, :st, :cb)'
        )->execute([
            ':id' => $qtId,
            ':num' => $qtNumber,
            ':bid' => $bk['id'],
            ':cid' => $bk['customer_id'],
            ':ver' => $versionNo,
            ':items' => json_encode($snapshot, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            ':sub' => $subtotal,
            ':fees' => json_encode($additionalFees, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            ':disc' => $discount,
            ':dres' => $discountReason,
            ':gt' => $grandTotal,
            ':dp' => $dpPercent,
            ':vu' => $validUntil,
            ':terms' => $terms,
            ':st' => 'Sent',
            ':cb' => $actor['id'],
        ]);

        $pdo->prepare("UPDATE bookings SET status = 'Quotation Sent' WHERE id = :bid")->execute([':bid' => $bk['id']]);
        write_audit_log($pdo, $actor, 'CREATE_QUOTATION', 'quotations', $qtNumber, null, [
            'booking_code' => $bookingCode,
            'grand_total' => $grandTotal,
            'version' => $versionNo,
        ]);

        $pdo->commit();
        json_ok([
            'id' => $qtId,
            'number' => $qtNumber,
            'bookingId' => $bookingCode,
            'version' => $versionNo,
            'subtotal' => $subtotal,
            'additionalFees' => $additionalFees,
            'discount' => $discount,
            'grandTotal' => $grandTotal,
            'dpPercent' => $dpPercent,
            'validUntil' => $validUntil,
            'status' => 'Sent',
        ], [], 201);
    } catch (Throwable $err) {
        $pdo->rollBack();
        throw $err;
    }
}

function ops_handle_approve_quotation(PDO $pdo, string $quotationNumber): never {
    $actor = require_auth_roles(['customer', 'admin', 'owner']);
    verify_csrf_header();

    $stmt = $pdo->prepare(
        "SELECT q.*, b.booking_code, b.status AS booking_status, c.user_id AS owner_user_id, c.email AS owner_email
         FROM quotations q
         INNER JOIN bookings b ON b.id = q.booking_id
         INNER JOIN customers c ON c.id = q.customer_id
         WHERE q.quotation_number = :num
         LIMIT 1"
    );
    $stmt->execute([':num' => $quotationNumber]);
    $qt = $stmt->fetch();
    if (!$qt) {
        json_err('QUOTATION_NOT_FOUND', "Quotation {$quotationNumber} tidak ditemukan.", 404);
    }

    if ($actor['role'] === 'customer') {
        $ownsById = !empty($qt['owner_user_id']) && $qt['owner_user_id'] === $actor['id'];
        $ownsByEmail = !empty($qt['owner_email']) && strtolower((string)$qt['owner_email']) === strtolower((string)$actor['email']);
        if (!$ownsById && !$ownsByEmail) {
            json_err('FORBIDDEN', 'Anda tidak memiliki izin menyetujui quotation pelanggan lain.', 403);
        }
    }

    if ($qt['status'] === 'Approved') {
        json_ok(['number' => $quotationNumber, 'bookingId' => $qt['booking_code'], 'status' => 'Approved']);
    }
    if (!in_array($qt['status'], ['Sent', 'Draft'], true)) {
        json_err('INVALID_STATE', "Quotation berstatus {$qt['status']} tidak dapat disetujui.", 422);
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE quotations SET status = 'Approved', approved_at = NOW() WHERE id = :id")
            ->execute([':id' => $qt['id']]);
        if (!in_array($qt['booking_status'], ['Confirmed', 'In Progress', 'Completed'], true)) {
            $pdo->prepare("UPDATE bookings SET status = 'Approved' WHERE id = :bid")
                ->execute([':bid' => $qt['booking_id']]);
        }
        write_audit_log($pdo, $actor, 'APPROVE_QUOTATION', 'quotations', $quotationNumber, ['status' => $qt['status']], ['status' => 'Approved', 'booking_code' => $qt['booking_code']]);
        $pdo->commit();
        json_ok([
            'number' => $quotationNumber,
            'bookingId' => $qt['booking_code'],
            'status' => 'Approved',
        ]);
    } catch (Throwable $err) {
        $pdo->rollBack();
        throw $err;
    }
}

function ops_handle_create_rental_order(PDO $pdo): never {
    $actor = require_auth_roles(['admin', 'owner']);
    verify_csrf_header();
    $body = read_json_body(16384);

    $bookingCode = strtoupper(trim((string)($body['booking_code'] ?? '')));
    if ($bookingCode === '') {
        json_err('VALIDATION_ERROR', 'booking_code wajib diisi.', 422);
    }

    $pdo->beginTransaction();
    try {
        $bkStmt = $pdo->prepare('SELECT * FROM bookings WHERE booking_code = :c AND deleted_at IS NULL FOR UPDATE');
        $bkStmt->execute([':c' => $bookingCode]);
        $bk = $bkStmt->fetch();
        if (!$bk) {
            $pdo->rollBack();
            json_err('BOOKING_NOT_FOUND', "Permintaan {$bookingCode} tidak ditemukan.", 404);
        }

        $dupRo = $pdo->prepare('SELECT order_number FROM rental_orders WHERE booking_id = :bid LIMIT 1');
        $dupRo->execute([':bid' => $bk['id']]);
        $existingRo = $dupRo->fetchColumn();
        if ($existingRo !== false) {
            $pdo->rollBack();
            json_err('ALREADY_CONFIRMED', "Permintaan {$bookingCode} sudah terkonfirmasi sebagai {$existingRo}.", 409);
        }

        $qtStmt = $pdo->prepare(
            "SELECT * FROM quotations WHERE booking_id = :bid AND status = 'Approved' ORDER BY version_no DESC LIMIT 1"
        );
        $qtStmt->execute([':bid' => $bk['id']]);
        $qt = $qtStmt->fetch();
        if (!$qt && $bk['status'] !== 'Approved') {
            $pdo->rollBack();
            json_err('QUOTATION_NOT_APPROVED', 'Konfirmasi pesanan & kunci stok hanya dapat dilakukan setelah Quotation berstatus Approved.', 422);
        }

        $itemsStmt = $pdo->prepare('SELECT * FROM booking_items WHERE booking_id = :bid');
        $itemsStmt->execute([':bid' => $bk['id']]);
        $bkItems = $itemsStmt->fetchAll();
        if ($bkItems === []) {
            $pdo->rollBack();
            json_err('EMPTY_BOOKING_ITEMS', 'Tidak ada peralatan yang bisa dikunci untuk permintaan ini.', 422);
        }

        $startDate = (string)$bk['start_date'];
        $endDate = (string)($bk['end_date'] ?: $bk['start_date']);
        $eqLockStmt = $pdo->prepare('SELECT * FROM equipment WHERE id = :eid AND deleted_at IS NULL FOR UPDATE');
        $allocSumStmt = $pdo->prepare(
            "SELECT COALESCE(SUM(allocated_qty), 0)
             FROM equipment_availability
             WHERE equipment_id = :eid
               AND allocation_status IN ('Locked', 'Dispatched')
               AND NOT (end_date < :s OR start_date > :e)"
        );

        $resolvedItems = [];
        $conflicts = [];
        $subtotal = 0.0;

        foreach ($bkItems as $it) {
            if (empty($it['equipment_id'])) {
                continue;
            }
            $eqLockStmt->execute([':eid' => $it['equipment_id']]);
            $eq = $eqLockStmt->fetch();
            if (!$eq) {
                continue;
            }
            $allocSumStmt->execute([':eid' => $eq['id'], ':s' => $startDate, ':e' => $endDate]);
            $booked = (int)$allocSumStmt->fetchColumn();
            $available = max(
                0,
                (int)$eq['total_units'] - (int)$eq['maintenance_units'] - (int)$eq['damaged_units'] - (int)$eq['buffer_units'] - $booked
            );
            $qty = max(1, (int)$it['requested_qty']);
            $dur = max(1, (int)$it['duration_units']);
            if ($available < $qty) {
                $conflicts[] = [
                    'sku' => $eq['sku'],
                    'name' => $eq['name'],
                    'requested' => $qty,
                    'available' => $available,
                ];
            }
            $unitPrice = (float)$eq['unit_price'];
            $lineSub = $unitPrice * $qty * $dur;
            $subtotal += $lineSub;
            $resolvedItems[] = [
                'eq' => $eq,
                'qty' => $qty,
                'duration' => $dur,
                'unitPrice' => $unitPrice,
                'lineSub' => $lineSub,
            ];
        }

        if ($conflicts !== []) {
            $pdo->rollBack();
            json_err(
                'INSUFFICIENT_STOCK',
                'Stok tidak mencukupi pada rentang tanggal acara (validasi deterministik BR-005).',
                409,
                ['conflicts' => $conflicts, 'date_range' => [$startDate, $endDate]]
            );
        }

        $feesTotal = 0.0;
        $discount = 0.0;
        $grandTotal = $subtotal;
        if ($qt) {
            $feesList = decode_json_col($qt['additional_fees_json']);
            foreach ($feesList as $f) {
                $feesTotal += (float)($f['amount'] ?? 0);
            }
            $discount = (float)$qt['discount_amount'];
            $subtotal = (float)$qt['subtotal'];
            $grandTotal = (float)$qt['grand_total'];
        }

        $roId = uuidv4();
        $roNumber = next_doc_number($pdo, 'rental_orders', 'order_number', 'RO');
        $pdo->prepare(
            'INSERT INTO rental_orders
             (id, order_number, booking_id, quotation_id, customer_id, status, subtotal, additional_fees_total, discount_amount, grand_total, confirmed_by, confirmed_at, prep_checked_json)
             VALUES (:id, :num, :bid, :qid, :cid, :st, :sub, :fees, :disc, :gt, :cb, NOW(), :prep)'
        )->execute([
            ':id' => $roId,
            ':num' => $roNumber,
            ':bid' => $bk['id'],
            ':qid' => $qt ? $qt['id'] : null,
            ':cid' => $bk['customer_id'],
            ':st' => 'Confirmed',
            ':sub' => $subtotal,
            ':fees' => $feesTotal,
            ':disc' => $discount,
            ':gt' => $grandTotal,
            ':cb' => $actor['id'],
            ':prep' => '[]',
        ]);

        $roiIns = $pdo->prepare(
            'INSERT INTO rental_order_items
             (id, rental_order_id, equipment_id, sku_snapshot, name_snapshot, specs_snapshot_json, qty, duration_units, unit_price_snapshot, line_subtotal)
             VALUES (:id, :roid, :eid, :sku, :name, :specs, :qty, :dur, :up, :ls)'
        );
        $availIns = $pdo->prepare(
            'INSERT INTO equipment_availability
             (id, equipment_id, rental_order_id, start_date, end_date, allocated_qty, allocation_status)
             VALUES (:id, :eid, :roid, :sd, :ed, :qty, :st)'
        );

        foreach ($resolvedItems as $ri) {
            $eq = $ri['eq'];
            $roiIns->execute([
                ':id' => uuidv4(),
                ':roid' => $roId,
                ':eid' => $eq['id'],
                ':sku' => $eq['sku'],
                ':name' => $eq['name'],
                ':specs' => $eq['specs_json'] ?? '[]',
                ':qty' => $ri['qty'],
                ':dur' => $ri['duration'],
                ':up' => $ri['unitPrice'],
                ':ls' => $ri['lineSub'],
            ]);
            $availIns->execute([
                ':id' => uuidv4(),
                ':eid' => $eq['id'],
                ':roid' => $roId,
                ':sd' => $startDate,
                ':ed' => $endDate,
                ':qty' => $ri['qty'],
                ':st' => 'Locked',
            ]);
        }

        $pdo->prepare("UPDATE bookings SET status = 'Confirmed' WHERE id = :bid")->execute([':bid' => $bk['id']]);
        write_audit_log($pdo, $actor, 'CONFIRM_ORDER_LOCK_STOCK', 'rental_orders', $roNumber, null, [
            'booking_code' => $bookingCode,
            'locked_items' => count($resolvedItems),
            'start_date' => $startDate,
            'end_date' => $endDate,
        ]);

        $pdo->commit();
        json_ok([
            'id' => $roId,
            'orderNumber' => $roNumber,
            'bookingId' => $bookingCode,
            'status' => 'Confirmed',
            'grandTotal' => $grandTotal,
            'lockedItems' => count($resolvedItems),
        ], [], 201);
    } catch (Throwable $err) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $err;
    }
}

function ops_handle_create_invoice(PDO $pdo): never {
    $actor = require_auth_roles(['admin', 'owner']);
    verify_csrf_header();
    $body = read_json_body(16384);

    $orderNumber = strtoupper(trim((string)($body['order_number'] ?? '')));
    if ($orderNumber === '') {
        json_err('VALIDATION_ERROR', 'order_number wajib diisi.', 422);
    }

    $roStmt = $pdo->prepare(
        "SELECT ro.*, b.start_date, b.booking_code, q.dp_percentage
         FROM rental_orders ro
         INNER JOIN bookings b ON b.id = ro.booking_id
         LEFT JOIN quotations q ON q.id = ro.quotation_id
         WHERE ro.order_number = :num
         LIMIT 1"
    );
    $roStmt->execute([':num' => $orderNumber]);
    $ro = $roStmt->fetch();
    if (!$ro) {
        json_err('ORDER_NOT_FOUND', "Rental Order {$orderNumber} tidak ditemukan.", 404);
    }

    $dupStmt = $pdo->prepare('SELECT invoice_number FROM invoices WHERE rental_order_id = :roid LIMIT 1');
    $dupStmt->execute([':roid' => $ro['id']]);
    $existingInv = $dupStmt->fetchColumn();
    if ($existingInv !== false) {
        json_err('INVOICE_ALREADY_EXISTS', "Invoice {$existingInv} sudah diterbitkan untuk {$orderNumber}.", 409);
    }

    $invType = in_array((string)($body['invoice_type'] ?? ''), ['DP', 'Pelunasan', 'Full'], true) ? (string)$body['invoice_type'] : 'DP';
    $total = (float)$ro['grand_total'];
    $dpPct = max(10, min(100, (int)($ro['dp_percentage'] ?? 40)));
    $dpRequired = round($total * ($dpPct / 100.0), 2);
    $dueDate = trim((string)($body['due_date'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $dueDate)) {
        $dueDate = (string)$ro['start_date'];
    }

    $pdo->beginTransaction();
    try {
        $invId = uuidv4();
        $invNumber = next_doc_number($pdo, 'invoices', 'invoice_number', 'INV');
        $pdo->prepare(
            'INSERT INTO invoices
             (id, invoice_number, rental_order_id, customer_id, invoice_type, total_amount, dp_required_amount, verified_paid_amount, remaining_amount, payment_status, due_date, issued_by)
             VALUES (:id, :num, :roid, :cid, :tp, :tot, :dp, 0.00, :rem, :st, :due, :ib)'
        )->execute([
            ':id' => $invId,
            ':num' => $invNumber,
            ':roid' => $ro['id'],
            ':cid' => $ro['customer_id'],
            ':tp' => $invType,
            ':tot' => $total,
            ':dp' => $dpRequired,
            ':rem' => $total,
            ':st' => 'Unpaid',
            ':due' => $dueDate,
            ':ib' => $actor['id'],
        ]);

        write_audit_log($pdo, $actor, 'ISSUE_INVOICE', 'invoices', $invNumber, null, [
            'order_number' => $orderNumber,
            'total_amount' => $total,
            'dp_required' => $dpRequired,
        ]);
        $pdo->commit();
        json_ok([
            'id' => $invId,
            'number' => $invNumber,
            'orderNumber' => $orderNumber,
            'bookingId' => $ro['booking_code'],
            'totalAmount' => $total,
            'dpRequired' => $dpRequired,
            'remainingAmount' => $total,
            'paymentStatus' => 'Unpaid',
            'dueDate' => $dueDate,
        ], [], 201);
    } catch (Throwable $err) {
        $pdo->rollBack();
        throw $err;
    }
}

function ops_handle_upload_payment_proof(PDO $pdo): never {
    $actor = require_auth_roles(['customer', 'admin', 'owner']);
    verify_csrf_header();

    if (empty($_FILES['proof_file']) || !is_array($_FILES['proof_file'])) {
        json_err('MISSING_PROOF_FILE', 'File bukti pembayaran (proof_file) wajib dilampirkan.', 422);
    }

    $invoiceNumber = strtoupper(trim((string)($_POST['invoice_number'] ?? '')));
    $paymentCode = strtoupper(trim((string)($_POST['payment_code'] ?? '')));
    if ($invoiceNumber === '' && $paymentCode === '') {
        json_err('VALIDATION_ERROR', 'invoice_number atau payment_code wajib diisi.', 422);
    }

    if ($paymentCode !== '') {
        $pStmt = $pdo->prepare(
            "SELECT p.*, i.invoice_number, c.user_id AS owner_user_id, c.email AS owner_email
             FROM payments p
             INNER JOIN invoices i ON i.id = p.invoice_id
             INNER JOIN customers c ON c.id = i.customer_id
             WHERE p.payment_code = :code
             LIMIT 1"
        );
        $pStmt->execute([':code' => $paymentCode]);
        $existing = $pStmt->fetch();
        if (!$existing) {
            json_err('PAYMENT_NOT_FOUND', "Pembayaran {$paymentCode} tidak ditemukan.", 404);
        }
        if ($actor['role'] === 'customer') {
            $owns = (!empty($existing['owner_user_id']) && $existing['owner_user_id'] === $actor['id'])
                || (!empty($existing['owner_email']) && strtolower((string)$existing['owner_email']) === strtolower((string)$actor['email']));
            if (!$owns) {
                json_err('FORBIDDEN', 'Anda tidak memiliki izin mengunggah bukti untuk transaksi lain.', 403);
            }
        }
        $storedPath = ops_validate_and_store_proof($_FILES['proof_file']);
        $pdo->prepare('UPDATE payments SET proof_file_url = :p WHERE id = :id')
            ->execute([':p' => $storedPath, ':id' => $existing['id']]);
        write_audit_log($pdo, $actor, 'UPLOAD_PAYMENT_PROOF', 'payments', $paymentCode, null, ['invoice_number' => $existing['invoice_number']]);
        json_ok([
            'code' => $paymentCode,
            'invoiceNumber' => $existing['invoice_number'],
            'proofUrl' => './api/v1/payments/' . rawurlencode($paymentCode) . '/proof',
            'status' => $existing['verification_status'],
        ], [], 201);
    }

    $invStmt = $pdo->prepare(
        "SELECT i.*, c.user_id AS owner_user_id, c.email AS owner_email
         FROM invoices i
         INNER JOIN customers c ON c.id = i.customer_id
         WHERE i.invoice_number = :num
         LIMIT 1"
    );
    $invStmt->execute([':num' => $invoiceNumber]);
    $inv = $invStmt->fetch();
    if (!$inv) {
        json_err('INVOICE_NOT_FOUND', "Invoice {$invoiceNumber} tidak ditemukan.", 404);
    }
    if ($actor['role'] === 'customer') {
        $owns = (!empty($inv['owner_user_id']) && $inv['owner_user_id'] === $actor['id'])
            || (!empty($inv['owner_email']) && strtolower((string)$inv['owner_email']) === strtolower((string)$actor['email']));
        if (!$owns) {
            json_err('FORBIDDEN', 'Anda tidak memiliki izin mengunggah bukti untuk invoice pelanggan lain.', 403);
        }
    }

    $amount = (float)($_POST['amount'] ?? 0);
    $remaining = (float)$inv['remaining_amount'];
    if ($amount <= 0 || $amount > $remaining + 0.01) {
        json_err('INVALID_AMOUNT', 'Nominal transfer harus lebih dari Rp 0 dan tidak melebihi sisa tagihan.', 422);
    }
    $refNo = mb_substr(trim((string)($_POST['reference_no'] ?? '')), 0, 120);
    if ($refNo === '') {
        json_err('VALIDATION_ERROR', 'Nomor referensi transfer wajib diisi.', 422);
    }
    $dupRef = $pdo->prepare('SELECT 1 FROM payments WHERE LOWER(reference_no) = :r LIMIT 1');
    $dupRef->execute([':r' => strtolower($refNo)]);
    if ($dupRef->fetchColumn() !== false) {
        json_err('DUPLICATE_REFERENCE', "Nomor referensi {$refNo} sudah pernah tercatat (anti duplikasi BR-016).", 409);
    }

    $stage = in_array((string)($_POST['stage'] ?? ''), ['DP', 'Pelunasan', 'Full'], true) ? (string)$_POST['stage'] : 'DP';
    $method = mb_substr(trim((string)($_POST['method'] ?? 'Transfer Bank')), 0, 64);
    $notes = mb_substr(trim((string)($_POST['notes'] ?? 'Bukti transfer diunggah oleh pelanggan, menunggu verifikasi Admin.')), 0, 500);

    $storedPath = ops_validate_and_store_proof($_FILES['proof_file']);
    $payId = uuidv4();
    $payCode = next_doc_number($pdo, 'payments', 'payment_code', 'PAY');

    $pdo->prepare(
        'INSERT INTO payments
         (id, payment_code, receipt_number, invoice_id, payment_stage, amount, payment_date, payment_method, reference_no, proof_file_url, verification_status, notes)
         VALUES (:id, :code, NULL, :iid, :st, :amt, :dt, :mth, :ref, :proof, :vs, :nt)'
    )->execute([
        ':id' => $payId,
        ':code' => $payCode,
        ':iid' => $inv['id'],
        ':st' => $stage,
        ':amt' => $amount,
        ':dt' => date('Y-m-d'),
        ':mth' => $method ?: 'Transfer Bank',
        ':ref' => $refNo,
        ':proof' => $storedPath,
        ':vs' => 'Pending',
        ':nt' => $notes,
    ]);

    write_audit_log($pdo, $actor, 'SUBMIT_PAYMENT_PROOF', 'payments', $payCode, null, [
        'invoice_number' => $invoiceNumber,
        'amount' => $amount,
        'reference_no' => $refNo,
    ]);

    json_ok([
        'id' => $payId,
        'code' => $payCode,
        'invoiceNumber' => $invoiceNumber,
        'stage' => $stage,
        'amount' => $amount,
        'reference' => $refNo,
        'status' => 'Pending',
        'proofUrl' => './api/v1/payments/' . rawurlencode($payCode) . '/proof',
    ], [], 201);
}

function ops_handle_serve_payment_proof(PDO $pdo, string $paymentCode): never {
    $actor = require_auth_roles(['customer', 'admin', 'owner']);
    $stmt = $pdo->prepare(
        "SELECT p.payment_code, p.proof_file_url, c.user_id AS owner_user_id, c.email AS owner_email
         FROM payments p
         INNER JOIN invoices i ON i.id = p.invoice_id
         INNER JOIN customers c ON c.id = i.customer_id
         WHERE p.payment_code = :code
         LIMIT 1"
    );
    $stmt->execute([':code' => $paymentCode]);
    $row = $stmt->fetch();
    if (!$row || empty($row['proof_file_url'])) {
        json_err('PROOF_NOT_FOUND', 'Bukti pembayaran tidak ditemukan.', 404);
    }

    if ($actor['role'] === 'customer') {
        $owns = (!empty($row['owner_user_id']) && $row['owner_user_id'] === $actor['id'])
            || (!empty($row['owner_email']) && strtolower((string)$row['owner_email']) === strtolower((string)$actor['email']));
        if (!$owns) {
            json_err('FORBIDDEN', 'Anda tidak memiliki akses melihat bukti pembayaran transaksi lain.', 403);
        }
    }

    $baseDir = realpath(dirname(__DIR__) . '/storage/uploads/payments');
    $rel = str_replace('\\', '/', (string)$row['proof_file_url']);
    $full = realpath(dirname(__DIR__) . '/' . ltrim($rel, '/'));
    if ($baseDir === false || $full === false || !str_starts_with($full, $baseDir) || !is_file($full)) {
        json_err('PROOF_NOT_FOUND', 'Berkas bukti pembayaran tidak tersedia di penyimpanan.', 404);
    }

    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime = $finfo ? (string)finfo_file($finfo, $full) : 'application/octet-stream';
    if ($finfo) {
        finfo_close($finfo);
    }
    $ext = pathinfo($full, PATHINFO_EXTENSION) ?: 'bin';

    header('Content-Type: ' . $mime);
    header('Content-Length: ' . (string)filesize($full));
    header('Content-Disposition: inline; filename="' . preg_replace('/[^A-Za-z0-9._-]/', '_', $paymentCode) . '.' . $ext . '"');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: private, no-store');
    readfile($full);
    exit;
}

function ops_handle_verify_payment(PDO $pdo): never {
    $actor = require_auth_roles(['admin', 'owner']);
    verify_csrf_header();

    $contentType = strtolower((string)($_SERVER['CONTENT_TYPE'] ?? ''));
    $isMultipart = str_contains($contentType, 'multipart/form-data');
    $body = $isMultipart ? $_POST : read_json_body(32768);

    $existingCode = strtoupper(trim((string)($body['payment_code'] ?? '')));

    $pdo->beginTransaction();
    try {
        if ($existingCode !== '') {
            $pStmt = $pdo->prepare(
                "SELECT p.*, i.invoice_number, i.remaining_amount
                 FROM payments p
                 INNER JOIN invoices i ON i.id = p.invoice_id
                 WHERE p.payment_code = :code
                 FOR UPDATE"
            );
            $pStmt->execute([':code' => $existingCode]);
            $pay = $pStmt->fetch();
            if (!$pay) {
                $pdo->rollBack();
                json_err('PAYMENT_NOT_FOUND', "Pembayaran {$existingCode} tidak ditemukan.", 404);
            }
            if ($pay['verification_status'] === 'Verified') {
                $pdo->commit();
                json_ok([
                    'code' => $pay['payment_code'],
                    'receiptNumber' => $pay['receipt_number'],
                    'invoiceNumber' => $pay['invoice_number'],
                    'status' => 'Verified',
                ]);
            }
            if ((float)$pay['amount'] > (float)$pay['remaining_amount'] + 0.01) {
                $pdo->rollBack();
                json_err('OVERPAYMENT_BLOCKED', 'Nominal pembayaran melebihi sisa tagihan invoice saat ini.', 422);
            }
            $rcpNumber = next_doc_number($pdo, 'payments', 'receipt_number', 'RCP');
            $pdo->prepare(
                "UPDATE payments
                 SET verification_status = 'Verified', receipt_number = :rcp, verified_by = :vb, verified_at = NOW(), notes = :nt
                 WHERE id = :id"
            )->execute([
                ':rcp' => $rcpNumber,
                ':vb' => $actor['id'],
                ':nt' => mb_substr(trim((string)($body['notes'] ?? $pay['notes'] ?? "Terverifikasi oleh {$actor['role']}")), 0, 500),
                ':id' => $pay['id'],
            ]);
            $totals = ops_recalculate_invoice_totals($pdo, (string)$pay['invoice_id']);
            write_audit_log($pdo, $actor, 'VERIFY_PAYMENT', 'payments', $rcpNumber, ['status' => 'Pending'], [
                'payment_code' => $existingCode,
                'invoice_number' => $pay['invoice_number'],
                'amount' => (float)$pay['amount'],
                'invoice_status' => $totals['paymentStatus'],
            ]);
            $pdo->commit();
            json_ok([
                'code' => $existingCode,
                'receiptNumber' => $rcpNumber,
                'invoiceNumber' => $pay['invoice_number'],
                'amount' => (float)$pay['amount'],
                'status' => 'Verified',
                'invoiceTotals' => $totals,
            ]);
        }

        $invoiceNumber = strtoupper(trim((string)($body['invoice_number'] ?? '')));
        $amount = (float)($body['amount'] ?? 0);
        $stage = in_array((string)($body['stage'] ?? ''), ['DP', 'Pelunasan', 'Full'], true) ? (string)$body['stage'] : 'DP';
        $method = mb_substr(trim((string)($body['method'] ?? 'Transfer BCA')), 0, 64);
        $refNo = mb_substr(trim((string)($body['reference_no'] ?? '')), 0, 120);
        $notes = mb_substr(trim((string)($body['notes'] ?? "{$stage} terverifikasi oleh {$actor['role']}")), 0, 500);

        if ($invoiceNumber === '' || $refNo === '' || $amount <= 0) {
            $pdo->rollBack();
            json_err('VALIDATION_ERROR', 'invoice_number, reference_no, dan nominal (> 0) wajib diisi.', 422);
        }

        $invStmt = $pdo->prepare('SELECT * FROM invoices WHERE invoice_number = :num FOR UPDATE');
        $invStmt->execute([':num' => $invoiceNumber]);
        $inv = $invStmt->fetch();
        if (!$inv) {
            $pdo->rollBack();
            json_err('INVOICE_NOT_FOUND', "Invoice {$invoiceNumber} tidak ditemukan.", 404);
        }
        if ($amount > (float)$inv['remaining_amount'] + 0.01) {
            $pdo->rollBack();
            json_err('OVERPAYMENT_BLOCKED', 'Nominal pembayaran melebihi sisa tagihan invoice.', 422);
        }

        $dupRef = $pdo->prepare('SELECT 1 FROM payments WHERE LOWER(reference_no) = :r LIMIT 1');
        $dupRef->execute([':r' => strtolower($refNo)]);
        if ($dupRef->fetchColumn() !== false) {
            $pdo->rollBack();
            json_err('DUPLICATE_REFERENCE', "Nomor referensi {$refNo} sudah pernah tercatat (anti duplikasi BR-016).", 409);
        }

        $proofPath = null;
        if ($isMultipart && !empty($_FILES['proof_file']) && ($_FILES['proof_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            $proofPath = ops_validate_and_store_proof($_FILES['proof_file']);
        }

        $payId = uuidv4();
        $payCode = next_doc_number($pdo, 'payments', 'payment_code', 'PAY');
        $rcpNumber = next_doc_number($pdo, 'payments', 'receipt_number', 'RCP');

        $pdo->prepare(
            'INSERT INTO payments
             (id, payment_code, receipt_number, invoice_id, payment_stage, amount, payment_date, payment_method, reference_no, proof_file_url, verification_status, verified_by, verified_at, notes)
             VALUES (:id, :code, :rcp, :iid, :st, :amt, :dt, :mth, :ref, :proof, :vs, :vb, NOW(), :nt)'
        )->execute([
            ':id' => $payId,
            ':code' => $payCode,
            ':rcp' => $rcpNumber,
            ':iid' => $inv['id'],
            ':st' => $stage,
            ':amt' => $amount,
            ':dt' => date('Y-m-d'),
            ':mth' => $method ?: 'Transfer Bank',
            ':ref' => $refNo,
            ':proof' => $proofPath,
            ':vs' => 'Verified',
            ':vb' => $actor['id'],
            ':nt' => $notes,
        ]);

        $totals = ops_recalculate_invoice_totals($pdo, (string)$inv['id']);
        write_audit_log($pdo, $actor, 'VERIFY_PAYMENT', 'payments', $rcpNumber, null, [
            'payment_code' => $payCode,
            'invoice_number' => $invoiceNumber,
            'amount' => $amount,
            'invoice_status' => $totals['paymentStatus'],
        ]);

        $pdo->commit();
        json_ok([
            'id' => $payId,
            'code' => $payCode,
            'receiptNumber' => $rcpNumber,
            'invoiceNumber' => $invoiceNumber,
            'stage' => $stage,
            'amount' => $amount,
            'method' => $method,
            'reference' => $refNo,
            'status' => 'Verified',
            'hasProof' => $proofPath !== null,
            'proofUrl' => $proofPath !== null ? ('./api/v1/payments/' . rawurlencode($payCode) . '/proof') : null,
            'invoiceTotals' => $totals,
        ], [], 201);
    } catch (Throwable $err) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $err;
    }
}

function ops_handle_update_prep(PDO $pdo, string $orderNumber): never {
    $actor = require_auth_roles(['staff', 'admin', 'owner']);
    verify_csrf_header();
    $body = read_json_body(16384);

    $roStmt = $pdo->prepare('SELECT id, order_number, status FROM rental_orders WHERE order_number = :num LIMIT 1');
    $roStmt->execute([':num' => $orderNumber]);
    $ro = $roStmt->fetch();
    if (!$ro) {
        json_err('ORDER_NOT_FOUND', "Rental Order {$orderNumber} tidak ditemukan.", 404);
    }

    $checked = is_array($body['checked_ids'] ?? null) ? array_values(array_unique(array_map('strval', $body['checked_ids']))) : [];
    $pdo->prepare('UPDATE rental_orders SET prep_checked_json = :p WHERE id = :id')
        ->execute([':p' => json_encode($checked, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), ':id' => $ro['id']]);
    write_audit_log($pdo, $actor, 'UPDATE_PREP_CHECKLIST', 'rental_orders', $orderNumber, null, ['checked_count' => count($checked)]);

    json_ok([
        'orderNumber' => $orderNumber,
        'prepChecked' => $checked,
    ]);
}

function ops_handle_dispatch_order(PDO $pdo, string $orderNumber): never {
    $actor = require_auth_roles(['staff', 'admin', 'owner']);
    verify_csrf_header();
    $body = read_json_body(16384);

    $pdo->beginTransaction();
    try {
        $roStmt = $pdo->prepare('SELECT * FROM rental_orders WHERE order_number = :num FOR UPDATE');
        $roStmt->execute([':num' => $orderNumber]);
        $ro = $roStmt->fetch();
        if (!$ro) {
            $pdo->rollBack();
            json_err('ORDER_NOT_FOUND', "Rental Order {$orderNumber} tidak ditemukan.", 404);
        }
        if ($ro['status'] !== 'Confirmed') {
            $pdo->rollBack();
            json_err('INVALID_STATE', "Pesanan berstatus {$ro['status']} tidak dapat dikirim ulang.", 422);
        }

        $itemsStmt = $pdo->prepare(
            "SELECT roi.equipment_id, e.slug
             FROM rental_order_items roi
             LEFT JOIN equipment e ON e.id = roi.equipment_id
             WHERE roi.rental_order_id = :roid"
        );
        $itemsStmt->execute([':roid' => $ro['id']]);
        $items = $itemsStmt->fetchAll();

        $checked = is_array($body['checked_ids'] ?? null)
            ? array_values(array_unique(array_map('strval', $body['checked_ids'])))
            : decode_json_col($ro['prep_checked_json']);

        foreach ($items as $it) {
            $slug = (string)($it['slug'] ?: $it['equipment_id']);
            $dbId = (string)$it['equipment_id'];
            if (!in_array($slug, $checked, true) && !in_array($dbId, $checked, true)) {
                $pdo->rollBack();
                json_err('PREP_INCOMPLETE', 'Seluruh item packing list harus dicentang siap muat sebelum konfirmasi pengiriman.', 422);
            }
        }

        $pdo->prepare("UPDATE rental_orders SET status = 'In Progress', prep_checked_json = :p, dispatched_at = NOW() WHERE id = :id")
            ->execute([':p' => json_encode($checked, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), ':id' => $ro['id']]);
        $pdo->prepare('UPDATE rental_order_items SET dispatched_qty = qty WHERE rental_order_id = :roid')
            ->execute([':roid' => $ro['id']]);
        $pdo->prepare("UPDATE equipment_availability SET allocation_status = 'Dispatched' WHERE rental_order_id = :roid")
            ->execute([':roid' => $ro['id']]);
        $pdo->prepare("UPDATE bookings SET status = 'In Progress' WHERE id = :bid")
            ->execute([':bid' => $ro['booking_id']]);

        write_audit_log($pdo, $actor, 'DISPATCH_ORDER', 'rental_orders', $orderNumber, ['status' => 'Confirmed'], ['status' => 'In Progress']);
        $pdo->commit();
        json_ok([
            'orderNumber' => $orderNumber,
            'status' => 'In Progress',
            'dispatchedAt' => date('Y-m-d H:i:s'),
        ]);
    } catch (Throwable $err) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $err;
    }
}

function ops_handle_return_order(PDO $pdo, string $orderNumber): never {
    $actor = require_auth_roles(['staff', 'admin', 'owner']);
    verify_csrf_header();
    $body = read_json_body(32768);

    $pdo->beginTransaction();
    try {
        $roStmt = $pdo->prepare('SELECT * FROM rental_orders WHERE order_number = :num FOR UPDATE');
        $roStmt->execute([':num' => $orderNumber]);
        $ro = $roStmt->fetch();
        if (!$ro) {
            $pdo->rollBack();
            json_err('ORDER_NOT_FOUND', "Rental Order {$orderNumber} tidak ditemukan.", 404);
        }
        if (!in_array($ro['status'], ['In Progress', 'Confirmed'], true)) {
            $pdo->rollBack();
            json_err('INVALID_STATE', "Pesanan berstatus {$ro['status']} tidak dapat diproses pengembaliannya.", 422);
        }

        $condInput = is_array($body['conditions'] ?? null) ? $body['conditions'] : [];
        $condMap = [];
        foreach ($condInput as $c) {
            if (!is_array($c)) continue;
            $k = (string)($c['equipment_id'] ?? $c['equipmentId'] ?? '');
            if ($k !== '') {
                $condMap[$k] = [
                    'condition' => in_array((string)($c['condition'] ?? ''), ['Layak Pakai', 'Perlu Servis', 'Rusak'], true)
                        ? (string)$c['condition']
                        : 'Layak Pakai',
                    'note' => mb_substr(trim((string)($c['note'] ?? '')), 0, 400),
                ];
            }
        }

        $itemsStmt = $pdo->prepare(
            "SELECT roi.*, e.slug, e.total_units, e.maintenance_units, e.damaged_units
             FROM rental_order_items roi
             INNER JOIN equipment e ON e.id = roi.equipment_id
             WHERE roi.rental_order_id = :roid"
        );
        $itemsStmt->execute([':roid' => $ro['id']]);
        $items = $itemsStmt->fetchAll();

        $createdMaintenance = 0;
        foreach ($items as $it) {
            $slug = (string)$it['slug'];
            $dbId = (string)$it['equipment_id'];
            $entry = $condMap[$slug] ?? $condMap[$dbId] ?? ['condition' => 'Layak Pakai', 'note' => ''];
            $cond = $entry['condition'];

            $pdo->prepare('UPDATE rental_order_items SET returned_qty = qty, return_condition = :rc WHERE id = :id')
                ->execute([':rc' => $cond, ':id' => $it['id']]);

            if ($cond === 'Perlu Servis' || $cond === 'Rusak') {
                $affQty = max(1, min((int)$it['qty'], (int)$it['total_units']));
                $issue = $entry['note'] !== ''
                    ? $entry['note']
                    : "Laporan pengembalian {$orderNumber}: kondisi {$cond} pada {$it['name_snapshot']}.";
                $pdo->prepare(
                    'INSERT INTO maintenance_records (id, equipment_id, rental_order_id, reported_by, affected_qty, issue_description, maintenance_status)
                     VALUES (:id, :eid, :roid, :rb, :qty, :iss, :st)'
                )->execute([
                    ':id' => uuidv4(),
                    ':eid' => $dbId,
                    ':roid' => $ro['id'],
                    ':rb' => $actor['id'],
                    ':qty' => $affQty,
                    ':iss' => $issue,
                    ':st' => 'Open',
                ]);
                $createdMaintenance++;

                if ($cond === 'Perlu Servis') {
                    $newMnt = min((int)$it['total_units'] - (int)$it['damaged_units'], (int)$it['maintenance_units'] + 1);
                    $pdo->prepare('UPDATE equipment SET maintenance_units = :m WHERE id = :eid')
                        ->execute([':m' => max(0, $newMnt), ':eid' => $dbId]);
                } else {
                    $newDmg = min((int)$it['total_units'] - (int)$it['maintenance_units'], (int)$it['damaged_units'] + 1);
                    $pdo->prepare('UPDATE equipment SET damaged_units = :d WHERE id = :eid')
                        ->execute([':d' => max(0, $newDmg), ':eid' => $dbId]);
                }
            }
        }

        $pdo->prepare("UPDATE equipment_availability SET allocation_status = 'Released' WHERE rental_order_id = :roid")
            ->execute([':roid' => $ro['id']]);
        $pdo->prepare("UPDATE rental_orders SET status = 'Completed', returned_at = NOW() WHERE id = :id")
            ->execute([':id' => $ro['id']]);
        $pdo->prepare("UPDATE bookings SET status = 'Completed' WHERE id = :bid")
            ->execute([':bid' => $ro['booking_id']]);

        write_audit_log($pdo, $actor, 'RECORD_RETURN', 'rental_orders', $orderNumber, ['status' => $ro['status']], [
            'status' => 'Completed',
            'maintenance_created' => $createdMaintenance,
        ]);

        $pdo->commit();
        json_ok([
            'orderNumber' => $orderNumber,
            'status' => 'Completed',
            'returnedAt' => date('Y-m-d H:i:s'),
            'maintenanceCreated' => $createdMaintenance,
        ]);
    } catch (Throwable $err) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $err;
    }
}

function ops_handle_admin_equipment_list(PDO $pdo): never {
    require_auth_roles(['admin', 'owner']);
    $list = ops_fetch_equipment_list($pdo, true, false);
    json_ok($list, ['total' => count($list)]);
}

function ops_handle_admin_equipment_create(PDO $pdo): never {
    $actor = require_auth_roles(['admin', 'owner']);
    verify_csrf_header();
    $body = read_json_body(32768);

    $name = mb_substr(trim((string)($body['name'] ?? '')), 0, 180);
    $sku = strtoupper(mb_substr(trim((string)($body['sku'] ?? '')), 0, 48));
    $catSlug = trim((string)($body['category'] ?? 'sound-system'));
    $brand = mb_substr(trim((string)($body['brand'] ?? 'Dhanis Production')), 0, 120);
    $model = mb_substr(trim((string)($body['model'] ?? 'Pro Event Series')), 0, 120);
    $desc = mb_substr(trim((string)($body['description'] ?? 'Peralatan event profesional terkalibrasi oleh teknisi Dhanis Production.')), 0, 1000);
    $unitPrice = max(0.0, (float)($body['unit_price'] ?? 0));
    $priceUnit = mb_substr(trim((string)($body['price_unit'] ?? 'per event / hari')), 0, 64);
    $totalUnits = max(1, min(500, (int)($body['total_units'] ?? 1)));
    $bufferUnits = max(0, min($totalUnits, (int)($body['buffer_units'] ?? 0)));
    $pubStatus = in_array((string)($body['publish_status'] ?? ''), ['Published', 'Draft'], true) ? (string)$body['publish_status'] : 'Published';

    if ($name === '' || $sku === '' || $unitPrice <= 0) {
        json_err('VALIDATION_ERROR', 'Nama peralatan, SKU unik, dan harga sewa (> 0) wajib diisi.', 422);
    }

    $catStmt = $pdo->prepare('SELECT id FROM equipment_categories WHERE slug = :s LIMIT 1');
    $catStmt->execute([':s' => $catSlug]);
    $catId = (int)$catStmt->fetchColumn();
    if ($catId <= 0) {
        $catId = 1;
    }

    $baseSlug = strtolower(trim(preg_replace('/[^a-zA-Z0-9]+/', '-', $name) ?: 'unit', '-'));
    $slug = substr($baseSlug, 0, 80);
    $dupCheck = $pdo->prepare('SELECT 1 FROM equipment WHERE sku = :sku OR slug = :slug LIMIT 1');
    $dupCheck->execute([':sku' => $sku, ':slug' => $slug]);
    if ($dupCheck->fetchColumn() !== false) {
        $skuCheck = $pdo->prepare('SELECT 1 FROM equipment WHERE sku = :sku LIMIT 1');
        $skuCheck->execute([':sku' => $sku]);
        if ($skuCheck->fetchColumn() !== false) {
            json_err('DUPLICATE_SKU', "SKU {$sku} sudah terdaftar di katalog.", 409);
        }
        $slug .= '-' . substr(bin2hex(random_bytes(3)), 0, 5);
    }

    $eqId = uuidv4();
    $images = ['./assets/images/portfolio/portfolio-01.jpg'];
    $specs = [
        ['label' => 'Brand / Seri', 'value' => $brand . ' ' . $model],
        ['label' => 'Stok Total', 'value' => $totalUnits . ' unit tersedia'],
    ];

    $pdo->prepare(
        'INSERT INTO equipment
         (id, slug, sku, category_id, name, brand, model, description, specs_json, inclusions_json, ideal_for_json, unit_price, price_unit, show_price, total_units, maintenance_units, damaged_units, buffer_units, publish_status, image_urls_json, data_origin)
         VALUES (:id, :slug, :sku, :cid, :name, :brand, :model, :desc, :specs, :inc, :ideal, :up, :pu, 1, :tu, 0, 0, :bu, :ps, :img, :orig)'
    )->execute([
        ':id' => $eqId,
        ':slug' => $slug,
        ':sku' => $sku,
        ':cid' => $catId,
        ':name' => $name,
        ':brand' => $brand,
        ':model' => $model,
        ':desc' => $desc,
        ':specs' => json_encode($specs, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ':inc' => json_encode(['Pemasangan & Pengujian Teknis', 'Operator Standby'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ':ideal' => json_encode(['Event Skala Menengah & Besar'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ':up' => $unitPrice,
        ':pu' => $priceUnit,
        ':tu' => $totalUnits,
        ':bu' => $bufferUnits,
        ':ps' => $pubStatus,
        ':img' => json_encode($images, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ':orig' => 'Input Portal Admin Dhanis Pro',
    ]);

    write_audit_log($pdo, $actor, 'CREATE_EQUIPMENT', 'equipment', $sku, null, ['slug' => $slug, 'name' => $name, 'unit_price' => $unitPrice]);
    json_ok([
        'id' => $slug,
        'dbId' => $eqId,
        'slug' => $slug,
        'sku' => $sku,
        'name' => $name,
        'unitPrice' => $unitPrice,
        'totalUnits' => $totalUnits,
        'publishStatus' => $pubStatus,
    ], [], 201);
}

function ops_handle_admin_equipment_patch(PDO $pdo, string $equipKey): never {
    $actor = require_auth_roles(['admin', 'owner']);
    verify_csrf_header();
    $body = read_json_body(16384);

    $stmt = $pdo->prepare('SELECT * FROM equipment WHERE (id = :k1 OR slug = :k2 OR sku = :k3) AND deleted_at IS NULL LIMIT 1');
    $stmt->execute([':k1' => $equipKey, ':k2' => $equipKey, ':k3' => $equipKey]);
    $eq = $stmt->fetch();
    if (!$eq) {
        json_err('EQUIPMENT_NOT_FOUND', 'Unit peralatan tidak ditemukan.', 404);
    }

    $fields = [];
    $params = [':id' => $eq['id']];
    $changes = [];

    if (isset($body['publish_status']) && in_array($body['publish_status'], ['Published', 'Draft'], true)) {
        $fields[] = 'publish_status = :ps';
        $params[':ps'] = $body['publish_status'];
        $changes['publish_status'] = $body['publish_status'];
    }
    if (isset($body['unit_price']) && is_numeric($body['unit_price']) && (float)$body['unit_price'] > 0) {
        $fields[] = 'unit_price = :up';
        $params[':up'] = (float)$body['unit_price'];
        $changes['unit_price'] = (float)$body['unit_price'];
    }
    if (isset($body['total_units']) && is_numeric($body['total_units']) && (int)$body['total_units'] >= 1) {
        $fields[] = 'total_units = :tu';
        $params[':tu'] = min(500, (int)$body['total_units']);
        $changes['total_units'] = $params[':tu'];
    }
    if (isset($body['maintenance_units']) && is_numeric($body['maintenance_units'])) {
        $fields[] = 'maintenance_units = :mu';
        $params[':mu'] = max(0, (int)$body['maintenance_units']);
        $changes['maintenance_units'] = $params[':mu'];
    }
    if (isset($body['damaged_units']) && is_numeric($body['damaged_units'])) {
        $fields[] = 'damaged_units = :du';
        $params[':du'] = max(0, (int)$body['damaged_units']);
        $changes['damaged_units'] = $params[':du'];
    }
    if (isset($body['buffer_units']) && is_numeric($body['buffer_units'])) {
        $fields[] = 'buffer_units = :bu';
        $params[':bu'] = max(0, (int)$body['buffer_units']);
        $changes['buffer_units'] = $params[':bu'];
    }

    if ($fields === []) {
        json_err('NO_CHANGES', 'Tidak ada field valid untuk diperbarui.', 422);
    }

    $pdo->prepare('UPDATE equipment SET ' . implode(', ', $fields) . ' WHERE id = :id')->execute($params);
    write_audit_log($pdo, $actor, 'UPDATE_EQUIPMENT', 'equipment', (string)$eq['sku'], ['publish_status' => $eq['publish_status']], $changes);

    json_ok(array_merge(['id' => $eq['slug'], 'sku' => $eq['sku']], $changes));
}

function ops_handle_owner_users_list(PDO $pdo): never {
    require_auth_roles(['owner']);
    $stmt = $pdo->query(
        "SELECT u.id, u.email, u.phone, u.is_active, u.last_login_at, u.created_at,
                r.code AS role_code, r.name AS role_name,
                COALESCE(s.full_name, c.full_name, u.email) AS full_name,
                COALESCE(s.job_function, c.organization_name, r.name) AS unit_label
         FROM users u
         INNER JOIN roles r ON r.id = u.role_id
         LEFT JOIN staff s ON s.user_id = u.id AND s.deleted_at IS NULL
         LEFT JOIN customers c ON c.user_id = u.id AND c.deleted_at IS NULL
         WHERE u.deleted_at IS NULL
         ORDER BY r.id ASC, u.created_at ASC"
    );
    $rows = array_map(static fn(array $u): array => [
        'id' => $u['id'],
        'email' => $u['email'],
        'phone' => $u['phone'] ?: '',
        'name' => $u['full_name'],
        'role' => $u['role_code'],
        'roleName' => $u['role_name'],
        'unit' => $u['unit_label'],
        'active' => (int)$u['is_active'] === 1,
        'lastLoginAt' => $u['last_login_at'],
    ], $stmt->fetchAll());
    json_ok($rows, ['total' => count($rows)]);
}

function ops_handle_owner_user_patch(PDO $pdo, string $userId): never {
    $actor = require_auth_roles(['owner']);
    verify_csrf_header();
    $body = read_json_body(4096);

    if (!array_key_exists('is_active', $body)) {
        json_err('VALIDATION_ERROR', 'Field is_active (boolean) wajib diisi.', 422);
    }
    $newActive = !empty($body['is_active']) ? 1 : 0;

    if ($userId === $actor['id'] && $newActive === 0) {
        json_err('CANNOT_DEACTIVATE_SELF', 'Akun Owner yang sedang aktif tidak dapat dinonaktifkan sendiri.', 422);
    }

    $stmt = $pdo->prepare('SELECT id, email, is_active FROM users WHERE id = :id AND deleted_at IS NULL LIMIT 1');
    $stmt->execute([':id' => $userId]);
    $target = $stmt->fetch();
    if (!$target) {
        json_err('USER_NOT_FOUND', 'Pengguna tidak ditemukan.', 404);
    }

    $pdo->prepare('UPDATE users SET is_active = :act WHERE id = :id')
        ->execute([':act' => $newActive, ':id' => $userId]);
    write_audit_log($pdo, $actor, 'UPDATE_USER_STATUS', 'users', (string)$target['email'], ['is_active' => (int)$target['is_active']], ['is_active' => $newActive]);

    json_ok([
        'id' => $target['id'],
        'email' => $target['email'],
        'active' => $newActive === 1,
    ]);
}

function ops_handle_owner_audit_logs(PDO $pdo): never {
    require_auth_roles(['owner', 'admin']);
    $stmt = $pdo->query(
        "SELECT a.id, a.actor_role, a.action, a.entity_type, a.entity_id, a.new_values_json, a.ip_address, a.created_at,
                COALESCE(s.full_name, c.full_name, u.email, a.actor_role) AS actor_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         LEFT JOIN staff s ON s.user_id = u.id
         LEFT JOIN customers c ON c.user_id = u.id
         ORDER BY a.id DESC
         LIMIT 80"
    );
    $rows = array_map(static fn(array $a): array => [
        'id' => (int)$a['id'],
        'at' => $a['created_at'],
        'actor' => $a['actor_name'],
        'role' => $a['actor_role'],
        'action' => $a['action'],
        'entityType' => $a['entity_type'],
        'entityId' => $a['entity_id'],
        'detail' => trim(($a['entity_type'] ?? '') . ' ' . ($a['entity_id'] ?? '') . ($a['new_values_json'] ? ' ' . $a['new_values_json'] : '')),
    ], $stmt->fetchAll());
    json_ok($rows, ['total' => count($rows)]);
}
