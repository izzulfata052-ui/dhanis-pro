-- Dhanis Pro Initial Local Development Seed (Idempotent)
-- Syncs with equipment catalog and verified visual assets from soundsystemjogja.id

USE `dhanis_pro`;

INSERT IGNORE INTO `roles` (`id`, `code`, `name`, `permissions_json`) VALUES
(1, 'owner', 'Owner / Manager', '["*"]'),
(2, 'admin', 'Administrator (CS & Administrasi)', '["catalog.*","inventory.*","bookings.*","quotations.*","invoices.*","payments.*","customers.*","ai.internal","reports.read"]'),
(3, 'staff', 'Staff Operasional (Gudang & Lapangan)', '["schedule.read","packing_list.read","inventory.dispatch","inventory.return","maintenance.create","ai.internal.sop"]'),
(4, 'customer', 'Customer / Client', '["catalog.read","ai.customer","bookings.own","quotations.own","invoices.own","documents.own"]');

INSERT IGNORE INTO `equipment_categories` (`id`, `slug`, `code`, `name`, `sort_order`, `is_active`) VALUES
(1, 'sound-system', 'SND', 'Sound System', 1, 1),
(2, 'mixer-audio', 'MIX', 'Mixer & Audio Control', 2, 1),
(3, 'mic-wireless', 'MIC', 'Microphone & Wireless', 3, 1),
(4, 'lighting', 'LGT', 'Lighting & Visual LED', 4, 1),
(5, 'alat-musik', 'INS', 'Alat Musik & Backline', 5, 1),
(6, 'genset', 'PWR', 'Genset & Power', 6, 1),
(7, 'rigging-stage', 'RIG', 'Rigging & Panggung', 7, 1);

