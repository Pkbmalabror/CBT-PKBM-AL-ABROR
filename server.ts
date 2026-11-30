import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  db,
  generateRandomExamToken,
  hashPassword,
  initDatabase,
  TOKEN_ROTATION_INTERVAL_MS,
  verifyPassword,
} from './server/db.ts';
import {
  type AuthenticatedRequest,
  type AuthUser,
  createSessionToken,
  requireAuth,
  requireRole,
} from './server/auth.ts';
import { PHP_PROJECT_FILES } from './server/phpMysqlBundle.ts';

initDatabase();

const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '5mb' }));

interface ExamRow {
  id: number;
  subject_id: number;
  session_id: number | null;
  judul_ujian: string;
  durasi_menit: number;
  waktu_mulai: string;
  waktu_selesai: string;
  status_acak_soal: number;
  target_paket: string;
  wajib_token: number;
  token_ujian: string;
  token_updated_at: string | null;
}

interface QuestionRow {
  id: number;
  exam_id: number;
  pertanyaan: string;
  gambar_soal: string | null;
  opsi_a: string;
  opsi_b: string;
  opsi_c: string;
  opsi_d: string;
  kunci_jawaban: 'A' | 'B' | 'C' | 'D';
  bobot_nilai: number;
  tingkat_kesukaran: 'mudah' | 'sedang' | 'sulit';
  tingkatan_paket: 'ALL' | 'Paket A' | 'Paket B' | 'Paket C';
  topik: string;
  pembahasan: string;
}

interface ExamResultRow {
  id: number;
  exam_id: number;
  user_id: number;
  total_skor: number;
  waktu_mulai_kerja: string;
  waktu_selesai_kerja: string | null;
  status_ujian: 'sedang_mengerjakan' | 'selesai';
  question_order: string | null;
  tab_switches: number;
  is_locked: number;
  proctor_note: string;
}

interface ProctorSettingsRow {
  id: number;
  wajib_pengawas: number;
  batas_keluar_tab: number;
  auto_kunci_pelanggaran: number;
  izinkan_pengawas_reset: number;
  jeda_antar_ujian_menit: number;
}

function getProctorSettings(): ProctorSettingsRow {
  const row = db.prepare('SELECT * FROM proctor_settings WHERE id = 1').get() as
    | ProctorSettingsRow
    | undefined;
  return (
    row ?? {
      id: 1,
      wajib_pengawas: 0,
      batas_keluar_tab: 3,
      auto_kunci_pelanggaran: 1,
      izinkan_pengawas_reset: 1,
      jeda_antar_ujian_menit: 15,
    }
  );
}

function findExamConflict(
  startMs: number,
  endMs: number,
  bufferMinutes: number,
  excludeExamId?: number
): (ExamRow & { nama_mapel: string }) | null {
  const bufferMs = Math.max(0, bufferMinutes) * 60 * 1000;
  const rows = db
    .prepare(
      `SELECT e.*, s.nama_mapel
       FROM exams e
       JOIN subjects s ON s.id = e.subject_id
       ORDER BY e.waktu_mulai ASC`
    )
    .all() as Array<ExamRow & { nama_mapel: string }>;

  for (const row of rows) {
    if (excludeExamId && row.id === excludeExamId) continue;
    const exStart = new Date(row.waktu_mulai).getTime();
    const exEnd = new Date(row.waktu_selesai).getTime();
    if (exStart - bufferMs < endMs && exEnd + bufferMs > startMs) {
      return row;
    }
  }
  return null;
}

function findNextFreeSlot(
  preferredStartMs: number,
  windowSpanMs: number,
  bufferMinutes: number,
  excludeExamId?: number
): { startMs: number; endMs: number } {
  const bufferMs = Math.max(0, bufferMinutes) * 60 * 1000;
  const rows = db
    .prepare('SELECT id, waktu_mulai, waktu_selesai FROM exams ORDER BY waktu_mulai ASC')
    .all() as Array<{ id: number; waktu_mulai: string; waktu_selesai: string }>;

  const intervals = rows
    .filter((r) => !excludeExamId || r.id !== excludeExamId)
    .map((r) => ({
      start: new Date(r.waktu_mulai).getTime(),
      end: new Date(r.waktu_selesai).getTime(),
    }))
    .sort((a, b) => a.start - b.start);

  let candidateStart = preferredStartMs;
  for (const interval of intervals) {
    const candidateEnd = candidateStart + windowSpanMs;
    if (interval.start - bufferMs < candidateEnd && interval.end + bufferMs > candidateStart) {
      candidateStart = interval.end + bufferMs;
    }
  }
  return {
    startMs: candidateStart,
    endMs: candidateStart + windowSpanMs,
  };
}

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function computeRemainingSeconds(
  exam: Pick<ExamRow, 'durasi_menit' | 'waktu_selesai'>,
  attempt: ExamResultRow
): number {
  const startedMs = new Date(attempt.waktu_mulai_kerja).getTime();
  const durationEndMs = startedMs + exam.durasi_menit * 60 * 1000;
  const scheduleEndMs = new Date(exam.waktu_selesai).getTime();
  const deadlineMs = Math.min(durationEndMs, scheduleEndMs);
  return Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
}

function finalizeExamAttempt(examId: number, userId: number): ExamResultRow {
  const studentCtx = getStudentProfileContext(userId);
  const studentPaket = studentCtx.paket || 'ALL';

  const scoreQuery = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN a.jawaban_siswa = q.kunci_jawaban THEN q.bobot_nilai ELSE 0 END), 0) AS earned,
        COALESCE(SUM(q.bobot_nilai), 0) AS max_bobot
       FROM questions q
       LEFT JOIN exam_answers a
         ON a.question_id = q.id AND a.exam_id = q.exam_id AND a.user_id = ?
       WHERE q.exam_id = ? AND (q.tingkatan_paket = 'ALL' OR q.tingkatan_paket = ?)`
    )
    .get(userId, examId, studentPaket) as { earned: number; max_bobot: number };

  const maxBobot = Number(scoreQuery?.max_bobot ?? 0);
  const earned = Number(scoreQuery?.earned ?? 0);
  const finalScore = maxBobot > 0 ? Math.round((earned / maxBobot) * 1000) / 10 : 0;
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE exam_results
     SET total_skor = ?, waktu_selesai_kerja = ?, status_ujian = 'selesai'
     WHERE exam_id = ? AND user_id = ?`
  ).run(finalScore, nowIso, examId, userId);

  return db
    .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
    .get(examId, userId) as ExamResultRow;
}

function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmed = raw.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\/api\/uploads\/[0-9a-f-]+\.(png|jpg|jpeg|webp|gif)$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function normalizePaket(raw: unknown, role: string): 'Paket A' | 'Paket B' | 'Paket C' | '' {
  if (role !== 'siswa') return '';
  if (raw === 'Paket A' || raw === 'Paket B' || raw === 'Paket C') {
    return raw;
  }
  return 'Paket C';
}

function normalizeTargetPaket(raw: unknown): 'ALL' | 'Paket A' | 'Paket B' | 'Paket C' {
  if (raw === 'Paket A' || raw === 'Paket B' || raw === 'Paket C') {
    return raw;
  }
  return 'ALL';
}

function normalizeJenisKelamin(raw: unknown): 'L' | 'P' | '' {
  if (raw === 'L' || raw === 'P') return raw;
  return '';
}

function verifyExamTokenConstantTime(submitted: string, expected: string): boolean {
  const cleanSubmitted = submitted.trim().toUpperCase();
  const cleanExpected = expected.trim().toUpperCase();
  if (!cleanExpected || cleanSubmitted.length !== cleanExpected.length) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(cleanSubmitted, 'utf8'),
    Buffer.from(cleanExpected, 'utf8')
  );
}

const PAKET_LIST: Array<'Paket A' | 'Paket B' | 'Paket C'> = ['Paket A', 'Paket B', 'Paket C'];

interface RotatingTokenInfo {
  paket: 'Paket A' | 'Paket B' | 'Paket C';
  subject_id: number;
  token_ujian: string;
  updated_at: string;
  expires_at: string;
  remaining_seconds: number;
}

function getCurrentTokenWindow(nowMs = Date.now()): {
  windowIndex: number;
  expiresAt: string;
  remainingSeconds: number;
} {
  const windowIndex = Math.floor(nowMs / TOKEN_ROTATION_INTERVAL_MS);
  const windowEndMs = (windowIndex + 1) * TOKEN_ROTATION_INTERVAL_MS;
  return {
    windowIndex,
    expiresAt: new Date(windowEndMs).toISOString(),
    remainingSeconds: Math.max(0, Math.floor((windowEndMs - nowMs) / 1000)),
  };
}

function getOrRotatePaketSubjectToken(
  paket: 'Paket A' | 'Paket B' | 'Paket C',
  subjectId: number,
  forceRotate = false
): RotatingTokenInfo {
  const nowMs = Date.now();
  const { windowIndex, expiresAt, remainingSeconds } = getCurrentTokenWindow(nowMs);
  const existing = db
    .prepare('SELECT token_ujian, window_index, updated_at, expires_at FROM paket_subject_tokens WHERE paket = ? AND subject_id = ?')
    .get(paket, subjectId) as
    | { token_ujian: string; window_index: number; updated_at: string; expires_at: string }
    | undefined;

  if (!existing || existing.window_index !== windowIndex || forceRotate) {
    const tokenUjian = generateRandomExamToken();
    const updatedAt = new Date(nowMs).toISOString();
    db.prepare(
      `INSERT INTO paket_subject_tokens (paket, subject_id, token_ujian, window_index, updated_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(paket, subject_id) DO UPDATE SET
         token_ujian = excluded.token_ujian,
         window_index = excluded.window_index,
         updated_at = excluded.updated_at,
         expires_at = excluded.expires_at`
    ).run(paket, subjectId, tokenUjian, windowIndex, updatedAt, expiresAt);

    return {
      paket,
      subject_id: subjectId,
      token_ujian: tokenUjian,
      updated_at: updatedAt,
      expires_at: expiresAt,
      remaining_seconds: remainingSeconds,
    };
  }

  return {
    paket,
    subject_id: subjectId,
    token_ujian: existing.token_ujian,
    updated_at: existing.updated_at,
    expires_at: expiresAt,
    remaining_seconds: remainingSeconds,
  };
}

function getTokensForExam(subjectId: number, targetPaket: string, forceRotate = false): RotatingTokenInfo[] {
  const targets: Array<'Paket A' | 'Paket B' | 'Paket C'> =
    targetPaket === 'Paket A' || targetPaket === 'Paket B' || targetPaket === 'Paket C'
      ? [targetPaket]
      : PAKET_LIST;
  return targets.map((p) => getOrRotatePaketSubjectToken(p, subjectId, forceRotate));
}

interface StudentProfileContext {
  paket: string;
  session_id: number | null;
  status_kartu: string | null;
}

function getStudentProfileContext(userId: number): StudentProfileContext {
  const userRow = db
    .prepare('SELECT paket FROM users WHERE id = ?')
    .get(userId) as { paket: string } | undefined;
  const cardRow = db
    .prepare('SELECT session_id, kelas_program, status_kartu FROM student_exam_cards WHERE user_id = ?')
    .get(userId) as { session_id: number | null; kelas_program: string; status_kartu: string } | undefined;

  const effectivePaket = userRow?.paket || cardRow?.kelas_program || '';
  return {
    paket: effectivePaket,
    session_id: cardRow?.session_id ?? null,
    status_kartu: cardRow?.status_kartu ?? null,
  };
}

function isStudentEligibleForExam(
  studentCtx: StudentProfileContext,
  exam: Pick<ExamRow, 'target_paket' | 'session_id'>
): { ok: boolean; error?: string } {
  const targetPaket = exam.target_paket || 'ALL';
  if (targetPaket !== 'ALL' && studentCtx.paket !== targetPaket) {
    return {
      ok: false,
      error: `Ujian ini ditetapkan khusus untuk peserta ${targetPaket} oleh Admin.`,
    };
  }
  if (exam.session_id !== null && studentCtx.session_id !== exam.session_id) {
    return {
      ok: false,
      error: 'Ujian ini dijadwalkan untuk sesi ujian lain sesuai ketetapan Admin.',
    };
  }
  return { ok: true };
}

function verifyImageMagicBytes(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  if (ext === 'png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (ext === 'jpg' || ext === 'jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === 'gif') {
    const header = buf.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (ext === 'webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

// ============================================================================
// AUTH ROUTES
// ============================================================================
app.post('/api/auth/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
    return;
  }

  const row = db
    .prepare('SELECT id, nama, username, password_hash, role FROM users WHERE username = ?')
    .get(username) as (AuthUser & { password_hash: string }) | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Username atau kata sandi tidak sesuai.' });
    return;
  }

  const user: AuthUser = {
    id: row.id,
    nama: row.nama,
    username: row.username,
    role: row.role,
  };
  const token = createSessionToken(user);
  res.json({ token, user });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

// Safe uploaded image serving
app.get('/api/uploads/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!/^[0-9a-f-]+\.(png|jpg|jpeg|webp|gif)$/i.test(filename)) {
    res.status(400).json({ error: 'Nama berkas gambar tidak valid.' });
    return;
  }
  const resolvedPath = path.resolve(uploadsDir, filename);
  if (!resolvedPath.startsWith(uploadsDir + path.sep)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  if (!fs.existsSync(resolvedPath)) {
    res.status(404).json({ error: 'Gambar tidak ditemukan.' });
    return;
  }
  res.sendFile(resolvedPath);
});

// ============================================================================
// ADMIN / GURU ROUTES
// ============================================================================
app.get('/api/admin/stats', requireAuth, requireRole(['admin', 'guru']), (_req, res) => {
  const subjectsCount = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
  const examsCount = (db.prepare('SELECT COUNT(*) as c FROM exams').get() as { c: number }).c;
  const questionsCount = (db.prepare('SELECT COUNT(*) as c FROM questions').get() as { c: number }).c;
  const completedCount = (
    db.prepare("SELECT COUNT(*) as c FROM exam_results WHERE status_ujian = 'selesai'").get() as { c: number }
  ).c;
  const studentsCount = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'siswa'").get() as { c: number }
  ).c;
  const avgRow = db
    .prepare("SELECT COALESCE(AVG(total_skor), 0) as avg_skor FROM exam_results WHERE status_ujian = 'selesai'")
    .get() as { avg_skor: number };

  res.json({
    subjectsCount,
    examsCount,
    questionsCount,
    completedCount,
    studentsCount,
    averageScore: Math.round(Number(avgRow.avg_skor) * 10) / 10,
  });
});

