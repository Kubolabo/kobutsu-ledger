// スマホ版PWA用 Googleドライブ appDataFolder 1ボタン同期クライアント
// サーバー不要・外部JS不要・Android Chrome / iOS Safari ホーム画面PWA両対応

(function (global) {
  "use strict";

  const SCOPE = "https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/userinfo.email";
  const SESSION_TOKEN_KEY = "KOBUTSU_GDRIVE_TOKEN_V2";
  const OAUTH_STATE_KEY = "KOBUTSU_GDRIVE_OAUTH_STATE";

  function getRedirectUri() {
    return window.location.origin + window.location.pathname;
  }

  function loadSessionToken() {
    try {
      const raw = sessionStorage.getItem(SESSION_TOKEN_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed.accessToken || Date.now() >= (parsed.expiresAt || 0)) {
        return null;
      }
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function saveSessionToken(accessToken, expiresInSec, email) {
    const obj = {
      accessToken: accessToken,
      expiresAt: Date.now() + Math.max(60, Number(expiresInSec || 3600) - 60) * 1000,
      email: email || ""
    };
    try {
      sessionStorage.setItem(SESSION_TOKEN_KEY, JSON.stringify(obj));
    } catch (e) {}
    return obj;
  }

  function clearSessionToken() {
    try {
      sessionStorage.removeItem(SESSION_TOKEN_KEY);
    } catch (e) {}
  }

  // OAuthリダイレクト戻り（#access_token=...）の検出＆処理
  async function handleOAuthRedirectIfPresent() {
    if (!window.location.hash || window.location.hash.indexOf("access_token=") === -1) {
      return null;
    }
    const params = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = params.get("access_token");
    const expiresIn = params.get("expires_in");
    const state = params.get("state");

    // URLからトークンを即座に消去
    try {
      history.replaceState(null, document.title, window.location.pathname + window.location.search);
    } catch (e) {}

    const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
    sessionStorage.removeItem(OAUTH_STATE_KEY);
    if (!accessToken || (expectedState && state !== expectedState)) {
      return null;
    }

    let email = "";
    try {
      const r = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: "Bearer " + accessToken }
      });
      if (r.ok) {
        const u = await r.json();
        email = u.email || "";
      }
    } catch (e) {}

    return saveSessionToken(accessToken, expiresIn, email);
  }

  // 1ボタン Googleログイン画面へ遷移
  function startOAuthLogin(clientId, loginHint) {
    const state = "st_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem(OAUTH_STATE_KEY, state);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri(),
      response_type: "token",
      scope: SCOPE,
      include_granted_scopes: "true",
      state: state
    });
    if (loginHint) {
      params.set("login_hint", loginHint);
    } else {
      params.set("prompt", "select_account");
    }

    window.location.href = "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString();
  }

  // appDataFolder との双方向JSONL同期（PC版 Program.cs と完全同一フォーマット）
  async function syncWithAppDataFolder(accessToken, myDeviceId, localMyContent, onPullPeerFile) {
    const headers = { Authorization: "Bearer " + accessToken };
    const listUrl = "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id,name,modifiedTime,size)&pageSize=100&q=trashed%3Dfalse";
    const listResp = await fetch(listUrl, { headers: headers });
    if (listResp.status === 401) {
      clearSessionToken();
      const err = new Error("TOKEN_EXPIRED");
      err.code = "TOKEN_EXPIRED";
      throw err;
    }
    if (!listResp.ok) {
      throw new Error("Drive一覧取得失敗 (" + listResp.status + ")");
    }
    const listData = await listResp.json();
    const files = Array.isArray(listData.files) ? listData.files : [];

    const myFileName = "dev_" + myDeviceId + ".jsonl";
    let myRemoteFileId = null;
    let pulledFiles = 0;

    // 1. 他端末（PC等）の dev_*.jsonl をすべてダウンロード
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f || !f.name || !f.id) continue;
      if (f.name === myFileName) {
        myRemoteFileId = f.id;
      } else if (f.name.startsWith("dev_") && f.name.endsWith(".jsonl")) {
        const dlResp = await fetch(
          "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(f.id) + "?alt=media",
          { headers: headers }
        );
        if (dlResp.ok) {
          const text = await dlResp.text();
          await onPullPeerFile(f.name, text);
          pulledFiles++;
        }
      }
    }

    // 2. このスマホの dev_<myDeviceId>.jsonl をアップロード
    if (localMyContent && localMyContent.length > 0) {
      if (myRemoteFileId) {
        const patchResp = await fetch(
          "https://www.googleapis.com/upload/drive/v3/files/" + encodeURIComponent(myRemoteFileId) + "?uploadType=media",
          {
            method: "PATCH",
            headers: Object.assign({ "Content-Type": "application/x-ndjson; charset=utf-8" }, headers),
            body: localMyContent
          }
        );
        if (!patchResp.ok) throw new Error("更新アップロード失敗 (" + patchResp.status + ")");
      } else {
        const boundary = "kobutsu_pwa_" + Math.random().toString(36).slice(2);
        const metadata = JSON.stringify({ name: myFileName, parents: ["appDataFolder"] });
        const multipartBody =
          "--" + boundary + "\r\n" +
          "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
          metadata + "\r\n" +
          "--" + boundary + "\r\n" +
          "Content-Type: application/x-ndjson; charset=UTF-8\r\n\r\n" +
          localMyContent + "\r\n" +
          "--" + boundary + "--";

        const postResp = await fetch(
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
          {
            method: "POST",
            headers: Object.assign({ "Content-Type": "multipart/related; boundary=" + boundary }, headers),
            body: multipartBody
          }
        );
        if (!postResp.ok) throw new Error("新規アップロード失敗 (" + postResp.status + ")");
      }
    }

    return {
      ok: true,
      pulledFiles: pulledFiles
    };
  }

  global.KobutsuGDriveSync = {
    loadSessionToken: loadSessionToken,
    clearSessionToken: clearSessionToken,
    handleOAuthRedirectIfPresent: handleOAuthRedirectIfPresent,
    startOAuthLogin: startOAuthLogin,
    syncWithAppDataFolder: syncWithAppDataFolder
  };
})(window);
