// ============================================================================
// SILADES - SISTEM TATAKELOLA KEUANGAN PEMERINTAH DESA AIR NYATOH
// ============================================================================

const MASTER = window.SILADES_MASTER || {
  kegiatan: [],
  objek: [],
  sumberDana: [],
  jenisSpp: ['Panjar', 'Definitif', 'Pembiayaan'],
  statusVerifikasi: ['Disetujui (Layak Bayar)', 'Revisi / Lengkapi Berkas', 'Menunggu Verifikasi Sekdes', 'Ditolak'],
  statusSpj: ['Selesai / Lengkap', 'Proses Verifikasi', 'Belum SPJ'],
  pka: ['Kasi Pemerintahan', 'Kasi Kesejahteraan', 'Kasi Pelayanan', 'Kaur Tata Usaha & Umum', 'Kaur Perencanaan'],
  bidang: [
    '1 - Penyelenggaraan Pemerintahan Desa',
    '2 - Pelaksanaan Pembangunan Desa',
    '3 - Pembinaan Kemasyarakatan Desa',
    '4 - Pemberdayaan Masyarakat Desa',
    '5 - Penanggulangan Bencana, Darurat & Mendesak'
  ]
};

const BULAN_LIST = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const ROLE_LABELS = {
  GUEST: 'Mode PENGUNJUNG (Hanya Baca)',
  KAUR_KEUANGAN: 'KAUR KEUANGAN / BENDAHARA',
  SEKDES: 'SEKRETARIS DESA (Verifikator)',
  KADES: 'KEPALA DESA (Approval)',
  PKA: 'PELAKSANA KEGIATAN (PKA)'
};

let state = {
  tahun: localStorage.getItem('silades_ta') || '2026',
  role: sessionStorage.getItem('silades_role') || 'GUEST',
  view: 'dashboard',
  fbDb: null,
  fbConnected: false,
  cloudConfig: JSON.parse(localStorage.getItem('silades_cloud_cfg') || '{"driveUrl":"","firebaseJson":""}'),
  data: {}
};

function defaultYearData(ta) {
  return {
    umum: {
      namaDesa: 'PEMERINTAH DESA AIR NYATOH',
      kecamatan: 'Simpang Teritip',
      kabupaten: 'Bangka Barat',
      provinsi: 'Kepulauan Bangka Belitung',
      kodeDesa: '19.05.03.2008',
      alamat: 'Jl. Raya Desa Air Nyatoh, Kec. Simpang Teritip',
      kades: 'HASBI',
      sekdes: 'SEKRETARIS DESA AIR NYATOH',
      kaurKeuangan: 'JANUARIONO',
      pins: {
        KAUR_KEUANGAN: '1111',
        SEKDES: '2222',
        KADES: '3333',
        PKA: '4444'
      }
    },
    durk: [],       // { id, sumberDana, bidang, kegiatan, lokasi, volume, pka, prioritas, paguUsulan, keterangan }
    rkk: [],        // { id, sumberDana, kegiatan, pka, pagu, bulan: [0..11], keterangan }
    pagu: [],       // { id, bidang, kegiatan, objek, sumberDana, uraian, volume, satuan, hargaSatuan, jumlah }
    kasMasuk: [],   // { id, tanggal, noBukti, sumberDana, uraian, jumlah, metode }
    spp: [],        // { id, nomorSpp, tanggal, jenisSpp, sumberDana, bidang, kegiatan, objek, pka, keperluan, nilaiSpp, statusVerif, catatanSekdes, statusBayar, tglBayar, ppn, pph21, pph22, pph23, statusSpj, driveUrl, driveFileName }
    bankTx: [],     // { id, tanggal, jenis, noBukti, uraian, jumlah }
    dokumen: []     // { id, tanggal, jenis, judul, sumberDana, fileName, fileUrl, oleh }
  };
}

// ============================================================================
// STORAGE & FIREBASE REALTIME SYNC
// ============================================================================
function storageKey(ta) {
  return `silades_airnyatoh_data_${ta}`;
}

function loadLocalData() {
  const raw = localStorage.getItem(storageKey(state.tahun));
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      state.data = Object.assign(defaultYearData(state.tahun), parsed);
    } catch (e) {
      state.data = defaultYearData(state.tahun);
    }
  } else {
    state.data = defaultYearData(state.tahun);
  }
}

function saveData() {
  localStorage.setItem(storageKey(state.tahun), JSON.stringify(state.data));
  if (state.fbConnected && state.fbDb) {
    state.fbDb.ref(`silades_airnyatoh/${state.tahun}`).set(state.data)
      .then(() => updateSyncBadge(true, 'Tersinkron • Firebase Cloud'))
      .catch(err => {
        console.error('Firebase sync error:', err);
        updateSyncBadge(false, 'Gagal Sinkron Cloud (Tersimpan Lokal)');
      });
  }
}

function initFirebaseIfConfigured() {
  const cfgStr = (state.cloudConfig.firebaseJson || '').trim();
  if (!cfgStr) {
    state.fbConnected = false;
    updateSyncBadge(true, 'Sinkron • Lokal (Siap Cloud)');
    return;
  }
  try {
    const cfg = JSON.parse(cfgStr);
    if (!cfg.databaseURL) {
      updateSyncBadge(false, 'Firebase Config kurang databaseURL');
      return;
    }
    if (!firebase.apps.length) {
      firebase.initializeApp(cfg);
    }
    state.fbDb = firebase.database();
    state.fbConnected = true;
    updateSyncBadge(true, 'Terhubung • Firebase Cloud');
    document.getElementById('statusDb').textContent = 'Database: Firebase Cloud (Online)';

    // Listen realtime updates
    state.fbDb.ref(`silades_airnyatoh/${state.tahun}`).on('value', (snap) => {
      const val = snap.val();
      if (val) {
        state.data = Object.assign(defaultYearData(state.tahun), val);
        ['durk','rkk','pagu','kasMasuk','spp','bankTx','dokumen'].forEach(k => {
          if (!Array.isArray(state.data[k])) state.data[k] = [];
        });
        localStorage.setItem(storageKey(state.tahun), JSON.stringify(state.data));
        refreshHeaderInfo();
        renderCurrentView();
      }
    });
  } catch (e) {
    console.error(e);
    state.fbConnected = false;
    updateSyncBadge(false, 'Format JSON Firebase Tidak Valid');
  }
}

function updateSyncBadge(ok, text) {
  const badge = document.getElementById('syncBadge');
  const dot = document.getElementById('syncDot');
  const lbl = document.getElementById('syncText');
  lbl.textContent = text;
  if (ok) {
    badge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1.5 cursor-pointer hover:bg-emerald-200';
    dot.className = 'w-2 h-2 rounded-full bg-emerald-600';
  } else {
    badge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1.5 cursor-pointer';
    dot.className = 'w-2 h-2 rounded-full bg-amber-600';
  }
}

// ============================================================================
// HELPER FORMATTING & PERMISSIONS
// ============================================================================
function rp(n) {
  const num = Number(n) || 0;
  return 'Rp ' + num.toLocaleString('id-ID');
}

function numFmt(n) {
  return (Number(n) || 0).toLocaleString('id-ID');
}

function uid() {
  return 'ID-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6).toUpperCase();
}

function canEdit(allowedRoles) {
  if (state.role === 'GUEST') {
    alert('Anda sedang dalam Mode PENGUNJUNG (Hanya Baca). Silakan login terlebih dahulu melalui menu File -> Login Perangkat.');
    openModal('modalLogin');
    return false;
  }
  if (allowedRoles && !allowedRoles.includes(state.role)) {
    alert(`Akses dibatasi. Tindakan ini hanya untuk: ${allowedRoles.join(' / ')}.`);
    return false;
  }
  return true;
}

function getBidangFromKegiatan(kegStr) {
  if (!kegStr) return MASTER.bidang[0] || '';
  const prefix = kegStr.trim().charAt(0);
  const found = MASTER.bidang.find(b => b.startsWith(prefix + ' '));
  return found || MASTER.bidang[0] || '';
}

// ============================================================================
// NAVIGATION, DROPDOWNS, MODALS & CLOCK
// ============================================================================
function toggleDropdown(id) {
  document.querySelectorAll('.dropdown-panel').forEach(el => {
    if (el.id !== id) el.classList.add('hidden');
  });
  const target = document.getElementById(id);
  if (target) target.classList.toggle('hidden');
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('#ribbonBar')) {
    document.querySelectorAll('.dropdown-panel').forEach(el => el.classList.add('hidden'));
  }
});

function openModal(id) {
  document.querySelectorAll('.dropdown-panel').forEach(el => el.classList.add('hidden'));
  if (id === 'modalCloud') {
    document.getElementById('cfgDriveUrl').value = state.cloudConfig.driveUrl || '';
    document.getElementById('cfgFirebaseJson').value = state.cloudConfig.firebaseJson || '';
  }
  if (id === 'modalTahun') {
    document.getElementById('selectTahunAnggaran').value = state.tahun;
  }
  const m = document.getElementById(id);
  m.classList.remove('hidden');
  m.classList.add('flex');
}