// Subjects CRUD
app.get('/api/admin/subjects', requireAuth, requireRole(['admin', 'guru']), (_req, res) => {
  const rows = db
    .prepare(
      `SELECT s.id, s.nama_mapel,
              (SELECT COUNT(*) FROM exams e WHERE e.subject_id = s.id) as jumlah_ujian,
              (SELECT COUNT(*) FROM questions q JOIN exams e ON e.id = q.exam_id WHERE e.subject_id = s.id) as jumlah_soal,
              (SELECT COUNT(*) FROM materials m WHERE m.subject_id = s.id) as jumlah_materi
       FROM subjects s
       ORDER BY s.nama_mapel ASC`
    )
    .all();
  res.json({ subjects: rows });
});

app.post('/api/admin/subjects', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const namaMapel = typeof req.body?.nama_mapel === 'string' ? req.body.nama_mapel.trim() : '';
  if (!namaMapel || namaMapel.length > 120) {
    res.status(400).json({ error: 'Nama mata pelajaran wajib diisi (maksimal 120 karakter).' });
    return;
  }
  const dup = db
    .prepare('SELECT id FROM subjects WHERE LOWER(nama_mapel) = LOWER(?)')
    .get(namaMapel) as { id: number } | undefined;
  if (dup) {
    res.status(409).json({ error: 'Mata pelajaran sudah ada.' });
    return;
  }
  try {
    const info = db.prepare('INSERT INTO subjects (nama_mapel) VALUES (?)').run(namaMapel);
    res.status(201).json({ id: Number(info.lastInsertRowid), nama_mapel: namaMapel });
  } catch {
    res.status(409).json({ error: 'Mata pelajaran sudah ada.' });
  }
});

app.put('/api/admin/subjects/:id', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const id = Number(req.params.id);
  const namaMapel = typeof req.body?.nama_mapel === 'string' ? req.body.nama_mapel.trim() : '';
  if (!Number.isInteger(id) || !namaMapel || namaMapel.length > 120) {
    res.status(400).json({ error: 'Data mata pelajaran tidak valid (maksimal 120 karakter).' });
    return;
  }
  const dup = db
    .prepare('SELECT id FROM subjects WHERE LOWER(nama_mapel) = LOWER(?) AND id != ?')
    .get(namaMapel, id) as { id: number } | undefined;
  if (dup) {
    res.status(409).json({ error: 'Nama mata pelajaran sudah digunakan.' });
    return;
  }
  try {
    const info = db.prepare('UPDATE subjects SET nama_mapel = ? WHERE id = ?').run(namaMapel, id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
      return;
    }
    res.json({ id, nama_mapel: namaMapel });
  } catch {
    res.status(409).json({ error: 'Nama mata pelajaran sudah digunakan.' });
  }
});

app.delete('/api/admin/subjects/:id', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID tidak valid.' });
    return;
  }
  const info = db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

// Exams CRUD (Read for Admin/Guru/Pengawas; Create/Edit/Delete strictly Admin with Anti-Bentrok & Token Acak)
app.get('/api/admin/exams', requireAuth, requireRole(['admin', 'guru', 'pengawas']), (req: AuthenticatedRequest, res) => {
  const userRole = req.user?.role ?? '';
  const isAdmin = userRole === 'admin';
  const rows = db
    .prepare(
      `SELECT e.id, e.subject_id, e.session_id, e.judul_ujian, e.durasi_menit, e.waktu_mulai, e.waktu_selesai,
              e.status_acak_soal, e.target_paket, e.wajib_token, e.token_updated_at,
              s.nama_mapel,
              es.kode_sesi, es.nama_sesi, es.jam_mulai as sesi_jam_mulai, es.jam_selesai as sesi_jam_selesai, es.ruang as sesi_ruang,
              (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) as jumlah_soal,
              (SELECT COUNT(*) FROM materials m WHERE m.exam_id = e.id) as jumlah_materi,
              (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id AND r.status_ujian = 'selesai') as jumlah_peserta,
              (SELECT GROUP_CONCAT(u.nama, ', ')
               FROM exam_proctors ep
               JOIN users u ON u.id = ep.user_id
               WHERE ep.exam_id = e.id) as daftar_pengawas
       FROM exams e
       JOIN subjects s ON s.id = e.subject_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       ORDER BY e.waktu_mulai ASC`
    )
    .all() as Array<Record<string, unknown> & { subject_id: number; target_paket: string; wajib_token: number }>;

  const exams = rows.map((row) => {
    if (!isAdmin) {
      return {
        ...row,
        token_ujian: null,
        paket_tokens: [],
      };
    }
    const paketTokens = getTokensForExam(row.subject_id, row.target_paket || 'ALL', false);
    return {
      ...row,
      token_ujian: paketTokens[0]?.token_ujian ?? null,
      token_updated_at: paketTokens[0]?.updated_at ?? row.token_updated_at,
      paket_tokens: paketTokens,
    };
  });

  res.json({ exams });
});

// Token Acak Per Paket & Per Mata Pelajaran (Rotasi otomatis setiap 5 menit, khusus Admin)
app.get('/api/admin/tokens', requireAuth, requireRole(['admin']), (_req, res) => {
  const subjects = db
    .prepare('SELECT id, nama_mapel FROM subjects ORDER BY nama_mapel ASC')
    .all() as Array<{ id: number; nama_mapel: string }>;

  const { expiresAt, remainingSeconds } = getCurrentTokenWindow();
  const subjectEntries = subjects.map((subj) => {
    const tokenMap = {} as Record<'Paket A' | 'Paket B' | 'Paket C', RotatingTokenInfo & { nama_mapel: string }>;
    for (const p of PAKET_LIST) {
      const info = getOrRotatePaketSubjectToken(p, subj.id, false);
      tokenMap[p] = { ...info, nama_mapel: subj.nama_mapel };
    }
    return {
      subject_id: subj.id,
      nama_mapel: subj.nama_mapel,
      tokens: tokenMap,
    };
  });

  res.json({
    rotation_interval_seconds: Math.round(TOKEN_ROTATION_INTERVAL_MS / 1000),
    remaining_seconds: remainingSeconds,
    expires_at: expiresAt,
    subjects: subjectEntries,
  });
});

app.post('/api/admin/tokens/rotate', requireAuth, requireRole(['admin']), (req, res) => {
  const rawPaket = typeof req.body?.paket === 'string' ? req.body.paket.trim() : 'ALL';
  const rawSubjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;

  const targetPakets: Array<'Paket A' | 'Paket B' | 'Paket C'> =
    rawPaket === 'Paket A' || rawPaket === 'Paket B' || rawPaket === 'Paket C'
      ? [rawPaket]
      : PAKET_LIST;

  let subjectIds: number[];
  if (rawSubjectId !== null) {
    if (!Number.isInteger(rawSubjectId)) {
      res.status(400).json({ error: 'ID mata pelajaran tidak valid.' });
      return;
    }
    const subj = db.prepare('SELECT id FROM subjects WHERE id = ?').get(rawSubjectId) as { id: number } | undefined;
    if (!subj) {
      res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
      return;
    }
    subjectIds = [subj.id];
  } else {
    subjectIds = (db.prepare('SELECT id FROM subjects ORDER BY id ASC').all() as Array<{ id: number }>).map(
      (s) => s.id
    );
  }

  const rotated: RotatingTokenInfo[] = [];
  for (const sid of subjectIds) {
    for (const p of targetPakets) {
      rotated.push(getOrRotatePaketSubjectToken(p, sid, true));
    }
  }

  const { expiresAt, remainingSeconds } = getCurrentTokenWindow();
  res.json({
    rotated,
    remaining_seconds: remainingSeconds,
    expires_at: expiresAt,
  });
});

app.get('/api/admin/exams/suggest-slot', requireAuth, requireRole(['admin']), (req, res) => {
  const startParam = typeof req.query.start === 'string' ? req.query.start : '';
  const endParam = typeof req.query.end === 'string' ? req.query.end : '';
  const excludeExamId = req.query.excludeExamId ? Number(req.query.excludeExamId) : undefined;
  const settings = getProctorSettings();

  const rawStart = startParam ? new Date(startParam).getTime() : Date.now();
  const baseStart = Number.isNaN(rawStart) ? Date.now() : rawStart;
  const rawEnd = endParam ? new Date(endParam).getTime() : baseStart + 90 * 60 * 1000;
  const spanMs = !Number.isNaN(rawEnd) && rawEnd > baseStart ? rawEnd - baseStart : 90 * 60 * 1000;

  const conflict = findExamConflict(baseStart, baseStart + spanMs, settings.jeda_antar_ujian_menit, excludeExamId);
  const nextSlot = findNextFreeSlot(baseStart, spanMs, settings.jeda_antar_ujian_menit, excludeExamId);

  res.json({
    bufferMinutes: settings.jeda_antar_ujian_menit,
    conflict: conflict
      ? {
          id: conflict.id,
          judul_ujian: conflict.judul_ujian,
          nama_mapel: conflict.nama_mapel,
          waktu_mulai: conflict.waktu_mulai,
          waktu_selesai: conflict.waktu_selesai,
        }
      : null,
    suggested: {
      waktu_mulai: new Date(nextSlot.startMs).toISOString(),
      waktu_selesai: new Date(nextSlot.endMs).toISOString(),
    },
  });
});

