# LumenHist Reading

Latihan membaca artikel (Saintek dan Soshum, bahasa Indonesia dan Inggris). Murni statis: tanpa server, tanpa akun, tanpa database.

- `index.html` — aplikasinya. Riwayat "sudah dibaca" dan ukuran huruf disimpan di `localStorage` perangkat pembaca.
- `tools/ambil-artikel.mjs` — mengambil RSS dan menulis berkas ke `data/`.
- `.github/workflows/artikel.yml` — menjalankan skrip itu 3x sehari lewat GitHub Actions.

## Cara memasang

1. Fork atau buat repo publik, unggah semua berkas ini.
2. **Settings → Actions → General → Workflow permissions**: pilih *Read and write permissions*.
3. Tab **Actions → Perbarui artikel → Run workflow** (sekali, untuk mengisi folder `data/`).
4. **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, Branch `main`, folder `/ (root)`.
5. Buka `https://<username>.github.io/<nama-repo>/`.

## Sumber dan hak cipta

Daftar sumber ada di `tools/ambil-artikel.mjs`. Sumber bertanda `teks: true` disalin teks lengkapnya ke `data/teks/`; sumber lain hanya ditampilkan sebagai judul, ringkasan RSS, dan tautan ke situs aslinya. Aktifkan `teks: true` hanya untuk sumber yang lisensinya memang mengizinkan. Hak cipta semua artikel tetap milik penulis dan penerbit aslinya.
