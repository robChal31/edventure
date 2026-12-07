This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Learning World

A learning platform for schools. Staff build quizzes from a shared question bank, and
students play them as quests in an activity map. The first activity is a fishing map
(one of several planned activities, not the theme of the product).

Run `npm run dev` and open `http://localhost:3000` (or `/login`). Every role uses
the same username-and-password form; the authenticated role determines whether the
account opens the LMS or the student game. Student usernames are their roster usernames
(seeded examples: `TUNA11`, `CRAB22`, `SEAL33`, `OTTER44`).

Demo data is seeded on first run. Student demo credentials use each seeded username as
its initial password (for example, `TUNA11` / `TUNA11`); staff demo credentials are
listed below and on the login page. Legacy code-only student records keep their code as
username and use that same code as their initial password. Passwords are stored in plain
text: this is a prototype.

### Roles

| Role | Sees | Can do |
| --- | --- | --- |
| **Super admin / developer** (`dev` / `dev12345`) | All schools, classes, staff, students | Create and remove schools; create classes, staff and students in any school; manage the **global** question/quiz bank |
| **School admin** (`admin.harapan` / `admin123`, `admin.cendekia` / `admin123`) | All classes, students and teachers of its school | Manage teacher and student accounts and class membership; write questions and quizzes for its school; pick from the global bank |
| **Teacher** (`bu.sari` / `guru123`, `pak.budi` / `guru123`) | Students of its own class | Write questions and quizzes for the school; view reports for its students |
| **Student** | Its own quests and results | Play assigned quizzes |

Question and quiz **ownership**: `schoolId = null` means the global bank (shared with everyone,
read-only for non-super staff, who can **Copy to my school** to edit it). A string `schoolId`
means that school's own content.

### Labels (data processing)
Every question and quiz is labelled with **grade** (1–12, stage derived), **subject**,
**topic**, **curriculum** (Kurikulum Merdeka, K13, Cambridge, IB, general), **difficulty**,
**thinking level** and free **tags**. These labels power bank filters, reports and CSV
exports. The question bank flags items that are missing labels. Taxonomy lives in
`src/quiz/taxonomy.ts`.

### Activities (maps)
Activities are game worlds that a quiz creator picks after composing questions (the
**Activity (map)** picker in the quiz editor). The quiz stores `activityId`; the activity
registry (`src/game/activities/activity-registry.ts`) maps it to a map. Adding an activity
means: implement the activity, register it in `src/quiz/activities.ts` and the game
registry, and set `available: true`.

Students who play a quiz travel to its activity map. Currently available: **fishing** (on the
beach map), **Catching Bugs** (farm), and **Forest Serenade** (`deep_forest`).

### System language, quick guides and feedback

- Toggle **EN / ID** mengatur copy sistem, termasuk judul/deskripsi misi demo,
  quest board, HUD, tombol, label aktivitas dan petunjuk. `src/i18n/system-quests.ts`
  mengenali **ID + teks bawaan yang belum diedit** (termasuk data browser lama).
  Nama/deskripsi kustom guru, soal, pilihan jawaban dan penjelasan tidak diterjemahkan,
  tidak ditulis ulang, dan tetap tersimpan dalam bahasa aslinya.
  Di dunia game hanya ada **satu tombol menu pixel** di kanan atas. Panelnya tertutup
  secara default; klik untuk membuka **Bantuan/Panduan**, pilihan **bendera + ID / EN**,
  musik (jika tersedia), dan **Simpan / keluar** saat misi. Tidak ada lagi kartu
  avatar/caught/miss atau tombol Panduan/Simpan terpisah di kanan. HUD kiri tetap
  menampilkan nomor soal, mode/ronde, dan progres penyelesaian—bukan skor benar/salah.
  Penilaian, hitungan miss, dan laporan hasil tetap utuh. Panel menahan input dunia/soal,
  menjaga draft, dan mendukung Esc, backdrop, Tab/fokus, serta pilihan simpan saat F5/Ctrl+R.
- Awal tiap aktivitas menampilkan **satu cerita NPC singkat, dua kalimat / maksimal
  30 kata** (ID/EN), bukan daftar instruksi: Jack butuh ikan untuk makan malam desa;
  Gaston mengajak membantu Pak Tani mengumpulkan jangkrik agar tanaman muda aman;
  Elyria ingin mengembalikan nyanyian katak ke hutan yang sunyi. Tetap memakai
  percakapan RPG **bawah layar**, frame `ui/dialog_ui.png` dan portrait asli.
  **Panduan / Guide di menu** bisa mengulang ceritanya; **Detail / Details** membuka
  petunjuk singkat, lalu aturan/kontrol dan tips dunia. Tombol **Cerita / Story**
  kembali ke pembuka. Referensi quest board/editor tetap lengkap. Tidak ada halaman
  wajib tambahan, countdown, perubahan soal guru, atau penalti membaca.
- **Enter / Spasi** menampilkan teks langsung saat sedang diketik, lalu lanjut/main;
  **Esc / Lewati panduan** langsung menutup. Reduced motion menampilkan teks lengkap.
  Dialog menahan fokus/input dunia, mempertahankan isian soal, dan mengalah sementara
  ke pilihan simpan saat F5/Ctrl+R tanpa kehilangan posisi referensi.
- HUD memakai latar solid gelap dan tepi pixel ganda. D-pad **dan** tombol aksi hanya
  muncul untuk input sentuh/pena; keyboard/mouse menyembunyikannya otomatis, termasuk
  perpindahan input di perangkat hybrid. Melepas pointer, blur, overlay dan unmount
  selalu membersihkan arah yang ditahan.
- Cap jawaban benar tetap terbaca selama 2,2 detik. Animasi **+1** dikembalikan
  ke versi sebelum revisi reward: teks kuning kecil 9px tanpa kotak/burst Shine,
  naik 17px dan memudar (jeda 180ms + tween 1050ms). Catching Bugs menampilkannya
  dekat pemain; Serenade kembali menampilkannya di katak setelah tiba di altar.
  Fishing kembali memakai popup hijau 10px dan sparkle aslinya saat ikan tiba,
  tanpa jeda reward tambahan. Suara tangkap/lompatan/seruling tetap dipertahankan;
  efek dibersihkan saat restart/pindah map. Penilaian, retry latihan, finalitas
  asesmen, dan penyelesaian kuis bernilai 0% tidak berubah.