app.post('/api/admin/exams', requireAuth, requireRole(['admin']), (req, res) => {
  const subjectId = Number(req.body?.subject_id);
  const rawSessionId = req.body?.session_id ? Number(req.body.session_id) : null;
  const judulUjian = typeof req.body?.judul_ujian === 'string' ? req.body.judul_ujian.trim() : '';
  const durasiMenit = Number(req.body?.durasi_menit);
  const waktuMulai = typeof req.body?.waktu_mulai === 'string' ? req.body.waktu_mulai : '';
  const waktuSelesai = typeof req.body?.waktu_selesai === 'string' ? req.body.waktu_selesai : '';
  const statusAcak = req.body?.status_acak_soal ? 1 : 0;
  const targetPaket = normalizeTargetPaket(req.body?.target_paket);
  const wajibToken = req.body?.wajib_token === false ? 0 : 1;
  const autoResolveConflict = Boolean(req.body?.auto_resolve_conflict);

  if (
    !Number.isInteger(subjectId) ||
    !judulUjian ||
    !Number.isFinite(durasiMenit) ||
    durasiMenit < 1 ||
    !waktuMulai ||
    !waktuSelesai
  ) {
    res.status(400).json({ error: 'Lengkapi seluruh data jadwal ujian dengan benar.' });
    return;
  }

  let startMs = new Date(waktuMulai).getTime();
  let endMs = new Date(waktuSelesai).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    res.status(400).json({ error: 'Waktu selesai harus lebih besar dari waktu mulai.' });
    return;
  }

  const subject = db.prepare('SELECT id FROM subjects WHERE id = ?').get(subjectId);
  if (!subject) {
    res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
    return;
  }

  let validSessionId: number | null = null;
  if (rawSessionId !== null) {
    if (!Number.isInteger(rawSessionId)) {
      res.status(400).json({ error: 'Sesi ujian tidak valid.' });
      return;
    }
    const sess = db.prepare('SELECT id FROM exam_sessions WHERE id = ?').get(rawSessionId);
    if (!sess) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    validSessionId = rawSessionId;
  }

  const settings = getProctorSettings();
  const conflict = findExamConflict(startMs, endMs, settings.jeda_antar_ujian_menit);
  let autoResolved = false;

  if (conflict) {
    const nextSlot = findNextFreeSlot(startMs, endMs - startMs, settings.jeda_antar_ujian_menit);
    if (!autoResolveConflict) {
      res.status(409).json({
        error: `Jadwal bentrok dengan "${conflict.judul_ujian}" (jeda minimal ${settings.jeda_antar_ujian_menit} menit).`,
        conflict: {
          id: conflict.id,
          judul_ujian: conflict.judul_ujian,
          waktu_mulai: conflict.waktu_mulai,
          waktu_selesai: conflict.waktu_selesai,
        },
        suggested: {
          waktu_mulai: new Date(nextSlot.startMs).toISOString(),
          waktu_selesai: new Date(nextSlot.endMs).toISOString(),
        },
      });
      return;
    }
    startMs = nextSlot.startMs;
    endMs = nextSlot.endMs;
    autoResolved = true;
  }

  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(endMs).toISOString();
  const tokenUjian = generateRandomExamToken();
  const tokenUpdatedAt = new Date().toISOString();

  const info = db
    .prepare(
      `INSERT INTO exams (subject_id, session_id, judul_ujian, durasi_menit, waktu_mulai, waktu_selesai, status_acak_soal, target_paket, wajib_token, token_ujian, token_updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      subjectId,
      validSessionId,
      judulUjian,
      Math.round(durasiMenit),
      startIso,
      endIso,
      statusAcak,
      targetPaket,
      wajibToken,
      tokenUjian,
      tokenUpdatedAt
    );

  res.status(201).json({
    id: Number(info.lastInsertRowid),
    autoResolved,
    waktu_mulai: startIso,
    waktu_selesai: endIso,
    target_paket: targetPaket,
    wajib_token: Boolean(wajibToken),
    token_ujian: tokenUjian,
    token_updated_at: tokenUpdatedAt,
  });
});

app.put('/api/admin/exams/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  const subjectId = Number(req.body?.subject_id);
  const rawSessionId = req.body?.session_id ? Number(req.body.session_id) : null;
  const judulUjian = typeof req.body?.judul_ujian === 'string' ? req.body.judul_ujian.trim() : '';
  const durasiMenit = Number(req.body?.durasi_menit);
  const waktuMulai = typeof req.body?.waktu_mulai === 'string' ? req.body.waktu_mulai : '';
  const waktuSelesai = typeof req.body?.waktu_selesai === 'string' ? req.body.waktu_selesai : '';
  const statusAcak = req.body?.status_acak_soal ? 1 : 0;
  const targetPaket = normalizeTargetPaket(req.body?.target_paket);
  const wajibToken = req.body?.wajib_token === false ? 0 : 1;
  const regenerateToken = req.body?.regenerate_token === true;
  const autoResolveConflict = Boolean(req.body?.auto_resolve_conflict);

  if (
    !Number.isInteger(id) ||
    !Number.isInteger(subjectId) ||
    !judulUjian ||
    !Number.isFinite(durasiMenit) ||
    durasiMenit < 1 ||
    !waktuMulai ||
    !waktuSelesai
  ) {
    res.status(400).json({ error: 'Data pembaruan ujian tidak valid.' });
    return;
  }

  const existingExam = db
    .prepare('SELECT id, token_ujian, token_updated_at FROM exams WHERE id = ?')
    .get(id) as { id: number; token_ujian: string; token_updated_at: string | null } | undefined;
  if (!existingExam) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  let validSessionId: number | null = null;
  if (rawSessionId !== null) {
    if (!Number.isInteger(rawSessionId)) {
      res.status(400).json({ error: 'Sesi ujian tidak valid.' });
      return;
    }
    const sess = db.prepare('SELECT id FROM exam_sessions WHERE id = ?').get(rawSessionId);
    if (!sess) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    validSessionId = rawSessionId;
  }

  let startMs = new Date(waktuMulai).getTime();
  let endMs = new Date(waktuSelesai).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    res.status(400).json({ error: 'Waktu selesai harus lebih besar dari waktu mulai.' });
    return;
  }

  const settings = getProctorSettings();
  const conflict = findExamConflict(startMs, endMs, settings.jeda_antar_ujian_menit, id);
  let autoResolved = false;

  if (conflict) {
    const nextSlot = findNextFreeSlot(startMs, endMs - startMs, settings.jeda_antar_ujian_menit, id);
    if (!autoResolveConflict) {
      res.status(409).json({
        error: `Jadwal bentrok dengan "${conflict.judul_ujian}" (jeda minimal ${settings.jeda_antar_ujian_menit} menit).`,
        conflict: {
          id: conflict.id,
          judul_ujian: conflict.judul_ujian,
          waktu_mulai: conflict.waktu_mulai,
          waktu_selesai: conflict.waktu_selesai,
        },
        suggested: {
          waktu_mulai: new Date(nextSlot.startMs).toISOString(),
          waktu_selesai: new Date(nextSlot.endMs).toISOString(),
        },
      });
      return;
    }
    startMs = nextSlot.startMs;
    endMs = nextSlot.endMs;
    autoResolved = true;
  }

  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(endMs).toISOString();
  const nextToken =
    regenerateToken || !existingExam.token_ujian
      ? generateRandomExamToken()
      : existingExam.token_ujian;
  const nextTokenUpdatedAt =
    regenerateToken || !existingExam.token_ujian
      ? new Date().toISOString()
      : existingExam.token_updated_at;

  db.prepare(
    `UPDATE exams
     SET subject_id = ?, session_id = ?, judul_ujian = ?, durasi_menit = ?, waktu_mulai = ?, waktu_selesai = ?, status_acak_soal = ?, target_paket = ?, wajib_token = ?, token_ujian = ?, token_updated_at = ?
     WHERE id = ?`
  ).run(
    subjectId,
    validSessionId,
    judulUjian,
    Math.round(durasiMenit),
    startIso,
    endIso,
    statusAcak,
    targetPaket,
    wajibToken,
    nextToken,
    nextTokenUpdatedAt,
    id
  );

  res.json({
    updated: true,
    autoResolved,
    waktu_mulai: startIso,
    waktu_selesai: endIso,
    target_paket: targetPaket,
    wajib_token: Boolean(wajibToken),
    token_ujian: nextToken,
    token_updated_at: nextTokenUpdatedAt,
  });
});

app.post('/api/admin/exams/:id/generate-token', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID ujian tidak valid.' });
    return;
  }

  const existing = db
    .prepare('SELECT id, subject_id, target_paket FROM exams WHERE id = ?')
    .get(id) as { id: number; subject_id: number; target_paket: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const paketTokens = getTokensForExam(existing.subject_id, existing.target_paket || 'ALL', true);
  const primaryToken = paketTokens[0]?.token_ujian ?? generateRandomExamToken();
  const tokenUpdatedAt = paketTokens[0]?.updated_at ?? new Date().toISOString();

  db.prepare(
    'UPDATE exams SET token_ujian = ?, wajib_token = 1, token_updated_at = ? WHERE id = ?'
  ).run(primaryToken, tokenUpdatedAt, id);

  res.json({
    id,
    token_ujian: primaryToken,
    paket_tokens: paketTokens,
    token_updated_at: tokenUpdatedAt,
    expires_at: paketTokens[0]?.expires_at,
    remaining_seconds: paketTokens[0]?.remaining_seconds,
    wajib_token: true,
  });
});

app.delete('/api/admin/exams/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID ujian tidak valid.' });
    return;
  }
  const info = db.prepare('DELETE FROM exams WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

// Upload image for Questions & Materials (Admin/Guru)
app.post('/api/admin/upload-image', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    res.status(400).json({ error: 'Format gambar harus PNG, JPG, WEBP, atau GIF.' });
    return;
  }

  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const buffer = Buffer.from(match[2], 'base64');

  if (buffer.length === 0 || buffer.length > 3 * 1024 * 1024) {
    res.status(400).json({ error: 'Ukuran gambar maksimal 3 MB.' });
    return;
  }

  if (!verifyImageMagicBytes(buffer, ext)) {
    res.status(400).json({ error: 'Isi berkas gambar tidak sesuai dengan formatnya.' });
    return;
  }

  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(uploadsDir, filename);
  if (!targetPath.startsWith(uploadsDir + path.sep)) {
    res.status(403).json({ error: 'Lokasi penyimpanan tidak valid.' });
    return;
  }

  fs.writeFileSync(targetPath, buffer);
  res.status(201).json({ url: `/api/uploads/${filename}` });
});

// Questions CRUD
app.get('/api/admin/exams/:examId/questions', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const examId = Number(req.params.examId);
  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'ID ujian tidak valid.' });
    return;
  }
  const rawPaket = typeof req.query.paket === 'string' ? req.query.paket.trim() : '';
  const validFilter = ['ALL', 'Paket A', 'Paket B', 'Paket C'].includes(rawPaket) ? rawPaket : null;

  const questions = validFilter
    ? db
        .prepare('SELECT * FROM questions WHERE exam_id = ? AND tingkatan_paket = ? ORDER BY id ASC')
        .all(examId, validFilter)
    : db
        .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY id ASC')
        .all(examId);
  res.json({ questions });
});

app.post('/api/admin/exams/:examId/questions', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const examId = Number(req.params.examId);
  const pertanyaan = typeof req.body?.pertanyaan === 'string' ? req.body.pertanyaan.trim() : '';
  const gambarSoal = sanitizeImageUrl(req.body?.gambar_soal);
  const opsiA = typeof req.body?.opsi_a === 'string' ? req.body.opsi_a.trim() : '';
  const opsiB = typeof req.body?.opsi_b === 'string' ? req.body.opsi_b.trim() : '';
  const opsiC = typeof req.body?.opsi_c === 'string' ? req.body.opsi_c.trim() : '';
  const opsiD = typeof req.body?.opsi_d === 'string' ? req.body.opsi_d.trim() : '';
  const kunci = req.body?.kunci_jawaban;
  const bobot = Number(req.body?.bobot_nilai ?? 20);
  const tingkat = ['mudah', 'sedang', 'sulit'].includes(req.body?.tingkat_kesukaran)
    ? req.body.tingkat_kesukaran
    : 'sedang';
  const tingkatanPaket = normalizeTargetPaket(req.body?.tingkatan_paket);
  const topik = typeof req.body?.topik === 'string' ? req.body.topik.trim() : '';
  const pembahasan = typeof req.body?.pembahasan === 'string' ? req.body.pembahasan.trim() : '';

  if (typeof req.body?.gambar_soal === 'string' && req.body.gambar_soal.trim() !== '' && !gambarSoal) {
    res.status(400).json({ error: 'URL gambar soal tidak valid (gunakan unggahan file atau URL http/https).' });
    return;
  }

  if (
    !Number.isInteger(examId) ||
    !pertanyaan ||
    !opsiA ||
    !opsiB ||
    !opsiC ||
    !opsiD ||
    !['A', 'B', 'C', 'D'].includes(kunci) ||
    !Number.isFinite(bobot) ||
    bobot <= 0
  ) {
    res.status(400).json({ error: 'Lengkapi teks soal, keempat opsi, kunci jawaban, dan bobot nilai.' });
    return;
  }

  const exam = db.prepare('SELECT id FROM exams WHERE id = ?').get(examId);
  if (!exam) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO questions (exam_id, pertanyaan, gambar_soal, opsi_a, opsi_b, opsi_c, opsi_d, kunci_jawaban, bobot_nilai, tingkat_kesukaran, tingkatan_paket, topik, pembahasan)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(examId, pertanyaan, gambarSoal, opsiA, opsiB, opsiC, opsiD, kunci, bobot, tingkat, tingkatanPaket, topik, pembahasan);

  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.put('/api/admin/questions/:id', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const id = Number(req.params.id);
  const pertanyaan = typeof req.body?.pertanyaan === 'string' ? req.body.pertanyaan.trim() : '';
  const gambarSoal = sanitizeImageUrl(req.body?.gambar_soal);
  const opsiA = typeof req.body?.opsi_a === 'string' ? req.body.opsi_a.trim() : '';
  const opsiB = typeof req.body?.opsi_b === 'string' ? req.body.opsi_b.trim() : '';
  const opsiC = typeof req.body?.opsi_c === 'string' ? req.body.opsi_c.trim() : '';
  const opsiD = typeof req.body?.opsi_d === 'string' ? req.body.opsi_d.trim() : '';
  const kunci = req.body?.kunci_jawaban;
  const bobot = Number(req.body?.bobot_nilai ?? 20);
  const tingkat = ['mudah', 'sedang', 'sulit'].includes(req.body?.tingkat_kesukaran)
    ? req.body.tingkat_kesukaran
    : 'sedang';
  const tingkatanPaket = normalizeTargetPaket(req.body?.tingkatan_paket);
  const topik = typeof req.body?.topik === 'string' ? req.body.topik.trim() : '';
  const pembahasan = typeof req.body?.pembahasan === 'string' ? req.body.pembahasan.trim() : '';

  if (typeof req.body?.gambar_soal === 'string' && req.body.gambar_soal.trim() !== '' && !gambarSoal) {
    res.status(400).json({ error: 'URL gambar soal tidak valid (gunakan unggahan file atau URL http/https).' });
    return;
  }

  if (
    !Number.isInteger(id) ||
    !pertanyaan ||
    !opsiA ||
    !opsiB ||
    !opsiC ||
    !opsiD ||
    !['A', 'B', 'C', 'D'].includes(kunci) ||
    !Number.isFinite(bobot) ||
    bobot <= 0
  ) {
    res.status(400).json({ error: 'Data pembaruan soal tidak valid.' });
    return;
  }

  const info = db
    .prepare(
      `UPDATE questions
       SET pertanyaan = ?, gambar_soal = ?, opsi_a = ?, opsi_b = ?, opsi_c = ?, opsi_d = ?, kunci_jawaban = ?, bobot_nilai = ?, tingkat_kesukaran = ?, tingkatan_paket = ?, topik = ?, pembahasan = ?
       WHERE id = ?`
    )
    .run(pertanyaan, gambarSoal, opsiA, opsiB, opsiC, opsiD, kunci, bobot, tingkat, tingkatanPaket, topik, pembahasan, id);

  if (info.changes === 0) {
    res.status(404).json({ error: 'Soal tidak ditemukan.' });
    return;
  }
  res.json({ updated: true });
});

app.delete('/api/admin/questions/:id', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID soal tidak valid.' });
    return;
  }
  const info = db.prepare('DELETE FROM questions WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Soal tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

// Materials CRUD (Admin/Guru)
app.get('/api/admin/materials', requireAuth, requireRole(['admin', 'guru']), (_req, res) => {
  const materials = db
    .prepare(
      `SELECT m.*, s.nama_mapel, e.judul_ujian
       FROM materials m
       JOIN subjects s ON s.id = m.subject_id
       LEFT JOIN exams e ON e.id = m.exam_id
       ORDER BY m.id DESC`
    )
    .all();
  res.json({ materials });
});

app.post('/api/admin/materials', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const subjectId = Number(req.body?.subject_id);
  const rawExamId = req.body?.exam_id ? Number(req.body.exam_id) : null;
  const judulMateri = typeof req.body?.judul_materi === 'string' ? req.body.judul_materi.trim() : '';
  const ringkasan = typeof req.body?.ringkasan === 'string' ? req.body.ringkasan.trim() : '';
  const isiMateri = typeof req.body?.isi_materi === 'string' ? req.body.isi_materi.trim() : '';
  const gambarMateri = sanitizeImageUrl(req.body?.gambar_materi);
  const targetPaket = normalizeTargetPaket(req.body?.target_paket);

  if (typeof req.body?.gambar_materi === 'string' && req.body.gambar_materi.trim() !== '' && !gambarMateri) {
    res.status(400).json({ error: 'URL gambar materi tidak valid.' });
    return;
  }

  if (!Number.isInteger(subjectId) || !judulMateri || !isiMateri) {
    res.status(400).json({ error: 'Mata pelajaran, judul materi, dan isi materi wajib diisi.' });
    return;
  }

  const subj = db.prepare('SELECT id FROM subjects WHERE id = ?').get(subjectId);
  if (!subj) {
    res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO materials (subject_id, exam_id, judul_materi, ringkasan, isi_materi, gambar_materi, target_paket)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      subjectId,
      rawExamId && Number.isInteger(rawExamId) ? rawExamId : null,
      judulMateri,
      ringkasan,
      isiMateri,
      gambarMateri,
      targetPaket
    );

  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.put('/api/admin/materials/:id', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const id = Number(req.params.id);
  const subjectId = Number(req.body?.subject_id);
  const rawExamId = req.body?.exam_id ? Number(req.body.exam_id) : null;
  const judulMateri = typeof req.body?.judul_materi === 'string' ? req.body.judul_materi.trim() : '';
  const ringkasan = typeof req.body?.ringkasan === 'string' ? req.body.ringkasan.trim() : '';
  const isiMateri = typeof req.body?.isi_materi === 'string' ? req.body.isi_materi.trim() : '';
  const gambarMateri = sanitizeImageUrl(req.body?.gambar_materi);
  const targetPaket = normalizeTargetPaket(req.body?.target_paket);

  if (typeof req.body?.gambar_materi === 'string' && req.body.gambar_materi.trim() !== '' && !gambarMateri) {
    res.status(400).json({ error: 'URL gambar materi tidak valid.' });
    return;
  }

  if (!Number.isInteger(id) || !Number.isInteger(subjectId) || !judulMateri || !isiMateri) {
    res.status(400).json({ error: 'Data pembaruan materi tidak valid.' });
    return;
  }

  const info = db
    .prepare(
      `UPDATE materials
       SET subject_id = ?, exam_id = ?, judul_materi = ?, ringkasan = ?, isi_materi = ?, gambar_materi = ?, target_paket = ?
       WHERE id = ?`
    )
    .run(
      subjectId,
      rawExamId && Number.isInteger(rawExamId) ? rawExamId : null,
      judulMateri,
      ringkasan,
      isiMateri,
      gambarMateri,
      targetPaket,
      id
    );

  if (info.changes === 0) {
    res.status(404).json({ error: 'Materi tidak ditemukan.' });
    return;
  }
  res.json({ updated: true });
});

app.delete('/api/admin/materials/:id', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID materi tidak valid.' });
    return;
  }
  const info = db.prepare('DELETE FROM materials WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Materi tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

// Results & CSV Export
app.get('/api/admin/results', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const examIdParam = req.query.examId ? Number(req.query.examId) : null;

  let query = `
    SELECT r.id, r.exam_id, r.user_id, r.total_skor, r.waktu_mulai_kerja, r.waktu_selesai_kerja, r.status_ujian,
           u.nama as nama_siswa, u.username,
           e.judul_ujian, s.nama_mapel,
           (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) as jumlah_soal,
           (SELECT COUNT(*) FROM exam_answers a WHERE a.exam_id = r.exam_id AND a.user_id = r.user_id AND a.jawaban_siswa IS NOT NULL) as jumlah_dijawab
    FROM exam_results r
    JOIN users u ON u.id = r.user_id
    JOIN exams e ON e.id = r.exam_id
    JOIN subjects s ON s.id = e.subject_id
  `;
  const params: number[] = [];
  if (examIdParam && Number.isInteger(examIdParam)) {
    query += ' WHERE r.exam_id = ?';
    params.push(examIdParam);
  }
  query += ' ORDER BY r.waktu_mulai_kerja DESC';

  const results = db.prepare(query).all(...params);
  res.json({ results });
});

app.delete('/api/admin/results/:id', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID hasil tidak valid.' });
    return;
  }
  const existing = db.prepare('SELECT exam_id, user_id FROM exam_results WHERE id = ?').get(id) as
    | { exam_id: number; user_id: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Data hasil ujian tidak ditemukan.' });
    return;
  }
  db.transaction(() => {
    db.prepare('DELETE FROM exam_answers WHERE exam_id = ? AND user_id = ?').run(
      existing.exam_id,
      existing.user_id
    );
    db.prepare('DELETE FROM exam_results WHERE id = ?').run(id);
  })();
  res.json({ deleted: true });
});

app.get('/api/admin/results/export', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const examIdParam = req.query.examId ? Number(req.query.examId) : null;

  let query = `
    SELECT u.nama as nama_siswa, u.username, s.nama_mapel, e.judul_ujian,
           r.total_skor, r.status_ujian, r.waktu_mulai_kerja, r.waktu_selesai_kerja
    FROM exam_results r
    JOIN users u ON u.id = r.user_id
    JOIN exams e ON e.id = r.exam_id
    JOIN subjects s ON s.id = e.subject_id
  `;
  const params: number[] = [];
  if (examIdParam && Number.isInteger(examIdParam)) {
    query += ' WHERE r.exam_id = ?';
    params.push(examIdParam);
  }
  query += ' ORDER BY e.judul_ujian ASC, u.nama ASC';

  const rows = db.prepare(query).all(...params) as Array<{
    nama_siswa: string;
    username: string;
    nama_mapel: string;
    judul_ujian: string;
    total_skor: number;
    status_ujian: string;
    waktu_mulai_kerja: string;
    waktu_selesai_kerja: string | null;
  }>;

  const header = [
    'No',
    'Nama Siswa',
    'Username',
    'Mata Pelajaran',
    'Judul Ujian',
    'Skor Akhir',
    'Status',
    'Waktu Mulai',
    'Waktu Selesai',
  ].map(sanitizeCsvCell);

  const lines = [
    header.join(','),
    ...rows.map((row, idx) =>
      [
        idx + 1,
        row.nama_siswa,
        row.username,
        row.nama_mapel,
        row.judul_ujian,
        row.total_skor,
        row.status_ujian === 'selesai' ? 'Selesai' : 'Sedang Mengerjakan',
        row.waktu_mulai_kerja,
        row.waktu_selesai_kerja ?? '-',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    ),
  ];

  const csvBody = '\uFEFF' + lines.join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="rekap_nilai_cbt.csv"');
  res.send(csvBody);
});

// Users Management (Admin/Guru)
app.get('/api/admin/users', requireAuth, requireRole(['admin', 'guru']), (_req, res) => {
  const users = db
    .prepare(
      `SELECT id, nama, username, role, paket, foto_siswa, nisn, tempat_lahir, tanggal_lahir, jenis_kelamin, created_at
       FROM users
       ORDER BY role ASC, paket ASC, nama ASC`
    )
    .all();
  res.json({ users });
});

// Data Siswa per Paket (Paket A, Paket B, Paket C)
app.get('/api/admin/students', requireAuth, requireRole(['admin', 'guru']), (req, res) => {
  const rawPaket = typeof req.query.paket === 'string' ? req.query.paket.trim() : '';
  const validPakets = ['Paket A', 'Paket B', 'Paket C'];
  const filterPaket = validPakets.includes(rawPaket) ? rawPaket : null;

  let query = `
    SELECT u.id, u.nama, u.username, u.role, u.paket, u.nisn, u.tempat_lahir, u.tanggal_lahir, u.jenis_kelamin, u.created_at,
           COALESCE(NULLIF(u.foto_siswa, ''), c.foto_siswa) as foto_siswa,
           c.id as card_id, c.nomor_peserta, c.kelas_program, c.session_id, c.ruang_ujian, c.nomor_meja, c.status_kartu, c.catatan,
           es.kode_sesi, es.nama_sesi, es.jam_mulai, es.jam_selesai, es.ruang as sesi_ruang
    FROM users u
    LEFT JOIN student_exam_cards c ON c.user_id = u.id
    LEFT JOIN exam_sessions es ON es.id = c.session_id
    WHERE u.role = 'siswa'
  `;
  const params: string[] = [];
  if (filterPaket) {
    query += ' AND u.paket = ?';
    params.push(filterPaket);
  }
  query += ' ORDER BY u.paket ASC, u.nama ASC';

  const students = db.prepare(query).all(...params);

  const countRows = db
    .prepare(
      `SELECT paket, COUNT(*) as total
       FROM users
       WHERE role = 'siswa'
       GROUP BY paket`
    )
    .all() as Array<{ paket: string; total: number }>;

  const counts = {
    total: 0,
    paketA: 0,
    paketB: 0,
    paketC: 0,
  };
  for (const row of countRows) {
    counts.total += row.total;
    if (row.paket === 'Paket A') counts.paketA += row.total;
    else if (row.paket === 'Paket B') counts.paketB += row.total;
    else if (row.paket === 'Paket C') counts.paketC += row.total;
  }

  res.json({ students, counts });
});

app.post('/api/admin/users', requireAuth, requireRole(['admin', 'guru']), (req: AuthenticatedRequest, res) => {
  const nama = typeof req.body?.nama === 'string' ? req.body.nama.trim() : '';
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role = req.body?.role;
  const paket = normalizePaket(req.body?.paket, String(role));
  const nisn = typeof req.body?.nisn === 'string' ? req.body.nisn.trim() : '';
  const tempatLahir = typeof req.body?.tempat_lahir === 'string' ? req.body.tempat_lahir.trim() : '';
  const tanggalLahir = typeof req.body?.tanggal_lahir === 'string' ? req.body.tanggal_lahir.trim() : '';
  const jenisKelamin = normalizeJenisKelamin(req.body?.jenis_kelamin);
  const fotoSiswa = sanitizeImageUrl(req.body?.foto_siswa);

  if (typeof req.body?.foto_siswa === 'string' && req.body.foto_siswa.trim() !== '' && !fotoSiswa) {
    res.status(400).json({ error: 'URL foto siswa tidak valid.' });
    return;
  }

  if (nama.length < 2 || username.length < 3 || password.length < 6 || !['admin', 'guru', 'pengawas', 'siswa'].includes(role)) {
    res.status(400).json({ error: 'Lengkapi nama, username, kata sandi (min 6 karakter), dan peran.' });
    return;
  }

  if (req.user!.role !== 'admin' && role !== 'siswa') {
    res.status(403).json({ error: 'Hanya Admin yang dapat mendaftarkan akun non-siswa.' });
    return;
  }

  try {
    const info = db
      .prepare(
        `INSERT INTO users (nama, username, password_hash, role, paket, foto_siswa, nisn, tempat_lahir, tanggal_lahir, jenis_kelamin)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(nama, username, hashPassword(password), role, paket, fotoSiswa, nisn, tempatLahir, tanggalLahir, jenisKelamin);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Username sudah terdaftar.' });
  }
});

