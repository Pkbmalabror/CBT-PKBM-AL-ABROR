import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  FileText,
  Lock,
  LogOut,
  MessageSquareWarning,
  RefreshCw,
  Send,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { apiRequest, formatCountdown, formatDateTimeId } from '../lib/api';
import type {
  ExamIncident,
  ExamMonitorResponse,
  ProctorExamCard,
  ProctorParticipant,
  ProctorSettings,
  User,
} from '../types';

interface ProctorDashboardProps {
  token: string;
  user: User;
  onLogout: () => void;
  onBackToAdmin?: () => void;
}

type ProctorView = 'exams' | 'monitor';

interface PendingActionModal {
  participant: ProctorParticipant;
  action: 'warn' | 'lock' | 'unlock' | 'force_submit';
  title: string;
  description: string;
  defaultNote: string;
}

export function ProctorDashboard({
  token,
  user,
  onLogout,
  onBackToAdmin,
}: ProctorDashboardProps) {
  const [view, setView] = useState<ProctorView>('exams');
  const [exams, setExams] = useState<ProctorExamCard[]>([]);
  const [settings, setSettings] = useState<ProctorSettings | null>(null);
  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);
  const [monitorData, setMonitorData] = useState<ExamMonitorResponse | null>(null);

  const [loadingExams, setLoadingExams] = useState(true);
  const [loadingMonitor, setLoadingMonitor] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [actionModal, setActionModal] = useState<PendingActionModal | null>(null);
  const [actionNote, setActionNote] = useState('');

  const [noteUserId, setNoteUserId] = useState<string>('');
  const [noteText, setNoteText] = useState('');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setError(null);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const fetchExams = useCallback(async () => {
    try {
      const res = await apiRequest<{ exams: ProctorExamCard[]; settings: ProctorSettings }>(
        '/api/proctor/exams',
        { token }
      );
      setExams(res.exams);
      setSettings(res.settings);
      setSelectedExamId((prev) => {
        if (prev && res.exams.some((e) => e.id === prev)) return prev;
        return res.exams[0]?.id ?? null;
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar ujian.');
    } finally {
      setLoadingExams(false);
    }
  }, [token]);

  const fetchMonitor = useCallback(
    async (examId: number, silent = false) => {
      if (!silent) setLoadingMonitor(true);
      try {
        const res = await apiRequest<ExamMonitorResponse>(
          `/api/proctor/exams/${examId}/monitor`,
          { token }
        );
        setMonitorData(res);
        setNoteUserId((prev) => {
          if (prev && res.participants.some((p) => String(p.user_id) === prev)) return prev;
          return res.participants[0] ? String(res.participants[0].user_id) : '';
        });
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat pemantauan ujian.');
      } finally {
        if (!silent) setLoadingMonitor(false);
      }
    },
    [token]
  );

  useEffect(() => {
    fetchExams();
  }, [fetchExams]);

  useEffect(() => {
    if (view !== 'monitor' || !selectedExamId) return;
    fetchMonitor(selectedExamId, false);
    const interval = window.setInterval(() => {
      fetchMonitor(selectedExamId, true);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [view, selectedExamId, fetchMonitor]);

  function openMonitorForExam(examId: number) {
    setSelectedExamId(examId);
    setView('monitor');
  }

  function openParticipantAction(
    participant: ProctorParticipant,
    action: 'warn' | 'lock' | 'unlock' | 'force_submit'
  ) {
    if (action === 'warn') {
      setActionModal({
        participant,
        action,
        title: `Kirim Peringatan ke ${participant.nama_siswa}`,
        description:
          'Pesan peringatan akan muncul langsung di layar pengerjaan ujian siswa.',
        defaultNote: 'Harap tetap fokus pada halaman ujian dan tidak berpindah tab.',
      });
      setActionNote('Harap tetap fokus pada halaman ujian dan tidak berpindah tab.');
    } else if (action === 'lock') {
      setActionModal({
        participant,
        action,
        title: `Kunci Sesi Ujian ${participant.nama_siswa}?`,
        description:
          'Siswa tidak dapat memilih atau mengirim jawaban sampai pengawas/admin membuka kunci.',
        defaultNote: 'Sesi ujian dikunci sementara oleh pengawas untuk verifikasi.',
      });
      setActionNote('Sesi ujian dikunci sementara oleh pengawas untuk verifikasi.');
    } else if (action === 'unlock') {
      setActionModal({
        participant,
        action,
        title: `Buka Kunci Sesi ${participant.nama_siswa}?`,
        description:
          'Siswa dapat langsung melanjutkan pengerjaan soal setelah kunci dibuka.',
        defaultNote: 'Kunci sesi dibuka oleh pengawas setelah verifikasi.',
      });
      setActionNote('Kunci sesi dibuka oleh pengawas setelah verifikasi.');
    } else {
      setActionModal({
        participant,
        action,
        title: `Selesaikan Paksa Ujian ${participant.nama_siswa}?`,
        description:
          'Jawaban siswa yang sudah tersimpan akan langsung dihitung menjadi skor akhir.',
        defaultNote: 'Ujian diselesaikan paksa oleh pengawas.',
      });
      setActionNote('Ujian diselesaikan paksa oleh pengawas.');
    }
  }

  async function handleConfirmAction(e: React.FormEvent) {
    e.preventDefault();
    if (!actionModal || !selectedExamId) return;
    setSubmittingAction(true);
    try {
      await apiRequest(`/api/proctor/exams/${selectedExamId}/action`, {
        method: 'POST',
        token,
        body: {
          user_id: actionModal.participant.user_id,
          action: actionModal.action,
          keterangan: actionNote.trim(),
        },
      });
      setActionModal(null);
      showToast('Tindakan pengawasan berhasil diterapkan.');
      await Promise.all([fetchMonitor(selectedExamId, true), fetchExams()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan tindakan pengawas.');
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleSaveIncidentNote(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedExamId || !noteUserId || !noteText.trim()) return;
    setSubmittingAction(true);
    try {
      await apiRequest(`/api/proctor/exams/${selectedExamId}/action`, {
        method: 'POST',
        token,
        body: {
          user_id: Number(noteUserId),
          action: 'note',
          keterangan: noteText.trim(),
        },
      });
      setNoteText('');
      showToast('Catatan berita acara pengawas tersimpan.');
      await fetchMonitor(selectedExamId, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan catatan berita acara.');
    } finally {
      setSubmittingAction(false);
    }
  }

  const canResetOrForceSubmit =
    user.role === 'admin' || Boolean(monitorData?.settings?.izinkan_pengawas_reset);

  const activeCount =
    monitorData?.participants.filter(
      (p) => p.status_ujian === 'sedang_mengerjakan' && !p.is_locked
    ).length ?? 0;
  const lockedCount =
    monitorData?.participants.filter(
      (p) => p.status_ujian === 'sedang_mengerjakan' && p.is_locked
    ).length ?? 0;
  const completedCount =
    monitorData?.participants.filter((p) => p.status_ujian === 'selesai').length ?? 0;

  function formatIncidentLabel(jenis: ExamIncident['jenis']): {
    label: string;
    colorClass: string;
  } {
    switch (jenis) {
      case 'tab_switch':
        return { label: 'Pindah Tab', colorClass: 'text-amber-700' };
      case 'warning':
        return { label: 'Peringatan', colorClass: 'text-amber-800' };
      case 'locked':
        return { label: 'Sesi Dikunci', colorClass: 'text-red-700' };
      case 'unlocked':
        return { label: 'Kunci Dibuka', colorClass: 'text-emerald-700' };
      case 'force_submit':
        return { label: 'Selesai Paksa', colorClass: 'text-sky-700' };
      default:
        return { label: 'Berita Acara', colorClass: 'text-slate-700' };
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar: 3 zones */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            PKBM AL-ABROR PALMERAH
          </span>

          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            <button
              type="button"
              onClick={() => setView('exams')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                view === 'exams'
                  ? 'border-sky-600 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Daftar Ujian Diawasi
            </button>
            <button
              type="button"
              disabled={!selectedExamId}
              onClick={() => {
                if (selectedExamId) setView('monitor');
              }}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                view === 'monitor'
                  ? 'border-sky-600 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Pantau Sesi
            </button>
            {onBackToAdmin && (
              <button
                type="button"
                onClick={onBackToAdmin}
                className="py-5 border-b-2 border-transparent text-sky-700 hover:text-sky-900 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{user.role === 'admin' ? 'Kembali ke Admin' : 'Kembali ke Dashboard'}</span>
              </button>
            )}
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

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8">
        <div className="pb-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <span>Ruang Pengawas Ujian</span>
              <span aria-hidden="true">·</span>
              <span>{user.nama}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{user.role}</span>
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold text-slate-900 tracking-tight">
              {view === 'exams'
                ? 'Daftar Jadwal Ujian dalam Pengawasan'
                : monitorData?.exam.judul_ujian || 'Pemantauan Sesi Ujian'}
            </h1>
          </div>

          {view === 'monitor' && selectedExamId && (
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => fetchMonitor(selectedExamId, false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Segarkan Data</span>
              </button>
              <button
                type="button"
                onClick={() => setView('exams')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Semua Ujian</span>
              </button>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {toast && (
          <div
            role="status"
            className="mt-6 px-4 py-3 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {view === 'exams' && (
          <div className="mt-8 space-y-6">
            {settings && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    Batas pindah tab:{' '}
                    <strong className="text-slate-900 font-mono tabular-nums">
                      {settings.batas_keluar_tab}x
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Kunci otomatis pelanggaran:{' '}
                    <strong className="text-slate-900">
                      {settings.auto_kunci_pelanggaran ? 'Aktif' : 'Nonaktif'}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Penugasan pengawas:{' '}
                    <strong className="text-slate-900">
                      {settings.wajib_pengawas ? 'Khusus Ujian Ditugaskan' : 'Semua Ujian Terbuka'}
                    </strong>
                  </span>
                </div>
                <span className="text-slate-500">
                  Pembaruan otomatis setiap 5 detik saat memantau sesi
                </span>
              </div>
            )}

            {loadingExams ? (
              <div className="text-sm text-slate-500">Memuat jadwal pengawasan...</div>
            ) : exams.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
                <ShieldAlert className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="mt-3 text-sm font-medium text-slate-900">
                  Belum ada jadwal ujian yang ditugaskan kepada Anda.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Hubungi Admin untuk menugaskan Anda sebagai pengawas pada menu Pengaturan Admin.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {exams.map((ex) => (
                  <article
                    key={ex.id}
                    className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
                  >
                    <div>
                      <div className="text-xs text-slate-500 flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-700">{ex.nama_mapel}</span>
                        <span className="font-mono tabular-nums">{ex.durasi_menit} menit</span>
                      </div>

                      <h2 className="mt-2 text-base font-semibold text-slate-900 leading-snug">
                        {ex.judul_ujian}
                      </h2>

                      <div className="mt-3 text-xs text-slate-500 space-y-1 tabular-nums">
                        <div>Mulai: {formatDateTimeId(ex.waktu_mulai)}</div>
                        <div>Selesai: {formatDateTimeId(ex.waktu_selesai)}</div>
                        {ex.catatan_tugas && (
                          <div className="text-sky-700 pt-1">
                            Tugas: {ex.catatan_tugas}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
                        <div>
                          <div className="text-lg font-semibold text-sky-700 font-mono tabular-nums">
                            {ex.jumlah_aktif}
                          </div>
                          <div className="text-xs text-slate-500">Aktif</div>
                        </div>
                        <div>
                          <div className="text-lg font-semibold text-red-700 font-mono tabular-nums">
                            {ex.jumlah_terkunci}
                          </div>
                          <div className="text-xs text-slate-500">Terkunci</div>
                        </div>
                        <div>
                          <div className="text-lg font-semibold text-emerald-700 font-mono tabular-nums">
                            {ex.jumlah_selesai}
                          </div>
                          <div className="text-xs text-slate-500">Selesai</div>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openMonitorForExam(ex.id)}
                      className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Pantau Ruang Ujian</span>
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {view === 'monitor' && selectedExamId && (
          <div className="mt-8 space-y-6">
            {loadingMonitor && !monitorData ? (
              <div className="text-sm text-slate-500">Memuat data peserta...</div>
            ) : monitorData ? (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="text-xs font-medium text-slate-500">Sedang Mengerjakan</div>
                    <div className="mt-2 text-2xl font-semibold text-sky-700 font-mono tabular-nums">
                      {activeCount}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="text-xs font-medium text-slate-500">Sesi Terkunci</div>
                    <div className="mt-2 text-2xl font-semibold text-red-700 font-mono tabular-nums">
                      {lockedCount}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="text-xs font-medium text-slate-500">Telah Selesai</div>
                    <div className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
                      {completedCount}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="text-xs font-medium text-slate-500">Aturan Batas Pindah Tab</div>
                    <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                      {monitorData.settings.batas_keluar_tab}x
                    </div>
                  </div>
                </div>

                {/* Participants Table */}
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Daftar Kehadiran & Aktivitas Peserta
                      </h2>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {monitorData.participants.length} peserta tercatat · {monitorData.exam.nama_mapel}
                      </p>
                    </div>
                    {!canResetOrForceSubmit && (
                      <span className="text-xs text-amber-700">
                        Pembukaan kunci & paksa selesai dinonaktifkan oleh Admin
                      </span>
                    )}
                  </div>

                  {monitorData.participants.length === 0 ? (
                    <div className="p-10 text-center text-sm text-slate-500">
                      Belum ada siswa yang memulai sesi ujian ini.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                          <tr>
                            <th className="px-5 py-3 font-medium">Peserta</th>
                            <th className="px-5 py-3 font-medium">Progress</th>
                            <th className="px-5 py-3 font-medium">Pindah Tab</th>
                            <th className="px-5 py-3 font-medium">Sisa Waktu</th>
                            <th className="px-5 py-3 font-medium">Status</th>
                            <th className="px-5 py-3 font-medium">Skor</th>
                            <th className="px-5 py-3 font-medium text-right">Tindakan Pengawas</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {monitorData.participants.map((p) => {
                            const overLimit =
                              p.tab_switches >= monitorData.settings.batas_keluar_tab;
                            return (
                              <tr key={p.id} className="hover:bg-slate-50/70">
                                <td className="px-5 py-3.5">
                                  <div className="font-medium text-slate-900">{p.nama_siswa}</div>
                                  <div className="text-xs font-mono text-slate-500">{p.username}</div>
                                  {p.proctor_note && (
                                    <div className="mt-1 text-xs text-amber-800 max-w-xs">
                                      Catatan: {p.proctor_note}
                                    </div>
                                  )}
                                </td>
                                <td className="px-5 py-3.5 text-xs font-mono tabular-nums text-slate-700">
                                  {p.jumlah_dijawab} / {p.jumlah_soal} soal
                                </td>
                                <td className="px-5 py-3.5 text-xs font-mono tabular-nums">
                                  <span
                                    className={
                                      overLimit
                                        ? 'font-semibold text-red-700'
                                        : p.tab_switches > 0
                                          ? 'font-medium text-amber-700'
                                          : 'text-slate-600'
                                    }
                                  >
                                    {p.tab_switches}x
                                  </span>
                                </td>
                                <td className="px-5 py-3.5 text-xs font-mono tabular-nums text-slate-700">
                                  {p.status_ujian === 'sedang_mengerjakan'
                                    ? formatCountdown(p.sisa_detik)
                                    : '—'}
                                </td>
                                <td className="px-5 py-3.5 text-xs font-medium whitespace-nowrap">
                                  {p.status_ujian === 'selesai' ? (
                                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Selesai</span>
                                    </span>
                                  ) : p.is_locked ? (
                                    <span className="inline-flex items-center gap-1.5 text-red-700">
                                      <Lock className="w-3.5 h-3.5" />
                                      <span>Terkunci</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 text-sky-700">
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>Mengerjakan</span>
                                    </span>
                                  )}
                                </td>
                                <td className="px-5 py-3.5 text-xs font-mono font-semibold tabular-nums text-slate-900">
                                  {p.status_ujian === 'selesai' ? p.total_skor : '—'}
                                </td>
                                <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                  {p.status_ujian === 'sedang_mengerjakan' ? (
                                    <div className="inline-flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => openParticipantAction(p, 'warn')}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md"
                                      >
                                        <MessageSquareWarning className="w-3 h-3" />
                                        <span>Peringatkan</span>
                                      </button>

                                      {p.is_locked ? (
                                        canResetOrForceSubmit && (
                                          <button
                                            type="button"
                                            onClick={() => openParticipantAction(p, 'unlock')}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                                          >
                                            <Unlock className="w-3 h-3" />
                                            <span>Buka Kunci</span>
                                          </button>
                                        )
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => openParticipantAction(p, 'lock')}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                                        >
                                          <Lock className="w-3 h-3" />
                                          <span>Kunci</span>
                                        </button>
                                      )}

                                      {canResetOrForceSubmit && (
                                        <button
                                          type="button"
                                          onClick={() => openParticipantAction(p, 'force_submit')}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
                                        >
                                          <Send className="w-3 h-3" />
                                          <span>Paksa Selesai</span>
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-400">Ujian berakhir</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Incidents & Berita Acara */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <FileText className="w-4 h-4 text-sky-600" />
                      <span>Tambah Catatan Berita Acara</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Catat kendala teknis atau kejadian selama pelaksanaan ujian berlangsung.
                    </p>
                    <form onSubmit={handleSaveIncidentNote} className="mt-4 space-y-3.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Peserta Terkait
                        </label>
                        <select
                          required
                          value={noteUserId}
                          onChange={(e) => setNoteUserId(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                        >
                          {monitorData.participants.length === 0 ? (
                            <option value="">Belum ada peserta aktif</option>
                          ) : (
                            monitorData.participants.map((p) => (
                              <option key={p.user_id} value={p.user_id}>
                                {p.nama_siswa} ({p.username})
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Keterangan Kejadian
                        </label>
                        <textarea
                          required
                          rows={3}
                          value={noteText}
                          onChange={(e) => setNoteText(e.target.value)}
                          placeholder="Contoh: Koneksi peserta sempat terputus dan dilanjutkan kembali."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submittingAction || !noteUserId}
                        className="w-full px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg"
                      >
                        Simpan ke Log Berita Acara
                      </button>
                    </form>
                  </section>

                  <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-900">
                        Log Kejadian & Berita Acara
                      </h2>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {monitorData.incidents.length} catatan
                      </span>
                    </div>
                    {monitorData.incidents.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        Belum ada catatan pelanggaran atau berita acara pada sesi ini.
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                        {monitorData.incidents.map((inc) => {
                          const badge = formatIncidentLabel(inc.jenis);
                          return (
                            <li key={inc.id} className="px-6 py-3.5 text-xs space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className={`font-semibold ${badge.colorClass}`}>
                                    {badge.label}
                                  </span>
                                  <span className="text-slate-300">·</span>
                                  <span className="font-medium text-slate-900">
                                    {inc.nama_siswa}
                                  </span>
                                </div>
                                <span className="text-slate-400 tabular-nums">
                                  {formatDateTimeId(inc.created_at)}
                                </span>
                              </div>
                              <p className="text-slate-600">{inc.keterangan}</p>
                              {inc.nama_pengawas && (
                                <div className="text-slate-400">
                                  Oleh pengawas: {inc.nama_pengawas}
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                </div>
              </>
            ) : null}
          </div>
        )}
      </main>

      {actionModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmAction}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-lg"
          >
            <div className="flex items-center gap-2.5 text-slate-900">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <h2 className="text-base font-semibold">{actionModal.title}</h2>
            </div>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              {actionModal.description}
            </p>
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Pesan / Keterangan Pengawas
              </label>
              <textarea
                rows={3}
                required
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingAction}
                className={`px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-60 ${
                  actionModal.action === 'lock' || actionModal.action === 'force_submit'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                {submittingAction ? 'Memproses...' : 'Terapkan Tindakan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