- Fishing dimulai di depan pintu rumah nelayan pada dermaga, `(456, 536)` dalam
  piksel map. Geometri Tiled dan gabungan collision otomatis + authored tetap utuh.

### Camera — smooth clamped follow on every map

- **Semua map** (village, beach/Fishing, farm/Catching Bugs dan deep_forest/Forest
  Serenade) memakai native follow dengan smoothing **0,08** pada kedua sumbu dan
  pixel rounding. `#initCamera()` dipanggil setelah player dibuat; follow dan bounds
  diatur di satu tempat. Kamera mengejar tengah secara halus (ada sedikit lag saat
  bergerak), lalu berhenti pada batas map sementara player dapat mendekati tepi layar.
- Zoom kembali ke **COVER**: `max(lebar layar / lebar map, tinggi layar / tinggi map)`,
  tanpa pembulatan integer atau minimum zoom tambahan. Zoom hanya dihitung ulang
  saat ukuran layar/orientasi berubah. Batas kamera tetap mengikuti map asli.
- Tidak ada lagi kamera khusus Fishing, pan/zoom penghindar box, pengukuran alpha
  sprite atau observer box UI. Soal, menu, inventory dan reeling tidak mengatur
  posisi kamera. Panel tetap di tempat semula dan bisa menutupi dunia/player di
  belakangnya. Full-screen viewport, map, spawn, collision dan gameplay tidak berubah.
- Resize dengan ukuran nol/tidak valid diabaikan. Listener resize dan target follow
  dilepas saat shutdown/travel agar kamera map lama tidak ikut aktif.
- Lerp lebih kecil (misalnya **0,04**) terasa lebih lambat/mengambang; lebih besar
  (**0,15–0,2**) lebih responsif. **1** mengikuti langsung tanpa smoothing. Dengan
  zoom COVER, setidaknya satu sumbu menampilkan seluruh map sehingga gerak kamera
  pada sumbu itu memang dibatasi.

### Fishing — continuous random power reeling

- Lempar kail, tunggu gigitan, dan jawab seperti sebelumnya. **Salah → ikan lepas**.
  **Benar → feedback 2,2 detik → kartu soal benar-benar ditutup → tantangan reeling**.
- **Satu alur adu tenaga**, bukan kombinasi tracking dan duel. Pencet **F / Spasi**
  atau tap tombol secara stabil untuk menggulung senar. Ikan melawan dengan waktu,
  durasi dan kekuatan tarikan acak per challenge. Tidak ada target kiri–kanan,
  perpindahan mode, ronde tetap, jeda hasil atau syarat menang dua dari tiga.
  Meter **pemain vs ikan** selalu sama: penuh menangkap, kosong atau waktu habis lepas.
- Tarikan dibangkitkan sekali dari seed ID, bukan RNG tiap frame. Ada ancang-ancang
  dan pelepasan tenaga yang halus. Perlawanan naik tipis, dengan beberapa kayuhan ekor
  dalam satu tarikan, bukan tambahan ronde atau perubahan tenaga tap pemain.
  Ikan menahan badan menghadap menjauh, menyentak lebih dalam/ke luar; pelampung
  menyusul terseret dan miring dengan redaman, bukan bergerak kaku serentak.
  Tenaga pemain menggulungnya mendekat/naik tanpa ikan bolak-balik arah tiap pencet.
  Posisi, kedalaman, kemiringan dan kelengkungan senar merespons kedua tenaga.
  Satu pose diinterpolasi pada FPS layar; ujung SVG menempel pada **mulut ikan**
  dan pelampung, termasuk saat badan/ekor bergerak dan senar menegang/mengendur.
- Box bawah air memakai frame pertama **Clownfish 16×16 asli**. Kepala tetap
  tertambat di mulut; tekukan badan menyusul ke ekor dengan jeda fase dan sirip ekor
  menguncup/mengembang kecil. Sambungan saling menutup satu piksel, bukan tiga ikon
  yang bergeser sendiri. Tiga frame lain adalah varian highlight/mask UI, **bukan**
  frame berenang. Saat melawan, ikan bergerak lebih jauh dari pelampung sehingga senar
  terulur, lalu ditarik kembali dengan pegas teredam—tambahan jarak visual **tanpa**
  menaikkan tenaga, kesulitan, atau mengubah skor. Pelampung tetap crop **6×4**,
  frame kayu **(1,9,30,19)** dari `Objects/Exterior/Notice Boards.png`, serta rumput
  laut **(32,16,16,16)** dari `Objects/Exterior/Beach/sea coral.png` pada skala 1×/2×.
  Tidak ada artwork generatif, gambar joran dalam bar, atau perubahan aset map.
- Tampilan dipangkas menjadi judul + satu cue, air, satu meter dan kontrol.
  Petunjuk rinci tetap di Panduan dan deskripsi pembaca layar ID/EN, bukan catatan
  bertumpuk. Box **tetap bawah-tengah**, responsif hingga **680px** di desktop,
  dengan safe area dan kepadatan khusus layar pendek. Semua kontrol **≥44px**.
- Tuning terpusat di `REELING_RULES`: meter awal **42%**, toleransi awal **650ms**,
  batas waktu aktif **14 detik**. Tenaga tap meluruh perlahan alih-alih men-teleport
  meter/ikan. Input dibatasi sekali per **150ms waktu model**; menahan tombol atau
  key auto-repeat tidak menyamar menjadi tap. Ritme stabil cukup, bukan spam ekstrem;
  kesalahan singkat bisa dipulihkan, tetapi berhenti menarik sungguhan bisa kehilangan ikan.
- Pilihan **Tahan** merupakan bantuan tahanan yang disengaja, bukan auto-play, dan
  preferensinya tetap disimpan secara lokal. Enter mengaktifkan tombol / toggle
  tahanan bantu. Mengganti bantuan melepas input lama tanpa memulai timer persiapan.
