import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'cbt.sqlite');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

const TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const TOKEN_ROTATION_INTERVAL_MS = 5 * 60 * 1000;

export function generateRandomExamToken(length = 6): string {
  let token = '';
  for (let i = 0; i < length; i += 1) {
    token += TOKEN_ALPHABET[crypto.randomInt(0, TOKEN_ALPHABET.length)];
  }
  return token;
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nama TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'guru', 'pengawas', 'siswa')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nama_mapel TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      judul_ujian TEXT NOT NULL,
      durasi_menit INTEGER NOT NULL,
      waktu_mulai TEXT NOT NULL,
      waktu_selesai TEXT NOT NULL,
      status_acak_soal INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      pertanyaan TEXT NOT NULL,
      gambar_soal TEXT,
      opsi_a TEXT NOT NULL,
      opsi_b TEXT NOT NULL,
      opsi_c TEXT NOT NULL,
      opsi_d TEXT NOT NULL,
      kunci_jawaban TEXT NOT NULL CHECK(kunci_jawaban IN ('A', 'B', 'C', 'D')),
      bobot_nilai REAL NOT NULL DEFAULT 20,
      tingkat_kesukaran TEXT NOT NULL DEFAULT 'sedang' CHECK(tingkat_kesukaran IN ('mudah', 'sedang', 'sulit')),
      topik TEXT NOT NULL DEFAULT '',
      pembahasan TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      exam_id INTEGER,
      judul_materi TEXT NOT NULL,
      ringkasan TEXT NOT NULL DEFAULT '',
      isi_materi TEXT NOT NULL,
      gambar_materi TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS exam_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      jawaban_siswa TEXT CHECK(jawaban_siswa IN ('A', 'B', 'C', 'D') OR jawaban_siswa IS NULL),
      is_ragu INTEGER NOT NULL DEFAULT 0,
      UNIQUE(exam_id, user_id, question_id),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exam_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      total_skor REAL NOT NULL DEFAULT 0,
      waktu_mulai_kerja TEXT NOT NULL,
      waktu_selesai_kerja TEXT,
      status_ujian TEXT NOT NULL CHECK(status_ujian IN ('sedang_mengerjakan', 'selesai')),
      question_order TEXT,
      tab_switches INTEGER NOT NULL DEFAULT 0,
      is_locked INTEGER NOT NULL DEFAULT 0,
      proctor_note TEXT NOT NULL DEFAULT '',
      UNIQUE(exam_id, user_id),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS proctor_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      wajib_pengawas INTEGER NOT NULL DEFAULT 0,
      batas_keluar_tab INTEGER NOT NULL DEFAULT 3,
      auto_kunci_pelanggaran INTEGER NOT NULL DEFAULT 1,
      izinkan_pengawas_reset INTEGER NOT NULL DEFAULT 1,
      jeda_antar_ujian_menit INTEGER NOT NULL DEFAULT 15
    );

    CREATE TABLE IF NOT EXISTS exam_proctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      catatan_tugas TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(exam_id, user_id),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exam_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      proctor_id INTEGER,
      jenis TEXT NOT NULL CHECK(jenis IN ('tab_switch', 'warning', 'locked', 'unlocked', 'force_submit', 'note')),
      keterangan TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (proctor_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS proctor_roster (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guru_user_id INTEGER NOT NULL UNIQUE,
      kode_pengawas TEXT NOT NULL DEFAULT '',
      ruang_tugas TEXT NOT NULL DEFAULT '',
      status_aktif INTEGER NOT NULL DEFAULT 1,
      keterangan TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (guru_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exam_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kode_sesi TEXT NOT NULL UNIQUE,
      nama_sesi TEXT NOT NULL,
      jam_mulai TEXT NOT NULL,
      jam_selesai TEXT NOT NULL,
      ruang TEXT NOT NULL DEFAULT '',
      kuota INTEGER NOT NULL DEFAULT 30,
      keterangan TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_exam_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      session_id INTEGER,
      nomor_peserta TEXT NOT NULL UNIQUE,
      kelas_program TEXT NOT NULL DEFAULT 'Paket C',
      ruang_ujian TEXT NOT NULL DEFAULT '',
      nomor_meja TEXT NOT NULL DEFAULT '',
      status_kartu TEXT NOT NULL DEFAULT 'aktif' CHECK(status_kartu IN ('aktif', 'ditangguhkan')),
      catatan TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (session_id) REFERENCES exam_sessions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS paket_subject_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      paket TEXT NOT NULL CHECK(paket IN ('Paket A', 'Paket B', 'Paket C')),
      subject_id INTEGER NOT NULL,
      token_ujian TEXT NOT NULL,
      window_index INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      UNIQUE(paket, subject_id),
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );
  `);

  // Migrate pre-existing users table to allow 'pengawas' role in CHECK constraint
  const usersSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    .get() as { sql: string } | undefined;
  if (usersSchema && !usersSchema.sql.includes("'pengawas'")) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          nama TEXT NOT NULL,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'guru', 'pengawas', 'siswa')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO users_new (id, nama, username, password_hash, role, created_at)
        SELECT id, nama, username, password_hash, role, created_at FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
    })();
    db.pragma('foreign_keys = ON');
  }

  // Ensure new columns exist on pre-existing databases
  const questionCols = (
    db.prepare('PRAGMA table_info(questions)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!questionCols.includes('gambar_soal')) {
    db.exec('ALTER TABLE questions ADD COLUMN gambar_soal TEXT');
  }
  if (!questionCols.includes('tingkat_kesukaran')) {
    db.exec("ALTER TABLE questions ADD COLUMN tingkat_kesukaran TEXT NOT NULL DEFAULT 'sedang'");
  }
  if (!questionCols.includes('topik')) {
    db.exec("ALTER TABLE questions ADD COLUMN topik TEXT NOT NULL DEFAULT ''");
  }
  if (!questionCols.includes('pembahasan')) {
    db.exec("ALTER TABLE questions ADD COLUMN pembahasan TEXT NOT NULL DEFAULT ''");
  }
  if (!questionCols.includes('tingkatan_paket')) {
    db.exec("ALTER TABLE questions ADD COLUMN tingkatan_paket TEXT NOT NULL DEFAULT 'ALL'");
  }

  const resultCols = (
    db.prepare('PRAGMA table_info(exam_results)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!resultCols.includes('tab_switches')) {
    db.exec('ALTER TABLE exam_results ADD COLUMN tab_switches INTEGER NOT NULL DEFAULT 0');
  }
  if (!resultCols.includes('is_locked')) {
    db.exec('ALTER TABLE exam_results ADD COLUMN is_locked INTEGER NOT NULL DEFAULT 0');
  }
  if (!resultCols.includes('proctor_note')) {
    db.exec("ALTER TABLE exam_results ADD COLUMN proctor_note TEXT NOT NULL DEFAULT ''");
  }
  if (!resultCols.includes('token_verified')) {
    db.exec("ALTER TABLE exam_results ADD COLUMN token_verified TEXT NOT NULL DEFAULT ''");
  }

  const examCols = (
    db.prepare('PRAGMA table_info(exams)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!examCols.includes('session_id')) {
    db.exec('ALTER TABLE exams ADD COLUMN session_id INTEGER REFERENCES exam_sessions(id) ON DELETE SET NULL');
  }
  if (!examCols.includes('target_paket')) {
    db.exec("ALTER TABLE exams ADD COLUMN target_paket TEXT NOT NULL DEFAULT 'ALL'");
  }
  if (!examCols.includes('wajib_token')) {
    db.exec('ALTER TABLE exams ADD COLUMN wajib_token INTEGER NOT NULL DEFAULT 1');
  }
  if (!examCols.includes('token_ujian')) {
    db.exec("ALTER TABLE exams ADD COLUMN token_ujian TEXT NOT NULL DEFAULT ''");
  }
  if (!examCols.includes('token_updated_at')) {
    db.exec('ALTER TABLE exams ADD COLUMN token_updated_at TEXT');
  }

  const materialCols = (
    db.prepare('PRAGMA table_info(materials)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!materialCols.includes('target_paket')) {
    db.exec("ALTER TABLE materials ADD COLUMN target_paket TEXT NOT NULL DEFAULT 'ALL'");
  }

  // Backfill random tokens for any existing exams that do not have one yet
  const examsWithoutToken = db
    .prepare("SELECT id FROM exams WHERE token_ujian IS NULL OR token_ujian = ''")
    .all() as Array<{ id: number }>;
  if (examsWithoutToken.length > 0) {
    const nowIso = new Date().toISOString();
    const updateTokenStmt = db.prepare(
      'UPDATE exams SET token_ujian = ?, token_updated_at = ? WHERE id = ?'
    );
    for (const ex of examsWithoutToken) {
      updateTokenStmt.run(generateRandomExamToken(), nowIso, ex.id);
    }
  }

  const userCols = (
    db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!userCols.includes('paket')) {
    db.exec("ALTER TABLE users ADD COLUMN paket TEXT NOT NULL DEFAULT ''");
  }
  if (!userCols.includes('foto_siswa')) {
    db.exec('ALTER TABLE users ADD COLUMN foto_siswa TEXT');
  }
  if (!userCols.includes('nisn')) {
    db.exec("ALTER TABLE users ADD COLUMN nisn TEXT NOT NULL DEFAULT ''");
  }
  if (!userCols.includes('tempat_lahir')) {
    db.exec("ALTER TABLE users ADD COLUMN tempat_lahir TEXT NOT NULL DEFAULT ''");
  }
  if (!userCols.includes('tanggal_lahir')) {
    db.exec("ALTER TABLE users ADD COLUMN tanggal_lahir TEXT NOT NULL DEFAULT ''");
  }
  if (!userCols.includes('jenis_kelamin')) {
    db.exec("ALTER TABLE users ADD COLUMN jenis_kelamin TEXT NOT NULL DEFAULT ''");
  }

  const cardCols = (
    db.prepare('PRAGMA table_info(student_exam_cards)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!cardCols.includes('foto_siswa')) {
    db.exec('ALTER TABLE student_exam_cards ADD COLUMN foto_siswa TEXT');
  }

  // Ensure singleton proctor_settings row exists
  db.prepare(
    `INSERT OR IGNORE INTO proctor_settings
     (id, wajib_pengawas, batas_keluar_tab, auto_kunci_pelanggaran, izinkan_pengawas_reset, jeda_antar_ujian_menit)
     VALUES (1, 0, 3, 1, 1, 15)`
  ).run();

  const userCountRow = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (userCountRow.count === 0) {
    seedInitialData();
  } else {
    const materialCountRow = db
      .prepare('SELECT COUNT(*) as count FROM materials')
      .get() as { count: number };
    if (materialCountRow.count === 0) {
      seedSampleMaterials();
    }
    const proctorRow = db
      .prepare("SELECT id FROM users WHERE role = 'pengawas' LIMIT 1")
      .get() as { id: number } | undefined;
    if (!proctorRow) {
      const existingUsername = db
        .prepare("SELECT id FROM users WHERE username = 'pengawas'")
        .get();
      if (!existingUsername) {
        db.prepare('INSERT INTO users (nama, username, password_hash, role) VALUES (?, ?, ?, ?)').run(
          'Hendra Wijaya (Pengawas)',
          'pengawas',
          hashPassword('pengawas123'),
          'pengawas'
        );
      }
    }
  }

  seedSessionsProctorsAndCards();
}

function seedSessionsProctorsAndCards(): void {
  const sessionCount = (db.prepare('SELECT COUNT(*) as c FROM exam_sessions').get() as { c: number }).c;
  if (sessionCount === 0) {
    const insSession = db.prepare(
      `INSERT INTO exam_sessions (kode_sesi, nama_sesi, jam_mulai, jam_selesai, ruang, kuota, keterangan, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    );
    insSession.run('SESI-1', 'Sesi 1 — Pagi', '07:30', '09:30', 'Lab Komputer 1', 30, 'Gelombang pagi utama');
    insSession.run('SESI-2', 'Sesi 2 — Siang', '10:00', '12:00', 'Lab Komputer 1', 30, 'Gelombang siang');
    insSession.run('SESI-3', 'Sesi 3 — Sore', '13:30', '15:30', 'Lab Komputer 2', 25, 'Gelombang sore');
  }

  const rosterCount = (db.prepare('SELECT COUNT(*) as c FROM proctor_roster').get() as { c: number }).c;
  if (rosterCount === 0) {
    const guru = db
      .prepare("SELECT id FROM users WHERE role = 'guru' ORDER BY id ASC LIMIT 1")
      .get() as { id: number } | undefined;
    if (guru) {
      db.prepare(
        `INSERT OR IGNORE INTO proctor_roster (guru_user_id, kode_pengawas, ruang_tugas, status_aktif, keterangan)
         VALUES (?, ?, ?, 1, ?)`
      ).run(guru.id, 'PGW-G01', 'Lab Komputer 1', 'Pengawas utama dari tenaga pendidik');
    }
  }

  // Ensure default seeded student has Paket C metadata & sample Paket A / Paket B students exist when fresh
  db.prepare(
    `UPDATE users
     SET paket = 'Paket C',
         nisn = CASE WHEN nisn = '' THEN '0071234501' ELSE nisn END,
         tempat_lahir = CASE WHEN tempat_lahir = '' THEN 'Jakarta' ELSE tempat_lahir END,
         tanggal_lahir = CASE WHEN tanggal_lahir = '' THEN '2007-04-12' ELSE tanggal_lahir END,
         jenis_kelamin = CASE WHEN jenis_kelamin = '' THEN 'P' ELSE jenis_kelamin END
     WHERE username = 'siswa' AND role = 'siswa' AND paket = ''`
  ).run();

  const totalStudents = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'siswa'").get() as { c: number }
  ).c;

  if (totalStudents <= 1) {
    const sessions = db
      .prepare('SELECT id, ruang FROM exam_sessions ORDER BY id ASC')
      .all() as Array<{ id: number; ruang: string }>;
    const firstSess = sessions[0];
    const secondSess = sessions[1] ?? sessions[0];

    const insertExtraStudent = db.prepare(
      `INSERT OR IGNORE INTO users
       (nama, username, password_hash, role, paket, nisn, tempat_lahir, tanggal_lahir, jenis_kelamin)
       VALUES (?, ?, ?, 'siswa', ?, ?, ?, ?, ?)`
    );
    const insertCard = db.prepare(
      `INSERT OR IGNORE INTO student_exam_cards
       (user_id, session_id, nomor_peserta, kelas_program, ruang_ujian, nomor_meja, status_kartu, catatan)
       VALUES (?, ?, ?, ?, ?, ?, 'aktif', ?)`
    );

    insertExtraStudent.run(
      'Ahmad Fauzi',
      'siswa_paketa',
      hashPassword('siswa123'),
      'Paket A',
      '0121234502',
      'Jakarta',
      '2012-06-18',
      'L'
    );
    const paketAUser = db
      .prepare("SELECT id FROM users WHERE username = 'siswa_paketa'")
      .get() as { id: number } | undefined;
    if (paketAUser) {
      insertCard.run(
        paketAUser.id,
        firstSess?.id ?? null,
        '2026-PKBM-0002',
        'Paket A',
        firstSess?.ruang || 'Lab Komputer 1',
        'PC-02',
        'Harap hadir 15 menit sebelum sesi dimulai'
      );
    }

    insertExtraStudent.run(
      'Dewi Lestari',
      'siswa_paketb',
      hashPassword('siswa123'),
      'Paket B',
      '0091234503',
      'Tangerang',
      '2009-09-25',
      'P'
    );
    const paketBUser = db
      .prepare("SELECT id FROM users WHERE username = 'siswa_paketb'")
      .get() as { id: number } | undefined;
    if (paketBUser) {
      insertCard.run(
        paketBUser.id,
        secondSess?.id ?? null,
        '2026-PKBM-0003',
        'Paket B',
        secondSess?.ruang || 'Lab Komputer 1',
        'PC-03',
        'Harap hadir 15 menit sebelum sesi dimulai'
      );
    }
  }

  const cardCount = (db.prepare('SELECT COUNT(*) as c FROM student_exam_cards').get() as { c: number }).c;
  if (cardCount === 0) {
    const firstSession = db
      .prepare('SELECT id, ruang FROM exam_sessions ORDER BY id ASC LIMIT 1')
      .get() as { id: number; ruang: string } | undefined;
    const siswa = db
      .prepare("SELECT id FROM users WHERE role = 'siswa' ORDER BY id ASC LIMIT 1")
      .get() as { id: number } | undefined;
    if (siswa) {
      db.prepare(
        `INSERT OR IGNORE INTO student_exam_cards
         (user_id, session_id, nomor_peserta, kelas_program, ruang_ujian, nomor_meja, status_kartu, catatan)
         VALUES (?, ?, ?, ?, ?, ?, 'aktif', ?)`
      ).run(
        siswa.id,
        firstSession?.id ?? null,
        '2026-PKBM-0001',
        'Paket C',
        firstSession?.ruang || 'Lab Komputer 1',
        'PC-01',
        'Harap hadir 15 menit sebelum sesi dimulai'
      );
    }
  }
}