app.put('/api/admin/users/:id', requireAuth, requireRole(['admin', 'guru']), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const nama = typeof req.body?.nama === 'string' ? req.body.nama.trim() : '';
  const role = req.body?.role;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const hasPaketField = req.body?.paket !== undefined;
  const hasFotoField = req.body?.foto_siswa !== undefined;
  const hasBiodataField =
    req.body?.nisn !== undefined ||
    req.body?.tempat_lahir !== undefined ||
    req.body?.tanggal_lahir !== undefined ||
    req.body?.jenis_kelamin !== undefined;

  if (!Number.isInteger(id) || nama.length < 2 || !['admin', 'guru', 'pengawas', 'siswa'].includes(role)) {
    res.status(400).json({ error: 'Data pembaruan pengguna tidak valid.' });
    return;
  }

  if (req.user!.role !== 'admin' && role !== 'siswa') {
    res.status(403).json({ error: 'Hanya Admin yang dapat mengubah peran non-siswa.' });
    return;
  }

  if (password && password.length < 6) {
    res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
    return;
  }

  const existing = db
    .prepare('SELECT id, paket, foto_siswa, nisn, tempat_lahir, tanggal_lahir, jenis_kelamin FROM users WHERE id = ?')
    .get(id) as
    | {
        id: number;
        paket: string;
        foto_siswa: string | null;
        nisn: string;
        tempat_lahir: string;
        tanggal_lahir: string;
        jenis_kelamin: string;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const fotoSiswa = hasFotoField ? sanitizeImageUrl(req.body?.foto_siswa) : existing.foto_siswa;
  if (hasFotoField && typeof req.body?.foto_siswa === 'string' && req.body.foto_siswa.trim() !== '' && !fotoSiswa) {
    res.status(400).json({ error: 'URL foto siswa tidak valid.' });
    return;
  }

  const paket =
    role !== 'siswa'
      ? ''
      : hasPaketField
        ? normalizePaket(req.body?.paket, 'siswa')
        : normalizePaket(existing.paket || 'Paket C', 'siswa');
  const nisn =
    typeof req.body?.nisn === 'string' ? req.body.nisn.trim() : existing.nisn;
  const tempatLahir =
    typeof req.body?.tempat_lahir === 'string' ? req.body.tempat_lahir.trim() : existing.tempat_lahir;
  const tanggalLahir =
    typeof req.body?.tanggal_lahir === 'string' ? req.body.tanggal_lahir.trim() : existing.tanggal_lahir;
  const jenisKelamin =
    req.body?.jenis_kelamin !== undefined
      ? normalizeJenisKelamin(req.body?.jenis_kelamin)
      : existing.jenis_kelamin;

  db.transaction(() => {
    if (password) {
      db.prepare(
        `UPDATE users
         SET nama = ?, role = ?, password_hash = ?, paket = ?, foto_siswa = ?, nisn = ?, tempat_lahir = ?, tanggal_lahir = ?, jenis_kelamin = ?
         WHERE id = ?`
      ).run(nama, role, hashPassword(password), paket, fotoSiswa, nisn, tempatLahir, tanggalLahir, jenisKelamin, id);
    } else {
      db.prepare(
        `UPDATE users
         SET nama = ?, role = ?, paket = ?, foto_siswa = ?, nisn = ?, tempat_lahir = ?, tanggal_lahir = ?, jenis_kelamin = ?
         WHERE id = ?`
      ).run(nama, role, paket, fotoSiswa, nisn, tempatLahir, tanggalLahir, jenisKelamin, id);
    }

    if (role === 'siswa' && (hasPaketField || hasFotoField || hasBiodataField)) {
      if (hasPaketField && paket) {
        db.prepare('UPDATE student_exam_cards SET kelas_program = ? WHERE user_id = ?').run(paket, id);
      }
      if (hasFotoField) {
        db.prepare('UPDATE student_exam_cards SET foto_siswa = ? WHERE user_id = ?').run(fotoSiswa, id);
      }
    }
  })();

  res.json({ updated: true });
});