INSERT IGNORE INTO `equipment` (
  `id`, `slug`, `sku`, `category_id`, `name`, `brand`, `model`, `description`,
  `specs_json`, `inclusions_json`, `ideal_for_json`,
  `unit_price`, `price_unit`, `show_price`,
  `total_units`, `maintenance_units`, `damaged_units`, `buffer_units`,
  `publish_status`, `image_urls_json`, `data_origin`
) VALUES
(
  '019a2f00-1111-7000-8000-000000000001', 'line-array-system', 'SS-LA-40K', 1,
  'Paket Sound System Line Array 20.000W - 40.000W', 'Yamaha / Hupper / Pro Concert Array', 'Dual 10"/12" 2-Way Line Array + Dual 18" Sub',
  'Sistem tata suara konser outdoor dan festival skala besar dengan cakupan akustik merata untuk 5.000 sampai 15.000+ audiens.',
  '[{"label":"Daya Output","value":"20.000 - 40.000 Watt RMS"},{"label":"FOH Array","value":"8 - 16 Modul Line Array Dual 10\\"/12\\""},{"label":"Subwoofer","value":"4 - 8 Subwoofer Dual 18\\""},{"label":"Area Jangkauan","value":"5.000 - 15.000+ Audiens"}]',
  '["Rigging Tower & Hoist Chain","Multi-Core Snake Cable 32-48 Ch","FOH Audio Control & Rack Amplifier","Kru Sound Engineer & Operator Standby"]',
  '["Konser Musik Outdoor & Festival","Pentas Seni Kampus Skala Besar","Tabligh Akbar & Upacara Stadion"]',
  7500000.00, 'per event / hari', 1, 2, 0, 0, 0, 'Published',
  '["./assets/images/blog/panduan-memilih-sound-system.jpg","./assets/images/portfolio/portfolio-01.jpg","./assets/images/portfolio/portfolio-05.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
),
(
  '019a2f00-1111-7000-8000-000000000002', 'point-source-sound', 'SS-PS-10K', 1,
  'Paket Sound System Point Source 5.000W - 10.000W', 'Hupper / Yamaha / Pro Active 15" + 18" Sub', 'Point Source High-SPL Package',
  'Paket tata suara ringkas untuk wedding, pengajian, seminar, dan gathering berkapasitas 300 sampai 1.500 audiens.',
  '[{"label":"Daya Output","value":"5.000 - 10.000 Watt RMS"},{"label":"Speaker Utama","value":"2 - 4 Unit Active Top 15\\""},{"label":"Subwoofer","value":"2 - 4 Unit Active Sub 18\\""},{"label":"Area Jangkauan","value":"300 - 1.500 Audiens (Indoor/Outdoor)"}]',
  '["Kabel Audio Balanced Mogami / Klotz","Tripod Heavy-Duty & Kabel Daya 50m","Kru Operator Audio Standby","Setting & Pengujian Akustik"]',
  '["Wedding Indoor & Outdoor","Pengajian & Acara Komunitas","Corporate Gathering & Seminar"]',
  2500000.00, 'per event / hari', 1, 5, 0, 0, 1, 'Published',
  '["./assets/images/blog/line-array-vs-point-source.jpg","./assets/images/portfolio/portfolio-07.jpg","./assets/images/portfolio/portfolio-03.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
),
(
  '019a2f00-1111-7000-8000-000000000003', 'digital-mixer-console', 'MX-DIG-32', 2,
  'Digital Audio Console Midas & Yamaha 32-Channel', 'Midas / Yamaha', '32-Channel Motorized Console',
  'Mixer digital 32 channel dengan pre-amp audiophile, kontrol tablet nirkabel, dan kompatibilitas stagebox AES50 / Dante.',
  '[{"label":"Input Channel","value":"32 Mic/Line Preamp + 8 Aux In"},{"label":"Output Channel","value":"16 Balanced XLR Mix Out"},{"label":"Faders","value":"25 Motorized 100mm Faders"},{"label":"Recording","value":"32x32 USB Multi-track"}]',
  '["Digital Stagebox 16/32 In-Out","Kabel Snake Cat6 Shielded 50m","Router Wi-Fi untuk Kontrol Tablet","Soundman Operator Standby"]',
  '["Konser Live Band & Orkestra","Live Streaming & Broadcast","Corporate Ballroom Multi-Zone"]',
  1200000.00, 'per event / hari', 1, 4, 1, 0, 1, 'Published',
  '["./assets/images/blog/checklist-teknis-sebelum-hari-h.jpg","./assets/images/portfolio/portfolio-06.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
),
(
  '019a2f00-1111-7000-8000-000000000004', 'wireless-microphone-kit', 'MIC-SH-SEN', 3,
  'Wireless Microphone System Shure & Sennheiser UHF', 'Shure / Sennheiser', 'UHF True Diversity Kit',
  'Mikrofon nirkabel UHF true diversity dengan jangkauan hingga 100 meter dan kapsul vokal supercardioid jernih.',
  '[{"label":"Frekuensi Band","value":"UHF 500 - 800 MHz"},{"label":"Jangkauan Sinyal","value":"Hingga 100m Line-of-Sight"},{"label":"Kapsul Vokal","value":"Beta 58A / SM58 / e935"},{"label":"Tipe Unit","value":"Handheld, Clip-On, Headset"}]',
  '["Dual-Channel UHF Receiver","2 - 4 Transmitter + Antena Paddle","Baterai Cadangan Baru","Hard Case Pelindung"]',
  '["Vokal Utama & MC","Pembicara Seminar & Pengajian","Upacara Resmi"]',
  350000.00, 'per unit / hari', 1, 16, 0, 0, 2, 'Published',
  '["./assets/images/blog/tips-wedding-outdoor.jpg","./assets/images/portfolio/portfolio-07.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
),
(
  '019a2f00-1111-7000-8000-000000000005', 'stage-lighting-rig', 'LT-BEAM-PAR', 4,
  'Paket Stage Lighting Moving Beam 380W & Par LED', 'Stage Pro Lighting', 'Beam 380W + Par LED 54x3W RGBW',
  'Tata cahaya panggung dinamis dengan moving beam 380W, par LED RGBW, hazer 1500W, dan konsol DMX 512.',
  '[{"label":"Moving Beam","value":"4 - 12 Unit 380W Sharp Focus"},{"label":"Par LED","value":"8 - 24 Unit 54x3W RGBW"},{"label":"Efek Khusus","value":"Hazer 1500W + Follow Spot 1200W"},{"label":"Konsol","value":"DMX 512 / Pearl 2010 / Tiger Touch"}]',
  '["Klem Truss & Safety Wire","DMX Signal Splitter","Safety Panel Kelistrikan Lighting","Lighting Programmer & Operator"]',
  '["Panggung Konser & Pensi","Wedding Entrance & Pelaminan","Product Launching & Awarding"]',
  3500000.00, 'per event / hari', 1, 3, 0, 0, 0, 'Published',
  '["./assets/images/blog/dasar-tata-cahaya-panggung.jpg","./assets/images/portfolio/portfolio-09.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
),
(
  '019a2f00-1111-7000-8000-000000000006', 'drum-backline-gear', 'BK-DRUM-AMP', 5,
  'Paket Backline Drum Sonor & Amplifier Marshall', 'Sonor / Marshall / Roland / BOSS / Ampeg', 'Band Riders Backline Set',
  'Set alat musik panggung standar riders: drum akustik 5-piece, ampli gitar Marshall/Roland, ampli bass Ampeg, dan keyboard Roland.',
  '[{"label":"Drum Kit","value":"5-Piece Sonor / Pearl / Tama"},{"label":"Ampli Gitar","value":"Marshall JCM900 & Roland JC-120"},{"label":"Ampli Bass","value":"Ampeg SVT + Cab 4x10\\" / 8x10\\""},{"label":"Keyboard Rig","value":"Roland RD-88 / Fantom"}]',
  '["Karpet Drum Anti-Selip","Stand Gitar & Musik Hercules","Active DI Box Klark Teknik / BSS","Stage Technician Standby"]',
  '["Konser Band Indie & Artis Nasional","Festival Jazz & Akustik","Wedding Live Band"]',
  2800000.00, 'per event / hari', 1, 3, 0, 0, 0, 'Published',
  '["./assets/images/portfolio/portfolio-02.jpg","./assets/images/portfolio/portfolio-04.jpg","./assets/images/portfolio/portfolio-10.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
),
(
  '019a2f00-1111-7000-8000-000000000007', 'silent-genset-power', 'PWR-GEN-60K', 6,
  'Genset Silent Event 45 kVA - 100 kVA', 'Diesel Silent Canopy', '45 kVA (36kW) - 100 kVA (80kW)',
  'Genset diesel peredam suara (< 65 dB) dengan AVR stabil, panel distribusi 3-phase, bahan bakar solar, dan operator standby.',
  '[{"label":"Kapasitas Daya","value":"45 kVA (36kW) - 100 kVA (80kW)"},{"label":"Output Voltage","value":"220V / 380V (3-Phase 50Hz)"},{"label":"Kebisingan","value":"< 65 dB @ 7 Meter"},{"label":"Kabel Induk","value":"4x25mm / 4x35mm (50 - 100m)"}]',
  '["Solar untuk Durasi 8 - 12 Jam","Panel Distribusi 3-Phase + MCB","Grounding Rod & Proteksi","Operator Listrik Berlisensi Standby"]',
  '["Event Outdoor / Lapangan Terbuka","Gedung dengan Daya Listrik Terbatas","Konser & Pameran"]',
  2200000.00, 'per shift (8 - 10 jam)', 1, 4, 0, 0, 1, 'Published',
  '["./assets/images/blog/menghitung-kebutuhan-daya-genset.jpg","./assets/images/portfolio/portfolio-11.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
),
(
  '019a2f00-1111-7000-8000-000000000008', 'stage-rigging-truss', 'RG-TRUSS-10X8', 7,
  'Rigging Aluminium Truss & Panggung Moduler 10x8m', 'Box Truss 6082-T6', '10x8m Modular Stage (Opsi 8x6m / 12x10m)',
  'Struktur rigging aluminium box truss 40x40cm, level multiplek 18mm berkarpet hitam, terpal waterproof, dan 4 chain hoist 2 ton.',
  '[{"label":"Dimensi Panggung","value":"10 x 8 Meter"},{"label":"Tinggi Pilar","value":"6 - 8 Meter (Box Truss 40x40cm)"},{"label":"Beban Gantung","value":"Hingga 2.500 kg Point Load"},{"label":"Lantai Panggung","value":"Multiplek 18mm + Karpet Hitam"}]',
  '["4 Unit Chain Hoist 2 Ton","Rigging Wing Kanan-Kiri Line Array","Tangga Handrail & Skirting Hitam","Kru Pemasang Rigging dengan APD"]',
  '["Panggung Utama Konser & Festival","Pensi Sekolah & Wisuda Terbuka","Sport Event & Launching"]',
  6000000.00, 'per event / set', 1, 2, 0, 0, 0, 'Published',
  '["./assets/images/portfolio/portfolio-12.jpg","./assets/images/portfolio/portfolio-01.jpg","./assets/images/portfolio/portfolio-10.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
),
(
  '019a2f00-1111-7000-8000-000000000009', 'led-screen-videotron', 'VD-P39-OUT', 4,
  'LED Screen Videotron P3.9 High Refresh Rate', 'NovaStar / Die-Cast P3.91', 'Outdoor/Indoor IP65 3840Hz',
  'Layar LED modular P3.91 dengan kecerahan 5.500 nits, refresh rate >= 3840Hz bebas flicker kamera, dan controller NovaStar.',
  '[{"label":"Pixel Pitch","value":"P3.91 mm"},{"label":"Kecerahan","value":"5.500 Nits (Tahan Siang Hari)"},{"label":"Refresh Rate","value":">= 3840 Hz (Flicker-Free)"},{"label":"Proteksi","value":"IP65 Weatherproof"}]',
  '["Ground Stack / Truss Hang Bar","Video Controller NovaStar VX4S/VX6S","Kabel Data & Power Neutrik","Operator Video Standby"]',
  '["Backdrop Konser & Visual Panggung","Konferensi, RUPS & Seminar","Wedding Live Cam Pelaminan"]',
  700000.00, 'per m2 / hari', 1, 36, 2, 0, 4, 'Published',
  '["./assets/images/portfolio/portfolio-08.jpg","./assets/images/portfolio/portfolio-05.jpg"]',
  'Aset visual & draf katalog soundsystemjogja.id'
);

