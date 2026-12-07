import React, { useState } from 'react';
import { Lock, LogIn, Power, User } from 'lucide-react';
import { WebGLEmulatorScreen } from './WebGLEmulatorScreen';
import {
  DEFAULT_CITRUSER_PASSWORD,
  MAIN_MOSAMBI_USER,
  authenticateMosambiUser,
  type MosambiUserAccount,
} from '../vm/mosambiAuth';

interface MosambiLoginScreenProps {
  wallpaperId: string;
  onSignIn: (user: MosambiUserAccount) => void;
  onRebootBios: () => void;
}

export const MosambiLoginScreen: React.FC<MosambiLoginScreenProps> = ({
  wallpaperId,
  onSignIn,
  onRebootBios,
}) => {
  const [username, setUsername] = useState(MAIN_MOSAMBI_USER.username);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = authenticateMosambiUser(username, password);
    if (!res.ok || !res.user) {
      setError(res.error || 'Authentication failed.');
      return;
    }
    setError(null);
    onSignIn(res.user);
  };

  return (
    <div
      data-testid="mosambios-login-screen"
      className="relative w-full h-full overflow-hidden bg-[#2C001E] text-stone-100 flex flex-col"
    >
      <WebGLEmulatorScreen
        mode="desktop"
        wallpaperId={wallpaperId}
        className="absolute inset-0 w-full h-full pointer-events-none opacity-85"
      />

      {/* Minimal Ubuntu GDM Top Bar */}
      <header className="relative z-10 h-8 bg-[#161618]/85 backdrop-blur-md border-b border-white/10 px-4 flex items-center justify-between text-xs text-stone-200">
        <span className="font-medium">MosambiOS 2.4 LTS · Session Login</span>
        <button
          type="button"
          onClick={onRebootBios}
          className="px-2 py-0.5 rounded hover:bg-white/10 inline-flex items-center gap-1.5 text-stone-300 hover:text-white cursor-pointer"
        >
          <Power className="w-3.5 h-3.5" />
          BIOS Setup
        </button>
      </header>

      {/* Centered User Card */}
      <div className="relative z-10 flex-1 flex items-center justify-center p-6">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-sm bg-[#222226]/92 backdrop-blur-xl border border-white/15 rounded-2xl p-6 shadow-2xl space-y-5"
        >
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#E95420] to-[#772953] flex items-center justify-center shadow-lg border border-white/20">
              <User className="w-8 h-8 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-tight">
                {MAIN_MOSAMBI_USER.displayName}
              </h2>
              <p className="text-xs text-stone-400">
                @{MAIN_MOSAMBI_USER.username} · {MAIN_MOSAMBI_USER.role}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="mosambi-login-user" className="block text-xs text-stone-300 mb-1">
                Username
              </label>
              <input
                id="mosambi-login-user"
                type="text"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setError(null);
                }}
                autoComplete="username"
                className="w-full px-3 py-2 bg-[#141418] border border-white/15 focus:border-[#E95420] rounded-lg text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="mosambi-login-pass" className="block text-xs text-stone-300 mb-1">
                Password
              </label>
              <div className="relative flex items-center">
                <Lock className="w-3.5 h-3.5 text-stone-400 absolute left-3 pointer-events-none" />
                <input
                  id="mosambi-login-pass"
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder={`Default password: ${DEFAULT_CITRUSER_PASSWORD}`}
                  autoFocus
                  autoComplete="current-password"
                  className="w-full pl-9 pr-3 py-2 bg-[#141418] border border-white/15 focus:border-[#E95420] rounded-lg text-sm text-white focus:outline-none"
                />
              </div>
              <p className="mt-1 text-[11px] text-stone-400">
                Sign in as Main User <strong className="text-stone-200">Citruser</strong> (default password:{' '}
                <code className="text-[#F68E68]">{DEFAULT_CITRUSER_PASSWORD}</code>)
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="px-3 py-2 rounded-lg bg-[#E01B24]/20 border border-[#E01B24]/50 text-xs text-red-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-2.5 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-lg text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            Sign In as Citruser
          </button>
        </form>
      </div>
    </div>
  );
};
