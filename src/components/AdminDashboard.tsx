import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarCheck2,
  Check,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FolderTree,
  IdCard,
  Image as ImageIcon,
  KeyRound,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, formatDateTimeId, toLocalDatetimeInput } from '../lib/api';
import { PrintableExamCardsModal, PrintableScheduleModal } from './PrintableDocuments';
import {
  EXAM_TITLE_OPTIONS,
  type AdminStats,
  type AdminTokensResponse,
  type DifficultyLevel,
  type Exam,
  type ExamResultRecord,
  type ExamSessionConfig,
  type ExamTargetPaket,
  type Material,
  type PhpFileEntry,
  type ProctorAssignment,
  type ProctorRosterEntry,
  type ProctorSettings,
  type Question,
  type SlotSuggestionResponse,
  type StudentPackage,
  type StudentPackageCounts,
  type StudentPackageRecord,
  type StudentParticipantCard,
  type Subject,
  type User,
  type UserRole,
} from '../types';

function formatCountdownMmSs(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatPaketLabel(paket?: ExamTargetPaket): string {
  if (!paket || paket === 'ALL') return 'Semua Paket (A, B, C)';
  return paket;
}

interface AdminDashboardProps {
  token: string;
  user: User;
  onLogout: () => void;
  onOpenProctorMonitor?: () => void;
}

type AdminTab = 'overview' | 'schedules' | 'questions' | 'results' | 'settings';

export function AdminDashboard({
  token,
  user,
  onLogout,
  onOpenProctorMonitor,
}: AdminDashboardProps) {
  const isAdmin = user.role === 'admin';
  const [tab, setTab] = useState<AdminTab>('overview');
  const [bankSubTab, setBankSubTab] = useState<'questions' | 'materials'>('questions');
  const [settingsSubTab, setSettingsSubTab] = useState<
    'accounts' | 'students' | 'proctor' | 'sessions' | 'cards' | 'bundle'
  >('accounts');

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [usersList, setUsersList] = useState<User[]>([]);
  const [studentsPerPackage, setStudentsPerPackage] = useState<StudentPackageRecord[]>([]);
  const [studentPackageCounts, setStudentPackageCounts] = useState<StudentPackageCounts>({
    total: 0,
    paketA: 0,
    paketB: 0,
    paketC: 0,
  });
  const [results, setResults] = useState<ExamResultRecord[]>([]);
  const [phpFiles, setPhpFiles] = useState<PhpFileEntry[]>([]);
  const [proctorSettings, setProctorSettings] = useState<ProctorSettings>({
    id: 1,
    wajib_pengawas: false,
    batas_keluar_tab: 3,
    auto_kunci_pelanggaran: true,
    izinkan_pengawas_reset: true,
    jeda_antar_ujian_menit: 15,
  });
  const [proctorAssignments, setProctorAssignments] = useState<ProctorAssignment[]>([]);
  const [proctorRoster, setProctorRoster] = useState<ProctorRosterEntry[]>([]);
  const [sessionsList, setSessionsList] = useState<ExamSessionConfig[]>([]);
  const [examCards, setExamCards] = useState<StudentParticipantCard[]>([]);
  const [selectedPhpPath, setSelectedPhpPath] = useState<string>('database_cbt.sql');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionPaketFilter, setQuestionPaketFilter] = useState<'SEMUA' | ExamTargetPaket>('SEMUA');
  const [adminTokensData, setAdminTokensData] = useState<AdminTokensResponse | null>(null);
  const [tokenSecondsLeft, setTokenSecondsLeft] = useState<number>(0);
  const [rotatingTokens, setRotatingTokens] = useState(false);
  const [filterResultExamId, setFilterResultExamId] = useState<string>('all');
  const [searchResult, setSearchResult] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [studentPaketFilter, setStudentPaketFilter] = useState<'ALL' | StudentPackage>('ALL');
  const [studentSearch, setStudentSearch] = useState('');
  const [cardPaketFilter, setCardPaketFilter] = useState<'ALL' | StudentPackage>('ALL');
  const [cardSearch, setCardSearch] = useState('');

  const [showPrintableSchedule, setShowPrintableSchedule] = useState(false);
  const [printableCardsSubset, setPrintableCardsSubset] = useState<
    StudentParticipantCard[] | null
  >(null);
  const [printableCardsPaket, setPrintableCardsPaket] = useState<'ALL' | StudentPackage>('ALL');

  const [loading, setLoading] = useState(true);
  const [uploadingQuestionImg, setUploadingQuestionImg] = useState(false);
  const [uploadingMaterialImg, setUploadingMaterialImg] = useState(false);
  const [uploadingStudentImg, setUploadingStudentImg] = useState(false);
  const [uploadingCardImg, setUploadingCardImg] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Subject form state
  const [subjectName, setSubjectName] = useState('');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);

  // Exam form state (managed by Admin with anti-conflict)
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [customExamTitleMode, setCustomExamTitleMode] = useState(false);
  const [examForm, setExamForm] = useState({
    subject_id: '',
    session_id: '',
    judul_ujian: EXAM_TITLE_OPTIONS[0] as string,
    durasi_menit: '45',
    waktu_mulai: toLocalDatetimeInput(),
    waktu_selesai: toLocalDatetimeInput(
      new Date(Date.now() + 90 * 60 * 1000).toISOString()
    ),
    status_acak_soal: true,
    target_paket: 'ALL' as ExamTargetPaket,
    wajib_token: true,
    auto_resolve_conflict: true,
  });
  const [slotCheck, setSlotCheck] = useState<SlotSuggestionResponse | null>(null);
  const [checkingSlot, setCheckingSlot] = useState(false);

  // Proctor assignment & roster form state
  const [assignmentForm, setAssignmentForm] = useState({
    exam_id: '',
    user_id: '',
    catatan_tugas: '',
  });
  const [savingProctorSettings, setSavingProctorSettings] = useState(false);
  const [editingRoster, setEditingRoster] = useState<ProctorRosterEntry | null>(null);
  const [rosterForm, setRosterForm] = useState({
    guru_user_id: '',
    kode_pengawas: '',
    ruang_tugas: '',
    status_aktif: true,
    keterangan: '',
  });

  // Exam session form state
  const [editingSession, setEditingSession] = useState<ExamSessionConfig | null>(null);
  const [sessionForm, setSessionForm] = useState({
    kode_sesi: '',
    nama_sesi: '',
    jam_mulai: '07:30',
    jam_selesai: '09:30',
    ruang: '',
    kuota: '30',
    keterangan: '',
    is_active: true,
  });

  // Student Exam Card form state
  const [editingCard, setEditingCard] = useState<StudentParticipantCard | null>(null);
  const [cardForm, setCardForm] = useState({
    user_id: '',
    session_id: '',
    nomor_peserta: '',
    kelas_program: 'Paket C' as StudentPackage,
    ruang_ujian: '',
    nomor_meja: '',
    status_kartu: 'aktif' as 'aktif' | 'ditangguhkan',
    catatan: '',
    foto_siswa: '',
  });
  const [batchSessionId, setBatchSessionId] = useState('');
  const [batchPaket, setBatchPaket] = useState<'ALL' | StudentPackage>('ALL');
  const [generatingBatch, setGeneratingBatch] = useState(false);

  // Student Data per Paket form state
  const [editingStudent, setEditingStudent] = useState<StudentPackageRecord | null>(null);
  const [studentForm, setStudentForm] = useState({
    nama: '',
    username: '',
    password: '',
    paket: 'Paket C' as StudentPackage,
    nisn: '',
    tempat_lahir: '',
    tanggal_lahir: '',
    jenis_kelamin: '' as '' | 'L' | 'P',
    foto_siswa: '',
  });

  // Question form state (complete settings + image + tingkatan paket)
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [questionForm, setQuestionForm] = useState({
    pertanyaan: '',
    gambar_soal: '',
    opsi_a: '',
    opsi_b: '',
    opsi_c: '',
    opsi_d: '',
    kunci_jawaban: 'A' as 'A' | 'B' | 'C' | 'D',
    bobot_nilai: '20',
    tingkat_kesukaran: 'sedang' as DifficultyLevel,
    tingkatan_paket: 'ALL' as ExamTargetPaket,
    topik: '',
    pembahasan: '',
  });

  // Material form state
  const [editingMaterial, setEditingMaterial] = useState<Material | null>(null);
  const [materialForm, setMaterialForm] = useState({
    subject_id: '',
    exam_id: '',
    judul_materi: '',
    ringkasan: '',
    isi_materi: '',
    gambar_materi: '',
    target_paket: 'ALL' as ExamTargetPaket,
  });

  // User registration / edit form state (in Pengaturan Admin)
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [userForm, setUserForm] = useState({
    nama: '',
    username: '',
    password: '',
    role: 'siswa' as UserRole,
    paket: 'Paket C' as StudentPackage,
  });

  // Confirmation dialog state
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const showToast = useCallback((msg: string) => {
    setBannerSuccess(msg);
    setBannerError(null);
    window.setTimeout(() => {
      setBannerSuccess((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const loadCoreData = useCallback(async () => {
    setLoading(true);
    setBannerError(null);
    try {
      const [
        statsRes,
        subjRes,
        examsRes,
        matRes,
        resultsRes,
        usersRes,
        studentsRes,
        bundleRes,
        proctorSettingsRes,
        assignmentsRes,
        rosterRes,
        sessionsRes,
        cardsRes,
        tokensRes,
      ] = await Promise.all([
        apiRequest<AdminStats>('/api/admin/stats', { token }),
        apiRequest<{ subjects: Subject[] }>('/api/admin/subjects', { token }),
        apiRequest<{ exams: Exam[] }>('/api/admin/exams', { token }),
        apiRequest<{ materials: Material[] }>('/api/admin/materials', { token }),
        apiRequest<{ results: ExamResultRecord[] }>('/api/admin/results', { token }),
        apiRequest<{ users: User[] }>('/api/admin/users', { token }),
        apiRequest<{ students: StudentPackageRecord[]; counts: StudentPackageCounts }>(
          '/api/admin/students',
          { token }
        ),
        apiRequest<{ files: PhpFileEntry[] }>('/api/admin/php-bundle', { token }),
        apiRequest<{ settings: ProctorSettings }>('/api/admin/proctor-settings', { token }),
        apiRequest<{ assignments: ProctorAssignment[] }>('/api/admin/proctor-assignments', {
          token,
        }),
        apiRequest<{ proctors: ProctorRosterEntry[] }>('/api/admin/proctor-roster', { token }),
        apiRequest<{ sessions: ExamSessionConfig[] }>('/api/admin/sessions', { token }),
        apiRequest<{ cards: StudentParticipantCard[] }>('/api/admin/exam-cards', { token }),
        isAdmin
          ? apiRequest<AdminTokensResponse>('/api/admin/tokens', { token })
          : Promise.resolve(null),
      ]);
      setStats(statsRes);
      setSubjects(subjRes.subjects);
      setExams(examsRes.exams);
      setMaterials(matRes.materials);
      setResults(resultsRes.results);
      setUsersList(usersRes.users);
      setStudentsPerPackage(studentsRes.students);
      setStudentPackageCounts(studentsRes.counts);
      setPhpFiles(bundleRes.files);
      setProctorSettings({
        ...proctorSettingsRes.settings,
        wajib_pengawas: Boolean(proctorSettingsRes.settings.wajib_pengawas),
        auto_kunci_pelanggaran: Boolean(proctorSettingsRes.settings.auto_kunci_pelanggaran),
        izinkan_pengawas_reset: Boolean(proctorSettingsRes.settings.izinkan_pengawas_reset),
      });
      setProctorAssignments(assignmentsRes.assignments);
      setProctorRoster(rosterRes.proctors);
      setSessionsList(sessionsRes.sessions);
      setExamCards(cardsRes.cards);
      if (tokensRes) {
        setAdminTokensData(tokensRes);
        setTokenSecondsLeft(tokensRes.remaining_seconds);
      } else {
        setAdminTokensData(null);
      }

      setSelectedExamId((prev) => {
        if (prev && examsRes.exams.some((e) => e.id === prev)) return prev;
        return examsRes.exams[0]?.id ?? null;
      });

      setExamForm((prev) => {
        if (prev.subject_id || subjRes.subjects.length === 0) return prev;
        return { ...prev, subject_id: String(subjRes.subjects[0].id) };
      });

      setMaterialForm((prev) => {
        if (prev.subject_id || subjRes.subjects.length === 0) return prev;
        return { ...prev, subject_id: String(subjRes.subjects[0].id) };
      });

      const activeSessId = sessionsRes.sessions.find((s) => Boolean(s.is_active))?.id ?? sessionsRes.sessions[0]?.id;
      setBatchSessionId((prev) => {
        if (prev && sessionsRes.sessions.some((s) => String(s.id) === prev)) return prev;
        return activeSessId ? String(activeSessId) : '';
      });

      const guruCandidates = usersRes.users.filter(
        (u) =>
          u.role === 'guru' &&
          !rosterRes.proctors.some((pr) => pr.guru_user_id === u.id)
      );
      setRosterForm((prev) => ({
        ...prev,
        guru_user_id:
          prev.guru_user_id && guruCandidates.some((g) => String(g.id) === prev.guru_user_id)
            ? prev.guru_user_id
            : guruCandidates[0]
              ? String(guruCandidates[0].id)
              : '',
      }));

      const studentsWithoutCard = usersRes.users.filter(
        (u) => u.role === 'siswa' && !cardsRes.cards.some((c) => c.user_id === u.id)
      );
      setCardForm((prev) => {
        const nextUserId =
          prev.user_id && studentsWithoutCard.some((s) => String(s.id) === prev.user_id)
            ? prev.user_id
            : studentsWithoutCard[0]
              ? String(studentsWithoutCard[0].id)
              : '';
        const chosenStudent = studentsWithoutCard.find((s) => String(s.id) === nextUserId);
        return {
          ...prev,
          user_id: nextUserId,
          kelas_program:
            !prev.user_id && chosenStudent?.paket
              ? (chosenStudent.paket as StudentPackage)
              : prev.kelas_program,
          foto_siswa:
            !prev.user_id && chosenStudent?.foto_siswa
              ? chosenStudent.foto_siswa
              : prev.foto_siswa,
          session_id: prev.session_id || (activeSessId ? String(activeSessId) : ''),
        };
      });

      const proctorCandidates = usersRes.users.filter(
        (u) => u.role === 'pengawas' || u.role === 'admin' || u.role === 'guru'
      );
      setAssignmentForm((prev) => ({
        ...prev,
        exam_id:
          prev.exam_id && examsRes.exams.some((e) => String(e.id) === prev.exam_id)
            ? prev.exam_id
            : examsRes.exams[0]
              ? String(examsRes.exams[0].id)
              : '',
        user_id:
          prev.user_id && proctorCandidates.some((u) => String(u.id) === prev.user_id)
            ? prev.user_id
            : (proctorCandidates.find((u) => u.role === 'pengawas') || proctorCandidates[0])
              ? String(
                  (proctorCandidates.find((u) => u.role === 'pengawas') || proctorCandidates[0]).id
                )
              : '',
      }));
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal memuat data dashboard.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, token]);

  useEffect(() => {
    loadCoreData();
  }, [loadCoreData]);

  const refreshAdminTokens = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [tokensRes, examsRes] = await Promise.all([
        apiRequest<AdminTokensResponse>('/api/admin/tokens', { token }),
        apiRequest<{ exams: Exam[] }>('/api/admin/exams', { token }),
      ]);
      setAdminTokensData(tokensRes);
      setTokenSecondsLeft(tokensRes.remaining_seconds);
      setExams(examsRes.exams);
    } catch {
      // Ignore silent auto-refresh errors
    }
  }, [isAdmin, token]);

  useEffect(() => {
    if (!isAdmin || !adminTokensData?.expires_at) return;
    const expiresMs = new Date(adminTokensData.expires_at).getTime();
    if (Number.isNaN(expiresMs)) return;

    let refreshTriggered = false;
    const tick = () => {
      const diffSec = Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000));
      setTokenSecondsLeft(diffSec);
      if (diffSec <= 0 && !refreshTriggered) {
        refreshTriggered = true;
        void refreshAdminTokens();
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 1000);
    return () => window.clearInterval(intervalId);
  }, [isAdmin, adminTokensData?.expires_at, refreshAdminTokens]);

  const loadQuestions = useCallback(
    async (examId: number) => {
      try {
        const res = await apiRequest<{ questions: Question[] }>(
          `/api/admin/exams/${examId}/questions`,
          { token }
        );
        setQuestions(res.questions);
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Gagal memuat bank soal.');
      }
    },
    [token]
  );

  useEffect(() => {
    if (selectedExamId) {
      loadQuestions(selectedExamId);
    } else {
      setQuestions([]);
    }
  }, [selectedExamId, loadQuestions]);

  // Live anti-conflict slot check for Admin when editing/creating schedule
  const checkScheduleSlot = useCallback(
    async (applySuggested = false) => {
      if (!isAdmin || !examForm.waktu_mulai || !examForm.waktu_selesai) return;
      const startDate = new Date(examForm.waktu_mulai);
      const endDate = new Date(examForm.waktu_selesai);
      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return;

      setCheckingSlot(true);
      try {
        const params = new URLSearchParams({
          start: startDate.toISOString(),
          end: endDate.toISOString(),
        });
        if (editingExam) {
          params.set('excludeExamId', String(editingExam.id));
        }
        const res = await apiRequest<SlotSuggestionResponse>(
          `/api/admin/exams/suggest-slot?${params.toString()}`,
          { token }
        );
        setSlotCheck(res);
        if (applySuggested) {
          setExamForm((prev) => ({
            ...prev,
            waktu_mulai: toLocalDatetimeInput(res.suggested.waktu_mulai),
            waktu_selesai: toLocalDatetimeInput(res.suggested.waktu_selesai),
          }));
          showToast('Slot jadwal bebas bentrok berhasil diterapkan.');
        }
      } catch {
        // Keep current state
      } finally {
        setCheckingSlot(false);
      }
    },
    [editingExam, examForm.waktu_mulai, examForm.waktu_selesai, isAdmin, showToast, token]
  );

  useEffect(() => {
    if (tab !== 'schedules' || !isAdmin) return;
    const timer = window.setTimeout(() => {
      void checkScheduleSlot(false);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [tab, isAdmin, examForm.waktu_mulai, examForm.waktu_selesai, editingExam?.id, checkScheduleSlot]);

  // Image Upload Helper
  async function handleImageFileUpload(
    file: File,
    target: 'question' | 'material' | 'student' | 'card'
  ): Promise<void> {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setBannerError('Format gambar harus PNG, JPG, WEBP, atau GIF.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setBannerError('Ukuran berkas gambar maksimal 3 MB.');
      return;
    }

    if (target === 'question') setUploadingQuestionImg(true);
    else if (target === 'material') setUploadingMaterialImg(true);
    else if (target === 'student') setUploadingStudentImg(true);
    else setUploadingCardImg(true);
    setBannerError(null);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
        reader.readAsDataURL(file);
      });

      const res = await apiRequest<{ url: string }>('/api/admin/upload-image', {
        method: 'POST',
        token,
        body: { dataUrl },
      });

      if (target === 'question') {
        setQuestionForm((prev) => ({ ...prev, gambar_soal: res.url }));
      } else if (target === 'material') {
        setMaterialForm((prev) => ({ ...prev, gambar_materi: res.url }));
      } else if (target === 'student') {
        setStudentForm((prev) => ({ ...prev, foto_siswa: res.url }));
      } else {
        setCardForm((prev) => ({ ...prev, foto_siswa: res.url }));
      }
      showToast(
        target === 'student' || target === 'card'
          ? 'Pas foto siswa berhasil diunggah.'
          : 'Gambar berhasil diunggah.'
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      if (target === 'question') setUploadingQuestionImg(false);
      else if (target === 'material') setUploadingMaterialImg(false);
      else if (target === 'student') setUploadingStudentImg(false);
      else setUploadingCardImg(false);
    }
  }

  // Subject Handlers
  async function handleSaveSubject(e: React.FormEvent) {
    e.preventDefault();
    setBannerError(null);
    try {
      if (editingSubject) {
        await apiRequest(`/api/admin/subjects/${editingSubject.id}`, {
          method: 'PUT',
          token,
          body: { nama_mapel: subjectName },
        });
        showToast('Mata pelajaran berhasil diperbarui.');
        setEditingSubject(null);
      } else {
        await apiRequest('/api/admin/subjects', {
          method: 'POST',
          token,
          body: { nama_mapel: subjectName },
        });
        showToast('Mata pelajaran baru ditambahkan.');
      }
      setSubjectName('');
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan mata pelajaran.');
    }
  }

  // Exam Handlers (Admin only, anti-conflict & random token)
  function resetExamForm() {
    setEditingExam(null);
    setCustomExamTitleMode(false);
    setExamForm({
      subject_id: subjects[0] ? String(subjects[0].id) : '',
      session_id: '',
      judul_ujian: EXAM_TITLE_OPTIONS[0],
      durasi_menit: '45',
      waktu_mulai: toLocalDatetimeInput(),
      waktu_selesai: toLocalDatetimeInput(
        new Date(Date.now() + 90 * 60 * 1000).toISOString()
      ),
      status_acak_soal: true,
      target_paket: 'ALL',
      wajib_token: true,
      auto_resolve_conflict: true,
    });
  }

  async function handleSaveExam(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBannerError(null);
    try {
      const payload = {
        subject_id: Number(examForm.subject_id),
        session_id: examForm.session_id ? Number(examForm.session_id) : null,
        judul_ujian: examForm.judul_ujian,
        durasi_menit: Number(examForm.durasi_menit),
        waktu_mulai: new Date(examForm.waktu_mulai).toISOString(),
        waktu_selesai: new Date(examForm.waktu_selesai).toISOString(),
        status_acak_soal: examForm.status_acak_soal,
        target_paket: examForm.target_paket,
        wajib_token: examForm.wajib_token,
        auto_resolve_conflict: examForm.auto_resolve_conflict,
      };
      if (editingExam) {
        const res = await apiRequest<{
          updated: boolean;
          autoResolved?: boolean;
          waktu_mulai?: string;
        }>(`/api/admin/exams/${editingExam.id}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        showToast(
          res.autoResolved && res.waktu_mulai
            ? `Jadwal bentrok digeser otomatis ke ${formatDateTimeId(res.waktu_mulai)}.`
            : 'Jadwal ujian diperbarui.'
        );
        setEditingExam(null);
      } else {
        const res = await apiRequest<{
          id: number;
          autoResolved?: boolean;
          waktu_mulai?: string;
          token_ujian?: string;
          wajib_token?: boolean;
        }>('/api/admin/exams', {
          method: 'POST',
          token,
          body: payload,
        });
        showToast(
          res.autoResolved && res.waktu_mulai
            ? `Jadwal digeser otomatis ke ${formatDateTimeId(res.waktu_mulai)}.${res.wajib_token && res.token_ujian ? ` Token: ${res.token_ujian}` : ''}`
            : `Jadwal ujian baru berhasil dibuat.${res.wajib_token && res.token_ujian ? ` Token acak: ${res.token_ujian}` : ''}`
        );
      }
      resetExamForm();
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal ujian.');
      void checkScheduleSlot(false);
    }
  }

  function startEditExam(exam: Exam) {
    setEditingExam(exam);
    const isPreset = (EXAM_TITLE_OPTIONS as readonly string[]).includes(exam.judul_ujian);
    setCustomExamTitleMode(!isPreset);
    setExamForm({
      subject_id: String(exam.subject_id),
      session_id: exam.session_id ? String(exam.session_id) : '',
      judul_ujian: exam.judul_ujian,
      durasi_menit: String(exam.durasi_menit),
      waktu_mulai: toLocalDatetimeInput(exam.waktu_mulai),
      waktu_selesai: toLocalDatetimeInput(exam.waktu_selesai),
      status_acak_soal: Boolean(exam.status_acak_soal),
      target_paket: (exam.target_paket || 'ALL') as ExamTargetPaket,
      wajib_token: exam.wajib_token === undefined ? true : Boolean(exam.wajib_token),
      auto_resolve_conflict: true,
    });
  }

  async function handleRegenerateExamToken(exam: Exam) {
    if (!isAdmin) return;
    setBannerError(null);
    try {
      const res = await apiRequest<{ token_ujian: string }>(
        `/api/admin/exams/${exam.id}/generate-token`,
        {
          method: 'POST',
          token,
        }
      );
      showToast(`Token acak baru untuk "${exam.judul_ujian}": ${res.token_ujian}`);
      await Promise.all([loadCoreData(), refreshAdminTokens()]);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal membuat token acak baru.');
    }
  }

  async function handleRotateTokens(
    paket: 'ALL' | StudentPackage = 'ALL',
    subjectId?: number
  ) {
    if (!isAdmin || rotatingTokens) return;
    setRotatingTokens(true);
    setBannerError(null);
    try {
      await apiRequest('/api/admin/tokens/rotate', {
        method: 'POST',
        token,
        body: {
          paket,
          ...(subjectId ? { subject_id: subjectId } : {}),
        },
      });
      await refreshAdminTokens();
      showToast(
        subjectId
          ? `Token ${paket === 'ALL' ? 'semua paket' : paket} berhasil diacak ulang.`
          : 'Seluruh token acak per Paket & Mata Pelajaran berhasil diperbarui.'
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal merotasi token acak.');
    } finally {
      setRotatingTokens(false);
    }
  }

  async function handleCopyExamToken(tokenValue: string) {
    try {
      await navigator.clipboard.writeText(tokenValue);
      showToast(`Token ${tokenValue} disalin ke papan klip.`);
    } catch {
      showToast(`Token ujian: ${tokenValue}`);
    }
  }

  // Proctor Settings, Roster (dari Data Guru) & Assignment Handlers (Admin only)
  async function handleSaveProctorSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingProctorSettings(true);
    setBannerError(null);
    try {
      const res = await apiRequest<{ settings: ProctorSettings }>(
        '/api/admin/proctor-settings',
        {
          method: 'PUT',
          token,
          body: {
            wajib_pengawas: Boolean(proctorSettings.wajib_pengawas),
            batas_keluar_tab: Number(proctorSettings.batas_keluar_tab),
            auto_kunci_pelanggaran: Boolean(proctorSettings.auto_kunci_pelanggaran),
            izinkan_pengawas_reset: Boolean(proctorSettings.izinkan_pengawas_reset),
            jeda_antar_ujian_menit: Number(proctorSettings.jeda_antar_ujian_menit),
          },
        }
      );
      setProctorSettings({
        ...res.settings,
        wajib_pengawas: Boolean(res.settings.wajib_pengawas),
        auto_kunci_pelanggaran: Boolean(res.settings.auto_kunci_pelanggaran),
        izinkan_pengawas_reset: Boolean(res.settings.izinkan_pengawas_reset),
      });
      showToast('Pengaturan pengawas dan jeda anti-bentrok berhasil disimpan.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan pengawas.');
    } finally {
      setSavingProctorSettings(false);
    }
  }

  function resetRosterForm() {
    setEditingRoster(null);
    setRosterForm({
      guru_user_id: '',
      kode_pengawas: '',
      ruang_tugas: '',
      status_aktif: true,
      keterangan: '',
    });
  }

  async function handleSaveProctorRoster(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBannerError(null);
    try {
      if (editingRoster) {
        await apiRequest(`/api/admin/proctor-roster/${editingRoster.id}`, {
          method: 'PUT',
          token,
          body: {
            kode_pengawas: rosterForm.kode_pengawas,
            ruang_tugas: rosterForm.ruang_tugas,
            status_aktif: rosterForm.status_aktif,
            keterangan: rosterForm.keterangan,
          },
        });
        showToast('Data pengawas ujian dari guru berhasil diperbarui.');
      } else {
        await apiRequest('/api/admin/proctor-roster', {
          method: 'POST',
          token,
          body: {
            guru_user_id: Number(rosterForm.guru_user_id),
            kode_pengawas: rosterForm.kode_pengawas,
            ruang_tugas: rosterForm.ruang_tugas,
            status_aktif: rosterForm.status_aktif,
            keterangan: rosterForm.keterangan,
          },
        });
        showToast('Guru berhasil ditambahkan ke daftar pengawas ujian.');
      }
      resetRosterForm();
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan data pengawas ujian.');
    }
  }

  function startEditRoster(entry: ProctorRosterEntry) {
    setEditingRoster(entry);
    setRosterForm({
      guru_user_id: String(entry.guru_user_id),
      kode_pengawas: entry.kode_pengawas || '',
      ruang_tugas: entry.ruang_tugas || '',
      status_aktif: Boolean(entry.status_aktif),
      keterangan: entry.keterangan || '',
    });
  }

  async function handleAddProctorAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBannerError(null);
    try {
      await apiRequest('/api/admin/proctor-assignments', {
        method: 'POST',
        token,
        body: {
          exam_id: Number(assignmentForm.exam_id),
          user_id: Number(assignmentForm.user_id),
          catatan_tugas: assignmentForm.catatan_tugas,
        },
      });
      setAssignmentForm((prev) => ({ ...prev, catatan_tugas: '' }));
      showToast('Pengawas berhasil ditugaskan ke jadwal ujian.');
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menugaskan pengawas.');
    }
  }

  // Exam Sessions CRUD Handlers
  function resetSessionForm() {
    setEditingSession(null);
    setSessionForm({
      kode_sesi: '',
      nama_sesi: '',
      jam_mulai: '07:30',
      jam_selesai: '09:30',
      ruang: '',
      kuota: '30',
      keterangan: '',
      is_active: true,
    });
  }

  async function handleSaveSession(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBannerError(null);
    try {
      const payload = {
        kode_sesi: sessionForm.kode_sesi,
        nama_sesi: sessionForm.nama_sesi,
        jam_mulai: sessionForm.jam_mulai,
        jam_selesai: sessionForm.jam_selesai,
        ruang: sessionForm.ruang,
        kuota: Number(sessionForm.kuota),
        keterangan: sessionForm.keterangan,
        is_active: sessionForm.is_active,
      };
      if (editingSession) {
        await apiRequest(`/api/admin/sessions/${editingSession.id}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        showToast('Pengaturan sesi ujian berhasil diperbarui.');
      } else {
        await apiRequest('/api/admin/sessions', {
          method: 'POST',
          token,
          body: payload,
        });
        showToast('Sesi ujian baru berhasil ditambahkan.');
      }
      resetSessionForm();
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan sesi ujian.');
    }
  }

  function startEditSession(sess: ExamSessionConfig) {
    setEditingSession(sess);
    setSessionForm({
      kode_sesi: sess.kode_sesi,
      nama_sesi: sess.nama_sesi,
      jam_mulai: sess.jam_mulai,
      jam_selesai: sess.jam_selesai,
      ruang: sess.ruang || '',
      kuota: String(sess.kuota),
      keterangan: sess.keterangan || '',
      is_active: Boolean(sess.is_active),
    });
  }

  // Student Exam Cards CRUD Handlers
  function resetCardForm() {
    setEditingCard(null);
    setCardForm({
      user_id: '',
      session_id: sessionsList[0] ? String(sessionsList[0].id) : '',
      nomor_peserta: '',
      kelas_program: 'Paket C',
      ruang_ujian: sessionsList[0]?.ruang || '',
      nomor_meja: '',
      status_kartu: 'aktif',
      catatan: '',
      foto_siswa: '',
    });
  }

  async function handleSaveCard(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBannerError(null);
    try {
      if (editingCard) {
        await apiRequest(`/api/admin/exam-cards/${editingCard.id}`, {
          method: 'PUT',
          token,
          body: {
            session_id: cardForm.session_id ? Number(cardForm.session_id) : null,
            nomor_peserta: cardForm.nomor_peserta,
            kelas_program: cardForm.kelas_program,
            ruang_ujian: cardForm.ruang_ujian,
            nomor_meja: cardForm.nomor_meja,
            status_kartu: cardForm.status_kartu,
            catatan: cardForm.catatan,
            foto_siswa: cardForm.foto_siswa.trim(),
          },
        });
        showToast('Kartu ujian siswa, foto, dan sesi ujian berhasil diperbarui.');
      } else {
        await apiRequest('/api/admin/exam-cards', {
          method: 'POST',
          token,
          body: {
            user_id: Number(cardForm.user_id),
            session_id: cardForm.session_id ? Number(cardForm.session_id) : null,
            nomor_peserta: cardForm.nomor_peserta,
            kelas_program: cardForm.kelas_program,
            ruang_ujian: cardForm.ruang_ujian,
            nomor_meja: cardForm.nomor_meja,
            status_kartu: cardForm.status_kartu,
            catatan: cardForm.catatan,
            foto_siswa: cardForm.foto_siswa.trim(),
          },
        });
        showToast('Kartu ujian siswa lengkap dengan foto berhasil diterbitkan.');
      }
      resetCardForm();
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan kartu ujian siswa.');
    }
  }

  function startEditCard(card: StudentParticipantCard) {
    setEditingCard(card);
    const pkg = (card.paket || card.kelas_program) as StudentPackage;
    setCardForm({
      user_id: String(card.user_id),
      session_id: card.session_id ? String(card.session_id) : '',
      nomor_peserta: card.nomor_peserta,
      kelas_program:
        pkg === 'Paket A' || pkg === 'Paket B' || pkg === 'Paket C' ? pkg : 'Paket C',
      ruang_ujian: card.ruang_ujian || '',
      nomor_meja: card.nomor_meja || '',
      status_kartu: card.status_kartu,
      catatan: card.catatan || '',
      foto_siswa: card.foto_siswa || '',
    });
  }

  async function handleGenerateBatchCards() {
    if (!isAdmin) return;
    setGeneratingBatch(true);
    setBannerError(null);
    try {
      const res = await apiRequest<{ created: number }>('/api/admin/exam-cards/generate-batch', {
        method: 'POST',
        token,
        body: {
          session_id: batchSessionId ? Number(batchSessionId) : null,
          paket: batchPaket === 'ALL' ? '' : batchPaket,
        },
      });
      if (res.created === 0) {
        showToast(
          batchPaket === 'ALL'
            ? 'Seluruh akun siswa sudah memiliki kartu ujian.'
            : `Seluruh siswa ${batchPaket} sudah memiliki kartu ujian.`
        );
      } else {
        showToast(
          `${res.created} kartu ujian siswa otomatis diterbitkan beserta foto & paketnya.`
        );
      }
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal membuat kartu ujian massal.');
    } finally {
      setGeneratingBatch(false);
    }
  }

  // Student Data per Paket CRUD Handlers
  function resetStudentForm() {
    setEditingStudent(null);
    setStudentForm({
      nama: '',
      username: '',
      password: '',
      paket: studentPaketFilter === 'ALL' ? 'Paket C' : studentPaketFilter,
      nisn: '',
      tempat_lahir: '',
      tanggal_lahir: '',
      jenis_kelamin: '',
      foto_siswa: '',
    });
  }

  async function handleSaveStudent(e: React.FormEvent) {
    e.preventDefault();
    setBannerError(null);
    try {
      const payload = {
        nama: studentForm.nama,
        role: 'siswa' as UserRole,
        paket: studentForm.paket,
        nisn: studentForm.nisn,
        tempat_lahir: studentForm.tempat_lahir,
        tanggal_lahir: studentForm.tanggal_lahir,
        jenis_kelamin: studentForm.jenis_kelamin,
        foto_siswa: studentForm.foto_siswa.trim(),
        password: studentForm.password,
      };
      if (editingStudent) {
        await apiRequest(`/api/admin/users/${editingStudent.id}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        showToast(`Data siswa ${studentForm.nama} (${studentForm.paket}) berhasil diperbarui.`);
      } else {
        await apiRequest('/api/admin/users', {
          method: 'POST',
          token,
          body: {
            ...payload,
            username: studentForm.username,
          },
        });
        showToast(`Siswa baru ${studentForm.nama} (${studentForm.paket}) berhasil didaftarkan.`);
      }
      resetStudentForm();
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan data siswa.');
    }
  }

  function startEditStudent(s: StudentPackageRecord) {
    setEditingStudent(s);
    setStudentForm({
      nama: s.nama,
      username: s.username,
      password: '',
      paket: (s.paket || 'Paket C') as StudentPackage,
      nisn: s.nisn || '',
      tempat_lahir: s.tempat_lahir || '',
      tanggal_lahir: s.tanggal_lahir || '',
      jenis_kelamin: (s.jenis_kelamin as '' | 'L' | 'P') || '',
      foto_siswa: s.foto_siswa || '',
    });
  }

  // Question Handlers
  function resetQuestionForm(defaultPaket?: ExamTargetPaket) {
    setEditingQuestion(null);
    setQuestionForm({
      pertanyaan: '',
      gambar_soal: '',
      opsi_a: '',
      opsi_b: '',
      opsi_c: '',
      opsi_d: '',
      kunci_jawaban: 'A',
      bobot_nilai: '20',
      tingkat_kesukaran: 'sedang',
      tingkatan_paket: defaultPaket ?? 'ALL',
      topik: '',
      pembahasan: '',
    });
  }

  async function handleSaveQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedExamId) return;
    setBannerError(null);
    try {
      const payload = {
        ...questionForm,
        gambar_soal: questionForm.gambar_soal.trim() || null,
        bobot_nilai: Number(questionForm.bobot_nilai),
      };
      if (editingQuestion) {
        await apiRequest(`/api/admin/questions/${editingQuestion.id}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        showToast('Butir soal berhasil diperbarui.');
      } else {
        await apiRequest(`/api/admin/exams/${selectedExamId}/questions`, {
          method: 'POST',
          token,
          body: payload,
        });
        showToast('Soal baru berhasil ditambahkan ke bank soal.');
      }
      const activeExamObj = exams.find((ex) => ex.id === selectedExamId);
      resetQuestionForm(activeExamObj?.target_paket || 'ALL');
      await Promise.all([loadQuestions(selectedExamId), loadCoreData()]);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan soal.');
    }
  }

  function startEditQuestion(q: Question) {
    setEditingQuestion(q);
    setQuestionForm({
      pertanyaan: q.pertanyaan,
      gambar_soal: q.gambar_soal || '',
      opsi_a: q.opsi_a,
      opsi_b: q.opsi_b,
      opsi_c: q.opsi_c,
      opsi_d: q.opsi_d,
      kunci_jawaban: q.kunci_jawaban,
      bobot_nilai: String(q.bobot_nilai),
      tingkat_kesukaran: q.tingkat_kesukaran || 'sedang',
      tingkatan_paket: q.tingkatan_paket || 'ALL',
      topik: q.topik || '',
      pembahasan: q.pembahasan || '',
    });
  }

  // Material Handlers
  function resetMaterialForm() {
    setEditingMaterial(null);
    setMaterialForm({
      subject_id: subjects[0] ? String(subjects[0].id) : '',
      exam_id: '',
      judul_materi: '',
      ringkasan: '',
      isi_materi: '',
      gambar_materi: '',
      target_paket: 'ALL',
    });
  }

  async function handleSaveMaterial(e: React.FormEvent) {
    e.preventDefault();
    setBannerError(null);
    try {
      const payload = {
        subject_id: Number(materialForm.subject_id),
        exam_id: materialForm.exam_id ? Number(materialForm.exam_id) : null,
        judul_materi: materialForm.judul_materi,
        ringkasan: materialForm.ringkasan,
        isi_materi: materialForm.isi_materi,
        gambar_materi: materialForm.gambar_materi.trim() || null,
        target_paket: materialForm.target_paket,
      };
      if (editingMaterial) {
        await apiRequest(`/api/admin/materials/${editingMaterial.id}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        showToast('Materi pembelajaran berhasil diperbarui.');
      } else {
        await apiRequest('/api/admin/materials', {
          method: 'POST',
          token,
          body: payload,
        });
        showToast('Materi pembelajaran baru berhasil disimpan.');
      }
      resetMaterialForm();
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan materi.');
    }
  }

  function startEditMaterial(mat: Material) {
    setEditingMaterial(mat);
    setMaterialForm({
      subject_id: String(mat.subject_id),
      exam_id: mat.exam_id ? String(mat.exam_id) : '',
      judul_materi: mat.judul_materi,
      ringkasan: mat.ringkasan || '',
      isi_materi: mat.isi_materi,
      gambar_materi: mat.gambar_materi || '',
      target_paket: (mat.target_paket || 'ALL') as ExamTargetPaket,
    });
  }

  // User Registration & Update Handler (in Pengaturan Admin)
  function resetUserForm() {
    setEditingUser(null);
    setUserForm({ nama: '', username: '', password: '', role: 'siswa', paket: 'Paket C' });
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    setBannerError(null);
    try {
      if (editingUser) {
        await apiRequest(`/api/admin/users/${editingUser.id}`, {
          method: 'PUT',
          token,
          body: {
            nama: userForm.nama,
            role: userForm.role,
            paket: userForm.role === 'siswa' ? userForm.paket : '',
            password: userForm.password,
          },
        });
        showToast('Data akun pengguna berhasil diperbarui.');
      } else {
        await apiRequest('/api/admin/users', {
          method: 'POST',
          token,
          body: {
            ...userForm,
            paket: userForm.role === 'siswa' ? userForm.paket : '',
          },
        });
        showToast('Akun baru berhasil didaftarkan.');
      }
      resetUserForm();
      await loadCoreData();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal menyimpan akun pengguna.');
    }
  }

  function startEditUser(u: User) {
    setEditingUser(u);
    setUserForm({
      nama: u.nama,
      username: u.username,
      password: '',
      role: u.role,
      paket: (u.paket || 'Paket C') as StudentPackage,
    });
  }

  // Export CSV Handler
  async function handleExportCsv() {
    setBannerError(null);
    try {
      const qs =
        filterResultExamId !== 'all' ? `?examId=${encodeURIComponent(filterResultExamId)}` : '';
      const res = await fetch(`/api/admin/results/export${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Gagal mengunduh berkas CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'rekap_nilai_cbt.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Berkas rekap_nilai_cbt.csv berhasil diunduh.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gagal mengekspor CSV.');
    }
  }

  function handleDownloadSql(file: PhpFileEntry) {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.path.split('/').pop() || 'database_cbt.sql';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCopyFile(file: PhpFileEntry) {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedPath(file.path);
      window.setTimeout(() => setCopiedPath(null), 2000);
    } catch {
      setBannerError('Gagal menyalin kode ke papan klip.');
    }
  }

  const filteredResults = results.filter((r) => {
    const matchExam =
      filterResultExamId === 'all' || String(r.exam_id) === filterResultExamId;
    const q = searchResult.trim().toLowerCase();
    const matchSearch =
      !q ||
      r.nama_siswa.toLowerCase().includes(q) ||
      r.username.toLowerCase().includes(q) ||
      r.judul_ujian.toLowerCase().includes(q);
    return matchExam && matchSearch;
  });

  const filteredUsers = usersList.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.nama.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  const filteredStudents = studentsPerPackage.filter((s) => {
    const matchPaket = studentPaketFilter === 'ALL' || s.paket === studentPaketFilter;
    const q = studentSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      s.nama.toLowerCase().includes(q) ||
      s.username.toLowerCase().includes(q) ||
      (s.nisn || '').toLowerCase().includes(q) ||
      (s.nomor_peserta || '').toLowerCase().includes(q);
    return matchPaket && matchSearch;
  });

  const filteredCards = examCards.filter((c) => {
    const cardPkg = (c.paket || c.kelas_program || '') as string;
    const matchPaket = cardPaketFilter === 'ALL' || cardPkg === cardPaketFilter;
    const q = cardSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      c.nama_siswa.toLowerCase().includes(q) ||
      c.username.toLowerCase().includes(q) ||
      c.nomor_peserta.toLowerCase().includes(q) ||
      (c.nisn || '').toLowerCase().includes(q) ||
      (c.nama_sesi || '').toLowerCase().includes(q);
    return matchPaket && matchSearch;
  });

  const canOpenProctorMonitor =
    Boolean(onOpenProctorMonitor) &&
    (isAdmin ||
      (user.role === 'guru' &&
        proctorRoster.some((pr) => pr.guru_user_id === user.id && Boolean(pr.status_aktif))));

  const availableGuruForRoster = usersList.filter(
    (u) => u.role === 'guru' && !proctorRoster.some((pr) => pr.guru_user_id === u.id)
  );

  const studentsWithoutCard = usersList.filter(
    (u) => u.role === 'siswa' && !examCards.some((c) => c.user_id === u.id)
  );

  const activePhpFile =
    phpFiles.find((f) => f.path === selectedPhpPath) || phpFiles[0] || null;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 print:hidden">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            PKBM AL-ABROR PALMERAH
          </span>

          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {(
              [
                ['overview', 'Ringkasan'],
                ['schedules', 'Jadwal Ujian'],
                ['questions', 'Bank Soal'],
                ['results', 'Rekap Nilai'],
                ['settings', 'Pengaturan Admin'],
              ] as Array<[AdminTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  tab === key
                    ? 'border-sky-600 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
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

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 print:hidden">
        <div className="pb-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <span>Dashboard Pengajar</span>
              <span aria-hidden="true">·</span>
              <span>{user.nama}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{user.role}</span>
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold text-slate-900 tracking-tight">
              {tab === 'overview' && 'Ringkasan Sistem Ujian'}
              {tab === 'schedules' && 'Mata Pelajaran & Jadwal Ujian'}
              {tab === 'questions' && 'Bank Soal & Materi Pembelajaran'}
              {tab === 'results' && 'Rekap Nilai Peserta'}
              {tab === 'settings' && 'Pengaturan Admin, Sesi, Pengawas & Kartu Ujian'}
            </h1>
          </div>

          {tab === 'schedules' && (
            <button
              type="button"
              onClick={() => setShowPrintableSchedule(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Jadwal (Siswa / Panitia)</span>
            </button>
          )}

          {tab === 'results' && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Export CSV / Excel</span>
            </button>
          )}

          {tab === 'questions' && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setBankSubTab('questions')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  bankSubTab === 'questions'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Butir Soal ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => setBankSubTab('materials')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  bankSubTab === 'materials'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Materi Belajar ({materials.length})
              </button>
            </div>
          )}

          {tab === 'settings' && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto flex-wrap">
              <button
                type="button"
                onClick={() => setSettingsSubTab('accounts')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  settingsSubTab === 'accounts'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Akun ({usersList.length})
              </button>
              <button
                type="button"
                onClick={() => setSettingsSubTab('students')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  settingsSubTab === 'students'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Data Siswa per Paket ({studentPackageCounts.total})
              </button>
              <button
                type="button"
                onClick={() => setSettingsSubTab('proctor')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  settingsSubTab === 'proctor'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pengawas Ujian ({proctorRoster.length})
              </button>
              <button
                type="button"
                onClick={() => setSettingsSubTab('sessions')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  settingsSubTab === 'sessions'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sesi Ujian ({sessionsList.length})
              </button>
              <button
                type="button"
                onClick={() => setSettingsSubTab('cards')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  settingsSubTab === 'cards'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kartu Ujian Siswa ({examCards.length})
              </button>
              <button
                type="button"
                onClick={() => setSettingsSubTab('bundle')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  settingsSubTab === 'bundle'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Skema SQL & PHP
              </button>
            </div>
          )}
        </div>

        {bannerError && (
          <div
            role="alert"
            className="mt-6 px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{bannerError}</span>
          </div>
        )}

        {bannerSuccess && (
          <div
            role="status"
            className="mt-6 px-4 py-3 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
        )}

        {loading && !stats ? (
          <div className="mt-8 text-sm text-slate-500">Memuat data...</div>
        ) : null}

        {/* TAB 1: OVERVIEW */}
        {tab === 'overview' && stats && (
          <div className="mt-8 space-y-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">Mata Pelajaran</div>
                <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {stats.subjectsCount}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {materials.length} materi pembelajaran
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">Jadwal Ujian</div>
                <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {stats.examsCount}
                </div>
                <div className="mt-1 text-xs text-slate-500 tabular-nums">
                  {stats.questionsCount} total butir soal
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">Peserta Siswa</div>
                <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {stats.studentsCount}
                </div>
                <div className="mt-1 text-xs text-slate-500 tabular-nums">
                  {stats.completedCount} ujian selesai dikerjakan
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">Rata-rata Skor</div>
                <div className="mt-2 text-2xl font-semibold text-sky-700 font-mono tabular-nums">
                  {stats.averageScore}
                </div>
                <div className="mt-1 text-xs text-slate-500">Skala 0 – 100</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">Jadwal Ujian Aktif</h2>
                  <button
                    type="button"
                    onClick={() => setTab('schedules')}
                    className="text-xs font-medium text-sky-700 hover:text-sky-900"
                  >
                    Kelola Jadwal
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Ujian & Paket</th>
                        <th className="px-5 py-3 font-medium">Durasi</th>
                        <th className="px-5 py-3 font-medium">Soal</th>
                        {isAdmin && (
                          <th className="px-5 py-3 font-medium">
                            Token Acak ({formatCountdownMmSs(tokenSecondsLeft)})
                          </th>
                        )}
                        <th className="px-5 py-3 font-medium text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {exams.map((ex) => (
                        <tr key={ex.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3">
                            <div className="font-medium text-slate-900">{ex.judul_ujian}</div>
                            <div className="text-xs text-slate-500">
                              {ex.nama_mapel} ·{' '}
                              <span className="text-sky-700 font-medium">
                                {!ex.target_paket || ex.target_paket === 'ALL'
                                  ? 'Semua Paket'
                                  : ex.target_paket}
                              </span>
                            </div>
                          </td>
                          <td className="px-5 py-3 text-xs font-mono tabular-nums text-slate-700">
                            {ex.durasi_menit} mnt
                          </td>
                          <td className="px-5 py-3 text-xs font-mono tabular-nums text-slate-700">
                            {ex.jumlah_soal ?? 0}
                          </td>
                          {isAdmin && (
                            <td className="px-5 py-3">
                              {ex.wajib_token ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {(ex.paket_tokens && ex.paket_tokens.length > 0
                                    ? ex.paket_tokens
                                    : ex.token_ujian
                                      ? [
                                          {
                                            paket: (ex.target_paket === 'Paket A' ||
                                            ex.target_paket === 'Paket B' ||
                                            ex.target_paket === 'Paket C'
                                              ? ex.target_paket
                                              : 'Paket A') as StudentPackage,
                                            subject_id: ex.subject_id,
                                            token_ujian: ex.token_ujian,
                                            updated_at: ex.token_updated_at || '',
                                            expires_at: '',
                                            remaining_seconds: tokenSecondsLeft,
                                          },
                                        ]
                                      : []
                                  ).map((pt) => (
                                    <button
                                      key={`${ex.id}-${pt.paket}`}
                                      type="button"
                                      onClick={() => handleCopyExamToken(pt.token_ujian)}
                                      title={`Salin token ${pt.paket} (${ex.nama_mapel})`}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded"
                                    >
                                      <span className="text-amber-700 font-semibold">
                                        {pt.paket.replace('Paket ', '')}:
                                      </span>
                                      <span>{pt.token_ujian}</span>
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRotateTokens(
                                        ex.target_paket === 'Paket A' ||
                                          ex.target_paket === 'Paket B' ||
                                          ex.target_paket === 'Paket C'
                                          ? ex.target_paket
                                          : 'ALL',
                                        ex.subject_id
                                      )
                                    }
                                    title="Acak Ulang Token Mapel Ini"
                                    className="p-1 text-slate-400 hover:text-sky-700 rounded"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400">Tanpa Token</span>
                              )}
                            </td>
                          )}
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedExamId(ex.id);
                                setBankSubTab('questions');
                                setTab('questions');
                              }}
                              className="text-xs font-medium text-sky-700 hover:text-sky-900"
                            >
                              Buka Bank Soal
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h2 className="text-sm font-semibold text-slate-900">Aksi Cepat Pengajar</h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Kelola pendaftaran siswa pada Pengaturan Admin, atau susun soal bergambar dan materi pembelajaran pada Bank Soal.
                </p>
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('settings');
                      setSettingsSubTab('students');
                    }}
                    className="w-full text-left px-4 py-3 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Data Siswa Paket A, B &amp; C
                      </div>
                      <div className="text-xs text-slate-500">
                        Kelola pas foto &amp; biodata siswa per paket
                      </div>
                    </div>
                    <Users className="w-4 h-4 text-sky-600 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('settings');
                      setSettingsSubTab('accounts');
                    }}
                    className="w-full text-left px-4 py-3 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">Daftarkan Siswa / Akun Baru</div>
                      <div className="text-xs text-slate-500">Buka Pengaturan Akun</div>
                    </div>
                    <UserPlus className="w-4 h-4 text-sky-600 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('questions');
                      setBankSubTab('questions');
                    }}
                    className="w-full text-left px-4 py-3 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">Buat Soal & Soal Bergambar</div>
                      <div className="text-xs text-slate-500">Buka Bank Soal</div>
                    </div>
                    <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('questions');
                      setBankSubTab('materials');
                    }}
                    className="w-full text-left px-4 py-3 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">Tambah Materi Pembelajaran</div>
                      <div className="text-xs text-slate-500">Susun bahan ajar siswa</div>
                    </div>
                    <BookOpen className="w-4 h-4 text-sky-600 shrink-0" />
                  </button>
                  {canOpenProctorMonitor && onOpenProctorMonitor && (
                    <button
                      type="button"
                      onClick={onOpenProctorMonitor}
                      className="w-full text-left px-4 py-3 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors flex items-center justify-between"
                    >
                      <div>
                        <div className="text-xs font-semibold text-slate-900">Pantau Ruang Pengawas</div>
                        <div className="text-xs text-slate-500">Awasi sesi ujian aktif</div>
                      </div>
                      <Eye className="w-4 h-4 text-sky-600 shrink-0" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTab('settings');
                      setSettingsSubTab('cards');
                    }}
                    className="w-full text-left px-4 py-3 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">Kelola Kartu Ujian & Sesi</div>
                      <div className="text-xs text-slate-500">Atur sesi & cetak kartu siswa</div>
                    </div>
                    <IdCard className="w-4 h-4 text-sky-600 shrink-0" />
                  </button>
                </div>
              </div>
            </div>

            {/* 5-Minute Rotating Token Matrix (Overview for Admin) */}
            {isAdmin && adminTokensData && (
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-amber-600" />
                      <span>Token Acak Per Paket &amp; Mata Pelajaran (Rotasi 5 Menit)</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Setiap kombinasi Paket (A, B, C) dan Mata Pelajaran memiliki token acak berbeda yang berubah otomatis setiap 5 menit.
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold text-sky-800 bg-sky-50 border border-sky-200 rounded-lg tabular-nums">
                      <Timer className="w-3.5 h-3.5 text-sky-600" />
                      <span>Berubah dalam {formatCountdownMmSs(tokenSecondsLeft)}</span>
                    </span>
                    <button
                      type="button"
                      disabled={rotatingTokens}
                      onClick={() => handleRotateTokens('ALL')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${rotatingTokens ? 'animate-spin' : ''}`} />
                      <span>Acak Semua Token</span>
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Mata Pelajaran</th>
                        <th className="px-5 py-3 font-medium">Paket A</th>
                        <th className="px-5 py-3 font-medium">Paket B</th>
                        <th className="px-5 py-3 font-medium">Paket C</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {adminTokensData.subjects.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-5 py-6 text-center text-xs text-slate-500">
                            Belum ada mata pelajaran terdaftar.
                          </td>
                        </tr>
                      ) : (
                        adminTokensData.subjects.map((row) => (
                          <tr key={row.subject_id} className="hover:bg-slate-50/60">
                            <td className="px-5 py-3 font-medium text-slate-900">
                              {row.nama_mapel}
                            </td>
                            {(['Paket A', 'Paket B', 'Paket C'] as StudentPackage[]).map((pkt) => {
                              const tok = row.tokens[pkt];
                              return (
                                <td key={pkt} className="px-5 py-3">
                                  {tok ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <span className="px-2.5 py-1 text-xs font-mono font-bold tracking-widest bg-amber-50 text-amber-900 border border-amber-300 rounded-md">
                                        {tok.token_ujian}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyExamToken(tok.token_ujian)}
                                        title={`Salin token ${pkt} - ${row.nama_mapel}`}
                                        className="p-1 text-slate-400 hover:text-slate-800 border border-slate-200 rounded bg-white"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={rotatingTokens}
                                        onClick={() => handleRotateTokens(pkt, row.subject_id)}
                                        title={`Acak ulang token ${pkt} - ${row.nama_mapel}`}
                                        className="p-1 text-slate-400 hover:text-sky-700 border border-slate-200 rounded bg-white"
                                      >
                                        <RefreshCw className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-400">-</span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 2: SUBJECTS & EXAMS */}
        {tab === 'schedules' && (
          <div className="mt-8 space-y-6">
            {isAdmin && adminTokensData && (
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-amber-600" />
                      <span>Token Acak Aktif Per Paket &amp; Mata Pelajaran (Berubah Setiap 5 Menit)</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Bagikan token sesuai paket dan mata pelajaran kepada siswa saat ujian berlangsung.
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold text-sky-800 bg-sky-50 border border-sky-200 rounded-lg tabular-nums">
                      <Timer className="w-3.5 h-3.5 text-sky-600" />
                      <span>Rotasi otomatis: {formatCountdownMmSs(tokenSecondsLeft)}</span>
                    </span>
                    <button
                      type="button"
                      disabled={rotatingTokens}
                      onClick={() => handleRotateTokens('ALL')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${rotatingTokens ? 'animate-spin' : ''}`} />
                      <span>Acak Semua Token</span>
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Mata Pelajaran</th>
                        <th className="px-5 py-2.5 font-medium">Paket A</th>
                        <th className="px-5 py-2.5 font-medium">Paket B</th>
                        <th className="px-5 py-2.5 font-medium">Paket C</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {adminTokensData.subjects.map((row) => (
                        <tr key={row.subject_id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-2.5 font-medium text-slate-900 text-xs">
                            {row.nama_mapel}
                          </td>
                          {(['Paket A', 'Paket B', 'Paket C'] as StudentPackage[]).map((pkt) => {
                            const tok = row.tokens[pkt];
                            return (
                              <td key={pkt} className="px-5 py-2.5">
                                {tok ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <span className="px-2 py-0.5 text-xs font-mono font-bold tracking-widest bg-amber-50 text-amber-900 border border-amber-300 rounded">
                                      {tok.token_ujian}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyExamToken(tok.token_ujian)}
                                      title={`Salin token ${pkt}`}
                                      className="p-1 text-slate-400 hover:text-slate-800 border border-slate-200 rounded bg-white"
                                    >
                                      <Copy className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={rotatingTokens}
                                      onClick={() => handleRotateTokens(pkt, row.subject_id)}
                                      title={`Acak token ${pkt} - ${row.nama_mapel}`}
                                      className="p-1 text-slate-400 hover:text-sky-700 border border-slate-200 rounded bg-white"
                                    >
                                      <RefreshCw className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-400">-</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Mata Pelajaran yang Diuji
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tambah, ubah, atau hapus daftar mata pelajaran ujian.
                  </p>
                </div>
                <span className="px-2.5 py-1 text-xs font-mono font-medium bg-slate-100 text-slate-700 rounded-md tabular-nums">
                  {subjects.length} mapel
                </span>
              </div>

              <form onSubmit={handleSaveSubject} className="mt-4 space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  {editingSubject ? `Ubah Nama: ${editingSubject.nama_mapel}` : 'Tambah Mata Pelajaran Baru'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={subjectName}
                    onChange={(e) => setSubjectName(e.target.value)}
                    placeholder="Contoh: Pendidikan Pancasila"
                    className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg whitespace-nowrap shrink-0"
                  >
                    {editingSubject ? 'Simpan' : 'Tambah'}
                  </button>
                  {editingSubject && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSubject(null);
                        setSubjectName('');
                      }}
                      className="px-3 py-2 text-xs font-medium text-slate-600 border border-slate-300 rounded-lg"
                    >
                      Batal
                    </button>
                  )}
                </div>
              </form>

              {subjects.length > 0 && (
                <div className="mt-4 relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={subjectSearch}
                    onChange={(e) => setSubjectSearch(e.target.value)}
                    placeholder="Cari mata pelajaran..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                </div>
              )}

              <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
                {subjects.filter((subj) =>
                  subj.nama_mapel.toLowerCase().includes(subjectSearch.trim().toLowerCase())
                ).length === 0 ? (
                  <li className="py-6 text-center text-xs text-slate-500">
                    {subjects.length === 0
                      ? 'Belum ada mata pelajaran. Tambahkan mata pelajaran pertama di atas.'
                      : 'Mata pelajaran yang dicari tidak ditemukan.'}
                  </li>
                ) : (
                  subjects
                    .filter((subj) =>
                      subj.nama_mapel.toLowerCase().includes(subjectSearch.trim().toLowerCase())
                    )
                    .map((subj) => (
                      <li key={subj.id} className="py-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 truncate">
                            {subj.nama_mapel}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {subj.jumlah_ujian ?? 0} ujian · {subj.jumlah_soal ?? 0} soal ·{' '}
                            {subj.jumlah_materi ?? 0} materi
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSubject(subj);
                              setSubjectName(subj.nama_mapel);
                            }}
                            title={`Edit ${subj.nama_mapel}`}
                            aria-label={`Ubah ${subj.nama_mapel}`}
                            className="p-1.5 text-slate-500 hover:text-sky-600 rounded"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                title: 'Hapus Mata Pelajaran?',
                                message: `Menghapus "${subj.nama_mapel}" akan ikut menghapus seluruh jadwal ujian, materi, dan soal di dalamnya.`,
                                onConfirm: async () => {
                                  await apiRequest(`/api/admin/subjects/${subj.id}`, {
                                    method: 'DELETE',
                                    token,
                                  });
                                  if (editingSubject?.id === subj.id) {
                                    setEditingSubject(null);
                                    setSubjectName('');
                                  }
                                  showToast('Mata pelajaran dihapus.');
                                  await loadCoreData();
                                },
                              })
                            }
                            title={`Hapus ${subj.nama_mapel}`}
                            aria-label={`Hapus ${subj.nama_mapel}`}
                            className="p-1.5 text-slate-500 hover:text-red-600 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </li>
                    ))
                )}
              </ul>
            </section>

            <section className="lg:col-span-8 space-y-6">
              {isAdmin ? (
                <div className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        {editingExam ? 'Edit Jadwal Ujian' : 'Buat Jadwal Ujian Baru'}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Dikelola khusus oleh Admin dengan deteksi bentrok & jeda minimal{' '}
                        <span className="font-mono font-medium text-slate-700">
                          {proctorSettings.jeda_antar_ujian_menit} menit
                        </span>
                        .
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={checkingSlot}
                      onClick={() => checkScheduleSlot(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {checkingSlot ? 'Mencari...' : 'Cari Slot Bebas Bentrok Otomatis'}
                      </span>
                    </button>
                  </div>

                  <form onSubmit={handleSaveExam} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mata Pelajaran
                      </label>
                      <select
                        required
                        value={examForm.subject_id}
                        onChange={(e) => setExamForm({ ...examForm, subject_id: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                      >
                        <option value="">Pilih Mata Pelajaran</option>
                        {subjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.nama_mapel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Durasi Pengerjaan (Menit)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={360}
                        required
                        value={examForm.durasi_menit}
                        onChange={(e) => setExamForm({ ...examForm, durasi_menit: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Pilihan Nama Ujian
                      </label>
                      <select
                        required={!customExamTitleMode}
                        value={customExamTitleMode ? '__CUSTOM__' : examForm.judul_ujian}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setCustomExamTitleMode(true);
                            setExamForm({ ...examForm, judul_ujian: '' });
                          } else {
                            setCustomExamTitleMode(false);
                            setExamForm({ ...examForm, judul_ujian: val });
                          }
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                      >
                        {EXAM_TITLE_OPTIONS.map((titleOpt) => (
                          <option key={titleOpt} value={titleOpt}>
                            {titleOpt}
                          </option>
                        ))}
                        <option value="__CUSTOM__">Nama Ujian Lainnya (Tulis Manual)</option>
                      </select>
                      {customExamTitleMode && (
                        <input
                          type="text"
                          required
                          value={examForm.judul_ujian}
                          onChange={(e) =>
                            setExamForm({ ...examForm, judul_ujian: e.target.value })
                          }
                          placeholder="Tuliskan nama ujian..."
                          className="mt-2 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Sesi Ujian (Opsional)
                      </label>
                      <select
                        value={examForm.session_id}
                        onChange={(e) => setExamForm({ ...examForm, session_id: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                      >
                        <option value="">Semua Sesi / Umum</option>
                        {sessionsList.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.kode_sesi} — {s.nama_sesi} ({s.jam_mulai}–{s.jam_selesai})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Target Paket Peserta
                      </label>
                      <select
                        value={examForm.target_paket}
                        onChange={(e) =>
                          setExamForm({
                            ...examForm,
                            target_paket: e.target.value as ExamTargetPaket,
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                      >
                        <option value="ALL">Semua Paket (Paket A, B, dan C)</option>
                        <option value="Paket A">Khusus Paket A (Setara SD)</option>
                        <option value="Paket B">Khusus Paket B (Setara SMP)</option>
                        <option value="Paket C">Khusus Paket C (Setara SMA)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Waktu Mulai Jadwal
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={examForm.waktu_mulai}
                        onChange={(e) => setExamForm({ ...examForm, waktu_mulai: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Waktu Selesai Jadwal
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={examForm.waktu_selesai}
                        onChange={(e) => setExamForm({ ...examForm, waktu_selesai: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    {slotCheck && (
                      <div
                        className={`sm:col-span-2 px-4 py-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-3 ${
                          slotCheck.conflict
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {slotCheck.conflict ? (
                            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          ) : (
                            <CalendarCheck2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                          )}
                          <div>
                            {slotCheck.conflict ? (
                              <>
                                <div className="font-semibold">
                                  Bentrok terdeteksi dengan "{slotCheck.conflict.judul_ujian}"
                                </div>
                                <div className="text-amber-800 mt-0.5 tabular-nums">
                                  Jadwal bertabrakan ({formatDateTimeId(slotCheck.conflict.waktu_mulai)} s.d.{' '}
                                  {formatDateTimeId(slotCheck.conflict.waktu_selesai)}). Rekomendasi slot kosong:{' '}
                                  <strong>{formatDateTimeId(slotCheck.suggested.waktu_mulai)}</strong>
                                </div>
                              </>
                            ) : (
                              <span>
                                Jadwal bebas bentrok (jeda antar ujian {slotCheck.bufferMinutes} menit terpenuhi).
                              </span>
                            )}
                          </div>
                        </div>

                        {slotCheck.conflict && (
                          <button
                            type="button"
                            onClick={() => {
                              setExamForm((prev) => ({
                                ...prev,
                                waktu_mulai: toLocalDatetimeInput(slotCheck.suggested.waktu_mulai),
                                waktu_selesai: toLocalDatetimeInput(slotCheck.suggested.waktu_selesai),
                              }));
                              showToast('Slot jadwal bebas bentrok diterapkan.');
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md whitespace-nowrap"
                          >
                            Terapkan Slot Bebas Bentrok
                          </button>
                        )}
                      </div>
                    )}

                    <div className="sm:col-span-2 space-y-2 pt-1">
                      <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={examForm.wajib_token}
                          onChange={(e) =>
                            setExamForm({ ...examForm, wajib_token: e.target.checked })
                          }
                          className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                        />
                        <span>Wajibkan token acak dari Admin agar siswa dapat mulai mengerjakan soal</span>
                      </label>

                      <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={examForm.status_acak_soal}
                          onChange={(e) =>
                            setExamForm({ ...examForm, status_acak_soal: e.target.checked })
                          }
                          className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                        />
                        <span>Acak urutan soal untuk setiap siswa</span>
                      </label>

                      <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={examForm.auto_resolve_conflict}
                          onChange={(e) =>
                            setExamForm({ ...examForm, auto_resolve_conflict: e.target.checked })
                          }
                          className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                        />
                        <span>Otomatis geser ke slot bebas bentrok saat disimpan jika terjadi tabrakan jadwal</span>
                      </label>
                    </div>

                    <div className="sm:col-span-2 flex items-center justify-end gap-2 pt-2">
                      {editingExam && (
                        <button
                          type="button"
                          onClick={resetExamForm}
                          className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                        >
                          Batal
                        </button>
                      )}
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{editingExam ? 'Simpan Perubahan' : 'Buat Jadwal Ujian'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Pengelolaan Jadwal Ujian Terpusat oleh Admin
                      </h2>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                        Untuk menjaga sistem jadwal anti-bentrok otomatis, penugasan pengawas, dan token acak ujian, pembuatan serta perubahan jadwal ujian hanya dapat dilakukan melalui akun <strong>Admin</strong>. Anda tetap dapat mengelola bank soal dan materi pada jadwal ujian di bawah ini.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">Daftar Jadwal Ujian</h3>
                  <span className="text-xs text-slate-500 tabular-nums">{exams.length} ujian</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Judul, Paket & Materi</th>
                        <th className="px-5 py-3 font-medium">Durasi & Soal</th>
                        <th className="px-5 py-3 font-medium">Jadwal</th>
                        {isAdmin && <th className="px-5 py-3 font-medium">Token Acak Admin</th>}
                        <th className="px-5 py-3 font-medium text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {exams.map((ex) => (
                        <tr key={ex.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-slate-900">{ex.judul_ujian}</div>
                            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span>{ex.nama_mapel}</span>
                              <span>·</span>
                              <span className="font-medium text-sky-700">
                                {!ex.target_paket || ex.target_paket === 'ALL'
                                  ? 'Semua Paket'
                                  : ex.target_paket}
                              </span>
                              <span>·</span>
                              <span>{ex.status_acak_soal ? 'Acak Soal' : 'Urut Tetap'}</span>
                              {ex.nama_sesi && (
                                <span className="text-sky-700 font-medium">
                                  · {ex.nama_sesi} ({ex.sesi_jam_mulai}–{ex.sesi_jam_selesai})
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              Materi tertaut: <strong className="text-slate-700">{ex.jumlah_materi ?? 0}</strong>
                              <span className="mx-1.5">·</span>
                              Pengawas:{' '}
                              <span className={ex.daftar_pengawas ? 'text-slate-700 font-medium' : 'text-slate-400'}>
                                {ex.daftar_pengawas || 'Belum ditugaskan'}
                              </span>
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            <div>{ex.durasi_menit} mnt</div>
                            <div className="text-slate-500">{ex.jumlah_soal ?? 0} soal</div>
                          </td>
                          <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums">
                            <div>{formatDateTimeId(ex.waktu_mulai)}</div>
                            <div>s.d. {formatDateTimeId(ex.waktu_selesai)}</div>
                          </td>
                          {isAdmin && (
                            <td className="px-5 py-3.5">
                              {ex.wajib_token ? (
                                <div className="space-y-1.5">
                                  {(ex.paket_tokens && ex.paket_tokens.length > 0
                                    ? ex.paket_tokens
                                    : ex.token_ujian
                                      ? [
                                          {
                                            paket: (ex.target_paket === 'Paket A' ||
                                            ex.target_paket === 'Paket B' ||
                                            ex.target_paket === 'Paket C'
                                              ? ex.target_paket
                                              : 'Paket A') as StudentPackage,
                                            subject_id: ex.subject_id,
                                            token_ujian: ex.token_ujian,
                                            updated_at: ex.token_updated_at || '',
                                            expires_at: '',
                                            remaining_seconds: tokenSecondsLeft,
                                          },
                                        ]
                                      : []
                                  ).map((pt) => (
                                    <div key={`${ex.id}-${pt.paket}`} className="flex items-center gap-1.5">
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono font-bold tracking-wider bg-amber-50 text-amber-900 border border-amber-300 rounded-md">
                                        <span className="text-[10px] font-sans font-semibold text-amber-700">
                                          {pt.paket}:
                                        </span>
                                        <span>{pt.token_ujian}</span>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyExamToken(pt.token_ujian)}
                                        title={`Salin token ${pt.paket}`}
                                        className="p-1 text-slate-500 hover:text-slate-900 border border-slate-200 rounded bg-white"
                                      >
                                        <Copy className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={rotatingTokens}
                                        onClick={() => handleRotateTokens(pt.paket, ex.subject_id)}
                                        title={`Acak token baru ${pt.paket}`}
                                        className="p-1 text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded"
                                      >
                                        <RefreshCw className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ))}
                                  <div className="text-[11px] text-slate-400 tabular-nums flex items-center gap-1">
                                    <Timer className="w-3 h-3 text-slate-400" />
                                    <span>Berubah dalam {formatCountdownMmSs(tokenSecondsLeft)}</span>
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <span className="text-xs text-slate-400">Token nonaktif</span>
                                  <div>
                                    <button
                                      type="button"
                                      onClick={() => handleRegenerateExamToken(ex)}
                                      className="text-[11px] font-medium text-sky-700 hover:text-sky-900"
                                    >
                                      Aktifkan &amp; Acak Token
                                    </button>
                                  </div>
                                </div>
                              )}
                            </td>
                          )}
                          <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedExamId(ex.id);
                                setBankSubTab('questions');
                                setTab('questions');
                              }}
                              className="text-xs font-medium text-sky-700 hover:text-sky-900"
                            >
                              Kelola Soal
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEditExam(ex)}
                                  className="text-xs font-medium text-slate-600 hover:text-slate-900"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmAction({
                                      title: 'Hapus Jadwal Ujian?',
                                      message: `Ujian "${ex.judul_ujian}" beserta seluruh soal dan nilai pesertanya akan dihapus permanen.`,
                                      onConfirm: async () => {
                                        await apiRequest(`/api/admin/exams/${ex.id}`, {
                                          method: 'DELETE',
                                          token,
                                        });
                                        showToast('Jadwal ujian dihapus.');
                                        await loadCoreData();
                                      },
                                    })
                                  }
                                  className="text-xs font-medium text-red-600 hover:text-red-800"
                                >
                                  Hapus
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
            </div>
          </div>
        )}

        {/* TAB 3: BANK SOAL & MATERI */}
        {tab === 'questions' && (
          <div className="mt-8 space-y-6">
            {bankSubTab === 'questions' ? (
              <>
                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                  <div className="flex flex-col sm:flex-row sm:items-end gap-4 flex-1">
                    <div className="flex-1 max-w-md">
                      <label
                        htmlFor="select-exam"
                        className="block text-xs font-medium text-slate-500 mb-1"
                      >
                        Pilih Jadwal Ujian
                      </label>
                      <select
                        id="select-exam"
                        value={selectedExamId ?? ''}
                        onChange={(e) => {
                          const nextId = Number(e.target.value);
                          const nextExam = exams.find((ex) => ex.id === nextId);
                          setSelectedExamId(nextId);
                          resetQuestionForm(nextExam?.target_paket || 'ALL');
                        }}
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                      >
                        {exams.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {ex.judul_ujian} ({ex.nama_mapel} · {formatPaketLabel(ex.target_paket)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="w-full sm:w-56">
                      <label
                        htmlFor="filter-question-paket"
                        className="block text-xs font-medium text-slate-500 mb-1"
                      >
                        Filter Tingkatan Paket Soal
                      </label>
                      <select
                        id="filter-question-paket"
                        value={questionPaketFilter}
                        onChange={(e) =>
                          setQuestionPaketFilter(e.target.value as 'SEMUA' | ExamTargetPaket)
                        }
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                      >
                        <option value="SEMUA">Tampilkan Semua Soal</option>
                        <option value="ALL">Soal Semua Paket (A/B/C)</option>
                        <option value="Paket A">Khusus Paket A</option>
                        <option value="Paket B">Khusus Paket B</option>
                        <option value="Paket C">Khusus Paket C</option>
                      </select>
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    Ditampilkan:{' '}
                    <strong className="text-slate-900">
                      {
                        questions.filter(
                          (q) =>
                            questionPaketFilter === 'SEMUA' ||
                            (q.tingkatan_paket || 'ALL') === questionPaketFilter
                        ).length
                      }
                    </strong>{' '}
                    dari <strong className="text-slate-900">{questions.length}</strong> soal
                    <span className="mx-2 text-slate-300">·</span>
                    Total Bobot:{' '}
                    <strong className="text-slate-900">
                      {questions.reduce((acc, q) => acc + Number(q.bobot_nilai), 0)}
                    </strong>
                  </div>
                </div>

                {selectedExamId ? (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Complete Question Form with Tingkatan Paket, Image, Difficulty, Topic & Pembahasan */}
                    <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                      <h2 className="text-base font-semibold text-slate-900">
                        {editingQuestion ? 'Edit Butir Soal' : 'Buat Soal Pilihan Ganda'}
                      </h2>
                      <form onSubmit={handleSaveQuestion} className="mt-4 space-y-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Tingkatan Siswa (Paket)
                          </label>
                          <select
                            value={questionForm.tingkatan_paket}
                            onChange={(e) =>
                              setQuestionForm({
                                ...questionForm,
                                tingkatan_paket: e.target.value as ExamTargetPaket,
                              })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                          >
                            <option value="ALL">Semua Paket (Paket A, B, &amp; C)</option>
                            <option value="Paket A">Paket A (Setara SD)</option>
                            <option value="Paket B">Paket B (Setara SMP)</option>
                            <option value="Paket C">Paket C (Setara SMA)</option>
                          </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Topik / Materi Pokok
                            </label>
                            <input
                              type="text"
                              value={questionForm.topik}
                              onChange={(e) =>
                                setQuestionForm({ ...questionForm, topik: e.target.value })
                              }
                              placeholder="Misal: Teorema Pythagoras"
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Tingkat Kesukaran
                            </label>
                            <select
                              value={questionForm.tingkat_kesukaran}
                              onChange={(e) =>
                                setQuestionForm({
                                  ...questionForm,
                                  tingkat_kesukaran: e.target.value as DifficultyLevel,
                                })
                              }
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                            >
                              <option value="mudah">Mudah</option>
                              <option value="sedang">Sedang</option>
                              <option value="sulit">Sulit</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Teks Pertanyaan
                          </label>
                          <textarea
                            required
                            rows={3}
                            value={questionForm.pertanyaan}
                            onChange={(e) =>
                              setQuestionForm({ ...questionForm, pertanyaan: e.target.value })
                            }
                            placeholder="Tuliskan teks pertanyaan secara jelas..."
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>

                        {/* Question Image Attachment */}
                        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-700">
                              Gambar Soal (Opsional)
                            </span>
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer">
                              <Upload className="w-3.5 h-3.5" />
                              <span>
                                {uploadingQuestionImg ? 'Mengunggah...' : 'Unggah Gambar'}
                              </span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                className="hidden"
                                disabled={uploadingQuestionImg}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleImageFileUpload(f, 'question');
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>

                          <input
                            type="text"
                            value={questionForm.gambar_soal}
                            onChange={(e) =>
                              setQuestionForm({ ...questionForm, gambar_soal: e.target.value })
                            }
                            placeholder="Atau tempel URL gambar (https://...)"
                            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />

                          {questionForm.gambar_soal && (
                            <div className="relative bg-white border border-slate-200 rounded-lg p-2">
                              <img
                                src={questionForm.gambar_soal}
                                alt="Pratinjau gambar soal"
                                referrerPolicy="no-referrer"
                                className="max-h-40 mx-auto rounded object-contain"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setQuestionForm({ ...questionForm, gambar_soal: '' })
                                }
                                aria-label="Hapus gambar soal"
                                className="absolute top-2 right-2 p-1 bg-white border border-slate-300 rounded-full text-slate-600 hover:text-red-600"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {(['a', 'b', 'c', 'd'] as const).map((letter) => {
                          const field = `opsi_${letter}` as
                            | 'opsi_a'
                            | 'opsi_b'
                            | 'opsi_c'
                            | 'opsi_d';
                          return (
                            <div key={letter}>
                              <label className="block text-xs font-medium text-slate-700 mb-1">
                                Pilihan {letter.toUpperCase()}
                              </label>
                              <input
                                type="text"
                                required
                                value={questionForm[field]}
                                onChange={(e) =>
                                  setQuestionForm({ ...questionForm, [field]: e.target.value })
                                }
                                placeholder={`Isi opsi ${letter.toUpperCase()}`}
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                              />
                            </div>
                          );
                        })}

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Kunci Jawaban
                            </label>
                            <select
                              value={questionForm.kunci_jawaban}
                              onChange={(e) =>
                                setQuestionForm({
                                  ...questionForm,
                                  kunci_jawaban: e.target.value as 'A' | 'B' | 'C' | 'D',
                                })
                              }
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                            >
                              <option value="A">Opsi A</option>
                              <option value="B">Opsi B</option>
                              <option value="C">Opsi C</option>
                              <option value="D">Opsi D</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Bobot Nilai
                            </label>
                            <input
                              type="number"
                              min={1}
                              step="0.5"
                              required
                              value={questionForm.bobot_nilai}
                              onChange={(e) =>
                                setQuestionForm({ ...questionForm, bobot_nilai: e.target.value })
                              }
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-600"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Pembahasan / Catatan Guru (Opsional)
                          </label>
                          <textarea
                            rows={2}
                            value={questionForm.pembahasan}
                            onChange={(e) =>
                              setQuestionForm({ ...questionForm, pembahasan: e.target.value })
                            }
                            placeholder="Penjelasan langkah penyelesaian soal..."
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>

                        <div className="pt-2 flex items-center justify-end gap-2">
                          {editingQuestion && (
                            <button
                              type="button"
                              onClick={() => {
                                const activeExamObj = exams.find((ex) => ex.id === selectedExamId);
                                resetQuestionForm(activeExamObj?.target_paket || 'ALL');
                              }}
                              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                            >
                              Batal
                            </button>
                          )}
                          <button
                            type="submit"
                            className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
                          >
                            {editingQuestion ? 'Perbarui Soal' : 'Simpan Soal'}
                          </button>
                        </div>
                      </form>
                    </section>

                    {/* Questions List */}
                    <section className="lg:col-span-7 space-y-4">
                      {questions.filter(
                        (q) =>
                          questionPaketFilter === 'SEMUA' ||
                          (q.tingkatan_paket || 'ALL') === questionPaketFilter
                      ).length === 0 ? (
                        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                          {questions.length === 0
                            ? 'Belum ada butir soal untuk ujian ini. Silakan tambahkan soal melalui formulir di samping.'
                            : 'Tidak ada butir soal untuk filter tingkatan paket yang dipilih.'}
                        </div>
                      ) : (
                        questions
                          .filter(
                            (q) =>
                              questionPaketFilter === 'SEMUA' ||
                              (q.tingkatan_paket || 'ALL') === questionPaketFilter
                          )
                          .map((q, idx) => (
                          <article
                            key={q.id}
                            className="bg-white border border-slate-200 rounded-xl p-6"
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="text-xs font-medium text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-1">
                                <span>Soal #{idx + 1}</span>
                                <span>·</span>
                                <span className="px-2 py-0.5 text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 rounded">
                                  {formatPaketLabel(q.tingkatan_paket)}
                                </span>
                                {q.topik ? <span>· {q.topik}</span> : null}
                                <span>·</span>
                                <span className="capitalize">{q.tingkat_kesukaran || 'sedang'}</span>
                                <span>·</span>
                                <span>
                                  Kunci: <strong className="text-emerald-700">{q.kunci_jawaban}</strong>
                                </span>
                                <span>·</span>
                                <span>Bobot {q.bobot_nilai}</span>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditQuestion(q)}
                                  className="text-xs font-medium text-sky-700 hover:text-sky-900"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmAction({
                                      title: 'Hapus Butir Soal?',
                                      message: `Soal nomor ${idx + 1} akan dihapus dari bank soal ujian ini.`,
                                      onConfirm: async () => {
                                        await apiRequest(`/api/admin/questions/${q.id}`, {
                                          method: 'DELETE',
                                          token,
                                        });
                                        showToast('Soal dihapus.');
                                        await Promise.all([
                                          loadQuestions(selectedExamId),
                                          loadCoreData(),
                                        ]);
                                      },
                                    })
                                  }
                                  className="text-xs font-medium text-red-600 hover:text-red-800"
                                >
                                  Hapus
                                </button>
                              </div>
                            </div>

                            <p className="mt-2.5 text-sm font-medium text-slate-900 whitespace-pre-line">
                              {q.pertanyaan}
                            </p>

                            {q.gambar_soal && (
                              <div className="mt-3 border border-slate-200 rounded-lg bg-slate-50 p-2 inline-block">
                                <img
                                  src={q.gambar_soal}
                                  alt={`Gambar soal nomor ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-48 rounded object-contain"
                                />
                              </div>
                            )}

                            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              {(
                                [
                                  ['A', q.opsi_a],
                                  ['B', q.opsi_b],
                                  ['C', q.opsi_c],
                                  ['D', q.opsi_d],
                                ] as Array<['A' | 'B' | 'C' | 'D', string]>
                              ).map(([key, text]) => {
                                const isKey = q.kunci_jawaban === key;
                                return (
                                  <div
                                    key={key}
                                    className={`px-3 py-2 rounded-lg border flex items-center gap-2 ${
                                      isKey
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-medium'
                                        : 'bg-slate-50 border-slate-200 text-slate-700'
                                    }`}
                                  >
                                    <span className="font-mono font-semibold">{key}.</span>
                                    <span className="flex-1">{text}</span>
                                    {isKey && (
                                      <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {q.pembahasan && (
                              <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-600">
                                <strong className="text-slate-800">Pembahasan:</strong>{' '}
                                {q.pembahasan}
                              </div>
                            )}
                          </article>
                        ))
                      )}
                    </section>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                    Buat jadwal ujian terlebih dahulu pada menu Jadwal Ujian.
                  </div>
                )}
              </>
            ) : (
              /* SUB-TAB: MATERI PEMBELAJARAN */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                  <h2 className="text-base font-semibold text-slate-900">
                    {editingMaterial ? 'Edit Materi Pembelajaran' : 'Tambah Materi Pembelajaran'}
                  </h2>
                  <form onSubmit={handleSaveMaterial} className="mt-4 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Mata Pelajaran
                        </label>
                        <select
                          required
                          value={materialForm.subject_id}
                          onChange={(e) =>
                            setMaterialForm({ ...materialForm, subject_id: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                        >
                          <option value="">Pilih Mapel</option>
                          {subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.nama_mapel}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Target Paket Peserta
                        </label>
                        <select
                          value={materialForm.target_paket}
                          onChange={(e) =>
                            setMaterialForm({
                              ...materialForm,
                              target_paket: e.target.value as ExamTargetPaket,
                            })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                        >
                          <option value="ALL">Semua Paket (A, B, C)</option>
                          <option value="Paket A">Khusus Paket A</option>
                          <option value="Paket B">Khusus Paket B</option>
                          <option value="Paket C">Khusus Paket C</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Tautkan ke Jadwal Ujian (Opsional)
                      </label>
                      <select
                        value={materialForm.exam_id}
                        onChange={(e) =>
                          setMaterialForm({ ...materialForm, exam_id: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                      >
                        <option value="">Umum (Sesuai Mapel &amp; Target Paket)</option>
                        {exams.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {ex.judul_ujian} — {ex.nama_mapel} (
                            {!ex.target_paket || ex.target_paket === 'ALL'
                              ? 'Semua Paket'
                              : ex.target_paket}
                            )
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Judul Materi
                      </label>
                      <input
                        type="text"
                        required
                        value={materialForm.judul_materi}
                        onChange={(e) =>
                          setMaterialForm({ ...materialForm, judul_materi: e.target.value })
                        }
                        placeholder="Misal: Kisi-Kisi & Rangkuman Aljabar Linear"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Ringkasan Singkat
                      </label>
                      <input
                        type="text"
                        value={materialForm.ringkasan}
                        onChange={(e) =>
                          setMaterialForm({ ...materialForm, ringkasan: e.target.value })
                        }
                        placeholder="Deskripsi singkat cakupan materi..."
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    {/* Material Image Attachment */}
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-700">
                          Gambar / Diagram Materi (Opsional)
                        </span>
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploadingMaterialImg ? 'Mengunggah...' : 'Unggah Gambar'}
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            className="hidden"
                            disabled={uploadingMaterialImg}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleImageFileUpload(f, 'material');
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>

                      <input
                        type="text"
                        value={materialForm.gambar_materi}
                        onChange={(e) =>
                          setMaterialForm({ ...materialForm, gambar_materi: e.target.value })
                        }
                        placeholder="Atau tempel URL gambar (https://...)"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />

                      {materialForm.gambar_materi && (
                        <div className="relative bg-white border border-slate-200 rounded-lg p-2">
                          <img
                            src={materialForm.gambar_materi}
                            alt="Pratinjau gambar materi"
                            referrerPolicy="no-referrer"
                            className="max-h-40 mx-auto rounded object-contain"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setMaterialForm({ ...materialForm, gambar_materi: '' })
                            }
                            aria-label="Hapus gambar materi"
                            className="absolute top-2 right-2 p-1 bg-white border border-slate-300 rounded-full text-slate-600 hover:text-red-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Isi Materi Lengkap
                      </label>
                      <textarea
                        required
                        rows={7}
                        value={materialForm.isi_materi}
                        onChange={(e) =>
                          setMaterialForm({ ...materialForm, isi_materi: e.target.value })
                        }
                        placeholder="Tuliskan penjelasan materi, rumus, contoh soal, dan panduan belajar untuk siswa..."
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <div className="pt-2 flex items-center justify-end gap-2">
                      {editingMaterial && (
                        <button
                          type="button"
                          onClick={resetMaterialForm}
                          className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                        >
                          Batal
                        </button>
                      )}
                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
                      >
                        {editingMaterial ? 'Perbarui Materi' : 'Simpan Materi'}
                      </button>
                    </div>
                  </form>
                </section>

                <section className="lg:col-span-7 space-y-4">
                  {materials.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                      Belum ada materi pembelajaran yang dibuat. Tambahkan materi melalui formulir di samping.
                    </div>
                  ) : (
                    materials.map((mat) => (
                      <article
                        key={mat.id}
                        className="bg-white border border-slate-200 rounded-xl p-6"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span>{mat.nama_mapel}</span>
                            <span>·</span>
                            <span className="text-sky-700 font-medium">
                              {!mat.target_paket || mat.target_paket === 'ALL'
                                ? 'Semua Paket'
                                : mat.target_paket}
                            </span>
                            {mat.judul_ujian && (
                              <>
                                <span>·</span>
                                <span>Ujian: {mat.judul_ujian}</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditMaterial(mat)}
                              className="text-xs font-medium text-sky-700 hover:text-sky-900"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  title: 'Hapus Materi Pembelajaran?',
                                  message: `Materi "${mat.judul_materi}" akan dihapus permanen.`,
                                  onConfirm: async () => {
                                    await apiRequest(`/api/admin/materials/${mat.id}`, {
                                      method: 'DELETE',
                                      token,
                                    });
                                    showToast('Materi pembelajaran dihapus.');
                                    await loadCoreData();
                                  },
                                })
                              }
                              className="text-xs font-medium text-red-600 hover:text-red-800"
                            >
                              Hapus
                            </button>
                          </div>
                        </div>

                        <h3 className="mt-2 text-base font-semibold text-slate-900">
                          {mat.judul_materi}
                        </h3>
                        {mat.ringkasan && (
                          <p className="mt-1 text-xs text-slate-500">{mat.ringkasan}</p>
                        )}
                        {mat.gambar_materi && (
                          <div className="mt-3 border border-slate-200 rounded-lg bg-slate-50 p-2 inline-block">
                            <img
                              src={mat.gambar_materi}
                              alt={mat.judul_materi}
                              referrerPolicy="no-referrer"
                              className="max-h-48 rounded object-contain"
                            />
                          </div>
                        )}
                        <div className="mt-3 text-sm text-slate-700 leading-relaxed whitespace-pre-line border-t border-slate-100 pt-3">
                          {mat.isi_materi}
                        </div>
                      </article>
                    ))
                  )}
                </section>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: REKAP NILAI */}
        {tab === 'results' && (
          <div className="mt-8 space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchResult}
                  onChange={(e) => setSearchResult(e.target.value)}
                  placeholder="Cari nama siswa atau username..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>

              <select
                value={filterResultExamId}
                onChange={(e) => setFilterResultExamId(e.target.value)}
                className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
              >
                <option value="all">Semua Jadwal Ujian</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.judul_ujian} — {ex.nama_mapel}
                  </option>
                ))}
              </select>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {filteredResults.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Belum ada data pengerjaan ujian siswa yang sesuai dengan filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Peserta</th>
                        <th className="px-5 py-3 font-medium">Ujian & Mapel</th>
                        <th className="px-5 py-3 font-medium">Terjawab</th>
                        <th className="px-5 py-3 font-medium">Skor Akhir</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="px-5 py-3 font-medium">Waktu Selesai</th>
                        <th className="px-5 py-3 font-medium text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredResults.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-slate-900">{r.nama_siswa}</div>
                            <div className="text-xs font-mono text-slate-500">{r.username}</div>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="text-slate-900">{r.judul_ujian}</div>
                            <div className="text-xs text-slate-500">{r.nama_mapel}</div>
                          </td>
                          <td className="px-5 py-3.5 text-xs font-mono tabular-nums text-slate-700">
                            {r.jumlah_dijawab} / {r.jumlah_soal}
                          </td>
                          <td className="px-5 py-3.5 font-mono font-semibold tabular-nums text-slate-900">
                            {r.status_ujian === 'selesai' ? r.total_skor : '—'}
                          </td>
                          <td className="px-5 py-3.5 text-xs font-medium">
                            {r.status_ujian === 'selesai' ? (
                              <span className="text-emerald-700">Selesai</span>
                            ) : (
                              <span className="text-amber-700">Sedang Mengerjakan</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums">
                            {formatDateTimeId(r.waktu_selesai_kerja)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  title: 'Reset Ujian Siswa?',
                                  message: `Riwayat pengerjaan ${r.nama_siswa} untuk "${r.judul_ujian}" akan dihapus sehingga siswa dapat mengerjakan ulang.`,
                                  onConfirm: async () => {
                                    await apiRequest(`/api/admin/results/${r.id}`, {
                                      method: 'DELETE',
                                      token,
                                    });
                                    showToast('Riwayat ujian siswa direset.');
                                    await loadCoreData();
                                  },
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-800"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reset</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: PENGATURAN ADMIN (Pendaftaran Siswa, Pengawas Ujian, & Skema SQL/PHP) */}
        {tab === 'settings' && (
          <div className="mt-8">
            {settingsSubTab === 'accounts' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <UserPlus className="w-4 h-4 text-sky-600" />
                    <span>
                      {editingUser ? `Edit Akun: ${editingUser.username}` : 'Daftarkan Siswa / Akun Baru'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {isAdmin
                      ? 'Admin dapat mendaftarkan akun Siswa, Pengawas Ujian, Guru, dan Admin.'
                      : 'Guru dapat mendaftarkan peserta Siswa baru. Pendaftaran akun Pengawas/Guru/Admin dikelola oleh Admin.'}
                  </p>

                  <form onSubmit={handleSaveUser} className="mt-4 space-y-3.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Nama Lengkap
                      </label>
                      <input
                        type="text"
                        required
                        value={userForm.nama}
                        onChange={(e) => setUserForm({ ...userForm, nama: e.target.value })}
                        placeholder="Contoh: Rina Wijaya"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Username
                        </label>
                        <input
                          type="text"
                          required
                          disabled={Boolean(editingUser)}
                          value={userForm.username}
                          onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                          placeholder="rina_w"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Peran (Role)
                        </label>
                        <select
                          value={userForm.role}
                          onChange={(e) =>
                            setUserForm({ ...userForm, role: e.target.value as UserRole })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                        >
                          <option value="siswa">Siswa</option>
                          {isAdmin && (
                            <>
                              <option value="pengawas">Pengawas Ujian</option>
                              <option value="guru">Guru</option>
                              <option value="admin">Admin</option>
                            </>
                          )}
                        </select>
                      </div>
                    </div>
                    {userForm.role === 'siswa' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Paket Kesetaraan
                        </label>
                        <select
                          value={userForm.paket}
                          onChange={(e) =>
                            setUserForm({ ...userForm, paket: e.target.value as StudentPackage })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                        >
                          <option value="Paket A">Paket A (Setara SD)</option>
                          <option value="Paket B">Paket B (Setara SMP)</option>
                          <option value="Paket C">Paket C (Setara SMA)</option>
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {editingUser
                          ? 'Kata Sandi Baru (kosongkan jika tidak diubah)'
                          : 'Kata Sandi (min. 6 karakter)'}
                      </label>
                      <input
                        type="password"
                        required={!editingUser}
                        minLength={editingUser ? undefined : 6}
                        value={userForm.password}
                        onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                        placeholder={editingUser ? 'Opsional, min. 6 karakter' : 'Minimal 6 karakter'}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      {editingUser && (
                        <button
                          type="button"
                          onClick={resetUserForm}
                          className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                        >
                          Batal
                        </button>
                      )}
                      <button
                        type="submit"
                        className="flex-1 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
                      >
                        {editingUser ? 'Simpan Perubahan Akun' : 'Daftarkan Akun Baru'}
                      </button>
                    </div>
                  </form>
                </section>

                <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">Daftar Akun Pengguna</h2>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {filteredUsers.length} dari {usersList.length} akun
                      </p>
                    </div>
                    <div className="relative w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Cari nama / username..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-medium">Nama</th>
                          <th className="px-5 py-3 font-medium">Username</th>
                          <th className="px-5 py-3 font-medium">Peran</th>
                          <th className="px-5 py-3 font-medium text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredUsers.map((u) => (
                          <tr key={u.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3 font-medium text-slate-900">{u.nama}</td>
                            <td className="px-5 py-3 font-mono text-xs text-slate-600">
                              {u.username}
                            </td>
                            <td className="px-5 py-3 text-xs text-slate-700 capitalize">
                              <span>{u.role === 'pengawas' ? 'Pengawas Ujian' : u.role}</span>
                              {u.role === 'siswa' && u.paket ? (
                                <span className="ml-1.5 text-sky-700 font-medium">
                                  ({u.paket})
                                </span>
                              ) : null}
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap space-x-3">
                              {(isAdmin || u.role === 'siswa') && (
                                <button
                                  type="button"
                                  onClick={() => startEditUser(u)}
                                  className="text-xs text-sky-700 hover:text-sky-900 font-medium"
                                >
                                  Edit
                                </button>
                              )}
                              {u.id !== user.id && (isAdmin || u.role === 'siswa') ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmAction({
                                      title: 'Hapus Akun Pengguna?',
                                      message: `Akun ${u.nama} (${u.username}) beserta riwayat ujiannya akan dihapus permanen.`,
                                      onConfirm: async () => {
                                        await apiRequest(`/api/admin/users/${u.id}`, {
                                          method: 'DELETE',
                                          token,
                                        });
                                        showToast('Akun pengguna dihapus.');
                                        await loadCoreData();
                                      },
                                    })
                                  }
                                  className="text-xs text-red-600 hover:text-red-800 font-medium"
                                >
                                  Hapus
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">
                                  {u.id === user.id ? 'Aktif' : 'Admin'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            ) : settingsSubTab === 'students' ? (
              /* SUB-TAB: DATA SISWA PER PAKET (PAKET A, PAKET B, PAKET C) + PAS FOTO */
              <div className="space-y-6">
                {/* Ringkasan & Filter Paket */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {(
                    [
                      ['ALL', 'Semua Paket Siswa', studentPackageCounts.total, 'Paket A, B & C'],
                      ['Paket A', 'Siswa Paket A', studentPackageCounts.paketA, 'Setara SD / MI'],
                      ['Paket B', 'Siswa Paket B', studentPackageCounts.paketB, 'Setara SMP / MTs'],
                      ['Paket C', 'Siswa Paket C', studentPackageCounts.paketC, 'Setara SMA / MA'],
                    ] as Array<['ALL' | StudentPackage, string, number, string]>
                  ).map(([key, title, count, subtitle]) => {
                    const active = studentPaketFilter === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStudentPaketFilter(key)}
                        className={`text-left p-4 rounded-xl border transition-colors ${
                          active
                            ? 'bg-sky-50 border-sky-400'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              active ? 'text-sky-900' : 'text-slate-700'
                            }`}
                          >
                            {title}
                          </span>
                          <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                            {count}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-500">{subtitle}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Form Biodata & Pas Foto Siswa per Paket */}
                  <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Users className="w-4 h-4 text-sky-600" />
                      <span>
                        {editingStudent
                          ? `Edit Data Siswa: ${editingStudent.nama}`
                          : 'Tambah Data Siswa per Paket'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Lengkapi biodata, pilihan program Paket A/B/C, dan pas foto 3×4 untuk kartu ujian peserta.
                    </p>

                    <form onSubmit={handleSaveStudent} className="mt-4 space-y-3.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nama Lengkap Siswa
                        </label>
                        <input
                          type="text"
                          required
                          value={studentForm.nama}
                          onChange={(e) => setStudentForm({ ...studentForm, nama: e.target.value })}
                          placeholder="Contoh: Ahmad Fauzi"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Paket Kesetaraan
                          </label>
                          <select
                            required
                            value={studentForm.paket}
                            onChange={(e) =>
                              setStudentForm({
                                ...studentForm,
                                paket: e.target.value as StudentPackage,
                              })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                          >
                            <option value="Paket A">Paket A</option>
                            <option value="Paket B">Paket B</option>
                            <option value="Paket C">Paket C</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            NISN / NIPD
                          </label>
                          <input
                            type="text"
                            value={studentForm.nisn}
                            onChange={(e) =>
                              setStudentForm({ ...studentForm, nisn: e.target.value })
                            }
                            placeholder="0071234567"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Username Login
                          </label>
                          <input
                            type="text"
                            required
                            disabled={Boolean(editingStudent)}
                            value={studentForm.username}
                            onChange={(e) =>
                              setStudentForm({ ...studentForm, username: e.target.value })
                            }
                            placeholder="siswa_paketa"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Jenis Kelamin
                          </label>
                          <select
                            value={studentForm.jenis_kelamin}
                            onChange={(e) =>
                              setStudentForm({
                                ...studentForm,
                                jenis_kelamin: e.target.value as '' | 'L' | 'P',
                              })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                          >
                            <option value="">Pilih</option>
                            <option value="L">Laki-laki (L)</option>
                            <option value="P">Perempuan (P)</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Tempat Lahir
                          </label>
                          <input
                            type="text"
                            value={studentForm.tempat_lahir}
                            onChange={(e) =>
                              setStudentForm({ ...studentForm, tempat_lahir: e.target.value })
                            }
                            placeholder="Jakarta"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Tanggal Lahir
                          </label>
                          <input
                            type="date"
                            value={studentForm.tanggal_lahir}
                            onChange={(e) =>
                              setStudentForm({ ...studentForm, tanggal_lahir: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {editingStudent
                            ? 'Kata Sandi Baru (kosongkan jika tetap)'
                            : 'Kata Sandi Akun (min. 6 karakter)'}
                        </label>
                        <input
                          type="password"
                          required={!editingStudent}
                          minLength={editingStudent ? undefined : 6}
                          value={studentForm.password}
                          onChange={(e) =>
                            setStudentForm({ ...studentForm, password: e.target.value })
                          }
                          placeholder={editingStudent ? 'Opsional' : 'Minimal 6 karakter'}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>

                      {/* Pas Foto Siswa 3x4 */}
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-700">
                            Pas Foto Siswa (3 × 4)
                          </span>
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            <span>{uploadingStudentImg ? 'Mengunggah...' : 'Unggah Foto'}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              disabled={uploadingStudentImg}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleImageFileUpload(f, 'student');
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="w-16 aspect-[3/4] shrink-0 bg-white border border-slate-300 rounded overflow-hidden flex items-center justify-center text-[10px] text-slate-400 text-center">
                            {studentForm.foto_siswa ? (
                              <img
                                src={studentForm.foto_siswa}
                                alt="Pas foto siswa"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span>3 × 4</span>
                            )}
                          </div>
                          <div className="flex-1 space-y-2">
                            <input
                              type="text"
                              value={studentForm.foto_siswa}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, foto_siswa: e.target.value })
                              }
                              placeholder="Atau tempel URL foto (/api/uploads/... / https://...)"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                            />
                            {studentForm.foto_siswa && (
                              <button
                                type="button"
                                onClick={() => setStudentForm({ ...studentForm, foto_siswa: '' })}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 hover:text-red-800"
                              >
                                <X className="w-3 h-3" />
                                <span>Hapus Pas Foto</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        {editingStudent && (
                          <button
                            type="button"
                            onClick={resetStudentForm}
                            className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                          >
                            Batal
                          </button>
                        )}
                        <button
                          type="submit"
                          className="flex-1 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
                        >
                          {editingStudent ? 'Simpan Data Siswa' : 'Daftarkan Siswa'}
                        </button>
                      </div>
                    </form>
                  </section>

                  {/* Daftar Siswa per Paket */}
                  <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Daftar Siswa{' '}
                          {studentPaketFilter === 'ALL' ? 'Semua Paket' : studentPaketFilter}
                        </h3>
                        <p className="text-xs text-slate-500 tabular-nums">
                          Menampilkan {filteredStudents.length} dari {studentsPerPackage.length} siswa
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-full sm:w-52">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={studentSearch}
                            onChange={(e) => setStudentSearch(e.target.value)}
                            placeholder="Cari nama, NISN, username..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const matchingCards = examCards.filter((c) => {
                              const pkg = (c.paket || c.kelas_program || '') as string;
                              return studentPaketFilter === 'ALL' || pkg === studentPaketFilter;
                            });
                            setPrintableCardsPaket(studentPaketFilter);
                            setPrintableCardsSubset(matchingCards.length > 0 ? matchingCards : examCards);
                          }}
                          disabled={examCards.length === 0}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>
                            Cetak Kartu{' '}
                            {studentPaketFilter === 'ALL' ? 'Semua' : studentPaketFilter}
                          </span>
                        </button>
                      </div>
                    </div>

                    {filteredStudents.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        Belum ada data siswa pada filter paket ini.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                            <tr>
                              <th className="px-5 py-3 font-medium">Foto &amp; Identitas Siswa</th>
                              <th className="px-5 py-3 font-medium">Paket</th>
                              <th className="px-5 py-3 font-medium">Kartu &amp; Sesi</th>
                              <th className="px-5 py-3 font-medium text-right">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredStudents.map((s) => (
                              <tr key={s.id} className="hover:bg-slate-50/70">
                                <td className="px-5 py-3">
                                  <div className="flex items-center gap-3">
                                    <div className="w-10 aspect-[3/4] shrink-0 rounded border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center text-[10px] font-semibold text-slate-400">
                                      {s.foto_siswa ? (
                                        <img
                                          src={s.foto_siswa}
                                          alt={s.nama}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <span>3×4</span>
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-medium text-slate-900">{s.nama}</div>
                                      <div className="text-xs font-mono text-slate-500">
                                        {s.username}
                                        {s.nisn ? ` · NISN ${s.nisn}` : ''}
                                        {s.jenis_kelamin ? ` · ${s.jenis_kelamin}` : ''}
                                      </div>
                                      {(s.tempat_lahir || s.tanggal_lahir) && (
                                        <div className="text-[11px] text-slate-500">
                                          {[s.tempat_lahir, s.tanggal_lahir].filter(Boolean).join(', ')}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-5 py-3 text-xs font-semibold">
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded border ${
                                      s.paket === 'Paket A'
                                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                                        : s.paket === 'Paket B'
                                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                          : 'bg-sky-50 border-sky-200 text-sky-800'
                                    }`}
                                  >
                                    {s.paket || 'Belum diatur'}
                                  </span>
                                </td>
                                <td className="px-5 py-3 text-xs">
                                  {s.nomor_peserta ? (
                                    <div>
                                      <div className="font-mono font-semibold text-slate-800">
                                        {s.nomor_peserta}
                                      </div>
                                      <div className="text-slate-500">
                                        {s.nama_sesi || 'Belum ada sesi'}
                                      </div>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCardForm((prev) => ({
                                          ...prev,
                                          user_id: String(s.id),
                                          kelas_program: (s.paket || 'Paket C') as StudentPackage,
                                          foto_siswa: s.foto_siswa || '',
                                        }));
                                        setSettingsSubTab('cards');
                                      }}
                                      className="text-xs font-medium text-sky-700 hover:underline"
                                    >
                                      + Terbitkan Kartu
                                    </button>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap space-x-2.5">
                                  {s.nomor_peserta && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const card = examCards.find((c) => c.user_id === s.id);
                                        if (card) {
                                          setPrintableCardsPaket('ALL');
                                          setPrintableCardsSubset([card]);
                                        }
                                      }}
                                      className="text-xs font-medium text-sky-700 hover:text-sky-900"
                                    >
                                      Kartu
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => startEditStudent(s)}
                                    className="text-xs font-medium text-slate-700 hover:text-slate-900"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({
                                        title: 'Hapus Data Siswa?',
                                        message: `Akun dan seluruh data siswa ${s.nama} (${s.paket || 'Siswa'}) akan dihapus permanen.`,
                                        onConfirm: async () => {
                                          await apiRequest(`/api/admin/users/${s.id}`, {
                                            method: 'DELETE',
                                            token,
                                          });
                                          showToast('Data siswa dihapus.');
                                          await loadCoreData();
                                        },
                                      })
                                    }
                                    className="text-xs font-medium text-red-600 hover:text-red-800"
                                  >
                                    Hapus
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </div>
              </div>
            ) : settingsSubTab === 'proctor' ? (
              /* SUB-TAB: PENGAWAS UJIAN (CRUD DARI DATA GURU + PENUGASAN + ANTI-BENTROK) */
              <div className="space-y-6">
                {canOpenProctorMonitor && onOpenProctorMonitor && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Pemantauan Langsung Ruang Pengawas
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Masuk ke tampilan pengawas untuk memantau peserta aktif, mengunci/membuka kunci sesi, atau melihat log kejadian.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenProctorMonitor}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Buka Ruang Pantau Pengawas</span>
                    </button>
                  </div>
                )}

                {/* CRUD Daftar Pengawas Ujian diambil dari Data Guru */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Users className="w-4 h-4 text-sky-600" />
                      <span>
                        {editingRoster
                          ? `Edit Pengawas: ${editingRoster.nama}`
                          : 'Tambah Pengawas Ujian dari Data Guru'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {isAdmin
                        ? 'Pilih guru untuk diangkat sebagai pengawas ujian beserta kode pengawas dan ruang tugasnya.'
                        : 'Hanya Admin yang dapat menambah atau mengubah daftar pengawas dari data guru.'}
                    </p>

                    <form onSubmit={handleSaveProctorRoster} className="mt-4 space-y-3.5">
                      {!editingRoster && (
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Pilih Data Guru
                          </label>
                          <select
                            required
                            disabled={!isAdmin}
                            value={rosterForm.guru_user_id}
                            onChange={(e) =>
                              setRosterForm({ ...rosterForm, guru_user_id: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          >
                            <option value="">
                              {availableGuruForRoster.length === 0
                                ? 'Semua akun guru sudah terdaftar sebagai pengawas'
                                : 'Pilih Guru'}
                            </option>
                            {availableGuruForRoster.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.nama} ({g.username})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Kode Pengawas
                          </label>
                          <input
                            type="text"
                            disabled={!isAdmin}
                            value={rosterForm.kode_pengawas}
                            onChange={(e) =>
                              setRosterForm({ ...rosterForm, kode_pengawas: e.target.value })
                            }
                            placeholder="Otomatis jika kosong"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Ruang Tugas
                          </label>
                          <input
                            type="text"
                            disabled={!isAdmin}
                            value={rosterForm.ruang_tugas}
                            onChange={(e) =>
                              setRosterForm({ ...rosterForm, ruang_tugas: e.target.value })
                            }
                            placeholder="Misal: Lab CBT 1"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Keterangan Tugas
                        </label>
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={rosterForm.keterangan}
                          onChange={(e) =>
                            setRosterForm({ ...rosterForm, keterangan: e.target.value })
                          }
                          placeholder="Catatan penugasan pengawas..."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>

                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!isAdmin}
                          checked={rosterForm.status_aktif}
                          onChange={(e) =>
                            setRosterForm({ ...rosterForm, status_aktif: e.target.checked })
                          }
                          className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                        />
                        <span>Status Aktif (Guru dapat membuka Ruang Pantau Pengawas)</span>
                      </label>

                      {isAdmin && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          {editingRoster && (
                            <button
                              type="button"
                              onClick={resetRosterForm}
                              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                            >
                              Batal
                            </button>
                          )}
                          <button
                            type="submit"
                            disabled={!editingRoster && !rosterForm.guru_user_id}
                            className="flex-1 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg"
                          >
                            {editingRoster ? 'Simpan Perubahan Pengawas' : 'Tambah Guru Pengawas'}
                          </button>
                        </div>
                      )}
                    </form>
                  </section>

                  <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Daftar Pengawas Ujian (Data Guru)
                        </h3>
                        <p className="text-xs text-slate-500">
                          Guru yang aktif pada daftar ini memiliki akses ke Ruang Pantau Pengawas.
                        </p>
                      </div>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {proctorRoster.length} guru
                      </span>
                    </div>

                    {proctorRoster.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        Belum ada guru yang terdaftar pada daftar pengawas ujian.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                            <tr>
                              <th className="px-5 py-3 font-medium">Nama Guru & Kode</th>
                              <th className="px-5 py-3 font-medium">Ruang Tugas</th>
                              <th className="px-5 py-3 font-medium">Status</th>
                              <th className="px-5 py-3 font-medium text-center">Jadwal</th>
                              {isAdmin && (
                                <th className="px-5 py-3 font-medium text-right">Aksi</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {proctorRoster.map((pr) => (
                              <tr key={pr.id} className="hover:bg-slate-50/70">
                                <td className="px-5 py-3">
                                  <div className="font-medium text-slate-900">{pr.nama}</div>
                                  <div className="text-xs font-mono text-slate-500">
                                    {pr.kode_pengawas} · {pr.username}
                                  </div>
                                </td>
                                <td className="px-5 py-3 text-xs text-slate-700">
                                  <div>{pr.ruang_tugas || '—'}</div>
                                  {pr.keterangan && (
                                    <div className="text-slate-400">{pr.keterangan}</div>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-xs font-medium">
                                  {pr.status_aktif ? (
                                    <span className="text-emerald-700">Aktif</span>
                                  ) : (
                                    <span className="text-slate-400">Nonaktif</span>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-xs font-mono tabular-nums text-center text-slate-700">
                                  {pr.jumlah_ujian_diawasi ?? 0}
                                </td>
                                {isAdmin && (
                                  <td className="px-5 py-3 text-right whitespace-nowrap space-x-3">
                                    <button
                                      type="button"
                                      onClick={() => startEditRoster(pr)}
                                      className="text-xs font-medium text-sky-700 hover:text-sky-900"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAction({
                                          title: 'Hapus Guru dari Pengawas Ujian?',
                                          message: `${pr.nama} (${pr.kode_pengawas}) akan dihapus dari daftar pengawas ujian dan seluruh penugasan ujiannya dibatalkan.`,
                                          onConfirm: async () => {
                                            await apiRequest(`/api/admin/proctor-roster/${pr.id}`, {
                                              method: 'DELETE',
                                              token,
                                            });
                                            showToast('Data pengawas dari guru dihapus.');
                                            await loadCoreData();
                                          },
                                        })
                                      }
                                      className="text-xs font-medium text-red-600 hover:text-red-800"
                                    >
                                      Hapus
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <ShieldCheck className="w-4 h-4 text-sky-600" />
                      <span>Aturan Pengawas & Anti-Bentrok</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {isAdmin
                        ? 'Atur jeda antar jadwal ujian, batas pindah tab siswa, dan wewenang pengawas.'
                        : 'Hanya Admin yang dapat mengubah aturan pengawasan ujian.'}
                    </p>

                    <form onSubmit={handleSaveProctorSettings} className="mt-4 space-y-4">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Jeda Antar Ujian (Menit)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={240}
                            disabled={!isAdmin}
                            value={proctorSettings.jeda_antar_ujian_menit}
                            onChange={(e) =>
                              setProctorSettings({
                                ...proctorSettings,
                                jeda_antar_ujian_menit: Number(e.target.value),
                              })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Batas Pindah Tab Siswa
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            disabled={!isAdmin}
                            value={proctorSettings.batas_keluar_tab}
                            onChange={(e) =>
                              setProctorSettings({
                                ...proctorSettings,
                                batas_keluar_tab: Number(e.target.value),
                              })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                      </div>

                      <div className="space-y-2.5 pt-1">
                        <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!isAdmin}
                            checked={Boolean(proctorSettings.wajib_pengawas)}
                            onChange={(e) =>
                              setProctorSettings({
                                ...proctorSettings,
                                wajib_pengawas: e.target.checked,
                              })
                            }
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                          />
                          <span>
                            Batasi pengawas hanya pada jadwal ujian yang ditugaskan secara khusus
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!isAdmin}
                            checked={Boolean(proctorSettings.auto_kunci_pelanggaran)}
                            onChange={(e) =>
                              setProctorSettings({
                                ...proctorSettings,
                                auto_kunci_pelanggaran: e.target.checked,
                              })
                            }
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                          />
                          <span>
                            Kunci sesi ujian siswa otomatis jika melebihi batas pindah tab/layar
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!isAdmin}
                            checked={Boolean(proctorSettings.izinkan_pengawas_reset)}
                            onChange={(e) =>
                              setProctorSettings({
                                ...proctorSettings,
                                izinkan_pengawas_reset: e.target.checked,
                              })
                            }
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                          />
                          <span>
                            Izinkan pengawas membuka kunci sesi dan menyelesaikan ujian paksa
                          </span>
                        </label>
                      </div>

                      {isAdmin && (
                        <button
                          type="submit"
                          disabled={savingProctorSettings}
                          className="w-full px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors"
                        >
                          {savingProctorSettings ? 'Menyimpan...' : 'Simpan Pengaturan Pengawas'}
                        </button>
                      )}
                    </form>
                  </section>

                  <section className="lg:col-span-7 space-y-6">
                    {isAdmin && (
                      <div className="bg-white border border-slate-200 rounded-xl p-6">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Tugaskan Pengawas ke Jadwal Ujian
                        </h3>
                        <form
                          onSubmit={handleAddProctorAssignment}
                          className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5"
                        >
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Jadwal Ujian
                            </label>
                            <select
                              required
                              value={assignmentForm.exam_id}
                              onChange={(e) =>
                                setAssignmentForm({ ...assignmentForm, exam_id: e.target.value })
                              }
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                            >
                              <option value="">Pilih Jadwal Ujian</option>
                              {exams.map((ex) => (
                                <option key={ex.id} value={ex.id}>
                                  {ex.judul_ujian} — {ex.nama_mapel}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Petugas Pengawas
                            </label>
                            <select
                              required
                              value={assignmentForm.user_id}
                              onChange={(e) =>
                                setAssignmentForm({ ...assignmentForm, user_id: e.target.value })
                              }
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                            >
                              <option value="">Pilih Akun Pengawas</option>
                              {usersList
                                .filter(
                                  (u) =>
                                    u.role === 'pengawas' ||
                                    u.role === 'guru' ||
                                    u.role === 'admin'
                                )
                                .map((u) => {
                                  const rosterItem = proctorRoster.find(
                                    (pr) => pr.guru_user_id === u.id
                                  );
                                  const labelSuffix = rosterItem
                                    ? `${rosterItem.kode_pengawas} · Guru Pengawas`
                                    : u.role;
                                  return (
                                    <option key={u.id} value={u.id}>
                                      {u.nama} ({labelSuffix})
                                    </option>
                                  );
                                })}
                            </select>
                          </div>

                          <div className="sm:col-span-2 flex flex-col sm:flex-row gap-3">
                            <input
                              type="text"
                              value={assignmentForm.catatan_tugas}
                              onChange={(e) =>
                                setAssignmentForm({
                                  ...assignmentForm,
                                  catatan_tugas: e.target.value,
                                })
                              }
                              placeholder="Catatan tugas / ruang (opsional, misal: Ruang Lab 1)"
                              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                            />
                            <button
                              type="submit"
                              className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg whitespace-nowrap shrink-0"
                            >
                              Tugaskan Pengawas
                            </button>
                          </div>
                        </form>
                      </div>
                    )}

                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Daftar Penugasan Pengawas Ujian
                        </h3>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {proctorAssignments.length} penugasan
                        </span>
                      </div>

                      {proctorAssignments.length === 0 ? (
                        <div className="p-8 text-center text-sm text-slate-500">
                          Belum ada penugasan pengawas khusus pada jadwal ujian.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                              <tr>
                                <th className="px-5 py-3 font-medium">Pengawas</th>
                                <th className="px-5 py-3 font-medium">Jadwal Ujian</th>
                                <th className="px-5 py-3 font-medium">Catatan</th>
                                {isAdmin && (
                                  <th className="px-5 py-3 font-medium text-right">Aksi</th>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {proctorAssignments.map((pa) => (
                                <tr key={pa.id} className="hover:bg-slate-50/70">
                                  <td className="px-5 py-3">
                                    <div className="font-medium text-slate-900">
                                      {pa.nama_pengawas}
                                    </div>
                                    <div className="text-xs text-slate-500 font-mono">
                                      {pa.username}
                                    </div>
                                  </td>
                                  <td className="px-5 py-3">
                                    <div className="text-slate-900">{pa.judul_ujian}</div>
                                    <div className="text-xs text-slate-500 tabular-nums">
                                      {pa.nama_mapel} · {formatDateTimeId(pa.waktu_mulai)}
                                    </div>
                                  </td>
                                  <td className="px-5 py-3 text-xs text-slate-600">
                                    {pa.catatan_tugas || '—'}
                                  </td>
                                  {isAdmin && (
                                    <td className="px-5 py-3 text-right">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setConfirmAction({
                                            title: 'Hapus Penugasan Pengawas?',
                                            message: `Batalkan tugas ${pa.nama_pengawas} dari ujian "${pa.judul_ujian}"?`,
                                            onConfirm: async () => {
                                              await apiRequest(
                                                `/api/admin/proctor-assignments/${pa.id}`,
                                                {
                                                  method: 'DELETE',
                                                  token,
                                                }
                                              );
                                              showToast('Penugasan pengawas dihapus.');
                                              await loadCoreData();
                                            },
                                          })
                                        }
                                        className="text-xs font-medium text-red-600 hover:text-red-800"
                                      >
                                        Hapus
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </section>
                </div>
              </div>
            ) : settingsSubTab === 'sessions' ? (
              /* SUB-TAB: PENGATURAN SESI UJIAN */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Clock className="w-4 h-4 text-sky-600" />
                    <span>{editingSession ? `Edit Sesi: ${editingSession.kode_sesi}` : 'Buat Sesi Ujian Baru'}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {isAdmin
                      ? 'Atur pembagian sesi ujian (jam mulai, jam selesai, ruang, dan kuota peserta).'
                      : 'Hanya Admin yang dapat menambah atau mengubah pengaturan sesi ujian.'}
                  </p>

                  <form onSubmit={handleSaveSession} className="mt-4 space-y-3.5">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Kode Sesi
                        </label>
                        <input
                          type="text"
                          required
                          disabled={!isAdmin}
                          value={sessionForm.kode_sesi}
                          onChange={(e) =>
                            setSessionForm({ ...sessionForm, kode_sesi: e.target.value })
                          }
                          placeholder="SESI-4"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono uppercase disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Kuota Peserta
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          required
                          disabled={!isAdmin}
                          value={sessionForm.kuota}
                          onChange={(e) =>
                            setSessionForm({ ...sessionForm, kuota: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Nama Sesi Ujian
                      </label>
                      <input
                        type="text"
                        required
                        disabled={!isAdmin}
                        value={sessionForm.nama_sesi}
                        onChange={(e) =>
                          setSessionForm({ ...sessionForm, nama_sesi: e.target.value })
                        }
                        placeholder="Misal: Sesi 1 (Pagi)"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Jam Mulai
                        </label>
                        <input
                          type="time"
                          required
                          disabled={!isAdmin}
                          value={sessionForm.jam_mulai}
                          onChange={(e) =>
                            setSessionForm({ ...sessionForm, jam_mulai: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Jam Selesai
                        </label>
                        <input
                          type="time"
                          required
                          disabled={!isAdmin}
                          value={sessionForm.jam_selesai}
                          onChange={(e) =>
                            setSessionForm({ ...sessionForm, jam_selesai: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Ruang Ujian
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={sessionForm.ruang}
                        onChange={(e) => setSessionForm({ ...sessionForm, ruang: e.target.value })}
                        placeholder="Contoh: Ruang Lab Komputer 1"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Keterangan
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={sessionForm.keterangan}
                        onChange={(e) =>
                          setSessionForm({ ...sessionForm, keterangan: e.target.value })
                        }
                        placeholder="Catatan sesi ujian..."
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!isAdmin}
                        checked={sessionForm.is_active}
                        onChange={(e) =>
                          setSessionForm({ ...sessionForm, is_active: e.target.checked })
                        }
                        className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                      />
                      <span>Sesi aktif digunakan pada jadwal & kartu ujian</span>
                    </label>

                    {isAdmin && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        {editingSession && (
                          <button
                            type="button"
                            onClick={resetSessionForm}
                            className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                          >
                            Batal
                          </button>
                        )}
                        <button
                          type="submit"
                          className="flex-1 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
                        >
                          {editingSession ? 'Simpan Perubahan Sesi' : 'Simpan Sesi Ujian'}
                        </button>
                      </div>
                    )}
                  </form>
                </section>

                <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Daftar Sesi Ujian</h3>
                      <p className="text-xs text-slate-500">
                        Sesi ini dapat ditautkan ke jadwal ujian dan kartu peserta siswa.
                      </p>
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {sessionsList.length} sesi
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-medium">Kode & Nama Sesi</th>
                          <th className="px-5 py-3 font-medium">Jam</th>
                          <th className="px-5 py-3 font-medium">Ruang</th>
                          <th className="px-5 py-3 font-medium text-center">Peserta / Kuota</th>
                          <th className="px-5 py-3 font-medium">Status</th>
                          {isAdmin && <th className="px-5 py-3 font-medium text-right">Aksi</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sessionsList.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3">
                              <div className="font-medium text-slate-900">{s.nama_sesi}</div>
                              <div className="text-xs font-mono text-slate-500">{s.kode_sesi}</div>
                            </td>
                            <td className="px-5 py-3 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {s.jam_mulai} – {s.jam_selesai}
                            </td>
                            <td className="px-5 py-3 text-xs text-slate-700">{s.ruang || '—'}</td>
                            <td className="px-5 py-3 text-xs font-mono tabular-nums text-center text-slate-700">
                              {s.jumlah_peserta ?? 0} / {s.kuota}
                            </td>
                            <td className="px-5 py-3 text-xs font-medium">
                              {s.is_active ? (
                                <span className="text-emerald-700">Aktif</span>
                              ) : (
                                <span className="text-slate-400">Nonaktif</span>
                              )}
                            </td>
                            {isAdmin && (
                              <td className="px-5 py-3 text-right whitespace-nowrap space-x-3">
                                <button
                                  type="button"
                                  onClick={() => startEditSession(s)}
                                  className="text-xs font-medium text-sky-700 hover:text-sky-900"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmAction({
                                      title: 'Hapus Sesi Ujian?',
                                      message: `Sesi "${s.nama_sesi}" (${s.kode_sesi}) akan dihapus. Kartu siswa dan jadwal yang terhubung akan dilepaskan dari sesi ini.`,
                                      onConfirm: async () => {
                                        await apiRequest(`/api/admin/sessions/${s.id}`, {
                                          method: 'DELETE',
                                          token,
                                        });
                                        showToast('Sesi ujian dihapus.');
                                        await loadCoreData();
                                      },
                                    })
                                  }
                                  className="text-xs font-medium text-red-600 hover:text-red-800"
                                >
                                  Hapus
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            ) : settingsSubTab === 'cards' ? (
              /* SUB-TAB: CRUD KARTU UJIAN SISWA + PAS FOTO + PEMBERIAN SESI UJIAN */
              <div className="space-y-6">
                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Manajemen Kartu Ujian, Pas Foto &amp; Penempatan Sesi Siswa
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tetapkan nomor peserta, pas foto 3×4, paket kesetaraan (A/B/C), sesi ujian, ruang, dan nomor meja.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isAdmin && studentsWithoutCard.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                        <select
                          value={batchSessionId}
                          onChange={(e) => setBatchSessionId(e.target.value)}
                          className="text-xs bg-white border border-slate-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-sky-600"
                        >
                          <option value="">Tanpa Sesi</option>
                          {sessionsList.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.kode_sesi} · {s.nama_sesi}
                            </option>
                          ))}
                        </select>
                        <select
                          value={batchPaket}
                          onChange={(e) =>
                            setBatchPaket(e.target.value as 'ALL' | StudentPackage)
                          }
                          className="text-xs bg-white border border-slate-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-sky-600"
                        >
                          <option value="ALL">Semua Paket (Sesuai Data Siswa)</option>
                          <option value="Paket A">Hanya Paket A</option>
                          <option value="Paket B">Hanya Paket B</option>
                          <option value="Paket C">Hanya Paket C</option>
                        </select>
                        <button
                          type="button"
                          disabled={generatingBatch}
                          onClick={handleGenerateBatchCards}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-800 bg-sky-100 hover:bg-sky-200 rounded-md whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {generatingBatch
                              ? 'Membuat...'
                              : `Terbitkan Otomatis (${studentsWithoutCard.length} siswa)`}
                          </span>
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={examCards.length === 0}
                      onClick={() => {
                        setPrintableCardsPaket(cardPaketFilter);
                        setPrintableCardsSubset(examCards);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Cetak Kartu Ujian ({filteredCards.length})</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <IdCard className="w-4 h-4 text-sky-600" />
                      <span>
                        {editingCard
                          ? `Edit Kartu: ${editingCard.nama_siswa}`
                          : 'Terbitkan Kartu Ujian Siswa'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {isAdmin
                        ? 'Atur pas foto 3×4, paket program, sesi ujian, dan status keaktifan kartu peserta.'
                        : 'Hanya Admin yang dapat menerbitkan atau mengubah kartu ujian siswa.'}
                    </p>

                    <form onSubmit={handleSaveCard} className="mt-4 space-y-3.5">
                      {!editingCard && (
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Pilih Siswa
                          </label>
                          <select
                            required
                            disabled={!isAdmin}
                            value={cardForm.user_id}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              const chosenStudent = studentsWithoutCard.find(
                                (s) => String(s.id) === nextId
                              );
                              setCardForm((prev) => ({
                                ...prev,
                                user_id: nextId,
                                kelas_program: (chosenStudent?.paket ||
                                  prev.kelas_program ||
                                  'Paket C') as StudentPackage,
                                foto_siswa: chosenStudent?.foto_siswa || prev.foto_siswa,
                              }));
                            }}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          >
                            <option value="">
                              {studentsWithoutCard.length === 0
                                ? 'Semua siswa sudah memiliki kartu'
                                : 'Pilih Akun Siswa'}
                            </option>
                            {studentsWithoutCard.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.nama} ({s.paket || 'Siswa'} · {s.username})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Nomor Peserta
                          </label>
                          <input
                            type="text"
                            required={Boolean(editingCard)}
                            disabled={!isAdmin}
                            value={cardForm.nomor_peserta}
                            onChange={(e) =>
                              setCardForm({ ...cardForm, nomor_peserta: e.target.value })
                            }
                            placeholder={editingCard ? '' : 'Otomatis jika kosong'}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Paket Kesetaraan
                          </label>
                          <select
                            required
                            disabled={!isAdmin}
                            value={cardForm.kelas_program}
                            onChange={(e) =>
                              setCardForm({
                                ...cardForm,
                                kelas_program: e.target.value as StudentPackage,
                              })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          >
                            <option value="Paket A">Paket A</option>
                            <option value="Paket B">Paket B</option>
                            <option value="Paket C">Paket C</option>
                          </select>
                        </div>
                      </div>

                      {/* Pas Foto Siswa pada Kartu Ujian */}
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-700">
                            Pas Foto Kartu Ujian (3 × 4)
                          </span>
                          {isAdmin && (
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer">
                              <Upload className="w-3.5 h-3.5" />
                              <span>{uploadingCardImg ? 'Mengunggah...' : 'Unggah Foto'}</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                className="hidden"
                                disabled={uploadingCardImg}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleImageFileUpload(f, 'card');
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          )}
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="w-16 aspect-[3/4] shrink-0 bg-white border border-slate-300 rounded overflow-hidden flex items-center justify-center text-[10px] text-slate-400 text-center">
                            {cardForm.foto_siswa ? (
                              <img
                                src={cardForm.foto_siswa}
                                alt="Pas foto kartu ujian"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span>3 × 4</span>
                            )}
                          </div>
                          <div className="flex-1 space-y-2">
                            <input
                              type="text"
                              disabled={!isAdmin}
                              value={cardForm.foto_siswa}
                              onChange={(e) =>
                                setCardForm({ ...cardForm, foto_siswa: e.target.value })
                              }
                              placeholder="URL pas foto (/api/uploads/... / https://...)"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                            />
                            {isAdmin && cardForm.foto_siswa && (
                              <button
                                type="button"
                                onClick={() => setCardForm({ ...cardForm, foto_siswa: '' })}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 hover:text-red-800"
                              >
                                <X className="w-3 h-3" />
                                <span>Hapus Pas Foto</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Pemberian Sesi Ujian
                        </label>
                        <select
                          disabled={!isAdmin}
                          value={cardForm.session_id}
                          onChange={(e) => {
                            const nextSessId = e.target.value;
                            const chosen = sessionsList.find(
                              (s) => String(s.id) === nextSessId
                            );
                            setCardForm((prev) => ({
                              ...prev,
                              session_id: nextSessId,
                              ruang_ujian:
                                !prev.ruang_ujian && chosen?.ruang
                                  ? chosen.ruang
                                  : prev.ruang_ujian,
                            }));
                          }}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        >
                          <option value="">Belum Ditetapkan</option>
                          {sessionsList.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.kode_sesi} — {s.nama_sesi} ({s.jam_mulai}–{s.jam_selesai})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Ruang Ujian
                          </label>
                          <input
                            type="text"
                            disabled={!isAdmin}
                            value={cardForm.ruang_ujian}
                            onChange={(e) =>
                              setCardForm({ ...cardForm, ruang_ujian: e.target.value })
                            }
                            placeholder="Ruang Lab CBT 1"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Nomor Meja / PC
                          </label>
                          <input
                            type="text"
                            disabled={!isAdmin}
                            value={cardForm.nomor_meja}
                            onChange={(e) =>
                              setCardForm({ ...cardForm, nomor_meja: e.target.value })
                            }
                            placeholder="PC-01"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Status Kartu Ujian
                        </label>
                        <select
                          disabled={!isAdmin}
                          value={cardForm.status_kartu}
                          onChange={(e) =>
                            setCardForm({
                              ...cardForm,
                              status_kartu: e.target.value as 'aktif' | 'ditangguhkan',
                            })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        >
                          <option value="aktif">Aktif (Diizinkan Mengikuti Ujian)</option>
                          <option value="ditangguhkan">
                            Ditangguhkan (Blokir Mulai Ujian Baru)
                          </option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Catatan Kartu
                        </label>
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={cardForm.catatan}
                          onChange={(e) => setCardForm({ ...cardForm, catatan: e.target.value })}
                          placeholder="Harap membawa kartu ujian saat pelaksanaan..."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                        />
                      </div>

                      {isAdmin && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          {editingCard && (
                            <button
                              type="button"
                              onClick={resetCardForm}
                              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                            >
                              Batal
                            </button>
                          )}
                          <button
                            type="submit"
                            disabled={!editingCard && !cardForm.user_id}
                            className="flex-1 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg"
                          >
                            {editingCard ? 'Simpan Perubahan Kartu' : 'Terbitkan Kartu Ujian'}
                          </button>
                        </div>
                      )}
                    </form>
                  </section>

                  <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            Daftar Kartu Ujian Siswa
                          </h3>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {filteredCards.length} dari {examCards.length} kartu diterbitkan
                          </p>
                        </div>
                        <div className="relative w-full sm:w-56">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={cardSearch}
                            onChange={(e) => setCardSearch(e.target.value)}
                            placeholder="Cari nomor peserta / nama..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['ALL', 'Paket A', 'Paket B', 'Paket C'] as const).map((pkg) => (
                          <button
                            key={pkg}
                            type="button"
                            onClick={() => setCardPaketFilter(pkg)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                              cardPaketFilter === pkg
                                ? 'bg-sky-600 text-white border-sky-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {pkg === 'ALL' ? 'Semua Paket' : pkg}
                          </button>
                        ))}
                      </div>
                    </div>

                    {filteredCards.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        Belum ada kartu ujian siswa pada filter ini.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                            <tr>
                              <th className="px-5 py-3 font-medium">Foto &amp; Peserta</th>
                              <th className="px-5 py-3 font-medium">Sesi Ujian</th>
                              <th className="px-5 py-3 font-medium">Ruang &amp; Meja</th>
                              <th className="px-5 py-3 font-medium">Status</th>
                              <th className="px-5 py-3 font-medium text-right">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredCards.map((c) => (
                              <tr key={c.id} className="hover:bg-slate-50/70">
                                <td className="px-5 py-3">
                                  <div className="flex items-center gap-3">
                                    <div className="w-10 aspect-[3/4] shrink-0 rounded border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center text-[10px] font-semibold text-slate-400">
                                      {c.foto_siswa ? (
                                        <img
                                          src={c.foto_siswa}
                                          alt={c.nama_siswa}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <span>3×4</span>
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-mono text-xs font-semibold text-slate-900">
                                        {c.nomor_peserta}
                                      </div>
                                      <div className="font-medium text-slate-900">
                                        {c.nama_siswa}
                                      </div>
                                      <div className="text-xs text-slate-500">
                                        <span className="font-medium text-sky-800">
                                          {c.paket || c.kelas_program}
                                        </span>{' '}
                                        · {c.username}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-5 py-3 text-xs">
                                  {c.nama_sesi ? (
                                    <div>
                                      <div className="font-medium text-sky-800">{c.nama_sesi}</div>
                                      <div className="text-slate-500 font-mono tabular-nums">
                                        {c.jam_mulai}–{c.jam_selesai}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">Belum ditetapkan</span>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-xs text-slate-700">
                                  <div>{c.ruang_ujian || c.sesi_ruang || '—'}</div>
                                  {c.nomor_meja && (
                                    <div className="font-mono text-slate-500">{c.nomor_meja}</div>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-xs font-medium">
                                  {c.status_kartu === 'aktif' ? (
                                    <span className="text-emerald-700">Aktif</span>
                                  ) : (
                                    <span className="text-red-700">Ditangguhkan</span>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap space-x-2.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPrintableCardsPaket('ALL');
                                      setPrintableCardsSubset([c]);
                                    }}
                                    className="text-xs font-medium text-sky-700 hover:text-sky-900"
                                  >
                                    Cetak
                                  </button>
                                  {isAdmin && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => startEditCard(c)}
                                        className="text-xs font-medium text-slate-600 hover:text-slate-900"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setConfirmAction({
                                            title: 'Hapus Kartu Ujian Siswa?',
                                            message: `Kartu peserta ${c.nomor_peserta} milik ${c.nama_siswa} akan dihapus.`,
                                            onConfirm: async () => {
                                              await apiRequest(`/api/admin/exam-cards/${c.id}`, {
                                                method: 'DELETE',
                                                token,
                                              });
                                              showToast('Kartu ujian siswa dihapus.');
                                              await loadCoreData();
                                            },
                                          })
                                        }
                                        className="text-xs font-medium text-red-600 hover:text-red-800"
                                      >
                                        Hapus
                                      </button>
                                    </>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </div>
              </div>
            ) : (
              /* SUB-TAB: SKEMA SQL & PHP */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <FolderTree className="w-4 h-4 text-sky-600" />
                    <span>Struktur Proyek PHP & MySQL</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Referensi lengkap skema MySQL dan modul PHP Native PDO dengan prepared statements.
                  </p>

                  <div className="mt-4 space-y-1">
                    {phpFiles.map((file) => (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => setSelectedPhpPath(file.path)}
                        className={`w-full text-left px-3 py-2.5 rounded-lg text-xs transition-colors ${
                          activePhpFile?.path === file.path
                            ? 'bg-sky-50 text-sky-900 font-semibold border border-sky-200'
                            : 'text-slate-700 hover:bg-slate-50 border border-transparent'
                        }`}
                      >
                        <div className="font-mono">{file.path}</div>
                        <div className="text-slate-500 font-normal mt-0.5">{file.label}</div>
                      </button>
                    ))}
                  </div>
                </aside>

                <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  {activePhpFile && (
                    <>
                      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
                        <div>
                          <div className="text-sm font-mono font-semibold text-slate-900">
                            {activePhpFile.path}
                          </div>
                          <div className="text-xs text-slate-500">{activePhpFile.label}</div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyFile(activePhpFile)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                          >
                            {copiedPath === activePhpFile.path ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Salin Kode</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSql(activePhpFile)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Unduh Berkas</span>
                          </button>
                        </div>
                      </div>
                      <pre className="p-5 text-xs font-mono text-slate-800 bg-slate-50/40 overflow-x-auto leading-relaxed max-h-[600px]">
                        <code>{activePhpFile.content}</code>
                      </pre>
                    </>
                  )}
                </section>
              </div>
            )}
          </div>
        )}
      </main>

      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-lg">
            <h2 className="text-lg font-semibold text-slate-900">{confirmAction.title}</h2>
            <p className="mt-2 text-sm text-slate-600">{confirmAction.message}</p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmAction.onConfirm;
                  setConfirmAction(null);
                  try {
                    await fn();
                  } catch (err) {
                    setBannerError(err instanceof Error ? err.message : 'Operasi gagal.');
                  }
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                Ya, Lanjutkan
              </button>
            </div>
          </div>
        </div>
      )}

      {showPrintableSchedule && (
        <PrintableScheduleModal
          exams={exams}
          sessions={sessionsList}
          initialAudience="panitia"
          allowSwitchAudience={true}
          onClose={() => setShowPrintableSchedule(false)}
        />
      )}

      {printableCardsSubset && (
        <PrintableExamCardsModal
          cards={printableCardsSubset}
          initialPaketFilter={printableCardsPaket}
          onClose={() => setPrintableCardsSubset(null)}
        />
      )}
    </div>
  );
}
