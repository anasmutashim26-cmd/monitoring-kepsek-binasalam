import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Users, BookOpen, ShieldCheck, RefreshCw, LogOut, FileSpreadsheet,
  Printer, Search, Calendar, Award, AlertTriangle, TrendingUp,
  UserCheck, Building2, ChevronRight, Cloud, Eye, EyeOff,
  Pencil, Trash2, X, Check
} from 'lucide-react';
import {
  initGoogleAuth,
  requestDriveAccess,
  loadDatabaseFromDrive,
  saveDatabaseToDrive
} from './services/googleDrive';

const STORAGE_KEY_USER = 'kepsek_binasalam_user_v1';
const STORAGE_KEY_USERS_LIST = 'kepsek_binasalam_users_list_v1';
const STORAGE_KEY_LOCAL_DB = 'kepsek_binasalam_cache_db_v1';
const STORAGE_KEY_DRIVE_SESSION = 'kepsek_binasalam_drive_session_v1';

const DEFAULT_DB = {
  institution: 'Pesantren Bina Salam Hidayatullah',
  musyrif: '',
  students: [],
  records: [],
  pengawasanPengampu: [],
  kepsekUsers: []
};

const PREDIKAT_LIST = ['Mumtaz', 'Jayyid Jiddan', 'Jayyid', 'Maqbul'];

function formatGelarUstadz(rawName) {
  if (!rawName || rawName === '-') return '-';
  const trimmed = String(rawName).trim();
  if (!trimmed) return '-';

  const capitalized = trimmed
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

  if (/^(ustadz|ustadzah|ust\.?|ustdz\.?|kyai|k\.h\.?|kh\.?|buya|abi)\b/i.test(capitalized)) {
    return capitalized;
  }
  return `Ustadz ${capitalized}`;
}

