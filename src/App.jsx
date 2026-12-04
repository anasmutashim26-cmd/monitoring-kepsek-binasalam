import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck, Users, Cloud, CloudOff, RefreshCw, LogOut,
  Search, Award, Trash2, Sparkles, Lock, Mail, User,
  ChevronRight, Eye, EyeOff, CalendarCheck, Printer,
  FileSpreadsheet, Clock, CheckCircle2, BarChart3, BookOpen, Layers
} from 'lucide-react';
import {
  initGoogleAuth,
  fetchUserProfile,
  findDatabaseFile,
  loadDatabaseFromDrive,
  createDatabaseInDrive,
  saveDatabaseToDrive
} from './services/googleDrive';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const PESANTREN_NAME = 'Pesantren Bina Salam Hidayatullah';

const PREDIKAT_BADGE = {
  Mumtaz: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'Jayyid Jiddan': 'bg-sky-100 text-sky-800 border-sky-200',
  Jayyid: 'bg-amber-100 text-amber-800 border-amber-200',
  Maqbul: 'bg-rose-100 text-rose-800 border-rose-200',
};

const ATTENDANCE_STATUS = [
  { value: 'Hadir', label: 'Hadir Mengampu', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  { value: 'Badal', label: 'Diganti / Badal', badge: 'bg-sky-100 text-sky-800 border-sky-200' },
  { value: 'Izin', label: 'Izin', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  { value: 'Sakit', label: 'Sakit', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
];

function mergeCollections(localArr = [], cloudArr = [], sortByDate = false) {
  const map = new Map();
  cloudArr.forEach((item) => {
    if (item && item.id) map.set(item.id, item);
  });
  localArr.forEach((item) => {
    if (item && item.id) map.set(item.id, item);
  });
  const merged = Array.from(map.values());
  if (sortByDate) {
    merged.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
  return merged;
}

export default function App() {
  // --- STATE LOGIN KEPALA SEKOLAH ---
  const [principalUser, setPrincipalUser] = useState(null);
  const [authMode, setAuthMode] = useState('login');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authForm, setAuthForm] = useState({
    name: '',
    email: '',
    password: ''
  });

  // --- STATE GOOGLE DRIVE SYNC ---
  const [driveToken, setDriveToken] = useState(null);
  const [driveFileId, setDriveFileId] = useState(null);
  const [syncStatus, setSyncStatus] = useState('disconnected');
  const [lastSynced, setLastSynced] = useState(null);
  const [tokenClient, setTokenClient] = useState(null);

  // --- STATE DATA TERPUSAT ---
  const [students, setStudents] = useState([]);
  const [records, setRecords] = useState([]);
  const [attendances, setAttendances] = useState([]);
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'santri' | 'pengampu' | 'laporan'

  // --- STATE FILTER ---
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedHalaqah, setSelectedHalaqah] = useState('Semua');
  const firstDayOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];
  const todayStr = new Date().toISOString().split('T')[0];
  const [reportStartDate, setReportStartDate] = useState(firstDayOfMonth);
  const [reportEndDate, setReportEndDate] = useState(todayStr);

  // --- STATE FORM PENGAMATAN PENGAMPU HALAQAH ---
  const [attendanceForm, setAttendanceForm] = useState({
    ustadzName: '',
    halaqah: 'Halaqah Abu Bakar',
    date: todayStr,
    session: 'Ba\'da Subuh',
    status: 'Hadir',
    substituteName: '',
    notes: ''
  });

  useEffect(() => {
    const savedSession = localStorage.getItem('kepsek_active_session');
    if (savedSession) {
      const parsed = JSON.parse(savedSession);
      setPrincipalUser(parsed);
      loadLocalCache();
    }
  }, []);

  useEffect(() => {
    const initGsi = () => {
      if (window.google && GOOGLE_CLIENT_ID) {
        const client = initGoogleAuth(GOOGLE_CLIENT_ID, async (tokenResponse) => {
          if (tokenResponse && tokenResponse.access_token) {
            await handleDriveConnected(tokenResponse.access_token);
          }
        });
        setTokenClient(client);
      }
    };
    const timer = setTimeout(initGsi, 800);
    return () => clearTimeout(timer);
  }, [principalUser, students, records, attendances]);

  const loadLocalCache = () => {
    const raw = localStorage.getItem('kepsek_cached_db');
    if (raw) {
      const parsed = JSON.parse(raw);
      setStudents(parsed.students || []);
      setRecords(parsed.records || []);
      setAttendances(parsed.attendances || []);
    }
  };

  const saveLocalCache = (st, rec, att) => {
    localStorage.setItem(
      'kepsek_cached_db',
      JSON.stringify({
        institution: PESANTREN_NAME,
        updatedAt: new Date().toISOString(),
        students: st,
        records: rec,
        attendances: att
      })
    );
  };

  // --- SINKRONISASI DARI & KE GOOGLE DRIVE PESANTREN ---
  const triggerConnectDrive = () => {
    if (!GOOGLE_CLIENT_ID) {
      alert('VITE_GOOGLE_CLIENT_ID belum diatur di Vercel Environment Variables.');
      return;
    }
    if (tokenClient) {
      tokenClient.requestAccessToken({ prompt: 'consent' });
    } else {
      alert('Layanan Google sedang dimuat, klik sekali lagi.');
    }
  };

  const handleDriveConnected = async (accessToken) => {
    try {
      setSyncStatus('syncing');
      setDriveToken(accessToken);
      await fetchUserProfile(accessToken);

      const existingFile = await findDatabaseFile(accessToken);
      if (existingFile) {
        setDriveFileId(existingFile.id);
        const cloudData = await loadDatabaseFromDrive(accessToken, existingFile.id);

        const mergedStudents = mergeCollections(students, cloudData.students || [], false);
        const mergedRecords = mergeCollections(records, cloudData.records || [], true);
        const mergedAttendances = mergeCollections(attendances, cloudData.attendances || [], true);

        setStudents(mergedStudents);
        setRecords(mergedRecords);
        setAttendances(mergedAttendances);
        saveLocalCache(mergedStudents, mergedRecords, mergedAttendances);

        await saveDatabaseToDrive(accessToken, existingFile.id, {
          ...cloudData,
          institution: PESANTREN_NAME,
          updatedAt: new Date().toISOString(),
          students: mergedStudents,
          records: mergedRecords,
          attendances: mergedAttendances
        });
      } else {
        const created = await createDatabaseInDrive(accessToken, {
          institution: PESANTREN_NAME,
          updatedAt: new Date().toISOString(),
          students,
          records,
          attendances
        });
        setDriveFileId(created.id);
      }

      setSyncStatus('synced');
      setLastSynced(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      console.error(err);
      setSyncStatus('error');
    }
  };

  const pullLatestFromDrive = async () => {
    if (!driveToken || !driveFileId) {
      triggerConnectDrive();
      return;
    }
    try {
      setSyncStatus('syncing');
      const cloudData = await loadDatabaseFromDrive(driveToken, driveFileId);
      const mergedStudents = mergeCollections(students, cloudData.students || [], false);
      const mergedRecords = mergeCollections(records, cloudData.records || [], true);
      const mergedAttendances = mergeCollections(attendances, cloudData.attendances || [], true);

      setStudents(mergedStudents);
      setRecords(mergedRecords);
      setAttendances(mergedAttendances);
      saveLocalCache(mergedStudents, mergedRecords, mergedAttendances);

      setSyncStatus('synced');
      setLastSynced(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      console.error(err);
      setSyncStatus('error');
    }
  };

  const pushAttendancesToDrive = async (updatedAttendances) => {
    saveLocalCache(students, records, updatedAttendances);
    if (!driveToken || !driveFileId) return;
    try {
      setSyncStatus('syncing');
      const cloudData = await loadDatabaseFromDrive(driveToken, driveFileId);
      const latestStudents = mergeCollections(students, cloudData.students || [], false);
      const latestRecords = mergeCollections(records, cloudData.records || [], true);

      setStudents(latestStudents);
      setRecords(latestRecords);
      saveLocalCache(latestStudents, latestRecords, updatedAttendances);

      await saveDatabaseToDrive(driveToken, driveFileId, {
        ...cloudData,
        institution: PESANTREN_NAME,
        updatedAt: new Date().toISOString(),
        students: latestStudents,
        records: latestRecords,
        attendances: updatedAttendances
      });

      setSyncStatus('synced');
      setLastSynced(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      console.error(err);
      setSyncStatus('error');
    }
  };

  // --- HANDLER AUTH KEPALA SEKOLAH ---
  const handleAuthSubmit = (e) => {
    e.preventDefault();
    setAuthError('');
    const usersList = JSON.parse(localStorage.getItem('kepsek_registered_users') || '[]');
    const cleanEmail = authForm.email.toLowerCase().trim();

    if (authMode === 'register') {
      if (!authForm.name.trim() || !cleanEmail || !authForm.password) {
        setAuthError('Harap lengkapi seluruh data akun Kepala Sekolah.');
        return;
      }
      if (authForm.password.length < 6) {
        setAuthError('Kata sandi minimal 6 karakter.');
        return;
      }
      if (usersList.some((u) => u.email === cleanEmail)) {
        setAuthError('Email sudah terdaftar. Silakan masuk.');
        return;
      }
      const newUser = {
        id: Date.now().toString(),
        name: authForm.name.trim(),
        email: cleanEmail,
        password: authForm.password
      };
      localStorage.setItem('kepsek_registered_users', JSON.stringify([...usersList, newUser]));
      localStorage.setItem('kepsek_active_session', JSON.stringify(newUser));
      setPrincipalUser(newUser);
    } else {
      const matched = usersList.find((u) => u.email === cleanEmail && u.password === authForm.password);
      if (!matched) {
        setAuthError('Email atau kata sandi tidak cocok.');
        return;
      }
      localStorage.setItem('kepsek_active_session', JSON.stringify(matched));
      setPrincipalUser(matched);
      loadLocalCache();
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('kepsek_active_session');
    setPrincipalUser(null);
    setDriveToken(null);
    setDriveFileId(null);
    setSyncStatus('disconnected');
  };

  // --- HANDLER CATAT PENGAMATAN PENGAMPU ---
  const handleAddAttendance = async (e) => {
    e.preventDefault();
    if (!attendanceForm.ustadzName.trim()) return;

    const newAtt = {
      id: 'att_' + Date.now(),
      ...attendanceForm,
      ustadzName: attendanceForm.ustadzName.trim(),
      halaqah: attendanceForm.halaqah.trim() || 'Halaqah Umum',
      observerName: principalUser.name,
      createdAt: new Date().toISOString()
    };

    const updated = [newAtt, ...attendances];
    setAttendances(updated);
    setAttendanceForm((prev) => ({
      ...prev,
      substituteName: '',
      notes: ''
    }));
    await pushAttendancesToDrive(updated);
  };

  const handleDeleteAttendance = async (id) => {
    if (!window.confirm('Hapus catatan pengamatan ini?')) return;
    const updated = attendances.filter((a) => a.id !== id);
    setAttendances(updated);
    await pushAttendancesToDrive(updated);
  };

  const formatRecordDetail = (rec) => {
    if (rec.inputMode === 'page') {
      const count = rec.totalPagesSubmitted || (rec.pageTo - rec.pageFrom + 1);
      return `Juz ${rec.juz} • Hal. ${rec.pageFrom}${rec.pageTo > rec.pageFrom ? `–${rec.pageTo}` : ''} (${count} Hal.)`;
    }
    return `Juz ${rec.juz} • QS. ${rec.surahName} (${rec.ayahFrom}–${rec.ayahTo})`;
  };

  // --- EKSPOR EXCEL (CSV) RESMI ---
  const handleExportCSV = () => {
    const filteredRecs = records.filter((r) => r.date >= reportStartDate && r.date <= reportEndDate);
    const filteredAtts = attendances.filter((a) => a.date >= reportStartDate && a.date <= reportEndDate);

    let csv = `LAPORAN MONITORING TAHFIDZ & KINERJA PENGAMPU HALAQAH\n`;
    csv += `Lembaga:,${PESANTREN_NAME}\n`;
    csv += `Kepala Sekolah:,${principalUser.name}\n`;
    csv += `Periode:,${reportStartDate} s/d ${reportEndDate}\n\n`;

    csv += `BAGIAN 1: REKAP PERKEMBANGAN HAFALAN SELURUH SANTRI\n`;
    csv += `No,Nama Santri,NIS,Halaqah,Capaian Juz,Target Juz,Ziyadah (Periode),Murajaah (Periode),Setoran Terakhir\n`;
    students.forEach((st, idx) => {
      const stRecs = filteredRecs.filter((r) => r.studentId === st.id);
      const zCount = stRecs.filter((r) => r.type === 'Ziyadah').length;
      const mCount = stRecs.filter((r) => r.type !== 'Ziyadah').length;
      const latest = stRecs[0] ? `${stRecs[0].date} (${stRecs[0].type}: ${formatRecordDetail(stRecs[0])})` : '-';
      csv += `${idx + 1},"${st.name}","${st.nis || '-'}","${st.halaqah}",${st.completedJuz},${st.targetJuz},${zCount},${mCount},"${latest}"\n`;
    });

    csv += `\nBAGIAN 2: LOG PENGAMATAN KEHADIRAN USTADZ / PENGAMPU HALAQAH\n`;
    csv += `No,Tanggal,Sesi,Nama Ustadz / Pengampu,Halaqah,Status,Badal / Pengganti,Catatan Kepala Sekolah\n`;
    filteredAtts.forEach((att, idx) => {
      csv += `${idx + 1},${att.date},"${att.session}","${att.ustadzName}","${att.halaqah}","${att.status}","${att.substituteName || '-'}","${att.notes || '-'}"\n`;
    });

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Laporan-Kepsek-BinaSalam-${reportStartDate}-sd-${reportEndDate}.csv`;
    a.click();
  };

  // --- KALKULASI RINGKASAN LINTAS HALAQAH ---
  const stats = useMemo(() => {
    const todaySetoran = records.filter((r) => r.date === todayStr).length;
    const avgJuz =
      students.length > 0
        ? (students.reduce((acc, s) => acc + Number(s.completedJuz || 0), 0) / students.length).toFixed(1)
        : '0.0';
    const hadirCount = attendances.filter((a) => a.status === 'Hadir').length;
    const attendanceRate = attendances.length > 0 ? Math.round((hadirCount / attendances.length) * 100) : 100;
    return {
      totalStudents: students.length,
      todaySetoran,
      avgJuz,
      attendanceRate
    };
  }, [students, records, attendances, todayStr]);

  const halaqahBreakdown = useMemo(() => {
    const map = {};
    students.forEach((st) => {
      const h = st.halaqah || 'Umum';
      if (!map[h]) {
        map[h] = { halaqah: h, studentCount: 0, totalJuz: 0, setoranCount: 0 };
      }
      map[h].studentCount += 1;
      map[h].totalJuz += Number(st.completedJuz || 0);
      map[h].setoranCount += records.filter((r) => r.studentId === st.id).length;
    });
    return Object.values(map);
  }, [students, records]);

  // =========================================================================
  // TAMPILAN 1: LOGIN KHUSUS KEPALA SEKOLAH
  // =========================================================================
  if (!principalUser) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-emerald-950 to-slate-900 flex items-center justify-center p-4 font-['Plus_Jakarta_Sans']">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white rounded-3xl shadow-2xl overflow-hidden border border-amber-500/20">
          <div className="lg:col-span-5 bg-gradient-to-b from-slate-900 to-emerald-950 text-white p-8 lg:p-10 flex flex-col justify-between relative overflow-hidden">
            <div className="absolute -right-16 -top-16 w-64 h-64 bg-amber-500/15 rounded-full blur-3xl" />
            <div className="relative z-10">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold tracking-wide mb-5">
                <Sparkles className="w-3.5 h-3.5" />
                EXECUTIVE PORTAL
              </div>
              <p className="text-amber-400 font-bold text-xs uppercase tracking-widest mb-1">
                {PESANTREN_NAME}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-snug mb-3">
                Panel Pengawasan <span className="text-amber-400">Kepala Sekolah</span>
              </h1>
              <p className="text-slate-300 text-sm leading-relaxed">
                Aplikasi khusus pimpinan untuk memantau perkembangan hafalan seluruh santri lintas halaqah dan kedisiplinan pengampu.
              </p>
            </div>

            <div className="relative z-10 my-8 space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-emerald-900/80 text-amber-400 shrink-0">
                  <BarChart3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">Pantau Seluruh Halaqah Otomatis</h3>
                  <p className="text-xs text-slate-300/80 mt-0.5">
                    Terhubung langsung ke Google Drive Pesantren tanpa perlu meminta kiriman rekap manual dari ustadz.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-emerald-900/80 text-amber-400 shrink-0">
                  <CalendarCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">Evaluasi Kehadiran Pengampu</h3>
                  <p className="text-xs text-slate-300/80 mt-0.5">
                    Catatan kehadiran & pengganti (badal) ustadz hanya dapat dilihat dan dikelola oleh Kepala Sekolah.
                  </p>
                </div>
              </div>
            </div>

            <div className="relative z-10 pt-5 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>Akses Terbatas Pimpinan</span>
              <span className="font-['Amiri'] text-base text-amber-300">كُلُّكُمْ رَاعٍ</span>
            </div>
          </div>

          <div className="lg:col-span-7 p-8 lg:p-12 flex flex-col justify-center bg-white">
            <div className="max-w-md w-full mx-auto">
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl mb-7">
                <button
                  type="button"
                  onClick={() => { setAuthMode('login'); setAuthError(''); }}
                  className={`py-2.5 text-sm font-semibold rounded-lg transition cursor-pointer ${
                    authMode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Masuk Pimpinan
                </button>
                <button
                  type="button"
                  onClick={() => { setAuthMode('register'); setAuthError(''); }}
                  className={`py-2.5 text-sm font-semibold rounded-lg transition cursor-pointer ${
                    authMode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Daftar Akun Kepsek
                </button>
              </div>

              <h2 className="text-xl font-bold text-slate-900">
                {authMode === 'login' ? 'Login Kepala Sekolah' : 'Registrasi Kepala Sekolah'}
              </h2>
              <p className="text-xs text-slate-500 mt-1 mb-6">{PESANTREN_NAME}</p>

              {authError && (
                <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {authError}
                </div>
              )}

              <form onSubmit={handleAuthSubmit} className="space-y-4">
                {authMode === 'register' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1.5">
                      Nama Lengkap & Gelar Kepala Sekolah
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        required
                        placeholder="Contoh: Ustadz H. Abdullah, Lc."
                        value={authForm.name}
                        onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                        className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1.5">
                    Email Kepala Sekolah
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="email"
                      required
                      placeholder="kepsek@binasalam.id"
                      value={authForm.email}
                      onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      placeholder="Minimal 6 karakter"
                      value={authForm.password}
                      onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                      className="w-full pl-10 pr-11 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-3 text-slate-400"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full mt-2 py-3 px-4 bg-slate-900 hover:bg-emerald-950 text-white font-semibold text-sm rounded-xl shadow-lg flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {authMode === 'login' ? 'Buka Panel Pengawasan' : 'Simpan & Masuk'}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TAMPILAN 2: EXECUTIVE DASHBOARD KEPALA SEKOLAH
  // =========================================================================
  const halaqahList = ['Semua', ...new Set(students.map((s) => s.halaqah))];
  const filteredStudents = students.filter((s) => {
    const matchSearch = s.name.toLowerCase().includes(searchQuery.toLowerCase()) || (s.nis || '').includes(searchQuery);
    const matchHalaqah = selectedHalaqah === 'Semua' || s.halaqah === selectedHalaqah;
    return matchSearch && matchHalaqah;
  });

  const periodRecords = records.filter((r) => r.date >= reportStartDate && r.date <= reportEndDate);
  const periodAttendances = attendances.filter((a) => a.date >= reportStartDate && a.date <= reportEndDate);

  const ustadzSummaryList = useMemo(() => {
    const map = {};
    periodAttendances.forEach((att) => {
      const key = `${att.ustadzName}__${att.halaqah}`;
      if (!map[key]) {
        map[key] = { ustadzName: att.ustadzName, halaqah: att.halaqah, hadir: 0, badal: 0, izin: 0, sakit: 0, total: 0 };
      }
      map[key].total += 1;
      if (att.status === 'Hadir') map[key].hadir += 1;
      else if (att.status === 'Badal') map[key].badal += 1;
      else if (att.status === 'Izin') map[key].izin += 1;
      else if (att.status === 'Sakit') map[key].sakit += 1;
    });
    return Object.values(map);
  }, [periodAttendances]);

  return (
    <div className="min-h-screen bg-slate-50 font-['Plus_Jakarta_Sans'] text-slate-800 pb-20">
      {/* Header Pimpinan */}
      <header className="bg-slate-950 text-white sticky top-0 z-30 shadow-md border-b border-amber-500/25 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center text-slate-950 font-bold shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-sm sm:text-base leading-tight text-white">
                  {PESANTREN_NAME}
                </h1>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30">
                  PANEL KEPALA SEKOLAH
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Pimpinan: <span className="text-amber-300 font-medium">{principalUser.name}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {syncStatus === 'disconnected' ? (
              <button
                onClick={triggerConnectDrive}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow-sm cursor-pointer"
              >
                <CloudOff className="w-4 h-4" />
                <span>Hubungkan Drive Pesantren</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs">
                  <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-slate-200 hidden md:inline">
                    Terhubung {lastSynced ? `(${lastSynced})` : ''}
                  </span>
                </div>
                <button
                  onClick={pullLatestFromDrive}
                  title="Tarik Data Terbaru dari Semua Halaqah"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Perbarui Data</span>
                </button>
              </div>
            )}

            <button
              onClick={handleLogout}
              title="Keluar"
              className="p-2 rounded-xl bg-slate-900 hover:bg-rose-600 text-slate-300 hover:text-white transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="bg-slate-900/90 border-t border-slate-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex gap-1 overflow-x-auto">
            {[
              { id: 'overview', label: 'Ikhtisar Pesantren', icon: BarChart3 },
              { id: 'santri', label: 'Progres Seluruh Santri', icon: Users },
              { id: 'pengampu', label: 'Pengamatan Pengampu', icon: CalendarCheck },
              { id: 'laporan', label: 'Cetak & Rekap Resmi', icon: Award },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap transition cursor-pointer ${
                    active
                      ? 'border-amber-400 text-amber-300 bg-slate-950/60'
                      : 'border-transparent text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        {syncStatus === 'disconnected' && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-amber-950">
              <strong>Hubungkan Google Drive Pesantren:</strong> Klik tombol di samping dan masuk menggunakan akun Gmail Drive Tahfidz Pesantren agar seluruh setoran santri dari aplikasi para musyrif langsung tampil di sini.
            </div>
            <button
              onClick={triggerConnectDrive}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold cursor-pointer"
            >
              Sambungkan Sekarang
            </button>
          </div>
        )}

        {/* TAB 1: IKHTISAR PESANTREN & PERFORMA PER HALAQAH */}
        {activeTab === 'overview' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <p className="text-xs font-semibold text-slate-400 uppercase">Total Santri Tahfidz</p>
                <p className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">{stats.totalStudents}</p>
                <p className="text-xs text-emerald-700 font-medium mt-1">Tersebar di {halaqahBreakdown.length} halaqah</p>
              </div>
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <p className="text-xs font-semibold text-slate-400 uppercase">Setoran Masuk Hari Ini</p>
                <p className="text-2xl sm:text-3xl font-bold text-emerald-800 mt-1">{stats.todaySetoran}</p>
                <p className="text-xs text-slate-500 mt-1">Ziyadah & Muraja'ah</p>
              </div>
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <p className="text-xs font-semibold text-slate-400 uppercase">Rata-rata Capaian</p>
                <p className="text-2xl sm:text-3xl font-bold text-amber-600 mt-1">{stats.avgJuz} <span className="text-sm font-normal text-slate-500">Juz</span></p>
                <p className="text-xs text-slate-500 mt-1">Seluruh santri aktif</p>
              </div>
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <p className="text-xs font-semibold text-slate-400 uppercase">Kehadiran Pengampu</p>
                <p className="text-2xl sm:text-3xl font-bold text-sky-700 mt-1">{stats.attendanceRate}%</p>
                <p className="text-xs text-slate-500 mt-1">Dari {attendances.length} sesi teramati</p>
              </div>
            </div>

            {/* Perbandingan Progres Tiap Halaqah */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-5 h-5 text-emerald-800" />
                  <div>
                    <h2 className="font-bold text-slate-900 text-sm sm:text-base">Perbandingan Capaian Lintas Halaqah</h2>
                    <p className="text-xs text-slate-500">Evaluasi keaktifan dan rata-rata hafalan setiap kelompok halaqah</p>
                  </div>
                </div>
              </div>

              {halaqahBreakdown.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-400">
                  Belum ada data halaqah. Pastikan sudah terhubung ke Google Drive Pesantren.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-5">
                  {halaqahBreakdown.map((h) => {
                    const avg = h.studentCount > 0 ? (h.totalJuz / h.studentCount).toFixed(1) : '0.0';
                    return (
                      <div key={h.halaqah} className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900 text-sm">{h.halaqah}</span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                            {h.studentCount} Santri
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                          <span>Rata-rata Hafalan:</span>
                          <strong className="text-emerald-800">{avg} Juz</strong>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-600">
                          <span>Total Setoran Tercatat:</span>
                          <strong className="text-slate-900">{h.setoranCount} Kali</strong>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Aktivitas Setoran Terbaru dari Semua Pengampu */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-slate-100">
                <h2 className="font-bold text-slate-900 text-sm sm:text-base">Log Setoran Terbaru Semua Halaqah</h2>
                <p className="text-xs text-slate-500">Pemantauan langsung setoran santri yang diinput oleh para musyrif</p>
              </div>
              {records.length === 0 ? (
                <div className="p-10 text-center">
                  <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-xs text-slate-500">Belum ada setoran tercatat.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {records.slice(0, 12).map((rec) => {
                    const st = students.find((s) => s.id === rec.studentId);
                    return (
                      <div key={rec.id} className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900 text-sm">{st ? st.name : 'Santri'}</span>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                              {st ? st.halaqah : '-'}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              rec.type === 'Ziyadah' ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'
                            }`}>
                              {rec.type}
                            </span>
                            <span className="text-xs text-slate-400">• {rec.date}</span>
                          </div>
                          <p className="text-xs text-slate-700 mt-1">{formatRecordDetail(rec)}</p>
                        </div>
                        <span className={`self-start sm:self-center px-3 py-1 rounded-full text-xs font-semibold border ${PREDIKAT_BADGE[rec.predikat] || 'bg-slate-100'}`}>
                          {rec.predikat}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* TAB 2: PROGRES SELURUH SANTRI (VIEW PEMANTAUAN) */}
        {activeTab === 'santri' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="Cari nama santri / NIS..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-sm"
                />
              </div>
              <select
                value={selectedHalaqah}
                onChange={(e) => setSelectedHalaqah(e.target.value)}
                className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium"
              >
                {halaqahList.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 sm:px-6 border-b border-slate-100">
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  Monitoring Hafalan Seluruh Santri ({filteredStudents.length} Santri)
                </h3>
                <p className="text-xs text-slate-500">Data tersinkron otomatis dari catatan para musyrif halaqah.</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                      <th className="py-3.5 px-4 w-12 text-center">No</th>
                      <th className="py-3.5 px-4 min-w-[210px]">Identitas & Capaian Santri</th>
                      <th className="py-3.5 px-4 min-w-[260px]">Riwayat Ziyadah Terbaru</th>
                      <th className="py-3.5 px-4 min-w-[260px]">Riwayat Muraja'ah Terbaru</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs sm:text-sm align-top">
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-slate-400 text-xs">
                          Tidak ada data santri yang ditampilkan.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((st, idx) => {
                        const pct = Math.min(100, Math.round(((st.completedJuz || 0) / (st.targetJuz || 30)) * 100));
                        const stRecs = records.filter((r) => r.studentId === st.id);
                        const ziyadahList = stRecs.filter((r) => r.type === 'Ziyadah');
                        const murajaahList = stRecs.filter((r) => r.type !== 'Ziyadah');

                        return (
                          <tr key={st.id} className="hover:bg-slate-50/70">
                            <td className="py-4 px-4 text-center font-semibold text-slate-400">{idx + 1}</td>
                            <td className="py-4 px-4 space-y-2">
                              <div className="font-bold text-slate-900">{st.name}</div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  {st.halaqah}
                                </span>
                                <span className="text-[11px] text-slate-500">NIS: {st.nis || '-'}</span>
                              </div>
                              <div>
                                <div className="flex justify-between text-[11px] font-semibold mb-1">
                                  <span className="text-slate-500">Capaian</span>
                                  <span className="text-emerald-800">{st.completedJuz} / {st.targetJuz} Juz ({pct}%)</span>
                                </div>
                                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                  <div className="h-full bg-emerald-700 rounded-full" style={{ width: `${pct}%` }} />
                                </div>
                              </div>
                            </td>

                            <td className="py-4 px-4">
                              {ziyadahList.length === 0 ? (
                                <span className="text-xs text-slate-400 italic">Belum ada ziyadah</span>
                              ) : (
                                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                  {ziyadahList.map((rec) => (
                                    <div key={rec.id} className="p-2 rounded-xl bg-emerald-50/60 border border-emerald-100 text-xs">
                                      <div className="flex justify-between font-bold text-[11px] text-emerald-900">
                                        <span>{rec.date}</span>
                                        <span>{rec.predikat}</span>
                                      </div>
                                      <div className="text-slate-700 text-[11px] mt-0.5">{formatRecordDetail(rec)}</div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="py-4 px-4">
                              {murajaahList.length === 0 ? (
                                <span className="text-xs text-slate-400 italic">Belum ada muraja'ah</span>
                              ) : (
                                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                  {murajaahList.map((rec) => (
                                    <div key={rec.id} className="p-2 rounded-xl bg-indigo-50/60 border border-indigo-100 text-xs">
                                      <div className="flex justify-between font-bold text-[11px] text-indigo-900">
                                        <span>{rec.date}</span>
                                        <span>{rec.predikat}</span>
                                      </div>
                                      <div className="text-slate-700 text-[11px] mt-0.5">{formatRecordDetail(rec)}</div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: PENGAMATAN KEHADIRAN PENGAMPU HALAQAH */}
        {activeTab === 'pengampu' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 h-fit">
              <div className="flex items-center gap-2 mb-1">
                <CalendarCheck className="w-5 h-5 text-emerald-800" />
                <h2 className="font-bold text-slate-900 text-base">Catat Pengamatan Pengampu</h2>
              </div>
              <p className="text-xs text-slate-500 mb-5">
                Formulir khusus Kepala Sekolah untuk mencatat kehadiran & kedisiplinan ustadz halaqah.
              </p>

              <form onSubmit={handleAddAttendance} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ustadz / Pengampu *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Ustadz Ahmad Fauzi"
                    value={attendanceForm.ustadzName}
                    onChange={(e) => setAttendanceForm({ ...attendanceForm, ustadzName: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Kelompok Halaqah</label>
                    <input
                      type="text"
                      required
                      placeholder="Halaqah Abu Bakar"
                      value={attendanceForm.halaqah}
                      onChange={(e) => setAttendanceForm({ ...attendanceForm, halaqah: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                    <input
                      type="date"
                      required
                      value={attendanceForm.date}
                      onChange={(e) => setAttendanceForm({ ...attendanceForm, date: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Waktu / Sesi Halaqah</label>
                  <select
                    value={attendanceForm.session}
                    onChange={(e) => setAttendanceForm({ ...attendanceForm, session: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  >
                    <option value="Ba'da Subuh">Ba'da Subuh</option>
                    <option value="Pagi / Dhuha">Pagi / Dhuha</option>
                    <option value="Ba'da Ashar">Ba'da Ashar</option>
                    <option value="Ba'da Maghrib">Ba'da Maghrib</option>
                    <option value="Ba'da Isya">Ba'da Isya</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Status Kehadiran</label>
                  <div className="grid grid-cols-2 gap-2">
                    {ATTENDANCE_STATUS.map((st) => (
                      <button
                        type="button"
                        key={st.value}
                        onClick={() => setAttendanceForm({ ...attendanceForm, status: st.value })}
                        className={`p-2.5 rounded-xl border text-left text-xs font-semibold transition cursor-pointer ${
                          attendanceForm.status === st.value
                            ? 'border-emerald-700 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-700'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {attendanceForm.status === 'Badal' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ustadz Pengganti (Badal)</label>
                    <input
                      type="text"
                      required
                      placeholder="Masukkan nama pengganti..."
                      value={attendanceForm.substituteName}
                      onChange={(e) => setAttendanceForm({ ...attendanceForm, substituteName: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-sky-50 border border-sky-200 rounded-xl text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Supervisi Kepala Sekolah</label>
                  <input
                    type="text"
                    placeholder="Contoh: Hadir tepat waktu, penyimakan tartil sangat baik..."
                    value={attendanceForm.notes}
                    onChange={(e) => setAttendanceForm({ ...attendanceForm, notes: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3 rounded-xl bg-slate-900 hover:bg-emerald-950 text-white font-semibold text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Simpan Catatan Pengamatan
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-slate-100">
                <h3 className="font-bold text-slate-900 text-base">Riwayat Supervisi Pengampu Halaqah</h3>
                <p className="text-xs text-slate-500">Total {attendances.length} sesi pengamatan tercatat</p>
              </div>

              {attendances.length === 0 ? (
                <div className="p-12 text-center">
                  <Clock className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                  <p className="text-sm font-semibold text-slate-700">Belum ada data pengamatan</p>
                  <p className="text-xs text-slate-400 mt-1">Gunakan formulir di samping untuk mencatat kehadiran ustadz.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                        <th className="py-3 px-4">Tanggal & Sesi</th>
                        <th className="py-3 px-4">Ustadz & Halaqah</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {attendances.map((att) => {
                        const stObj = ATTENDANCE_STATUS.find((s) => s.value === att.status) || ATTENDANCE_STATUS[0];
                        return (
                          <tr key={att.id} className="hover:bg-slate-50">
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-slate-800">{att.date}</div>
                              <div className="text-slate-500">{att.session}</div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-slate-900">{att.ustadzName}</div>
                              <div className="text-slate-500">{att.halaqah}</div>
                              {att.substituteName && (
                                <div className="text-sky-700 font-medium mt-0.5">Badal: {att.substituteName}</div>
                              )}
                              {att.notes && <div className="text-slate-400 italic mt-0.5">"{att.notes}"</div>}
                            </td>
                            <td className="py-3.5 px-4">
                              <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${stObj.badge}`}>
                                {att.status}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <button
                                onClick={() => handleDeleteAttendance(att.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: REKAP & CETAK LAPORAN RESMI */}
        {activeTab === 'laporan' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-wrap items-end justify-between gap-4 print:hidden">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Dari Tanggal</label>
                  <input
                    type="date"
                    value={reportStartDate}
                    onChange={(e) => setReportStartDate(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Sampai Tanggal</label>
                  <input
                    type="date"
                    value={reportEndDate}
                    onChange={(e) => setReportEndDate(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={handleExportCSV}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-bold cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  Unduh Excel (CSV)
                </button>
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-emerald-950 text-white text-xs font-bold shadow-sm cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Cetak / Simpan PDF
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-8 print:shadow-none print:border-none print:p-0">
              <div className="border-b-2 border-slate-900 pb-4 text-center">
                <p className="text-xs font-bold text-emerald-800 uppercase tracking-widest">
                  LAPORAN SUPERVISI TAHFIDZ AL-QUR'AN & KINERJA PENGAMPU
                </p>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                  {PESANTREN_NAME.toUpperCase()}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Periode: <strong>{reportStartDate}</strong> s/d <strong>{reportEndDate}</strong>
                </p>
              </div>

              <div>
                <h3 className="font-bold text-slate-900 text-sm mb-3">A. Rekapitulasi Hafalan Santri</h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700 uppercase">
                        <th className="py-2.5 px-3 text-center w-10">No</th>
                        <th className="py-2.5 px-3">Nama Santri</th>
                        <th className="py-2.5 px-3">Halaqah</th>
                        <th className="py-2.5 px-3">Capaian Juz</th>
                        <th className="py-2.5 px-3 text-center">Ziyadah</th>
                        <th className="py-2.5 px-3 text-center">Muraja'ah</th>
                        <th className="py-2.5 px-3">Setoran Terakhir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {students.map((st, i) => {
                        const stRecs = periodRecords.filter((r) => r.studentId === st.id);
                        const zCount = stRecs.filter((r) => r.type === 'Ziyadah').length;
                        const mCount = stRecs.filter((r) => r.type !== 'Ziyadah').length;
                        const lastRec = stRecs[0];
                        return (
                          <tr key={st.id}>
                            <td className="py-2.5 px-3 text-center text-slate-500">{i + 1}</td>
                            <td className="py-2.5 px-3 font-bold text-slate-900">{st.name}</td>
                            <td className="py-2.5 px-3 text-slate-600">{st.halaqah}</td>
                            <td className="py-2.5 px-3 font-semibold text-emerald-800">{st.completedJuz} / {st.targetJuz} Juz</td>
                            <td className="py-2.5 px-3 text-center font-semibold text-emerald-700">{zCount}x</td>
                            <td className="py-2.5 px-3 text-center font-semibold text-indigo-700">{mCount}x</td>
                            <td className="py-2.5 px-3 text-slate-600">
                              {lastRec ? `${lastRec.date} (${lastRec.type}: ${formatRecordDetail(lastRec)})` : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="font-bold text-slate-900 text-sm mb-3">B. Rekapitulasi Kehadiran Pengampu Halaqah</h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700 uppercase">
                        <th className="py-2.5 px-3 text-center w-10">No</th>
                        <th className="py-2.5 px-3">Nama Ustadz / Pengampu</th>
                        <th className="py-2.5 px-3">Halaqah</th>
                        <th className="py-2.5 px-3 text-center">Hadir</th>
                        <th className="py-2.5 px-3 text-center">Badal</th>
                        <th className="py-2.5 px-3 text-center">Izin</th>
                        <th className="py-2.5 px-3 text-center">Sakit</th>
                        <th className="py-2.5 px-3 text-center">% Hadir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ustadzSummaryList.map((u, idx) => {
                        const rate = u.total > 0 ? Math.round((u.hadir / u.total) * 100) : 0;
                        return (
                          <tr key={idx}>
                            <td className="py-2.5 px-3 text-center text-slate-500">{idx + 1}</td>
                            <td className="py-2.5 px-3 font-bold text-slate-900">{u.ustadzName}</td>
                            <td className="py-2.5 px-3 text-slate-600">{u.halaqah}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-emerald-700">{u.hadir}</td>
                            <td className="py-2.5 px-3 text-center font-semibold text-sky-700">{u.badal}</td>
                            <td className="py-2.5 px-3 text-center font-semibold text-amber-700">{u.izin}</td>
                            <td className="py-2.5 px-3 text-center font-semibold text-rose-700">{u.sakit}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-slate-900">{rate}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pt-8 flex justify-end text-xs text-slate-700">
                <div className="text-center w-64">
                  <p>Mengetahui,</p>
                  <p className="font-bold">Kepala Sekolah {PESANTREN_NAME}</p>
                  <div className="h-16" />
                  <p className="font-bold underline">{principalUser.name}</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