app.delete('/api/admin/users/:id', requireAuth, requireRole(['admin', 'guru']), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID pengguna tidak valid.' });
    return;
  }
  if (req.user?.id === id) {
    res.status(400).json({ error: 'Anda tidak dapat menghapus akun Anda sendiri saat sedang masuk.' });
    return;
  }
  const info = db.prepare('DELETE FROM users WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

// Proctor Settings & Assignments (Pengaturan Admin)
app.get('/api/admin/proctor-settings', requireAuth, requireRole(['admin', 'guru', 'pengawas']), (_req, res) => {
  res.json({ settings: getProctorSettings() });
});

app.put('/api/admin/proctor-settings', requireAuth, requireRole(['admin']), (req, res) => {
  const wajibPengawas = req.body?.wajib_pengawas ? 1 : 0;
  const batasKeluarTab = Number(req.body?.batas_keluar_tab ?? 3);
  const autoKunci = req.body?.auto_kunci_pelanggaran ? 1 : 0;
  const izinkanReset = req.body?.izinkan_pengawas_reset ? 1 : 0;
  const jedaMenit = Number(req.body?.jeda_antar_ujian_menit ?? 15);

  if (
    !Number.isFinite(batasKeluarTab) ||
    batasKeluarTab < 1 ||
    batasKeluarTab > 50 ||
    !Number.isFinite(jedaMenit) ||
    jedaMenit < 0 ||
    jedaMenit > 240
  ) {
    res.status(400).json({ error: 'Nilai batas pindah tab (1-50) atau jeda ujian (0-240 menit) tidak valid.' });
    return;
  }

  db.prepare(
    `UPDATE proctor_settings
     SET wajib_pengawas = ?, batas_keluar_tab = ?, auto_kunci_pelanggaran = ?, izinkan_pengawas_reset = ?, jeda_antar_ujian_menit = ?
     WHERE id = 1`
  ).run(wajibPengawas, Math.round(batasKeluarTab), autoKunci, izinkanReset, Math.round(jedaMenit));

  res.json({ settings: getProctorSettings() });
});

app.get('/api/admin/proctor-assignments', requireAuth, requireRole(['admin', 'guru']), (_req, res) => {
  const assignments = db
    .prepare(
      `SELECT ep.id, ep.exam_id, ep.user_id, ep.catatan_tugas, ep.created_at,
              u.nama as nama_pengawas, u.username, u.role,
              e.judul_ujian, e.waktu_mulai, e.waktu_selesai, s.nama_mapel
       FROM exam_proctors ep
       JOIN users u ON u.id = ep.user_id
       JOIN exams e ON e.id = ep.exam_id
       JOIN subjects s ON s.id = e.subject_id
       ORDER BY e.waktu_mulai ASC, u.nama ASC`
    )
    .all();
  res.json({ assignments });
});

app.post('/api/admin/proctor-assignments', requireAuth, requireRole(['admin']), (req, res) => {
  const examId = Number(req.body?.exam_id);
  const userId = Number(req.body?.user_id);
  const catatan = typeof req.body?.catatan_tugas === 'string' ? req.body.catatan_tugas.trim() : '';

  if (!Number.isInteger(examId) || !Number.isInteger(userId)) {
    res.status(400).json({ error: 'Pilih jadwal ujian dan akun pengawas.' });
    return;
  }

  const exam = db.prepare('SELECT id FROM exams WHERE id = ?').get(examId);
  const proctor = db
    .prepare("SELECT id FROM users WHERE id = ? AND role IN ('pengawas', 'admin', 'guru')")
    .get(userId);

  if (!exam || !proctor) {
    res.status(404).json({ error: 'Jadwal ujian atau akun pengawas tidak ditemukan.' });
    return;
  }

  try {
    const info = db
      .prepare('INSERT INTO exam_proctors (exam_id, user_id, catatan_tugas) VALUES (?, ?, ?)')
      .run(examId, userId, catatan);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Pengawas tersebut sudah ditugaskan pada ujian ini.' });
  }
});

app.delete('/api/admin/proctor-assignments/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID penugasan tidak valid.' });
    return;
  }
  const info = db.prepare('DELETE FROM exam_proctors WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Penugasan pengawas tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

// CRUD Pengawas Ujian (diambil dari Data Guru)
app.get('/api/admin/proctor-roster', requireAuth, requireRole(['admin', 'guru']), (_req, res) => {
  const proctors = db
    .prepare(
      `SELECT pr.*, u.nama, u.username, u.role,
              (SELECT COUNT(*) FROM exam_proctors ep WHERE ep.user_id = pr.guru_user_id) as jumlah_ujian_diawasi
       FROM proctor_roster pr
       JOIN users u ON u.id = pr.guru_user_id
       ORDER BY u.nama ASC`
    )
    .all();
  res.json({ proctors });
});

app.post('/api/admin/proctor-roster', requireAuth, requireRole(['admin']), (req, res) => {
  const guruUserId = Number(req.body?.guru_user_id);
  const kodePengawas = typeof req.body?.kode_pengawas === 'string' ? req.body.kode_pengawas.trim() : '';
  const ruangTugas = typeof req.body?.ruang_tugas === 'string' ? req.body.ruang_tugas.trim() : '';
  const statusAktif = req.body?.status_aktif === false ? 0 : 1;
  const keterangan = typeof req.body?.keterangan === 'string' ? req.body.keterangan.trim() : '';

  if (!Number.isInteger(guruUserId)) {
    res.status(400).json({ error: 'Pilih akun guru yang akan dijadikan pengawas ujian.' });
    return;
  }

  const guru = db
    .prepare("SELECT id, nama FROM users WHERE id = ? AND role = 'guru'")
    .get(guruUserId) as { id: number; nama: string } | undefined;

  if (!guru) {
    res.status(404).json({ error: 'Data guru tidak ditemukan atau peran akun bukan guru.' });
    return;
  }

  const finalCode = kodePengawas || `PGW-G${String(guru.id).padStart(2, '0')}`;

  try {
    const info = db
      .prepare(
        `INSERT INTO proctor_roster (guru_user_id, kode_pengawas, ruang_tugas, status_aktif, keterangan)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(guruUserId, finalCode, ruangTugas, statusAktif, keterangan);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Guru tersebut sudah terdaftar dalam daftar pengawas ujian.' });
  }
});

app.put('/api/admin/proctor-roster/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  const kodePengawas = typeof req.body?.kode_pengawas === 'string' ? req.body.kode_pengawas.trim() : '';
  const ruangTugas = typeof req.body?.ruang_tugas === 'string' ? req.body.ruang_tugas.trim() : '';
  const statusAktif = req.body?.status_aktif ? 1 : 0;
  const keterangan = typeof req.body?.keterangan === 'string' ? req.body.keterangan.trim() : '';

  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID pengawas tidak valid.' });
    return;
  }

  const info = db
    .prepare(
      `UPDATE proctor_roster
       SET kode_pengawas = ?, ruang_tugas = ?, status_aktif = ?, keterangan = ?
       WHERE id = ?`
    )
    .run(kodePengawas, ruangTugas, statusAktif, keterangan, id);

  if (info.changes === 0) {
    res.status(404).json({ error: 'Data pengawas tidak ditemukan.' });
    return;
  }
  res.json({ updated: true });
});

app.delete('/api/admin/proctor-roster/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID pengawas tidak valid.' });
    return;
  }

  const existing = db
    .prepare('SELECT guru_user_id FROM proctor_roster WHERE id = ?')
    .get(id) as { guru_user_id: number } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Data pengawas tidak ditemukan.' });
    return;
  }

  db.transaction(() => {
    db.prepare('DELETE FROM exam_proctors WHERE user_id = ?').run(existing.guru_user_id);
    db.prepare('DELETE FROM proctor_roster WHERE id = ?').run(id);
  })();

  res.json({ deleted: true });
});

// CRUD Pengaturan Sesi Ujian
app.get('/api/admin/sessions', requireAuth, requireRole(['admin', 'guru', 'pengawas']), (_req, res) => {
  const sessions = db
    .prepare(
      `SELECT es.*,
              (SELECT COUNT(*) FROM student_exam_cards c WHERE c.session_id = es.id) as jumlah_peserta,
              (SELECT COUNT(*) FROM exams e WHERE e.session_id = es.id) as jumlah_ujian
       FROM exam_sessions es
       ORDER BY es.jam_mulai ASC, es.id ASC`
    )
    .all();
  res.json({ sessions });
});

app.post('/api/admin/sessions', requireAuth, requireRole(['admin']), (req, res) => {
  const kodeSesi = typeof req.body?.kode_sesi === 'string' ? req.body.kode_sesi.trim().toUpperCase() : '';
  const namaSesi = typeof req.body?.nama_sesi === 'string' ? req.body.nama_sesi.trim() : '';
  const jamMulai = typeof req.body?.jam_mulai === 'string' ? req.body.jam_mulai.trim() : '';
  const jamSelesai = typeof req.body?.jam_selesai === 'string' ? req.body.jam_selesai.trim() : '';
  const ruang = typeof req.body?.ruang === 'string' ? req.body.ruang.trim() : '';
  const kuota = Number(req.body?.kuota ?? 30);
  const keterangan = typeof req.body?.keterangan === 'string' ? req.body.keterangan.trim() : '';
  const isActive = req.body?.is_active === false ? 0 : 1;

  if (
    !kodeSesi ||
    !namaSesi ||
    !/^\d{2}:\d{2}$/.test(jamMulai) ||
    !/^\d{2}:\d{2}$/.test(jamSelesai) ||
    jamSelesai <= jamMulai ||
    !Number.isFinite(kuota) ||
    kuota < 1 ||
    kuota > 1000
  ) {
    res.status(400).json({ error: 'Lengkapi kode sesi, nama sesi, jam mulai–selesai (HH:MM), dan kuota (1-1000).' });
    return;
  }

  try {
    const info = db
      .prepare(
        `INSERT INTO exam_sessions (kode_sesi, nama_sesi, jam_mulai, jam_selesai, ruang, kuota, keterangan, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(kodeSesi, namaSesi, jamMulai, jamSelesai, ruang, Math.round(kuota), keterangan, isActive);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Kode sesi sudah digunakan.' });
  }
});

app.put('/api/admin/sessions/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  const kodeSesi = typeof req.body?.kode_sesi === 'string' ? req.body.kode_sesi.trim().toUpperCase() : '';
  const namaSesi = typeof req.body?.nama_sesi === 'string' ? req.body.nama_sesi.trim() : '';
  const jamMulai = typeof req.body?.jam_mulai === 'string' ? req.body.jam_mulai.trim() : '';
  const jamSelesai = typeof req.body?.jam_selesai === 'string' ? req.body.jam_selesai.trim() : '';
  const ruang = typeof req.body?.ruang === 'string' ? req.body.ruang.trim() : '';
  const kuota = Number(req.body?.kuota ?? 30);
  const keterangan = typeof req.body?.keterangan === 'string' ? req.body.keterangan.trim() : '';
  const isActive = req.body?.is_active ? 1 : 0;

  if (
    !Number.isInteger(id) ||
    !kodeSesi ||
    !namaSesi ||
    !/^\d{2}:\d{2}$/.test(jamMulai) ||
    !/^\d{2}:\d{2}$/.test(jamSelesai) ||
    jamSelesai <= jamMulai ||
    !Number.isFinite(kuota) ||
    kuota < 1 ||
    kuota > 1000
  ) {
    res.status(400).json({ error: 'Data pembaruan sesi ujian tidak valid.' });
    return;
  }

  try {
    const info = db
      .prepare(
        `UPDATE exam_sessions
         SET kode_sesi = ?, nama_sesi = ?, jam_mulai = ?, jam_selesai = ?, ruang = ?, kuota = ?, keterangan = ?, is_active = ?
         WHERE id = ?`
      )
      .run(kodeSesi, namaSesi, jamMulai, jamSelesai, ruang, Math.round(kuota), keterangan, isActive, id);

    if (info.changes === 0) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    res.json({ updated: true });
  } catch {
    res.status(409).json({ error: 'Kode sesi sudah digunakan oleh sesi lain.' });
  }
});

app.delete('/api/admin/sessions/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID sesi tidak valid.' });
    return;
  }
  const info = db.prepare('DELETE FROM exam_sessions WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

// CRUD Kartu Ujian Siswa + Pemberian Sesi Ujian + Foto Siswa & Paket A/B/C
app.get('/api/admin/exam-cards', requireAuth, requireRole(['admin', 'guru']), (_req, res) => {
  const cards = db
    .prepare(
      `SELECT c.id, c.user_id, c.session_id, c.nomor_peserta, c.kelas_program, c.ruang_ujian, c.nomor_meja, c.status_kartu, c.catatan, c.created_at,
              COALESCE(NULLIF(c.foto_siswa, ''), u.foto_siswa) as foto_siswa,
              u.nama as nama_siswa, u.username, u.paket, u.nisn, u.tempat_lahir, u.tanggal_lahir, u.jenis_kelamin,
              es.kode_sesi, es.nama_sesi, es.jam_mulai, es.jam_selesai, es.ruang as sesi_ruang
       FROM student_exam_cards c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN exam_sessions es ON es.id = c.session_id
       ORDER BY c.kelas_program ASC, c.nomor_peserta ASC, u.nama ASC`
    )
    .all();
  res.json({ cards });
});

app.post('/api/admin/exam-cards', requireAuth, requireRole(['admin']), (req, res) => {
  const userId = Number(req.body?.user_id);
  const rawSessionId = req.body?.session_id ? Number(req.body.session_id) : null;
  const rawNomor = typeof req.body?.nomor_peserta === 'string' ? req.body.nomor_peserta.trim() : '';
  const rawKelas = typeof req.body?.kelas_program === 'string' ? req.body.kelas_program.trim() : '';
  let ruangUjian = typeof req.body?.ruang_ujian === 'string' ? req.body.ruang_ujian.trim() : '';
  const nomorMeja = typeof req.body?.nomor_meja === 'string' ? req.body.nomor_meja.trim() : '';
  const statusKartu = req.body?.status_kartu === 'ditangguhkan' ? 'ditangguhkan' : 'aktif';
  const catatan = typeof req.body?.catatan === 'string' ? req.body.catatan.trim() : '';
  const hasFoto = req.body?.foto_siswa !== undefined;
  const uploadedFoto = hasFoto ? sanitizeImageUrl(req.body?.foto_siswa) : null;

  if (hasFoto && typeof req.body?.foto_siswa === 'string' && req.body.foto_siswa.trim() !== '' && !uploadedFoto) {
    res.status(400).json({ error: 'URL foto siswa tidak valid.' });
    return;
  }

  if (!Number.isInteger(userId)) {
    res.status(400).json({ error: 'Pilih akun siswa yang akan dibuatkan kartu ujian.' });
    return;
  }

  const student = db
    .prepare("SELECT id, nama, paket, foto_siswa FROM users WHERE id = ? AND role = 'siswa'")
    .get(userId) as { id: number; nama: string; paket: string; foto_siswa: string | null } | undefined;

  if (!student) {
    res.status(404).json({ error: 'Akun siswa tidak ditemukan.' });
    return;
  }

  let validSessionId: number | null = null;
  if (rawSessionId !== null) {
    if (!Number.isInteger(rawSessionId)) {
      res.status(400).json({ error: 'Sesi ujian tidak valid.' });
      return;
    }
    const sess = db
      .prepare('SELECT id, ruang FROM exam_sessions WHERE id = ?')
      .get(rawSessionId) as { id: number; ruang: string } | undefined;
    if (!sess) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    validSessionId = sess.id;
    if (!ruangUjian && sess.ruang) {
      ruangUjian = sess.ruang;
    }
  }

  const kelasProgram = rawKelas || student.paket || 'Paket C';
  const finalFoto = hasFoto ? uploadedFoto : student.foto_siswa;
  const nomorPeserta =
    rawNomor || `2026-PKBM-${String(student.id).padStart(4, '0')}`;

  try {
    let createdId = 0;
    db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO student_exam_cards
           (user_id, session_id, nomor_peserta, kelas_program, ruang_ujian, nomor_meja, status_kartu, catatan, foto_siswa)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          userId,
          validSessionId,
          nomorPeserta,
          kelasProgram,
          ruangUjian,
          nomorMeja,
          statusKartu,
          catatan,
          finalFoto
        );
      createdId = Number(info.lastInsertRowid);

      if (['Paket A', 'Paket B', 'Paket C'].includes(kelasProgram)) {
        db.prepare('UPDATE users SET paket = ? WHERE id = ?').run(kelasProgram, userId);
      }
      if (hasFoto) {
        db.prepare('UPDATE users SET foto_siswa = ? WHERE id = ?').run(uploadedFoto, userId);
      }
    })();

    res.status(201).json({ id: createdId, nomor_peserta: nomorPeserta });
  } catch {
    res.status(409).json({
      error: 'Siswa tersebut sudah memiliki kartu ujian atau nomor peserta sudah digunakan.',
    });
  }
});