function seedSampleMaterials(): void {
  const mathSubject = db
    .prepare("SELECT id FROM subjects WHERE nama_mapel = 'Matematika' LIMIT 1")
    .get() as { id: number } | undefined;
  const mathExam = db
    .prepare('SELECT id FROM exams ORDER BY id ASC LIMIT 1')
    .get() as { id: number } | undefined;

  if (mathSubject) {
    db.prepare(
      `INSERT INTO materials (subject_id, exam_id, judul_materi, ringkasan, isi_materi)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      mathSubject.id,
      mathExam?.id ?? null,
      'Ringkasan Persamaan Linear, Teorema Pythagoras, dan Statistika Dasar',
      'Panduan konsep inti sebelum mengerjakan Penilaian Tengah Semester Matematika.',
      `1. Persamaan Linear Satu Variabel (PLSV)\nBentuk umum ax + b = c diselesaikan dengan memindahkan konstanta ke ruas berlawanan lalu membagi dengan koefisien a.\n\n2. Teorema Pythagoras\nPada segitiga siku-siku dengan sisi siku-siku a dan b serta sisi miring c, berlaku c² = a² + b².\n\n3. Rata-rata (Mean) & Aritmetika Sosial\nMean diperoleh dari jumlah seluruh nilai dibagi banyaknya data. Untuk diskon p%, harga bayar adalah (100% - p%) × harga awal.`
    );
  }
}

function seedInitialData(): void {
  const insertUser = db.prepare(
    'INSERT INTO users (nama, username, password_hash, role) VALUES (?, ?, ?, ?)'
  );
  const insertSubject = db.prepare('INSERT INTO subjects (nama_mapel) VALUES (?)');
  const insertExam = db.prepare(
    'INSERT INTO exams (subject_id, judul_ujian, durasi_menit, waktu_mulai, waktu_selesai, status_acak_soal, target_paket, wajib_token, token_ujian, token_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertQuestion = db.prepare(
    'INSERT INTO questions (exam_id, pertanyaan, gambar_soal, opsi_a, opsi_b, opsi_c, opsi_d, kunci_jawaban, bobot_nilai, tingkat_kesukaran, topik, pembahasan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );

  const runSeed = db.transaction(() => {
    // Akun awal: Admin, Guru, Pengawas, dan Siswa
    insertUser.run('Administrator CBT', 'admin', hashPassword('admin123'), 'admin');
    insertUser.run('Budi Santoso, S.Pd.', 'guru', hashPassword('guru123'), 'guru');
    insertUser.run('Hendra Wijaya (Pengawas)', 'pengawas', hashPassword('pengawas123'), 'pengawas');
    insertUser.run('Siti Aminah', 'siswa', hashPassword('siswa123'), 'siswa');

    const mathId = Number(insertSubject.run('Matematika').lastInsertRowid);
    const indoId = Number(insertSubject.run('Bahasa Indonesia').lastInsertRowid);
    insertSubject.run('Ilmu Pengetahuan Alam');

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const startWindow = new Date(now - 24 * 60 * 60 * 1000).toISOString();
    const endWindow = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();

    const examMathId = Number(
      insertExam.run(
        mathId,
        'Penilaian Tengah Semester — Matematika',
        45,
        startWindow,
        endWindow,
        1,
        'ALL',
        1,
        generateRandomExamToken(),
        nowIso
      ).lastInsertRowid
    );

    const sampleQuestions = [
      {
        pertanyaan: 'Jika 3x + 7 = 22, maka nilai dari 2x - 1 adalah...',
        opsi_a: '7',
        opsi_b: '9',
        opsi_c: '11',
        opsi_d: '13',
        kunci_jawaban: 'B',
        bobot_nilai: 20,
        tingkat_kesukaran: 'mudah',
        topik: 'Aljabar',
        pembahasan: '3x = 22 - 7 = 15, maka x = 5. Sehingga 2(5) - 1 = 9.',
      },
      {
        pertanyaan: 'Sebuah segitiga siku-siku memiliki panjang sisi alas 12 cm dan tinggi 5 cm. Panjang sisi miring segitiga tersebut adalah...',
        opsi_a: '13 cm',
        opsi_b: '14 cm',
        opsi_c: '15 cm',
        opsi_d: '17 cm',
        kunci_jawaban: 'A',
        bobot_nilai: 20,
        tingkat_kesukaran: 'mudah',
        topik: 'Geometri',
        pembahasan: 'c = √(12² + 5²) = √(144 + 25) = √169 = 13 cm.',
      },
      {
        pertanyaan: 'Nilai rata-rata dari data: 70, 80, 85, 75, dan 90 adalah...',
        opsi_a: '78',
        opsi_b: '79',
        opsi_c: '80',
        opsi_d: '82',
        kunci_jawaban: 'C',
        bobot_nilai: 20,
        tingkat_kesukaran: 'mudah',
        topik: 'Statistika',
        pembahasan: 'Jumlah data = 400, dibagi 5 data = 80.',
      },
      {
        pertanyaan: 'Sebuah toko memberikan diskon 20% untuk sebuah buku seharga Rp75.000. Harga yang harus dibayar pembeli adalah...',
        opsi_a: 'Rp55.000',
        opsi_b: 'Rp60.000',
        opsi_c: 'Rp62.500',
        opsi_d: 'Rp65.000',
        kunci_jawaban: 'B',
        bobot_nilai: 20,
        tingkat_kesukaran: 'sedang',
        topik: 'Aritmetika Sosial',
        pembahasan: 'Diskon = 20% × 75.000 = 15.000. Harga bayar = 75.000 - 15.000 = Rp60.000.',
      },
      {
        pertanyaan: 'Hasil dari √144 + 3² × 2 adalah...',
        opsi_a: '24',
        opsi_b: '28',
        opsi_c: '30',
        opsi_d: '36',
        kunci_jawaban: 'C',
        bobot_nilai: 20,
        tingkat_kesukaran: 'sedang',
        topik: 'Operasi Bilangan',
        pembahasan: '√144 = 12, 3² × 2 = 9 × 2 = 18. Jadi 12 + 18 = 30.',
      },
    ];

    for (const q of sampleQuestions) {
      insertQuestion.run(
        examMathId,
        q.pertanyaan,
        null,
        q.opsi_a,
        q.opsi_b,
        q.opsi_c,
        q.opsi_d,
        q.kunci_jawaban,
        q.bobot_nilai,
        q.tingkat_kesukaran,
        q.topik,
        q.pembahasan
      );
    }

    const examIndoId = Number(
      insertExam.run(
        indoId,
        'Kuis Pemahaman Bacaan — Bahasa Indonesia',
        20,
        startWindow,
        endWindow,
        0,
        'ALL',
        1,
        generateRandomExamToken(),
        new Date().toISOString()
      ).lastInsertRowid
    );

    insertQuestion.run(
      examIndoId,
      'Kalimat utama dalam sebuah paragraf deduktif terletak pada bagian...',
      null,
      'Awal paragraf',
      'Tengah paragraf',
      'Akhir paragraf',
      'Seluruh kalimat paragraf',
      'A',
      50,
      'mudah',
      'Struktur Paragraf',
      'Paragraf deduktif diawali kalimat utama di awal paragraf lalu diikuti kalimat penjelas.'
    );
    insertQuestion.run(
      examIndoId,
      'Penulisan kata baku yang sesuai dengan kaidah EYD V adalah...',
      null,
      'Apotik dan praktek',
      'Apotek dan praktik',
      'Apotek dan praktek',
      'Apotik dan praktik',
      'B',
      50,
      'mudah',
      'Kata Baku',
      'Bentuk baku menurut KBBI adalah apotek dan praktik.'
    );
  });

  runSeed();
  seedSampleMaterials();
}
