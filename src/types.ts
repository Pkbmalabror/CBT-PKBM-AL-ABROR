export type UserRole = 'admin' | 'guru' | 'pengawas' | 'siswa';
export type StudentPackage = 'Paket A' | 'Paket B' | 'Paket C';
export type ExamTargetPaket = 'ALL' | StudentPackage;

export const EXAM_TITLE_OPTIONS = [
  'Asesmen Sumatif Tengah Semester 1',
  'Asesment Sumatif Akhir Semester 1',
  'Asesmen Sumatif Tengah Semester 2',
  'Asesment Sumatif Akhir Semester 2',
] as const;

export interface User {
  id: number;
  nama: string;
  username: string;
  role: UserRole;
  paket?: StudentPackage | '';
  foto_siswa?: string | null;
  nisn?: string;
  tempat_lahir?: string;
  tanggal_lahir?: string;
  jenis_kelamin?: 'L' | 'P' | '';
  created_at?: string;
}

export interface Subject {
  id: number;
  nama_mapel: string;
  jumlah_ujian?: number;
  jumlah_soal?: number;
  jumlah_materi?: number;
}

export interface PaketSubjectToken {
  paket: StudentPackage;
  subject_id: number;
  nama_mapel?: string;
  token_ujian: string;
  updated_at: string;
  expires_at: string;
  remaining_seconds: number;
}

export interface AdminTokensResponse {
  rotation_interval_seconds: number;
  remaining_seconds: number;
  expires_at: string;
  subjects: Array<{
    subject_id: number;
    nama_mapel: string;
    tokens: Record<StudentPackage, PaketSubjectToken>;
  }>;
}

export interface Exam {
  id: number;
  subject_id: number;
  session_id?: number | null;
  nama_mapel: string;
  kode_sesi?: string | null;
  nama_sesi?: string | null;
  sesi_jam_mulai?: string | null;
  sesi_jam_selesai?: string | null;
  sesi_ruang?: string | null;
  judul_ujian: string;
  durasi_menit: number;
  waktu_mulai: string;
  waktu_selesai: string;
  status_acak_soal: number | boolean;
  target_paket?: ExamTargetPaket;
  wajib_token?: number | boolean;
  token_ujian?: string | null;
  token_updated_at?: string | null;
  paket_tokens?: PaketSubjectToken[];
  jumlah_soal?: number;
  jumlah_materi?: number;
  jumlah_peserta?: number;
  daftar_pengawas?: string | null;
}

export type DifficultyLevel = 'mudah' | 'sedang' | 'sulit';

export interface Question {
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
  tingkat_kesukaran: DifficultyLevel;
  tingkatan_paket?: ExamTargetPaket;
  topik: string;
  pembahasan: string;
}

export interface StudentQuestion {
  id: number;
  exam_id: number;
  pertanyaan: string;
  gambar_soal: string | null;
  opsi_a: string;
  opsi_b: string;
  opsi_c: string;
  opsi_d: string;
  bobot_nilai: number;
  topik?: string;
}

export interface Material {
  id: number;
  subject_id: number;
  exam_id: number | null;
  nama_mapel: string;
  judul_ujian: string | null;
  judul_materi: string;
  ringkasan: string;
  isi_materi: string;
  gambar_materi: string | null;
  target_paket?: ExamTargetPaket;
  created_at: string;
}

export interface StudentLinkedMaterialSummary {
  id: number;
  judul_materi: string;
  ringkasan: string;
}

export interface StudentExamCard {
  id: number;
  subject_id: number;
  session_id?: number | null;
  nama_mapel: string;
  kode_sesi?: string | null;
  nama_sesi?: string | null;
  sesi_jam_mulai?: string | null;
  sesi_jam_selesai?: string | null;
  judul_ujian: string;
  durasi_menit: number;
  waktu_mulai: string;
  waktu_selesai: string;
  status_acak_soal: boolean;
  target_paket?: ExamTargetPaket;
  wajib_token?: boolean;
  linked_materials?: StudentLinkedMaterialSummary[];
  jumlah_soal: number;
  schedule_status: 'aktif' | 'belum_mulai' | 'berakhir';
  attempt_status: 'belum_dikerjakan' | 'sedang_mengerjakan' | 'selesai';
  total_skor: number | null;
  waktu_selesai_kerja: string | null;
  sisa_detik: number | null;
}

export interface AnswerMap {
  [questionId: number]: {
    jawaban_siswa: 'A' | 'B' | 'C' | 'D' | null;
    is_ragu: boolean;
  };
}

export interface ExamSessionResponse {
  status: 'sedang_mengerjakan' | 'terkunci' | 'selesai';
  exam: {
    id: number;
    judul_ujian: string;
    nama_mapel: string;
    durasi_menit: number;
    status_acak_soal?: boolean;
  };
  sisa_detik?: number;
  tab_switches?: number;
  proctor_note?: string;
  proctor_settings?: {
    batas_keluar_tab: number;
    auto_kunci_pelanggaran: boolean;
  };
  questions?: StudentQuestion[];
  answers?: AnswerMap;
  result?: {
    total_skor: number;
    waktu_mulai_kerja: string;
    waktu_selesai_kerja: string | null;
    jumlah_soal: number;
    jumlah_dijawab: number;
  };
}