app.post('/api/admin/exam-cards/generate-batch', requireAuth, requireRole(['admin']), (req, res) => {
  const rawSessionId = req.body?.session_id ? Number(req.body.session_id) : null;
  const rawPaket = typeof req.body?.paket === 'string' ? req.body.paket.trim() : '';
  const targetPaket = ['Paket A', 'Paket B', 'Paket C'].includes(rawPaket) ? rawPaket : null;
  const fallbackKelasProgram =
    typeof req.body?.kelas_program === 'string' && req.body.kelas_program.trim()
      ? req.body.kelas_program.trim()
      : targetPaket || 'Paket C';
  let ruangUjian = typeof req.body?.ruang_ujian === 'string' ? req.body.ruang_ujian.trim() : '';

  let validSessionId: number | null = null;
  if (rawSessionId !== null) {
    if (!Number.isInteger(rawSessionId)) {
      res.status(400).json({ error: 'Sesi ujian tidak valid.' });
      return;
    }
    const sess = db
      .prepare('SELECT id, ruang FROM exam_sessions WHERE id = ?')
      .get(rawSessionId) as { id: number; ruang: string } | undefined;
    if (!sess) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    validSessionId = sess.id;
    if (!ruangUjian && sess.ruang) ruangUjian = sess.ruang;
  }

  let query = `
    SELECT u.id, u.paket, u.foto_siswa
    FROM users u
    LEFT JOIN student_exam_cards c ON c.user_id = u.id
    WHERE u.role = 'siswa' AND c.id IS NULL
  `;
  const params: string[] = [];
  if (targetPaket) {
    query += ' AND u.paket = ?';
    params.push(targetPaket);
  }
  query += ' ORDER BY u.id ASC';

  const studentsWithoutCard = db.prepare(query).all(...params) as Array<{
    id: number;
    paket: string;
    foto_siswa: string | null;
  }>;

  if (studentsWithoutCard.length === 0) {
    res.json({ created: 0 });
    return;
  }

  const existingCount = (db.prepare('SELECT COUNT(*) as c FROM student_exam_cards').get() as { c: number }).c;
  let seq = existingCount + 1;
  let created = 0;

  const insertStmt = db.prepare(
    `INSERT INTO student_exam_cards
     (user_id, session_id, nomor_peserta, kelas_program, ruang_ujian, nomor_meja, status_kartu, catatan, foto_siswa)
     VALUES (?, ?, ?, ?, ?, ?, 'aktif', ?, ?)`
  );

  db.transaction(() => {
    for (const s of studentsWithoutCard) {
      let nomor = `2026-PKBM-${String(s.id).padStart(4, '0')}`;
      while (db.prepare('SELECT id FROM student_exam_cards WHERE nomor_peserta = ?').get(nomor)) {
        seq += 1;
        nomor = `2026-PKBM-${String(seq).padStart(4, '0')}`;
      }
      const meja = `PC-${String(seq).padStart(2, '0')}`;
      insertStmt.run(
        s.id,
        validSessionId,
        nomor,
        s.paket || fallbackKelasProgram,
        ruangUjian,
        meja,
        'Harap hadir 15 menit sebelum sesi dimulai',
        s.foto_siswa
      );
      seq += 1;
      created += 1;
    }
  })();

  res.status(201).json({ created });
});

app.put('/api/admin/exam-cards/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  const rawSessionId = req.body?.session_id ? Number(req.body.session_id) : null;
  const nomorPeserta = typeof req.body?.nomor_peserta === 'string' ? req.body.nomor_peserta.trim() : '';
  const kelasProgram = typeof req.body?.kelas_program === 'string' ? req.body.kelas_program.trim() : 'Paket C';
  let ruangUjian = typeof req.body?.ruang_ujian === 'string' ? req.body.ruang_ujian.trim() : '';
  const nomorMeja = typeof req.body?.nomor_meja === 'string' ? req.body.nomor_meja.trim() : '';
  const statusKartu = req.body?.status_kartu === 'ditangguhkan' ? 'ditangguhkan' : 'aktif';
  const catatan = typeof req.body?.catatan === 'string' ? req.body.catatan.trim() : '';
  const hasFoto = req.body?.foto_siswa !== undefined;
  const uploadedFoto = hasFoto ? sanitizeImageUrl(req.body?.foto_siswa) : null;

  if (hasFoto && typeof req.body?.foto_siswa === 'string' && req.body.foto_siswa.trim() !== '' && !uploadedFoto) {
    res.status(400).json({ error: 'URL foto siswa tidak valid.' });
    return;
  }

  if (!Number.isInteger(id) || !nomorPeserta) {
    res.status(400).json({ error: 'ID kartu dan nomor peserta wajib diisi.' });
    return;
  }

  const existingCard = db
    .prepare('SELECT id, user_id, foto_siswa FROM student_exam_cards WHERE id = ?')
    .get(id) as { id: number; user_id: number; foto_siswa: string | null } | undefined;

  if (!existingCard) {
    res.status(404).json({ error: 'Kartu ujian siswa tidak ditemukan.' });
    return;
  }

  let validSessionId: number | null = null;
  if (rawSessionId !== null) {
    if (!Number.isInteger(rawSessionId)) {
      res.status(400).json({ error: 'Sesi ujian tidak valid.' });
      return;
    }
    const sess = db
      .prepare('SELECT id, ruang FROM exam_sessions WHERE id = ?')
      .get(rawSessionId) as { id: number; ruang: string } | undefined;
    if (!sess) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    validSessionId = sess.id;
    if (!ruangUjian && sess.ruang) ruangUjian = sess.ruang;
  }

  const finalFoto = hasFoto ? uploadedFoto : existingCard.foto_siswa;

  try {
    db.transaction(() => {
      db.prepare(
        `UPDATE student_exam_cards
         SET session_id = ?, nomor_peserta = ?, kelas_program = ?, ruang_ujian = ?, nomor_meja = ?, status_kartu = ?, catatan = ?, foto_siswa = ?
         WHERE id = ?`
      ).run(validSessionId, nomorPeserta, kelasProgram || 'Paket C', ruangUjian, nomorMeja, statusKartu, catatan, finalFoto, id);

      if (['Paket A', 'Paket B', 'Paket C'].includes(kelasProgram)) {
        db.prepare('UPDATE users SET paket = ? WHERE id = ?').run(kelasProgram, existingCard.user_id);
      }
      if (hasFoto) {
        db.prepare('UPDATE users SET foto_siswa = ? WHERE id = ?').run(uploadedFoto, existingCard.user_id);
      }
    })();

    res.json({ updated: true });
  } catch {
    res.status(409).json({ error: 'Nomor peserta sudah digunakan oleh kartu lain.' });
  }
});

app.delete('/api/admin/exam-cards/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID kartu ujian tidak valid.' });
    return;
  }
  const info = db.prepare('DELETE FROM student_exam_cards WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Kartu ujian tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

app.get('/api/admin/php-bundle', requireAuth, requireRole(['admin', 'guru']), (_req, res) => {
  res.json({ files: PHP_PROJECT_FILES });
});

function hasProctorAccess(user: AuthUser): boolean {
  if (user.role === 'admin' || user.role === 'pengawas') return true;
  if (user.role === 'guru') {
    const row = db
      .prepare('SELECT id FROM proctor_roster WHERE guru_user_id = ? AND status_aktif = 1')
      .get(user.id);
    return Boolean(row);
  }
  return false;
}

// ============================================================================
// PROCTOR MONITORING ROUTES (PENGAWAS, GURU PENGAWAS, & ADMIN)
// ============================================================================
app.get('/api/proctor/exams', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!req.user || !hasProctorAccess(req.user)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses pengawas ujian.' });
    return;
  }
  const settings = getProctorSettings();
  const userId = req.user.id;
  const isAdmin = req.user.role === 'admin';

  let rows: Array<Record<string, unknown>>;
  if (isAdmin || settings.wajib_pengawas === 0) {
    rows = db
      .prepare(
        `SELECT e.id, e.subject_id, e.session_id, e.judul_ujian, e.durasi_menit, e.waktu_mulai, e.waktu_selesai,
                e.status_acak_soal, e.target_paket, e.wajib_token, s.nama_mapel,
                (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) as jumlah_soal,
                (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id AND r.status_ujian = 'sedang_mengerjakan' AND r.is_locked = 0) as jumlah_aktif,
                (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id AND r.status_ujian = 'sedang_mengerjakan' AND r.is_locked = 1) as jumlah_terkunci,
                (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id AND r.status_ujian = 'selesai') as jumlah_selesai,
                (SELECT ep.catatan_tugas FROM exam_proctors ep WHERE ep.exam_id = e.id AND ep.user_id = ?) as catatan_tugas
         FROM exams e
         JOIN subjects s ON s.id = e.subject_id
         ORDER BY e.waktu_mulai ASC`
      )
      .all(userId) as Array<Record<string, unknown>>;
  } else {
    rows = db
      .prepare(
        `SELECT e.id, e.subject_id, e.session_id, e.judul_ujian, e.durasi_menit, e.waktu_mulai, e.waktu_selesai,
                e.status_acak_soal, e.target_paket, e.wajib_token, s.nama_mapel, ep.catatan_tugas,
                (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) as jumlah_soal,
                (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id AND r.status_ujian = 'sedang_mengerjakan' AND r.is_locked = 0) as jumlah_aktif,
                (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id AND r.status_ujian = 'sedang_mengerjakan' AND r.is_locked = 1) as jumlah_terkunci,
                (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id AND r.status_ujian = 'selesai') as jumlah_selesai
         FROM exam_proctors ep
         JOIN exams e ON e.id = ep.exam_id
         JOIN subjects s ON s.id = e.subject_id
         WHERE ep.user_id = ?
         ORDER BY e.waktu_mulai ASC`
      )
      .all(userId) as Array<Record<string, unknown>>;
  }

  res.json({ exams: rows, settings });
});