- Tidak ada timer membaca soal atau persiapan. Hanya pencetan pertama / tahanan
  bantu yang memulai aksi. Menu/Panduan/Simpan, blur dan tab latar menjeda model,
  pose dan audio serta membersihkan input; resume tidak mengulang tahanan lama.
  **Esc** membuka menu dan **Lepas ikan** selalu tersedia untuk lanjut tanpa gerbang refleks.
- Karakter tetap memakai tag **`fishing_roll_*` / `fishing_hooked_*` asli**. Rekaman
  **`smooth_reeling_sound.mp3`** dan **`tense_reeling_sound.mp3`** dicrossfade mengikuti
  perlawanan ikan. Satu loop + ekor usaha **900ms** menghubungkan tap, tidak restart
  tiap pencet. Pause/hasil/restart/travel menghentikannya; decode terlambat tidak
  boleh membunyikan input lama. Reduced motion mematikan interpolasi, tekukan badan,
  ayunan sirip/ekor dan dekorasi ekstra, tidak mengubah hasil game. Tidak ada kamera/box
  shake atau layar berkedip.
- **Nilai akademik ≠ tangkapan.** Gagal reeling tidak mengubah jawaban benar,
  menambah miss akademik, atau mengulang soal. Attempt menyimpan tangkapan/lepas
  terpisah dari skor. Semua soal terjawab tetap menyelesaikan kuis, termasuk nilai 0%.
  HUD kiri dan satu menu kanan tetap; tidak ada panel Caught/Miss tambahan.
- Checkpoint menyimpan ledger tangkapan dan satu ikan pending, **bukan** posisi,
  timer atau tenaga. Resume memulai ulang ikan pending dari siap tanpa menilai ulang
  atau menggandakan hadiah. Save lama tetap kompatibel. Spawn rumah/dermaga,
  kamera native, collision, cast resolver, fish-leap, sparkle dan popup hijau **`+1`
  asli** tidak berubah. `+1` hanya setelah tangkapan berhasil. Restart/travel
  membatalkan challenge, token penutup soal dan callback lama.

### Catching Bugs — farm

- Pilih **Catching Bugs** di editor kuis. Pilih **Asesmen** (satu percobaan per
  soal, default) atau **Latihan** (boleh mencoba lagi). Mapel dan tipe soal bebas:
  aktivitas hanya memakai snapshot soal serta penilaian dari `QuizSession`.
- Satu cricket terikat ke satu soal dan boleh ditangkap dalam urutan bebas.
  Pilih **jaring** melalui slot alat bawah-tengah. Dekati tanda **?** sampai
  sudut target berubah kuning, lalu tekan **F / Spasi** atau **TANGKAP**.
  Animasi net dimainkan sebelum panel soal terbuka. Menekan aksi dari jauh tidak
  menghabiskan soal atau menambah miss.
- Jawaban benar membuka **Cricket Chase / Kejar Jangkrik** setelah kartu soal
  benar-benar ditutup. Tekan **MULAI KEJAR** saat siap; tidak ada timer saat baca
  soal atau saat menunggu mulai. Mini-game berlangsung **maksimal 7 detik**,
  termasuk persiapan 800 ms, dan berhenti lebih cepat jika berhasil ditangkap.
- Cricket yang sama melakukan **3 lompatan pendek** (800 / 3.000 / 5.100 ms).
  Cricket merunduk dan rumput di lokasi mendarat bergerak sebelum lompatan.
  Tujuan yang sudah diumumkan tidak berubah mengejar pemain. Jalur pendek
  diperiksa terhadap pagar/air, footprint objek, dan cricket lain. Map/ladang
  serta sprite asli tetap, bukan arena atau gambar baru.
- **Tombol arah / D-pad** untuk mengejar, **F / Spasi / TANGKAP** untuk menyapu
  dengan jaring saat cricket sudah mendarat dan ring menjadi kuning. Jangkauan
  28 world px; meleset punya recovery 580 ms dan animasi net singkat, bukan spam.
  Cricket bergerak, pemain tetap memakai collision dan kamera asli. Menahan
  arah/D-pad dilanjutkan setelah sapuan, tanpa wajib mengangkat jari.
- **Tangkap mudah** (preferensi lokal opsional) memperlebar jangkauan menjadi
  40 px dan memendekkan lompatan. **Lewati kejar** selalu tersedia. Berhasil →
  animasi cricket masuk jaring dan `+1`; timeout/lewat → cricket berlari lalu
  memudar. Hasil fisik **tidak** mengubah jawaban benar, nilai, atau miss latihan.
- Sprite cricket asli menghadap **kiri**: kabur ke kanan membalik `flipX`, kabur
  ke kiri memakai orientasi asli. Cricket berbalik **sebelum** gerak kabur / saat
  ancang-ancang lompatan, bukan meluncur mundur. Gerak vertikal dan saat berhenti
  mempertahankan hadap terakhir; tidak ada rotasi/flip vertikal atau aset pengganti.
- Jawaban salah melewati chase dan tetap **miss +1**. Di latihan, cricket yang
  sama bergerak sebentar, lalu berhenti tanpa hilang dan boleh dicoba lagi;
  pertanyaannya sama, skor memakai satu jawaban final. Di asesmen, jawaban
  sekali dan cricket bergerak lalu memudar. Miss latihan adalah jumlah semua
  jawaban salah, bukan jumlah sapuan meleset atau chase yang gagal.
- Idle masih diam sambil memainkan animasi cricket asli; hanya target chase
  atau cricket dengan jawaban salah yang bergerak. **Tidak ada nyawa barn,
  tujuan ke barn, atau penalti waktu berpikir.** Menu/panduan/konfirmasi keluar,
  blur dan tab latar menjeda chase, net, timer, tween, popup dan suara miliknya.
  Reduced motion menghilangkan squash/lompatan vertikal/rumput bergerak;
  ring, titik mendarat, dan teks cue tetap terlihat tanpa audio.
- Efek tangkap/lepas baru berjalan **setelah modal soal selesai fade-out dan
  di-unmount**. React mengirim receipt token unik sesudah commit; restart/travel
  membatalkan token, timer, tween dan sprite lama. Practice dengan jawaban salah tidak fade/despawn.
