export interface PhpFileEntry {
  path: string;
  label: string;
  language: 'sql' | 'php';
  content: string;
}

export const MYSQL_SCHEMA_SQL = `-- ============================================================================
-- Skema Database MySQL: Aplikasi Ujian Online (CBT)
-- Engine: InnoDB | Charset: utf8mb4
-- ============================================================================

CREATE DATABASE IF NOT EXISTS cbt_online CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE cbt_online;

-- 1. Tabel users
CREATE TABLE users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama VARCHAR(120) NOT NULL,
  username VARCHAR(60) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'guru', 'siswa') NOT NULL DEFAULT 'siswa',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Tabel subjects
CREATE TABLE subjects (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama_mapel VARCHAR(120) NOT NULL UNIQUE
) ENGINE=InnoDB;

-- 3. Tabel exams
CREATE TABLE exams (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  subject_id INT UNSIGNED NOT NULL,
  judul_ujian VARCHAR(180) NOT NULL,
  durasi_menit INT UNSIGNED NOT NULL,
  waktu_mulai DATETIME NOT NULL,
  waktu_selesai DATETIME NOT NULL,
  status_acak_soal TINYINT(1) NOT NULL DEFAULT 1,
  CONSTRAINT fk_exams_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 4. Tabel questions
CREATE TABLE questions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exam_id INT UNSIGNED NOT NULL,
  pertanyaan TEXT NOT NULL,
  opsi_a TEXT NOT NULL,
  opsi_b TEXT NOT NULL,
  opsi_c TEXT NOT NULL,
  opsi_d TEXT NOT NULL,
  kunci_jawaban ENUM('A', 'B', 'C', 'D') NOT NULL,
  bobot_nilai DECIMAL(5,2) NOT NULL DEFAULT 20.00,
  CONSTRAINT fk_questions_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 5. Tabel exam_answers
CREATE TABLE exam_answers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exam_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  question_id INT UNSIGNED NOT NULL,
  jawaban_siswa ENUM('A', 'B', 'C', 'D') NULL,
  is_ragu TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_answer_attempt (exam_id, user_id, question_id),
  CONSTRAINT fk_answers_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
  CONSTRAINT fk_answers_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_answers_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 6. Tabel exam_results
CREATE TABLE exam_results (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exam_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  total_skor DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  waktu_mulai_kerja DATETIME NOT NULL,
  waktu_selesai_kerja DATETIME NULL,
  status_ujian ENUM('sedang_mengerjakan', 'selesai') NOT NULL DEFAULT 'sedang_mengerjakan',
  UNIQUE KEY uq_result_attempt (exam_id, user_id),
  CONSTRAINT fk_results_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
  CONSTRAINT fk_results_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================================
-- Data Dummy Awal (1 Admin/Guru, 1 Siswa, 1 Mapel, 1 Ujian, 5 Soal)
-- Password akun demo: 'guru123' dan 'siswa123' (hashed via PHP password_hash)
-- ============================================================================

INSERT INTO users (nama, username, password_hash, role) VALUES
('Budi Santoso, S.Pd.', 'guru', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'guru'),
('Siti Aminah', 'siswa', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'siswa');

INSERT INTO subjects (nama_mapel) VALUES ('Matematika');

INSERT INTO exams (subject_id, judul_ujian, durasi_menit, waktu_mulai, waktu_selesai, status_acak_soal)
VALUES (1, 'Penilaian Tengah Semester - Matematika', 45, NOW(), DATE_ADD(NOW(), INTERVAL 7 DAY), 1);

INSERT INTO questions (exam_id, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, kunci_jawaban, bobot_nilai) VALUES
(1, 'Jika 3x + 7 = 22, maka nilai dari 2x - 1 adalah...', '7', '9', '11', '13', 'B', 20.00),
(1, 'Sebuah segitiga siku-siku memiliki alas 12 cm dan tinggi 5 cm. Sisi miringnya adalah...', '13 cm', '14 cm', '15 cm', '17 cm', 'A', 20.00),
(1, 'Nilai rata-rata dari data 70, 80, 85, 75, dan 90 adalah...', '78', '79', '80', '82', 'C', 20.00),
(1, 'Diskon 20% untuk buku seharga Rp75.000 menghasilkan harga bayar sebesar...', 'Rp55.000', 'Rp60.000', 'Rp62.500', 'Rp65.000', 'B', 20.00),
(1, 'Hasil dari akar(144) + 3^2 x 2 adalah...', '24', '28', '30', '36', 'C', 20.00);
`;