app.get('/api/proctor/exams/:examId/monitor', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!req.user || !hasProctorAccess(req.user)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses pengawas ujian.' });
    return;
  }
  const examId = Number(req.params.examId);
  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'ID ujian tidak valid.' });
    return;
  }

  const settings = getProctorSettings();
  if (req.user.role !== 'admin' && settings.wajib_pengawas === 1) {
    const assigned = db
      .prepare('SELECT id FROM exam_proctors WHERE exam_id = ? AND user_id = ?')
      .get(examId, req.user.id);
    if (!assigned) {
      res.status(403).json({ error: 'Anda belum ditugaskan mengawasi jadwal ujian ini.' });
      return;
    }
  }

  const exam = db
    .prepare(
      `SELECT e.id, e.subject_id, e.session_id, e.judul_ujian, e.durasi_menit, e.waktu_mulai, e.waktu_selesai,
              e.status_acak_soal, e.target_paket, e.wajib_token, s.nama_mapel,
              (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) as jumlah_soal
       FROM exams e
       JOIN subjects s ON s.id = e.subject_id
       WHERE e.id = ?`
    )
    .get(examId) as (ExamRow & { nama_mapel: string; jumlah_soal: number }) | undefined;

  if (!exam) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const rawParticipants = db
    .prepare(
      `SELECT r.*, u.nama as nama_siswa, u.username,
              (SELECT COUNT(*) FROM exam_answers a WHERE a.exam_id = r.exam_id AND a.user_id = r.user_id AND a.jawaban_siswa IS NOT NULL) as jumlah_dijawab
       FROM exam_results r
       JOIN users u ON u.id = r.user_id
       WHERE r.exam_id = ?
       ORDER BY r.is_locked DESC, r.status_ujian ASC, u.nama ASC`
    )
    .all(examId) as Array<
    ExamResultRow & { nama_siswa: string; username: string; jumlah_dijawab: number }
  >;

  const participants = rawParticipants.map((p) => {
    let current = p;
    let sisaDetik = 0;
    if (p.status_ujian === 'sedang_mengerjakan') {
      sisaDetik = computeRemainingSeconds(exam, p);
      if (sisaDetik <= 0) {
        const finalized = finalizeExamAttempt(examId, p.user_id);
        current = { ...p, ...finalized };
        sisaDetik = 0;
      }
    }
    return {
      id: current.id,
      user_id: current.user_id,
      nama_siswa: current.nama_siswa,
      username: current.username,
      status_ujian: current.status_ujian,
      is_locked: Boolean(current.is_locked),
      tab_switches: current.tab_switches ?? 0,
      proctor_note: current.proctor_note || '',
      jumlah_dijawab: current.jumlah_dijawab,
      jumlah_soal: exam.jumlah_soal,
      total_skor: current.total_skor,
      sisa_detik: sisaDetik,
      waktu_mulai_kerja: current.waktu_mulai_kerja,
      waktu_selesai_kerja: current.waktu_selesai_kerja,
    };
  });

  const incidents = db
    .prepare(
      `SELECT i.*, s.nama as nama_siswa, s.username, p.nama as nama_pengawas
       FROM exam_incidents i
       JOIN users s ON s.id = i.user_id
       LEFT JOIN users p ON p.id = i.proctor_id
       WHERE i.exam_id = ?
       ORDER BY i.id DESC
       LIMIT 50`
    )
    .all(examId);

  res.json({ exam, settings, participants, incidents });
});

app.post('/api/proctor/exams/:examId/action', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!req.user || !hasProctorAccess(req.user)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses pengawas ujian.' });
    return;
  }
  const examId = Number(req.params.examId);
  const userId = Number(req.body?.user_id);
  const action = req.body?.action;
  const keterangan = typeof req.body?.keterangan === 'string' ? req.body.keterangan.trim() : '';

  if (
    !Number.isInteger(examId) ||
    !Number.isInteger(userId) ||
    !['lock', 'unlock', 'warn', 'force_submit', 'note'].includes(action)
  ) {
    res.status(400).json({ error: 'Permintaan tindakan pengawasan tidak valid.' });
    return;
  }

  const settings = getProctorSettings();
  if (req.user.role !== 'admin' && settings.wajib_pengawas === 1) {
    const assigned = db
      .prepare('SELECT id FROM exam_proctors WHERE exam_id = ? AND user_id = ?')
      .get(examId, req.user.id);
    if (!assigned) {
      res.status(403).json({ error: 'Anda tidak ditugaskan pada jadwal ujian ini.' });
      return;
    }
  }

  const attempt = db
    .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
    .get(examId, userId) as ExamResultRow | undefined;

  if (!attempt) {
    res.status(404).json({ error: 'Peserta belum memulai sesi ujian ini.' });
    return;
  }

  if ((action === 'unlock' || action === 'force_submit') && req.user!.role !== 'admin' && settings.izinkan_pengawas_reset === 0) {
    res.status(403).json({ error: 'Pengaturan Admin tidak mengizinkan pengawas membuka kunci atau memaksa selesai ujian.' });
    return;
  }

  const insertIncident = db.prepare(
    'INSERT INTO exam_incidents (exam_id, user_id, proctor_id, jenis, keterangan) VALUES (?, ?, ?, ?, ?)'
  );

  if (action === 'lock') {
    const note = keterangan || 'Sesi dikunci oleh pengawas ujian.';
    db.prepare('UPDATE exam_results SET is_locked = 1, proctor_note = ? WHERE exam_id = ? AND user_id = ?').run(
      note,
      examId,
      userId
    );
    insertIncident.run(examId, userId, req.user!.id, 'locked', note);
  } else if (action === 'unlock') {
    const note = keterangan || 'Kunci sesi dibuka oleh pengawas.';
    db.prepare('UPDATE exam_results SET is_locked = 0, proctor_note = ? WHERE exam_id = ? AND user_id = ?').run(
      '',
      examId,
      userId
    );
    insertIncident.run(examId, userId, req.user!.id, 'unlocked', note);
  } else if (action === 'warn') {
    const note = keterangan || 'Peringatan pengawas: harap tetap fokus pada halaman ujian.';
    db.prepare('UPDATE exam_results SET proctor_note = ? WHERE exam_id = ? AND user_id = ?').run(
      note,
      examId,
      userId
    );
    insertIncident.run(examId, userId, req.user!.id, 'warning', note);
  } else if (action === 'force_submit') {
    const note = keterangan || 'Ujian diselesaikan paksa oleh pengawas.';
    db.prepare('UPDATE exam_results SET is_locked = 0, proctor_note = ? WHERE exam_id = ? AND user_id = ?').run(
      note,
      examId,
      userId
    );
    finalizeExamAttempt(examId, userId);
    insertIncident.run(examId, userId, req.user!.id, 'force_submit', note);
  } else {
    insertIncident.run(examId, userId, req.user!.id, 'note', keterangan || 'Catatan pengawas.');
  }

  res.json({ ok: true });
});

// Student Materials Endpoint (filtered by Admin-set Paket & Exam Session)
app.get('/api/student/materials', requireAuth, requireRole(['siswa']), (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const studentCtx = getStudentProfileContext(userId);

  const rawMaterials = db
    .prepare(
      `SELECT m.*, s.nama_mapel, e.judul_ujian, e.target_paket as exam_target_paket, e.session_id as exam_session_id
       FROM materials m
       JOIN subjects s ON s.id = m.subject_id
       LEFT JOIN exams e ON e.id = m.exam_id
       ORDER BY m.id DESC`
    )
    .all() as Array<
    Record<string, unknown> & {
      target_paket: string | null;
      exam_id: number | null;
      exam_target_paket: string | null;
      exam_session_id: number | null;
    }
  >;

  const materials = rawMaterials
    .filter((m) => {
      const matPaket = m.target_paket || 'ALL';
      if (matPaket !== 'ALL' && studentCtx.paket !== matPaket) {
        return false;
      }
      if (m.exam_id !== null) {
        const examEligible = isStudentEligibleForExam(studentCtx, {
          target_paket: m.exam_target_paket || 'ALL',
          session_id: m.exam_session_id ?? null,
        });
        if (!examEligible.ok) return false;
      }
      return true;
    })
    .map(({ exam_target_paket: _etp, exam_session_id: _esid, ...rest }) => rest);

  res.json({ materials });
});

// ============================================================================
// STUDENT ROUTES (SISWA)
// ============================================================================
app.get('/api/student/my-card', requireAuth, requireRole(['siswa']), (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const card = db
    .prepare(
      `SELECT c.id, c.user_id, c.session_id, c.nomor_peserta, c.kelas_program, c.ruang_ujian, c.nomor_meja, c.status_kartu, c.catatan, c.created_at,
              COALESCE(NULLIF(c.foto_siswa, ''), u.foto_siswa) as foto_siswa,
              u.nama as nama_siswa, u.username, u.paket, u.nisn, u.tempat_lahir, u.tanggal_lahir, u.jenis_kelamin,
              es.kode_sesi, es.nama_sesi, es.jam_mulai, es.jam_selesai, es.ruang as sesi_ruang
       FROM student_exam_cards c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN exam_sessions es ON es.id = c.session_id
       WHERE c.user_id = ?`
    )
    .get(userId);
  res.json({ card: card || null });
});

app.get('/api/student/exams', requireAuth, requireRole(['siswa']), (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const studentCtx = getStudentProfileContext(userId);
  const studentPaketForQuestions = studentCtx.paket || 'ALL';

  // NEVER select token_ujian in student exam listings
  const rows = db
    .prepare(
      `SELECT e.id, e.subject_id, e.session_id, e.judul_ujian, e.durasi_menit, e.waktu_mulai, e.waktu_selesai,
              e.status_acak_soal, e.target_paket, e.wajib_token, s.nama_mapel,
              es.kode_sesi, es.nama_sesi, es.jam_mulai as sesi_jam_mulai, es.jam_selesai as sesi_jam_selesai,
              (SELECT COUNT(*) FROM questions q
               WHERE q.exam_id = e.id AND (q.tingkatan_paket = 'ALL' OR q.tingkatan_paket = ?)) as jumlah_soal
       FROM exams e
       JOIN subjects s ON s.id = e.subject_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       ORDER BY e.waktu_mulai ASC`
    )
    .all(studentPaketForQuestions) as Array<
    Omit<ExamRow, 'token_ujian' | 'token_updated_at'> & {
      nama_mapel: string;
      kode_sesi: string | null;
      nama_sesi: string | null;
      sesi_jam_mulai: string | null;
      sesi_jam_selesai: string | null;
      jumlah_soal: number;
    }
  >;

  const allMaterials = db
    .prepare('SELECT id, subject_id, exam_id, judul_materi, ringkasan, target_paket FROM materials ORDER BY id DESC')
    .all() as Array<{
    id: number;
    subject_id: number;
    exam_id: number | null;
    judul_materi: string;
    ringkasan: string;
    target_paket: string;
  }>;

  const nowMs = Date.now();
  const visibleExams: Array<Record<string, unknown>> = [];

  for (const exam of rows) {
    let attempt = db
      .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
      .get(exam.id, userId) as ExamResultRow | undefined;

    const eligibility = isStudentEligibleForExam(studentCtx, exam);
    if (!eligibility.ok && !attempt) {
      continue;
    }

    let sisaDetik: number | null = null;
    if (attempt && attempt.status_ujian === 'sedang_mengerjakan') {
      sisaDetik = computeRemainingSeconds(exam, attempt);
      if (sisaDetik <= 0) {
        attempt = finalizeExamAttempt(exam.id, userId);
        sisaDetik = 0;
      }
    }

    const startMs = new Date(exam.waktu_mulai).getTime();
    const endMs = new Date(exam.waktu_selesai).getTime();
    let scheduleStatus: 'aktif' | 'belum_mulai' | 'berakhir' = 'aktif';
    if (nowMs < startMs) scheduleStatus = 'belum_mulai';
    else if (nowMs > endMs) scheduleStatus = 'berakhir';

    const linkedMaterials = allMaterials
      .filter((m) => {
        const matPkg = m.target_paket || 'ALL';
        if (matPkg !== 'ALL' && studentCtx.paket !== matPkg) return false;
        if (m.exam_id === exam.id) return true;
        return m.exam_id === null && m.subject_id === exam.subject_id;
      })
      .map((m) => ({
        id: m.id,
        judul_materi: m.judul_materi,
        ringkasan: m.ringkasan,
      }));

    visibleExams.push({
      id: exam.id,
      subject_id: exam.subject_id,
      session_id: exam.session_id,
      nama_mapel: exam.nama_mapel,
      kode_sesi: exam.kode_sesi,
      nama_sesi: exam.nama_sesi,
      sesi_jam_mulai: exam.sesi_jam_mulai,
      sesi_jam_selesai: exam.sesi_jam_selesai,
      judul_ujian: exam.judul_ujian,
      durasi_menit: exam.durasi_menit,
      waktu_mulai: exam.waktu_mulai,
      waktu_selesai: exam.waktu_selesai,
      status_acak_soal: Boolean(exam.status_acak_soal),
      target_paket: exam.target_paket || 'ALL',
      wajib_token: Boolean(exam.wajib_token),
      linked_materials: linkedMaterials,
      jumlah_soal: exam.jumlah_soal,
      schedule_status: scheduleStatus,
      attempt_status: attempt ? attempt.status_ujian : 'belum_dikerjakan',
      total_skor: attempt?.status_ujian === 'selesai' ? attempt.total_skor : null,
      waktu_selesai_kerja: attempt?.waktu_selesai_kerja ?? null,
      sisa_detik: sisaDetik,
    });
  }

  res.json({ exams: visibleExams });
});

