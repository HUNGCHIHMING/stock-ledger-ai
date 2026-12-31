export const APP_VERSION = 'v1.2.0';
export const APP_VERSION_NUM = '1.2.0';
export const APP_BUILD_DATE =
  typeof __TWSTOCK_BUILD_DATE__ === 'string' && __TWSTOCK_BUILD_DATE__
    ? __TWSTOCK_BUILD_DATE__
    : 'dev';
export const APP_NAME = 'stock-ledger-ai';
export const APP_AUTHOR = 'Alan';
export const APP_EMAIL = '';

// 單一 Repo 設定來源
export const APP_REPO_OWNER = 'HUNGCHIHMING';
export const APP_REPO_NAME = 'stock-ledger-ai';
export const APP_REPO_URL = `https://github.com/${APP_REPO_OWNER}/${APP_REPO_NAME}`;
export const APP_RELEASES_URL = `${APP_REPO_URL}/releases`;
export const APP_SECURITY_URL = `${APP_REPO_URL}/security/advisories/new`;
export const APP_LATEST_RELEASE_API = `https://api.github.com/repos/${APP_REPO_OWNER}/${APP_REPO_NAME}/releases/latest`;

export const VERSION_INFO = Object.freeze({
  name: APP_NAME,
  version: APP_VERSION,
  versionNum: APP_VERSION_NUM,
  buildDate: APP_BUILD_DATE,
  author: APP_AUTHOR,
  email: APP_EMAIL,
  repoOwner: APP_REPO_OWNER,
  repoName: APP_REPO_NAME,
  repoUrl: APP_REPO_URL,
  releasesUrl: APP_RELEASES_URL,
  securityUrl: APP_SECURITY_URL,
  latestReleaseApi: APP_LATEST_RELEASE_API,
});