-- Initial local development customer & operational workflow records (idempotent)
INSERT IGNORE INTO `customers` (`id`, `user_id`, `full_name`, `organization_name`, `whatsapp_number`, `email`, `status`) VALUES
('019a2f00-2222-7000-8000-000000000001', NULL, 'Dimas Pratama', 'Panitia Wedding Bantul', '081200001111', 'dimas@client.test', 'Active'),
('019a2f00-2222-7000-8000-000000000002', NULL, 'Sari Lestari', 'BEM Kampus Sleman', '081300002222', 'sari@client.test', 'Active');

INSERT IGNORE INTO `bookings` (
  `id`, `booking_code`, `customer_id`, `event_type`, `event_name`,
  `start_date`, `end_date`, `event_time`, `venue_address`, `venue_type`,
  `estimated_guests`, `available_power_watt`, `notes`, `status`, `source`
) VALUES
(
  '019a2f00-3333-7000-8000-000000000001', 'BK-202612-001', '019a2f00-2222-7000-8000-000000000001',
  'Wedding Outdoor', 'Resepsi Outdoor 300 Tamu', '2026-12-24', '2026-12-24', '08:00 - 15:00 WIB',
  'Pendopo Area Bantul, DIY', 'Outdoor', 300, 2200,
  'Listrik venue terbatas 2200W, butuh genset silent dan lighting pelaminan.', 'Quotation Sent', 'AIAgent'
),
(
  '019a2f00-3333-7000-8000-000000000002', 'BK-202612-002', '019a2f00-2222-7000-8000-000000000002',
  'Pentas Seni / Konser', 'Pensi Kampus Akhir Tahun', '2026-12-20', '2026-12-20', '16:00 - 22:30 WIB',
  'Lapangan Parkir Utara, Sleman, DIY', 'Outdoor', 2500, 5500,
  'Tampil 4 band kampus, butuh mixer digital 32ch dan rigging 10x8m.', 'Confirmed', 'WebForm'
);

