import { query } from './db.mjs';
import { jsonOk, jsonErr, readJsonBody, readSession } from './auth.mjs';

export const COMPANY_CONTEXT = {
  name: 'Dhanis Production (Dhanis Pro)',
  website: 'https://www.soundsystemjogja.id/',
  address: 'Jl. Diponegoro No.12, Babadan, Bantul, Kec. Bantul, Kabupaten Bantul, DIY 55711',
  whatsapp: '+62 856-4276-0440',
  whatsappDigits: '6285642760440',
  whatsappUrl: 'https://wa.me/6285642760440',
  email: 'dhanispro@gmail.com',
  serviceArea: 'Seluruh DIY (Kota Yogyakarta, Sleman, Bantul, Kulon Progo, Gunungkidul) dan Jawa Tengah sekitar (Klaten, Magelang, Purworejo, Solo)',
  hours: 'Layanan konsultasi & pemesanan 24 jam setiap hari',
  dpPolicy: 'DP 30% - 50% diperlukan saat konfirmasi pesanan; pelunasan maksimal H-0 sebelum acara dimulai. Harga final dan kepastian ketersediaan unit hanya sah melalui Quotation resmi dari Admin.',
};

export function normalizeModel(raw) {
  const m = String(raw || '').trim();
  if (!m) return 'gemini-2.5-flash-lite';
  return m;
}

async function fetchEquipmentContext() {
  const r = await query(
    `SELECT e.sku, e.name, c.name AS category_label, e.unit_price, e.price_unit,
            e.total_units, e.maintenance_units, e.damaged_units, e.buffer_units, e.description
     FROM equipment e
     INNER JOIN equipment_categories c ON c.id = e.category_id
     WHERE e.publish_status = 'Published' AND e.deleted_at IS NULL
     ORDER BY c.sort_order ASC, e.name ASC`
  );
  return r.rows;
}

function buildDeterministicReply(message, equipmentRows, scope) {
  const lower = String(message || '').toLowerCase();
  if (scope === 'internal') {
    const summary = equipmentRows
      .slice(0, 5)
      .map((e) => `- \`${e.sku}\` ${e.name} (Total: ${e.total_units}, Maintenance: ${e.maintenance_units}, Buffer: ${e.buffer_units})`)
      .join('\n');
    return {
      reply: `Ringkasan data gudang aktif dari daftar paket resmi Dhanis Production:\n\n${summary}\n\nUntuk mengecek bentrok tanggal spesifik, gunakan menu **Inventaris & Cek Tanggal** atau **Kalender Bulanan** pada Manajemen Booking.`,
      sources: [{ id: 'DB-INV', title: 'Inventaris Daftar Paket Resmi Dhanis Production' }],
      provider: 'katalog-resmi',
      model: 'daftar-paket-resmi',
      statusLabel: 'Tersambung Ke Katalog Resmi',
    };
  }

  if (/(whatsapp|\bwa\b|telepon|telp|nomor|kontak|hubungi|admin|alamat|lokasi|gudang|workshop|email|jam\s*buka|area\s*layanan|\bdp\b|pelunasan)/i.test(lower)) {
    return {
      reply:
        `Berikut informasi kontak & layanan resmi **${COMPANY_CONTEXT.name}**:\n\n` +
        `- **WhatsApp / Telepon (24 Jam):** ${COMPANY_CONTEXT.whatsapp} (${COMPANY_CONTEXT.whatsappUrl})\n` +
        `- **Email:** ${COMPANY_CONTEXT.email}\n` +
        `- **Alamat Workshop & Gudang:** ${COMPANY_CONTEXT.address}\n` +
        `- **Area Layanan:** ${COMPANY_CONTEXT.serviceArea}\n` +
        `- **Jam Konsultasi:** ${COMPANY_CONTEXT.hours}\n` +
        `- **Kebijakan DP:** ${COMPANY_CONTEXT.dpPolicy}`,
      sources: [{ id: 'KB-CATALOG', title: 'Daftar Paket Resmi Dhanis Production' }],
      provider: 'katalog-resmi',
      model: 'daftar-paket-resmi',
      statusLabel: 'Tersambung Ke Katalog Resmi',
    };
  }

  const recs = [];
  if (/(konser|pensi|festival|lapangan|1000|2000|5000)/i.test(lower)) {
    recs.push('SS-LA-40K', 'MX-DIG-32', 'RG-TRUSS-10X8', 'PWR-GEN-60K');
  } else if (/(wedding|nikah|resepsi|pengajian|seminar|gathering)/i.test(lower)) {
    recs.push('SS-PS-10K', 'MIC-SH-SEN', 'LT-BEAM-PAR', 'PWR-GEN-60K');
  } else {
    recs.push('SS-PS-10K', 'MIC-SH-SEN', 'LT-BEAM-PAR');
  }

  const picked = equipmentRows.filter((e) => recs.includes(e.sku));
  const lines = picked.map((e) => `- **${e.name}** (\`${e.sku}\`): Rp ${Number(e.unit_price).toLocaleString('id-ID')} ${e.price_unit}`).join('\n');
  return {
    reply: `Halo! Berdasarkan kebutuhan yang Anda sampaikan, berikut rekomendasi awal dari katalog resmi Dhanis Production Yogyakarta:\n\n${lines}\n\nHarga di atas bersifat indikatif. Silakan lanjutkan ke halaman **Pengajuan Sewa** atau hubungi WhatsApp resmi ${COMPANY_CONTEXT.whatsapp} (${COMPANY_CONTEXT.whatsappUrl}) agar Admin kami menyiapkan penawaran resmi.`,
    sources: [{ id: 'KB-CATALOG', title: 'Daftar Paket Resmi Dhanis Production' }],
    provider: 'katalog-resmi',
    model: 'daftar-paket-resmi',
    statusLabel: 'Tersambung Ke Katalog Resmi',
  };
}

