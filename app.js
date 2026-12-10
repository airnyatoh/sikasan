// ============================================================================
// SIKASAN - Sistem Keuangan Desa Air Nyatoh
// Integrasi Penuh Input APBDes -> SPP Pelaksana Kegiatan -> Monitoring Real-Time
// ============================================================================

const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBuYj8ePf1oFhmSyrFWRl0QQhoqh58V_WY",
  authDomain: "sikasan.firebaseapp.com",
  databaseURL: "https://sikasan-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "sikasan",
  storageBucket: "sikasan.firebasestorage.app",
  messagingSenderId: "317405634069",
  appId: "1:317405634069:web:2409d51be55fcb62c2b81c"
};

const STORAGE_KEY = "SIKASAN_AIR_NYATOH_V1";
const SESSION_KEY = "SIKASAN_ACTIVE_SESSION_V1";

// Akun Utama Bawaan (Tidak pernah ditampilkan di layar login)
const DEFAULT_USERS = [
  { username: "admin", passHash: btoa("airnyatoh2026"), title: "Kaur Keuangan Desa Air Nyatoh", role: "BENDAHARA" }
];

let state = {
  tahun: "2026",
  profil: {
    desa: "AIR NYATOH",
    kecamatan: "SIMPANG TERITIP",
    kabupaten: "BANGKA BARAT",
    kades: "Kepala Desa Air Nyatoh",
    sekdes: "Sekretaris Desa Air Nyatoh",
    kaur: "Kaur Keuangan Desa Air Nyatoh"
  },
  users: [...DEFAULT_USERS],
  apbdes: [], // { id, bidang, kodeKeg, namaKeg, kodeRek, namaRek, sumberDana, uraian, pagu }
  spp: []     // { id, noSpp, tglSpp, apbdesId, uraian, jumlah, penerima, status }
};

let currentUser = null;
let dbRef = null;
let isFirebaseConnected = false;
let isSyncingToServer = false;

// Selection & Form Mode states
let selectedAPBId = null;
let apbMode = "view"; // view | add | edit

let selectedSPPId = null;
let sppMode = "view"; // view | add | edit

// ==================== FORMATTERS & LOADING ANIMATION ====================
function formatRupiah(angka) {
  const num = Number(angka) || 0;
  return "Rp " + num.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatAngka(angka) {
  const num = Number(angka) || 0;
  return num.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function uid(prefix) {
  return prefix + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
}

function showCloudToast(message) {
  const toast = document.getElementById("cloud-toast");
  const textEl = document.getElementById("cloud-toast-text");
  if (textEl) textEl.textContent = message || "Menyimpan & menyinkronkan data ke server...";
  if (toast) toast.classList.add("show");
}

function hideCloudToast() {
  const toast = document.getElementById("cloud-toast");
  if (toast) toast.classList.remove("show");
}

// ==================== INITIALIZATION ====================
window.addEventListener("DOMContentLoaded", () => {
  loadLocalState();
  populateMasterDropdowns();
  startClock();

  // Cek sesi login tersimpan agar tetap di halaman utama saat halaman di-reload
  restoreSavedSession();

  initFirebase();

  // Close top menus when clicking outside
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".menu-item")) {
      document.querySelectorAll(".menu-item.open").forEach((el) => el.classList.remove("open"));
    }
  });
});

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = { ...state, ...parsed };
      if (!state.users || state.users.length === 0) state.users = [...DEFAULT_USERS];
    }
  } catch (err) {
    console.warn("Gagal memuat local state:", err);
  }
}

function persistState(statusMsg = "Menyimpan & menyinkronkan data ke server...") {
  // 1. Simpan instan ke penyimpanan lokal browser
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

  // 2. Sinkronisasi ke Firebase dengan indikator animasi loading/saving
  if (dbRef) {
    isSyncingToServer = true;
    showCloudToast(statusMsg);
    updateCloudStatusUI(isFirebaseConnected, true);

    const slowNetTimer = setTimeout(() => {
      if (isSyncingToServer) {
        showCloudToast("Sinyal lambat / terputus • Menyimpan otomatis saat terhubung ke server...");
      }
    }, 2200);

    dbRef.set({
      profil: state.profil,
      users: state.users,
      apbdes: state.apbdes,
      spp: state.spp,
      updatedAt: new Date().toISOString()
    }).then(() => {
      clearTimeout(slowNetTimer);
      isSyncingToServer = false;
      isFirebaseConnected = true;
      updateCloudStatusUI(true, false);
      hideCloudToast();
    }).catch((e) => {
      clearTimeout(slowNetTimer);
      isSyncingToServer = false;
      console.warn("Sync Firebase tertunda (tersimpan lokal):", e);
      updateCloudStatusUI(false, false);
      setTimeout(hideCloudToast, 1500);
    });
  } else {
    showCloudToast("Menyimpan data ke penyimpanan lokal...");
    setTimeout(hideCloudToast, 650);
  }
}

function bindFirebaseYearNode(ta) {
  if (typeof firebase === "undefined" || !firebase.apps.length) return;
  const db = firebase.database();
  if (dbRef) dbRef.off();
  dbRef = db.ref("sikasan_data_" + ta);

  if (currentUser) {
    showCloudToast("Memuat data Tahun Anggaran " + ta + " dari server...");
  }

  dbRef.on("value", (snapshot) => {
    const val = snapshot.val();
    if (val) {
      if (val.profil) state.profil = val.profil;
      if (val.users && val.users.length) state.users = val.users;
      state.apbdes = val.apbdes || [];
      state.spp = val.spp || [];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      refreshAllViews();
    }
    if (!isSyncingToServer) hideCloudToast();
  }, (err) => {
    // Penanganan senyap tanpa popup alert saat awal membuka web
    console.warn("Info koneksi database:", err.message);
    if (!isSyncingToServer) hideCloudToast();
    updateCloudStatusUI(false, false);
  });
}

