// Main User authentication & profile state for MosambiOS 2.4

export interface MosambiUserAccount {
  username: string;
  displayName: string;
  role: string;
  homeDir: string;
  uid: number;
  gid: number;
}

export const MAIN_MOSAMBI_USER: MosambiUserAccount = {
  username: 'citruser',
  displayName: 'Citruser',
  role: 'Main User · Administrator',
  homeDir: '/home/citruser',
  uid: 1000,
  gid: 1000,
};

export const DEFAULT_CITRUSER_PASSWORD = 'mosambi';
const CITRUSER_PASS_STORAGE_KEY = 'mosambi_citruser_password_v1';

export function getStoredCitruserPassword(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(CITRUSER_PASS_STORAGE_KEY);
      if (saved && saved.length > 0) return saved;
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return DEFAULT_CITRUSER_PASSWORD;
}

export function setStoredCitruserPassword(nextPassword: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CITRUSER_PASS_STORAGE_KEY, nextPassword);
    }
  } catch {
    // Ignore storage errors
  }
}

export function authenticateMosambiUser(
  usernameInput: string,
  passwordInput: string,
  expectedPassword?: string,
): { ok: boolean; user?: MosambiUserAccount; error?: string } {
  const cleanUser = usernameInput.trim().toLowerCase();
  if (!cleanUser) {
    return { ok: false, error: 'Enter a username to sign in.' };
  }
  if (cleanUser !== MAIN_MOSAMBI_USER.username) {
    return {
      ok: false,
      error: `Unknown user "${usernameInput.trim()}". Sign in as Main User "${MAIN_MOSAMBI_USER.username}".`,
    };
  }
  if (!passwordInput) {
    return { ok: false, error: 'Enter the password for Citruser.' };
  }
  const actualPassword = expectedPassword ?? getStoredCitruserPassword();
  if (passwordInput !== actualPassword) {
    return { ok: false, error: 'Incorrect password for Citruser.' };
  }
  return { ok: true, user: { ...MAIN_MOSAMBI_USER } };
}

export function changeMosambiUserPassword(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
  expectedCurrent?: string,
): { ok: boolean; nextPassword?: string; error?: string } {
  const actual = expectedCurrent ?? getStoredCitruserPassword();
  if (currentPassword !== actual) {
    return { ok: false, error: 'Current password is incorrect.' };
  }
  if (newPassword.trim().length < 4) {
    return { ok: false, error: 'New password must be at least 4 characters.' };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, error: 'New password and confirmation do not match.' };
  }
  if (expectedCurrent === undefined) {
    setStoredCitruserPassword(newPassword);
  }
  return { ok: true, nextPassword: newPassword };
}
