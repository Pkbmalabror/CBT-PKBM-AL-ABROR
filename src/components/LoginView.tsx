import React, { useState } from 'react';
import { ArrowRight, BookOpenCheck, Eye, EyeOff, Lock, User as UserIcon } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { User } from '../types';

interface LoginViewProps {
  onSuccess: (token: string, user: User) => void;
}

export function LoginView({ onSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      onSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat masuk ke akun.');
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(role: 'admin' | 'guru' | 'pengawas' | 'siswa') {
    setError(null);
    if (role === 'admin') {
      setUsername('admin');
      setPassword('admin123');
    } else if (role === 'guru') {
      setUsername('guru');
      setPassword('guru123');
    } else if (role === 'pengawas') {
      setUsername('pengawas');
      setPassword('pengawas123');
    } else {
      setUsername('siswa');
      setPassword('siswa123');
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            PKBM AL-ABROR PALMERAH
          </span>
          <span className="text-xs text-slate-500 hidden sm:inline whitespace-nowrap shrink-0">
            Aplikasi Ujian Online
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:px-6 lg:px-8">
        <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-8 sm:p-10 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 mb-3">
                <BookOpenCheck className="w-4 h-4 text-sky-600" />
                <span>Portal Evaluasi Akademik</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight text-balance">
                Masuk ke Ruang Ujian
              </h1>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Gunakan akun yang telah didaftarkan oleh Admin atau Guru untuk mengelola bank soal maupun mengikuti ujian sesuai jadwal.
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-5 px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="username" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Username
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Masukkan username"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="password" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi"
                      className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 px-5 py-2.5 bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <span>{loading ? 'Memproses...' : 'Masuk ke Sistem'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <p className="mt-4 text-xs text-slate-500">
                Belum memiliki akun siswa? Hubungi Admin atau Guru untuk pendaftaran akun melalui halaman Pengaturan Admin.
              </p>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500 mb-3">
                Akses Cepat Akun Demo Awal
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => fillDemo('admin')}
                  className="text-left px-3.5 py-2.5 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors"
                >
                  <div className="text-xs font-semibold text-slate-900">Akun Admin</div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">admin / admin123</div>
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('guru')}
                  className="text-left px-3.5 py-2.5 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors"
                >
                  <div className="text-xs font-semibold text-slate-900">Akun Guru</div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">guru / guru123</div>
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('pengawas')}
                  className="text-left px-3.5 py-2.5 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors"
                >
                  <div className="text-xs font-semibold text-slate-900">Akun Pengawas</div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">pengawas / pengawas123</div>
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('siswa')}
                  className="text-left px-3.5 py-2.5 border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 rounded-lg transition-colors"
                >
                  <div className="text-xs font-semibold text-slate-900">Akun Siswa</div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">siswa / siswa123</div>
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 relative min-h-[280px] lg:min-h-full bg-slate-900">
            <img
              src="/src/assets/images/login_exam_hall_1795831820025.jpg"
              alt="Suasana ruang ujian akademik yang tenang"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-900/35 to-transparent flex flex-col justify-end p-8">
              <p className="text-white text-lg font-medium leading-snug max-w-md text-balance">
                Evaluasi daring yang tertib dengan pengacakan soal otomatis, sinkronisasi waktu server, dan rekap nilai instan.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-200">
                <span>Auto-save jawaban</span>
                <span aria-hidden="true">·</span>
                <span>Validasi timer server</span>
                <span aria-hidden="true">·</span>
                <span>Ekspor CSV Excel</span>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