async function generateAiReply(message, scope) {
  const equipmentRows = await fetchEquipmentContext();
  const apiKey = process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '';
  const model = normalizeModel(process.env.GEMINI_MODEL || process.env.AI_MODEL || 'gemini-2.5-flash-lite');

  if (!apiKey) {
    return buildDeterministicReply(message, equipmentRows, scope);
  }

  const catalogText = equipmentRows
    .map((e) => {
      const priceText = scope === 'internal'
        ? `Total ${e.total_units}, Maint ${e.maintenance_units}, Buffer ${e.buffer_units}`
        : `Rp ${Number(e.unit_price).toLocaleString('id-ID')} ${e.price_unit}`;
      return `- [${e.sku}] ${e.name} (${e.category_label}): ${priceText}. ${e.description || ''}`;
    })
    .join('\n');

  const companyInfoText = [
    `Nama: ${COMPANY_CONTEXT.name}`,
    `Website: ${COMPANY_CONTEXT.website}`,
    `WhatsApp / Telepon Resmi (24 Jam): ${COMPANY_CONTEXT.whatsapp} (link: ${COMPANY_CONTEXT.whatsappUrl})`,
    `Email Resmi: ${COMPANY_CONTEXT.email}`,
    `Alamat Workshop & Gudang: ${COMPANY_CONTEXT.address}`,
    `Area Layanan: ${COMPANY_CONTEXT.serviceArea}`,
    `Jam Layanan: ${COMPANY_CONTEXT.hours}`,
    `Kebijakan Pembayaran: ${COMPANY_CONTEXT.dpPolicy}`,
  ].join('\n');

  const sysPrompt =
    scope === 'internal'
      ? `Anda adalah asisten operasional internal Dhanis Production Yogyakarta. Jawab ringkas dalam Bahasa Indonesia memakai fakta perusahaan & inventaris berikut. Jangan mengarang stok, harga, nomor telepon, atau alamat:\n\n[INFO PERUSAHAAN RESMI]\n${companyInfoText}\n\n[INVENTARIS]\n${catalogText}`
      : `Anda adalah asisten konsultasi pelanggan Dhanis Production Yogyakarta (sewa sound system, lighting, LED videotron, genset, backline, rigging di DIY & Jateng). Jawab ramah, singkat, akurat dalam Bahasa Indonesia berdasarkan informasi resmi & daftar paket resmi berikut. WAJIB gunakan nomor WhatsApp resmi ${COMPANY_CONTEXT.whatsapp} (${COMPANY_CONTEXT.whatsappUrl}) setiap kali menyebut atau diminta nomor WhatsApp/kontak. DILARANG mengarang nomor telepon, email, alamat, atau harga:\n\n[INFO PERUSAHAAN RESMI]\n${companyInfoText}\n\n[DAFTAR PAKET RESMI]\n${catalogText}`;

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: sysPrompt }] },
        contents: [{ role: 'user', parts: [{ text: String(message).slice(0, 1500) }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 700 },
      }),
    });
    if (!r.ok) {
      return buildDeterministicReply(message, equipmentRows, scope);
    }
    const payload = await r.json();
    const text = payload?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    if (!text) return buildDeterministicReply(message, equipmentRows, scope);
    return {
      reply: text,
      sources: [{ id: 'KB-CATALOG', title: 'Daftar Paket Resmi Dhanis Production' }],
      provider: 'katalog-resmi',
      model: 'daftar-paket-resmi',
      statusLabel: 'Tersambung Ke Katalog Resmi',
    };
  } catch {
    return buildDeterministicReply(message, equipmentRows, scope);
  }
}

export async function handleAiChat(req, res) {
  const body = await readJsonBody(req, 16384);
  const message = String(body.message || '').trim();
  const scope = body.scope === 'internal' ? 'internal' : 'customer';
  if (!message) return jsonErr(res, 'VALIDATION_ERROR', 'Pesan tidak boleh kosong.', 422);

  if (scope === 'internal') {
    const sess = readSession(req);
    if (!sess || !['admin', 'staff', 'owner'].includes(sess.role)) {
      return jsonErr(res, 'UNAUTHORIZED', 'Akses AI internal memerlukan login tim.', 401);
    }
  }

  const out = await generateAiReply(message, scope);
  return jsonOk(res, out);
}

export async function handleAiStream(req, res) {
  const body = await readJsonBody(req, 16384);
  const message = String(body.message || '').trim();
  const scope = body.scope === 'internal' ? 'internal' : 'customer';
  if (!message) return jsonErr(res, 'VALIDATION_ERROR', 'Pesan tidak boleh kosong.', 422);

  if (scope === 'internal') {
    const sess = readSession(req);
    if (!sess || !['admin', 'staff', 'owner'].includes(sess.role)) {
      return jsonErr(res, 'UNAUTHORIZED', 'Akses AI internal memerlukan login tim.', 401);
    }
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.write(`event: status\ndata: ${JSON.stringify({ label: 'Menganalisis kebutuhan acara...' })}\n\n`);

  const out = await generateAiReply(message, scope);
  const words = out.reply.split(/(\s+)/);
  let buf = '';
  for (let i = 0; i < words.length; i += 1) {
    buf += words[i];
    if (i % 6 === 5 || i === words.length - 1) {
      res.write(`event: delta\ndata: ${JSON.stringify({ text: buf })}\n\n`);
      buf = '';
    }
  }
  res.write(`event: done\ndata: ${JSON.stringify(out)}\n\n`);
  res.end();
}

export async function handleAiReset(req, res) {
  return jsonOk({ reset: true });
}