- Total cricket mengikuti jumlah soal. Maksimal **5 aktif per ronde**
  (`CRICKETS_PER_ROUND`); ronde berikutnya baru muncul setelah ronde sebelumnya
  selesai. Ronde terakhir menyesuaikan sisa soal. Farm selalu **640 × 320 px**.
- Area gerak adalah rectangle `cricket_field` pada object layer `catching_bugs`
  di `public/assets/images/levels/farm/barn.json`. Pindahkan rectangle lewat Tiled
  bila ladang diubah; jangan letakkan di pagar, air, barn atau objek padat.
  Spawn pemain dan daftar tileset ada di `src/game/world/maps/farm-map.ts`.
- Artwork asli: `animations/player/catching_net/` dan
  `animations/animal/bug/cricket_animation.*`. Tidak ada gambar pengganti generik.
  Net adalah sprite karakter sementara milik aktivitas. Art, aturan, resolver,
  dan state animasi fishing tetap; hanya input bersama/preview target yang dihubungkan.
- Demo **Cricket di Ladang** (`quiz-sample-catching-bugs`) berisi tujuh contoh soal
  lintas mapel, tiga tipe soal, dan dua ronde latihan. Demo ditambahkan sekali ke
  instalasi lama tanpa menimpa kuis atau me-reseed fishing. Bisa langsung dimainkan
  dari quest board; guru bisa memilih map/mode yang sama untuk soal buatannya sendiri.
- Mode, miss akademik dan hasil tangkap/lepas disimpan terpisah dalam attempt LMS.
  `QuizSummary.incorrect` tetap jumlah soal final yang salah, bukan retry/chase.
  Checkpoint menyimpan ledger hasil dan satu cricket pending, **bukan** gerakan,
  jam atau ID input. Resume memulai chase pending dari siap tanpa soal/penilaian
  ulang, termasuk jawaban terakhir. Save lama mempertahankan hadiah otomatis
  yang sudah didapat. Replay/travel membatalkan semua callback dan input lama.
  Semua soal terjawab tetap selesai pada 0% atau nol tangkapan.

### Forest Serenade — deep_forest

- Pilih **Forest Serenade / Senandung Hutan** di editor kuis. Semua mapel dan
  tiga tipe soal dapat dipakai, dengan mode **Asesmen** atau **Latihan**.
- Sejak awal ada **satu katak per soal**, tersebar dan bernomor sesuai urutan
  soal. Warna merah/biru memakai export asli. Spawn pada lantai yang terhubung,
  bukan di cliff atau footprint objek padat. Jarak sebar dibatasi **2–4 tile dari
  bukit altar**, bukan ke ujung map; kuis panjang lebih padat, bukan lebih jauh.
  Jumlah katak tetap mengikuti semua soal tanpa batas dekoratif 30.
- Pemain masuk dengan **flute**. Naiki tangga asli map dan berdiri di area
  bertanda **F** di depan altar, lalu tekan **F / Spasi / MAIN**. Area dan outline
  marker saat idle berukuran **32 × 32 world px**, tanpa padding marker tambahan.
  Marker kuning berarti posisi valid; aksi dari luar area tidak memakai soal/miss.
  **Animasi flute tetap berputar selama membaca, mengetik, menjawab dan feedback**;
  tidak ada timer baca atau penalti waktu berpikir.
- Jawaban benar membuka **Resonansi Hutan** setelah feedback benar-benar
  di-unmount dan receipt `questionClosed` diterima. Mini-game empat jalur bergaya
  Guitar Hero menunggu **MULAI** (atau pencet salah satu pad); tidak langsung
  menghitung waktu. Not jatuh menuju **garis ketuk**. Desktop memakai **D F J K**;
  mobile memakai **empat pad sentuh** dengan urutan, huruf, dan warna yang sama.
  Enter/Spasi mengaktifkan kontrol yang sedang fokus. Satu ronde **7 detik**:
  1 detik persiapan + 6 detik bermain, **10 not tunggal** tanpa hold atau chord.
  Not tiba pada 1.400 ms, lalu tiap 560 ms hingga 6.440 ms. **Perfect ±90 ms**,
  **Good ±220 ms**; **Timing longgar ±300 ms** (preferensi lokal opsional).
  Key repeat/menahan tombol diabaikan; debounce **120 ms per jalur**.
- Tiap not yang selaras menambah combo dan memajukan **katak milik soal itu**
  di jalurnya, memunculkan resonansi kecil di altar dan mengajak teman yang sudah
  berkumpul bersahutan. Salah jalur atau not terlewat memutus combo, bukan ronde.
  Pola bervariasi secara deterministik, bukan makin cepat: paduan suara bertambah
  hangat saat katak bertambah. **Ketukan meleset tidak mengubah jawaban, miss,
  nilai, atau hadiah katak.** Nol ketukan tetap mengundang katak itu. **Lewati
  ritme** selalu tersedia; tidak ada skor minimum untuk melanjutkan.
- Katak mendekat lewat jalur lantai ke titiknya **mengelilingi luar bukit altar**,
  bukan mengikuti atau berkumpul di depan pemain. Tiap katak memilih titik yang
  dapat dicapai **paling dekat dari posisi awalnya**, bukan sudut yang dipaksakan
  oleh nomor soal. Titik kosong di sisi terdekat diutamakan; bila padat, titik
  lokal dipakai ulang daripada memutari bukit. Reservasi tetap deterministik
  per soal saat resume. Jalur dipersingkat hanya jika aman dari cliff dan semua
  footprint objek, termasuk collision tambahan Tiled. Segmen gerak memakai easing
  halus dengan laju dasar **2,5 tile/detik** dan durasi rute minimal 1,1 detik;
  jalur panjang tidak dipercepat agar muat dalam frasa. Sisa rute selalu selesai
  sebelum maju; `+1` tetap di katak saat mendarat. Area altar/tangga tetap kosong.
  Katak lalu memainkan `puffing` (6 frame asli, loop 600 ms); altar memakai
  `altar_flower_play`. Tidak ada katak tambahan. Jawaban salah melewati ritme →
  melodi sumbang; katak terkait tetap diam di tempatnya.