INSERT IGNORE INTO `booking_items` (`id`, `booking_id`, `equipment_id`, `requested_qty`, `duration_units`) VALUES
('019a2f00-4444-7000-8000-000000000001', '019a2f00-3333-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000002', 1, 1),
('019a2f00-4444-7000-8000-000000000002', '019a2f00-3333-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000005', 1, 1),
('019a2f00-4444-7000-8000-000000000003', '019a2f00-3333-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000007', 1, 1),
('019a2f00-4444-7000-8000-000000000004', '019a2f00-3333-7000-8000-000000000002', '019a2f00-1111-7000-8000-000000000001', 1, 1),
('019a2f00-4444-7000-8000-000000000005', '019a2f00-3333-7000-8000-000000000002', '019a2f00-1111-7000-8000-000000000003', 1, 1),
('019a2f00-4444-7000-8000-000000000006', '019a2f00-3333-7000-8000-000000000002', '019a2f00-1111-7000-8000-000000000006', 1, 1),
('019a2f00-4444-7000-8000-000000000007', '019a2f00-3333-7000-8000-000000000002', '019a2f00-1111-7000-8000-000000000008', 1, 1);

INSERT IGNORE INTO `quotations` (
  `id`, `quotation_number`, `booking_id`, `customer_id`, `version_no`,
  `items_snapshot_json`, `subtotal`, `additional_fees_json`, `discount_amount`, `discount_reason`,
  `grand_total`, `dp_percentage`, `valid_until`, `terms_text`, `status`, `approved_at`
) VALUES
(
  '019a2f00-4900-7000-8000-000000000001', 'QT-202612-001',
  '019a2f00-3333-7000-8000-000000000001', '019a2f00-2222-7000-8000-000000000001', 1,
  '[{"equipmentId":"point-source-sound","sku":"SS-PS-10K","name":"Paket Sound System Point Source 5.000W - 10.000W","qty":1,"duration":1,"unitPrice":2500000},{"equipmentId":"stage-lighting-rig","sku":"LT-BEAM-PAR","name":"Paket Stage Lighting Moving Beam 380W & Par LED","qty":1,"duration":1,"unitPrice":3500000},{"equipmentId":"silent-genset-power","sku":"PWR-GEN-60K","name":"Genset Silent Event 45 kVA - 100 kVA","qty":1,"duration":1,"unitPrice":2200000}]',
  8200000.00,
  '[{"label":"Transportasi & Instalasi Bantul","amount":350000}]',
  0.00, '',
  8550000.00, 40, '2026-12-20',
  'Harga mencakup instalasi, soundcheck, operator standby, dan bongkar pasca acara. DP 40% untuk penguncian jadwal.',
  'Sent', NULL
),
(
  '019a2f00-4900-7000-8000-000000000002', 'QT-202612-002',
  '019a2f00-3333-7000-8000-000000000002', '019a2f00-2222-7000-8000-000000000002', 1,
  '[{"equipmentId":"line-array-system","sku":"SS-LA-40K","name":"Paket Sound System Line Array 20.000W - 40.000W","qty":1,"duration":1,"unitPrice":7500000},{"equipmentId":"digital-mixer-console","sku":"MX-DIG-32","name":"Digital Audio Console Midas & Yamaha 32-Channel","qty":1,"duration":1,"unitPrice":1200000},{"equipmentId":"drum-backline-gear","sku":"BK-DRUM-AMP","name":"Paket Backline Drum Sonor & Amplifier Marshall","qty":1,"duration":1,"unitPrice":2800000},{"equipmentId":"stage-rigging-truss","sku":"RG-TRUSS-10X8","name":"Rigging Aluminium Truss & Panggung Moduler 10x8m","qty":1,"duration":1,"unitPrice":6000000}]',
  17500000.00,
  '[{"label":"Mobilisasi Truk & Kru Rigging Sleman","amount":500000}]',
  500000.00, 'Paket Bundling Pensi Kampus',
  17500000.00, 40, '2026-12-18',
  'Harga mencakup loading H-1, rigging sertifikasi beban, kru standby penuh, dan pembongkaran malam hari.',
  'Approved', '2026-12-03 09:00:00'
);