function closeModal(id) {
  const m = document.getElementById(id);
  m.classList.add('hidden');
  m.classList.remove('flex');
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

function updateClock() {
  const now = new Date();
  const days = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
  const months = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  const str = `${days[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
  const el = document.getElementById('liveClock');
  if (el) el.textContent = str;
}
setInterval(updateClock, 1000);

function refreshHeaderInfo() {
  const u = state.data.umum;
  document.getElementById('headerDesaName').textContent = u.namaDesa || 'PEMERINTAH DESA AIR NYATOH';
  document.getElementById('headerSubInfo').textContent = `Kecamatan ${u.kecamatan}, Kabupaten ${u.kabupaten} • Kode Desa: ${u.kodeDesa} • Tahun Anggaran ${state.tahun}`;
  document.getElementById('floatingTa').textContent = state.tahun;
  document.getElementById('menuTaLabel').textContent = state.tahun;
  document.getElementById('statusRole').textContent = `Login : ${ROLE_LABELS[state.role] || state.role}, Tahun ${state.tahun}`;
}

function submitLogin() {
  const role = document.getElementById('loginRoleSelect').value;
  const pin = document.getElementById('loginPinInput').value.trim();
  const validPin = (state.data.umum.pins && state.data.umum.pins[role]) || '1111';
  if (pin !== validPin) {
    alert('PIN tidak sesuai! Silakan periksa kembali PIN jabatan Anda.');
    return;
  }
  state.role = role;
  sessionStorage.setItem('silades_role', role);
  document.getElementById('loginPinInput').value = '';
  closeModal('modalLogin');
  refreshHeaderInfo();
  renderCurrentView();
}

function logoutRole() {
  state.role = 'GUEST';
  sessionStorage.setItem('silades_role', 'GUEST');
  refreshHeaderInfo();
  renderCurrentView();
}

function changeTahunAnggaran() {
  const ta = document.getElementById('selectTahunAnggaran').value;
  state.tahun = ta;
  localStorage.setItem('silades_ta', ta);
  loadLocalData();
  if (state.fbConnected) initFirebaseIfConfigured();
  closeModal('modalTahun');
  refreshHeaderInfo();
  renderCurrentView();
}

function saveCloudConfig() {
  state.cloudConfig = {
    driveUrl: document.getElementById('cfgDriveUrl').value.trim(),
    firebaseJson: document.getElementById('cfgFirebaseJson').value.trim()
  };
  localStorage.setItem('silades_cloud_cfg', JSON.stringify(state.cloudConfig));
  closeModal('modalCloud');
  initFirebaseIfConfigured();
  alert('Konfigurasi Cloud berhasil disimpan!');
}

async function testDriveConnection() {
  const url = document.getElementById('cfgDriveUrl').value.trim();
  if (!url) {
    alert('Silakan masukkan URL Web App Google Apps Script terlebih dahulu.');
    return;
  }
  try {
    const res = await fetch(url);
    const json = await res.json();
    alert('Berhasil terhubung ke Google Drive!\nService: ' + (json.service || 'OK'));
  } catch (e) {
    alert('Gagal menghubungi URL Apps Script. Pastikan deployment diset ke "Anyone" (Siapa saja).');
  }
}

// ============================================================================
// GOOGLE DRIVE FILE UPLOADER VIA APPS SCRIPT
// ============================================================================
async function uploadFileToDrive(file, jenisDokumen, sumberDana) {
  const url = (state.cloudConfig.driveUrl || '').trim();
  if (!url) {
    // Fallback jika URL Drive belum dipasang: buat object URL lokal sementara & beri panduan
    return {
      ok: true,
      localFallback: true,
      fileName: file.name,
      fileUrl: '#local-file-' + encodeURIComponent(file.name)
    };
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64 = reader.result.split(',')[1];
        const payload = {
          action: 'upload',
          tahun: state.tahun,
          jenis: jenisDokumen,
          sumberDana: sumberDana || 'UMUM',
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64
        };
        const resp = await fetch(url, {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        const data = await resp.json();
        if (data.status === 'ok') {
          resolve({ ok: true, fileName: data.fileName, fileUrl: data.fileUrl });
        } else {
          reject(new Error(data.message || 'Upload Drive gagal'));
        }
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file lokal'));
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// AGGREGATION HELPERS (PAGU, SPP, SPJ, KAS)
// ============================================================================
function calcSummary() {
  const paguList = state.data.pagu || [];
  const sppList = state.data.spp || [];
  const kasMasukList = state.data.kasMasuk || [];

  const totalPagu = paguList.reduce((s, x) => s + (Number(x.jumlah) || 0), 0);
  const totalKasMasuk = kasMasukList.reduce((s, x) => s + (Number(x.jumlah) || 0), 0);
  const totalSppDiajukan = sppList.reduce((s, x) => s + (Number(x.nilaiSpp) || 0), 0);
  const totalPencairan = sppList
    .filter(x => x.statusBayar === 'Sudah Dibayar')
    .reduce((s, x) => s + (Number(x.nilaiSpp) || 0), 0);
  const totalRealisasiSpj = sppList
    .filter(x => x.statusSpj === 'Selesai / Lengkap')
    .reduce((s, x) => s + (Number(x.nilaiSpp) || 0), 0);

  return {
    totalPagu,
    totalKasMasuk,
    totalSppDiajukan,
    totalPencairan,
    totalRealisasiSpj,
    sisaAnggaran: totalPagu - totalPencairan,
    saldoKas: totalKasMasuk - totalPencairan
  };
}

function navigate(view) {
  state.view = view;
  document.querySelectorAll('.dropdown-panel').forEach(el => el.classList.add('hidden'));
  renderCurrentView();
}

function renderCurrentView() {
  const labels = {
    'dashboard': 'Dashboard & Monitoring Eksekutif',
    'data-umum': 'Tahap 1.1 · Data Umum & Pejabat Desa',
    'sumber-dana': 'Tahap 1.2 · Referensi Sumber Dana APBDes',
    'durk-rkk': 'Tahap 1.3 · DURK & RKK Per Sumber Dana',
    'pagu-apbdes': 'Tahap 1.4 · Master Pagu APBDes',
    'penerimaan-kas': 'Tahap 2.5 · Penerimaan Kas / Transfer Masuk',
    'spp': 'Tahap 2.6 · Register Pengajuan SPP',
    'verifikasi-sekdes': 'Tahap 2.7 · Verifikasi Sekdes & Surat Rekomendasi',
    'pembayaran-spp': 'Tahap 3.8 · Pencairan SPP & Potongan Pajak',
    'transaksi-bank': 'Tahap 3.9 · Transaksi Bank & Setoran Pajak',
    'buku-kas': 'Buku Kas Umum (BKU) & Pembantu Pajak',
    'spj': 'Verifikasi Kelengkapan SPJ & Upload Drive',
    'lap-kegiatan': 'Laporan Realisasi Per Kegiatan',
    'lap-sumber': 'Laporan Realisasi Per Sumber Dana',
    'lap-bidang': 'Laporan Realisasi Per Bidang (5 Bidang)',
    'lap-durk': 'Laporan DURK Per Sumber Dana',
    'lap-rkk': 'Matriks RKK (Rencana Kerja Kegiatan)',
    'dokumen': 'Arsip Digital Google Drive Desa',
    'impor-ekspor': 'Impor/Ekspor Excel & Backup Database'
  };
  document.getElementById('activeModuleBadge').textContent = labels[state.view] || state.view;

  const container = document.getElementById('appContent');
  switch (state.view) {
    case 'dashboard': container.innerHTML = viewDashboard(); break;
    case 'data-umum': container.innerHTML = viewDataUmum(); break;
    case 'sumber-dana': container.innerHTML = viewSumberDana(); break;
    case 'durk-rkk': container.innerHTML = viewDurkRkk(); break;
    case 'pagu-apbdes': container.innerHTML = viewPaguApbdes(); break;
    case 'penerimaan-kas': container.innerHTML = viewPenerimaanKas(); break;
    case 'spp': container.innerHTML = viewSpp(); break;
    case 'verifikasi-sekdes': container.innerHTML = viewVerifikasiSekdes(); break;
    case 'pembayaran-spp': container.innerHTML = viewPembayaranSpp(); break;
    case 'transaksi-bank': container.innerHTML = viewTransaksiBank(); break;
    case 'buku-kas': container.innerHTML = viewBukuKas(); break;
    case 'spj': container.innerHTML = viewSpj(); break;
    case 'lap-kegiatan': container.innerHTML = viewLapKegiatan(); break;
    case 'lap-sumber': container.innerHTML = viewLapSumber(); break;
    case 'lap-bidang': container.innerHTML = viewLapBidang(); break;
    case 'lap-durk': container.innerHTML = viewLapDurk(); break;
    case 'lap-rkk': container.innerHTML = viewLapRkk(); break;
    case 'dokumen': container.innerHTML = viewDokumen(); break;
    case 'impor-ekspor': container.innerHTML = viewImporEkspor(); break;
    default: container.innerHTML = viewDashboard();
  }
}

// ============================================================================
// VIEW 0: DASHBOARD EKSEKUTIF
// ============================================================================
function viewDashboard() {
  const sum = calcSummary();
  const spp = state.data.spp || [];
  const cntMenunggu = spp.filter(x => x.statusVerif === 'Menunggu Verifikasi Sekdes').length;
  const cntRevisi = spp.filter(x => x.statusVerif === 'Revisi / Lengkapi Berkas').length;
  const cntLayak = spp.filter(x => x.statusVerif === 'Disetujui (Layak Bayar)').length;
  const cntSpjDone = spp.filter(x => x.statusSpj === 'Selesai / Lengkap').length;

  const pctSerapan = sum.totalPagu > 0 ? ((sum.totalPencairan / sum.totalPagu) * 100).toFixed(1) : '0.0';

  // Rekap per Bidang
  const bidangRows = MASTER.bidang.map(b => {
    const pagu = (state.data.pagu || []).filter(p => p.bidang === b).reduce((s, x) => s + Number(x.jumlah || 0), 0);
    const cair = spp.filter(p => p.bidang === b && p.statusBayar === 'Sudah Dibayar').reduce((s, x) => s + Number(x.nilaiSpp || 0), 0);
    const spj = spp.filter(p => p.bidang === b && p.statusSpj === 'Selesai / Lengkap').reduce((s, x) => s + Number(x.nilaiSpp || 0), 0);
    const sisa = pagu - cair;
    const pct = pagu > 0 ? ((cair / pagu) * 100).toFixed(1) : '0.0';
    return `<tr>
      <td class="font-semibold">${b}</td>
      <td class="text-right font-mono">${rp(pagu)}</td>
      <td class="text-right font-mono text-sky-700">${rp(cair)}</td>
      <td class="text-right font-mono text-emerald-700">${rp(spj)}</td>
      <td class="text-right font-mono font-bold">${rp(sisa)}</td>
      <td class="text-center font-bold">${pct}%</td>
    </tr>`;
  }).join('');

  // Rekap per Sumber Dana
  const sumberRows = MASTER.sumberDana.map(sd => {
    const pagu = (state.data.pagu || []).filter(p => p.sumberDana === sd).reduce((s, x) => s + Number(x.jumlah || 0), 0);
    const masuk = (state.data.kasMasuk || []).filter(p => p.sumberDana === sd).reduce((s, x) => s + Number(x.jumlah || 0), 0);
    const cair = spp.filter(p => p.sumberDana === sd && p.statusBayar === 'Sudah Dibayar').reduce((s, x) => s + Number(x.nilaiSpp || 0), 0);
    const sisaPagu = pagu - cair;
    return `<tr>
      <td class="font-semibold">${sd}</td>
      <td class="text-right font-mono">${rp(pagu)}</td>
      <td class="text-right font-mono text-indigo-700">${rp(masuk)}</td>
      <td class="text-right font-mono text-sky-700">${rp(cair)}</td>
      <td class="text-right font-mono font-bold">${rp(sisaPagu)}</td>
    </tr>`;
  }).join('');

  return `
    ${sum.totalPagu === 0 ? `
      <div class="mb-4 p-3 rounded bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
        <div>
          <b>Belum ada data Pagu APBDes TA ${state.tahun}.</b> Anda dapat mulai menginput Pagu pada menu <i>Input Data -> Pagu APBDes</i> atau memuat contoh simulasi.
        </div>
        <button onclick="seedDemoData()" class="px-3 py-1.5 rounded bg-[#5b1525] text-white font-semibold hover:bg-[#3e0d18]">
          ✨ Muat Contoh Data Simulasi
        </button>
      </div>
    ` : ''}

    <!-- KARTU RINGKASAN UTAMA -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
      <div class="p-3.5 rounded border border-slate-300 bg-gradient-to-br from-slate-50 to-slate-100">
        <div class="text-xs font-bold text-slate-500 uppercase">Total Pagu APBDes ${state.tahun}</div>
        <div class="text-lg sm:text-xl font-extrabold text-slate-900 mt-1">${rp(sum.totalPagu)}</div>
        <div class="text-[11px] text-slate-600 mt-1">${(state.data.pagu || []).length} rincian objek belanja</div>
      </div>

      <div class="p-3.5 rounded border border-sky-300 bg-gradient-to-br from-sky-50 to-blue-50">
        <div class="text-xs font-bold text-sky-800 uppercase">Realisasi Pencairan SPP</div>
        <div class="text-lg sm:text-xl font-extrabold text-sky-900 mt-1">${rp(sum.totalPencairan)}</div>
        <div class="text-[11px] text-sky-700 mt-1">Serapan Anggaran: <b>${pctSerapan}%</b></div>
      </div>

      <div class="p-3.5 rounded border border-emerald-300 bg-gradient-to-br from-emerald-50 to-green-50">
        <div class="text-xs font-bold text-emerald-800 uppercase">Realisasi SPJ Lengkap</div>
        <div class="text-lg sm:text-xl font-extrabold text-emerald-900 mt-1">${rp(sum.totalRealisasiSpj)}</div>
        <div class="text-[11px] text-emerald-700 mt-1">${cntSpjDone} dari ${spp.length} berkas SPJ selesai</div>
      </div>

      <div class="p-3.5 rounded border border-amber-300 bg-gradient-to-br from-amber-50 to-yellow-50">
        <div class="text-xs font-bold text-amber-800 uppercase">Sisa Pagu Anggaran</div>
        <div class="text-lg sm:text-xl font-extrabold text-amber-900 mt-1">${rp(sum.sisaAnggaran)}</div>
        <div class="text-[11px] text-amber-800 mt-1">Saldo Kas Tersedia: <b>${rp(sum.saldoKas)}</b></div>
      </div>
    </div>

    <!-- KARTU STATUS ALUR VERIFIKASI & ARSIP -->
    <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mb-5">
      <div onclick="navigate('verifikasi-sekdes')" class="cursor-pointer p-3 rounded border border-slate-200 bg-white hover:bg-slate-50">
        <div class="text-[11px] font-bold text-amber-700">⏳ MENUNGGU SEKDES</div>
        <div class="text-lg font-extrabold mt-0.5">${cntMenunggu} <span class="text-xs font-normal text-slate-500">SPP</span></div>
      </div>
      <div onclick="navigate('verifikasi-sekdes')" class="cursor-pointer p-3 rounded border border-slate-200 bg-white hover:bg-slate-50">
        <div class="text-[11px] font-bold text-rose-700">⚠️ REVISI BERKAS</div>
        <div class="text-lg font-extrabold mt-0.5">${cntRevisi} <span class="text-xs font-normal text-slate-500">SPP</span></div>
      </div>
      <div onclick="navigate('pembayaran-spp')" class="cursor-pointer p-3 rounded border border-slate-200 bg-white hover:bg-slate-50">
        <div class="text-[11px] font-bold text-sky-700">✅ LAYAK BAYAR</div>
        <div class="text-lg font-extrabold mt-0.5">${cntLayak} <span class="text-xs font-normal text-slate-500">SPP</span></div>
      </div>
      <div onclick="navigate('durk-rkk')" class="cursor-pointer p-3 rounded border border-slate-200 bg-white hover:bg-slate-50">
        <div class="text-[11px] font-bold text-indigo-700">📋 USULAN DURK</div>
        <div class="text-lg font-extrabold mt-0.5">${(state.data.durk || []).length} <span class="text-xs font-normal text-slate-500">kegiatan</span></div>
      </div>
      <div onclick="navigate('dokumen')" class="cursor-pointer p-3 rounded border border-slate-200 bg-white hover:bg-slate-50">
        <div class="text-[11px] font-bold text-emerald-700">📂 ARSIP DRIVE</div>
        <div class="text-lg font-extrabold mt-0.5">${(state.data.dokumen || []).length} <span class="text-xs font-normal text-slate-500">berkas</span></div>
      </div>
    </div>

    <!-- TABEL REKAPITULASI PER BIDANG & PER SUMBER DANA -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div>
        <div class="flex items-center justify-between mb-2">
          <h3 class="font-bold text-sm text-slate-800">🏛️ Rekapitulasi Per Bidang APBDes</h3>
          <button onclick="navigate('lap-bidang')" class="text-xs text-sky-700 font-semibold hover:underline">Lihat Detail →</button>
        </div>
        <div class="overflow-x-auto">
          <table class="classic-table w-full">
            <thead>
              <tr>
                <th>Bidang APBDes</th>
                <th class="text-right">Pagu</th>
                <th class="text-right">Pencairan</th>
                <th class="text-right">Realisasi SPJ</th>
                <th class="text-right">Sisa Pagu</th>
                <th class="text-center">%</th>
              </tr>
            </thead>
            <tbody>${bidangRows}</tbody>
          </table>
        </div>
      </div>

      <div>
        <div class="flex items-center justify-between mb-2">
          <h3 class="font-bold text-sm text-slate-800">💧 Rekapitulasi Per Sumber Dana</h3>
          <button onclick="navigate('lap-sumber')" class="text-xs text-sky-700 font-semibold hover:underline">Lihat Detail →</button>
        </div>
        <div class="overflow-x-auto">
          <table class="classic-table w-full">
            <thead>
              <tr>
                <th>Sumber Dana</th>
                <th class="text-right">Pagu APBDes</th>
                <th class="text-right">Dana Masuk</th>
                <th class="text-right">Pencairan SPP</th>
                <th class="text-right">Sisa Pagu</th>
              </tr>
            </thead>
            <tbody>${sumberRows}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// VIEW 1.1: DATA UMUM DESA
// ============================================================================
function viewDataUmum() {
  const u = state.data.umum;
  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-4">🏛️ Data Umum & Struktur Pengelola Keuangan Desa</h2>
    <form onsubmit="saveDataUmum(event)" class="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm max-w-4xl">
      <div>
        <label class="block font-semibold mb-1">Nama Pemerintah Desa</label>
        <input type="text" id="duNamaDesa" value="${u.namaDesa}" class="w-full border rounded px-3 py-1.5" required />
      </div>
      <div>
        <label class="block font-semibold mb-1">Kode Wilayah Desa (Permendagri)</label>
        <input type="text" id="duKodeDesa" value="${u.kodeDesa}" class="w-full border rounded px-3 py-1.5" />
      </div>
      <div>
        <label class="block font-semibold mb-1">Kecamatan</label>
        <input type="text" id="duKecamatan" value="${u.kecamatan}" class="w-full border rounded px-3 py-1.5" />
      </div>
      <div>
        <label class="block font-semibold mb-1">Kabupaten</label>
        <input type="text" id="duKabupaten" value="${u.kabupaten}" class="w-full border rounded px-3 py-1.5" />
      </div>
      <div class="md:col-span-2">
        <label class="block font-semibold mb-1">Alamat Kantor Desa</label>
        <input type="text" id="duAlamat" value="${u.alamat}" class="w-full border rounded px-3 py-1.5" />
      </div>

      <div class="md:col-span-2 border-t pt-3 mt-1">
        <h3 class="font-bold text-slate-700 mb-2">Pejabat Penandatangan & Pengelola Keuangan (PKPKD & PPKD)</h3>
      </div>
      <div>
        <label class="block font-semibold mb-1">Kepala Desa (PKPKD)</label>
        <input type="text" id="duKades" value="${u.kades}" class="w-full border rounded px-3 py-1.5" />
      </div>
      <div>
        <label class="block font-semibold mb-1">Sekretaris Desa (Koordinator PPKD)</label>
        <input type="text" id="duSekdes" value="${u.sekdes}" class="w-full border rounded px-3 py-1.5" />
      </div>
      <div>
        <label class="block font-semibold mb-1">Kaur Keuangan / Bendahara Desa</label>
        <input type="text" id="duKaurKeu" value="${u.kaurKeuangan}" class="w-full border rounded px-3 py-1.5" />
      </div>
      <div>
        <label class="block font-semibold mb-1">PIN Login Kaur Keuangan</label>
        <input type="text" id="duPinKaur" value="${(u.pins && u.pins.KAUR_KEUANGAN) || '1111'}" class="w-full border rounded px-3 py-1.5 font-mono" />
      </div>
      <div>
        <label class="block font-semibold mb-1">PIN Login Sekretaris Desa</label>
        <input type="text" id="duPinSekdes" value="${(u.pins && u.pins.SEKDES) || '2222'}" class="w-full border rounded px-3 py-1.5 font-mono" />
      </div>
      <div>
        <label class="block font-semibold mb-1">PIN Login Kepala Desa & PKA</label>
        <div class="flex gap-2">
          <input type="text" id="duPinKades" value="${(u.pins && u.pins.KADES) || '3333'}" title="PIN Kades" class="w-1/2 border rounded px-3 py-1.5 font-mono" />
          <input type="text" id="duPinPka" value="${(u.pins && u.pins.PKA) || '4444'}" title="PIN PKA" class="w-1/2 border rounded px-3 py-1.5 font-mono" />
        </div>
      </div>

      <div class="md:col-span-2 pt-2">
        <button type="submit" class="px-5 py-2 rounded bg-[#5b1525] text-white font-semibold hover:bg-[#3e0d18]">
          💾 Simpan Data Umum Desa
        </button>
      </div>
    </form>
  `;
}

function saveDataUmum(e) {
  e.preventDefault();
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES'])) return;
  state.data.umum = {
    ...state.data.umum,
    namaDesa: document.getElementById('duNamaDesa').value.trim(),
    kodeDesa: document.getElementById('duKodeDesa').value.trim(),
    kecamatan: document.getElementById('duKecamatan').value.trim(),
    kabupaten: document.getElementById('duKabupaten').value.trim(),
    alamat: document.getElementById('duAlamat').value.trim(),
    kades: document.getElementById('duKades').value.trim(),
    sekdes: document.getElementById('duSekdes').value.trim(),
    kaurKeuangan: document.getElementById('duKaurKeu').value.trim(),
    pins: {
      KAUR_KEUANGAN: document.getElementById('duPinKaur').value.trim() || '1111',
      SEKDES: document.getElementById('duPinSekdes').value.trim() || '2222',
      KADES: document.getElementById('duPinKades').value.trim() || '3333',
      PKA: document.getElementById('duPinPka').value.trim() || '4444'
    }
  };
  saveData();
  refreshHeaderInfo();
  alert('Data Umum & Pejabat Desa berhasil disimpan!');
}

// ============================================================================
// VIEW 1.2: REFERENSI SUMBER DANA & MASTER KODE
// ============================================================================
function viewSumberDana() {
  const rows = MASTER.sumberDana.map((sd, i) => {
    const pagu = (state.data.pagu || []).filter(p => p.sumberDana === sd).reduce((s, x) => s + Number(x.jumlah || 0), 0);
    const masuk = (state.data.kasMasuk || []).filter(p => p.sumberDana === sd).reduce((s, x) => s + Number(x.jumlah || 0), 0);
    return `<tr>
      <td class="text-center">${i + 1}</td>
      <td class="font-bold">${sd}</td>
      <td class="text-right font-mono">${rp(pagu)}</td>
      <td class="text-right font-mono text-emerald-700">${rp(masuk)}</td>
      <td class="text-right font-mono">${rp(pagu - masuk)}</td>
    </tr>`;
  }).join('');

  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-3">💧 Daftar Referensi Sumber Dana APBDes TA ${state.tahun}</h2>
    <p class="text-xs text-slate-600 mb-3">Daftar sumber dana berikut terintegrasi otomatis dengan formulir DURK, RKK, Pagu APBDes, SPP, dan Pelaporan.</p>
    <table class="classic-table w-full max-w-4xl">
      <thead>
        <tr>
          <th class="w-12 text-center">No</th>
          <th>Kode & Nama Sumber Dana</th>
          <th class="text-right">Total Pagu di APBDes</th>
          <th class="text-right">Realisasi Dana Masuk</th>
          <th class="text-right">Sisa Belum Salur</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

// ============================================================================
// VIEW 1.3: DURK & RKK (PER SUMBER DANA)
// ============================================================================
let filterDurkSumber = 'SEMUA';
let durkTab = 'DURK'; // 'DURK' or 'RKK'

function viewDurkRkk() {
  const kegOptions = MASTER.kegiatan.map(k => `<option value="${k}">${k}</option>`).join('');
  const sdOptions = MASTER.sumberDana.map(s => `<option value="${s}">${s}</option>`).join('');
  const pkaOptions = MASTER.pka.map(p => `<option value="${p}">${p}</option>`).join('');

  const filteredDurk = (state.data.durk || []).filter(d => filterDurkSumber === 'SEMUA' || d.sumberDana === filterDurkSumber);
  const totalDurk = filteredDurk.reduce((s, x) => s + Number(x.paguUsulan || 0), 0);

  const durkRows = filteredDurk.length ? filteredDurk.map((d, idx) => `
    <tr>
      <td class="text-center">${idx + 1}</td>
      <td><span class="px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-semibold text-[11px]">${d.sumberDana}</span></td>
      <td class="font-medium">${d.kegiatan}</td>
      <td>${d.lokasi || '-'}</td>
      <td>${d.volume || '-'}</td>
      <td>${d.pka}</td>
      <td class="text-right font-mono font-bold">${rp(d.paguUsulan)}</td>
      <td class="text-center no-print">
        <button onclick="promoteDurkToPagu('${d.id}')" title="Salin ke Pagu APBDes" class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-semibold hover:bg-emerald-200">+Pagu</button>
        <button onclick="deleteItem('durk', '${d.id}')" class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px] font-semibold hover:bg-rose-200">Hapus</button>
      </td>
    </tr>
  `).join('') : `<tr><td colspan="8" class="text-center text-slate-400 py-4">Belum ada usulan DURK pada filter sumber dana ini.</td></tr>`;

  const filteredRkk = (state.data.rkk || []).filter(r => filterDurkSumber === 'SEMUA' || r.sumberDana === filterDurkSumber);
  const rkkRows = filteredRkk.length ? filteredRkk.map((r, idx) => {
    const bulanCells = BULAN_LIST.map((b, bi) => {
      const active = (r.bulan || []).includes(bi);
      return `<td onclick="toggleRkkMonth('${r.id}', ${bi})" class="text-center cursor-pointer font-bold ${active ? 'bg-emerald-500 text-white' : 'text-slate-300 hover:bg-slate-100'}" title="Klik untuk ubah jadwal bulan ${b}">${active ? '✓' : '·'}</td>`;
    }).join('');
    return `<tr>
      <td class="text-center">${idx + 1}</td>
      <td class="text-[11px] font-semibold">${r.sumberDana}</td>
      <td class="font-medium">${r.kegiatan}</td>
      <td>${r.pka}</td>
      <td class="text-right font-mono">${rp(r.pagu)}</td>
      ${bulanCells}
      <td class="text-center no-print">
        <button onclick="deleteItem('rkk', '${r.id}')" class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px]">Hapus</button>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="18" class="text-center text-slate-400 py-4">Belum ada jadwal RKK. Klik "+ Tarik dari DURK / Pagu" atau tambah manual di bawah.</td></tr>`;

  return `
    <div class="flex flex-wrap items-center justify-between gap-2 border-b pb-3 mb-4">
      <div class="flex gap-2">
        <button onclick="durkTab='DURK'; renderCurrentView();" class="px-3.5 py-1.5 rounded text-xs font-bold ${durkTab === 'DURK' ? 'bg-[#5b1525] text-white' : 'bg-slate-100 text-slate-700'}">
          📋 1. DURK (Daftar Usulan Rencana Kegiatan)
        </button>
        <button onclick="durkTab='RKK'; renderCurrentView();" class="px-3.5 py-1.5 rounded text-xs font-bold ${durkTab === 'RKK' ? 'bg-[#5b1525] text-white' : 'bg-slate-100 text-slate-700'}">
          🗓️ 2. RKK (Rencana Kerja Kegiatan Bulanan)
        </button>
      </div>

      <div class="flex items-center gap-2 text-xs">
        <span class="font-semibold">Filter Sumber Dana:</span>
        <select onchange="filterDurkSumber=this.value; renderCurrentView();" class="border rounded px-2.5 py-1.5 font-semibold bg-amber-50">
          <option value="SEMUA" ${filterDurkSumber==='SEMUA'?'selected':''}>-- SEMUA SUMBER DANA --</option>
          ${MASTER.sumberDana.map(s => `<option value="${s}" ${filterDurkSumber===s?'selected':''}>${s}</option>`).join('')}
        </select>
        <button onclick="navigate('${durkTab === 'DURK' ? 'lap-durk' : 'lap-rkk'}')" class="px-3 py-1.5 rounded bg-sky-700 text-white font-semibold">
          🖨️ Cetak Format Laporan
        </button>
      </div>
    </div>

    ${durkTab === 'DURK' ? `
      <form onsubmit="addDurk(event)" class="bg-slate-50 border border-slate-200 rounded p-3 mb-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
        <div>
          <label class="block font-bold mb-1">Sumber Dana *</label>
          <select id="durkSumber" class="w-full border rounded px-2 py-1.5" required>${sdOptions}</select>
        </div>
        <div class="md:col-span-2">
          <label class="block font-bold mb-1">Kegiatan APBDes (Kode A.1) *</label>
          <select id="durkKeg" class="w-full border rounded px-2 py-1.5" required>${kegOptions}</select>
        </div>
        <div>
          <label class="block font-bold mb-1">Pelaksana Kegiatan (PKA) *</label>
          <select id="durkPka" class="w-full border rounded px-2 py-1.5" required>${pkaOptions}</select>
        </div>
        <div>
          <label class="block font-bold mb-1">Lokasi / Dusun</label>
          <input type="text" id="durkLokasi" placeholder="Misal: Dusun I Air Nyatoh" class="w-full border rounded px-2 py-1.5" />
        </div>
        <div>
          <label class="block font-bold mb-1">Target Volume & Satuan</label>
          <input type="text" id="durkVol" placeholder="Misal: 1 Paket / 200 Meter" class="w-full border rounded px-2 py-1.5" />
        </div>
        <div>
          <label class="block font-bold mb-1">Usulan Anggaran (Rp) *</label>
          <input type="number" id="durkPagu" min="0" required placeholder="0" class="w-full border rounded px-2 py-1.5 font-mono" />
        </div>
        <div class="flex items-end">
          <button type="submit" class="w-full py-1.5 px-3 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800">
            + Tambah Usulan DURK
          </button>
        </div>
      </form>

      <div class="overflow-x-auto">
        <table class="classic-table w-full">
          <thead>
            <tr>
              <th class="w-10 text-center">No</th>
              <th>Sumber Dana</th>
              <th>Kegiatan</th>
              <th>Lokasi</th>
              <th>Volume</th>
              <th>PKA</th>
              <th class="text-right">Usulan Anggaran</th>
              <th class="text-center w-28 no-print">Aksi</th>
            </tr>
          </thead>
          <tbody>${durkRows}</tbody>
          <tfoot>
            <tr class="bg-slate-100 font-bold">
              <td colspan="6" class="text-right">TOTAL USULAN DURK (${filterDurkSumber}):</td>
              <td class="text-right font-mono text-emerald-900">${rp(totalDurk)}</td>
              <td class="no-print"></td>
            </tr>
          </tfoot>
        </table>
      </div>
    ` : `
      <div class="bg-slate-50 border border-slate-200 rounded p-3 mb-4">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span class="text-xs font-bold text-slate-700">Input Jadwal Pelaksanaan RKK (Klik sel bulan Jan–Des pada tabel untuk menandai jadwal pelaksanaan)</span>
          <button onclick="syncRkkFromDurk()" class="px-3 py-1 rounded bg-indigo-700 text-white text-xs font-semibold hover:bg-indigo-800">
            ⚡ Tarik Otomatis dari Daftar DURK
          </button>
        </div>
        <form onsubmit="addRkk(event)" class="grid grid-cols-1 md:grid-cols-5 gap-2 text-xs">
          <select id="rkkSumber" class="border rounded px-2 py-1.5" required>${sdOptions}</select>
          <select id="rkkKeg" class="md:col-span-2 border rounded px-2 py-1.5" required>${kegOptions}</select>
          <select id="rkkPka" class="border rounded px-2 py-1.5" required>${pkaOptions}</select>
          <div class="flex gap-1">
            <input type="number" id="rkkPagu" placeholder="Anggaran (Rp)" required class="w-full border rounded px-2 py-1.5 font-mono" />
            <button type="submit" class="px-3 py-1.5 rounded bg-emerald-700 text-white font-bold">+RKK</button>
          </div>
        </form>
      </div>

      <div class="overflow-x-auto">
        <table class="classic-table w-full">
          <thead>
            <tr>
              <th class="w-8 text-center">No</th>
              <th>Sumber Dana</th>
              <th>Kegiatan</th>
              <th>PKA</th>
              <th class="text-right">Anggaran</th>
              ${BULAN_LIST.map(b => `<th class="text-center w-8">${b}</th>`).join('')}
              <th class="text-center w-16 no-print">Aksi</th>
            </tr>
          </thead>
          <tbody>${rkkRows}</tbody>
        </table>
      </div>
    `}
  `;
}