export const PHP_PROJECT_FILES: PhpFileEntry[] = [
  {
    path: 'database_cbt.sql',
    label: 'Skema SQL & Data Dummy',
    language: 'sql',
    content: MYSQL_SCHEMA_SQL,
  },
  {
    path: 'config/database.php',
    label: 'Koneksi PDO MySQL',
    language: 'php',
    content: `<?php
// config/database.php
declare(strict_types=1);

$host = getenv('DB_HOST') ?: '127.0.0.1';
$db   = getenv('DB_NAME') ?: 'cbt_online';
$user = getenv('DB_USER') ?: 'root';
$pass = getenv('DB_PASS') ?: '';

$dsn = "mysql:host={$host};dbname={$db};charset=utf8mb4";
$options = [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES   => false,
];

try {
    $pdo = new PDO($dsn, $user, $pass, $options);
} catch (PDOException $e) {
    http_response_code(500);
    exit('Koneksi database gagal.');
}
`,
  },
  {
    path: 'auth/session.php',
    label: 'Proteksi Session & Role',
    language: 'php',
    content: `<?php
// auth/session.php
declare(strict_types=1);

if (session_status() === PHP_SESSION_NONE) {
    session_set_cookie_params([
        'httponly' => true,
        'samesite' => 'Lax',
        'secure'   => isset($_SERVER['HTTPS']),
    ]);
    session_start();
}

function require_role(array $roles): array {
    if (empty($_SESSION['user']) || !in_array($_SESSION['user']['role'], $roles, true)) {
        header('Location: /auth/login.php');
        exit;
    }
    return $_SESSION['user'];
}
`,
  },
  {
    path: 'auth/login.php',
    label: 'Halaman & Proses Login',
    language: 'php',
    content: `<?php
// auth/login.php
declare(strict_types=1);
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/session.php';

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $username = trim($_POST['username'] ?? '');
    $password = $_POST['password'] ?? '';

    $stmt = $pdo->prepare('SELECT id, nama, username, password_hash, role FROM users WHERE username = ? LIMIT 1');
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if ($user && password_verify($password, $user['password_hash'])) {
        session_regenerate_id(true);
        $_SESSION['user'] = [
            'id'       => (int) $user['id'],
            'nama'     => $user['nama'],
            'username' => $user['username'],
            'role'     => $user['role'],
        ];
        $target = ($user['role'] === 'siswa') ? '/siswa/dashboard.php' : '/admin/dashboard.php';
        header("Location: {$target}");
        exit;
    }
    $error = 'Username atau kata sandi salah.';
}
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <title>Masuk — CBT Online</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
</head>
<body class="bg-light d-flex align-items-center min-vh-100">
  <div class="container" style="max-width: 420px;">
    <div class="card shadow-sm border-0 p-4">
      <h4 class="mb-3 fw-bold">Masuk Aplikasi CBT</h4>
      <?php if ($error): ?>
        <div class="alert alert-danger py-2"><?= htmlspecialchars($error, ENT_QUOTES, 'UTF-8') ?></div>
      <?php endif; ?>
      <form method="post">
        <div class="mb-3">
          <label class="form-label">Username</label>
          <input type="text" name="username" class="form-control" required>
        </div>
        <div class="mb-3">
          <label class="form-label">Kata Sandi</label>
          <input type="password" name="password" class="form-control" required>
        </div>
        <button type="submit" class="btn btn-primary w-100">Masuk</button>
      </form>
    </div>
  </div>
</body>
</html>
`,
  },
  {
    path: 'siswa/simpan_jawaban.php',
    label: 'AJAX Auto-Save Jawaban',
    language: 'php',
    content: `<?php
// siswa/simpan_jawaban.php
declare(strict_types=1);
header('Content-Type: application/json');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';

$user = require_role(['siswa']);
$input = json_decode(file_get_contents('php://input'), true);

$examId     = (int) ($input['exam_id'] ?? 0);
$questionId = (int) ($input['question_id'] ?? 0);
$jawaban    = $input['jawaban_siswa'] ?? null;
$isRagu     = !empty($input['is_ragu']) ? 1 : 0;

if (!in_array($jawaban, ['A', 'B', 'C', 'D', null], true)) {
    http_response_code(400);
    echo json_encode(['error' => 'Pilihan jawaban tidak valid']);
    exit;
}

// Validasi timer server-side
$stmt = $pdo->prepare('
    SELECT r.waktu_mulai_kerja, r.status_ujian, e.durasi_menit, e.waktu_selesai
    FROM exam_results r
    JOIN exams e ON e.id = r.exam_id
    WHERE r.exam_id = ? AND r.user_id = ?
    LIMIT 1
');
$stmt->execute([$examId, $user['id']]);
$attempt = $stmt->fetch();

if (!$attempt || $attempt['status_ujian'] !== 'sedang_mengerjakan') {
    http_response_code(403);
    echo json_encode(['error' => 'Sesi ujian sudah ditutup']);
    exit;
}

$deadline = min(
    strtotime($attempt['waktu_mulai_kerja']) + ((int) $attempt['durasi_menit'] * 60),
    strtotime($attempt['waktu_selesai'])
);
if (time() > $deadline) {
    http_response_code(409);
    echo json_encode(['expired' => true, 'error' => 'Waktu ujian habis']);
    exit;
}

$upsert = $pdo->prepare('
    INSERT INTO exam_answers (exam_id, user_id, question_id, jawaban_siswa, is_ragu)
    VALUES (?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      jawaban_siswa = VALUES(jawaban_siswa),
      is_ragu = VALUES(is_ragu)
');
$upsert->execute([$examId, $user['id'], $questionId, $jawaban, $isRagu]);

echo json_encode(['saved' => true, 'sisa_detik' => max(0, $deadline - time())]);
`,
  },
  {
    path: 'siswa/selesai_ujian.php',
    label: 'Hitung Skor & Selesai Ujian',
    language: 'php',
    content: `<?php
// siswa/selesai_ujian.php
declare(strict_types=1);
header('Content-Type: application/json');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';

$user = require_role(['siswa']);
$input = json_decode(file_get_contents('php://input'), true);
$examId = (int) ($input['exam_id'] ?? 0);

$scoreStmt = $pdo->prepare('
    SELECT
      COALESCE(SUM(CASE WHEN a.jawaban_siswa = q.kunci_jawaban THEN q.bobot_nilai ELSE 0 END), 0) AS earned,
      COALESCE(SUM(q.bobot_nilai), 0) AS max_bobot
    FROM questions q
    LEFT JOIN exam_answers a
      ON a.question_id = q.id AND a.exam_id = q.exam_id AND a.user_id = ?
    WHERE q.exam_id = ?
');
$scoreStmt->execute([$user['id'], $examId]);
$row = $scoreStmt->fetch();

$maxBobot = (float) ($row['max_bobot'] ?? 0);
$skor = $maxBobot > 0 ? round(((float) $row['earned'] / $maxBobot) * 100, 1) : 0.0;

$finishStmt = $pdo->prepare("
    UPDATE exam_results
    SET total_skor = ?, waktu_selesai_kerja = NOW(), status_ujian = 'selesai'
    WHERE exam_id = ? AND user_id = ?
");
$finishStmt->execute([$skor, $examId, $user['id']]);

echo json_encode(['status' => 'selesai', 'total_skor' => $skor]);
`,
  },
];
