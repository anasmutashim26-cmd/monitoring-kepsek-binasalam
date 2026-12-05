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