function addDurk(e) {
  e.preventDefault();
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES', 'PKA'])) return;
  const keg = document.getElementById('durkKeg').value;
  state.data.durk.push({
    id: uid(),
    sumberDana: document.getElementById('durkSumber').value,
    bidang: getBidangFromKegiatan(keg),
    kegiatan: keg,
    lokasi: document.getElementById('durkLokasi').value.trim(),
    volume: document.getElementById('durkVol').value.trim(),
    pka: document.getElementById('durkPka').value,
    paguUsulan: Number(document.getElementById('durkPagu').value) || 0
  });
  saveData();
  renderCurrentView();
}

function promoteDurkToPagu(durkId) {
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES'])) return;
  const d = (state.data.durk || []).find(x => x.id === durkId);
  if (!d) return;
  state.data.pagu.push({
    id: uid(),
    bidang: d.bidang || getBidangFromKegiatan(d.kegiatan),
    kegiatan: d.kegiatan,
    objek: MASTER.objek[13] || MASTER.objek[0],
    sumberDana: d.sumberDana,
    uraian: `Usulan DURK: ${d.kegiatan.split('|')[1] || d.kegiatan} (${d.lokasi || 'Desa Air Nyatoh'})`,
    volume: 1,
    satuan: d.volume || 'Paket',
    hargaSatuan: Number(d.paguUsulan) || 0,
    jumlah: Number(d.paguUsulan) || 0
  });
  saveData();
  alert('Berhasil disalin ke Master Pagu APBDes! Silakan sesuaikan kode objek belanja di menu Pagu APBDes.');
}

