import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cake, Eye, EyeOff, Loader2, PlayCircle, ArrowRight } from 'lucide-react';
import { wantsOpenRegister, clearOpenRegister } from './demo/demoMode';
import { useAuth } from './UserAuthContext';
import { userApi, ApiError } from './userApi';
import { LgpdModal } from './lgpd';
import './login.css';
import loginSweets from '../assets/hero-brigadeiros.png';
import authCake from '../assets/hero-strawberry-cake.png';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

// Link de indicação: /app?ref=CODIGO abre direto no cadastro com o código preenchido.
const REF_FROM_URL = (() => {
  try { return new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase() ?? ''; } catch { return ''; }
})();

export function UserLoginPage() {
  const { login, register, startDemo } = useAuth();
  const { t } = useTranslation('account');
  // Vindo do "Criar conta grátis" da demonstração, abre direto no cadastro.
  const [mode, setMode] = useState<Mode>(() => (REF_FROM_URL || new URLSearchParams(window.location.search).get('register') === '1' || wantsOpenRegister() ? 'register' : 'login'));
  useEffect(() => { clearOpenRegister(); }, []);
  const [startingDemo, setStartingDemo] = useState(false);

  const tryDemo = async () => {
    setStartingDemo(true);
    try {
      await startDemo();
    } catch {
      setError(t('login.demoError'));
      setStartingDemo(false);
    }
  };
  const [referralCode, setReferralCode] = useState(REF_FROM_URL);

  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [instagramHandle, setInstagramHandle] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedLgpd, setAcceptedLgpd] = useState(false);
  const [showLgpd, setShowLgpd] = useState(false);

  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else if (mode === 'register') {
        if (!companyName.trim()) {
          setError(t('login.errCompany'));
          setLoading(false);
          return;
        }
        const phoneDigits = phone.replace(/\D/g, '');
        if (!/^\+?[\d\s().-]+$/.test(phone.trim()) || phoneDigits.length < 10 || phoneDigits.length > 15) {
          setError(t('login.errPhone'));
          setLoading(false);
          return;
        }
        if (!acceptedLgpd) {
          setError(t('login.errLgpd'));
          setLoading(false);
          return;
        }
        await register(companyName.trim(), email.trim(), password, phoneDigits, instagramHandle.trim() || undefined, referralCode.trim() || undefined);
      } else if (mode === 'forgot') {
        await userApi.forgotPassword(email.trim());
        // O reset é por código: segue para a etapa de digitar o código e a nova senha.
        setMode('reset');
        setResetCode('');
        setPassword('');
        setInfo(t('login.codeSent'));
      } else {
        if (!resetCode.trim()) {
          setError(t('login.errCode'));
          setLoading(false);
          return;
        }
        if (password.length < 6) {
          setError(t('login.errPasswordLength'));
          setLoading(false);
          return;
        }
        await userApi.resetPassword(email.trim(), resetCode.trim(), password);
        setMode('login');
        setPassword('');
        setInfo(t('login.passwordChanged'));
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t('login.connectionError');
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const title =
    mode === 'login' ? t('login.titleLogin') : mode === 'register' ? t('login.titleRegister') : mode === 'reset' ? t('login.titleReset') : t('login.titleForgot');

  return (
    <div className="login-page">
      <header className="login-topbar">
        <div className="login-brand"><span className="login-brand-icon"><Cake size={24} /></span>Doce Preço</div>
        <span className="login-tagline">{t('login.headline')}</span>
      </header>
      <main className="login-panel">
      <aside className="login-showcase">
        <div className="login-showcase-copy">
          <span className="login-kicker">DOCE PREÇO</span>
          <h2>{t('login.headline')}</h2>
          <p>{t('login.description')}</p>
        </div>
        <div className="login-cake-scene" aria-hidden="true">
          <div className="login-cake-disc" />
          <img src={authCake} alt="" />
          <span className="login-spark login-spark-one">✦</span><span className="login-spark login-spark-two">✧</span>
        </div>
        <div className="login-showcase-footer"><span />{t('login.recipes')}<span />{t('login.pricing')}</div>
      </aside>
      <div className="login-form">
        {(mode === 'login' || mode === 'register') && (
          <div className="login-switch" role="group" aria-label="Conta">
            <button type="button" aria-pressed={mode === 'login'} onClick={() => switchMode('login')}>{t('login.submitLogin')}</button>
            <button type="button" aria-pressed={mode === 'register'} onClick={() => switchMode('register')}>{t('login.createAccount')}</button>
          </div>
        )}
        <div className="login-form-heading">
          <h1>{mode === 'login' ? t('login.titleLogin') : title}</h1>
          {mode === 'login' && <p>{t('login.subtitle')}</p>}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <Field label={t('login.companyName')}>
              <input
                value={companyName}
                onChange={e => setCompanyName(e.target.value)}
                placeholder={t('login.companyPlaceholder')}
                className={inputClass}
                autoFocus
              />
            </Field>
          )}

          <Field label={t('login.email')}>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder={t('login.emailPlaceholder')}
              className={inputClass}
              autoFocus={mode !== 'register' && mode !== 'reset'}
            />
          </Field>

          {mode === 'register' && (
            <Field label={t('login.requiredPhone')}>
              <input
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="(00) 00000-0000"
                className={inputClass}
              />
            </Field>
          )}

          {mode === 'register' && (
            <Field label={t('login.instagram')}>
              <input
                value={instagramHandle}
                onChange={e => setInstagramHandle(e.target.value)}
                placeholder={t('login.instagramPlaceholder')}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={31}
                className={inputClass}
              />
            </Field>
          )}

          {mode === 'register' && (
            <Field label={t('login.referral')}>
              <input
                value={referralCode}
                onChange={e => setReferralCode(e.target.value.toUpperCase())}
                placeholder={t('login.referralPlaceholder')}
                autoCapitalize="characters"
                maxLength={20}
                className={inputClass}
              />
            </Field>
          )}

          {mode === 'reset' && (
            <Field label={t('login.resetCode')}>
              <input
                value={resetCode}
                onChange={e => setResetCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                className={inputClass}
                autoFocus
              />
            </Field>
          )}

          {mode !== 'forgot' && (
            <Field label={mode === 'reset' ? t('login.newPassword') : t('login.password')}>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className={inputClass + ' pr-10'}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                  aria-label={t(showPassword ? 'login.hidePassword' : 'login.showPassword')}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </Field>
          )}

          {mode === 'login' && <div className="login-forgot"><button type="button" onClick={() => switchMode('forgot')} className={linkClass}>{t('login.forgot')}</button></div>}

          {mode === 'register' && (
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={acceptedLgpd}
                onChange={e => setAcceptedLgpd(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-primary-500 shrink-0"
              />
              <span className="text-xs text-gray-600 dark:text-gray-300 leading-snug">
                {t('login.acceptPrefix')}{' '}
                <button type="button" onClick={() => setShowLgpd(true)} className={linkClass}>
                  {t('login.acceptLink')}
                </button>
                .
              </span>
            </label>
          )}

          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700 animate-fade-in">{error}</p>}
          {info && <p role="status" className="text-sm text-green-600 animate-fade-in">{info}</p>}

          <button
            type="submit"
            disabled={loading || (mode === 'register' && !acceptedLgpd)}
            className="login-submit w-full bg-primary-500 hover:bg-primary-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl py-3.5 text-sm transition-all flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin-slow" />
                {t('login.wait')}
              </>
            ) : mode === 'login' ? (
              <>{t('login.submitLogin')}<ArrowRight size={18} /></>
            ) : mode === 'register' ? (
              t('login.submitRegister')
            ) : mode === 'reset' ? (
              t('login.submitReset')
            ) : (
              t('login.submitForgot')
            )}
          </button>
        </form>

        {mode === 'login' && (
          <div className="login-discover">
            <img src={loginSweets} alt="" aria-hidden="true" />
            <div>
              <p>{t('login.headline')}</p>
              <button type="button" onClick={tryDemo} disabled={startingDemo || loading}>
                {startingDemo ? <Loader2 size={17} className="animate-spin-slow" /> : <PlayCircle size={17} />}
                {t('login.tryDemo')}
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 text-center text-sm text-gray-500 dark:text-gray-400 space-y-2">
          {mode === 'reset' && (
            <p>
              <button onClick={() => switchMode('forgot')} className={linkClass}>
                {t('login.resend')}
              </button>
            </p>
          )}
          {mode !== 'login' && (
            <p>
              <button onClick={() => switchMode('login')} className={linkClass}>
                {t('login.backToLogin')}
              </button>
            </p>
          )}
        </div>
      </div>

      </main>

      {showLgpd && (
        <LgpdModal
          onClose={() => setShowLgpd(false)}
          onAccept={() => { setAcceptedLgpd(true); setShowLgpd(false); }}
        />
      )}
    </div>
  );

  function switchMode(m: Mode) {
    setMode(m);
    setError('');
    setInfo('');
    setAcceptedLgpd(false);
  }
}

const inputClass =
  'w-full border border-gray-300 dark:border-gray-600 rounded-xl px-4 py-3.5 text-base focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-shadow dark:bg-gray-700 dark:text-white dark:placeholder-gray-400';
const linkClass = 'text-primary-600 dark:text-primary-400 font-medium hover:underline';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
        <span className="block mb-2">{label}</span>
        {children}
      </label>
    </div>
  );
}