function getPredikatBadgeClass(predikat) {
  switch (predikat) {
    case 'Mumtaz':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Jayyid Jiddan':
      return 'bg-sky-100 text-sky-800 border-sky-200';
    case 'Jayyid':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'Maqbul':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

function mergeKepsekUsers(localUsers = [], cloudUsers = []) {
  const map = new Map();
  [...cloudUsers, ...localUsers].forEach((u) => {
    if (u && u.email) {
      const cleanEmail = u.email.toLowerCase().trim();
      map.set(cleanEmail, {
        ...u,
        email: cleanEmail,
        jabatan: u.jabatan || 'Kepala Sekolah'
      });
    }
  });
  return Array.from(map.values());
}

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_USER);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [authMode, setAuthMode] = useState('login');
  const [showPassword, setShowPassword] = useState(false);
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', jabatan: 'Kepala Sekolah' });
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [isRecoveringAuth, setIsRecoveringAuth] = useState(false);

  const [db, setDb] = useState(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY_LOCAL_DB);
      return cached ? { ...DEFAULT_DB, ...JSON.parse(cached) } : DEFAULT_DB;
    } catch {
      return DEFAULT_DB;
    }
  });

  const [driveSession, setDriveSession] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DRIVE_SESSION);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [driveConnected, setDriveConnected] = useState(() => Boolean(driveSession?.accessToken));
  const [driveStatus, setDriveStatus] = useState(() =>
    driveSession?.accessToken ? 'Auto-Sync Aktif • Drive Pesantren Hidayatullah' : 'Belum terhubung ke Drive'
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState(null);

  const [activeTab, setActiveTab] = useState('ringkasan');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterHalaqah, setFilterHalaqah] = useState('SEMUA');

  // State Modal Edit Data Santri & Riwayat Setoran oleh Kepala Sekolah
  const [editingStudent, setEditingStudent] = useState(null);
  const [editStudentForm, setEditStudentForm] = useState({
    id: '',
    name: '',
    halaqah: '',
    musyrif: '',
    completedJuz: 0,
    targetJuz: 30
  });
  const [editingRecordId, setEditingRecordId] = useState(null);
  const [editRecordForm, setEditRecordForm] = useState({
    date: '',
    type: 'Ziyadah',
    juz: 30,
    pageFrom: 1,
    pageTo: 1,
    predikat: 'Mumtaz',
    notes: ''
  });

  const [pengampuForm, setPengampuForm] = useState({
    tanggal: new Date().toISOString().split('T')[0],
    namaPengampu: '',
    halaqah: '',
    status: 'Hadir Tepat Waktu',
    catatan: ''
  });

  const isSyncingRef = useRef(false);

  useEffect(() => {
    initGoogleAuth(() => {});
  }, []);

  const getLocalKepsekUsers = () => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_USERS_LIST) || '[]');
    } catch {
      return [];
    }
  };

  const saveLocalKepsekUsers = (users) => {
    localStorage.setItem(STORAGE_KEY_USERS_LIST, JSON.stringify(users));
  };

  const persistDriveSession = (tokenResponse) => {
    const expiresInSec = Number(tokenResponse.expires_in) || 3500;
    const sessionObj = {
      accessToken: tokenResponse.access_token,
      expiresAt: Date.now() + (expiresInSec - 120) * 1000
    };
    localStorage.setItem(STORAGE_KEY_DRIVE_SESSION, JSON.stringify(sessionObj));
    setDriveSession(sessionObj);
    return sessionObj.accessToken;
  };

  // Simpan perubahan database (hasil edit/hapus dari Kepala Sekolah) ke lokal & Google Drive
  const persistDatabaseChanges = async (nextStudents, nextRecords, nextPengawasan = null) => {
    const updatedDb = {
      ...db,
      students: nextStudents,
      records: nextRecords,
      pengawasanPengampu: nextPengawasan !== null ? nextPengawasan : (db.pengawasanPengampu || []),
      updatedAt: new Date().toISOString()
    };
    // Hapus key lama jika pernah ada agar konsisten
    if (updatedDb.santri) delete updatedDb.santri;
    if (updatedDb.setoran) delete updatedDb.setoran;

    setDb(updatedDb);
    localStorage.setItem(STORAGE_KEY_LOCAL_DB, JSON.stringify(updatedDb));

    const activeToken = driveSession?.accessToken;
    if (activeToken) {
      setIsSyncing(true);
      try {
        const latestRemote = await loadDatabaseFromDrive(activeToken);
        const mergedKepsek = mergeKepsekUsers(getLocalKepsekUsers(), latestRemote?.kepsekUsers || []);
        const safeMerged = {
          ...(latestRemote || {}),
          ...updatedDb,
          kepsekUsers: mergedKepsek,
          users: latestRemote?.users || updatedDb.users || []
        };
        await saveDatabaseToDrive(activeToken, safeMerged);
        setDb(safeMerged);
        localStorage.setItem(STORAGE_KEY_LOCAL_DB, JSON.stringify(safeMerged));
        setLastSyncTime(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      } catch (err) {
        console.error('Gagal menyimpan perubahan ke Google Drive:', err);
        alert('Perubahan tersimpan di layar, namun gagal mengirim ke Drive. Pastikan koneksi Drive aktif.');
      } finally {
        setIsSyncing(false);
      }
    }
  };

  const syncWithStoredToken = useCallback(
    async (explicitToken = null, silent = true) => {
      if (isSyncingRef.current) return;
      const activeToken = explicitToken || driveSession?.accessToken;
      if (!activeToken) return;

      isSyncingRef.current = true;
      if (!silent) setIsSyncing(true);

      try {
        const remoteData = await loadDatabaseFromDrive(activeToken);
        if (!remoteData) {
          setDriveStatus('File mutabaah_pro_database.json belum ditemukan di Drive akun ini');
        } else {
          const mergedKepsek = mergeKepsekUsers(getLocalKepsekUsers(), remoteData.kepsekUsers || []);
          saveLocalKepsekUsers(mergedKepsek);

          setDb((prevDb) => {
            const mergedDb = {
              ...DEFAULT_DB,
              ...remoteData,
              kepsekUsers: mergedKepsek,
              pengawasanPengampu: remoteData.pengawasanPengampu || prevDb.pengawasanPengampu || []
            };
            localStorage.setItem(STORAGE_KEY_LOCAL_DB, JSON.stringify(mergedDb));
            return mergedDb;
          });

          setDriveConnected(true);
          setDriveStatus('Auto-Sync Aktif • Terhubung ke Drive Pesantren');
          setLastSyncTime(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        }
      } catch (err) {
        if (err?.message === 'TOKEN_EXPIRED') {
          requestDriveAccess(async (newTokenRes) => {
            if (newTokenRes && newTokenRes.access_token) {
              const freshToken = persistDriveSession(newTokenRes);
              isSyncingRef.current = false;
              await syncWithStoredToken(freshToken, true);
            } else {
              setDriveStatus('Sesi Drive berakhir — klik tombol Hubungkan Drive sekali untuk menyambung ulang');
              setDriveConnected(false);
            }
          }, '');
        } else {
          console.error('Gagal sinkronisasi otomatis:', err);
        }
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [driveSession]
  );

  useEffect(() => {
    if (!currentUser || !driveSession?.accessToken) return;

    syncWithStoredToken(driveSession.accessToken, true);

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncWithStoredToken(driveSession.accessToken, true);
      }
    }, 20000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncWithStoredToken(driveSession.accessToken, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentUser, driveSession, syncWithStoredToken]);

  const normalizedStudents = useMemo(() => {
    const rawStudents = db.students || db.santri || [];
    const rawRecords = db.records || db.setoran || [];
    const defaultMusyrif = db.musyrif || '-';

    return rawStudents.map((s) => {
      const studentRecords = rawRecords
        .filter((r) => r.studentId === s.id || r.santriId === s.id)
        .sort((a, b) => (b.date || b.tanggal || '').localeCompare(a.date || a.tanggal || ''));

      const latestRec = studentRecords[0];
      let riwayatTerakhirText = s.hafalanTerakhir || s.surahTerakhir || '-';
      if (latestRec) {
        const tipe = latestRec.type || 'Setoran';
        const juz = latestRec.juz ? `Juz ${latestRec.juz}` : '';
        const detail =
          latestRec.inputMode === 'surah' && latestRec.surahName
            ? `QS. ${latestRec.surahName} (${latestRec.ayahFrom}-${latestRec.ayahTo})`
            : latestRec.pageFrom && latestRec.pageTo
            ? `Hal. ${latestRec.pageFrom}-${latestRec.pageTo}`
            : latestRec.surahNumber
            ? `Surah ke-${latestRec.surahNumber}`
            : '';
        const tgl = latestRec.date || latestRec.tanggal || '';
        riwayatTerakhirText = `${tipe}${juz ? ' • ' + juz : ''}${detail ? ' • ' + detail : ''}${tgl ? ' (' + tgl + ')' : ''}`;
      }

      const rawPengampu = s.musyrif || s.pengampu || defaultMusyrif;
      const predikatTerakhir = latestRec?.predikat || s.predikat || '-';

      return {
        id: s.id,
        nama: s.name || s.nama || '-',
        nis: s.nis || '-',
        halaqah: s.halaqah || 'Umum',
        rawPengampu,
        pengampu: formatGelarUstadz(rawPengampu),
        completedJuz: Number(s.completedJuz ?? s.totalJuz ?? s.juz ?? 0),
        targetJuz: Number(s.targetJuz ?? 30),
        completedPages: Number(s.completedPages ?? 0),
        riwayatTerakhir: riwayatTerakhirText,
        totalSetoranSantri: studentRecords.length,
        predikatTerakhir,
        records: studentRecords
      };
    });
  }, [db]);

  // --- HANDLER EDIT & HAPUS DATA DARI APLIKASI PENGAMPU OLEH KEPALA SEKOLAH ---
  const openEditModal = (studentItem) => {
    setEditingStudent(studentItem);
    setEditStudentForm({
      id: studentItem.id,
      name: studentItem.nama === '-' ? '' : studentItem.nama,
      halaqah: studentItem.halaqah,
      musyrif: studentItem.rawPengampu === '-' ? '' : studentItem.rawPengampu,
      completedJuz: studentItem.completedJuz,
      targetJuz: studentItem.targetJuz
    });
    setEditingRecordId(null);
  };

  const handleSaveEditedStudent = async (e) => {
    e.preventDefault();
    if (!editStudentForm.name.trim()) return;

    const rawStudents = db.students || db.santri || [];
    const rawRecords = db.records || db.setoran || [];

    const newJuz = Number(editStudentForm.completedJuz) || 0;
    const updatedStudents = rawStudents.map((s) => {
      if (s.id !== editStudentForm.id) return s;
      return {
        ...s,
        name: editStudentForm.name.trim(),
        halaqah: editStudentForm.halaqah.trim() || 'Umum',
        musyrif: editStudentForm.musyrif.trim() || s.musyrif || db.musyrif || '',
        completedJuz: newJuz,
        completedPages: Math.round(newJuz * 20),
        targetJuz: Number(editStudentForm.targetJuz) || 30
      };
    });

    await persistDatabaseChanges(updatedStudents, rawRecords);
    setEditingStudent(null);
  };

  const handleDeleteStudentByKepsek = async (studentItem) => {
    if (
      !window.confirm(
        `Hapus data santri "${studentItem.nama}" beserta ${studentItem.totalSetoranSantri} riwayat setorannya dari database pesantren?`
      )
    ) {
      return;
    }
    const rawStudents = db.students || db.santri || [];
    const rawRecords = db.records || db.setoran || [];

    const nextStudents = rawStudents.filter((s) => s.id !== studentItem.id);
    const nextRecords = rawRecords.filter((r) => r.studentId !== studentItem.id && r.santriId !== studentItem.id);

    await persistDatabaseChanges(nextStudents, nextRecords);
    if (editingStudent?.id === studentItem.id) {
      setEditingStudent(null);
    }
  };

  const startEditRecord = (rec) => {
    setEditingRecordId(rec.id);
    setEditRecordForm({
      date: rec.date || rec.tanggal || new Date().toISOString().split('T')[0],
      type: rec.type || 'Ziyadah',
      juz: Number(rec.juz || 30),
      pageFrom: Number(rec.pageFrom || 1),
      pageTo: Number(rec.pageTo || rec.pageFrom || 1),
      predikat: rec.predikat || 'Mumtaz',
      notes: rec.notes || ''
    });
  };

  const handleSaveEditedRecord = async (recId) => {
    const rawStudents = db.students || db.santri || [];
    const rawRecords = db.records || db.setoran || [];

    const nextRecords = rawRecords.map((r) => {
      if (r.id !== recId) return r;
      const pFrom = Number(editRecordForm.pageFrom) || 1;
      const pTo = Math.max(pFrom, Number(editRecordForm.pageTo) || pFrom);
      return {
        ...r,
        date: editRecordForm.date,
        type: editRecordForm.type,
        juz: Number(editRecordForm.juz) || r.juz,
        pageFrom: pFrom,
        pageTo: pTo,
        totalPagesSubmitted: r.inputMode === 'page' ? pTo - pFrom + 1 : r.totalPagesSubmitted,
        predikat: editRecordForm.predikat,
        notes: editRecordForm.notes
      };
    });

    await persistDatabaseChanges(rawStudents, nextRecords);
    setEditingRecordId(null);
  };

  const handleDeleteRecordByKepsek = async (rec) => {
    if (!window.confirm(`Hapus catatan setoran ${rec.type} tanggal ${rec.date || rec.tanggal} ini?`)) {
      return;
    }
    const rawStudents = db.students || db.santri || [];
    const rawRecords = db.records || db.setoran || [];

    const nextRecords = rawRecords.filter((r) => r.id !== rec.id);

    // Jika yang dihapus adalah Ziyadah per halaman, kurangi kembali akumulasi juz santri
    let nextStudents = rawStudents;
    if (rec.type === 'Ziyadah' && rec.inputMode === 'page') {
      const removedPages =
        rec.totalPagesSubmitted ||
        Math.max(0, (Number(rec.pageTo) || 0) - (Number(rec.pageFrom) || 0) + 1);
      if (removedPages > 0) {
        nextStudents = rawStudents.map((s) => {
          if (s.id !== rec.studentId && s.id !== rec.santriId) return s;
          const curPages = s.completedPages ?? (Number(s.completedJuz) || 0) * 20;
          const updatedPages = Math.max(0, curPages - removedPages);
          return {
            ...s,
            completedPages: updatedPages,
            completedJuz: Number((updatedPages / 20).toFixed(1))
          };
        });
      }
    }

    await persistDatabaseChanges(nextStudents, nextRecords);
  };

  const handleDeletePengawasan = async (id) => {
    if (!window.confirm('Hapus catatan supervisi pengampu ini?')) return;
    const nextPengawasan = (db.pengawasanPengampu || []).filter((item) => item.id !== id);
    await persistDatabaseChanges(db.students || [], db.records || [], nextPengawasan);
  };

  const daftarHalaqah = useMemo(() => {
    const setHalaqah = new Set();
    normalizedStudents.forEach((s) => {
      if (s.halaqah) setHalaqah.add(s.halaqah);
    });
    return ['SEMUA', ...Array.from(setHalaqah)];
  }, [normalizedStudents]);

  const daftarPengampuUnik = useMemo(() => {
    const mapPengampu = new Map();
    if (db.musyrif) {
      const formattedDefault = formatGelarUstadz(db.musyrif);
      mapPengampu.set(formattedDefault, normalizedStudents[0]?.halaqah || '-');
    }
    normalizedStudents.forEach((s) => {
      if (s.pengampu && s.pengampu !== '-' && !mapPengampu.has(s.pengampu)) {
        mapPengampu.set(s.pengampu, s.halaqah || '-');
      }
    });
    return Array.from(mapPengampu.entries()).map(([nama, halaqah]) => ({ nama, halaqah }));
  }, [db.musyrif, normalizedStudents]);

  const santriFiltered = useMemo(() => {
    return normalizedStudents.filter((s) => {
      const matchHalaqah = filterHalaqah === 'SEMUA' || s.halaqah === filterHalaqah;
      const q = searchQuery.toLowerCase();
      const matchNama =
        s.nama.toLowerCase().includes(q) ||
        s.halaqah.toLowerCase().includes(q) ||
        s.pengampu.toLowerCase().includes(q) ||
        s.predikatTerakhir.toLowerCase().includes(q);
      return matchHalaqah && matchNama;
    });
  }, [normalizedStudents, filterHalaqah, searchQuery]);

  const statistikUtama = useMemo(() => {
    const rawRecords = db.records || db.setoran || [];
    const totalSantri = normalizedStudents.length;
    const totalSetoran = rawRecords.length;
    const today = new Date().toISOString().split('T')[0];
    const setoranHariIni = rawRecords.filter((r) => (r.date || r.tanggal || '').startsWith(today)).length;
    const santriTuntasTarget = normalizedStudents.filter((s) => s.completedJuz >= 1).length;

    return {
      totalSantri,
      totalSetoran,
      setoranHariIni,
      santriTuntasTarget
    };
  }, [normalizedStudents, db.records, db.setoran]);

  const handleRecoverKepsekFromDrive = () => {
    setAuthError('');
    setAuthSuccess('');
    setIsRecoveringAuth(true);

    requestDriveAccess(async (tokenResponse) => {
      if (!tokenResponse || !tokenResponse.access_token) {
        setIsRecoveringAuth(false);
        return;
      }

      try {
        const freshToken = persistDriveSession(tokenResponse);
        const remoteData = await loadDatabaseFromDrive(freshToken);
        if (!remoteData) {
          setAuthError('Database mutabaah belum ditemukan di Google Drive akun ini. Silakan daftar akun baru di tab "Daftar Akun Kepsek".');
          setIsRecoveringAuth(false);
          return;
        }

        const cloudKepsekUsers = remoteData.kepsekUsers || [];
        if (cloudKepsekUsers.length === 0) {
          setAuthError('Belum ada akun Kepala Sekolah yang dicadangkan di Google Drive ini. Silakan klik "Daftar Akun Kepsek" untuk membuat akun baru.');
          setIsRecoveringAuth(false);
          return;
        }

        const merged = mergeKepsekUsers(getLocalKepsekUsers(), cloudKepsekUsers);
        saveLocalKepsekUsers(merged);

        const mergedDb = {
          ...DEFAULT_DB,
          ...remoteData,
          kepsekUsers: merged,
          pengawasanPengampu: remoteData.pengawasanPengampu || db.pengawasanPengampu || []
        };
        setDb(mergedDb);
        localStorage.setItem(STORAGE_KEY_LOCAL_DB, JSON.stringify(mergedDb));
        setDriveConnected(true);
        setDriveStatus('Auto-Sync Aktif • Terhubung ke Drive Pesantren');

        setAuthSuccess(`Berhasil memulihkan ${merged.length} akun Kepala Sekolah dari Drive! Silakan masukkan email & kata sandi untuk masuk.`);
        if (merged.length === 1) {
          setAuthForm((prev) => ({ ...prev, email: merged[0].email }));
        }
      } catch (err) {
        console.error(err);
        setAuthError('Gagal membaca akun dari Google Drive. Pastikan seluruh izin akses dicentang.');
      } finally {
        setIsRecoveringAuth(false);
      }
    }, 'consent select_account');
  };

  const handleAuthSubmit = (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');

    const usersList = getLocalKepsekUsers();
    const cleanEmail = authForm.email.toLowerCase().trim();
    const cleanPassword = authForm.password.trim();

    if (authMode === 'register') {
      if (!authForm.name.trim() || !cleanEmail || !cleanPassword) {
        setAuthError('Lengkapi seluruh kolom pendaftaran terlebih dahulu.');
        return;
      }
      if (cleanPassword.length < 6) {
        setAuthError('Kata sandi minimal 6 karakter.');
        return;
      }
      const exists = usersList.find((u) => u.email.toLowerCase().trim() === cleanEmail);
      if (exists) {
        setAuthError('Email ini sudah terdaftar di perangkat ini. Silakan klik tab "Masuk Pimpinan".');
        return;
      }
      const newUser = {
        id: Date.now().toString(),
        name: authForm.name.trim(),
        email: cleanEmail,
        password: cleanPassword,
        jabatan: authForm.jabatan || 'Kepala Sekolah'
      };
      const updatedUsers = [...usersList, newUser];
      saveLocalKepsekUsers(updatedUsers);
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(newUser));
      setCurrentUser(newUser);
    } else {
      if (!cleanEmail || !cleanPassword) {
        setAuthError('Masukkan email pimpinan dan kata sandi.');
        return;
      }
      const foundByEmail = usersList.find((u) => u.email.toLowerCase().trim() === cleanEmail);
      if (!foundByEmail) {
        setAuthError(
          'Email belum terdaftar di browser/perangkat ini. Klik "Pulihkan Akun Kepsek dari Google Drive" di bawah jika sudah pernah daftar di perangkat lain, atau klik "Daftar Akun Kepsek".'
        );
        return;
      }
      if ((foundByEmail.password || '').trim() !== cleanPassword) {
        setAuthError('Kata sandi salah. Periksa kembali huruf besar/kecil kata sandi Anda.');
        return;
      }
      const cleanUser = { ...foundByEmail, email: cleanEmail };
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(cleanUser));
      setCurrentUser(cleanUser);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_KEY_USER);
    setCurrentUser(null);
    setAuthError('');
    setAuthSuccess('');
  };

  const handleConnectDrive = () => {
    setIsSyncing(true);
    setDriveStatus('Menghubungkan ke Google Drive...');
    requestDriveAccess(async (tokenResponse) => {
      if (tokenResponse && tokenResponse.access_token) {
        try {
          const freshToken = persistDriveSession(tokenResponse);
          const remoteData = await loadDatabaseFromDrive(freshToken);
          if (!remoteData) {
            setDriveStatus('File mutabaah_pro_database.json belum ditemukan di Drive akun ini');
          } else {
            const mergedKepsek = mergeKepsekUsers(getLocalKepsekUsers(), remoteData.kepsekUsers || []);
            saveLocalKepsekUsers(mergedKepsek);

            const mergedDb = {
              ...DEFAULT_DB,
              ...remoteData,
              kepsekUsers: mergedKepsek,
              pengawasanPengampu: remoteData.pengawasanPengampu || db.pengawasanPengampu || []
            };

            if (mergedKepsek.length > (remoteData.kepsekUsers || []).length) {
              try {
                await saveDatabaseToDrive(freshToken, mergedDb);
              } catch (saveErr) {
                console.warn('Cadangan akun kepsek tertunda:', saveErr);
              }
            }

            setDb(mergedDb);
            localStorage.setItem(STORAGE_KEY_LOCAL_DB, JSON.stringify(mergedDb));
            setDriveConnected(true);
            setDriveStatus('Auto-Sync Aktif • Terhubung ke Drive Pesantren');
            setLastSyncTime(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
          }
        } catch (err) {
          console.error(err);
          setDriveStatus('Gagal membaca file database Drive');
        } finally {
          setIsSyncing(false);
        }
      } else {
        setIsSyncing(false);
        setDriveStatus('Login Google dibatalkan');
      }
    }, 'consent select_account');
  };

  const handleSimpanPengawasan = async (e) => {
    e.preventDefault();
    if (!pengampuForm.namaPengampu.trim()) return;

    const recordBaru = {
      id: Date.now().toString(),
      ...pengampuForm,
      namaPengampu: formatGelarUstadz(pengampuForm.namaPengampu),
      dicatatOleh: currentUser?.name || 'Kepala Sekolah',
      waktuCatat: new Date().toISOString()
    };

    const updatedPengawasan = [recordBaru, ...(db.pengawasanPengampu || [])];
    setPengampuForm({
      tanggal: new Date().toISOString().split('T')[0],
      namaPengampu: '',
      halaqah: '',
      status: 'Hadir Tepat Waktu',
      catatan: ''
    });

    await persistDatabaseChanges(db.students || [], db.records || [], updatedPengawasan);
  };

  const handleExportCSV = () => {
    const rows = [
      ['No', 'Nama Santri', 'Halaqah', 'Pengampu / Musyrif', 'Jumlah Setor', 'Predikat Terakhir', 'Setoran Terakhir', 'Capaian Juz', 'Target Juz', 'Total Halaman']
    ];
    normalizedStudents.forEach((s, idx) => {
      rows.push([
        idx + 1,
        `"${s.nama}"`,
        `"${s.halaqah}"`,
        `"${s.pengampu}"`,
        `${s.totalSetoranSantri} kali`,
        `"${s.predikatTerakhir}"`,
        `"${s.riwayatTerakhir}"`,
        s.completedJuz,
        s.targetJuz,
        s.completedPages
      ]);
    });
    const csvContent = 'data:text/csv;charset=utf-8,' + rows.map((e) => e.join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Laporan_Tahfidz_BinaSalam_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-4xl w-full bg-white rounded-2xl shadow-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 border border-slate-200">
          <div className="bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-900 p-8 text-white flex flex-col justify-between">
            <div>
              <span className="inline-block px-3 py-1 bg-emerald-700/60 border border-emerald-500/40 rounded-full text-xs font-semibold tracking-wider uppercase mb-4">
                Executive Monitoring Portal
              </span>
              <p className="text-emerald-200 text-xs font-semibold tracking-widest uppercase">
                Pesantren Bina Salam Hidayatullah
              </p>
              <h1 className="text-3xl font-bold mt-1 leading-tight">
                Panel Pengawasan Kepala Sekolah
              </h1>
              <p className="text-emerald-100/90 text-sm mt-3 leading-relaxed">
                Aplikasi khusus pimpinan untuk memantau, menyunting, dan mengevaluasi perkembangan hafalan santri lintas halaqah.
              </p>

              <div className="mt-8 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-emerald-800/80 rounded-lg border border-emerald-600/40">
                    <BookOpen className="w-5 h-5 text-amber-300" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm">Kendali Penuh Data Halaqah</h3>
                    <p className="text-xs text-emerald-200/80">
                      Kepala Sekolah dapat memantau, mengoreksi, dan menghapus data santri maupun setoran secara langsung.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="p-2 bg-emerald-800/80 rounded-lg border border-emerald-600/40">
                    <UserCheck className="w-5 h-5 text-amber-300" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm">Evaluasi Kehadiran Pengampu</h3>
                    <p className="text-xs text-emerald-200/80">
                      Catatan supervisi dan kehadiran musyrif dikelola eksklusif oleh Kepala Sekolah.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-6 border-t border-emerald-700/50 text-xs text-emerald-300">
              Sistem Informasi Tahfidz Terpadu • Bina Salam
            </div>
          </div>

          <div className="p-8 flex flex-col justify-center">
            <div className="flex gap-2 bg-slate-100 p-1 rounded-xl mb-6">
              <button
                type="button"
                onClick={() => { setAuthMode('login'); setAuthError(''); setAuthSuccess(''); }}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                  authMode === 'login' ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Masuk Pimpinan
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode('register'); setAuthError(''); setAuthSuccess(''); }}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                  authMode === 'register' ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Daftar Akun Kepsek
              </button>
            </div>

            <h2 className="text-xl font-bold text-slate-800 mb-1">
              {authMode === 'login' ? 'Login Kepala Sekolah' : 'Registrasi Akun Pimpinan'}
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              {authMode === 'login'
                ? 'Masukkan kredensial akun Kepala Sekolah Anda.'
                : 'Buat akun pimpinan untuk mengakses panel pengawasan.'}
            </p>

            {authError && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs leading-relaxed">
                {authError}
              </div>
            )}

            {authSuccess && (
              <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs leading-relaxed">
                {authSuccess}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authMode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap & Gelar</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Ustadz Ahmad Fauzi, S.Pd."
                    value={authForm.name}
                    onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Pimpinan</label>
                <input
                  type="email"
                  required
                  placeholder="kepsek@binasalam.sch.id"
                  value={authForm.email}
                  onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Sandi</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="Minimal 6 karakter"
                    value={authForm.password}
                    onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold rounded-xl text-sm shadow-md transition flex items-center justify-center gap-2"
              >
                <span>{authMode === 'login' ? 'Buka Panel Pengawasan' : 'Simpan & Masuk Panel'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </form>

            {authMode === 'login' && (
              <div className="mt-5 pt-4 border-t border-slate-100 text-center">
                <p className="text-[11px] text-slate-400 mb-2">
                  Membuka dari HP, laptop lain, atau browser baru?
                </p>
                <button
                  type="button"
                  onClick={handleRecoverKepsekFromDrive}
                  disabled={isRecoveringAuth}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold flex items-center justify-center gap-2 transition"
                >
                  <Cloud className="w-4 h-4 text-amber-600" />
                  <span>
                    {isRecoveringAuth ? 'Memulihkan Akun...' : 'Pulihkan Akun Kepsek dari Google Drive'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Ambil riwayat terbaru untuk santri yang sedang diedit di modal
  const currentEditingStudentObj = editingStudent
    ? normalizedStudents.find((s) => s.id === editingStudent.id) || editingStudent
    : null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="bg-emerald-950 text-white shadow-md sticky top-0 z-30 print:hidden">
        <div className="max-w-7xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base sm:text-lg leading-tight">Monitoring Kepala Sekolah</h1>
                <span className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-bold bg-amber-500 text-emerald-950 rounded-full">
                  EXECUTIVE
                </span>
              </div>
              <p className="text-xs text-emerald-300">Pesantren Bina Salam Hidayatullah • {currentUser.name}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleConnectDrive}
              disabled={isSyncing}
              title={driveConnected ? 'Klik hanya jika ingin mengganti akun Google Drive' : 'Hubungkan ke Drive Pesantren Hidayatullah'}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition shadow-sm ${
                driveConnected
                  ? 'bg-emerald-700 hover:bg-emerald-600 text-white border border-emerald-500'
                  : 'bg-amber-500 hover:bg-amber-400 text-emerald-950'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>{driveConnected ? 'Auto-Sync Drive Aktif' : 'Hubungkan Drive Pesantren'}</span>
            </button>

            {driveConnected && (
              <button
                onClick={() => syncWithStoredToken(null, false)}
                disabled={isSyncing}
                title="Sinkronkan sekarang tanpa pilih akun"
                className="p-2 rounded-xl bg-emerald-900 hover:bg-emerald-800 text-emerald-200 border border-emerald-700"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              </button>
            )}

            <button
              onClick={handleLogout}
              className="px-3 py-2 rounded-xl bg-rose-950/70 hover:bg-rose-900 text-rose-200 text-xs font-medium flex items-center gap-1.5 border border-rose-800/50"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>

        <div className="bg-emerald-900/70 border-t border-emerald-800/80 px-4 py-1.5 text-[11px] text-emerald-200">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <span>Status Database: <strong>{driveStatus}</strong></span>
            {lastSyncTime && <span>Pembaruan otomatis terakhir: {lastSyncTime}</span>}
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 pt-5 print:hidden">
        <div className="flex gap-2 overflow-x-auto pb-2">
          {[
            { id: 'ringkasan', label: 'Ringkasan & Capaian Santri', icon: BookOpen },
            { id: 'pengampu', label: 'Pengawasan & Kehadiran Pengampu', icon: UserCheck },
            { id: 'laporan', label: 'Cetak & Rekap Resmi', icon: Printer }
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                  activeTab === tab.id
                    ? 'bg-emerald-900 text-white shadow-sm'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 py-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6 print:hidden">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Total Santri Aktif</span>
              <Users className="w-4 h-4 text-emerald-700" />
            </div>
            <p className="text-2xl font-bold text-slate-800 mt-2">{statistikUtama.totalSantri}</p>
            <p className="text-[11px] text-slate-400 mt-1">Tersebar di {Math.max(0, daftarHalaqah.length - 1)} halaqah</p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Total Riwayat Setoran</span>
              <TrendingUp className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-2xl font-bold text-slate-800 mt-2">{statistikUtama.totalSetoran}</p>
            <p className="text-[11px] text-slate-400 mt-1">Seluruh catatan mutabaah</p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Setoran Hari Ini</span>
              <Calendar className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-bold text-slate-800 mt-2">{statistikUtama.setoranHariIni}</p>
            <p className="text-[11px] text-slate-400 mt-1">Aktivitas masuk hari ini</p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Capaian &ge; 1 Juz</span>
              <Award className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-bold text-slate-800 mt-2">{statistikUtama.santriTuntasTarget}</p>
            <p className="text-[11px] text-slate-400 mt-1">Santri melampaui 1 juz</p>
          </div>
        </div>

        {activeTab === 'ringkasan' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-base text-slate-800">Pemantauan Hafalan Santri Lintas Halaqah</h2>
                <p className="text-xs text-slate-500">
                  Klik tombol <strong>Edit</strong> untuk mengoreksi data santri/setoran, atau <strong>Hapus</strong> untuk menghapus data yang keliru.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Cari santri / ustadz / predikat..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>

                <select
                  value={filterHalaqah}
                  onChange={(e) => setFilterHalaqah(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white font-medium outline-none"
                >
                  {daftarHalaqah.map((h) => (
                    <option key={h} value={h}>
                      {h === 'SEMUA' ? 'Semua Halaqah' : h}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {santriFiltered.length === 0 ? (
              <div className="p-10 text-center">
                <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto mb-3" />
                <h3 className="font-semibold text-sm text-slate-700">Belum Ada Data Santri Ditampilkan</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                  Klik tombol <strong>Hubungkan Drive Pesantren</strong> di pojok kanan atas untuk menarik data santri terbaru dari Google Drive.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[920px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                      <th className="py-3 px-4">No</th>
                      <th className="py-3 px-4">Nama Santri</th>
                      <th className="py-3 px-4">Halaqah</th>
                      <th className="py-3 px-4">Pengampu</th>
                      <th className="py-3 px-4 text-center">Jumlah Setor</th>
                      <th className="py-3 px-4">Predikat</th>
                      <th className="py-3 px-4">Riwayat Terakhir</th>
                      <th className="py-3 px-4">Capaian Juz</th>
                      <th className="py-3 px-4 text-right">Aksi Kepsek</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {santriFiltered.map((s, idx) => (
                      <tr key={s.id || idx} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 text-slate-500">{idx + 1}</td>
                        <td className="py-3 px-4 font-semibold text-slate-800">{s.nama}</td>
                        <td className="py-3 px-4">
                          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-medium text-[11px]">
                            {s.halaqah}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700">{s.pengampu}</td>
                        <td className="py-3 px-4 text-center">
                          <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold text-[11px]">
                            {s.totalSetoranSantri}x
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2.5 py-1 rounded-full border font-semibold text-[11px] whitespace-nowrap ${getPredikatBadgeClass(s.predikatTerakhir)}`}>
                            {s.predikatTerakhir}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700">{s.riwayatTerakhir}</td>
                        <td className="py-3 px-4 font-bold text-emerald-800 whitespace-nowrap">
                          {s.completedJuz} / {s.targetJuz} Juz
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(s)}
                              title="Edit data santri & kelola riwayat setorannya"
                              className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-semibold text-[11px] inline-flex items-center gap-1 transition"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStudentByKepsek(s)}
                              title="Hapus santri dari database"
                              className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px] inline-flex items-center gap-1 transition"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'pengampu' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm h-fit">
              <h3 className="font-bold text-base text-slate-800 mb-1">Catat Supervisi Pengampu</h3>
              <p className="text-xs text-slate-500 mb-4">Evaluasi kehadiran & kedisiplinan ustadz pengampu halaqah.</p>

              <form onSubmit={handleSimpanPengawasan} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Pengamatan</label>
                  <input
                    type="date"
                    required
                    value={pengampuForm.tanggal}
                    onChange={(e) => setPengampuForm({ ...pengampuForm, tanggal: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ustadz / Pengampu</label>
                  <input
                    type="text"
                    required
                    list="list-pengampu"
                    placeholder="Contoh: Ustadz Ahmad"
                    value={pengampuForm.namaPengampu}
                    onChange={(e) => {
                      const val = e.target.value;
                      const match = daftarPengampuUnik.find((p) => p.nama === val);
                      setPengampuForm({
                        ...pengampuForm,
                        namaPengampu: val,
                        halaqah: match ? match.halaqah : pengampuForm.halaqah
                      });
                    }}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                  />
                  <datalist id="list-pengampu">
                    {daftarPengampuUnik.map((p, idx) => (
                      <option key={idx} value={p.nama} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Halaqah Binaan</label>
                  <input
                    type="text"
                    placeholder="Contoh: Halaqah Abu Bakar"
                    value={pengampuForm.halaqah}
                    onChange={(e) => setPengampuForm({ ...pengampuForm, halaqah: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status Kehadiran</label>
                  <select
                    value={pengampuForm.status}
                    onChange={(e) => setPengampuForm({ ...pengampuForm, status: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Hadir Tepat Waktu">Hadir Tepat Waktu</option>
                    <option value="Hadir Terlambat">Hadir Terlambat</option>
                    <option value="Izin / Digantikan Badal">Izin / Digantikan Badal</option>
                    <option value="Tidak Hadir Tanpa Keterangan">Tidak Hadir Tanpa Keterangan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Supervisi Kepsek</label>
                  <textarea
                    rows="3"
                    placeholder="Catatan pembinaan, ketertiban halaqah, dll..."
                    value={pengampuForm.catatan}
                    onChange={(e) => setPengampuForm({ ...pengampuForm, catatan: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl transition"
                >
                  Simpan Catatan Pengawasan
                </button>
              </form>
            </div>

            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-slate-200">
                <h3 className="font-bold text-base text-slate-800">Riwayat Pengawasan & Kehadiran Pengampu</h3>
                <p className="text-xs text-slate-500">Hanya dapat dilihat dan diisi oleh Kepala Sekolah.</p>
              </div>

              {(db.pengawasanPengampu || []).length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Belum ada catatan pengawasan pengampu yang tersimpan.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {(db.pengawasanPengampu || []).map((item) => (
                    <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-800">
                            {formatGelarUstadz(item.namaPengampu)}
                          </span>
                          {item.halaqah && (
                            <span className="px-2 py-0.5 text-[11px] bg-slate-100 text-slate-600 rounded-md">
                              {item.halaqah}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">Tanggal: {item.tanggal}</p>
                        {item.catatan && (
                          <p className="text-xs text-slate-700 mt-1.5 bg-slate-50 p-2 rounded-lg border border-slate-100">
                            "{item.catatan}"
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-semibold w-fit ${
                            item.status === 'Hadir Tepat Waktu'
                              ? 'bg-emerald-100 text-emerald-800'
                              : item.status === 'Tidak Hadir Tanpa Keterangan'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {item.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeletePengawasan(item.id)}
                          title="Hapus catatan supervisi ini"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'laporan' && (
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 print:hidden">
              <div>
                <h2 className="font-bold text-base text-slate-800">Laporan Resmi Perkembangan Tahfidz</h2>
                <p className="text-xs text-slate-500">Siap dicetak (PDF) atau diunduh ke format Excel (CSV) untuk arsip yayasan.</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportCSV}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl flex items-center gap-2"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Unduh Excel (CSV)</span>
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-xl flex items-center gap-2"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak / Simpan PDF</span>
                </button>
              </div>
            </div>

            <div className="mt-6">
              <div className="text-center border-b-2 border-slate-800 pb-4 mb-6">
                <div className="flex items-center justify-center gap-2 text-emerald-900 font-bold text-lg">
                  <Building2 className="w-5 h-5" />
                  <span>PESANTREN BINA SALAM HIDAYATULLAH</span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  LAPORAN REKAPITULASI CAPAIAN HAFALAN SANTRI & EVALUASI HALAQAH
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Dicetak pada: {new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })}
                </p>
              </div>

              <table className="w-full text-left border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-300 py-2 px-3">No</th>
                    <th className="border border-slate-300 py-2 px-3">Nama Santri</th>
                    <th className="border border-slate-300 py-2 px-3">Halaqah</th>
                    <th className="border border-slate-300 py-2 px-3">Pengampu</th>
                    <th className="border border-slate-300 py-2 px-3 text-center">Jumlah Setor</th>
                    <th className="border border-slate-300 py-2 px-3">Predikat</th>
                    <th className="border border-slate-300 py-2 px-3">Riwayat Terakhir</th>
                    <th className="border border-slate-300 py-2 px-3">Capaian</th>
                  </tr>
                </thead>
                <tbody>
                  {normalizedStudents.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="border border-slate-300 py-6 text-center text-slate-500">
                        Belum ada data santri yang tersinkronisasi dari Google Drive.
                      </td>
                    </tr>
                  ) : (
                    normalizedStudents.map((s, idx) => (
                      <tr key={s.id || idx}>
                        <td className="border border-slate-300 py-2 px-3">{idx + 1}</td>
                        <td className="border border-slate-300 py-2 px-3 font-semibold">{s.nama}</td>
                        <td className="border border-slate-300 py-2 px-3">{s.halaqah}</td>
                        <td className="border border-slate-300 py-2 px-3">{s.pengampu}</td>
                        <td className="border border-slate-300 py-2 px-3 text-center font-semibold">
                          {s.totalSetoranSantri} kali
                        </td>
                        <td className="border border-slate-300 py-2 px-3 font-semibold">{s.predikatTerakhir}</td>
                        <td className="border border-slate-300 py-2 px-3">{s.riwayatTerakhir}</td>
                        <td className="border border-slate-300 py-2 px-3 font-bold">
                          {s.completedJuz} / {s.targetJuz} Juz
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              <div className="mt-10 flex justify-end">
                <div className="text-center text-xs">
                  <p>Mengetahui,</p>
                  <p className="font-semibold">Kepala Sekolah Pesantren Bina Salam Hidayatullah</p>
                  <div className="h-16" />
                  <p className="font-bold underline">{currentUser.name}</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* MODAL EDIT DATA SANTRI & KELOLA RIWAYAT SETORAN OLEH KEPALA SEKOLAH */}
      {currentEditingStudentObj && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-8">
            <div className="bg-emerald-950 text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">Edit Data Santri & Riwayat Setoran</h3>
                <p className="text-xs text-emerald-300">Kewenangan Kepala Sekolah • Langsung tersimpan ke Google Drive</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="p-1.5 rounded-lg bg-emerald-900 hover:bg-emerald-800 text-emerald-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
              {/* Form Edit Profil Santri */}
              <form onSubmit={handleSaveEditedStudent} className="space-y-3.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  1. Koreksi Profil & Capaian Santri
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Santri</label>
                    <input
                      type="text"
                      required
                      value={editStudentForm.name}
                      onChange={(e) => setEditStudentForm({ ...editStudentForm, name: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Kelompok Halaqah</label>
                    <input
                      type="text"
                      required
                      value={editStudentForm.halaqah}
                      onChange={(e) => setEditStudentForm({ ...editStudentForm, halaqah: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Pengampu / Musyrif</label>
                    <input
                      type="text"
                      value={editStudentForm.musyrif}
                      onChange={(e) => setEditStudentForm({ ...editStudentForm, musyrif: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Capaian Juz</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        max={30}
                        value={editStudentForm.completedJuz}
                        onChange={(e) => setEditStudentForm({ ...editStudentForm, completedJuz: e.target.value })}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Target Juz</label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={editStudentForm.targetJuz}
                        onChange={(e) => setEditStudentForm({ ...editStudentForm, targetJuz: e.target.value })}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={isSyncing}
                    className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Simpan Perubahan Santri</span>
                  </button>
                </div>
              </form>

              {/* Daftar Riwayat Setoran Santri (Bisa Edit / Hapus Per Baris) */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    2. Kelola Riwayat Setoran ({currentEditingStudentObj.records.length} Catatan)
                  </h4>
                </div>

                {currentEditingStudentObj.records.length === 0 ? (
                  <p className="text-xs text-slate-400 italic py-3">Belum ada riwayat setoran untuk santri ini.</p>
                ) : (
                  <div className="space-y-2.5">
                    {currentEditingStudentObj.records.map((rec) => {
                      const isEditingThis = editingRecordId === rec.id;
                      const detailLabel =
                        rec.inputMode === 'surah' && rec.surahName
                          ? `Juz ${rec.juz} • QS. ${rec.surahName} (${rec.ayahFrom}-${rec.ayahTo})`
                          : `Juz ${rec.juz} • Hal. ${rec.pageFrom || 1}-${rec.pageTo || rec.pageFrom || 1}`;

                      return (
                        <div key={rec.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                          {isEditingThis ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Tanggal</label>
                                  <input
                                    type="date"
                                    value={editRecordForm.date}
                                    onChange={(e) => setEditRecordForm({ ...editRecordForm, date: e.target.value })}
                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Jenis</label>
                                  <select
                                    value={editRecordForm.type}
                                    onChange={(e) => setEditRecordForm({ ...editRecordForm, type: e.target.value })}
                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                                  >
                                    <option value="Ziyadah">Ziyadah</option>
                                    <option value="Muraja'ah">Muraja'ah</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Predikat</label>
                                  <select
                                    value={editRecordForm.predikat}
                                    onChange={(e) => setEditRecordForm({ ...editRecordForm, predikat: e.target.value })}
                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                                  >
                                    {PREDIKAT_LIST.map((p) => (
                                      <option key={p} value={p}>{p}</option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Juz</label>
                                  <input
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={editRecordForm.juz}
                                    onChange={(e) => setEditRecordForm({ ...editRecordForm, juz: e.target.value })}
                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                                  />
                                </div>
                              </div>

                              {rec.inputMode !== 'surah' && (
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Dari Halaman</label>
                                    <input
                                      type="number"
                                      min={1}
                                      max={604}
                                      value={editRecordForm.pageFrom}
                                      onChange={(e) => setEditRecordForm({ ...editRecordForm, pageFrom: e.target.value })}
                                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Sampai Halaman</label>
                                    <input
                                      type="number"
                                      min={1}
                                      max={604}
                                      value={editRecordForm.pageTo}
                                      onChange={(e) => setEditRecordForm({ ...editRecordForm, pageTo: e.target.value })}
                                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                                    />
                                  </div>
                                </div>
                              )}

                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Catatan</label>
                                <input
                                  type="text"
                                  value={editRecordForm.notes}
                                  onChange={(e) => setEditRecordForm({ ...editRecordForm, notes: e.target.value })}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                                />
                              </div>

                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingRecordId(null)}
                                  className="px-3 py-1 rounded-lg border border-slate-300 text-slate-600 text-xs"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditedRecord(rec.id)}
                                  className="px-3 py-1 rounded-lg bg-emerald-800 text-white text-xs font-semibold"
                                >
                                  Simpan Setoran
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-800">{rec.date || rec.tanggal}</span>
                                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px]">
                                    {rec.type}
                                  </span>
                                  <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${getPredikatBadgeClass(rec.predikat)}`}>
                                    {rec.predikat || '-'}
                                  </span>
                                </div>
                                <p className="text-slate-700 mt-1">{detailLabel}</p>
                                {rec.notes && <p className="text-slate-500 italic mt-0.5">"{rec.notes}"</p>}
                              </div>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => startEditRecord(rec)}
                                  title="Edit catatan setoran ini"
                                  className="p-1.5 rounded-lg bg-white hover:bg-amber-50 text-amber-700 border border-slate-200"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRecordByKepsek(rec)}
                                  title="Hapus catatan setoran ini"
                                  className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-600 border border-slate-200"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
