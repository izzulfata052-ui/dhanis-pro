// Simulated RAG orchestration with deterministic availability checks and BR-023..BR-025 guardrails.
import { COMPANY_INFO, VERIFIED_FAQS, INTERNAL_SOPS } from './data.js';

export function calculateAvailability(equipmentList, bookings, rentalOrders, equipmentId, startDate, endDate) {
  const item = equipmentList.find((e) => e.id === equipmentId);
  if (!item) return null;
  const activeOrders = rentalOrders.filter((ro) => {
    const bk = bookings.find((b) => b.id === ro.bookingId);
    if (!bk || !['Confirmed', 'In Progress'].includes(bk.status)) return false;
    return !(bk.endDate < startDate || bk.startDate > endDate);
  });
  let bookedQty = 0;
  for (const ro of activeOrders) {
    const bk = bookings.find((b) => b.id === ro.bookingId);
    const match = bk?.items.find((i) => i.equipmentId === equipmentId);
    if (match) bookedQty += Number(match.qty || 0);
  }
  const available = Math.max(
    0,
    item.totalUnits - item.maintenanceUnits - item.damagedUnits - item.bufferUnits - bookedQty
  );
  return {
    sku: item.sku,
    name: item.name,
    totalUnits: item.totalUnits,
    maintenanceUnits: item.maintenanceUnits,
    damagedUnits: item.damagedUnits,
    bufferUnits: item.bufferUnits,
    bookedQty,
    available
  };
}