- Pemain yang memainkan flute dan katak yang puffing menampilkan animasi not
  dari **`Character/Character/PNG/22. Flute/Fx.png` asli**. Satu FX sprite per
  sumber, dijeda saat di luar kamera; reduced motion menampilkan not statis.
- Sesudah semua soal terjawab, dimainkan **lagu penutup flute orisinal ±4 detik**
  sambil menampilkan pemain/katak, lalu hasil. WebAudio lokal, bukan track eksternal
  atau loop tanpa henti; tetap selesai bila audio diblokir/tidak tersedia dan
  tetap diputar pada nilai 0%. Katak yang berkumpul merespons bergiliran mengikuti
  posisi lingkar bukit, bukan sekadar animasi serentak. Replay/travel membatalkan
  semua suara yang terjadwal.
- Menu, panduan, konfirmasi keluar, blur dan tab latar **menjeda** jam ritme,
  timer aktivitas, rute katak, popup, not, dan audio milik pertunjukan. Saat kembali,
  lanjut dari posisi yang sama tanpa mengejar nada yang terlewat. Lagu penutup
  melanjutkan nada sisanya. Blokir tombol dunia saat membaca **bukan** pause flute.
  Semua cue punya visual; audio tidak diperlukan. Reduced motion menjaga not
  statis dan resonansi tidak membesar; tidak ada camera shake atau kilatan layar.
- Latihan mengulang soal dan katak yang sama, serta menyimpan semua miss.
  Asesmen mencatat jawaban sekali. **Semua soal selesai = kuis selesai, termasuk
  0% / tidak ada katak yang mendekat.** Jumlah katak bersahabat terpisah dari
  progres soal; katak tidak menjadi syarat atau sumber daya untuk membuka soal.
- Rectangle `performance_area` di object layer `forest_serenade` pada
  `public/assets/images/levels/deep_forest/deep_forest.tmj` adalah area main.
  Pindahkan lewat Tiled bila altar/platform diubah; tidak ada lokasi fallback.
  Map 640 × 320 px, geometri, GID, dan objek asli dipertahankan. Cliff/platform
  bertabrakan; celah tangga tetap dapat dilewati.
- Export asli: `animations/player/flute/`, `animations/animal/frog/`, dan
  `animations/object/altar/`. Kedua frog memiliki nama tag yang sama, sehingga
  key runtime diberi namespace palet agar animasinya tidak saling menimpa.
- Checkpoint memulihkan jawaban, miss, bunga altar dan identitas setiap katak:
  hanya katak yang soalnya benar berada di titik lingkar bukitnya sambil puffing; lainnya
  kembali ke posisi sebar yang stabil. Aksi/timer/receipt dan hasil ritme kosmetik
  tidak disimpan; jawaban benar di tengah ritme tetap memulihkan kataknya, tanpa
  mengulang penilaian. Replay/travel membatalkan efek lama. Animasi katak di luar kamera dijeda dan
  label kuis panjang dibatasi ke soal aktif, tanpa mengurangi jumlah kataknya.
- Demo **Forest Serenade** (`quiz-sample-forest-serenade`) ditambahkan sekali ke
  browser lama tanpa menimpa kuis guru. Tidak ada kebutuhan menulis cerita/soal khusus.

### Collision tambahan dari Tiled

- Semua map otomatis membaca **object layer bernama `collision`**, termasuk
  yang berada di dalam group. Tidak perlu menambahkan nama objek/bangunan ke
  konfigurasi map atau menghubungkan rectangle dengan sprite tertentu.
- Rectangle tersebut **ditambahkan** ke collision otomatis objek/animasi, bukan
  menggantikan atau mengecilkannya. Objek tanpa rectangle tambahan tetap memakai
  collision sebelumnya; beberapa rectangle dapat membentuk footprint bangunan L.
- Gunakan **rectangle tanpa rotasi** di Tiled. Posisi mengikuti sudut kiri-atas
  rectangle, bukan origin kiri-bawah sprite. Koordinat pecahan, offset layer/group,
  dan skala dunia dipertahankan. Polygon, ellipse, point, text dan tile-object
  bukan rectangle collision yang didukung sistem Arcade ini.
- Layer/objek helper boleh disembunyikan di editor; visibility tidak mematikan
  collision. Rectangle selalu tidak terlihat saat bermain. Tambahkan `?debug`
  untuk melihat footprint otomatis (hijau) dan tambahan Tiled (biru muda).
- Collision tambahan dibuat sebelum aktivitas dimulai, sehingga penempatan/jalur
  katak juga menghindarinya. Restart aktivitas tidak menggandakan body map;
  perpindahan map membersihkan body dan collider bersama scene sebelumnya.

### Tas dan pickup

- Klik/tap log yang jatuh dari pohon/semak untuk memasukkannya ke **Tas / Inventory**
  di samping slot alat. Satu log = satu item, termasuk jika diklik cepat dua kali.
  Ikon kayu berasal dari RPG icons asli; profil memakai frame Josh asli, bukan ikan.
- Tas disimpan per **ID siswa** pada `learning-world.lms.inventory.v1` dan ikut
  berpindah map/reload pada browser yang sama. Pratinjau guru hanya punya tas
  sementara. Jika storage penuh, pickup tidak hilang dan bisa dicoba lagi.
- Semak memakai **3 tebasan**, lalu langsung hilang tanpa fase chopped-tree/stump;
  body dan entry interaksi ikut dibersihkan. Semak mengeluarkan satu log.
  Pengumpulan item opsional, tidak mengubah nilai atau mengunci soal.

### Equipment dan target bersama

- Satu slot kayu dari `UI/Inventory/Slots.png` menampilkan alat aktif. Klik/tap
  untuk membuka mini picker di atasnya. Di portrait sempit, slot berada di atas
  baris D-pad/aksi agar tidak menutupi tombol. Ikon kapak, pancing, jaring, sekop
  dan kayu semuanya dari sprite pack asli.
