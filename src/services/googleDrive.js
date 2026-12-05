const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const SCOPES = 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file';
const DEFAULT_DB_FILE_NAME = 'mutabaah_pro_database.json';

let tokenClient = null;
let cachedFileId = null;

export function initGoogleAuth(callback) {
  if (typeof window === 'undefined') return;

  const init = () => {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        callback: (response) => {
          if (callback) callback(response);
        }
      });
    }
  };

  if (window.google && window.google.accounts) {
    init();
  } else {
    const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = init;
      document.head.appendChild(script);
    } else {
      existingScript.addEventListener('load', init);
    }
  }
}

// promptMode: 'consent select_account' (untuk sambung pertama/ganti akun) | '' (perbarui token senyap tanpa popup)
export function requestDriveAccess(callback, promptMode = 'consent select_account') {
  if (!CLIENT_ID) {
    alert('VITE_GOOGLE_CLIENT_ID belum terpasang di Environment Variables Vercel.');
    return;
  }

  const runRequest = () => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      callback: (response) => {
        if (callback) callback(response);
      }
    });
    tokenClient.requestAccessToken({ prompt: promptMode });
  };

  if (window.google && window.google.accounts && window.google.accounts.oauth2) {
    runRequest();
  } else {
    initGoogleAuth(() => {
      if (tokenClient) runRequest();
    });
  }
}

async function findDatabaseFileId(accessToken) {
  const queryDrive = encodeURIComponent(`name contains 'mutabaah' and mimeType='application/json' and trashed=false`);
  const resDrive = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${queryDrive}&spaces=drive&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (resDrive.status === 401) {
    throw new Error('TOKEN_EXPIRED');
  }
  if (resDrive.ok) {
    const dataDrive = await resDrive.json();
    if (dataDrive.files && dataDrive.files.length > 0) {
      cachedFileId = dataDrive.files[0].id;
      return cachedFileId;
    }
  }

  const queryAppData = encodeURIComponent(`name contains 'mutabaah' and trashed=false`);
  const resAppData = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${queryAppData}&spaces=appDataFolder&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (resAppData.ok) {
    const dataAppData = await resAppData.json();
    if (dataAppData.files && dataAppData.files.length > 0) {
      cachedFileId = dataAppData.files[0].id;
      return cachedFileId;
    }
  }

  return null;
}

export async function loadDatabaseFromDrive(accessToken) {
  const fileId = await findDatabaseFileId(accessToken);
  if (!fileId) {
    return null;
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (res.status === 401) throw new Error('TOKEN_EXPIRED');
  if (!res.ok) throw new Error('Gagal mengunduh isi database dari Google Drive');
  return await res.json();
}

export async function saveDatabaseToDrive(accessToken, databaseObject) {
  const fileId = cachedFileId || (await findDatabaseFileId(accessToken));
  const metadata = {
    name: DEFAULT_DB_FILE_NAME,
    mimeType: 'application/json'
  };

  const boundary = '-------314159265358979323846';
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelim = `\r\n--${boundary}--`;

  const multipartRequestBody =
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    'Content-Type: application/json\r\n\r\n' +
    JSON.stringify(databaseObject, null, 2) +
    closeDelim;

  const url = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

  const method = fileId ? 'PATCH' : 'POST';

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary="${boundary}"`
    },
    body: multipartRequestBody
  });

  if (res.status === 401) throw new Error('TOKEN_EXPIRED');
  if (!res.ok) throw new Error('Gagal menyimpan pembaruan ke Google Drive');
  return await res.json();
}