function initFirebase() {
  let cfg = DEFAULT_FIREBASE_CONFIG;
  try {
    const savedCfg = localStorage.getItem("SIKASAN_FB_CONFIG");
    if (savedCfg) cfg = JSON.parse(savedCfg);
  } catch (e) {}

  const cfgBox = document.getElementById("cloud-json-box");
  if (cfgBox) cfgBox.value = JSON.stringify(cfg, null, 2);

  try {
    if (typeof firebase === "undefined") {
      updateCloudStatusUI(false, false);
      return;
    }
    if (!firebase.apps.length) {
      firebase.initializeApp(cfg);
    }
    const db = firebase.database();

    db.ref(".info/connected").on("value", (snap) => {
      isFirebaseConnected = !!snap.val();
      updateCloudStatusUI(isFirebaseConnected, isSyncingToServer);
      if (isFirebaseConnected) {
        if (!isSyncingToServer) hideCloudToast();
      } else if (currentUser) {
        showCloudToast("Sinyal terputus • Mencoba menghubungkan kembali ke server...");
      }
    });

    bindFirebaseYearNode(state.tahun);
  } catch (err) {
    // Tidak memunculkan popup alert saat gagal inisialisasi awal
    console.warn("Firebase offline mode:", err);
    updateCloudStatusUI(false, false);
    hideCloudToast();
  }
}

function updateCloudStatusUI(online, syncing = false) {
  const pill = document.getElementById("firebase-status-pill");
  const foot = document.getElementById("footer-db");
  if (!pill || !foot) return;

  if (syncing) {
    pill.classList.remove("offline");
    pill.textContent = "⏳ Menyinkronkan ke Server...";
    foot.textContent = "Database: Menyinkronkan Data...";
  } else if (online) {
    pill.classList.remove("offline");
    pill.textContent = "✓ Terhubung • Firebase Cloud";
    foot.textContent = "Database: Firebase Cloud (Online)";
  } else {
    pill.classList.add("offline");
    pill.textContent = "⏳ Menghubungkan / Mode Lokal";
    foot.textContent = "Database: Lokal Browser (Menunggu Sinyal)";
  }
}

function saveCloudConfig() {
  try {
    const parsed = JSON.parse(document.getElementById("cloud-json-box").value);
    localStorage.setItem("SIKASAN_FB_CONFIG", JSON.stringify(parsed));
    alert("Konfigurasi Firebase berhasil disimpan. Halaman akan dimuat ulang untuk menghubungkan.");
    location.reload();
  } catch (e) {
    alert("Format JSON tidak valid! Periksa tanda kurung dan tanda petik.");
  }
}

// ==================== AUTHENTICATION & PERSISTENT SESSION ====================
function restoreSavedSession() {
  try {
    const rawSession = localStorage.getItem(SESSION_KEY);
    if (!rawSession) return;
    const saved = JSON.parse(rawSession);
    if (saved && saved.username && saved.ta) {
      const validUser = state.users.find(
        (u) => u.username.toLowerCase() === saved.username.toLowerCase()
      ) || saved;
      currentUser = validUser;
      state.tahun = saved.ta;
      applyAuthenticatedUI(validUser, saved.ta);
    }
  } catch (e) {
    localStorage.removeItem(SESSION_KEY);
  }
}

function applyAuthenticatedUI(userObj, ta) {
  document.getElementById("top-ta").textContent = ta;
  document.getElementById("wall-ta").textContent = ta;
  document.getElementById("footer-user").textContent = `Login : ${userObj.role} (${userObj.username}), Tahun ${ta}`;

  document.getElementById("login-screen").style.display = "none";
  document.getElementById("app-shell").style.display = "flex";
  refreshAllViews();
}

function handleLogin(e) {
  e.preventDefault();
  const ta = document.getElementById("login-ta").value;
  const userIn = document.getElementById("login-user").value.trim().toLowerCase();
  const passIn = document.getElementById("login-pass").value;

  const found = state.users.find(
    (u) => u.username.toLowerCase() === userIn && u.passHash === btoa(passIn)
  );

  if (!found) {
    document.getElementById("login-error").style.display = "block";
    document.getElementById("login-pass").value = "";
    alert("Peringatan: ID Pengguna atau Kata Sandi tidak sesuai! Silakan periksa kembali.");
    return;
  }

  document.getElementById("login-error").style.display = "none";
  currentUser = found;
  state.tahun = ta;

  // Simpan sesi agar tetap login ketika halaman di-reload
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    username: found.username,
    title: found.title,
    role: found.role,
    ta: ta
  }));

  applyAuthenticatedUI(found, ta);
  bindFirebaseYearNode(state.tahun);
}

function logoutApp() {
  if (!confirm("Keluar dan kunci aplikasi SIKASAN? Anda harus login kembali untuk masuk.")) {
    return;
  }
  localStorage.removeItem(SESSION_KEY);
  currentUser = null;
  closeAllWindows();
  hideCloudToast();
  document.getElementById("login-user").value = "";
  document.getElementById("login-pass").value = "";
  document.getElementById("app-shell").style.display = "none";
  document.getElementById("login-screen").style.display = "flex";
}

// ==================== MENU & WINDOW NAVIGATION ====================
function toggleMenu(btn) {
  const item = btn.parentElement;
  const wasOpen = item.classList.contains("open");
  document.querySelectorAll(".menu-item.open").forEach((el) => el.classList.remove("open"));
  if (!wasOpen) item.classList.add("open");
}

function openWindow(winId) {
  document.querySelectorAll(".menu-item.open").forEach((el) => el.classList.remove("open"));
  document.querySelectorAll(".siskeudes-window").forEach((w) => w.classList.remove("active"));
  const target = document.getElementById(winId);
  if (target) target.classList.add("active");
  refreshAllViews();
}

function closeAllWindows() {
  document.querySelectorAll(".siskeudes-window").forEach((w) => w.classList.remove("active"));
}

function openModal(modalId) {
  document.querySelectorAll(".menu-item.open").forEach((el) => el.classList.remove("open"));
  if (modalId === "modal-profil") {
    document.getElementById("prof-desa").value = state.profil.desa || "";
    document.getElementById("prof-kec").value = state.profil.kecamatan || "";
    document.getElementById("prof-kab").value = state.profil.kabupaten || "";
    document.getElementById("prof-kades").value = state.profil.kades || "";
    document.getElementById("prof-sekdes").value = state.profil.sekdes || "";
    document.getElementById("prof-kaur").value = state.profil.kaur || "";
  } else if (modalId === "modal-users") {
    renderUsersTable();
  }
  document.getElementById(modalId).classList.add("open");
}