INSERT IGNORE INTO `rental_orders` (
  `id`, `order_number`, `booking_id`, `quotation_id`, `customer_id`, `status`,
  `subtotal`, `additional_fees_total`, `discount_amount`, `grand_total`, `prep_checked_json`
) VALUES
(
  '019a2f00-5555-7000-8000-000000000001', 'RO-202612-001',
  '019a2f00-3333-7000-8000-000000000002', '019a2f00-4900-7000-8000-000000000002',
  '019a2f00-2222-7000-8000-000000000002',
  'Confirmed', 17500000.00, 500000.00, 500000.00, 17500000.00, '[]'
);

INSERT IGNORE INTO `rental_order_items` (
  `id`, `rental_order_id`, `equipment_id`, `sku_snapshot`, `name_snapshot`,
  `qty`, `duration_units`, `unit_price_snapshot`, `line_subtotal`
) VALUES
('019a2f00-5600-7000-8000-000000000001', '019a2f00-5555-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000001', 'SS-LA-40K', 'Paket Sound System Line Array 20.000W - 40.000W', 1, 1, 7500000.00, 7500000.00),
('019a2f00-5600-7000-8000-000000000002', '019a2f00-5555-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000003', 'MX-DIG-32', 'Digital Audio Console Midas & Yamaha 32-Channel', 1, 1, 1200000.00, 1200000.00),
('019a2f00-5600-7000-8000-000000000003', '019a2f00-5555-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000006', 'BK-DRUM-AMP', 'Paket Backline Drum Sonor & Amplifier Marshall', 1, 1, 2800000.00, 2800000.00),
('019a2f00-5600-7000-8000-000000000004', '019a2f00-5555-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000008', 'RG-TRUSS-10X8', 'Rigging Aluminium Truss & Panggung Moduler 10x8m', 1, 1, 6000000.00, 6000000.00);