- Di desa, tangan pemain awalnya **kosong** (tanpa alat). Fishing mulai dengan
  pancing; Catching Bugs dengan jaring; Forest Serenade dengan flute. Semua alat
  tersebut dapat dipilih;
  **Lepas alat / Unequip** mengembalikan tangan kosong. Sekop/kayu masih jelas
  **belum tersedia**; tidak ada gameplay gali tanah/bangun pagar palsu.
- **F / Space / tombol aksi** adalah satu intent. Kapak menebas pohon/semak di depan;
  pancing menjalankan cast/reel yang sudah ada di fishing; jaring memilih cricket
  terdekat di farm; flute memakai area altar yang ditulis di Tiled. Alat salah konteks memberi petunjuk, bukan menjalankan kuis
  lain. Tombol test khusus alat (T/H/X/Z) dihapus dari input game; T/F tetap sah
  untuk jawaban true/false di modal HTML.
- `PreparedAction` menyimpan target dan eksekusinya dalam satu snapshot. Strategi
  kapak memakai footprint pangkal objek di depan dan dalam jangkauan; jaring
  memakai posisi cricket sesungguhnya (tanpa grid-snap); rod memakai hasil
  `resolveCast` yang sama persis. Proyeksi tile disediakan untuk alat masa depan,
  bukan implementasi pembangunan sekarang.
- Empat sudut 8×8 dari `UI/Extras.png` diposisikan ulang, **bukan di-stretch**:
  putih = kandidat, kuning = valid, merah = titik cast tidak valid. Sudut melebar
  sebentar saat aksi. Kontrol/marker di-reset saat overlay, ganti alat, replay,
  travel dan shutdown; menahan F/Space tidak mengulang atau menyimpan aksi.
- Nama akun tampil di atas karakter hanya saat berjalan/idle; hilang saat aksi,
  soal, hasil, guide atau overlay lain terbuka.

### Bahasa, gambar, dan progres tersimpan

- UI tersedia dalam **Bahasa Indonesia** (default) dan **English** melalui pilihan
  bahasa di halaman masuk, panel staf, dan game. Pilihan menetap di browser.
  Teks soal, opsi, nama siswa dan isi buatan guru tidak diterjemahkan otomatis.
  Katalog UI ada di `src/i18n/messages-id.json`. Semua dropdown form/filter memakai
  **React Select**, termasuk pilihan bahasa ringkas **bendera + ID/EN** saja.
  Bendera SVG lokal tidak bergantung pada emoji/font perangkat; nama bahasa
  lengkap tetap tersedia bagi pembaca layar. Grade tetap
  dikelompokkan menurut jenjang; subject/topic memakai Creatable agar istilah
  buatan guru tetap bisa diketik. Menu di-portal di atas dialog, mendukung
  keyboard/search, dan Escape menutup menu dahulu tanpa membuang form.
- Editor soal menyediakan **Insert image** (PNG/JPEG/WebP, berkas asli maksimal
  5 MB). Gambar diperkecil secara lokal hingga sisi terpanjang 1440 px dan sekitar
  250 KB; deskripsi gambar wajib diisi. Prompt dapat berupa teks, gambar, atau
  keduanya. Gambar ikut dalam preview, permainan, hasil dan detail laporan.
  SVG dan URL gambar eksternal tidak diterima. Kapasitas tetap mengikuti batas
  penyimpanan browser; kegagalan simpan ditampilkan, tidak dianggap berhasil.
- Jawaban final, urutan/snapshot soal, run ID dan miss latihan otomatis disimpan
  pada checkpoint per siswa/kuis. **Save / exit** juga menyediakan **Save & keep
  playing**. **Resume**, **Start over** dan **Not now** tersedia untuk progres
  yang masih ditugaskan/dipublikasikan kepada siswa tersebut.
- **F5 / Ctrl-R / Cmd-R** menawarkan dialog save/reload. Tombol refresh/close milik
  browser hanya mengizinkan konfirmasi native (teks/tombolnya tidak dapat
  dikustomisasi aplikasi); checkpoint disimpan dulu. Perangkat/browser dapat
  membatasi dialog native. Progres tersimpan pada browser ini, bukan lintas perangkat.
- Resume mengulang aksi yang belum selesai dengan aman, bukan menyimpan posisi
  pixel/animasi atau teks jawaban yang belum dikirim. Soal yang sudah selesai tidak
  diulang; miss latihan tetap ada. Hasil disimpan **sekali per run** sebelum
  checkpoint dihapus. Jika gagal, halaman hasil menyediakan retry dan tidak
  meninggalkan hasil yang belum tersimpan.
- Progres **pengerjaan** memakai jumlah soal yang diselesaikan, terpisah dari
  tangkapan/skor. Semua soal selesai tetap mempunyai ending, termasuk skor 0%.
  Dorongan “tinggal sedikit” hanya muncul dekat akhir, bukan sepanjang permainan.
- Tombol **Help** menggantikan petunjuk gerak permanen. Tema terang dibatasi ke
  workspace guru/admin; kartu/game siswa tetap memakai gaya pixel semula.

### Pohon, render, dan soundtrack per map

- Definisi mahogany, maple, birch dan pine ada di
  `public/assets/data/object/tree/`, memakai atlas **Shadow** asli. Pohon berdiri
  mempertahankan 5 tebasan awal; tunggul/kayu yang sudah terpotong perlu **3**
  tebasan tambahan, mengeluarkan log berskala 0.5 lalu hilang beserta collider-nya.
- Objek tree/wood di map desa dan farm sekarang punya class/properties Tiled.
  Import `tree/tiled-classes.json` ke Custom Types di proyek Tiled bila diperlukan.
  Contoh: class `tree`, properties `species: maple`, `variant: large`,
  `stage: standing`; class `wood` + `species: birch` membuat tunggul. Property
  `treeVariant` dapat mempertahankan varian warna bernama. Layer legacy tetap
  didukung. Tidak ada pohon baru yang dipaksakan ke tata letak map.
- Gust angin lebih sering: jeda **1.6–3 detik**, maksimal 20 target dengan
  stagger 50 ms, hanya cluster yang tampak di kamera. Pohon, semak dan wheat
  memakai art asli; akar, bayangan dan collider tetap diam. Wheat pada layer
  campuran dipisahkan berdasarkan tileset aslinya, bukan digambar dua kali.
  Reduced-motion mematikan gerakan angin.
