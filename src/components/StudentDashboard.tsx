import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  IdCard,
  KeyRound,
  LogOut,
  Play,
  Printer,
  RotateCw,
  Shuffle,
} from 'lucide-react';
import { apiRequest, formatCountdown, formatDateTimeId } from '../lib/api';
import type { Material, StudentExamCard, StudentParticipantCard, User } from '../types';
import {
  PrintableExamCardsModal,
  PrintableScheduleModal,
} from './PrintableDocuments';

interface StudentDashboardProps {
  token: string;
  user: User;
  onLogout: () => void;
  onEnterExam: (examId: number) => void;
}

export function StudentDashboard({
  token,
  user,
  onLogout,
  onEnterExam,
}: StudentDashboardProps) {
  const [tab, setTab] = useState<'active' | 'materials' | 'history'>('active');
  const [exams, setExams] = useState<StudentExamCard[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [myCard, setMyCard] = useState<StudentParticipantCard | null>(null);
  const [selectedMaterial, setSelectedMaterial] = useState<Material | null>(null);
  const [showPrintSchedule, setShowPrintSchedule] = useState(false);
  const [showPrintCard, setShowPrintCard] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmExam, setConfirmExam] = useState<StudentExamCard | null>(null);
  const [examTokenInput, setExamTokenInput] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [examsRes, matRes, cardRes] = await Promise.all([
        apiRequest<{ exams: StudentExamCard[] }>('/api/student/exams', { token }),
        apiRequest<{ materials: Material[] }>('/api/student/materials', { token }),
        apiRequest<{ card: StudentParticipantCard | null }>('/api/student/my-card', { token }),
      ]);
      setExams(examsRes.exams);
      setMaterials(matRes.materials);
      setMyCard(cardRes.card);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data ujian dan materi.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleStartOrResume(exam: StudentExamCard) {
    const cleanToken = examTokenInput.trim().toUpperCase();
    if (exam.wajib_token && !cleanToken) {
      setModalError('Masukkan token ujian acak dari Admin sebelum mulai mengerjakan.');
      return;
    }

    setStartingId(exam.id);
    setModalError(null);
    setError(null);
    try {
      await apiRequest(`/api/student/exams/${exam.id}/start`, {
        method: 'POST',
        token,
        body: exam.wajib_token ? { token_ujian: cleanToken } : {},
      });
      setConfirmExam(null);
      setExamTokenInput('');
      onEnterExam(exam.id);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Tidak dapat memulai ujian.');
    } finally {
      setStartingId(null);
    }
  }

  const activeList = exams.filter((e) => e.attempt_status !== 'selesai');
  const historyList = exams.filter((e) => e.attempt_status === 'selesai');
  const displayedExams = tab === 'active' ? activeList : historyList;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 print:hidden">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            PKBM AL-ABROR PALMERAH
          </span>

          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === 'active'
                  ? 'border-sky-600 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Daftar Ujian ({activeList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('materials')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === 'materials'
                  ? 'border-sky-600 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Materi Belajar ({materials.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === 'history'
                  ? 'border-sky-600 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Riwayat Nilai ({historyList.length})
            </button>
          </nav>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 print:hidden">
        <div className="pb-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span>Ruang Peserta</span>
              <span aria-hidden="true">·</span>
              <span>{user.nama}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{user.username}</span>
              {(user.paket || myCard?.paket || myCard?.kelas_program) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-sky-700">
                    {user.paket || myCard?.paket || myCard?.kelas_program}
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold text-slate-900 tracking-tight">
              {tab === 'active'
                ? 'Jadwal Ujian Tersedia'
                : tab === 'materials'
                  ? 'Materi Pembelajaran'
                  : 'Riwayat & Nilai Ujian'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {myCard && (
              <button
                type="button"
                onClick={() => setShowPrintCard(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <IdCard className="w-3.5 h-3.5" />
                <span>Cetak Kartu Ujian</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPrintSchedule(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak Jadwal</span>
            </button>
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>
        </div>

        {myCard && (
          <div
            className={`mt-6 px-5 py-4 rounded-xl border flex flex-wrap items-center justify-between gap-4 text-xs ${
              myCard.status_kartu === 'ditangguhkan'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-white border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-4">
              {myCard.foto_siswa ? (
                <img
                  src={myCard.foto_siswa}
                  alt={myCard.nama_siswa}
                  referrerPolicy="no-referrer"
                  className="w-11 h-14 object-cover rounded-md border border-slate-300 shrink-0"
                />
              ) : (
                <div className="w-11 h-14 rounded-md border border-slate-200 bg-slate-100 flex items-center justify-center text-[10px] font-semibold text-slate-400 shrink-0">
                  3×4
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  No. Peserta:{' '}
                  <strong className="font-mono text-slate-900">{myCard.nomor_peserta}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Program:{' '}
                  <strong className="text-sky-800">
                    {myCard.paket || myCard.kelas_program}
                  </strong>
                </span>
                {myCard.nisn && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      NISN: <strong className="font-mono text-slate-900">{myCard.nisn}</strong>
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>
                  Sesi:{' '}
                  <strong className="text-slate-900">
                    {myCard.nama_sesi
                      ? `${myCard.nama_sesi} (${myCard.jam_mulai}–${myCard.jam_selesai})`
                      : 'Belum ditetapkan'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Ruang:{' '}
                  <strong className="text-slate-900">
                    {myCard.ruang_ujian || myCard.sesi_ruang || '—'}
                    {myCard.nomor_meja ? ` (${myCard.nomor_meja})` : ''}
                  </strong>
                </span>
              </div>
            </div>
            {myCard.status_kartu === 'ditangguhkan' && (
              <span className="font-semibold text-red-700">
                Kartu ujian ditangguhkan oleh panitia
              </span>
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-6 px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="bg-white border border-slate-200 rounded-xl p-6 animate-pulse space-y-4"
              >
                <div className="h-3 w-28 bg-slate-200 rounded" />
                <div className="h-5 w-3/4 bg-slate-200 rounded" />
                <div className="h-4 w-1/2 bg-slate-100 rounded" />
                <div className="h-10 w-36 bg-slate-200 rounded-lg" />
              </div>
            ))}
          </div>
        ) : tab === 'materials' ? (
          materials.length === 0 ? (
            <div className="mt-8 bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-base font-medium text-slate-900">
                Belum ada materi pembelajaran yang dipublikasikan.
              </p>
              <p className="mt-1.5 text-sm text-slate-500">
                Materi pengantar ujian yang ditambahkan oleh guru akan tampil di sini.
              </p>
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5">
              {materials.map((mat) => (
                <article
                  key={mat.id}
                  className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      <span>{mat.nama_mapel}</span>
                      {mat.judul_ujian && (
                        <>
                          <span className="mx-1.5">·</span>
                          <span>{mat.judul_ujian}</span>
                        </>
                      )}
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-slate-900 leading-snug">
                      {mat.judul_materi}
                    </h2>
                    {mat.ringkasan && (
                      <p className="mt-2 text-sm text-slate-600 line-clamp-2">{mat.ringkasan}</p>
                    )}
                    {mat.gambar_materi && (
                      <div className="mt-3 border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                        <img
                          src={mat.gambar_materi}
                          alt={mat.judul_materi}
                          referrerPolicy="no-referrer"
                          className="w-full h-40 object-cover"
                        />
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                      Ditambahkan {formatDateTimeId(mat.created_at)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedMaterial(mat)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Baca Materi</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )
        ) : displayedExams.length === 0 ? (
          <div className="mt-8 bg-white border border-slate-200 rounded-xl p-10 text-center">
            <p className="text-base font-medium text-slate-900">
              {tab === 'active'
                ? 'Tidak ada jadwal ujian aktif saat ini.'
                : 'Anda belum menyelesaikan ujian apa pun.'}
            </p>
            <p className="mt-1.5 text-sm text-slate-500">
              {tab === 'active'
                ? 'Ujian yang dijadwalkan oleh guru akan muncul di halaman ini.'
                : 'Nilai ujian akan tercatat otomatis setelah Anda mengumpulkan jawaban.'}
            </p>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5">
            {displayedExams.map((exam) => {
              const isOngoing = exam.attempt_status === 'sedang_mengerjakan';
              const isFinished = exam.attempt_status === 'selesai';
              const canStart =
                exam.schedule_status === 'aktif' && exam.jumlah_soal > 0 && !isFinished;
              const linkedList =
                exam.linked_materials && exam.linked_materials.length > 0
                  ? exam.linked_materials
                  : materials
                      .filter((m) => m.exam_id === exam.id)
                      .map((m) => ({
                        id: m.id,
                        judul_materi: m.judul_materi,
                        ringkasan: m.ringkasan,
                      }));

              return (
                <article
                  key={exam.id}
                  className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6"
                >
                  <div>
                    <div className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>{exam.nama_mapel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-sky-700 font-medium">
                        {!exam.target_paket || exam.target_paket === 'ALL'
                          ? 'Semua Paket'
                          : exam.target_paket}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{exam.durasi_menit} Menit</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{exam.jumlah_soal} Soal</span>
                      {exam.status_acak_soal && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Shuffle className="w-3 h-3" />
                            <span>Soal Acak</span>
                          </span>
                        </>
                      )}
                      {exam.wajib_token && !isFinished && !isOngoing && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <KeyRound className="w-3 h-3" />
                            <span>Perlu Token Admin</span>
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="mt-2 text-lg font-semibold text-slate-900 leading-snug">
                      {exam.judul_ujian}
                    </h2>

                    <p className="mt-2 text-xs text-slate-500 tabular-nums">
                      Jadwal: {formatDateTimeId(exam.waktu_mulai)} — {formatDateTimeId(exam.waktu_selesai)}
                      {exam.nama_sesi && (
                        <span className="block mt-0.5 text-slate-600">
                          Sesi: <strong>{exam.nama_sesi}</strong> ({exam.sesi_jam_mulai}–{exam.sesi_jam_selesai})
                        </span>
                      )}
                    </p>

                    {linkedList.length > 0 && !isFinished && (
                      <div className="mt-3 space-y-1">
                        {linkedList.map((lm) => {
                          const fullMat = materials.find((m) => m.id === lm.id);
                          if (!fullMat) return null;
                          return (
                            <button
                              key={lm.id}
                              type="button"
                              onClick={() => setSelectedMaterial(fullMat)}
                              className="flex items-center gap-1.5 text-xs font-medium text-sky-700 hover:text-sky-900 text-left"
                            >
                              <BookOpen className="w-3.5 h-3.5 shrink-0" />
                              <span>Materi: {lm.judul_materi}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
                    {isFinished ? (
                      <>
                        <div className="flex items-center gap-2 text-emerald-700">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <div className="text-xs">
                            <span className="font-medium">Selesai</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="font-semibold font-mono tabular-nums text-sm text-slate-900">
                              Skor {exam.total_skor}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onEnterExam(exam.id)}
                          className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          Lihat Ringkasan
                        </button>
                      </>
                    ) : isOngoing ? (
                      <>
                        <div className="flex items-center gap-2 text-amber-700 text-xs font-medium">
                          <Clock className="w-4 h-4 shrink-0" />
                          <span className="tabular-nums">
                            Berlangsung · Sisa {formatCountdown(exam.sisa_detik ?? 0)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onEnterExam(exam.id)}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Lanjutkan Ujian</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="text-xs font-medium">
                          {exam.jumlah_soal === 0 ? (
                            <span className="text-slate-500">Soal belum tersedia</span>
                          ) : exam.schedule_status === 'aktif' ? (
                            <span className="text-sky-700 inline-flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5" />
                              <span>Siap Dikerjakan</span>
                            </span>
                          ) : exam.schedule_status === 'belum_mulai' ? (
                            <span className="text-slate-500">Belum Memasuki Jadwal</span>
                          ) : (
                            <span className="text-red-600">Jadwal Telah Berakhir</span>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={!canStart || startingId === exam.id}
                          onClick={() => {
                            setConfirmExam(exam);
                            setExamTokenInput('');
                            setModalError(null);
                          }}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Mulai Ujian</span>
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {selectedMaterial && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl p-6 shadow-lg max-h-[85vh] overflow-y-auto">
            <div className="text-xs text-slate-500">
              {selectedMaterial.nama_mapel}
              {selectedMaterial.judul_ujian ? ` · ${selectedMaterial.judul_ujian}` : ''}
            </div>
            <h2 className="mt-1 text-xl font-semibold text-slate-900">
              {selectedMaterial.judul_materi}
            </h2>
            {selectedMaterial.ringkasan && (
              <p className="mt-2 text-sm text-slate-600">{selectedMaterial.ringkasan}</p>
            )}
            {selectedMaterial.gambar_materi && (
              <div className="mt-4 border border-slate-200 rounded-xl bg-slate-50 p-3">
                <img
                  src={selectedMaterial.gambar_materi}
                  alt={selectedMaterial.judul_materi}
                  referrerPolicy="no-referrer"
                  className="max-h-72 mx-auto rounded-lg object-contain"
                />
              </div>
            )}
            <div className="mt-5 pt-4 border-t border-slate-100 text-sm text-slate-800 leading-relaxed whitespace-pre-line">
              {selectedMaterial.isi_materi}
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedMaterial(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
              >
                Tutup Materi
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmExam && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-exam-title"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-lg">
            <h2 id="confirm-exam-title" className="text-lg font-semibold text-slate-900">
              Konfirmasi Mulai Ujian
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Anda akan memulai <span className="font-medium text-slate-900">{confirmExam.judul_ujian}</span> ({confirmExam.nama_mapel}).
            </p>

            <ul className="mt-4 space-y-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-4">
              <li>Durasi pengerjaan: <strong className="text-slate-900 tabular-nums">{confirmExam.durasi_menit} menit</strong> ({confirmExam.jumlah_soal} soal).</li>
              <li>Waktu dihitung otomatis di server dan terus berjalan meski halaman dimuat ulang.</li>
              <li>Setiap pilihan jawaban tersimpan otomatis; ujian dikumpulkan otomatis saat waktu habis.</li>
            </ul>

            {confirmExam.wajib_token && (
              <div className="mt-4">
                <label
                  htmlFor="student-exam-token"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Token Ujian Acak Admin ({user.paket || 'Paket Anda'} · {confirmExam.nama_mapel})
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="student-exam-token"
                    type="text"
                    value={examTokenInput}
                    onChange={(e) => {
                      setExamTokenInput(e.target.value.toUpperCase());
                      if (modalError) setModalError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleStartOrResume(confirmExam);
                      }
                    }}
                    placeholder="Contoh: A7K9M2"
                    maxLength={12}
                    autoComplete="off"
                    className="w-full pl-9 pr-3 py-2.5 text-sm font-mono font-bold tracking-widest uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Minta token acak 6 karakter kepada Admin. Token dibuat terpisah per Paket &amp; per mata pelajaran serta berubah otomatis setiap 5 menit.
                </p>
              </div>
            )}

            {modalError && (
              <div
                role="alert"
                className="mt-3 px-3 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setConfirmExam(null);
                  setExamTokenInput('');
                  setModalError(null);
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={startingId === confirmExam.id}
                onClick={() => handleStartOrResume(confirmExam)}
                className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors"
              >
                {startingId === confirmExam.id ? 'Memverifikasi Token...' : 'Mulai Kerjakan Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPrintSchedule && (
        <PrintableScheduleModal
          exams={exams}
          initialAudience="siswa"
          allowSwitchAudience={false}
          studentCard={myCard}
          studentName={user.nama}
          studentUsername={user.username}
          onClose={() => setShowPrintSchedule(false)}
        />
      )}

      {showPrintCard && myCard && (
        <PrintableExamCardsModal
          cards={[myCard]}
          onClose={() => setShowPrintCard(false)}
        />
      )}
    </div>
  );
}
