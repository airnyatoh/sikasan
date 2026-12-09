/**
 * GOOGLE APPS SCRIPT - JEMBATAN PENYIMPANAN BERKAS GOOGLE DRIVE
 * Aplikasi: SILADES - Pemerintah Desa Air Nyatoh
 * Cara Pasang:
 * 1. Buka https://script.google.com -> Proyek Baru -> Beri nama "SILADES_Drive_Bridge"
 * 2. Hapus kode default, tempel seluruh kode ini, lalu Simpan (Ctrl+S)
 * 3. Klik "Terapkan" (Deploy) -> "Deployment Baru" -> Pilih jenis "Aplikasi Web" (Web App)
 * 4. Jalankan sebagai: "Saya" (Me), Yang memiliki akses: "Siapa saja" (Anyone)
 * 5. Salin URL Web App yang muncul, lalu tempel ke menu File -> Pengaturan Cloud di aplikasi SILADES.
 */

const ROOT_FOLDER_NAME = "ARSIP_KEUANGAN_DESA_AIR_NYATOH";

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const action = data.action || "upload";
    
    if (action === "ping") {
      return jsonResponse({ status: "ok", message: "Koneksi Google Drive Desa Air Nyatoh Aktif!" });
    }

    if (action === "upload") {
      const tahun = String(data.tahun || new Date().getFullYear());
      const jenisDokumen = sanitizeName(data.jenis || "DOKUMEN_UMUM");
      const sumberDana = sanitizeName(data.sumberDana || "UMUM");
      const fileName = data.fileName || ("Berkas_" + Date.now());
      const mimeType = data.mimeType || "application/pdf";
      const base64Data = data.base64;

      if (!base64Data) {
        return jsonResponse({ status: "error", message: "Data file kosong." });
      }

      // Buat struktur folder otomatis: ROOT -> Tahun -> Jenis Dokumen -> Sumber Dana
      const rootFolder = getOrCreateFolder(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
      const yearFolder = getOrCreateFolder(rootFolder, "TA_" + tahun);
      const typeFolder = getOrCreateFolder(yearFolder, jenisDokumen);
      const sourceFolder = getOrCreateFolder(typeFolder, sumberDana);

      const decoded = Utilities.base64Decode(base64Data);
      const blob = Utilities.newBlob(decoded, mimeType, fileName);
      const file = sourceFolder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

      return jsonResponse({
        status: "ok",
        fileId: file.getId(),
        fileName: file.getName(),
        fileUrl: file.getUrl(),
        downloadUrl: "https://drive.google.com/uc?export=view&id=" + file.getId(),
        folderPath: ROOT_FOLDER_NAME + "/TA_" + tahun + "/" + jenisDokumen + "/" + sumberDana
      });
    }

    return jsonResponse({ status: "error", message: "Aksi tidak dikenali." });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.toString() });
  }
}

function doGet(e) {
  return jsonResponse({
    status: "ok",
    service: "SILADES Drive Bridge - Pemerintah Desa Air Nyatoh",
    timestamp: new Date().toISOString()
  });
}

function getOrCreateFolder(parent, name) {
  const iter = parent.getFoldersByName(name);
  if (iter.hasNext()) {
    return iter.next();
  }
  return parent.createFolder(name);
}

function sanitizeName(str) {
  return String(str).replace(/[^a-zA-Z0-9_\- ]/g, "").trim().replace(/\s+/g, "_");
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
