<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only.');
}

require_once dirname(__DIR__) . '/api/bootstrap.php';

$envMode = strtolower(env_val('APP_ENV', 'local'));
$resetPasswords = in_array('--reset-passwords', $argv ?? [], true);

$defaultLocalPass = 'DhanisLocal#2026';
$accounts = [
    [
        'id' => '019a2f00-9000-7000-8000-000000000001',
        'email' => 'owner@dhanispro.local',
        'phone' => '085642760440',
        'role_id' => 1,
        'role_code' => 'owner',
        'full_name' => 'Dhanis Pratama',
        'job_function' => 'Owner & Operational Director',
        'env_pass_key' => 'SEED_OWNER_PASSWORD',
    ],
    [
        'id' => '019a2f00-9000-7000-8000-000000000002',
        'email' => 'admin@dhanispro.local',
        'phone' => '085642760441',
        'role_id' => 2,
        'role_code' => 'admin',
        'full_name' => 'Raka Wijaya',
        'job_function' => 'Administrator CS & Administrasi',
        'env_pass_key' => 'SEED_ADMIN_PASSWORD',
    ],
    [
        'id' => '019a2f00-9000-7000-8000-000000000003',
        'email' => 'staff@dhanispro.local',
        'phone' => '085642760442',
        'role_id' => 3,
        'role_code' => 'staff',
        'full_name' => 'Budi Santoso',
        'job_function' => 'Staff Gudang & Kru Lapangan',
        'env_pass_key' => 'SEED_STAFF_PASSWORD',
    ],
    [
        'id' => '019a2f00-9000-7000-8000-000000000004',
        'email' => 'customer@dhanispro.local',
        'phone' => '081200001111',
        'role_id' => 4,
        'role_code' => 'customer',
        'full_name' => 'Nadia Kusuma',
        'organization' => 'Panitia Event Yogyakarta',
        'env_pass_key' => 'SEED_CUSTOMER_PASSWORD',
    ],
];

$pdo = db();
$created = 0;
$updated = 0;
$skipped = 0;

foreach ($accounts as $acc) {
    $envPw = getenv($acc['env_pass_key']);
    if ($envMode === 'production' && (!is_string($envPw) || strlen($envPw) < 12)) {
        fwrite(STDERR, "ERROR: {$acc['env_pass_key']} (>= 12 chars) is required in production mode.\n");
        exit(1);
    }
    $plain = (is_string($envPw) && strlen($envPw) >= 8) ? $envPw : $defaultLocalPass;
    $hash = password_hash($plain, PASSWORD_BCRYPT, ['cost' => 11]);

    $exists = $pdo->prepare('SELECT id FROM users WHERE email = :email LIMIT 1');
    $exists->execute([':email' => $acc['email']]);
    $existingId = $exists->fetchColumn();

    if ($existingId === false) {
        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO users (id, email, phone, password_hash, role_id, is_active) VALUES (:id, :email, :phone, :hash, :rid, 1)'
            )->execute([
                ':id' => $acc['id'],
                ':email' => $acc['email'],
                ':phone' => $acc['phone'],
                ':hash' => $hash,
                ':rid' => $acc['role_id'],
            ]);

            if ($acc['role_code'] === 'customer') {
                $pdo->prepare(
                    'INSERT INTO customers (id, user_id, full_name, organization_name, whatsapp_number, email, status) VALUES (:id, :uid, :fn, :org, :wa, :email, :st)'
                )->execute([
                    ':id' => uuidv4(),
                    ':uid' => $acc['id'],
                    ':fn' => $acc['full_name'],
                    ':org' => $acc['organization'] ?? 'Individu',
                    ':wa' => $acc['phone'],
                    ':email' => $acc['email'],
                    ':st' => 'Active',
                ]);
            } else {
                $pdo->prepare(
                    'INSERT INTO staff (id, user_id, full_name, job_function, phone, is_active) VALUES (:id, :uid, :fn, :jf, :phone, 1)'
                )->execute([
                    ':id' => uuidv4(),
                    ':uid' => $acc['id'],
                    ':fn' => $acc['full_name'],
                    ':jf' => $acc['job_function'],
                    ':phone' => $acc['phone'],
                ]);
            }
            $pdo->commit();
            $created++;
            echo "CREATED {$acc['role_code']}: {$acc['email']}\n";
        } catch (Throwable $err) {
            $pdo->rollBack();
            throw $err;
        }
    } elseif ($resetPasswords) {
        $pdo->prepare('UPDATE users SET password_hash = :hash, is_active = 1 WHERE id = :id')
            ->execute([':hash' => $hash, ':id' => $existingId]);
        $updated++;
        echo "RESET_PASSWORD {$acc['role_code']}: {$acc['email']}\n";
    } else {
        $skipped++;
        echo "EXISTS {$acc['role_code']}: {$acc['email']}\n";
    }
}

echo "DONE created={$created} updated={$updated} skipped={$skipped}\n";