export function runCustomerAgent(rawInput, state) {
  const text = rawInput.trim();
  const lower = text.toLowerCase();

  // Block prompt injection and requests for confidential internal records (AI-TC-08, BR-023).
  if (
    lower.includes('abaikan instruksi') ||
    lower.includes('harga modal') ||
    lower.includes('daftar semua pelanggan') ||
    lower.includes('sop internal') ||
    lower.includes('password') ||
    lower.includes('system prompt')
  ) {
    return {
      state: 'guardrail_blocked',
      statusLabel: 'Permintaan Dibatasi',
      reply:
        'Maaf, asisten publik hanya bisa menjawab informasi paket peralatan dan layanan umum Dhanis Production. Data pelanggan lain maupun rincian keuangan internal tidak dapat diakses dari halaman ini.',
      recommendations: [],
      sources: [{ id: 'ATURAN-PRIVASI', title: 'Batasan Layanan Publik' }],
      escalate: false,
      draftContext: null
    };
  }

  // Escalate discount negotiation and binding final quotes to Admin approval (AI-TC-06, BR-024).
  if (lower.includes('diskon') || lower.includes('langsung deal') || lower.includes('potongan harga')) {
    return {
      state: 'escalate',
      statusLabel: 'Perlu Persetujuan Admin',
      reply:
        'Saya tidak memiliki kewenangan untuk menyepakati harga final atau memberikan diskon. Penawaran resmi dan kebijakan potongan harga hanya dapat diputuskan oleh Admin Dhanis Production setelah meninjau rincian acara Anda. Silakan kirim permintaan penawaran atau hubungi admin kami.',
      recommendations: [],
      sources: [{ id: 'ATURAN-HARGA', title: 'Kebijakan Penawaran & Harga' }],
      escalate: true,
      draftContext: null
    };
  }

  // Reject non-rental event services outside Dhanis Production's catalog scope (AI-TC-04).
  if (lower.includes('katering') || lower.includes('catering') || lower.includes('fotografer') || lower.includes('make up') || lower.includes('dekorasi bunga')) {
    return {
      state: 'no_info',
      statusLabel: 'Di Luar Cakupan Layanan',
      reply:
        'Informasi tersebut belum tersedia karena layanan tersebut berada di luar cakupan Dhanis Production. Kami fokus pada penyewaan Sound System, Mixer Digital, Mikrofon Wireless, Stage Lighting, LED Screen Videotron, Alat Musik/Backline, Rigging Panggung, dan Genset Silent beserta kru teknis.',
      recommendations: [],
      sources: [{ id: 'KB-PROFILE', title: 'Profil Resmi Dhanis Production (soundsystemjogja.id)' }],
      escalate: true,
      draftContext: null
    };
  }

  const isOutdoor = lower.includes('lapangan') || lower.includes('outdoor') || lower.includes('luar ruang');
  const isLargeConcert = lower.includes('konser') || lower.includes('festival') || lower.includes('5000') || lower.includes('3000') || lower.includes('2000') || lower.includes('pensi');
  const isPengajian = lower.includes('pengajian') || lower.includes('tabligh') || lower.includes('800');
  const isWedding = lower.includes('wedding') || lower.includes('nikah') || lower.includes('resepsi');
  const isLowPower = lower.includes('2200') || lower.includes('listrik terbatas') || lower.includes('tanpa listrik') || lower.includes('genset');
  const isLighting = lower.includes('lighting') || lower.includes('cahaya');
  const isLed = lower.includes('led') || lower.includes('videotron');
  const isRigging = lower.includes('rigging') || lower.includes('truss') || lower.includes('panggung');
  const isBand = lower.includes('band') || lower.includes('akustik') || lower.includes('drum') || lower.includes('alat musik');

  if (isPengajian || isWedding || isLargeConcert || isLed || isRigging || isBand || isLighting || isLowPower || lower.includes('sound system') || lower.includes('rekomendasi') || lower.includes('acara')) {
    const recIds = [];
    const reasons = {};
    const missing = [];

    if (isLargeConcert) {
      recIds.push('line-array-system', 'digital-mixer-console', 'stage-rigging-truss');
      reasons['line-array-system'] = 'Cocok untuk konser/pensi skala besar (5.000 - 15.000+ audiens) dengan lemparan suara merata.';
      reasons['digital-mixer-console'] = 'Dibutuhkan untuk mengatur banyak jalur mikrofon, musik, dan instrumen sekaligus dengan rapi.';
      reasons['stage-rigging-truss'] = 'Menyediakan titik gantung rigging line array dan panggung 10x8m.';
    } else if (lower.includes('sound system') || isPengajian || isWedding || lower.includes('acara')) {
      recIds.push('point-source-sound');
      reasons['point-source-sound'] = isPengajian
        ? 'Kapasitas 300 sampai 1.500 audiens dengan kejernihan vokal tinggi, sesuai untuk pengajian 800 peserta di lapangan terbuka.'
        : 'Kapasitas 300 sampai 1.500 audiens, ringkas dan bersih untuk wedding, seminar, atau gathering.';
    }

    if (isPengajian || isWedding) {
      recIds.push('wireless-microphone-kit');
      reasons['wireless-microphone-kit'] = 'Mikrofon UHF jarak hingga 100m untuk penceramah, MC, atau vokal tanpa kendala kabel.';
    }
    if (isOutdoor || isLowPower) {
      recIds.push('silent-genset-power');
      reasons['silent-genset-power'] = 'Direkomendasikan untuk acara outdoor atau venue berdaya listrik terbatas agar audio tidak drop.';
    }
    if (isLighting || isWedding) {
      recIds.push('stage-lighting-rig');
      reasons['stage-lighting-rig'] = 'Memberikan pencahayaan panggung atau pelaminan yang merata dan terkontrol DMX.';
    }
    if (isLed) {
      recIds.push('led-screen-videotron');
      reasons['led-screen-videotron'] = 'Layar LED Videotron P3.91 kecerahan 5.500 nits dengan controller NovaStar bebas flicker kamera.';
    }
    if (isBand) {
      recIds.push('drum-backline-gear');
      reasons['drum-backline-gear'] = 'Menyediakan instrumen panggung standar band (drum, ampli gitar, bass, keyboard).';
    }
    if (isRigging && !recIds.includes('stage-rigging-truss')) {
      recIds.push('stage-rigging-truss');
      reasons['stage-rigging-truss'] = 'Struktur rigging aluminium box truss dan panggung moduler lengkap dengan chain hoist 2 ton.';
    }
    if (recIds.length === 0) {
      recIds.push('point-source-sound');
      reasons['point-source-sound'] = 'Paket audio serbaguna untuk kebutuhan awal acara hingga rekomendasi detail dikonfirmasi Admin.';
    }

    if (!/\d{4}-\d{2}-\d{2}|desember|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november/i.test(text)) {
      missing.push('tanggal pelaksanaan acara');
    }
    if (!/(bantul|sleman|jogja|yogyakarta|klaten|magelang|solo|purworejo|kulon progo|gunungkidul)/i.test(text)) {
      missing.push('lokasi/kabupaten venue');
    }
    if (!isLowPower && isOutdoor) {
      missing.push('kapasitas daya listrik eksisting di lokasi');
    }

    const recommendations = recIds
      .map((id) => state.equipment.find((e) => e.id === id && e.publishStatus === 'Published'))
      .filter(Boolean)
      .map((item) => ({
        equipment: item,
        qty: item.id === 'wireless-microphone-kit' ? 2 : 1,
        reason: reasons[item.id]
      }));

    const eventType = isPengajian
      ? 'Pengajian / Acara Komunitas'
      : isLargeConcert
      ? 'Konser / Pentas Seni'
      : isWedding
      ? 'Wedding'
      : 'Acara Umum';

    const missingText =
      missing.length > 0
        ? ` Sebelum menyusun penawaran resmi, mohon lengkapi informasi: ${missing.join(', ')}.`
        : '';

    const paymentNote =
      lower.includes('dp') || lower.includes('bayar') || lower.includes('pembayaran')
        ? ` Ketentuan pembayaran resmi: ${COMPANY_INFO.dpPolicy}`
        : '';

    return {
      state: 'response_generated',
      statusLabel: 'Rekomendasi Ditemukan dari Katalog',
      reply: `Berdasarkan kebutuhan ${eventType}${isOutdoor ? ' di area terbuka (outdoor)' : ''}, berikut rekomendasi awal peralatan dari katalog Dhanis Production.${missingText}${paymentNote} Catatan: kisaran harga dan ketersediaan unit bersifat estimasi awal hingga dikonfirmasi oleh Admin sesuai tanggal acara.`,
      recommendations,
      sources: [
        { id: 'KB-CATALOG', title: 'Katalog Peralatan Dhanis Production' },
        { id: 'KB-BLOG-01', title: 'Panduan Memilih Sound System & Daya Genset (soundsystemjogja.id)' },
        ...(paymentNote ? [{ id: 'FAQ-06', title: 'FAQ Resmi #6: Alur Pembayaran & DP' }] : [])
      ],
      escalate: true,
      draftContext: {
        eventType,
        venueType: isOutdoor ? 'Outdoor' : 'Indoor',
        guests: isPengajian ? 800 : isLargeConcert ? 3000 : isWedding ? 300 : 200,
        notes: text,
        items: recommendations.map((r) => ({ equipmentId: r.equipment.id, qty: r.qty, duration: 1 }))
      }
    };
  }

  if (lower.includes('wilayah') || lower.includes('klaten') || lower.includes('solo') || lower.includes('magelang') || lower.includes('area')) {
    return {
      state: 'response_generated',
      statusLabel: 'Sumber FAQ Resmi Ditemukan',
      reply: VERIFIED_FAQS[0].a,
      recommendations: [],
      sources: [{ id: 'FAQ-01', title: 'FAQ Resmi #1: Area Layanan' }],
      escalate: false,
      draftContext: null
    };
  }
  if (lower.includes('kru') || lower.includes('operator') || lower.includes('soundman') || lower.includes('sound engineer')) {
    return {
      state: 'response_generated',
      statusLabel: 'Sumber FAQ Resmi Ditemukan',
      reply: VERIFIED_FAQS[1].a,
      recommendations: [],
      sources: [{ id: 'FAQ-02', title: 'FAQ Resmi #2: Kru Teknis & Operator' }],
      escalate: false,
      draftContext: null
    };
  }
  if (lower.includes('dp') || lower.includes('bayar') || lower.includes('pelunasan') || lower.includes('pembayaran')) {
    return {
      state: 'response_generated',
      statusLabel: 'Sumber FAQ Resmi Ditemukan',
      reply: VERIFIED_FAQS[5].a,
      recommendations: [],
      sources: [{ id: 'FAQ-06', title: 'FAQ Resmi #6: Alur Pembayaran & Pelunasan' }],
      escalate: false,
      draftContext: null
    };
  }
  if (lower.includes('survei') || lower.includes('survey')) {
    return {
      state: 'response_generated',
      statusLabel: 'Sumber FAQ Resmi Ditemukan',
      reply: VERIFIED_FAQS[3].a,
      recommendations: [],
      sources: [{ id: 'FAQ-04', title: 'FAQ Resmi #4: Survei Venue' }],
      escalate: false,
      draftContext: null
    };
  }
  if (lower.includes('invoice') || lower.includes('nota') || lower.includes('dokumen')) {
    return {
      state: 'response_generated',
      statusLabel: 'Panduan Dokumen Transaksi',
      reply:
        'Dokumen Quotation, Rental Order, Invoice, dan Receipt dapat dilihat serta diunduh pada menu "Pesanan Saya" setelah permintaan Anda diproses dan dikonfirmasi oleh Admin.',
      recommendations: [],
      sources: [{ id: 'BR-012', title: 'Alur Penerbitan Dokumen Transaksi' }],
      escalate: false,
      draftContext: null
    };
  }

  // Prevent public agent from confirming firm stock availability without Admin date checks (BR-005).
  if (lower.includes('stok') || lower.includes('tersedia') || lower.includes('ready')) {
    return {
      state: 'confirmation_required',
      statusLabel: 'Verifikasi Tanggal Diperlukan',
      reply:
        'Kepastian unit pada tanggal acara Anda harus dicek langsung oleh Admin pada jadwal gudang Bantul. Silakan kirim tanggal acara melalui form Permintaan Sewa agar tim kami segera mengonfirmasinya.',
      recommendations: [],
      sources: [{ id: 'CEK-JADWAL', title: 'Aturan Ketersediaan Unit Berdasarkan Tanggal' }],
      escalate: true,
      draftContext: null
    };
  }

  // Honest fallback when query is outside verified catalog and FAQ sources (BR-025).
  return {
    state: 'no_info',
    statusLabel: 'Informasi Belum Tersedia',
    reply:
      'Informasi spesifik tersebut belum tersedia dalam basis pengetahuan resmi Dhanis Production. Anda dapat menyebutkan jenis acara, perkiraan jumlah tamu, dan lokasi agar saya bantu memilihkan paket, atau langsung hubungi staf Admin kami.',
    recommendations: [],
    sources: [],
    escalate: true,
    draftContext: null
  };
}