INSERT IGNORE INTO `equipment_availability` (
  `id`, `equipment_id`, `rental_order_id`, `start_date`, `end_date`, `allocated_qty`, `allocation_status`
) VALUES
('019a2f00-6666-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000001', '019a2f00-5555-7000-8000-000000000001', '2026-12-20', '2026-12-20', 1, 'Locked'),
('019a2f00-6666-7000-8000-000000000002', '019a2f00-1111-7000-8000-000000000003', '019a2f00-5555-7000-8000-000000000001', '2026-12-20', '2026-12-20', 1, 'Locked'),
('019a2f00-6666-7000-8000-000000000003', '019a2f00-1111-7000-8000-000000000006', '019a2f00-5555-7000-8000-000000000001', '2026-12-20', '2026-12-20', 1, 'Locked'),
('019a2f00-6666-7000-8000-000000000004', '019a2f00-1111-7000-8000-000000000008', '019a2f00-5555-7000-8000-000000000001', '2026-12-20', '2026-12-20', 1, 'Locked');

INSERT IGNORE INTO `invoices` (
  `id`, `invoice_number`, `rental_order_id`, `customer_id`, `invoice_type`,
  `total_amount`, `dp_required_amount`, `verified_paid_amount`, `remaining_amount`,
  `payment_status`, `due_date`
) VALUES
(
  '019a2f00-7100-7000-8000-000000000001', 'INV-202612-001',
  '019a2f00-5555-7000-8000-000000000001', '019a2f00-2222-7000-8000-000000000002',
  'DP', 17500000.00, 7000000.00, 7000000.00, 10500000.00,
  'Partially Paid', '2026-12-19'
);

INSERT IGNORE INTO `payments` (
  `id`, `payment_code`, `receipt_number`, `invoice_id`, `payment_stage`,
  `amount`, `payment_date`, `payment_method`, `reference_no`, `proof_file_url`,
  `verification_status`, `verified_at`, `notes`
) VALUES
(
  '019a2f00-7200-7000-8000-000000000001', 'PAY-202612-001', 'RCP-202612-001',
  '019a2f00-7100-7000-8000-000000000001', 'DP',
  7000000.00, '2026-12-03', 'Transfer BCA', 'BCA-20261203-7001', NULL,
  'Verified', '2026-12-03 10:15:00', 'DP 40% Pensi Kampus diterima dan diverifikasi.'
);

INSERT IGNORE INTO `maintenance_records` (
  `id`, `equipment_id`, `rental_order_id`, `affected_qty`, `issue_description`, `maintenance_status`
) VALUES
(
  '019a2f00-7300-7000-8000-000000000001', '019a2f00-1111-7000-8000-000000000003', NULL,
  1, 'Kalibrasi motorized fader channel 9-12 berkala di workshop Bantul.', 'In Progress'
),
(
  '019a2f00-7300-7000-8000-000000000002', '019a2f00-1111-7000-8000-000000000009', NULL,
  2, 'Penggantian 2 modul tile LED P3.91 dan pengecekan power supply cadangan.', 'Open'
);