export interface ProctorSettings {
  id: number;
  wajib_pengawas: number | boolean;
  batas_keluar_tab: number;
  auto_kunci_pelanggaran: number | boolean;
  izinkan_pengawas_reset: number | boolean;
  jeda_antar_ujian_menit: number;
}

export interface ProctorAssignment {
  id: number;
  exam_id: number;
  user_id: number;
  catatan_tugas: string;
  created_at: string;
  nama_pengawas: string;
  username: string;
  role: UserRole;
  judul_ujian: string;
  waktu_mulai: string;
  waktu_selesai: string;
  nama_mapel: string;
}

export interface ProctorRosterEntry {
  id: number;
  guru_user_id: number;
  nama: string;
  username: string;
  role: UserRole;
  kode_pengawas: string;
  ruang_tugas: string;
  status_aktif: number | boolean;
  keterangan: string;
  jumlah_ujian_diawasi?: number;
  created_at?: string;
}

export interface ExamSessionConfig {
  id: number;
  kode_sesi: string;
  nama_sesi: string;
  jam_mulai: string;
  jam_selesai: string;
  ruang: string;
  kuota: number;
  keterangan: string;
  is_active: number | boolean;
  jumlah_peserta?: number;
  jumlah_ujian?: number;
  created_at?: string;
}

export interface StudentParticipantCard {
  id: number;
  user_id: number;
  session_id: number | null;
  nomor_peserta: string;
  kelas_program: string;
  ruang_ujian: string;
  nomor_meja: string;
  status_kartu: 'aktif' | 'ditangguhkan';
  catatan: string;
  foto_siswa?: string | null;
  created_at?: string;
  nama_siswa: string;
  username: string;
  paket?: StudentPackage | '';
  nisn?: string;
  tempat_lahir?: string;
  tanggal_lahir?: string;
  jenis_kelamin?: string;
  kode_sesi?: string | null;
  nama_sesi?: string | null;
  jam_mulai?: string | null;
  jam_selesai?: string | null;
  sesi_ruang?: string | null;
}

export interface StudentPackageCounts {
  total: number;
  paketA: number;
  paketB: number;
  paketC: number;
}

export interface StudentPackageRecord {
  id: number;
  nama: string;
  username: string;
  role: UserRole;
  paket: StudentPackage | '';
  nisn: string;
  tempat_lahir: string;
  tanggal_lahir: string;
  jenis_kelamin: 'L' | 'P' | '';
  foto_siswa: string | null;
  created_at: string;
  card_id: number | null;
  nomor_peserta: string | null;
  kelas_program: string | null;
  session_id: number | null;
  ruang_ujian: string | null;
  nomor_meja: string | null;
  status_kartu: 'aktif' | 'ditangguhkan' | null;
  catatan: string | null;
  kode_sesi: string | null;
  nama_sesi: string | null;
  jam_mulai: string | null;
  jam_selesai: string | null;
  sesi_ruang: string | null;
}

export interface ProctorExamCard {
  id: number;
  subject_id: number;
  nama_mapel: string;
  judul_ujian: string;
  durasi_menit: number;
  waktu_mulai: string;
  waktu_selesai: string;
  jumlah_soal: number;
  jumlah_aktif: number;
  jumlah_terkunci: number;
  jumlah_selesai: number;
  catatan_tugas?: string | null;
}

export interface ProctorParticipant {
  id: number;
  user_id: number;
  nama_siswa: string;
  username: string;
  status_ujian: 'sedang_mengerjakan' | 'selesai';
  is_locked: boolean;
  tab_switches: number;
  proctor_note: string;
  jumlah_dijawab: number;
  jumlah_soal: number;
  total_skor: number;
  sisa_detik: number;
  waktu_mulai_kerja: string;
  waktu_selesai_kerja: string | null;
}

export interface ExamIncident {
  id: number;
  exam_id: number;
  user_id: number;
  proctor_id: number | null;
  jenis: 'tab_switch' | 'warning' | 'locked' | 'unlocked' | 'force_submit' | 'note';
  keterangan: string;
  created_at: string;
  nama_siswa: string;
  username: string;
  nama_pengawas?: string | null;
}

export interface ExamMonitorResponse {
  exam: Exam & { jumlah_soal: number };
  settings: ProctorSettings;
  participants: ProctorParticipant[];
  incidents: ExamIncident[];
}

export interface SlotSuggestionResponse {
  bufferMinutes: number;
  conflict: {
    id: number;
    judul_ujian: string;
    nama_mapel: string;
    waktu_mulai: string;
    waktu_selesai: string;
  } | null;
  suggested: {
    waktu_mulai: string;
    waktu_selesai: string;
  };
}

export interface ExamResultRecord {
  id: number;
  exam_id: number;
  user_id: number;
  total_skor: number;
  waktu_mulai_kerja: string;
  waktu_selesai_kerja: string | null;
  status_ujian: 'sedang_mengerjakan' | 'selesai';
  nama_siswa: string;
  username: string;
  judul_ujian: string;
  nama_mapel: string;
  jumlah_soal: number;
  jumlah_dijawab: number;
}

export interface AdminStats {
  subjectsCount: number;
  examsCount: number;
  questionsCount: number;
  completedCount: number;
  studentsCount: number;
  averageScore: number;
}

export interface PhpFileEntry {
  path: string;
  label: string;
  language: 'sql' | 'php';
  content: string;
}