function addRkk(e) {
  e.preventDefault();
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES', 'PKA'])) return;
  state.data.rkk.push({
    id: uid(),
    sumberDana: document.getElementById('rkkSumber').value,
    kegiatan: document.getElementById('rkkKeg').value,
    pka: document.getElementById('rkkPka').value,
    pagu: Number(document.getElementById('rkkPagu').value) || 0,
    bulan: [0, 1, 2]
  });
  saveData();
  renderCurrentView();
}

function syncRkkFromDurk() {
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES', 'PKA'])) return;
  let added = 0;
  (state.data.durk || []).forEach(d => {
    const exists = (state.data.rkk || []).some(r => r.kegiatan === d.kegiatan && r.sumberDana === d.sumberDana);
    if (!exists) {
      state.data.rkk.push({
        id: uid(),
        sumberDana: d.sumberDana,
        kegiatan: d.kegiatan,
        pka: d.pka,
        pagu: d.paguUsulan,
        bulan: [0, 3, 6, 9]
      });
      added++;
    }
  });
  saveData();
  renderCurrentView();
  alert(`${added} kegiatan dari DURK berhasil ditarik ke Matriks RKK.`);
}

function toggleRkkMonth(rkkId, monthIdx) {
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES', 'PKA'])) return;
  const r = (state.data.rkk || []).find(x => x.id === rkkId);
  if (!r) return;
  if (!Array.isArray(r.bulan)) r.bulan = [];
  if (r.bulan.includes(monthIdx)) {
    r.bulan = r.bulan.filter(m => m !== monthIdx);
  } else {
    r.bulan.push(monthIdx);
    r.bulan.sort((a, b) => a - b);
  }
  saveData();
  renderCurrentView();
}

// ============================================================================
// VIEW 1.4: PAGU APBDES (175 KEGIATAN & 119 OBJEK BELANJA)
// ============================================================================
let filterPaguBidang = 'SEMUA';
let filterPaguSumber = 'SEMUA';

function viewPaguApbdes() {
  const kegOptions = MASTER.kegiatan.map(k => `<option value="${k}">${k}</option>`).join('');
  const objOptions = MASTER.objek.map(o => `<option value="${o}">${o}</option>`).join('');
  const sdOptions = MASTER.sumberDana.map(s => `<option value="${s}">${s}</option>`).join('');

  const filtered = (state.data.pagu || []).filter(p => {
    const okB = filterPaguBidang === 'SEMUA' || p.bidang === filterPaguBidang;
    const okS = filterPaguSumber === 'SEMUA' || p.sumberDana === filterPaguSumber;
    return okB && okS;
  });
  const totalFiltered = filtered.reduce((s, x) => s + Number(x.jumlah || 0), 0);

  const rows = filtered.length ? filtered.map((p, idx) => `
    <tr>
      <td class="text-center">${idx + 1}</td>
      <td class="text-[11px] font-semibold">${p.sumberDana}</td>
      <td>
        <div class="font-bold text-slate-800">${p.kegiatan}</div>
        <div class="text-[11px] text-sky-800">${p.objek}</div>
        ${p.uraian ? `<div class="text-[11px] text-slate-500 italic">Ket: ${p.uraian}</div>` : ''}
      </td>
      <td class="text-center">${p.volume} ${p.satuan}</td>
      <td class="text-right font-mono">${rp(p.hargaSatuan)}</td>
      <td class="text-right font-mono font-bold">${rp(p.jumlah)}</td>
      <td class="text-center no-print">
        <button onclick="deleteItem('pagu', '${p.id}')" class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px] font-semibold">Hapus</button>
      </td>
    </tr>
  `).join('') : `<tr><td colspan="7" class="text-center text-slate-400 py-5">Belum ada rincian Pagu APBDes yang sesuai filter.</td></tr>`;

  return `
    <div class="flex flex-wrap items-center justify-between gap-2 border-b pb-2 mb-3">
      <h2 class="font-bold text-base text-slate-800">💰 Master Pagu Anggaran APBDes TA ${state.tahun}</h2>
      <div class="flex flex-wrap gap-2 text-xs">
        <select onchange="filterPaguBidang=this.value; renderCurrentView();" class="border rounded px-2 py-1">
          <option value="SEMUA">Semua Bidang (5 Bidang)</option>
          ${MASTER.bidang.map(b => `<option value="${b}" ${filterPaguBidang===b?'selected':''}>${b}</option>`).join('')}
        </select>
        <select onchange="filterPaguSumber=this.value; renderCurrentView();" class="border rounded px-2 py-1">
          <option value="SEMUA">Semua Sumber Dana</option>
          ${MASTER.sumberDana.map(s => `<option value="${s}" ${filterPaguSumber===s?'selected':''}>${s}</option>`).join('')}
        </select>
      </div>
    </div>

    <form onsubmit="addPagu(event)" class="bg-slate-50 border border-slate-200 rounded p-3 mb-4 grid grid-cols-1 md:grid-cols-6 gap-2.5 text-xs">
      <div class="md:col-span-3">
        <label class="block font-bold mb-1">1. Kegiatan (175 Kode A.1) *</label>
        <select id="paguKeg" class="w-full border rounded px-2 py-1.5" required>${kegOptions}</select>
      </div>
      <div class="md:col-span-3">
        <label class="block font-bold mb-1">2. Objek Belanja / Pembiayaan (119 Kode A.2) *</label>
        <select id="paguObj" class="w-full border rounded px-2 py-1.5" required>${objOptions}</select>
      </div>
      <div class="md:col-span-2">
        <label class="block font-bold mb-1">3. Sumber Dana *</label>
        <select id="paguSumber" class="w-full border rounded px-2 py-1.5" required>${sdOptions}</select>
      </div>
      <div class="md:col-span-2">
        <label class="block font-bold mb-1">Uraian Detail Rincian</label>
        <input type="text" id="paguUraian" placeholder="Contoh: Siltap Kades 12 Bulan" class="w-full border rounded px-2 py-1.5" />
      </div>
      <div>
        <label class="block font-bold mb-1">Volume & Satuan</label>
        <div class="flex gap-1">
          <input type="number" id="paguVol" value="1" min="1" step="any" class="w-1/2 border rounded px-2 py-1.5" required />
          <input type="text" id="paguSat" value="Paket" class="w-1/2 border rounded px-2 py-1.5" required />
        </div>
      </div>
      <div>
        <label class="block font-bold mb-1">Harga Satuan (Rp) *</label>
        <input type="number" id="paguHarga" min="0" required placeholder="0" class="w-full border rounded px-2 py-1.5 font-mono" />
      </div>
      <div class="md:col-span-6 flex justify-end">
        <button type="submit" class="px-4 py-1.5 rounded bg-[#5b1525] text-white font-bold hover:bg-[#3e0d18]">
          + Simpan Rincian Pagu APBDes
        </button>
      </div>
    </form>

    <div class="overflow-x-auto">
      <table class="classic-table w-full">
        <thead>
          <tr>
            <th class="w-10 text-center">No</th>
            <th>Sumber Dana</th>
            <th>Kegiatan & Objek Belanja</th>
            <th class="text-center">Vol</th>
            <th class="text-right">Harga Satuan</th>
            <th class="text-right">Jumlah Pagu</th>
            <th class="text-center w-20 no-print">Aksi</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr class="bg-slate-100 font-bold">
            <td colspan="5" class="text-right">TOTAL PAGU TERFILTER:</td>
            <td class="text-right font-mono text-slate-900">${rp(totalFiltered)}</td>
            <td class="no-print"></td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

function addPagu(e) {
  e.preventDefault();
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES'])) return;
  const keg = document.getElementById('paguKeg').value;
  const vol = Number(document.getElementById('paguVol').value) || 1;
  const harga = Number(document.getElementById('paguHarga').value) || 0;
  state.data.pagu.push({
    id: uid(),
    bidang: getBidangFromKegiatan(keg),
    kegiatan: keg,
    objek: document.getElementById('paguObj').value,
    sumberDana: document.getElementById('paguSumber').value,
    uraian: document.getElementById('paguUraian').value.trim(),
    volume: vol,
    satuan: document.getElementById('paguSat').value.trim(),
    hargaSatuan: harga,
    jumlah: vol * harga
  });
  saveData();
  renderCurrentView();
}

// ============================================================================
// VIEW 2.5: PENERIMAAN KAS / TRANSFER MASUK
// ============================================================================
function viewPenerimaanKas() {
  const list = state.data.kasMasuk || [];
  const total = list.reduce((s, x) => s + Number(x.jumlah || 0), 0);
  const rows = list.length ? list.map((k, i) => `
    <tr>
      <td class="text-center">${i + 1}</td>
      <td>${k.tanggal}</td>
      <td class="font-mono font-semibold">${k.noBukti}</td>
      <td>${k.sumberDana}</td>
      <td>${k.uraian}</td>
      <td class="text-right font-mono font-bold text-emerald-800">${rp(k.jumlah)}</td>
      <td class="text-center no-print"><button onclick="deleteItem('kasMasuk','${k.id}')" class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px]">Hapus</button></td>
    </tr>
  `).join('') : `<tr><td colspan="7" class="text-center text-slate-400 py-4">Belum ada pencatatan penerimaan dana desa / transfer masuk.</td></tr>`;

  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-3">💵 Penerimaan Kas / Transfer Masuk ke Rekening Kas Desa</h2>
    <form onsubmit="addKasMasuk(event)" class="bg-slate-50 border rounded p-3 mb-4 grid grid-cols-1 md:grid-cols-5 gap-2.5 text-xs">
      <div>
        <label class="block font-bold mb-1">Tanggal *</label>
        <input type="date" id="kmTgl" value="${new Date().toISOString().slice(0,10)}" required class="w-full border rounded px-2 py-1.5" />
      </div>
      <div>
        <label class="block font-bold mb-1">No. Bukti / SP2D *</label>
        <input type="text" id="kmBukti" placeholder="001/STS/2026" required class="w-full border rounded px-2 py-1.5" />
      </div>
      <div>
        <label class="block font-bold mb-1">Sumber Dana *</label>
        <select id="kmSumber" class="w-full border rounded px-2 py-1.5">${MASTER.sumberDana.map(s => `<option value="${s}">${s}</option>`).join('')}</select>
      </div>
      <div>
        <label class="block font-bold mb-1">Nilai Masuk (Rp) *</label>
        <input type="number" id="kmJumlah" min="1" required class="w-full border rounded px-2 py-1.5 font-mono" />
      </div>
      <div>
        <label class="block font-bold mb-1">Uraian Penerimaan *</label>
        <div class="flex gap-1">
          <input type="text" id="kmUraian" placeholder="Penyaluran DDS Tahap I" required class="w-full border rounded px-2 py-1.5" />
          <button type="submit" class="px-3 py-1.5 rounded bg-emerald-700 text-white font-bold">+Simpan</button>
        </div>
      </div>
    </form>

    <table class="classic-table w-full">
      <thead>
        <tr>
          <th class="w-10 text-center">No</th>
          <th>Tanggal</th>
          <th>No. Bukti</th>
          <th>Sumber Dana</th>
          <th>Uraian</th>
          <th class="text-right">Jumlah Masuk</th>
          <th class="text-center w-16 no-print">Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="bg-slate-100 font-bold">
          <td colspan="5" class="text-right">TOTAL PENERIMAAN KAS:</td>
          <td class="text-right font-mono text-emerald-900">${rp(total)}</td>
          <td class="no-print"></td>
        </tr>
      </tfoot>
    </table>
  `;
}

function addKasMasuk(e) {
  e.preventDefault();
  if (!canEdit(['KAUR_KEUANGAN'])) return;
  state.data.kasMasuk.push({
    id: uid(),
    tanggal: document.getElementById('kmTgl').value,
    noBukti: document.getElementById('kmBukti').value.trim(),
    sumberDana: document.getElementById('kmSumber').value,
    uraian: document.getElementById('kmUraian').value.trim(),
    jumlah: Number(document.getElementById('kmJumlah').value) || 0
  });
  saveData();
  renderCurrentView();
}

