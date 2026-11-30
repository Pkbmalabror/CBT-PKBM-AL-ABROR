import React, { useState } from 'react';
import { Printer, Users, GraduationCap, X } from 'lucide-react';
import { formatDateTimeId } from '../lib/api';
import type { ExamSessionConfig, StudentParticipantCard } from '../types';

export interface PrintableExamItem {
  id: number;
  nama_mapel: string;
  judul_ujian: string;
  durasi_menit: number;
  waktu_mulai: string;
  waktu_selesai: string;
  jumlah_soal?: number;
  nama_sesi?: string | null;
  sesi_jam_mulai?: string | null;
  sesi_jam_selesai?: string | null;
  sesi_ruang?: string | null;
  target_paket?: string;
  daftar_pengawas?: string | null;
}

interface PrintableScheduleModalProps {
  exams: PrintableExamItem[];
  sessions?: ExamSessionConfig[];
  initialAudience?: 'siswa' | 'panitia';
  allowSwitchAudience?: boolean;
  studentCard?: StudentParticipantCard | null;
  studentName?: string;
  studentUsername?: string;
  onClose: () => void;
}

export function PrintableScheduleModal({
  exams,
  sessions = [],
  initialAudience = 'siswa',
  allowSwitchAudience = true,
  studentCard = null,
  studentName,
  studentUsername,
  onClose,
}: PrintableScheduleModalProps) {
  const [audience, setAudience] = useState<'siswa' | 'panitia'>(initialAudience);
  const printedAt = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-4 sm:p-8 print:static print:inset-auto print:bg-white print:p-0 print:overflow-visible"
    >
      {/* Toolbar (hidden when printing) */}
      <div className="max-w-4xl mx-auto mb-4 bg-white border border-slate-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-900 mr-2">
            Pratinjau Cetak Jadwal Ujian
          </span>
          {allowSwitchAudience && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setAudience('siswa')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  audience === 'siswa'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>Pegangan Siswa</span>
              </button>
              <button
                type="button"
                onClick={() => setAudience('panitia')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  audience === 'panitia'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Pegangan Panitia</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak / Simpan PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            <X className="w-3.5 h-3.5" />
            <span>Tutup</span>
          </button>
        </div>
      </div>

      {/* Printable Sheet */}
      <div className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-slate-900 print:max-w-none print:border-0 print:rounded-none print:p-6">
        <header className="border-b-2 border-slate-900 pb-4 flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Pusat Kegiatan Belajar Masyarakat
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 mt-0.5">
              PKBM AL-ABROR PALMERAH
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              {audience === 'siswa'
                ? 'Jadwal Resmi Ujian Berbasis Komputer (CBT) — Pegangan Peserta Didik'
                : 'Jadwal Pelaksanaan Ujian & Penugasan Pengawas — Pegangan Panitia'}
            </p>
          </div>
          <div className="text-right text-xs text-slate-600 tabular-nums shrink-0">
            <div>Dicetak: {printedAt}</div>
            <div className="font-semibold text-slate-800 mt-0.5">
              {audience === 'siswa' ? 'DOKUMEN SISWA' : 'DOKUMEN PANITIA'}
            </div>
          </div>
        </header>

        {audience === 'siswa' && (studentCard || studentName) && (
          <section className="mt-5 p-4 bg-slate-50 border border-slate-300 rounded-lg grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-slate-500">Nama Peserta</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {studentCard?.nama_siswa || studentName}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Nomor Peserta / Login</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5">
                {studentCard?.nomor_peserta || studentUsername || '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Sesi Ujian</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {studentCard?.nama_sesi
                  ? `${studentCard.nama_sesi} (${studentCard.jam_mulai}–${studentCard.jam_selesai})`
                  : 'Mengikuti Jadwal Umum'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Ruang & Komputer</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {studentCard?.ruang_ujian || studentCard?.sesi_ruang || '—'}
                {studentCard?.nomor_meja ? ` · ${studentCard.nomor_meja}` : ''}
              </div>
            </div>
          </section>
        )}

        <section className="mt-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">
            Daftar Jadwal Pelaksanaan Ujian ({exams.length} Mata Ujian)
          </h2>
          <table className="w-full text-left text-xs border-collapse border border-slate-300">
            <thead className="bg-slate-100 text-slate-800">
              <tr>
                <th className="border border-slate-300 px-3 py-2 font-semibold w-10 text-center">
                  No
                </th>
                <th className="border border-slate-300 px-3 py-2 font-semibold">
                  Mata Pelajaran & Judul Ujian
                </th>
                <th className="border border-slate-300 px-3 py-2 font-semibold">
                  Rentang Jadwal Aktif
                </th>
                <th className="border border-slate-300 px-3 py-2 font-semibold w-20 text-center">
                  Durasi
                </th>
                <th className="border border-slate-300 px-3 py-2 font-semibold">Sesi</th>
                {audience === 'panitia' && (
                  <>
                    <th className="border border-slate-300 px-3 py-2 font-semibold w-16 text-center">
                      Soal
                    </th>
                    <th className="border border-slate-300 px-3 py-2 font-semibold">
                      Pengawas Ujian
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {exams.length === 0 ? (
                <tr>
                  <td
                    colSpan={audience === 'panitia' ? 7 : 5}
                    className="border border-slate-300 px-4 py-6 text-center text-slate-500"
                  >
                    Belum ada jadwal ujian yang terdaftar.
                  </td>
                </tr>
              ) : (
                exams.map((ex, idx) => (
                  <tr key={ex.id}>
                    <td className="border border-slate-300 px-3 py-2 text-center font-mono tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-300 px-3 py-2">
                      <div className="font-semibold text-slate-900">{ex.judul_ujian}</div>
                      <div className="text-slate-600">
                        {ex.nama_mapel}
                        {ex.target_paket && (
                          <>
                            {' · '}
                            <span className="font-medium">
                              {ex.target_paket === 'ALL' ? 'Semua Paket' : ex.target_paket}
                            </span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="border border-slate-300 px-3 py-2 tabular-nums">
                      <div>Mulai: {formatDateTimeId(ex.waktu_mulai)}</div>
                      <div>Selesai: {formatDateTimeId(ex.waktu_selesai)}</div>
                    </td>
                    <td className="border border-slate-300 px-3 py-2 text-center font-mono tabular-nums">
                      {ex.durasi_menit} mnt
                    </td>
                    <td className="border border-slate-300 px-3 py-2">
                      {ex.nama_sesi ? (
                        <div>
                          <div className="font-medium">{ex.nama_sesi}</div>
                          {ex.sesi_jam_mulai && (
                            <div className="text-slate-600 tabular-nums">
                              {ex.sesi_jam_mulai}–{ex.sesi_jam_selesai}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500">Semua Sesi</span>
                      )}
                    </td>
                    {audience === 'panitia' && (
                      <>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono tabular-nums">
                          {ex.jumlah_soal ?? 0}
                        </td>
                        <td className="border border-slate-300 px-3 py-2">
                          {ex.daftar_pengawas || 'Belum ditugaskan'}
                        </td>
                      </>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>

        {sessions.length > 0 && (
          <section className="mt-6 break-inside-avoid">
            <h2 className="text-sm font-semibold text-slate-900 mb-2">
              Pembagian Sesi & Ruang Pelaksanaan Ujian
            </h2>
            <table className="w-full text-left text-xs border-collapse border border-slate-300">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-3 py-1.5 font-semibold">Kode</th>
                  <th className="border border-slate-300 px-3 py-1.5 font-semibold">Nama Sesi</th>
                  <th className="border border-slate-300 px-3 py-1.5 font-semibold">Jam</th>
                  <th className="border border-slate-300 px-3 py-1.5 font-semibold">Ruang</th>
                  {audience === 'panitia' && (
                    <th className="border border-slate-300 px-3 py-1.5 font-semibold text-center">
                      Peserta / Kuota
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {sessions
                  .filter((s) => Boolean(s.is_active))
                  .map((s) => (
                    <tr key={s.id}>
                      <td className="border border-slate-300 px-3 py-1.5 font-mono">{s.kode_sesi}</td>
                      <td className="border border-slate-300 px-3 py-1.5 font-medium">{s.nama_sesi}</td>
                      <td className="border border-slate-300 px-3 py-1.5 font-mono tabular-nums">
                        {s.jam_mulai} – {s.jam_selesai}
                      </td>
                      <td className="border border-slate-300 px-3 py-1.5">{s.ruang || '—'}</td>
                      {audience === 'panitia' && (
                        <td className="border border-slate-300 px-3 py-1.5 text-center font-mono tabular-nums">
                          {s.jumlah_peserta ?? 0} / {s.kuota}
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>
        )}

        {audience === 'siswa' ? (
          <section className="mt-6 pt-4 border-t border-slate-200 text-xs text-slate-700 space-y-1 break-inside-avoid">
            <div className="font-semibold text-slate-900">Tata Tertib Peserta Ujian:</div>
            <p>1. Peserta wajib hadir dan masuk ke sistem 15 menit sebelum sesi dimulai.</p>
            <p>2. Peserta menjaga fokus pada layar ujian; perpindahan tab tercatat otomatis oleh pengawas.</p>
            <p>3. Jawaban tersimpan otomatis dan ujian dikumpulkan otomatis ketika waktu berakhir.</p>
          </section>
        ) : (
          <footer className="mt-10 flex justify-end break-inside-avoid">
            <div className="text-xs text-center w-56">
              <div>Palmerah, {printedAt}</div>
              <div className="font-semibold mt-1">Ketua Panitia Ujian</div>
              <div className="h-16" />
              <div className="border-t border-slate-400 pt-1 font-medium">
                Admin / Panitia PKBM Al-Abror
              </div>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}

interface PrintableExamCardsModalProps {
  cards: StudentParticipantCard[];
  initialPaketFilter?: 'ALL' | 'Paket A' | 'Paket B' | 'Paket C';
  onClose: () => void;
}

export function PrintableExamCardsModal({
  cards,
  initialPaketFilter = 'ALL',
  onClose,
}: PrintableExamCardsModalProps) {
  const [paketFilter, setPaketFilter] = useState<'ALL' | 'Paket A' | 'Paket B' | 'Paket C'>(
    initialPaketFilter
  );
  const printedAt = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const visibleCards =
    paketFilter === 'ALL'
      ? cards
      : cards.filter(
          (c) => (c.paket || c.kelas_program) === paketFilter || c.kelas_program === paketFilter
        );

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-4 sm:p-8 print:static print:inset-auto print:bg-white print:p-0 print:overflow-visible"
    >
      <div className="max-w-5xl mx-auto mb-4 bg-white border border-slate-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs font-semibold text-slate-900 tabular-nums">
            Pratinjau Cetak Kartu Ujian Siswa ({visibleCards.length} kartu)
          </div>
          {cards.length > 1 && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['ALL', 'Paket A', 'Paket B', 'Paket C'] as const).map((pkt) => (
                <button
                  key={pkt}
                  type="button"
                  onClick={() => setPaketFilter(pkt)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    paketFilter === pkt
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pkt === 'ALL' ? 'Semua Paket' : pkt}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={visibleCards.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak Kartu / Simpan PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            <X className="w-3.5 h-3.5" />
            <span>Tutup</span>
          </button>
        </div>
      </div>

      {visibleCards.length === 0 ? (
        <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Tidak ada kartu ujian siswa untuk filter {paketFilter}.
        </div>
      ) : (
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-5 print:max-w-none print:grid-cols-2 print:gap-4">
          {visibleCards.map((card) => (
            <article
              key={card.id}
              className="bg-white border-2 border-slate-800 rounded-xl p-5 text-slate-900 break-inside-avoid print:rounded-lg"
            >
              <div className="border-b-2 border-slate-800 pb-2.5 flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    PKBM AL-ABROR PALMERAH
                  </div>
                  <h2 className="text-sm font-bold text-slate-900">
                    KARTU PESERTA UJIAN CBT
                  </h2>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-500">Nomor Peserta</div>
                  <div className="text-xs font-mono font-bold text-slate-900">
                    {card.nomor_peserta}
                  </div>
                </div>
              </div>

              <div className="mt-3.5 flex items-start gap-4">
                {/* Pas Foto Siswa 3x4 */}
                <div className="w-20 sm:w-24 aspect-[3/4] shrink-0 border-2 border-slate-400 rounded-md bg-slate-50 overflow-hidden flex flex-col items-center justify-center text-center">
                  {card.foto_siswa ? (
                    <img
                      src={card.foto_siswa}
                      alt={`Foto ${card.nama_siswa}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="px-1.5 text-[10px] text-slate-400 leading-tight">
                      <div className="font-semibold text-slate-500">PAS FOTO</div>
                      <div className="mt-0.5">3 × 4</div>
                    </div>
                  )}
                </div>

                <dl className="flex-1 min-w-0 space-y-1 text-xs">
                  <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                    <dt className="text-slate-500 shrink-0">Nama Siswa</dt>
                    <dd className="font-semibold text-slate-900 text-right truncate">
                      {card.nama_siswa}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                    <dt className="text-slate-500 shrink-0">Program / Paket</dt>
                    <dd className="font-semibold text-sky-800 text-right">
                      {card.paket || card.kelas_program}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                    <dt className="text-slate-500 shrink-0">NISN / Login</dt>
                    <dd className="font-mono text-slate-900 text-right truncate">
                      {card.nisn ? `${card.nisn} · ` : ''}
                      {card.username}
                    </dd>
                  </div>
                  {(card.tempat_lahir || card.tanggal_lahir) && (
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                      <dt className="text-slate-500 shrink-0">TTL</dt>
                      <dd className="text-slate-800 text-right truncate">
                        {[card.tempat_lahir, card.tanggal_lahir].filter(Boolean).join(', ')}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                    <dt className="text-slate-500 shrink-0">Sesi Ujian</dt>
                    <dd className="font-semibold text-slate-900 text-right">
                      {card.nama_sesi
                        ? `${card.nama_sesi} (${card.jam_mulai}–${card.jam_selesai})`
                        : 'Belum Ditetapkan'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                    <dt className="text-slate-500 shrink-0">Ruang & Meja</dt>
                    <dd className="font-medium text-slate-900 text-right">
                      {card.ruang_ujian || card.sesi_ruang || '—'}
                      {card.nomor_meja ? ` · ${card.nomor_meja}` : ''}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 shrink-0">Status</dt>
                    <dd
                      className={`font-semibold text-right ${
                        card.status_kartu === 'aktif' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {card.status_kartu === 'aktif' ? 'Aktif Mengikuti Ujian' : 'Ditangguhkan'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-200 flex items-end justify-between gap-3 text-[11px]">
                <div className="text-slate-600 max-w-[60%]">
                  {card.catatan || 'Harap membawa kartu peserta ini saat pelaksanaan ujian.'}
                </div>
                <div className="text-center shrink-0">
                  <div className="text-slate-500">Palmerah, {printedAt}</div>
                  <div className="h-7" />
                  <div className="font-semibold border-t border-slate-400 pt-0.5 px-2">
                    Panitia CBT
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