- `CLOUDS` mempunyai depth world tertinggi (di atas objek, efek tangkap dan name
  tag), termasuk tile/object yang diberi class/property clouds di layer campuran.
  Awan **hanya** tampil jika tile/object-nya ditulis di Tiled; generator fallback
  dihapus. Shadow atlas/tile asli tidak digandakan; pemain, cricket dan objek
  darat yang memerlukan mendapat contact shadow. Empat map aktif: desa, farm,
  pantai dan deep_forest.
- Semua `src/game/world/maps/*-map.ts` punya `soundtrack: null` sampai track
  dipilih. **Belum ada lagu yang ditambahkan/dipilih.** Untuk mengaktifkan map,
  simpan audio berlisensi di `public/assets/music/`, lalu ganti `null` dengan:

  ```ts
  soundtrack: {
      key: "music-village", // unik untuk setiap track
      urls: ["/assets/music/village.ogg", "/assets/music/village.mp3"],
      volume: 0.25,
  },
  ```

  Preloader menangani cache; controller menunggu audio unlock, loop per map,
  menyimpan preferensi on/off, serta membersihkan track saat travel/shutdown.
  Tombol musik hanya tampil jika track tersedia. SFX fishing/tebang tidak diubah.
  Frasa pendek flute benar/salah adalah synthesizer lokal WebAudio, bukan lagu
  latar. Audio di-unlock oleh gesture pointer/key agar feedback tertunda bisa
  terdengar di perangkat mobile.
- Ayunan net **pertama sebelum soal** memakai whoosh pendek yang sama dengan
  sweep chase. Hanya aksi yang diterima yang berbunyi, satu kali per ayunan;
  capture tetap memakai whoosh/chirp miliknya sendiri, tidak digandakan.
- Langkah pemain berupa scuff lembut **90 ms**, gain maksimal **0.022**, bukan
  loop. Cadence mengikuti perpindahan nyata: mulai setelah sekitar **150 ms /
  14 px**, kemudian sekitar **34 px** per langkah, dengan jarak waktu minimal
  **300 ms**. Kecepatan/input jalan asli tidak berubah. Diam, menahan arah di
  tembok, overlay/pause, blur/hidden, aksi alat, travel dan shutdown menghentikan
  langkah; teleport atau frame lama tidak menimbun bunyi susulan. Audio yang
  belum running melewatkan langkah itu, bukan memutarnya setelah unlock.
  **Suara langkah aktif/nonaktif** di menu disimpan pada browser, terpisah dari
  musik dan feedback aktivitas. Dua sampel sintetis kecil dicache lokal tanpa
  unduhan/aset audio tambahan; node dibersihkan setelah selesai/dibatalkan.

### Village residents & character Aseprite exports

- Map runtime Hub memakai `world/hub.json`, diekspor dari map authored
  `world/hub.tmj` (arah sumber → runtime adalah TMJ → JSON). TMJ tetap menjadi
  sumber yang diedit. Ukuran 70×47, terrain, jalan setapak, sungai, tebing,
  jembatan, sekolah, dan seluruh objek authored dipertahankan; dekorasi Village
  tambahan tetap ada sebagai object layers dengan GID dan ID Tiled yang valid.
  Pemain mulai tepat di depan sekolah dan menghadap ke pintunya; Alaric
  berpatroli di depan blacksmith Hub.
  Alex dan Manu punya rute berbeda di plaza sekolah. Mereka berjalan sebentar lalu
  memainkan animasi idle dengan jeda panjang dan berbeda-beda (sekitar 6–12 detik)
  sebelum melanjutkan. NPC berhenti saat dialog/menu mengunci pemain dan bertabrakan
  dengan batas map, air, cliff, collision Tiled, serta objek padat.
- Nama layer pohon baru di Hub (`large_green_pine_tree`, versi tanpa daun,
  `small_green_pine_tree`, dan `large_birch_tree`) dipetakan ke definisi pohon
  pine/birch yang sudah ada agar tetap tampil sebagai pohon yang bisa ditebang.
  Tiga entri pohon yang identik dan bertumpuk di Hub dirapikan agar satu lokasi
  tidak menjadi dua target tebang; `system_map.json` tidak diubah.
- Alex dan Manu memakai sheet asli `Character/Character/Pre-made/{Alex,Manu}`.
  `python3 scripts/build-character-aseprite-assets.py` membuat atlas PNG/JSON
  Phaser serta file `.aseprite` satu-layer yang bisa diedit di
  `public/assets/animations/player/Alex/`, `Josh/`, dan `Manu/`. Konfigurasi
  serta aset animasi Josh tetap tersedia untuk dipakai lagi, tetapi Josh tidak
  dimasukkan ke daftar NPC yang muncul di Village. Roaming memakai animasi idle
  dan jalan terarah; sheet aksi lainnya belum dipasang.

Validasi: jalankan `npm ci`, `npm test`, `npm run lint`, lalu `npm run build`.
Tes mencakup batch/ronde, latihan vs asesmen, soal tak berurutan, hitungan miss,
spawn diam/terpisah, release terbatas, receipt modal, routing/lock alat, input latch,
targeting objek/titik/tile, jarak tangkap, aset/map, persistensi LMS dan regresi fishing.

### Quiz assignment
A quiz is assigned to **everyone** in its scope, to whole **classes**, or to hand-picked
**students**. A school quiz only reaches students of its own school.

### Student flow
1. `/login` — enter the student's username and password. After authentication, students are routed to the game and staff accounts to the LMS; `/student` redirects here.
2. `/student/play` — you start in the village (`VILLAGE_MAP`). Walk with the arrow keys,
   press **Q** (or the 📜 button) for the quest board and pick a quiz.
3. The game fades to the quiz's activity map. For fishing (`BEACH_MAP`): face the water and press
   **F** (or **Space**, or tap **CAST**). There are no fixed fishing spots: the cast counts wherever you stand,
   as long as the float lands on a water layer. Sand, the pier or the boat → a friendly
   "missed" message and you reel back in.