// ============================================================================
// VIEW 2.6: REGISTER PENGAJUAN SPP
// ============================================================================
function viewSpp() {
  const sppList = state.data.spp || [];
  const nextNo = String(sppList.length + 1).padStart(4, '0') + `/SPP/${state.tahun}`;

  const rows = sppList.length ? sppList.map((s, idx) => {
    let badgeVerif = 'bg-amber-100 text-amber-800';
    if (s.statusVerif === 'Disetujui (Layak Bayar)') badgeVerif = 'bg-emerald-100 text-emerald-800';
    if (s.statusVerif === 'Revisi / Lengkapi Berkas') badgeVerif = 'bg-orange-100 text-orange-900';
    if (s.statusVerif === 'Ditolak') badgeVerif = 'bg-rose-100 text-rose-800';

    return `<tr>
      <td class="text-center">${idx + 1}</td>
      <td class="font-mono font-bold">${s.nomorSpp}<div class="text-[10px] text-slate-500 font-sans">${s.tanggal} • ${s.jenisSpp}</div></td>
      <td class="text-[11px] font-semibold">${s.sumberDana}</td>
      <td>
        <div class="font-semibold">${s.kegiatan}</div>
        <div class="text-[11px] text-slate-600">${s.objek}</div>
        <div class="text-[11px] text-indigo-800">Keperluan: ${s.keperluan} (PKA: ${s.pka})</div>
      </td>
      <td class="text-right font-mono font-bold">${rp(s.nilaiSpp)}</td>
      <td>
        <span class="px-2 py-0.5 rounded text-[11px] font-bold ${badgeVerif}">${s.statusVerif}</span>
        ${s.catatanSekdes ? `<div class="text-[10px] text-rose-700 mt-0.5">Catatan: ${s.catatanSekdes}</div>` : ''}
      </td>
      <td class="text-center text-[11px] font-semibold">${s.statusBayar || 'Belum Dibayar'}</td>
      <td class="text-center no-print">
        <button onclick="deleteItem('spp','${s.id}')" class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px]">Hapus</button>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="8" class="text-center text-slate-400 py-5">Belum ada pengajuan SPP pada TA ${state.tahun}.</td></tr>`;

  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-3">📝 Register Pengajuan Surat Permintaan Pembayaran (SPP)</h2>
    <form onsubmit="addSpp(event)" class="bg-slate-50 border rounded p-3 mb-4 grid grid-cols-1 md:grid-cols-6 gap-2.5 text-xs">
      <div>
        <label class="block font-bold mb-1">Nomor SPP *</label>
        <input type="text" id="sppNomor" value="${nextNo}" required class="w-full border rounded px-2 py-1.5 font-mono font-bold" />
      </div>
      <div>
        <label class="block font-bold mb-1">Tanggal SPP *</label>
        <input type="date" id="sppTgl" value="${new Date().toISOString().slice(0,10)}" required class="w-full border rounded px-2 py-1.5" />
      </div>
      <div>
        <label class="block font-bold mb-1">Jenis SPP *</label>
        <select id="sppJenis" class="w-full border rounded px-2 py-1.5">${MASTER.jenisSpp.map(j => `<option value="${j}">${j}</option>`).join('')}</select>
      </div>
      <div>
        <label class="block font-bold mb-1">Sumber Dana *</label>
        <select id="sppSumber" class="w-full border rounded px-2 py-1.5">${MASTER.sumberDana.map(s => `<option value="${s}">${s}</option>`).join('')}</select>
      </div>
      <div class="md:col-span-2">
        <label class="block font-bold mb-1">Pelaksana Kegiatan (PKA) *</label>
        <select id="sppPka" class="w-full border rounded px-2 py-1.5">${MASTER.pka.map(p => `<option value="${p}">${p}</option>`).join('')}</select>
      </div>
      <div class="md:col-span-3">
        <label class="block font-bold mb-1">Kegiatan APBDes *</label>
        <select id="sppKeg" class="w-full border rounded px-2 py-1.5">${MASTER.kegiatan.map(k => `<option value="${k}">${k}</option>`).join('')}</select>
      </div>
      <div class="md:col-span-3">
        <label class="block font-bold mb-1">Objek Belanja *</label>
        <select id="sppObj" class="w-full border rounded px-2 py-1.5">${MASTER.objek.map(o => `<option value="${o}">${o}</option>`).join('')}</select>
      </div>
      <div class="md:col-span-4">
        <label class="block font-bold mb-1">Uraian Keperluan Pencairan *</label>
        <input type="text" id="sppKeperluan" placeholder="Contoh: Pembayaran Siltap Kades & Perangkat Bulan Januari 2026" required class="w-full border rounded px-2 py-1.5" />
      </div>
      <div class="md:col-span-2">
        <label class="block font-bold mb-1">Nilai Pengajuan SPP (Rp) *</label>
        <div class="flex gap-1">
          <input type="number" id="sppNilai" min="1" required placeholder="0" class="w-full border rounded px-2 py-1.5 font-mono" />
          <button type="submit" class="px-3 py-1.5 rounded bg-[#5b1525] text-white font-bold whitespace-nowrap">+ Ajukan SPP</button>
        </div>
      </div>
    </form>

    <div class="overflow-x-auto">
      <table class="classic-table w-full">
        <thead>
          <tr>
            <th class="w-10 text-center">No</th>
            <th>No. SPP & Tgl</th>
            <th>Sumber Dana</th>
            <th>Kegiatan, Objek & Keperluan</th>
            <th class="text-right">Nilai SPP</th>
            <th>Status Verifikasi Sekdes</th>
            <th class="text-center">Pembayaran</th>
            <th class="text-center w-16 no-print">Aksi</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function addSpp(e) {
  e.preventDefault();
  if (!canEdit(['KAUR_KEUANGAN', 'PKA'])) return;
  const keg = document.getElementById('sppKeg').value;
  state.data.spp.push({
    id: uid(),
    nomorSpp: document.getElementById('sppNomor').value.trim(),
    tanggal: document.getElementById('sppTgl').value,
    jenisSpp: document.getElementById('sppJenis').value,
    sumberDana: document.getElementById('sppSumber').value,
    bidang: getBidangFromKegiatan(keg),
    kegiatan: keg,
    objek: document.getElementById('sppObj').value,
    pka: document.getElementById('sppPka').value,
    keperluan: document.getElementById('sppKeperluan').value.trim(),
    nilaiSpp: Number(document.getElementById('sppNilai').value) || 0,
    statusVerif: 'Menunggu Verifikasi Sekdes',
    catatanSekdes: '',
    statusBayar: 'Belum Dibayar',
    tglBayar: '',
    ppn: 0,
    pph21: 0,
    pph22: 0,
    pph23: 0,
    statusSpj: 'Belum SPJ',
    driveUrl: '',
    driveFileName: ''
  });
  saveData();
  renderCurrentView();
}

// ============================================================================
// VIEW 2.7: VERIFIKASI SEKDES & SURAT REKOMENDASI
// ============================================================================
function viewVerifikasiSekdes() {
  const sppList = state.data.spp || [];
  const rows = sppList.length ? sppList.map((s, idx) => `
    <tr>
      <td class="text-center">${idx + 1}</td>
      <td class="font-mono font-bold">${s.nomorSpp}<div class="text-[10px] font-sans text-slate-500">${s.tanggal}</div></td>
      <td>${s.sumberDana}</td>
      <td>
        <div class="font-semibold">${s.kegiatan}</div>
        <div class="text-[11px] text-slate-600">${s.keperluan} (PKA: ${s.pka})</div>
      </td>
      <td class="text-right font-mono font-bold">${rp(s.nilaiSpp)}</td>
      <td>
        <select onchange="updateVerifSekdes('${s.id}', this.value)" class="border rounded px-2 py-1 text-xs font-semibold bg-white">
          ${MASTER.statusVerifikasi.map(st => `<option value="${st}" ${s.statusVerif===st?'selected':''}>${st}</option>`).join('')}
        </select>
        <input type="text" value="${s.catatanSekdes || ''}" onchange="updateCatatanSekdes('${s.id}', this.value)" placeholder="Catatan verifikasi Sekdes..." class="mt-1 w-full border rounded px-2 py-1 text-[11px]" />
      </td>
      <td class="text-center">
        <button onclick="printRekomendasiSpp('${s.id}')" class="px-2.5 py-1 rounded bg-sky-700 text-white text-[11px] font-semibold hover:bg-sky-800">
          🖨️ Lembar Verifikasi
        </button>
      </td>
    </tr>
  `).join('') : `<tr><td colspan="7" class="text-center text-slate-400 py-5">Belum ada SPP yang diajukan.</td></tr>`;

  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-3">📨 Verifikasi Kelengkapan SPP oleh Sekretaris Desa & Surat Rekomendasi</h2>
    <div class="overflow-x-auto">
      <table class="classic-table w-full">
        <thead>
          <tr>
            <th class="w-10 text-center">No</th>
            <th>Nomor SPP</th>
            <th>Sumber Dana</th>
            <th>Kegiatan & Uraian</th>
            <th class="text-right">Nilai SPP</th>
            <th>Keputusan Verifikasi Sekdes</th>
            <th class="text-center">Cetak</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function updateVerifSekdes(sppId, status) {
  if (!canEdit(['SEKDES', 'KADES'])) {
    renderCurrentView();
    return;
  }
  const s = (state.data.spp || []).find(x => x.id === sppId);
  if (s) {
    s.statusVerif = status;
    saveData();
    renderCurrentView();
  }
}

function updateCatatanSekdes(sppId, note) {
  if (!canEdit(['SEKDES', 'KADES'])) return;
  const s = (state.data.spp || []).find(x => x.id === sppId);
  if (s) {
    s.catatanSekdes = note;
    saveData();
  }
}

function printRekomendasiSpp(sppId) {
  const s = (state.data.spp || []).find(x => x.id === sppId);
  if (!s) return;
  const u = state.data.umum;
  const win = window.open('', '_blank');
  win.document.write(`
    <html><head><title>Lembar Verifikasi SPP - ${s.nomorSpp}</title>
    <style>body{font-family:Arial,sans-serif;padding:30px;font-size:13px;} table{width:100%;border-collapse:collapse;margin-top:15px;} td,th{border:1px solid #333;padding:8px;}</style>
    </head><body>
    <h2 style="text-align:center;margin:0;">${u.namaDesa}</h2>
    <p style="text-align:center;margin:4px 0 20px;">Kecamatan ${u.kecamatan}, Kabupaten ${u.kabupaten}</p>
    <h3 style="text-align:center;text-decoration:underline;">LEMBAR VERIFIKASI & REKOMENDASI PENCAIRAN SPP</h3>
    <table>
      <tr><td width="30%">Nomor & Tanggal SPP</td><td><b>${s.nomorSpp}</b> / ${s.tanggal}</td></tr>
      <tr><td>Jenis SPP / Sumber Dana</td><td>${s.jenisSpp} / ${s.sumberDana}</td></tr>
      <tr><td>Kegiatan</td><td>${s.kegiatan}</td></tr>
      <tr><td>Objek Belanja</td><td>${s.objek}</td></tr>
      <tr><td>Keperluan</td><td>${s.keperluan}</td></tr>
      <tr><td>Pelaksana Kegiatan (PKA)</td><td>${s.pka}</td></tr>
      <tr><td>Nilai Pengajuan SPP</td><td><b>${rp(s.nilaiSpp)}</b></td></tr>
      <tr><td>Status Verifikasi Sekdes</td><td><b>${s.statusVerif}</b></td></tr>
      <tr><td>Catatan Verifikator</td><td>${s.catatanSekdes || '-'}</td></tr>
    </table>
    <table style="border:none;margin-top:40px;text-align:center;">
      <tr style="border:none;">
        <td style="border:none;width:50%;">Menyetujui,<br><b>Kepala Desa Air Nyatoh</b><br><br><br><br><u><b>${u.kades}</b></u></td>
        <td style="border:none;width:50%;">Telah Diverifikasi,<br><b>Sekretaris Desa Air Nyatoh</b><br><br><br><br><u><b>${u.sekdes}</b></u></td>
      </tr>
    </table>
    <script>window.print();</script>
    </body></html>
  `);
  win.document.close();
}

// ============================================================================
// VIEW 3.8: PEMBAYARAN SPP & POTONGAN PAJAK
// ============================================================================
function viewPembayaranSpp() {
  const sppList = state.data.spp || [];
  const rows = sppList.length ? sppList.map((s, idx) => {
    const layak = s.statusVerif === 'Disetujui (Layak Bayar)';
    const totPajak = (Number(s.ppn)||0) + (Number(s.pph21)||0) + (Number(s.pph22)||0) + (Number(s.pph23)||0);
    const netto = (Number(s.nilaiSpp)||0) - totPajak;
    return `<tr>
      <td class="text-center">${idx + 1}</td>
      <td class="font-mono font-bold">${s.nomorSpp}<div class="text-[10px] font-sans">${s.sumberDana}</div></td>
      <td>${s.keperluan}<div class="text-[11px] text-slate-500">Status Verif: <b>${s.statusVerif}</b></div></td>
      <td class="text-right font-mono">${rp(s.nilaiSpp)}</td>
      <td class="text-right font-mono text-amber-800">${rp(totPajak)}</td>
      <td class="text-right font-mono font-bold text-emerald-900">${rp(netto)}</td>
      <td class="text-center">
        ${s.statusBayar === 'Sudah Dibayar' ? `
          <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold">✓ Dibayar (${s.tglBayar})</span>
        ` : layak ? `
          <button onclick="openBayarModal('${s.id}')" class="px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800">
            💳 Proses Bayar
          </button>
        ` : `<span class="text-[11px] text-slate-400 italic">Menunggu Layak Bayar</span>`}
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="7" class="text-center text-slate-400 py-5">Belum ada data SPP.</td></tr>`;

  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-3">💳 Pencairan / Pembayaran SPP & Pencatatan Potongan Pajak (PPN / PPh)</h2>
    <div class="overflow-x-auto">
      <table class="classic-table w-full">
        <thead>
          <tr>
            <th class="w-10 text-center">No</th>
            <th>No. SPP</th>
            <th>Uraian & Status Verifikasi</th>
            <th class="text-right">Nilai Bruto</th>
            <th class="text-right">Potongan Pajak</th>
            <th class="text-right">Dibayar Netto</th>
            <th class="text-center">Aksi Pembayaran</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function openBayarModal(sppId) {
  if (!canEdit(['KAUR_KEUANGAN'])) return;
  const s = (state.data.spp || []).find(x => x.id === sppId);
  if (!s) return;
  const tgl = prompt('Tanggal Pembayaran / Transfer (YYYY-MM-DD):', new Date().toISOString().slice(0,10));
  if (!tgl) return;
  const ppn = Number(prompt('Potongan PPN (Rp) - isi 0 jika tidak ada:', '0')) || 0;
  const pph21 = Number(prompt('Potongan PPh Pasal 21 (Rp):', '0')) || 0;
  const pph22 = Number(prompt('Potongan PPh Pasal 22 (Rp):', '0')) || 0;
  const pph23 = Number(prompt('Potongan PPh Pasal 23 (Rp):', '0')) || 0;

  s.statusBayar = 'Sudah Dibayar';
  s.tglBayar = tgl;
  s.ppn = ppn;
  s.pph21 = pph21;
  s.pph22 = pph22;
  s.pph23 = pph23;
  saveData();
  renderCurrentView();
}

// ============================================================================
// VIEW 3.9: TRANSAKSI BANK & SETORAN PAJAK
// ============================================================================
function viewTransaksiBank() {
  const list = state.data.bankTx || [];
  const rows = list.length ? list.map((b, i) => `
    <tr>
      <td class="text-center">${i + 1}</td>
      <td>${b.tanggal}</td>
      <td class="font-bold">${b.jenis}</td>
      <td class="font-mono">${b.noBukti}</td>
      <td>${b.uraian}</td>
      <td class="text-right font-mono font-bold">${rp(b.jumlah)}</td>
      <td class="text-center no-print"><button onclick="deleteItem('bankTx','${b.id}')" class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px]">Hapus</button></td>
    </tr>
  `).join('') : `<tr><td colspan="7" class="text-center text-slate-400 py-4">Belum ada pencatatan transaksi bank / setoran pajak.</td></tr>`;

  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-3">🏦 Transaksi Bank (Penarikan Tunai, Bunga, Admin Bank & Setoran Pajak)</h2>
    <form onsubmit="addBankTx(event)" class="bg-slate-50 border rounded p-3 mb-4 grid grid-cols-1 md:grid-cols-5 gap-2.5 text-xs">
      <div>
        <label class="block font-bold mb-1">Tanggal *</label>
        <input type="date" id="bkTgl" value="${new Date().toISOString().slice(0,10)}" required class="w-full border rounded px-2 py-1.5" />
      </div>
      <div>
        <label class="block font-bold mb-1">Jenis Transaksi *</label>
        <select id="bkJenis" class="w-full border rounded px-2 py-1.5">
          <option value="Penarikan Tunai Bank">Penarikan Tunai Bank</option>
          <option value="Setoran Pajak (NTPN)">Setoran Pajak (NTPN)</option>
          <option value="Bunga Bank / Jasa Giro">Bunga Bank / Jasa Giro</option>
          <option value="Biaya Admin Bank">Biaya Admin Bank</option>
        </select>
      </div>
      <div>
        <label class="block font-bold mb-1">No. Bukti / NTPN</label>
        <input type="text" id="bkBukti" placeholder="Nomor Cek / NTPN" class="w-full border rounded px-2 py-1.5" />
      </div>
      <div>
        <label class="block font-bold mb-1">Nilai (Rp) *</label>
        <input type="number" id="bkJumlah" min="1" required class="w-full border rounded px-2 py-1.5 font-mono" />
      </div>
      <div>
        <label class="block font-bold mb-1">Uraian *</label>
        <div class="flex gap-1">
          <input type="text" id="bkUraian" placeholder="Keterangan transaksi" required class="w-full border rounded px-2 py-1.5" />
          <button type="submit" class="px-3 py-1.5 rounded bg-sky-700 text-white font-bold">+Simpan</button>
        </div>
      </div>
    </form>

    <table class="classic-table w-full">
      <thead>
        <tr>
          <th class="w-10 text-center">No</th>
          <th>Tanggal</th>
          <th>Jenis Transaksi</th>
          <th>No. Bukti</th>
          <th>Uraian</th>
          <th class="text-right">Jumlah</th>
          <th class="text-center w-16 no-print">Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function addBankTx(e) {
  e.preventDefault();
  if (!canEdit(['KAUR_KEUANGAN'])) return;
  state.data.bankTx.push({
    id: uid(),
    tanggal: document.getElementById('bkTgl').value,
    jenis: document.getElementById('bkJenis').value,
    noBukti: document.getElementById('bkBukti').value.trim(),
    uraian: document.getElementById('bkUraian').value.trim(),
    jumlah: Number(document.getElementById('bkJumlah').value) || 0
  });
  saveData();
  renderCurrentView();
}

// ============================================================================
// VIEW: BUKU KAS UMUM (BKU) & PAJAK
// ============================================================================
function viewBukuKas() {
  const entries = [];
  (state.data.kasMasuk || []).forEach(k => {
    entries.push({ tgl: k.tanggal, bukti: k.noBukti, uraian: `[MASUK - ${k.sumberDana}] ${k.uraian}`, masuk: Number(k.jumlah)||0, keluar: 0 });
  });
  (state.data.spp || []).filter(s => s.statusBayar === 'Sudah Dibayar').forEach(s => {
    entries.push({ tgl: s.tglBayar || s.tanggal, bukti: s.nomorSpp, uraian: `[BELANJA - ${s.sumberDana}] ${s.keperluan}`, masuk: 0, keluar: Number(s.nilaiSpp)||0 });
  });
  entries.sort((a, b) => a.tgl.localeCompare(b.tgl));

  let saldo = 0;
  const rows = entries.length ? entries.map((e, i) => {
    saldo += (e.masuk - e.keluar);
    return `<tr>
      <td class="text-center">${i + 1}</td>
      <td>${e.tgl}</td>
      <td class="font-mono">${e.bukti}</td>
      <td>${e.uraian}</td>
      <td class="text-right font-mono text-emerald-700">${e.masuk ? rp(e.masuk) : '-'}</td>
      <td class="text-right font-mono text-rose-700">${e.keluar ? rp(e.keluar) : '-'}</td>
      <td class="text-right font-mono font-bold">${rp(saldo)}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="7" class="text-center text-slate-400 py-5">Belum ada mutasi penerimaan maupun pengeluaran kas.</td></tr>`;

  return `
    <div class="flex items-center justify-between border-b pb-2 mb-3">
      <h2 class="font-bold text-base text-slate-800">📒 Buku Kas Umum (BKU) Pemerintah Desa Air Nyatoh TA ${state.tahun}</h2>
      <button onclick="window.print()" class="px-3 py-1 rounded bg-slate-800 text-white text-xs font-semibold no-print">🖨️ Cetak BKU</button>
    </div>
    <div class="overflow-x-auto">
      <table class="classic-table w-full">
        <thead>
          <tr>
            <th class="w-10 text-center">No</th>
            <th>Tanggal</th>
            <th>No. Bukti</th>
            <th>Uraian Transaksi</th>
            <th class="text-right">Penerimaan (Debet)</th>
            <th class="text-right">Pengeluaran (Kredit)</th>
            <th class="text-right">Saldo Kas</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

// ============================================================================
// VIEW: VERIFIKASI SPJ & UNGGAH BERKAS KE GOOGLE DRIVE
// ============================================================================
function viewSpj() {
  const sppList = state.data.spp || [];
  const rows = sppList.length ? sppList.map((s, idx) => {
    let badge = 'bg-slate-100 text-slate-700';
    if (s.statusSpj === 'Selesai / Lengkap') badge = 'bg-emerald-100 text-emerald-800';
    if (s.statusSpj === 'Proses Verifikasi') badge = 'bg-amber-100 text-amber-800';

    return `<tr>
      <td class="text-center">${idx + 1}</td>
      <td class="font-mono font-bold">${s.nomorSpp}<div class="text-[10px] font-sans">${s.sumberDana}</div></td>
      <td>
        <div class="font-semibold">${s.kegiatan}</div>
        <div class="text-[11px] text-slate-600">${s.keperluan}</div>
      </td>
      <td class="text-right font-mono font-bold">${rp(s.nilaiSpp)}</td>
      <td>
        <select onchange="updateStatusSpj('${s.id}', this.value)" class="border rounded px-2 py-1 text-xs font-semibold">
          ${MASTER.statusSpj.map(st => `<option value="${st}" ${s.statusSpj===st?'selected':''}>${st}</option>`).join('')}
        </select>
      </td>
      <td>
        ${s.driveUrl ? `
          <a href="${s.driveUrl}" target="_blank" class="text-sky-700 underline text-xs font-semibold block mb-1">📄 ${s.driveFileName || 'Lihat Berkas SPJ'}</a>
        ` : '<span class="text-[11px] text-slate-400 block mb-1">Belum ada file SPJ</span>'}
        <label class="inline-block px-2 py-1 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-semibold cursor-pointer hover:bg-indigo-100 no-print">
          ☁️ Unggah SPJ ke Drive
          <input type="file" class="hidden" onchange="handleUploadSpjDrive(event, '${s.id}')" />
        </label>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="6" class="text-center text-slate-400 py-5">Belum ada data SPP/SPJ.</td></tr>`;

  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-3">🧾 Penatausahaan & Verifikasi Kelengkapan SPJ (Terintegrasi Google Drive)</h2>
    <div class="overflow-x-auto">
      <table class="classic-table w-full">
        <thead>
          <tr>
            <th class="w-10 text-center">No</th>
            <th>Nomor SPP</th>
            <th>Kegiatan & Uraian</th>
            <th class="text-right">Nilai SPJ</th>
            <th>Status Kelengkapan SPJ</th>
            <th>Arsip Berkas Scan SPJ (Google Drive)</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function updateStatusSpj(sppId, st) {
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES'])) {
    renderCurrentView();
    return;
  }
  const s = (state.data.spp || []).find(x => x.id === sppId);
  if (s) {
    s.statusSpj = st;
    saveData();
    renderCurrentView();
  }
}

async function handleUploadSpjDrive(e, sppId) {
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES', 'PKA'])) return;
  const file = e.target.files[0];
  if (!file) return;
  const s = (state.data.spp || []).find(x => x.id === sppId);
  if (!s) return;

  try {
    updateSyncBadge(true, 'Mengunggah berkas SPJ ke Google Drive...');
    const res = await uploadFileToDrive(file, 'SPJ_SELESAI', s.sumberDana);
    s.driveUrl = res.fileUrl;
    s.driveFileName = res.fileName;
    if (s.statusSpj === 'Belum SPJ') s.statusSpj = 'Proses Verifikasi';

    state.data.dokumen.push({
      id: uid(),
      tanggal: new Date().toISOString().slice(0,10),
      jenis: 'SPJ SELESAI',
      judul: `SPJ ${s.nomorSpp} - ${s.keperluan}`,
      sumberDana: s.sumberDana,
      fileName: res.fileName,
      fileUrl: res.fileUrl,
      oleh: ROLE_LABELS[state.role] || state.role
    });

    saveData();
    updateSyncBadge(true, state.fbConnected ? 'Terhubung • Firebase Cloud' : 'Sinkron • Lokal');
    renderCurrentView();
    if (res.localFallback) {
      alert('Berkas tercatat di katalog aplikasi! (Pasang URL Google Apps Script pada menu File -> Konfigurasi Cloud agar file fisik otomatis terunggah ke Google Drive).');
    } else {
      alert('Berkas SPJ berhasil diunggah langsung ke Google Drive Desa Air Nyatoh!');
    }
  } catch (err) {
    alert('Gagal mengunggah berkas: ' + err.message);
  }
}

// ============================================================================
// LAPORAN 1: LAPORAN REALISASI PER KEGIATAN
// ============================================================================
function viewLapKegiatan() {
  const paguList = state.data.pagu || [];
  const sppList = state.data.spp || [];

  // Kumpulkan kode kegiatan unik yang memiliki pagu atau spp
  const kegSet = new Set([...paguList.map(p => p.kegiatan), ...sppList.map(s => s.kegiatan)]);
  const kegArr = Array.from(kegSet).sort();

  let totPagu = 0, totCair = 0, totSpj = 0;
  const rows = kegArr.length ? kegArr.map((k, i) => {
    const p = paguList.filter(x => x.kegiatan === k).reduce((s, x) => s + Number(x.jumlah||0), 0);
    const c = sppList.filter(x => x.kegiatan === k && x.statusBayar === 'Sudah Dibayar').reduce((s, x) => s + Number(x.nilaiSpp||0), 0);
    const j = sppList.filter(x => x.kegiatan === k && x.statusSpj === 'Selesai / Lengkap').reduce((s, x) => s + Number(x.nilaiSpp||0), 0);
    const sisa = p - c;
    const pct = p > 0 ? ((c / p) * 100).toFixed(1) : '0.0';
    totPagu += p; totCair += c; totSpj += j;
    return `<tr>
      <td class="text-center">${i + 1}</td>
      <td class="font-medium">${k}</td>
      <td class="text-right font-mono">${rp(p)}</td>
      <td class="text-right font-mono text-sky-800">${rp(c)}</td>
      <td class="text-right font-mono text-emerald-800">${rp(j)}</td>
      <td class="text-right font-mono font-bold">${rp(sisa)}</td>
      <td class="text-center font-bold">${pct}%</td>
    </tr>`;
  }).join('') : `<tr><td colspan="7" class="text-center text-slate-400 py-5">Belum ada data anggaran/realisasi kegiatan.</td></tr>`;

  return renderReportShell(
    `LAPORAN REALISASI PELAKSANAAN APBDES PER KEGIATAN`,
    `Tahun Anggaran ${state.tahun}`,
    `<table class="classic-table w-full">
      <thead>
        <tr>
          <th class="w-10 text-center">No</th>
          <th>Kode & Uraian Kegiatan</th>
          <th class="text-right">Pagu Anggaran</th>
          <th class="text-right">Realisasi Pencairan</th>
          <th class="text-right">Realisasi SPJ</th>
          <th class="text-right">Sisa Anggaran</th>
          <th class="text-center">% Serapan</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="bg-slate-100 font-bold">
          <td colspan="2" class="text-right">JUMLAH TOTAL:</td>
          <td class="text-right font-mono">${rp(totPagu)}</td>
          <td class="text-right font-mono">${rp(totCair)}</td>
          <td class="text-right font-mono">${rp(totSpj)}</td>
          <td class="text-right font-mono">${rp(totPagu - totCair)}</td>
          <td class="text-center">${totPagu > 0 ? ((totCair/totPagu)*100).toFixed(1) : '0.0'}%</td>
        </tr>
      </tfoot>
    </table>`
  );
}

// ============================================================================
// LAPORAN 2: LAPORAN REALISASI PER SUMBER DANA
// ============================================================================
function viewLapSumber() {
  const paguList = state.data.pagu || [];
  const kasList = state.data.kasMasuk || [];
  const sppList = state.data.spp || [];

  let totPagu = 0, totMasuk = 0, totCair = 0, totSpj = 0;
  const rows = MASTER.sumberDana.map((sd, i) => {
    const p = paguList.filter(x => x.sumberDana === sd).reduce((s, x) => s + Number(x.jumlah||0), 0);
    const m = kasList.filter(x => x.sumberDana === sd).reduce((s, x) => s + Number(x.jumlah||0), 0);
    const c = sppList.filter(x => x.sumberDana === sd && x.statusBayar === 'Sudah Dibayar').reduce((s, x) => s + Number(x.nilaiSpp||0), 0);
    const j = sppList.filter(x => x.sumberDana === sd && x.statusSpj === 'Selesai / Lengkap').reduce((s, x) => s + Number(x.nilaiSpp||0), 0);
    totPagu += p; totMasuk += m; totCair += c; totSpj += j;
    return `<tr>
      <td class="text-center">${i + 1}</td>
      <td class="font-bold">${sd}</td>
      <td class="text-right font-mono">${rp(p)}</td>
      <td class="text-right font-mono text-indigo-800">${rp(m)}</td>
      <td class="text-right font-mono text-sky-800">${rp(c)}</td>
      <td class="text-right font-mono text-emerald-800">${rp(j)}</td>
      <td class="text-right font-mono font-bold">${rp(p - c)}</td>
      <td class="text-center font-bold">${p > 0 ? ((c/p)*100).toFixed(1) : '0.0'}%</td>
    </tr>`;
  }).join('');

  return renderReportShell(
    `LAPORAN REALISASI ANGGARAN PER SUMBER DANA`,
    `Tahun Anggaran ${state.tahun}`,
    `<table class="classic-table w-full">
      <thead>
        <tr>
          <th class="w-10 text-center">No</th>
          <th>Sumber Dana APBDes</th>
          <th class="text-right">Pagu APBDes</th>
          <th class="text-right">Dana Masuk (Salur)</th>
          <th class="text-right">Pencairan SPP</th>
          <th class="text-right">Realisasi SPJ</th>
          <th class="text-right">Sisa Pagu</th>
          <th class="text-center">%</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="bg-slate-100 font-bold">
          <td colspan="2" class="text-right">TOTAL KESELURUHAN:</td>
          <td class="text-right font-mono">${rp(totPagu)}</td>
          <td class="text-right font-mono">${rp(totMasuk)}</td>
          <td class="text-right font-mono">${rp(totCair)}</td>
          <td class="text-right font-mono">${rp(totSpj)}</td>
          <td class="text-right font-mono">${rp(totPagu - totCair)}</td>
          <td class="text-center">${totPagu > 0 ? ((totCair/totPagu)*100).toFixed(1) : '0.0'}%</td>
        </tr>
      </tfoot>
    </table>`
  );
}

// ============================================================================
// LAPORAN 3: LAPORAN REALISASI PER BIDANG (5 BIDANG)
// ============================================================================
function viewLapBidang() {
  const paguList = state.data.pagu || [];
  const sppList = state.data.spp || [];

  let totPagu = 0, totSpp = 0, totCair = 0, totSpj = 0;
  const rows = MASTER.bidang.map((b, i) => {
    const p = paguList.filter(x => x.bidang === b).reduce((s, x) => s + Number(x.jumlah||0), 0);
    const req = sppList.filter(x => x.bidang === b).reduce((s, x) => s + Number(x.nilaiSpp||0), 0);
    const c = sppList.filter(x => x.bidang === b && x.statusBayar === 'Sudah Dibayar').reduce((s, x) => s + Number(x.nilaiSpp||0), 0);
    const j = sppList.filter(x => x.bidang === b && x.statusSpj === 'Selesai / Lengkap').reduce((s, x) => s + Number(x.nilaiSpp||0), 0);
    totPagu += p; totSpp += req; totCair += c; totSpj += j;
    return `<tr>
      <td class="text-center">${i + 1}</td>
      <td class="font-bold">${b}</td>
      <td class="text-right font-mono">${rp(p)}</td>
      <td class="text-right font-mono">${rp(req)}</td>
      <td class="text-right font-mono text-sky-800">${rp(c)}</td>
      <td class="text-right font-mono text-emerald-800">${rp(j)}</td>
      <td class="text-right font-mono font-bold">${rp(p - c)}</td>
      <td class="text-center font-bold">${p > 0 ? ((c/p)*100).toFixed(1) : '0.0'}%</td>
    </tr>`;
  }).join('');

  return renderReportShell(
    `LAPORAN REALISASI PELAKSANAAN APBDES PER BIDANG`,
    `Tahun Anggaran ${state.tahun}`,
    `<table class="classic-table w-full">
      <thead>
        <tr>
          <th class="w-10 text-center">No</th>
          <th>Bidang Pelaksanaan APBDes</th>
          <th class="text-right">Pagu Anggaran</th>
          <th class="text-right">Pengajuan SPP</th>
          <th class="text-right">Pencairan Kas</th>
          <th class="text-right">Realisasi SPJ</th>
          <th class="text-right">Sisa Anggaran</th>
          <th class="text-center">% Serapan</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="bg-slate-100 font-bold">
          <td colspan="2" class="text-right">TOTAL 5 BIDANG APBDES:</td>
          <td class="text-right font-mono">${rp(totPagu)}</td>
          <td class="text-right font-mono">${rp(totSpp)}</td>
          <td class="text-right font-mono">${rp(totCair)}</td>
          <td class="text-right font-mono">${rp(totSpj)}</td>
          <td class="text-right font-mono">${rp(totPagu - totCair)}</td>
          <td class="text-center">${totPagu > 0 ? ((totCair/totPagu)*100).toFixed(1) : '0.0'}%</td>
        </tr>
      </tfoot>
    </table>`
  );
}

// ============================================================================
// LAPORAN 4 & 5: DURK PER SUMBER DANA & MATRIKS RKK
// ============================================================================
let lapDurkSumber = 'DDS - Dana Desa';

function viewLapDurk() {
  const list = (state.data.durk || []).filter(d => lapDurkSumber === 'SEMUA' || d.sumberDana === lapDurkSumber);
  const total = list.reduce((s, x) => s + Number(x.paguUsulan||0), 0);

  const rows = list.length ? list.map((d, i) => `
    <tr>
      <td class="text-center">${i + 1}</td>
      <td>${d.bidang}</td>
      <td class="font-medium">${d.kegiatan}</td>
      <td>${d.lokasi || '-'}</td>
      <td>${d.volume || '-'}</td>
      <td>${d.pka}</td>
      <td class="text-right font-mono font-bold">${rp(d.paguUsulan)}</td>
    </tr>
  `).join('') : `<tr><td colspan="7" class="text-center text-slate-400 py-5">Tidak ada data DURK untuk sumber dana ${lapDurkSumber}.</td></tr>`;

  const filterBar = `
    <div class="mb-3 flex items-center gap-2 text-xs no-print">
      <span class="font-bold">Pilih Sumber Dana DURK:</span>
      <select onchange="lapDurkSumber=this.value; renderCurrentView();" class="border rounded px-2.5 py-1.5 font-semibold bg-amber-50">
        <option value="SEMUA" ${lapDurkSumber==='SEMUA'?'selected':''}>SEMUA SUMBER DANA</option>
        ${MASTER.sumberDana.map(s => `<option value="${s}" ${lapDurkSumber===s?'selected':''}>${s}</option>`).join('')}
      </select>
    </div>
  `;

  return filterBar + renderReportShell(
    `DAFTAR USULAN RENCANA KEGIATAN (DURK)`,
    `Sumber Dana: ${lapDurkSumber} • Tahun Anggaran ${state.tahun}`,
    `<table class="classic-table w-full">
      <thead>
        <tr>
          <th class="w-10 text-center">No</th>
          <th>Bidang</th>
          <th>Kegiatan</th>
          <th>Lokasi</th>
          <th>Target Volume</th>
          <th>Pelaksana (PKA)</th>
          <th class="text-right">Usulan Biaya (Rp)</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="bg-slate-100 font-bold">
          <td colspan="6" class="text-right">TOTAL USULAN DURK (${lapDurkSumber}):</td>
          <td class="text-right font-mono">${rp(total)}</td>
        </tr>
      </tfoot>
    </table>`
  );
}

function viewLapRkk() {
  const list = state.data.rkk || [];
  const total = list.reduce((s, x) => s + Number(x.pagu||0), 0);
  const rows = list.length ? list.map((r, i) => `
    <tr>
      <td class="text-center">${i + 1}</td>
      <td class="text-[11px] font-semibold">${r.sumberDana}</td>
      <td>${r.kegiatan}</td>
      <td>${r.pka}</td>
      <td class="text-right font-mono">${rp(r.pagu)}</td>
      ${BULAN_LIST.map((_, bi) => `<td class="text-center font-bold ${(r.bulan||[]).includes(bi) ? 'bg-emerald-200 text-emerald-950' : ''}">${(r.bulan||[]).includes(bi) ? '✓' : ''}</td>`).join('')}
    </tr>
  `).join('') : `<tr><td colspan="17" class="text-center text-slate-400 py-5">Belum ada data RKK.</td></tr>`;

  return renderReportShell(
    `MATRIKS RENCANA KERJA KEGIATAN (RKK)`,
    `Jadwal Pelaksanaan Kegiatan Bulanan • Tahun Anggaran ${state.tahun}`,
    `<table class="classic-table w-full">
      <thead>
        <tr>
          <th class="w-8 text-center">No</th>
          <th>Sumber Dana</th>
          <th>Kegiatan</th>
          <th>PKA</th>
          <th class="text-right">Anggaran</th>
          ${BULAN_LIST.map(b => `<th class="text-center w-7">${b}</th>`).join('')}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="bg-slate-100 font-bold">
          <td colspan="4" class="text-right">TOTAL ANGGARAN RKK:</td>
          <td class="text-right font-mono">${rp(total)}</td>
          <td colspan="12"></td>
        </tr>
      </tfoot>
    </table>`
  );
}

function renderReportShell(title, subtitle, tableHtml) {
  const u = state.data.umum;
  return `
    <div class="flex justify-end gap-2 mb-3 no-print">
      <button onclick="exportCurrentTableExcel('${title}')" class="px-3 py-1.5 rounded bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800">
        📊 Ekspor ke Excel (.xlsx)
      </button>
      <button onclick="window.print()" class="px-3 py-1.5 rounded bg-slate-800 text-white text-xs font-bold hover:bg-slate-900">
        🖨️ Cetak / Simpan PDF
      </button>
    </div>

    <div id="printableReportArea">
      <div class="text-center border-b-2 border-slate-800 pb-3 mb-4">
        <div class="font-extrabold text-base uppercase">${u.namaDesa}</div>
        <div class="text-xs text-slate-600">Kecamatan ${u.kecamatan}, Kabupaten ${u.kabupaten}</div>
        <div class="font-bold text-sm mt-2 underline">${title}</div>
        <div class="text-xs font-semibold text-slate-700">${subtitle}</div>
      </div>

      <div class="overflow-x-auto">${tableHtml}</div>

      <div class="grid grid-cols-3 gap-4 text-center text-xs mt-8 pt-4">
        <div>
          <div>Mengetahui,</div>
          <div class="font-bold">Kepala Desa Air Nyatoh</div>
          <div class="h-16"></div>
          <div class="font-bold underline">${u.kades}</div>
        </div>
        <div>
          <div>Diverifikasi Oleh,</div>
          <div class="font-bold">Sekretaris Desa Air Nyatoh</div>
          <div class="h-16"></div>
          <div class="font-bold underline">${u.sekdes}</div>
        </div>
        <div>
          <div>Air Nyatoh, ${new Date().toLocaleDateString('id-ID')}</div>
          <div class="font-bold">Kaur Keuangan / Bendahara</div>
          <div class="h-16"></div>
          <div class="font-bold underline">${u.kaurKeuangan}</div>
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// VIEW: ARSIP DOKUMEN GOOGLE DRIVE
// ============================================================================
let filterDokJenis = 'SEMUA';
let filterDokQuery = '';

function viewDokumen() {
  const docs = state.data.dokumen || [];
  const cntSpj = docs.filter(d => d.jenis === 'SPJ SELESAI').length;
  const cntLap = docs.filter(d => d.jenis === 'LAPORAN KEUANGAN').length;
  const cntRek = docs.filter(d => d.jenis === 'SURAT REKOMENDASI').length;
  const cntLain = docs.filter(d => d.jenis === 'DOKUMEN LAINNYA').length;

  const filtered = docs.filter(d => {
    const okJ = filterDokJenis === 'SEMUA' || d.jenis === filterDokJenis;
    const okQ = !filterDokQuery || (d.judul + ' ' + d.fileName).toLowerCase().includes(filterDokQuery.toLowerCase());
    return okJ && okQ;
  });

  const rows = filtered.length ? filtered.map(d => `
    <tr>
      <td>${d.tanggal}</td>
      <td><span class="px-2 py-0.5 rounded bg-sky-100 text-sky-900 text-[11px] font-bold">${d.jenis}</span></td>
      <td class="font-semibold">${d.judul}<div class="text-[11px] text-slate-500">${d.sumberDana || ''}</div></td>
      <td><a href="${d.fileUrl}" target="_blank" class="text-sky-700 underline font-medium">${d.fileName}</a></td>
      <td class="text-xs">${d.oleh}</td>
      <td class="text-center no-print">
        <button onclick="deleteItem('dokumen','${d.id}')" class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px]">Hapus</button>
      </td>
    </tr>
  `).join('') : `<tr><td colspan="6" class="text-center text-slate-400 py-5">Belum ada dokumen arsip yang cocok.</td></tr>`;

  return `
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
      <div onclick="filterDokJenis='SPJ SELESAI'; renderCurrentView();" class="cursor-pointer p-3 rounded border bg-slate-50 hover:bg-emerald-50">
        <div class="text-xs font-bold text-emerald-800">✅ SPJ SELESAI</div>
        <div class="text-lg font-extrabold mt-1">${cntSpj} <span class="text-xs font-normal text-slate-500">berkas</span></div>
      </div>
      <div onclick="filterDokJenis='LAPORAN KEUANGAN'; renderCurrentView();" class="cursor-pointer p-3 rounded border bg-slate-50 hover:bg-sky-50">
        <div class="text-xs font-bold text-sky-800">📊 LAPORAN KEUANGAN</div>
        <div class="text-lg font-extrabold mt-1">${cntLap} <span class="text-xs font-normal text-slate-500">berkas</span></div>
      </div>
      <div onclick="filterDokJenis='SURAT REKOMENDASI'; renderCurrentView();" class="cursor-pointer p-3 rounded border bg-slate-50 hover:bg-amber-50">
        <div class="text-xs font-bold text-amber-800">📨 SURAT REKOMENDASI</div>
        <div class="text-lg font-extrabold mt-1">${cntRek} <span class="text-xs font-normal text-slate-500">berkas</span></div>
      </div>
      <div onclick="filterDokJenis='DOKUMEN LAINNYA'; renderCurrentView();" class="cursor-pointer p-3 rounded border bg-slate-50 hover:bg-indigo-50">
        <div class="text-xs font-bold text-indigo-800">📎 DOKUMEN LAINNYA</div>
        <div class="text-lg font-extrabold mt-1">${cntLain} <span class="text-xs font-normal text-slate-500">berkas</span></div>
      </div>
    </div>

    <form onsubmit="uploadGeneralDokumen(event)" class="bg-slate-50 border rounded p-3 mb-4 grid grid-cols-1 md:grid-cols-5 gap-2 text-xs">
      <select id="dokJenis" class="border rounded px-2 py-1.5 font-semibold">
        <option value="SPJ SELESAI">SPJ SELESAI</option>
        <option value="LAPORAN KEUANGAN">LAPORAN KEUANGAN</option>
        <option value="SURAT REKOMENDASI">SURAT REKOMENDASI</option>
        <option value="DOKUMEN LAINNYA">DOKUMEN LAINNYA</option>
      </select>
      <select id="dokSumber" class="border rounded px-2 py-1.5">
        ${MASTER.sumberDana.map(s => `<option value="${s}">${s}</option>`).join('')}
      </select>
      <input type="text" id="dokJudul" placeholder="Judul / Periode Dokumen..." required class="border rounded px-2 py-1.5" />
      <input type="file" id="dokFile" required class="border rounded px-2 py-1 bg-white" />
      <button type="submit" class="px-3 py-1.5 rounded bg-[#5b1525] text-white font-bold hover:bg-[#3e0d18]">
        ☁️ Unggah ke Google Drive
      </button>
    </form>

    <div class="flex flex-wrap gap-2 mb-3 text-xs">
      <select onchange="filterDokJenis=this.value; renderCurrentView();" class="border rounded px-2.5 py-1.5">
        <option value="SEMUA" ${filterDokJenis==='SEMUA'?'selected':''}>Semua jenis dokumen</option>
        <option value="SPJ SELESAI" ${filterDokJenis==='SPJ SELESAI'?'selected':''}>SPJ SELESAI</option>
        <option value="LAPORAN KEUANGAN" ${filterDokJenis==='LAPORAN KEUANGAN'?'selected':''}>LAPORAN KEUANGAN</option>
        <option value="SURAT REKOMENDASI" ${filterDokJenis==='SURAT REKOMENDASI'?'selected':''}>SURAT REKOMENDASI</option>
        <option value="DOKUMEN LAINNYA" ${filterDokJenis==='DOKUMEN LAINNYA'?'selected':''}>DOKUMEN LAINNYA</option>
      </select>
      <input type="text" value="${filterDokQuery}" oninput="filterDokQuery=this.value; renderCurrentView();" placeholder="🔍 Cari judul, periode, nama file..." class="flex-1 min-w-[220px] border rounded px-3 py-1.5" />
    </div>

    <table class="classic-table w-full">
      <thead>
        <tr>
          <th>Diunggah</th>
          <th>Jenis</th>
          <th>Judul / Periode</th>
          <th>File Google Drive</th>
          <th>Oleh</th>
          <th class="text-center w-16 no-print">Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

async function uploadGeneralDokumen(e) {
  e.preventDefault();
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES', 'KADES', 'PKA'])) return;
  const file = document.getElementById('dokFile').files[0];
  if (!file) return;
  const jenis = document.getElementById('dokJenis').value;
  const sumber = document.getElementById('dokSumber').value;
  const judul = document.getElementById('dokJudul').value.trim();

  try {
    updateSyncBadge(true, 'Mengunggah ke Google Drive...');
    const res = await uploadFileToDrive(file, jenis, sumber);
    state.data.dokumen.push({
      id: uid(),
      tanggal: new Date().toISOString().slice(0,10),
      jenis,
      judul,
      sumberDana: sumber,
      fileName: res.fileName,
      fileUrl: res.fileUrl,
      oleh: ROLE_LABELS[state.role] || state.role
    });
    saveData();
    updateSyncBadge(true, state.fbConnected ? 'Terhubung • Firebase Cloud' : 'Sinkron • Lokal');
    renderCurrentView();
  } catch (err) {
    alert('Gagal mengunggah: ' + err.message);
  }
}

// ============================================================================
// VIEW: IMPOR / EKSPOR EXCEL & BACKUP
// ============================================================================
function viewImporEkspor() {
  return `
    <h2 class="font-bold text-base text-slate-800 border-b pb-2 mb-4">💾 Impor/Ekspor Excel & Backup Database Keuangan Desa</h2>
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
      <div class="p-4 border rounded bg-slate-50">
        <h3 class="font-bold text-slate-800 mb-1">📊 Ekspor Seluruh Buku & Laporan ke Excel (.xlsx)</h3>
        <p class="text-xs text-slate-600 mb-3">Mengunduh workbook Excel multi-sheet berisi: Pagu APBDes, DURK, RKK, Register SPP/SPJ, dan Penerimaan Kas TA ${state.tahun}.</p>
        <button onclick="exportFullWorkbookExcel()" class="px-4 py-2 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800">
          ⬇️ Unduh Workbook Keuangan TA ${state.tahun}.xlsx
        </button>
      </div>

      <div class="p-4 border rounded bg-slate-50">
        <h3 class="font-bold text-slate-800 mb-1">🗄️ Backup & Restore Database JSON</h3>
        <p class="text-xs text-slate-600 mb-3">Simpan cadangan database lokal/cloud atau pulihkan data dari file JSON cadangan.</p>
        <div class="flex flex-wrap gap-2">
          <button onclick="downloadBackupJson()" class="px-3.5 py-2 rounded bg-sky-700 text-white font-bold hover:bg-sky-800">
            ⬇️ Backup JSON
          </button>
          <label class="px-3.5 py-2 rounded bg-amber-600 text-white font-bold hover:bg-amber-700 cursor-pointer">
            ⬆️ Restore JSON
            <input type="file" accept=".json" class="hidden" onchange="restoreBackupJson(event)" />
          </label>
        </div>
      </div>
    </div>
  `;
}

function exportCurrentTableExcel(title) {
  const table = document.querySelector('#printableReportArea table');
  if (!table) return;
  const wb = XLSX.utils.table_to_book(table, { sheet: 'Laporan' });
  XLSX.writeFile(wb, `${title.replace(/\s+/g, '_')}_TA_${state.tahun}.xlsx`);
}

function exportFullWorkbookExcel() {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.data.pagu || []), 'PAGU_APBDES');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.data.durk || []), 'DURK');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.data.rkk || []), 'RKK');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.data.spp || []), 'REGISTER_SPP_SPJ');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.data.kasMasuk || []), 'PENERIMAAN_KAS');
  XLSX.writeFile(wb, `SILADES_Desa_Air_Nyatoh_TA_${state.tahun}.xlsx`);
}

function downloadBackupJson() {
  const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `BACKUP_SILADES_AIR_NYATOH_TA_${state.tahun}.json`;
  a.click();
}

function restoreBackupJson(e) {
  if (!canEdit(['KAUR_KEUANGAN'])) return;
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      state.data = Object.assign(defaultYearData(state.tahun), parsed);
      saveData();
      refreshHeaderInfo();
      renderCurrentView();
      alert('Database berhasil dipulihkan dari file backup!');
    } catch (err) {
      alert('File JSON tidak valid.');
    }
  };
  reader.readAsText(file);
}

// ============================================================================
// CRUD UTILITIES & DEMO SEEDER
// ============================================================================
function deleteItem(collection, id) {
  if (!canEdit(['KAUR_KEUANGAN', 'SEKDES'])) return;
  if (!confirm('Yakin ingin menghapus baris data ini?')) return;
  state.data[collection] = (state.data[collection] || []).filter(x => x.id !== id);
  saveData();
  renderCurrentView();
}

function resetCurrentYearData() {
  if (!canEdit(['KAUR_KEUANGAN'])) return;
  if (!confirm(`PERINGATAN: Seluruh data transaksi TA ${state.tahun} akan dikosongkan. Lanjutkan?`)) return;
  state.data = defaultYearData(state.tahun);
  saveData();
  renderCurrentView();
}

function seedDemoData() {
  if (!confirm(`Isi contoh data simulasi APBDes, DURK, RKK, dan SPP untuk Pemerintah Desa Air Nyatoh TA ${state.tahun}?`)) return;
  const d = defaultYearData(state.tahun);
  d.durk = [
    {
      id: uid(),
      sumberDana: 'DDS - Dana Desa',
      bidang: '2 - Pelaksanaan Pembangunan Desa',
      kegiatan: '2.3.11 | Pembangunan/Rehabilitasi/Peningkatan/Pengerasan Jalan Usaha Tani **)',
      lokasi: 'Dusun I Desa Air Nyatoh',
      volume: '350 Meter',
      pka: 'Kasi Kesejahteraan',
      paguUsulan: 145000000
    },
    {
      id: uid(),
      sumberDana: 'ADD - Alokasi Dana Desa',
      bidang: '1 - Penyelenggaraan Pemerintahan Desa',
      kegiatan: '1.1.02 | Penyediaan Penghasilan Tetap dan Tunjangan Perangkat Desa',
      lokasi: 'Kantor Desa Air Nyatoh',
      volume: '12 Bulan',
      pka: 'Kaur Tata Usaha & Umum',
      paguUsulan: 240000000
    },
    {
      id: uid(),
      sumberDana: 'PBH - Bagi Hasil Pajak & Retribusi',
      bidang: '3 - Pembinaan Kemasyarakatan Desa',
      kegiatan: '3.2.03 | Penyelenggaraan Festival Kesenian, Adat/Kebudayaan, dan Keagamaan tingkat Desa',
      lokasi: 'Lapangan Obral Air Nyatoh',
      volume: '1 Kegiatan',
      pka: 'Kasi Pelayanan',
      paguUsulan: 25000000
    }
  ];

  d.rkk = [
    { id: uid(), sumberDana: 'DDS - Dana Desa', kegiatan: d.durk[0].kegiatan, pka: 'Kasi Kesejahteraan', pagu: 145000000, bulan: [2, 3, 4, 5] },
    { id: uid(), sumberDana: 'ADD - Alokasi Dana Desa', kegiatan: d.durk[1].kegiatan, pka: 'Kaur Tata Usaha & Umum', pagu: 240000000, bulan: [0,1,2,3,4,5,6,7,8,9,10,11] },
    { id: uid(), sumberDana: 'PBH - Bagi Hasil Pajak & Retribusi', kegiatan: d.durk[2].kegiatan, pka: 'Kasi Pelayanan', pagu: 25000000, bulan: [7] }
  ];

  d.pagu = [
    {
      id: uid(),
      bidang: '1 - Penyelenggaraan Pemerintahan Desa',
      kegiatan: '1.1.02 | Penyediaan Penghasilan Tetap dan Tunjangan Perangkat Desa',
      objek: '5.1.2.01 | Penghasilan Tetap Perangkat Desa',
      sumberDana: 'ADD - Alokasi Dana Desa',
      uraian: 'Siltap Perangkat Desa Air Nyatoh (12 Bulan)',
      volume: 12,
      satuan: 'Bulan',
      hargaSatuan: 20000000,
      jumlah: 240000000
    },
    {
      id: uid(),
      bidang: '2 - Pelaksanaan Pembangunan Desa',
      kegiatan: '2.3.11 | Pembangunan/Rehabilitasi/Peningkatan/Pengerasan Jalan Usaha Tani **)',
      objek: '5.3.4.03 | Belanja Modal Jalan/Prasarana Jalan - Bahan Baku/Material',
      sumberDana: 'DDS - Dana Desa',
      uraian: 'Peningkatan Jalan Usaha Tani Dusun I',
      volume: 1,
      satuan: 'Paket',
      hargaSatuan: 145000000,
      jumlah: 145000000
    },
    {
      id: uid(),
      bidang: '3 - Pembinaan Kemasyarakatan Desa',
      kegiatan: '3.2.03 | Penyelenggaraan Festival Kesenian, Adat/Kebudayaan, dan Keagamaan tingkat Desa',
      objek: '5.2.1.06 | Belanja Perlengkapan Barang Konsumsi (Makan/minum) - Belanja Barang Konsumsi',
      sumberDana: 'PBH - Bagi Hasil Pajak & Retribusi',
      uraian: 'Kegiatan Kemasyarakatan & Adat Desa',
      volume: 1,
      satuan: 'Paket',
      hargaSatuan: 25000000,
      jumlah: 25000000
    }
  ];

  d.kasMasuk = [
    { id: uid(), tanggal: `${state.tahun}-01-15`, noBukti: '001/STS-ADD/2026', sumberDana: 'ADD - Alokasi Dana Desa', uraian: 'Penyaluran ADD Tahap I Desa Air Nyatoh', jumlah: 120000000 },
    { id: uid(), tanggal: `${state.tahun}-02-10`, noBukti: '002/STS-DDS/2026', sumberDana: 'DDS - Dana Desa', uraian: 'Penyaluran Dana Desa Tahap I', jumlah: 90000000 }
  ];

  d.spp = [
    {
      id: uid(),
      nomorSpp: `0001/SPP/${state.tahun}`,
      tanggal: `${state.tahun}-01-25`,
      jenisSpp: 'Definitif',
      sumberDana: 'ADD - Alokasi Dana Desa',
      bidang: '1 - Penyelenggaraan Pemerintahan Desa',
      kegiatan: '1.1.02 | Penyediaan Penghasilan Tetap dan Tunjangan Perangkat Desa',
      objek: '5.1.2.01 | Penghasilan Tetap Perangkat Desa',
      pka: 'Kaur Tata Usaha & Umum',
      keperluan: 'Pembayaran Siltap Perangkat Desa Bulan Januari',
      nilaiSpp: 20000000,
      statusVerif: 'Disetujui (Layak Bayar)',
      catatanSekdes: 'Daftar hadir & SK lengkap',
      statusBayar: 'Sudah Dibayar',
      tglBayar: `${state.tahun}-01-27`,
      ppn: 0, pph21: 0, pph22: 0, pph23: 0,
      statusSpj: 'Selesai / Lengkap',
      driveUrl: '',
      driveFileName: ''
    },
    {
      id: uid(),
      nomorSpp: `0002/SPP/${state.tahun}`,
      tanggal: `${state.tahun}-03-05`,
      jenisSpp: 'Panjar',
      sumberDana: 'DDS - Dana Desa',
      bidang: '2 - Pelaksanaan Pembangunan Desa',
      kegiatan: '2.3.11 | Pembangunan/Rehabilitasi/Peningkatan/Pengerasan Jalan Usaha Tani **)',
      objek: '5.3.4.03 | Belanja Modal Jalan/Prasarana Jalan - Bahan Baku/Material',
      pka: 'Kasi Kesejahteraan',
      keperluan: 'Panjar Material Tahap 1 Jalan Usaha Tani Dusun I',
      nilaiSpp: 45000000,
      statusVerif: 'Menunggu Verifikasi Sekdes',
      catatanSekdes: '',
      statusBayar: 'Belum Dibayar',
      tglBayar: '',
      ppn: 0, pph21: 0, pph22: 0, pph23: 0,
      statusSpj: 'Belum SPJ',
      driveUrl: '',
      driveFileName: ''
    }
  ];

  state.data = d;
  saveData();
  refreshHeaderInfo();
  renderCurrentView();
}

// ============================================================================
// BOOTSTRAP APPLICATION
// ============================================================================
window.addEventListener('DOMContentLoaded', () => {
  loadLocalData();
  refreshHeaderInfo();
  updateClock();
  initFirebaseIfConfigured();
  renderCurrentView();
});