function closeModal(modalId) {
  document.getElementById(modalId).classList.remove("open");
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

function startClock() {
  const update = () => {
    const now = new Date();
    const opts = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
    const tgl = now.toLocaleDateString("id-ID", opts);
    const jam = now.toTimeString().slice(0, 8);
    const el = document.getElementById("footer-clock");
    if (el) el.textContent = `${tgl} ${jam}`;
  };
  update();
  setInterval(update, 1000);
}

// ==================== MASTER DROPDOWNS ====================
function populateMasterDropdowns() {
  const filterBid = document.getElementById("filter-apbdes-bidang");
  const apbBid = document.getElementById("apb-bidang");
  if (typeof MASTER_BIDANG !== "undefined") {
    MASTER_BIDANG.forEach((b) => {
      filterBid.add(new Option(`${b.kode} - ${b.nama}`, b.kode));
      apbBid.add(new Option(`${b.kode} - ${b.nama}`, b.kode));
    });
  }

  const sdSelects = ["filter-apbdes-sd", "apb-sumber", "filter-spp-sd", "mon-filter-sd"];
  if (typeof MASTER_SUMBER_DANA !== "undefined") {
    sdSelects.forEach((id) => {
      const sel = document.getElementById(id);
      MASTER_SUMBER_DANA.forEach((sd) => {
        sel.add(new Option(`${sd.kode} - ${sd.nama}`, sd.kode));
      });
    });
  }

  const apbObj = document.getElementById("apb-objek");
  if (typeof MASTER_OBJEK_BELANJA !== "undefined") {
    MASTER_OBJEK_BELANJA.forEach((o) => {
      apbObj.add(new Option(`${o.kode} - ${o.nama}`, o.kode));
    });
  }

  onChangeAPBBidang();
}

function onChangeAPBBidang() {
  const bid = document.getElementById("apb-bidang").value || "01";
  const kegSel = document.getElementById("apb-kegiatan");
  kegSel.innerHTML = "";
  if (typeof MASTER_KEGIATAN !== "undefined") {
    MASTER_KEGIATAN.filter((k) => k.bidang === bid).forEach((k) => {
      kegSel.add(new Option(`${k.kode} - ${k.nama}`, k.kode));
    });
  }
}

// ==================== CORE INTEGRATION CALCULATIONS ====================
function getUsedAmountForAPBDes(apbdesId, excludeSppId = null) {
  return state.spp
    .filter((s) => s.apbdesId === apbdesId && s.id !== excludeSppId)
    .reduce((sum, s) => sum + (Number(s.jumlah) || 0), 0);
}

function getSPPCountForAPBDes(apbdesId) {
  return state.spp.filter((s) => s.apbdesId === apbdesId).length;
}

function refreshAllViews() {
  renderAPBDesTable();
  populateSPPAPBDesSelector();
  renderSPPTable();
  renderMonitoringTable();
  renderBKUTable();
}

// ==================== MODULE 1: INPUT APBDES ====================
function setAPBFormEnabled(enabled) {
  ["apb-bidang", "apb-kegiatan", "apb-objek", "apb-sumber"].forEach((id) => {
    document.getElementById(id).disabled = !enabled;
  });
  ["apb-uraian", "apb-pagu"].forEach((id) => {
    document.getElementById(id).readOnly = !enabled;
  });

  document.getElementById("btn-apb-tambah").disabled = enabled;
  document.getElementById("btn-apb-ubah").disabled = enabled || !selectedAPBId;
  document.getElementById("btn-apb-hapus").disabled = enabled || !selectedAPBId;
  document.getElementById("btn-apb-simpan").disabled = !enabled;
  document.getElementById("btn-apb-batal").disabled = !enabled;
}

function startAddAPBDes() {
  apbMode = "add";
  selectedAPBId = null;
  document.getElementById("apb-bidang").value = "01";
  onChangeAPBBidang();
  document.getElementById("apb-uraian").value = "";
  document.getElementById("apb-pagu").value = "";
  setAPBFormEnabled(true);
  document.getElementById("apb-kegiatan").focus();
}

function startEditAPBDes() {
  if (!selectedAPBId) return;
  apbMode = "edit";
  setAPBFormEnabled(true);
}

function cancelAPBDes() {
  apbMode = "view";
  setAPBFormEnabled(false);
  if (selectedAPBId) selectAPBDesRow(selectedAPBId);
}

function saveAPBDes() {
  const bidang = document.getElementById("apb-bidang").value;
  const kodeKeg = document.getElementById("apb-kegiatan").value;
  const kodeRek = document.getElementById("apb-objek").value;
  const sumberDana = document.getElementById("apb-sumber").value;
  const uraian = document.getElementById("apb-uraian").value.trim();
  const pagu = Number(document.getElementById("apb-pagu").value) || 0;

  if (!kodeKeg || !kodeRek || !sumberDana || pagu <= 0) {
    alert("Lengkapi Kegiatan, Objek Belanja, Sumber Dana, dan Jumlah Pagu (> 0)!");
    return;
  }

  const kegObj = (typeof MASTER_KEGIATAN !== "undefined") ? MASTER_KEGIATAN.find((k) => k.kode === kodeKeg) : null;
  const rekObj = (typeof MASTER_OBJEK_BELANJA !== "undefined") ? MASTER_OBJEK_BELANJA.find((o) => o.kode === kodeRek) : null;

  if (apbMode === "add") {
    const newItem = {
      id: uid("APB"),
      bidang,
      kodeKeg,
      namaKeg: kegObj ? kegObj.nama : kodeKeg,
      kodeRek,
      namaRek: rekObj ? rekObj.nama : kodeRek,
      sumberDana,
      uraian: uraian || (rekObj ? rekObj.nama : ""),
      pagu
    };
    state.apbdes.push(newItem);
    selectedAPBId = newItem.id;
  } else if (apbMode === "edit" && selectedAPBId) {
    const idx = state.apbdes.findIndex((a) => a.id === selectedAPBId);
    if (idx >= 0) {
      const used = getUsedAmountForAPBDes(selectedAPBId);
      if (pagu < used) {
        alert(`Pagu baru (${formatRupiah(pagu)}) tidak boleh lebih kecil dari total SPP yang sudah digunakan (${formatRupiah(used)})!`);
        return;
      }
      state.apbdes[idx] = {
        ...state.apbdes[idx],
        bidang,
        kodeKeg,
        namaKeg: kegObj ? kegObj.nama : kodeKeg,
        kodeRek,
        namaRek: rekObj ? rekObj.nama : kodeRek,
        sumberDana,
        uraian: uraian || (rekObj ? rekObj.nama : ""),
        pagu
      };
    }
  }

  apbMode = "view";
  setAPBFormEnabled(false);
  persistState("Menyimpan Pagu APBDes ke server...");
  refreshAllViews();
}

function deleteAPBDes() {
  if (!selectedAPBId) return;
  const usedCount = getSPPCountForAPBDes(selectedAPBId);
  if (usedCount > 0) {
    alert(`Item anggaran ini sudah digunakan pada ${usedCount} SPP! Hapus SPP terkait terlebih dahulu sebelum menghapus item APBDes.`);
    return;
  }
  if (!confirm("Hapus item rincian APBDes terpilih?")) return;
  state.apbdes = state.apbdes.filter((a) => a.id !== selectedAPBId);
  selectedAPBId = null;
  setAPBFormEnabled(false);
  persistState("Menghapus rincian APBDes & memperbarui server...");
  refreshAllViews();
}

function selectAPBDesRow(id) {
  if (apbMode !== "view") return;
  selectedAPBId = id;
  const item = state.apbdes.find((a) => a.id === id);
  if (!item) return;

  document.getElementById("apb-bidang").value = item.bidang;
  onChangeAPBBidang();
  document.getElementById("apb-kegiatan").value = item.kodeKeg;
  document.getElementById("apb-objek").value = item.kodeRek;
  document.getElementById("apb-sumber").value = item.sumberDana;
  document.getElementById("apb-uraian").value = item.uraian;
  document.getElementById("apb-pagu").value = item.pagu;

  setAPBFormEnabled(false);
  renderAPBDesTable();
}

function renderAPBDesTable() {
  const fBid = document.getElementById("filter-apbdes-bidang").value;
  const fSd = document.getElementById("filter-apbdes-sd").value;
  const q = document.getElementById("search-apbdes").value.toLowerCase().trim();

  const filtered = state.apbdes.filter((item) => {
    if (fBid && item.bidang !== fBid) return false;
    if (fSd && item.sumberDana !== fSd) return false;
    if (q) {
      const hay = `${item.kodeKeg} ${item.namaKeg} ${item.kodeRek} ${item.namaRek} ${item.uraian} ${item.sumberDana}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => a.kodeKeg.localeCompare(b.kodeKeg) || a.kodeRek.localeCompare(b.kodeRek));

  const tbody = document.getElementById("tbody-apbdes");
  tbody.innerHTML = "";

  let totalPagu = 0;

  filtered.forEach((item) => {
    const used = getUsedAmountForAPBDes(item.id);
    const sisa = item.pagu - used;
    totalPagu += item.pagu;

    const tr = document.createElement("tr");
    if (item.id === selectedAPBId) tr.classList.add("selected");
    tr.onclick = () => selectAPBDesRow(item.id);

    tr.innerHTML = `
      <td><strong>${item.kodeKeg}</strong></td>
      <td>${item.namaKeg}</td>
      <td><code>${item.kodeRek}</code></td>
      <td>
        <div><strong>${item.namaRek}</strong></div>
        <div style="color:#546357; font-size:10.5px;">${item.uraian}</div>
      </td>
      <td class="center"><span class="sd-badge sd-${item.sumberDana}">${item.sumberDana}</span></td>
      <td class="num">${formatAngka(item.pagu)}</td>
      <td class="num" style="color:#d84315;">${formatAngka(used)}</td>
      <td class="num" style="font-weight:700; color:${sisa > 0 ? "#1b5e20" : "#b71c1c"};">${formatAngka(sisa)}</td>
    `;
    tbody.appendChild(tr);
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="center" style="padding:18px; color:#666;">Belum ada data anggaran APBDes. Klik tombol <b>➕ Tambah</b> di bawah untuk menginput Bidang, Kegiatan, Objek Belanja & Sumber Dana.</td></tr>`;
  }

  document.getElementById("apbdes-counter").textContent = `${filtered.length} Item • ${formatRupiah(totalPagu)}`;

  const allPagu = state.apbdes.reduce((s, x) => s + x.pagu, 0);
  const allUsed = state.spp.reduce((s, x) => s + x.jumlah, 0);
  const allSisa = allPagu - allUsed;
  const pct = allPagu > 0 ? ((allUsed / allPagu) * 100).toFixed(1) : "0.0";

  document.getElementById("apbdes-kpi-row").innerHTML = `
    <div class="kpi-card"><small>TOTAL PAGU BELANJA APBDes</small><strong>${formatRupiah(allPagu)}</strong></div>
    <div class="kpi-card" style="border-top-color:#ef6c00;"><small>TERPAKAI DI SPP</small><strong style="color:#e65100;">${formatRupiah(allUsed)}</strong></div>
    <div class="kpi-card" style="border-top-color:#1565c0;"><small>SISA ANGGARAN BELUM CAIR</small><strong style="color:#1565c0;">${formatRupiah(allSisa)}</strong></div>
    <div class="kpi-card" style="border-top-color:#5b1525;"><small>PERSENTASE SERAPAN</small><strong style="color:#5b1525;">${pct}% (${state.spp.length} SPP)</strong></div>
  `;
}

// ==================== MODULE 2: SPP INTEGRATED WITH APBDES ====================
function populateSPPAPBDesSelector() {
  const sel = document.getElementById("spp-apbdes-id");
  const prevVal = sel.value;
  sel.innerHTML = `<option value="">-- Pilih Kegiatan + Objek Belanja + Sumber Dana dari APBDes --</option>`;

  const sorted = [...state.apbdes].sort((a, b) => a.kodeKeg.localeCompare(b.kodeKeg) || a.kodeRek.localeCompare(b.kodeRek));
  sorted.forEach((item) => {
    const used = getUsedAmountForAPBDes(item.id, sppMode === "edit" ? selectedSPPId : null);
    const sisa = item.pagu - used;
    const label = `[${item.sumberDana}] ${item.kodeKeg} ${item.namaKeg} | ${item.kodeRek} - ${item.uraian} (Sisa: ${formatRupiah(sisa)})`;
    sel.add(new Option(label, item.id));
  });

  if (prevVal) sel.value = prevVal;
}

function updateSPPBudgetPreview() {
  const apbId = document.getElementById("spp-apbdes-id").value;
  const jumlah = Number(document.getElementById("spp-jumlah").value) || 0;
  const card = document.getElementById("spp-budget-card");

  const item = state.apbdes.find((a) => a.id === apbId);
  if (!item) {
    card.classList.remove("over-budget");
    document.getElementById("bm-pagu").textContent = "Rp 0,00";
    document.getElementById("bm-used").textContent = "Rp 0,00";
    document.getElementById("bm-avail").textContent = "Rp 0,00";
    document.getElementById("bm-after").textContent = "Rp 0,00";
    return;
  }

  const excludeId = sppMode === "edit" ? selectedSPPId : null;
  const usedOther = getUsedAmountForAPBDes(apbId, excludeId);
  const avail = item.pagu - usedOther;
  const after = avail - jumlah;

  document.getElementById("bm-pagu").textContent = formatRupiah(item.pagu);
  document.getElementById("bm-used").textContent = formatRupiah(usedOther);
  document.getElementById("bm-avail").textContent = formatRupiah(avail);

  const afterEl = document.getElementById("bm-after");
  afterEl.textContent = formatRupiah(after);

  if (after < 0) {
    card.classList.add("over-budget");
    afterEl.classList.add("danger");
  } else {
    card.classList.remove("over-budget");
    afterEl.classList.remove("danger");
  }

  if (sppMode === "add" && !document.getElementById("spp-uraian").value.trim()) {
    document.getElementById("spp-uraian").value = `${item.kodeKeg} ${item.namaKeg} - ${item.uraian}`;
  }
}

function setSPPFormEnabled(enabled) {
  ["spp-status", "spp-apbdes-id"].forEach((id) => {
    document.getElementById(id).disabled = !enabled;
  });
  ["spp-no", "spp-tgl", "spp-uraian", "spp-jumlah", "spp-penerima"].forEach((id) => {
    document.getElementById(id).readOnly = !enabled;
  });

  document.getElementById("btn-spp-tambah").disabled = enabled;
  document.getElementById("btn-spp-ubah").disabled = enabled || !selectedSPPId;
  document.getElementById("btn-spp-hapus").disabled = enabled || !selectedSPPId;
  document.getElementById("btn-spp-simpan").disabled = !enabled;
  document.getElementById("btn-spp-batal").disabled = !enabled;
  document.getElementById("btn-spp-cetak").disabled = enabled || !selectedSPPId;
}

function startAddSPP() {
  if (state.apbdes.length === 0) {
    alert("Data APBDes masih kosong! Silakan input anggaran pada menu Input Data -> Input APBDes terlebih dahulu.");
    return;
  }
  sppMode = "add";
  selectedSPPId = null;
  populateSPPAPBDesSelector();

  const nextNum = String(state.spp.length + 1).padStart(3, "0");
  document.getElementById("spp-no").value = `${nextNum}/SPP/${state.tahun}`;
  document.getElementById("spp-tgl").value = new Date().toISOString().slice(0, 10);
  document.getElementById("spp-status").value = "ACC - Belum dibayar";
  document.getElementById("spp-apbdes-id").value = "";
  document.getElementById("spp-uraian").value = "";
  document.getElementById("spp-jumlah").value = "";
  document.getElementById("spp-penerima").value = "";

  setSPPFormEnabled(true);
  updateSPPBudgetPreview();
  document.getElementById("spp-apbdes-id").focus();
}

function startEditSPP() {
  if (!selectedSPPId) return;
  sppMode = "edit";
  populateSPPAPBDesSelector();
  const s = state.spp.find((x) => x.id === selectedSPPId);
  if (s) document.getElementById("spp-apbdes-id").value = s.apbdesId;
  setSPPFormEnabled(true);
  updateSPPBudgetPreview();
}

function cancelSPP() {
  sppMode = "view";
  setSPPFormEnabled(false);
  if (selectedSPPId) selectSPPRow(selectedSPPId);
}

function saveSPP() {
  const noSpp = document.getElementById("spp-no").value.trim();
  const tglSpp = document.getElementById("spp-tgl").value;
  const status = document.getElementById("spp-status").value;
  const apbdesId = document.getElementById("spp-apbdes-id").value;
  const uraian = document.getElementById("spp-uraian").value.trim();
  const jumlah = Number(document.getElementById("spp-jumlah").value) || 0;
  const penerima = document.getElementById("spp-penerima").value.trim();

  if (!noSpp || !tglSpp || !apbdesId || jumlah <= 0) {
    alert("Lengkapi Nomor SPP, Tanggal, Item Anggaran APBDes, dan Jumlah SPP (> 0)!");
    return;
  }

  const apbItem = state.apbdes.find((a) => a.id === apbdesId);
  if (!apbItem) {
    alert("Item Anggaran APBDes tidak ditemukan!");
    return;
  }

  const excludeId = sppMode === "edit" ? selectedSPPId : null;
  const usedOther = getUsedAmountForAPBDes(apbdesId, excludeId);
  const sisaTersedia = apbItem.pagu - usedOther;

  // POPUP KOTAK PERINGATAN SAAT ANGGARAN TIDAK CUKUP
  if (jumlah > sisaTersedia) {
    alert(
      `PENOLAKAN OTOMATIS SIKASAN:\n\nJumlah SPP (${formatRupiah(jumlah)}) melebihi Sisa Pagu Anggaran APBDes (${formatRupiah(sisaTersedia)}) pada:\n` +
      `• Kegiatan: ${apbItem.kodeKeg} ${apbItem.namaKeg}\n` +
      `• Rekening: ${apbItem.kodeRek} (${apbItem.sumberDana})\n\n` +
      `Silakan sesuaikan nominal SPP agar tidak melebihi sisa pagu.`
    );
    return;
  }

  if (sppMode === "add") {
    const newSPP = {
      id: uid("SPP"),
      noSpp,
      tglSpp,
      apbdesId,
      uraian: uraian || `${apbItem.kodeKeg} ${apbItem.namaKeg}`,
      jumlah,
      penerima: penerima || "Pelaksana Kegiatan Desa Air Nyatoh",
      status
    };
    state.spp.push(newSPP);
    selectedSPPId = newSPP.id;
  } else if (sppMode === "edit" && selectedSPPId) {
    const idx = state.spp.findIndex((s) => s.id === selectedSPPId);
    if (idx >= 0) {
      state.spp[idx] = {
        ...state.spp[idx],
        noSpp,
        tglSpp,
        apbdesId,
        uraian,
        jumlah,
        penerima,
        status
      };
    }
  }

  sppMode = "view";
  setSPPFormEnabled(false);
  persistState("Menyimpan data SPP & memperbarui sisa pagu ke server...");
  refreshAllViews();
  selectSPPRow(selectedSPPId);
}

function deleteSPP() {
  if (!selectedSPPId) return;
  if (!confirm("Hapus SPP ini? Sisa pagu APBDes akan otomatis dikembalikan.")) return;
  state.spp = state.spp.filter((s) => s.id !== selectedSPPId);
  selectedSPPId = null;
  setSPPFormEnabled(false);
  persistState("Menghapus SPP & mengembalikan sisa pagu ke server...");
  refreshAllViews();
}

function selectSPPRow(id) {
  if (sppMode !== "view") return;
  selectedSPPId = id;
  const s = state.spp.find((x) => x.id === id);
  if (!s) return;

  populateSPPAPBDesSelector();
  document.getElementById("spp-no").value = s.noSpp;
  document.getElementById("spp-tgl").value = s.tglSpp;
  document.getElementById("spp-status").value = s.status;
  document.getElementById("spp-apbdes-id").value = s.apbdesId;
  document.getElementById("spp-uraian").value = s.uraian;
  document.getElementById("spp-jumlah").value = s.jumlah;
  document.getElementById("spp-penerima").value = s.penerima || "";

  setSPPFormEnabled(false);
  updateSPPBudgetPreview();
  renderSPPTable();
}

function renderSPPTable() {
  const q = document.getElementById("search-spp").value.toLowerCase().trim();
  const fSd = document.getElementById("filter-spp-sd").value;

  const filtered = state.spp.filter((s) => {
    const apb = state.apbdes.find((a) => a.id === s.apbdesId);
    const sd = apb ? apb.sumberDana : "";
    if (fSd && sd !== fSd) return false;
    if (q) {
      const hay = `${s.noSpp} ${s.tglSpp} ${s.uraian} ${sd} ${apb ? apb.kodeKeg + " " + apb.namaKeg + " " + apb.kodeRek : ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("tbody-spp");
  tbody.innerHTML = "";

  let totalSPP = 0;
  filtered.forEach((s) => {
    totalSPP += s.jumlah;
    const apb = state.apbdes.find((a) => a.id === s.apbdesId);
    const sd = apb ? apb.sumberDana : "-";
    const sisaRek = apb ? apb.pagu - getUsedAmountForAPBDes(apb.id) : 0;

    const tr = document.createElement("tr");
    if (s.id === selectedSPPId) tr.classList.add("selected");
    tr.onclick = () => selectSPPRow(s.id);

    tr.innerHTML = `
      <td>${s.tglSpp}</td>
      <td><strong>${s.noSpp}</strong></td>
      <td>
        <div><strong>${apb ? apb.kodeKeg + " " + apb.namaKeg : "Item APBDes"}</strong></div>
        <div style="font-size:10.5px; color:#546357;">${apb ? apb.kodeRek + " • " : ""}${s.uraian}</div>
      </td>
      <td class="center"><span class="sd-badge sd-${sd}">${sd}</span></td>
      <td class="num" style="font-weight:700;">${formatAngka(s.jumlah)}</td>
      <td class="num" style="color:${sisaRek > 0 ? "#1b5e20" : "#1565c0"};">${formatAngka(sisaRek)}</td>
      <td class="center"><span style="font-size:10.5px; font-weight:700; color:#2e7d32;">${s.status}</span></td>
    `;
    tbody.appendChild(tr);
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="center" style="padding:18px; color:#666;">Belum ada SPP tercatat. Klik <b>➕ Tambah</b> untuk membuat SPP yang terhubung dengan pagu APBDes.</td></tr>`;
  }

  document.getElementById("spp-counter").textContent = `${filtered.length} SPP • ${formatRupiah(totalSPP)}`;
}

// ==================== MODULE 3: MONITORING & BKU ====================
function renderMonitoringTable() {
  const fSd = document.getElementById("mon-filter-sd").value;
  const q = document.getElementById("mon-search").value.toLowerCase().trim();

  const filtered = state.apbdes.filter((item) => {
    if (fSd && item.sumberDana !== fSd) return false;
    if (q) {
      const hay = `${item.kodeKeg} ${item.namaKeg} ${item.kodeRek} ${item.namaRek} ${item.uraian}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => a.kodeKeg.localeCompare(b.kodeKeg) || a.kodeRek.localeCompare(b.kodeRek));

  const tbody = document.getElementById("tbody-monitoring");
  tbody.innerHTML = "";

  let sumPagu = 0;
  let sumUsed = 0;

  filtered.forEach((item) => {
    const used = getUsedAmountForAPBDes(item.id);
    const cnt = getSPPCountForAPBDes(item.id);
    const sisa = item.pagu - used;
    const pct = item.pagu > 0 ? Math.min(100, (used / item.pagu) * 100) : 0;

    sumPagu += item.pagu;
    sumUsed += used;

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${item.kodeKeg}</strong><br/><code>${item.kodeRek}</code></td>
      <td>
        <div><strong>${item.namaKeg}</strong></div>
        <div style="font-size:10.5px; color:#546357;">${item.namaRek} — ${item.uraian}</div>
      </td>
      <td class="center"><span class="sd-badge sd-${item.sumberDana}">${item.sumberDana}</span></td>
      <td class="num">${formatAngka(item.pagu)}</td>
      <td class="center"><strong>${cnt}</strong></td>
      <td class="num" style="color:#e65100; font-weight:700;">${formatAngka(used)}</td>
      <td class="num" style="color:${sisa > 0 ? "#1b5e20" : "#1565c0"}; font-weight:700;">${formatAngka(sisa)}</td>
      <td>
        <div class="prog-wrap">
          <div class="prog-fill ${pct >= 100 ? "full" : pct > 80 ? "warn" : ""}" style="width:${pct}%;"></div>
          <div class="prog-text">${pct.toFixed(1)}%</div>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="center" style="padding:18px; color:#666;">Belum ada data anggaran untuk ditampilkan.</td></tr>`;
  }

  const sumSisa = sumPagu - sumUsed;
  const totalPct = sumPagu > 0 ? ((sumUsed / sumPagu) * 100).toFixed(1) : "0.0";
  document.getElementById("mon-kpi-row").innerHTML = `
    <div class="kpi-card"><small>PAGU FILTER TERPILIH</small><strong>${formatRupiah(sumPagu)}</strong></div>
    <div class="kpi-card" style="border-top-color:#ef6c00;"><small>ANGGARAN DIGUNAKAN</small><strong style="color:#e65100;">${formatRupiah(sumUsed)}</strong></div>
    <div class="kpi-card" style="border-top-color:#1565c0;"><small>SISA PAGU TERSEDIA</small><strong style="color:#1565c0;">${formatRupiah(sumSisa)}</strong></div>
    <div class="kpi-card" style="border-top-color:#5b1525;"><small>SERAPAN ANGGARAN</small><strong style="color:#5b1525;">${totalPct}%</strong></div>
  `;
}

function renderBKUTable() {
  const tbody = document.getElementById("tbody-bku");
  tbody.innerHTML = "";
  let kumulatif = 0;

  const sorted = [...state.spp].sort((a, b) => a.tglSpp.localeCompare(b.tglSpp));
  sorted.forEach((s) => {
    kumulatif += s.jumlah;
    const apb = state.apbdes.find((a) => a.id === s.apbdesId);
    const sd = apb ? apb.sumberDana : "-";
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${s.tglSpp}</td>
      <td><strong>${s.noSpp}</strong></td>
      <td>${s.uraian}</td>
      <td class="center"><span class="sd-badge sd-${sd}">${sd}</span></td>
      <td class="num" style="color:#c62828; font-weight:700;">${formatAngka(s.jumlah)}</td>
      <td class="num" style="font-weight:700;">${formatAngka(kumulatif)}</td>
    `;
    tbody.appendChild(tr);
  });

  if (sorted.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="center" style="padding:18px; color:#666;">Belum ada transaksi pencairan SPP di Buku Kas Umum.</td></tr>`;
  }
}

// ==================== PROFIL & USER ACCOUNT MANAGEMENT ====================
function saveProfil() {
  state.profil = {
    desa: document.getElementById("prof-desa").value.trim(),
    kecamatan: document.getElementById("prof-kec").value.trim(),
    kabupaten: document.getElementById("prof-kab").value.trim(),
    kades: document.getElementById("prof-kades").value.trim(),
    sekdes: document.getElementById("prof-sekdes").value.trim(),
    kaur: document.getElementById("prof-kaur").value.trim()
  };
  persistState("Menyimpan profil desa ke server...");
  closeModal("modal-profil");
  alert("Profil Desa & Pejabat Penandatangan berhasil disimpan.");
}

function renderUsersTable() {
  const tbody = document.getElementById("tbody-users");
  tbody.innerHTML = "";
  state.users.forEach((u, i) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${u.username}</strong></td>
      <td>${u.title}</td>
      <td>${u.role}</td>
      <td class="center">
        ${i > 0 ? `<button class="btn-sis danger" style="padding:2px 7px; min-width:auto;" onclick="deleteUserAccount('${u.username}')">Hapus</button>` : `<small style="color:#1b5e20; font-weight:700;">Akun Utama</small>`}
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function saveUserAccount() {
  const username = document.getElementById("usr-name").value.trim().toLowerCase();
  const title = document.getElementById("usr-title").value.trim();
  const role = document.getElementById("usr-role").value;
  const pass = document.getElementById("usr-pass").value;

  if (!username || !pass) {
    alert("Isi Username dan Kata Sandi Baru!");
    return;
  }

  const idx = state.users.findIndex((u) => u.username.toLowerCase() === username);
  if (idx >= 0) {
    state.users[idx].title = title || state.users[idx].title;
    state.users[idx].role = role;
    state.users[idx].passHash = btoa(pass);
  } else {
    state.users.push({
      username,
      title: title || role,
      role,
      passHash: btoa(pass)
    });
  }

  document.getElementById("usr-name").value = "";
  document.getElementById("usr-title").value = "";
  document.getElementById("usr-pass").value = "";
  persistState("Menyimpan akun pengguna ke server...");
  renderUsersTable();
  alert(`Akun "${username}" berhasil disimpan!`);
}

function deleteUserAccount(username) {
  if (!confirm(`Hapus akun "${username}"?`)) return;
  state.users = state.users.filter((u) => u.username !== username);
  persistState("Memperbarui daftar akun ke server...");
  renderUsersTable();
}

// ==================== EXPORT, BACKUP & PRINT ====================
function exportAllJSON() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `SIKASAN_AirNyatoh_TA${state.tahun}_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

function importAllJSON(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (parsed.apbdes && parsed.spp) {
        state = { ...state, ...parsed };
        persistState("Memulihkan data backup ke server...");
        refreshAllViews();
        alert("Data backup SIKASAN berhasil dipulihkan!");
      } else {
        alert("File JSON tidak sesuai struktur SIKASAN.");
      }
    } catch (err) {
      alert("Gagal membaca file JSON.");
    }
  };
  reader.readAsText(file);
}

function exportExcelLengkap() {
  const wb = XLSX.utils.book_new();

  const rowsAPB = state.apbdes.map((a) => {
    const used = getUsedAmountForAPBDes(a.id);
    return {
      Bidang: a.bidang,
      Kode_Kegiatan: a.kodeKeg,
      Nama_Kegiatan: a.namaKeg,
      Kode_Rekening: a.kodeRek,
      Objek_Belanja: a.namaRek,
      Uraian: a.uraian,
      Sumber_Dana: a.sumberDana,
      Pagu_APBDes: a.pagu,
      Terpakai_SPP: used,
      Sisa_Anggaran: a.pagu - used
    };
  });

  const rowsSPP = state.spp.map((s) => {
    const a = state.apbdes.find((x) => x.id === s.apbdesId);
    return {
      Tanggal_SPP: s.tglSpp,
      Nomor_SPP: s.noSpp,
      Kode_Kegiatan: a ? a.kodeKeg : "",
      Nama_Kegiatan: a ? a.namaKeg : "",
      Kode_Rekening: a ? a.kodeRek : "",
      Sumber_Dana: a ? a.sumberDana : "",
      Uraian: s.uraian,
      Jumlah_SPP: s.jumlah,
      Penerima: s.penerima,
      Status: s.status
    };
  });

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rowsAPB), "APBDes_dan_Sisa_Pagu");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rowsSPP), "Register_SPP");
  XLSX.writeFile(wb, `SIKASAN_Laporan_AirNyatoh_${state.tahun}.xlsx`);
}

function printSingleSPP() {
  if (!selectedSPPId) return;
  const s = state.spp.find((x) => x.id === selectedSPPId);
  const a = state.apbdes.find((x) => x.id === s.apbdesId);
  const used = a ? getUsedAmountForAPBDes(a.id) : s.jumlah;
  const sisa = a ? a.pagu - used : 0;

  const pa = document.getElementById("print-area");
  pa.style.display = "block";
  pa.innerHTML = `
    <div style="font-family:Arial,sans-serif; color:#000;">
      <h3 style="text-align:center; margin:0;">PEMERINTAH KABUPATEN ${state.profil.kabupaten}<br/>KECAMATAN ${state.profil.kecamatan}<br/>PEMERINTAH DESA ${state.profil.desa}</h3>
      <hr style="border:1.5px solid #000; margin:8px 0 14px;"/>
      <h4 style="text-align:center; margin:0 0 14px; text-decoration:underline;">SURAT PERMINTAAN PEMBAYARAN (SPP)</h4>
      <table style="width:100%; font-size:12px; margin-bottom:12px;">
        <tr><td style="width:180px;">Nomor SPP</td><td>: <b>${s.noSpp}</b></td></tr>
        <tr><td>Tanggal SPP</td><td>: ${s.tglSpp}</td></tr>
        <tr><td>Tahun Anggaran</td><td>: ${state.tahun}</td></tr>
        <tr><td>Kegiatan</td><td>: ${a ? a.kodeKeg + " - " + a.namaKeg : "-"}</td></tr>
        <tr><td>Kode Rekening / Objek</td><td>: ${a ? a.kodeRek + " - " + a.namaRek : "-"}</td></tr>
        <tr><td>Sumber Dana</td><td>: <b>${a ? a.sumberDana : "-"}</b></td></tr>
      </table>
      <table border="1" cellspacing="0" cellpadding="6" style="width:100%; border-collapse:collapse; font-size:12px;">
        <tr style="background:#eee;">
          <th>Uraian Keperluan</th>
          <th style="width:140px;">Pagu APBDes</th>
          <th style="width:140px;">Jumlah SPP Ini</th>
          <th style="width:140px;">Sisa Pagu Akhir</th>
        </tr>
        <tr>
          <td>${s.uraian}</td>
          <td style="text-align:right;">${formatRupiah(a ? a.pagu : 0)}</td>
          <td style="text-align:right;"><b>${formatRupiah(s.jumlah)}</b></td>
          <td style="text-align:right;">${formatRupiah(sisa)}</td>
        </tr>
      </table>
      <div style="display:flex; justify-content:space-between; margin-top:40px; font-size:12px; text-align:center;">
        <div>Menyetujui,<br/>Kepala Desa ${state.profil.desa}<br/><br/><br/><br/><b><u>${state.profil.kades}</u></b></div>
        <div>Telah Diverifikasi,<br/>Sekretaris Desa<br/><br/><br/><br/><b><u>${state.profil.sekdes}</u></b></div>
        <div>Air Nyatoh, ${s.tglSpp}<br/>Kaur Keuangan / Bendahara<br/><br/><br/><br/><b><u>${state.profil.kaur}</u></b></div>
      </div>
    </div>
  `;
  window.print();
  pa.style.display = "none";
}

function printLaporanAPBDes() {
  let rowsHtml = "";
  let tPagu = 0, tUsed = 0;
  state.apbdes.forEach((a) => {
    const used = getUsedAmountForAPBDes(a.id);
    const sisa = a.pagu - used;
    tPagu += a.pagu;
    tUsed += used;
    rowsHtml += `
      <tr>
        <td>${a.kodeKeg}</td>
        <td>${a.namaKeg}<br/><small>${a.kodeRek} - ${a.uraian}</small></td>
        <td style="text-align:center;">${a.sumberDana}</td>
        <td style="text-align:right;">${formatAngka(a.pagu)}</td>
        <td style="text-align:right;">${formatAngka(used)}</td>
        <td style="text-align:right;">${formatAngka(sisa)}</td>
      </tr>
    `;
  });

  const pa = document.getElementById("print-area");
  pa.style.display = "block";
  pa.innerHTML = `
    <div style="font-family:Arial,sans-serif; color:#000;">
      <h3 style="text-align:center; margin:0;">LAPORAN REALISASI ANGGARAN & SISA PAGU APBDes<br/>PEMERINTAH DESA ${state.profil.desa} TAHUN ANGGARAN ${state.tahun}</h3>
      <hr style="border:1.5px solid #000; margin:8px 0 12px;"/>
      <table border="1" cellspacing="0" cellpadding="5" style="width:100%; border-collapse:collapse; font-size:11px;">
        <tr style="background:#eee;">
          <th>Kode</th>
          <th>Kegiatan & Objek Belanja</th>
          <th>Sumber</th>
          <th>Pagu APBDes</th>
          <th>Digunakan (SPP)</th>
          <th>Sisa Anggaran</th>
        </tr>
        ${rowsHtml}
        <tr style="background:#f5f5f5; font-weight:bold;">
          <td colspan="3" style="text-align:right;">TOTAL KESELURUHAN</td>
          <td style="text-align:right;">${formatAngka(tPagu)}</td>
          <td style="text-align:right;">${formatAngka(tUsed)}</td>
          <td style="text-align:right;">${formatAngka(tPagu - tUsed)}</td>
        </tr>
      </table>
    </div>
  `;
  window.print();
  pa.style.display = "none";
}