app.post('/api/student/exams/:examId/start', requireAuth, requireRole(['siswa']), (req: AuthenticatedRequest, res) => {
  const examId = Number(req.params.examId);
  const userId = req.user!.id;

  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'ID ujian tidak valid.' });
    return;
  }

  const studentCtx = getStudentProfileContext(userId);
  if (studentCtx.status_kartu === 'ditangguhkan') {
    res.status(403).json({
      error: 'Kartu ujian Anda sedang ditangguhkan oleh Admin/Panitia. Hubungi pengawas untuk konfirmasi.',
    });
    return;
  }

  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as ExamRow | undefined;
  if (!exam) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  let attempt = db
    .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
    .get(examId, userId) as ExamResultRow | undefined;

  const eligibility = isStudentEligibleForExam(studentCtx, exam);
  if (!eligibility.ok && !attempt) {
    res.status(403).json({ error: eligibility.error || 'Ujian ini tidak ditujukan untuk akun Anda.' });
    return;
  }

  const studentPaketForQuestions = studentCtx.paket || 'ALL';
  const questionRows = db
    .prepare(
      "SELECT id FROM questions WHERE exam_id = ? AND (tingkatan_paket = 'ALL' OR tingkatan_paket = ?) ORDER BY id ASC"
    )
    .all(examId, studentPaketForQuestions) as Array<{ id: number }>;

  if (questionRows.length === 0) {
    res.status(400).json({
      error: `Belum ada butir soal untuk tingkatan ${studentCtx.paket || 'Anda'} pada ujian ini.`,
    });
    return;
  }

  if (attempt) {
    if (attempt.status_ujian === 'selesai') {
      res.status(409).json({ error: 'Anda sudah menyelesaikan ujian ini.' });
      return;
    }
    const sisaDetik = computeRemainingSeconds(exam, attempt);
    if (sisaDetik <= 0) {
      const finalized = finalizeExamAttempt(examId, userId);
      res.status(409).json({ error: 'Waktu pengerjaan Anda telah habis.', result: finalized });
      return;
    }
    res.json({ started: true, sisa_detik: sisaDetik });
    return;
  }

  const nowMs = Date.now();
  const startMs = new Date(exam.waktu_mulai).getTime();
  const endMs = new Date(exam.waktu_selesai).getTime();
  if (nowMs < startMs || nowMs > endMs) {
    res.status(403).json({ error: 'Ujian tidak berada dalam rentang jadwal aktif yang ditetapkan Admin.' });
    return;
  }

  const effectivePaket: 'Paket A' | 'Paket B' | 'Paket C' =
    studentCtx.paket === 'Paket A' || studentCtx.paket === 'Paket B' || studentCtx.paket === 'Paket C'
      ? studentCtx.paket
      : exam.target_paket === 'Paket A' || exam.target_paket === 'Paket B' || exam.target_paket === 'Paket C'
        ? exam.target_paket
        : 'Paket C';

  const submittedToken =
    typeof req.body?.token_ujian === 'string' ? req.body.token_ujian.trim().toUpperCase() : '';
  if (exam.wajib_token === 1) {
    if (!submittedToken) {
      res.status(400).json({
        error: `Masukkan token ujian acak (${effectivePaket}) yang diberikan oleh Admin untuk memulai ujian.`,
      });
      return;
    }
    const activeTokenInfo = getOrRotatePaketSubjectToken(effectivePaket, exam.subject_id, false);
    if (!verifyExamTokenConstantTime(submittedToken, activeTokenInfo.token_ujian)) {
      res.status(403).json({
        error: `Token ujian untuk ${effectivePaket} tidak sesuai atau telah kedaluwarsa (berubah setiap 5 menit). Minta token terbaru dari Admin.`,
      });
      return;
    }
  }

  const ids = questionRows.map((q) => q.id);
  const orderedIds = exam.status_acak_soal ? fisherYatesShuffle(ids) : ids;

  db.prepare(
    `INSERT INTO exam_results (exam_id, user_id, total_skor, waktu_mulai_kerja, status_ujian, question_order, token_verified)
     VALUES (?, ?, 0, ?, 'sedang_mengerjakan', ?, ?)`
  ).run(
    examId,
    userId,
    new Date().toISOString(),
    JSON.stringify(orderedIds),
    exam.wajib_token === 1 ? submittedToken : ''
  );

  const created = db
    .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
    .get(examId, userId) as ExamResultRow;

  res.status(201).json({
    started: true,
    sisa_detik: computeRemainingSeconds(exam, created),
  });
});

app.get('/api/student/exams/:examId/session', requireAuth, requireRole(['siswa']), (req: AuthenticatedRequest, res) => {
  const examId = Number(req.params.examId);
  const userId = req.user!.id;

  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'ID ujian tidak valid.' });
    return;
  }

  const exam = db
    .prepare(
      `SELECT e.id, e.subject_id, e.session_id, e.judul_ujian, e.durasi_menit, e.waktu_mulai, e.waktu_selesai,
              e.status_acak_soal, e.target_paket, e.wajib_token, s.nama_mapel
       FROM exams e
       JOIN subjects s ON s.id = e.subject_id
       WHERE e.id = ?`
    )
    .get(examId) as (Omit<ExamRow, 'token_ujian' | 'token_updated_at'> & { nama_mapel: string }) | undefined;

  if (!exam) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  let attempt = db
    .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
    .get(examId, userId) as ExamResultRow | undefined;

  const studentCtx = getStudentProfileContext(userId);
  const eligibility = isStudentEligibleForExam(studentCtx, exam);
  if (!eligibility.ok && !attempt) {
    res.status(403).json({ error: eligibility.error || 'Ujian ini tidak ditujukan untuk akun Anda.' });
    return;
  }

  if (!attempt) {
    res.status(404).json({ error: 'Sesi ujian belum dimulai. Masukkan token ujian acak dari Admin terlebih dahulu.' });
    return;
  }

  if (attempt.status_ujian === 'sedang_mengerjakan') {
    const remaining = computeRemainingSeconds(exam, attempt);
    if (remaining <= 0) {
      attempt = finalizeExamAttempt(examId, userId);
    }
  }

  const studentPaketForQuestions = studentCtx.paket || 'ALL';

  if (attempt.status_ujian === 'selesai') {
    const totalQuestions = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM questions WHERE exam_id = ? AND (tingkatan_paket = 'ALL' OR tingkatan_paket = ?)"
        )
        .get(examId, studentPaketForQuestions) as { c: number }
    ).c;
    const answeredCount = (
      db
        .prepare(
          'SELECT COUNT(*) as c FROM exam_answers WHERE exam_id = ? AND user_id = ? AND jawaban_siswa IS NOT NULL'
        )
        .get(examId, userId) as { c: number }
    ).c;

    res.json({
      status: 'selesai',
      exam: {
        id: exam.id,
        judul_ujian: exam.judul_ujian,
        nama_mapel: exam.nama_mapel,
        durasi_menit: exam.durasi_menit,
      },
      result: {
        total_skor: attempt.total_skor,
        waktu_mulai_kerja: attempt.waktu_mulai_kerja,
        waktu_selesai_kerja: attempt.waktu_selesai_kerja,
        jumlah_soal: totalQuestions,
        jumlah_dijawab: answeredCount,
      },
    });
    return;
  }

  const proctorSettings = getProctorSettings();
  if (attempt.is_locked) {
    res.json({
      status: 'terkunci',
      exam: {
        id: exam.id,
        judul_ujian: exam.judul_ujian,
        nama_mapel: exam.nama_mapel,
        durasi_menit: exam.durasi_menit,
      },
      sisa_detik: computeRemainingSeconds(exam, attempt),
      tab_switches: attempt.tab_switches ?? 0,
      proctor_note: attempt.proctor_note || 'Sesi ujian Anda dikunci oleh pengawas.',
      proctor_settings: {
        batas_keluar_tab: proctorSettings.batas_keluar_tab,
        auto_kunci_pelanggaran: Boolean(proctorSettings.auto_kunci_pelanggaran),
      },
    });
    return;
  }

  // Note: NEVER select kunci_jawaban or pembahasan for active student exam session
  const allQuestions = db
    .prepare(
      "SELECT id, exam_id, pertanyaan, gambar_soal, opsi_a, opsi_b, opsi_c, opsi_d, bobot_nilai, topik FROM questions WHERE exam_id = ? AND (tingkatan_paket = 'ALL' OR tingkatan_paket = ?)"
    )
    .all(examId, studentPaketForQuestions) as Array<
    Omit<QuestionRow, 'kunci_jawaban' | 'pembahasan' | 'tingkat_kesukaran' | 'tingkatan_paket'>
  >;

  const questionMap = new Map(allQuestions.map((q) => [q.id, q]));
  let orderedQuestions = allQuestions;

  if (attempt.question_order) {
    try {
      const orderIds = JSON.parse(attempt.question_order) as number[];
      const mapped = orderIds
        .map((qid) => questionMap.get(qid))
        .filter((q): q is Omit<QuestionRow, 'kunci_jawaban' | 'pembahasan' | 'tingkat_kesukaran'> => Boolean(q));
      const existingIds = new Set(mapped.map((q) => q.id));
      const extras = allQuestions.filter((q) => !existingIds.has(q.id));
      orderedQuestions = [...mapped, ...extras];
    } catch {
      orderedQuestions = allQuestions;
    }
  }

  const answerRows = db
    .prepare('SELECT question_id, jawaban_siswa, is_ragu FROM exam_answers WHERE exam_id = ? AND user_id = ?')
    .all(examId, userId) as Array<{
    question_id: number;
    jawaban_siswa: 'A' | 'B' | 'C' | 'D' | null;
    is_ragu: number;
  }>;

  const answers: Record<number, { jawaban_siswa: 'A' | 'B' | 'C' | 'D' | null; is_ragu: boolean }> = {};
  for (const ans of answerRows) {
    answers[ans.question_id] = {
      jawaban_siswa: ans.jawaban_siswa,
      is_ragu: Boolean(ans.is_ragu),
    };
  }

  res.json({
    status: 'sedang_mengerjakan',
    exam: {
      id: exam.id,
      judul_ujian: exam.judul_ujian,
      nama_mapel: exam.nama_mapel,
      durasi_menit: exam.durasi_menit,
      status_acak_soal: Boolean(exam.status_acak_soal),
    },
    sisa_detik: computeRemainingSeconds(exam, attempt),
    tab_switches: attempt.tab_switches ?? 0,
    proctor_note: attempt.proctor_note || '',
    proctor_settings: {
      batas_keluar_tab: proctorSettings.batas_keluar_tab,
      auto_kunci_pelanggaran: Boolean(proctorSettings.auto_kunci_pelanggaran),
    },
    questions: orderedQuestions,
    answers,
  });
});

app.post('/api/student/exams/:examId/incident', requireAuth, requireRole(['siswa']), (req: AuthenticatedRequest, res) => {
  const examId = Number(req.params.examId);
  const userId = req.user!.id;

  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'ID ujian tidak valid.' });
    return;
  }

  const attempt = db
    .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
    .get(examId, userId) as ExamResultRow | undefined;

  if (!attempt || attempt.status_ujian !== 'sedang_mengerjakan') {
    res.json({ ok: true });
    return;
  }

  const settings = getProctorSettings();
  const nextCount = (attempt.tab_switches ?? 0) + 1;
  const shouldLock =
    settings.auto_kunci_pelanggaran === 1 && nextCount >= settings.batas_keluar_tab;

  const lockNote = shouldLock
    ? `Sesi dikunci otomatis karena berpindah tab/layar sebanyak ${nextCount} kali (batas: ${settings.batas_keluar_tab}).`
    : attempt.proctor_note || '';

  db.prepare(
    'UPDATE exam_results SET tab_switches = ?, is_locked = ?, proctor_note = ? WHERE exam_id = ? AND user_id = ?'
  ).run(nextCount, shouldLock ? 1 : attempt.is_locked, lockNote, examId, userId);

  db.prepare(
    'INSERT INTO exam_incidents (exam_id, user_id, jenis, keterangan) VALUES (?, ?, ?, ?)'
  ).run(
    examId,
    userId,
    shouldLock ? 'locked' : 'tab_switch',
    shouldLock
      ? lockNote
      : `Siswa meninggalkan fokus tab ujian (kejadian ke-${nextCount}).`
  );

  res.json({
    tab_switches: nextCount,
    is_locked: Boolean(shouldLock || attempt.is_locked),
    proctor_note: lockNote,
  });
});

app.post('/api/student/exams/:examId/answer', requireAuth, requireRole(['siswa']), (req: AuthenticatedRequest, res) => {
  const examId = Number(req.params.examId);
  const userId = req.user!.id;
  const questionId = Number(req.body?.question_id);
  const rawJawaban = req.body?.jawaban_siswa ?? null;
  const isRagu = req.body?.is_ragu ? 1 : 0;

  if (
    !Number.isInteger(examId) ||
    !Number.isInteger(questionId) ||
    (rawJawaban !== null && !['A', 'B', 'C', 'D'].includes(rawJawaban))
  ) {
    res.status(400).json({ error: 'Format jawaban tidak valid.' });
    return;
  }

  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as ExamRow | undefined;
  const attempt = db
    .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
    .get(examId, userId) as ExamResultRow | undefined;

  if (!exam || !attempt) {
    res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    return;
  }

  if (attempt.status_ujian === 'selesai') {
    res.status(409).json({ error: 'Ujian sudah diselesaikan.', expired: true });
    return;
  }

  if (attempt.is_locked) {
    res.status(423).json({
      locked: true,
      error: attempt.proctor_note || 'Sesi ujian dikunci oleh pengawas.',
    });
    return;
  }

  const remaining = computeRemainingSeconds(exam, attempt);
  if (remaining <= 0) {
    const finalized = finalizeExamAttempt(examId, userId);
    res.status(409).json({
      expired: true,
      error: 'Waktu ujian telah habis dan jawaban dikirim otomatis.',
      result: finalized,
    });
    return;
  }

  const questionExists = db
    .prepare('SELECT id FROM questions WHERE id = ? AND exam_id = ?')
    .get(questionId, examId);
  if (!questionExists) {
    res.status(404).json({ error: 'Soal tidak terdaftar pada ujian ini.' });
    return;
  }

  db.prepare(
    `INSERT INTO exam_answers (exam_id, user_id, question_id, jawaban_siswa, is_ragu)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(exam_id, user_id, question_id)
     DO UPDATE SET jawaban_siswa = excluded.jawaban_siswa, is_ragu = excluded.is_ragu`
  ).run(examId, userId, questionId, rawJawaban, isRagu);

  res.json({
    saved: true,
    sisa_detik: remaining,
  });
});

app.post('/api/student/exams/:examId/submit', requireAuth, requireRole(['siswa']), (req: AuthenticatedRequest, res) => {
  const examId = Number(req.params.examId);
  const userId = req.user!.id;

  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'ID ujian tidak valid.' });
    return;
  }

  const attempt = db
    .prepare('SELECT * FROM exam_results WHERE exam_id = ? AND user_id = ?')
    .get(examId, userId) as ExamResultRow | undefined;

  if (!attempt) {
    res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    return;
  }

  if (attempt.status_ujian === 'selesai') {
    res.json({ status: 'selesai', total_skor: attempt.total_skor });
    return;
  }

  if (attempt.is_locked) {
    res.status(423).json({
      locked: true,
      error: 'Sesi Anda sedang dikunci pengawas. Hubungi pengawas untuk membuka kunci atau menyelesaikan ujian.',
    });
    return;
  }

  const finalized = finalizeExamAttempt(examId, userId);
  res.json({
    status: 'selesai',
    total_skor: finalized.total_skor,
    waktu_selesai_kerja: finalized.waktu_selesai_kerja,
  });
});

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC FILES
// ============================================================================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aplikasi ujian online PKBM AL-ABROR PALMERAH running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
