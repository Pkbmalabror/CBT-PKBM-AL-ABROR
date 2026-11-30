import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { apiRequest, formatCountdown, formatDateTimeId } from '../lib/api';
import type { AnswerMap, ExamSessionResponse, User } from '../types';

interface ExamRoomProps {
  token: string;
  user: User;
  examId: number;
  onExit: () => void;
}

export function ExamRoom({ token, user, examId, onExit }: ExamRoomProps) {
  const [session, setSession] = useState<ExamSessionResponse | null>(null);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tabSwitches, setTabSwitches] = useState(0);
  const [proctorNote, setProctorNote] = useState('');

  const autoSubmittedRef = useRef(false);
  const lastIncidentAtRef = useRef(0);

  const fetchSession = useCallback(async () => {
    try {
      const data = await apiRequest<ExamSessionResponse>(
        `/api/student/exams/${examId}/session`,
        { token }
      );
      setSession(data);
      setTabSwitches(data.tab_switches ?? 0);
      setProctorNote(data.proctor_note ?? '');
      if (data.status === 'sedang_mengerjakan') {
        setAnswers(data.answers || {});
        setRemainingSeconds(data.sisa_detik ?? 0);
      } else if (data.status === 'terkunci') {
        setRemainingSeconds(data.sisa_detik ?? 0);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat sesi ujian.');
    } finally {
      setLoading(false);
    }
  }, [examId, token]);

  useEffect(() => {
    fetchSession();
  }, [fetchSession]);

  const handleSubmitExam = useCallback(
    async (isAuto = false) => {
      if (submitting) return;
      setSubmitting(true);
      setShowSubmitModal(false);
      try {
        await apiRequest(`/api/student/exams/${examId}/submit`, {
          method: 'POST',
          token,
        });
        await fetchSession();
      } catch (err) {
        const apiErr = err as Error & { status?: number; data?: { locked?: boolean } };
        if (apiErr.status === 423 || apiErr.data?.locked) {
          await fetchSession();
        } else if (!isAuto) {
          setError(err instanceof Error ? err.message : 'Gagal mengumpulkan jawaban.');
        } else {
          await fetchSession();
        }
      } finally {
        setSubmitting(false);
      }
    },
    [examId, fetchSession, submitting, token]
  );

  // Real-time countdown & automatic submission at 0
  useEffect(() => {
    if (!session || session.status !== 'sedang_mengerjakan') return;

    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          if (!autoSubmittedRef.current) {
            autoSubmittedRef.current = true;
            handleSubmitExam(true);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [session?.status, handleSubmitExam]);

  // Periodic server time synchronization every 30s (or 5s when locked to detect unlock/force-submit)
  useEffect(() => {
    if (!session) return;
    if (session.status === 'sedang_mengerjakan') {
      const syncTimer = window.setInterval(() => {
        fetchSession();
      }, 30000);
      return () => window.clearInterval(syncTimer);
    }
    if (session.status === 'terkunci') {
      const lockPoll = window.setInterval(() => {
        fetchSession();
      }, 5000);
      return () => window.clearInterval(lockPoll);
    }
  }, [session?.status, fetchSession]);

  // Proctor tab-switch / focus loss detection (debounced 1500ms)
  useEffect(() => {
    if (!session || session.status !== 'sedang_mengerjakan') return;

    const reportIncident = async () => {
      const now = Date.now();
      if (now - lastIncidentAtRef.current < 1500) return;
      lastIncidentAtRef.current = now;
      try {
        const res = await apiRequest<{
          tab_switches?: number;
          is_locked?: boolean;
          proctor_note?: string;
        }>(`/api/student/exams/${examId}/incident`, {
          method: 'POST',
          token,
        });
        if (typeof res.tab_switches === 'number') {
          setTabSwitches(res.tab_switches);
        }
        if (res.proctor_note) {
          setProctorNote(res.proctor_note);
        }
        if (res.is_locked) {
          await fetchSession();
        }
      } catch {
        // Silent fail so student is not blocked by transient network errors
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        void reportIncident();
      }
    };

    const onWindowBlur = () => {
      void reportIncident();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [examId, fetchSession, session?.status, token]);

  async function saveAnswer(
    questionId: number,
    jawaban: 'A' | 'B' | 'C' | 'D' | null,
    isRagu: boolean
  ) {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: { jawaban_siswa: jawaban, is_ragu: isRagu },
    }));
    setSaveState('saving');
    try {
      const res = await apiRequest<{ saved: boolean; sisa_detik: number }>(
        `/api/student/exams/${examId}/answer`,
        {
          method: 'POST',
          token,
          body: {
            question_id: questionId,
            jawaban_siswa: jawaban,
            is_ragu: isRagu,
          },
        }
      );
      setRemainingSeconds(res.sisa_detik);
      setSaveState('saved');
    } catch (err) {
      const apiErr = err as Error & {
        status?: number;
        data?: { expired?: boolean; locked?: boolean };
      };
      if (apiErr.status === 423 || apiErr.data?.locked || apiErr.data?.expired) {
        await fetchSession();
        return;
      }
      setSaveState('error');
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Memuat ruang ujian...</div>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center">
          <p className="text-sm font-medium text-red-700">{error}</p>
          <button
            type="button"
            onClick={onExit}
            className="mt-4 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
          >
            Kembali ke Daftar Ujian
          </button>
        </div>
      </div>
    );
  }

  if (!session) return null;

  // Locked by Proctor / Auto-lock View
  if (session.status === 'terkunci') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200">
          <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
            <span className="text-lg font-semibold text-slate-900">PKBM AL-ABROR PALMERAH</span>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Daftar Ujian</span>
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-lg bg-white border border-red-200 rounded-xl p-8">
            <div className="flex items-center gap-2.5 text-red-700 text-sm font-semibold">
              <Lock className="w-5 h-5 shrink-0" />
              <span>Sesi Ujian Dikunci Sementara</span>
            </div>

            <h1 className="mt-3 text-xl font-semibold text-slate-900">
              {session.exam.judul_ujian}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {session.exam.nama_mapel} · Peserta: {user.nama}
            </p>

            <div className="mt-5 p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 leading-relaxed">
              {proctorNote ||
                'Sesi ujian Anda sedang dikunci. Silakan hubungi pengawas ujian untuk membuka kunci sesi.'}
            </div>

            <div className="mt-5 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span>Sisa waktu tercatat</span>
                <strong className="font-mono text-slate-900">
                  {formatCountdown(remainingSeconds)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span>Perpindahan tab terdeteksi</span>
                <strong className="font-mono text-red-700">
                  {tabSwitches} kali
                  {session.proctor_settings?.batas_keluar_tab
                    ? ` (batas ${session.proctor_settings.batas_keluar_tab}x)`
                    : ''}
                </strong>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Halaman memeriksa status kunci otomatis setiap 5 detik.
              </span>
              <button
                type="button"
                onClick={fetchSession}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Periksa Status Kunci</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Finished / Result Receipt View
  if (session.status === 'selesai' && session.result) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200">
          <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
            <span className="text-lg font-semibold text-slate-900">PKBM AL-ABROR PALMERAH</span>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Daftar Ujian</span>
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl p-8">
            <div className="flex items-center gap-2.5 text-emerald-700 text-sm font-medium">
              <CheckCircle2 className="w-5 h-5" />
              <span>Ujian Telah Diselesaikan</span>
            </div>

            <h1 className="mt-3 text-2xl font-semibold text-slate-900">
              {session.exam.judul_ujian}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {session.exam.nama_mapel} · Peserta: {user.nama}
            </p>

            <div className="mt-6 p-6 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-slate-500">Nilai Akhir Anda</div>
                <div className="mt-1 text-4xl font-semibold text-slate-900 font-mono tabular-nums">
                  {session.result.total_skor}
                </div>
              </div>
              <div className="text-right text-xs text-slate-600 space-y-1 tabular-nums">
                <div>
                  Dijawab:{' '}
                  <strong className="text-slate-900">
                    {session.result.jumlah_dijawab} / {session.result.jumlah_soal} soal
                  </strong>
                </div>
                <div>Mulai: {formatDateTimeId(session.result.waktu_mulai_kerja)}</div>
                <div>Selesai: {formatDateTimeId(session.result.waktu_selesai_kerja)}</div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={onExit}
                className="px-5 py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
              >
                Kembali ke Daftar Ujian
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const questions = session.questions || [];
  const currentQuestion = questions[currentIndex];
  if (!currentQuestion) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-center">
          <p className="text-sm text-slate-700">Tidak ada butir soal pada ujian ini.</p>
          <button
            type="button"
            onClick={onExit}
            className="mt-4 px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-lg"
          >
            Kembali
          </button>
        </div>
      </div>
    );
  }

  const currentAns = answers[currentQuestion.id] || { jawaban_siswa: null, is_ragu: false };

  let answeredCount = 0;
  let raguCount = 0;
  let unansweredCount = 0;
  for (const q of questions) {
    const a = answers[q.id];
    if (a?.is_ragu) {
      raguCount += 1;
    } else if (a?.jawaban_siswa) {
      answeredCount += 1;
    } else {
      unansweredCount += 1;
    }
  }

  const isWarningTime = remainingSeconds <= 300 && remainingSeconds > 60;
  const isCriticalTime = remainingSeconds <= 60;

  const optionItems: Array<{ key: 'A' | 'B' | 'C' | 'D'; text: string }> = [
    { key: 'A', text: currentQuestion.opsi_a },
    { key: 'B', text: currentQuestion.opsi_b },
    { key: 'C', text: currentQuestion.opsi_c },
    { key: 'D', text: currentQuestion.opsi_d },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 truncate">
              {session.exam.judul_ujian}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {session.exam.nama_mapel} · {user.nama}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
              {saveState === 'saving'
                ? 'Menyimpan jawaban...'
                : saveState === 'saved'
                  ? 'Jawaban tersimpan'
                  : saveState === 'error'
                    ? 'Gagal menyimpan, coba klik ulang'
                    : 'Auto-save aktif'}
            </span>

            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-mono font-semibold tabular-nums whitespace-nowrap ${
                isCriticalTime
                  ? 'bg-red-50 border-red-300 text-red-700'
                  : isWarningTime
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>{formatCountdown(remainingSeconds)}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Selesai Ujian</span>
            </button>
          </div>
        </div>
      </header>

      {(proctorNote || tabSwitches > 0) && (
        <div className="bg-amber-50 border-b border-amber-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                {proctorNote
                  ? proctorNote
                  : 'Pengawasan aktif: mohon tetap fokus di tab ujian hingga selesai.'}
              </span>
            </div>
            {tabSwitches > 0 && (
              <span className="font-mono font-medium tabular-nums">
                Pindah tab: {tabSwitches}
                {session.proctor_settings?.batas_keluar_tab
                  ? ` / ${session.proctor_settings.batas_keluar_tab}`
                  : 'x'}
              </span>
            )}
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Question Stage */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="text-sm font-semibold text-slate-900 tabular-nums">
              Soal Nomor {currentIndex + 1} dari {questions.length}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {currentQuestion.topik && (
                <>
                  <span>{currentQuestion.topik}</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                </>
              )}
              <span>Bobot {currentQuestion.bobot_nilai} poin</span>
              {currentAns.is_ragu && (
                <span className="ml-2 text-amber-700 font-medium">· Ditandai Ragu-ragu</span>
              )}
            </div>
          </div>

          <div className="mt-6 text-base sm:text-lg text-slate-900 leading-relaxed whitespace-pre-line">
            {currentQuestion.pertanyaan}
          </div>

          {currentQuestion.gambar_soal && (
            <div className="mt-4 border border-slate-200 rounded-xl bg-slate-50 p-3 inline-block max-w-full">
              <img
                src={currentQuestion.gambar_soal}
                alt={`Ilustrasi soal nomor ${currentIndex + 1}`}
                referrerPolicy="no-referrer"
                className="max-h-72 w-auto max-w-full rounded-lg object-contain"
              />
            </div>
          )}

          <div className="mt-6 space-y-3" role="radiogroup" aria-label="Pilihan Jawaban">
            {optionItems.map((opt) => {
              const isSelected = currentAns.jawaban_siswa === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => saveAnswer(currentQuestion.id, opt.key, currentAns.is_ragu)}
                  className={`w-full text-left p-4 rounded-xl border transition-colors flex items-start gap-3.5 min-h-[54px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                    isSelected
                      ? 'bg-sky-50/80 border-sky-600 ring-1 ring-sky-600'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 border ${
                      isSelected
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    {opt.key}
                  </span>
                  <span className="text-sm sm:text-base text-slate-800 leading-relaxed">
                    {opt.text}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-8 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Sebelumnya</span>
            </button>

            <button
              type="button"
              onClick={() =>
                saveAnswer(currentQuestion.id, currentAns.jawaban_siswa, !currentAns.is_ragu)
              }
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                currentAns.is_ragu
                  ? 'bg-amber-100 border-amber-400 text-amber-900'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-amber-50'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>{currentAns.is_ragu ? 'Ditandai Ragu-ragu' : 'Ragu-ragu'}</span>
            </button>

            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Selanjutnya</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowSubmitModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                <span>Kumpulkan Ujian</span>
              </button>
            )}
          </div>
        </section>

        {/* Right Navigation Panel */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Navigasi Nomor Soal</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {answeredCount + raguCount} / {questions.length} terisi
            </span>
          </div>

          <div className="mt-4 grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const ans = answers[q.id];
              const isCurrent = idx === currentIndex;
              const isRagu = Boolean(ans?.is_ragu);
              const isAnswered = Boolean(ans?.jawaban_siswa);

              let tileClass =
                'bg-white border-slate-300 text-slate-700 hover:bg-slate-50';
              if (isRagu) {
                tileClass = 'bg-amber-100 border-amber-400 text-amber-900';
              } else if (isAnswered) {
                tileClass = 'bg-emerald-100 border-emerald-400 text-emerald-900';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  aria-label={`Soal nomor ${idx + 1}${
                    isRagu ? ', ragu-ragu' : isAnswered ? ', sudah dijawab' : ', belum dijawab'
                  }`}
                  className={`relative h-11 rounded-lg border text-xs font-semibold font-mono tabular-nums flex items-center justify-center transition-colors ${tileClass} ${
                    isCurrent ? 'ring-2 ring-sky-600 ring-offset-1' : ''
                  }`}
                >
                  <span>{idx + 1}</span>
                  {isRagu ? (
                    <Flag className="w-2.5 h-2.5 absolute top-1 right-1 text-amber-800" />
                  ) : isAnswered ? (
                    <Check className="w-2.5 h-2.5 absolute top-1 right-1 text-emerald-800" />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-600">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded bg-emerald-100 border border-emerald-400 inline-flex items-center justify-center">
                  <Check className="w-2.5 h-2.5 text-emerald-800" />
                </span>
                <span>Sudah Dijawab</span>
              </div>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {answeredCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded bg-amber-100 border border-amber-400 inline-flex items-center justify-center">
                  <Flag className="w-2.5 h-2.5 text-amber-800" />
                </span>
                <span>Ragu-ragu</span>
              </div>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {raguCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded bg-white border border-slate-300 inline-block" />
                <span>Belum Dijawab</span>
              </div>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {unansweredCount}
              </span>
            </div>
          </div>
        </aside>
      </main>

      {showSubmitModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-exam-title"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-lg">
            <div className="flex items-center gap-2.5 text-slate-900">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <h2 id="submit-exam-title" className="text-lg font-semibold">
                Kumpulkan Jawaban Ujian?
              </h2>
            </div>

            <p className="mt-2 text-sm text-slate-600">
              Setelah dikumpulkan, jawaban tidak dapat diubah lagi dan skor akan langsung dihitung.
            </p>

            <div className="mt-4 bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-700 space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span>Sudah dijawab</span>
                <strong className="text-emerald-700">{answeredCount} soal</strong>
              </div>
              <div className="flex justify-between">
                <span>Ditandai ragu-ragu</span>
                <strong className="text-amber-700">{raguCount} soal</strong>
              </div>
              <div className="flex justify-between">
                <span>Belum dijawab</span>
                <strong className="text-slate-900">{unansweredCount} soal</strong>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmitExam(false)}
                className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg"
              >
                {submitting ? 'Mengumpulkan...' : 'Ya, Selesai & Kumpulkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