4. A fish swims to the float and bites → the question appears automatically.
   Multiple choice (tap or `1–4` / `A–D`), true/false (`T` / `F`) or short answer (type + Enter).
5. Correct → the fish is caught. Wrong → it escapes and the right answer is shown.
6. Results screen → **Back to village** or **Play again** (fishing: **Fish again**). Finished attempts are saved for the teacher.
   Press **F** while waiting to reel in early; **🏡 Leave** abandons a quest (not saved).

### Staff LMS (`/teacher`)
- **Dashboard** — totals, quiz completion, recent attempts (live, also across tabs).
- **Schools** (super admin) — create and remove schools.
- **Classes** — classes per school with grade level and member counts.
- **Staff** (super admin, school admin) — teacher and school-admin accounts.
- **Questions** — question bank with three types: multiple choice (2–6 options),
  true/false, short answer (several accepted answers; forgiving matching of case, spaces,
  accents and punctuation; optional strict mode). Filters by type, grade, subject,
  curriculum, difficulty, source and "missing labels". Optional explanation shown after answering.
  Every question can be tried in the real student card.
- **Quizzes** — pick and order questions, shuffle, publish/draft, choose the activity map,
  assign to everyone / classes / students, **Preview** (plays the quiz on its map, nothing is saved).
- **Students** — add one by one or paste a whole class; each student has a unique username and password shown in the roster.
- **Reports** — per quiz (hardest questions first + most common wrong answer, per-student
  results), per student (accuracy by question type, quiz progress), every attempt with every
  answer, CSV export.

### Fishing rules (where fish may appear)
- Water = every layer the map definition lists as `water` / `shallow_water` / `deep_water`.
- Layers listed as `bridge` (piers) are walkable and **never** fishable, even over water.
- The painted-sand edge of shore tiles counts as sand.
- Objects drawn over the water (boat, canoe, rocks, house…) are checked pixel-precisely.
- Fish only use *open water* (water cells whose neighbours are water too, not under an
  object) and every swim path is checked, so a fish never crosses sand, a pier or the boat.
  Bridges also render above the fish layer as a second safety net.
- Add `?debug` to the URL to see the water mask, cast landing points, collision boxes and
  the player body (e.g. `/teacher/preview/quiz-sample-ocean?debug`).

To make another map fishable, list its layers in its `WorldMapDefinition`:

```ts
layers: {
    ground: "sand",
    shallow_water: "shallow_water",
    deep_water: "deep_water",
    bridge: "bridge",
},
spawn: { x: 456, y: 536, facing: "down" }, // optional, map pixels (fisherman’s pier)
```

and register the map in `src/game/world/maps/map-registry.ts`. Which map hosts an activity
is set in `src/game/activities/activity-registry.ts` (fishing → `beach`).

### Fishing animation
Six 64×64 Aseprite sets live in `public/assets/animations/player/fishing/` (`casting`,
`fishing_idle`, `fishing_hooked`, `fishing_roll`, `captured_fish`, `captured_no_fish`), each a
`*_animation.json` plus sheet. They are registered in `public/assets/data/assets.json` and
`src/game/common/assets.ts` (`ASSET_KEYS.PLAYER_FISHING_*`).

- Each state's animations are named `<state>_<down|back|side>`: `cast_*`, `fishing_idle_*`,
  `fishing_hooked_*`, `fishing_roll_*`, `captured_fish_*`, `captured_no_fish_*`.
- Frame 10 of `cast_*` is the splash (`FISHING_SHEET.splashFrame`).
- A miss throws `cast_miss_*`, derived from `cast_*` frames 0–9 (the bait flies but does not
  reach the water). The reel-back uses `fishing_roll_*`.
- `game-objects/player/player-fishing-animations.ts` creates the animations at boot;
  `game-objects/player/player.ts` exposes the state API (`castLine`, `playFishingIdle`,
  `playFishingBite`, `showCatch`, `reelIn`, `stopFishing`).

### Data
Everything is stored in the browser. Keys in `localStorage`:
`learning-world.lms.schools.v1`, `learning-world.lms.classes.v1`, `learning-world.lms.staff.v1`,
`learning-world.lms.students.v1`, `learning-world.lms.quizzes.v1`, `learning-world.lms.questions.v1`,
`learning-world.lms.attempts.v1` (results), and the one-time migration flag `learning-world.lms.migration.v2`.
The signed-in staff member and student live in `sessionStorage` (`learning-world.staff-session.v1`,
`learning-world.student-session.v1`).
Data from before the roles update is migrated once on load (legacy students go to the first seeded
school, `sample-*` questions and quizzes become global). All access goes through
`src/lms/storage/local-collection.ts` and the repositories in `src/lms/repositories/`, so a
real backend can replace them without touching the UI. Quiz rooms from the first prototype
(`learning-world.rooms.v1`) are imported automatically.

### Architecture
- `src/quiz/` — activity-agnostic quiz domain: question types, grading, `QuizSession`, sample bank.
- `src/lms/` — teacher data: types, role scope rules (`access.ts`), storage, repositories,
  staff/student sessions, migrations, report/CSV services, React hooks, seed.
- `src/game/` — Phaser game:
  - `scenes/` (map chosen per run, travel = fade + `scene.restart`), `world/` (maps, layers),
    `world/water/` (water grid + surface probe + debug overlay),
  - `activities/` (activity interface + registry), `activities/fishing/` (state machine,
    `cast/`, `fish/`, `effects/`, config, messages),
  - `game-objects/player/` (player + fishing animations), `components/input/`, `systems/`, `config/`.
- `src/components/` — `student/` (game screen, quest board, question cards), `teacher/`
  (shell, dashboard, organisation, questions, quizzes, students, reports, preview,
  classification fields), `staff/` (login, route gate), `ui/` (shared primitives).
- `src/app/` — routes: `/`, `/login`, `/student`, `/student/play`, `/teacher/*`,
  `/teacher/preview/[quizId]`.

Tests: `npm test` (quiz session, grading, question validation, the water model — including the
real `beach_map.json` — LMS reports and role scope).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