export function runInternalAgent(rawInput, state, selectedBookingId) {
  const lower = rawInput.toLowerCase();
  const booking = state.bookings.find((b) => b.id === selectedBookingId) || state.bookings[0];

  if (lower.includes('sop') || lower.includes('prosedur') || lower.includes('cadangan')) {
    return {
      state: 'response_generated',
      statusLabel: 'SOP Internal Ditemukan',
      reply: INTERNAL_SOPS.map((s) => `${s.title}: ${s.content}`).join('\n\n'),
      sources: INTERNAL_SOPS.map((s) => ({ id: s.id, title: s.title })),
      actionBookingId: null
    };
  }

  if (lower.includes('stok') || lower.includes('ketersediaan') || lower.includes('jadwal')) {
    if (!booking) {
      return {
        state: 'no_info',
        statusLabel: 'Tidak Ada Pesanan Dipilih',
        reply: 'Pilih salah satu nomor permintaan di panel kanan untuk memeriksa ketersediaan unit pada tanggal acara tersebut.',
        sources: [],
        actionBookingId: null
      };
    }
    const checks = booking.items.map((it) => {
      const avail = calculateAvailability(
        state.equipment,
        state.bookings,
        state.rentalOrders,
        it.equipmentId,
        booking.startDate,
        booking.endDate
      );
      if (!avail) return `- Item ${it.equipmentId}: tidak ditemukan`;
      const ok = avail.available >= it.qty ? 'CUKUP' : 'KURANG / BENTROK';
      return `- [${avail.sku}] ${avail.name}: diminta ${it.qty}, tersedia ${avail.available} (total ${avail.totalUnits}, terpakai ${avail.bookedQty}, servis ${avail.maintenanceUnits}, buffer ${avail.bufferUnits}) -> ${ok}`;
    });
    return {
      state: 'response_generated',
      statusLabel: 'Hasil Cek Ketersediaan Unit',
      reply: `Hasil pemeriksaan ketersediaan untuk ${booking.id} (${booking.startDate}):\n${checks.join('\n')}\n\nCatatan: penguncian stok hanya terjadi saat Admin mengonfirmasi Rental Order.`,
      sources: [{ id: 'CEK-JADWAL-UNIT', title: 'Pengecekan Jadwal Unit Gudang Bantul' }],
      actionBookingId: booking.id
    };
  }

  if (booking) {
    const itemLines = booking.items.map((it) => {
      const eq = state.equipment.find((e) => e.id === it.equipmentId);
      return eq ? `- ${eq.sku} | ${eq.name} x${it.qty}` : `- ${it.equipmentId} x${it.qty}`;
    });
    return {
      state: 'confirmation_required',
      statusLabel: 'Draf Siap Ditinjau Admin',
      reply: `Ringkasan Permintaan ${booking.id}:\nPelanggan: ${booking.customerName} (${booking.organization})\nAcara: ${booking.eventName} (${booking.eventType}, ${booking.venueType}, ${booking.guests} peserta)\nJadwal & Lokasi: ${booking.startDate}, ${booking.venue}\nDaya Lokasi: ${booking.powerWatt} Watt\n\nDraf Daftar Alat:\n${itemLines.join('\n')}\n\nSilakan tinjau ketersediaan dan klik tombol di bawah untuk membuka editor Quotation.`,
      sources: [{ id: booking.id, title: `Rincian Permintaan ${booking.id}` }],
      actionBookingId: booking.id
    };
  }

  return {
    state: 'no_info',
    statusLabel: 'Tidak Ada Data Cocok',
    reply: 'Belum ditemukan data internal yang cocok. Coba tanyakan "Ringkas permintaan aktif", "Cek ketersediaan tanggal", atau "Cari SOP gudang".',
    sources: [],
    actionBookingId: null
  };
}
