# Simulasi Fisika Terapan — Mekanika Fluida & Dinamika Rotasi

Repositori ini berisi dua proyek pemodelan, simulasi real-time 60 Hz, validasi numerik, presentasi interaktif bergaya Manim/3B1B, serta naskah paper untuk mata kuliah **Fisika Terapan (Departemen Teknik Instrumentasi, Fakultas Vokasi ITS)**:

1. **Simulasi Transfer Fluida** — Hidrolika pipa 1D, meter aliran Venturi (ISO 5167-4), Marine Loading Arm, dan deteksi kavitasi ganda (ISA-5.1).
2. **Simulasi Konveyor Sabuk Tambang** — Dinamika rotasi 1-DOF, reduksi inersia $J_{\text{sys}}$, lonjakan daya *start-up*, dan batas selip puli Euler-Eytelwein.

---

## Komponen di Dalam Proyek

| Komponen | Mekanika Fluida | Dinamika Rotasi Konveyor |
| :--- | :--- | :--- |
| **Simulator Web (Python 60 Hz)** | `backend/` & `frontend/` | `backend/` & `frontend/` |
| **Validasi Numerik (MATLAB)** | `validasi_grafik_fluida.m` | `validasi_grafik_conveyor.m` |
| **Presentasi Manim (HTML)** | `presentasi_manim_fluida.html` | `presentasi_manim_konveyor.html` |
| **Paper / Laporan** | `template.pdf` (Modul Part 2) | `nasywan.tex` / PDF Laporan |

---

## 1. Cara Menjalankan Simulator Python (Web 60 Hz)

Pastikan Python 3.10+ dan dependensi terpasang:
```bash
pip install fastapi uvicorn pydantic
```

Masuk (`cd`) ke **salah satu** folder proyek, lalu jalankan server:
```bash
# Contoh untuk proyek Fluida:
cd "Simulasi Transfer Fluida"
python -m backend.server

# Atau untuk proyek Konveyor:
cd "Simulasi Konveyor"
python -m backend.server
```

Setelah server aktif, buka browser dan akses:
```text
http://localhost:8000
```

> **Penting (Port 8000):** Kedua proyek sama-sama menggunakan port `8000`. Pastikan tidak ada proses lain yang sedang berjalan di port tersebut. Jika ingin berpindah proyek, hentikan server yang aktif terlebih dahulu dengan menekan **`Ctrl + C`** di terminal, lalu jalankan proyek satunya.

---

## 2. Cara Validasi dengan MATLAB

1. Jalankan simulator Python di browser sekitar 25–30 detik, lalu klik tombol **Export CSV** untuk mengunduh:
   * `fluid_transfer_telemetry.csv` (Fluida), atau
   * `conveyor_telemetry.csv` (Konveyor).
2. Letakkan file CSV tersebut di folder yang sama dengan skrip MATLAB (`validasi_grafik_fluida.m` atau `validasi_grafik_conveyor.m`).
3. Buka skrip di MATLAB lalu klik **Run**.
4. Hasil otomatis tersimpan di folder kerja yang sama:
   * `output_fig/` — 4 grafik validasi siap cetak (`.fig` dan `.png` 300 DPI).
   * `output_csv/` — tabel hasil simulasi MATLAB dan rekap galat (MAE, RMSE, % Galat Maks) terhadap Python.

---

## 3. Cara Menggunakan Presentasi (Manim Style)

File `presentasi_manim_fluida.html` dan `presentasi_manim_konveyor.html` berdiri sendiri (*standalone*), cukup **klik ganda (buka langsung di browser)** tanpa perlu menjalankan server atau koneksi internet.

**Pintasan Keyboard Presentasi:**
* `→` / `Spasi` / Klik layar: Lanjut ke *beat* / animasi berikutnya
* `←`: Mundur ke *beat* sebelumnya
* `1`–`7`: Lompat langsung ke slide tertentu
* `R`: Ulangi animasi *beat* saat ini
* `O`: Tampilkan grid semua slide (*Overview*)
* `S`: Buka/tutup catatan presenter
* `L`: Aktifkan *Laser Pointer*
* `F`: Mode layar penuh (*Fullscreen*)
* `B`: Layar hitam (*Blackout*)

---

## 4. Paper & Referensi

Dokumen paper dan acuan modul tersedia langsung di arsip proyek sebagai rujukan penurunan rumus, tabel skenario uji, dan pembahasan hasil validasi antara simulator Python 60 Hz dan MATLAB.