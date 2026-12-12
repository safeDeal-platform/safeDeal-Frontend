import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { BadgeCheck, Check, Eye, EyeOff, KeyRound, Lock, Mail, MailCheck, Minus, ShieldCheck, UserRoundPlus, X } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, authSession } from './api';
import './auth.css';

type AuthContextValue = ReturnType<typeof authSession.getSnapshot> & { logout: typeof authSession.logout };
type AuthPageKind = 'login' | 'signup' | 'verify' | 'reset-request' | 'reset';

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(authSession.subscribe, authSession.getSnapshot, authSession.getSnapshot);

  useEffect(() => {
    const restore = () => {
      void authSession.restore().catch(() => {
        // Public screens stay available when the server cannot restore a session.
      });
    };
    restore();
    // 메일의 인증 링크는 새 탭에서 열린다. 이 탭을 떠났다가 돌아왔을 때 인증 대기 중이면 서버에 다시 물어본다.
    // 돌아올 때 브라우저는 focus와 visibilitychange를 함께 보낸다. 한 번 돌아온 것은 한 번만 묻도록, 떠났는지를 적어 둔다.
    let away = document.visibilityState !== 'visible';
    const leave = () => { away = true; };
    const comeBack = () => {
      if (document.visibilityState !== 'visible') { away = true; return; }
      if (!away) return;
      away = false;
      void authSession.recheckVerification();
    };
    // Retry a restore that failed on the network once the tab regains focus or connectivity.
    window.addEventListener('online', restore);
    window.addEventListener('focus', restore);
    window.addEventListener('blur', leave);
    window.addEventListener('focus', comeBack);
    document.addEventListener('visibilitychange', comeBack);
    return () => {
      window.removeEventListener('online', restore);
      window.removeEventListener('focus', restore);
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', comeBack);
      document.removeEventListener('visibilitychange', comeBack);
    };
  }, []);

  return <AuthContext.Provider value={{ ...state, logout: authSession.logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProvider가 필요합니다.');
  return value;
}

/** 내 정보(/me)를 읽는 중이면 안내, 읽기에 실패했으면 '다시 불러오기'. 계정이 이미 있어도 실패면 버튼을 보여 준다. */
export function ProfileLoadState() {
  const { profileError } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!profileError) return <p className="muted" role="status">내 정보를 불러오고 있어요.</p>;
  return (
    <p className="muted profile-load" role="alert">
      내 정보를 불러오지 못했어요.{' '}
      <button type="button" className="button sm" disabled={busy} onClick={() => {
        setBusy(true);
        void authSession.reloadProfile().finally(() => setBusy(false));
      }}>{busy ? '불러오는 중' : '다시 불러오기'}</button>
    </p>
  );
}

const titles: Record<AuthPageKind, string> = {
  login: '로그인',
  signup: '회원가입',
  verify: '이메일 인증',
  'reset-request': '비밀번호 찾기',
  reset: '새 비밀번호 설정',
};

const intros: Record<AuthPageKind, string> = {
  login: '인증샷으로 확인하는 중고거래, SafeDeal에 오신 걸 환영해요.',
  signup: '이메일만 있으면 바로 시작할 수 있어요.',
  verify: '',
  'reset-request': '가입한 이메일을 입력하면 비밀번호를 다시 정할 수 있는 링크를 보내 드려요.',
  reset: '앞으로 쓸 새 비밀번호를 정해 주세요.',
};

const marks = { login: ShieldCheck, signup: UserRoundPlus, verify: Mail, 'reset-request': KeyRound, reset: Lock } as const;

export function safeReturnTarget(from: unknown, queryTarget: string | null) {
  let target: unknown = from;
  if (from && typeof from === 'object' && 'pathname' in from) {
    const pathname = typeof from.pathname === 'string' ? from.pathname : '';
    const search = 'search' in from && typeof from.search === 'string' ? from.search : '';
    const hash = 'hash' in from && typeof from.hash === 'string' ? from.hash : '';
    target = pathname + search + hash;
  }
  if (typeof target !== 'string') target = queryTarget;
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//')) return '/';
  if (Array.from(target).some((character) => character === '\\' || character.charCodeAt(0) < 32)) return '/';
  // Returning to an account screen after signing in would only show the form again.
  if (AUTH_PATHS.has(target.split(/[?#]/)[0].replace(/\/+$/, '') || '/')) return '/';
  return target;
}

const AUTH_PATHS = new Set([
  '/login', '/signup', '/email/verify', '/auth/email/verify',
  '/password/reset-request', '/password/reset', '/auth/password/reset', '/oauth/callback',
]);

// 백엔드는 카카오에서 돌아올 주소를 /oauth/callback 하나로 고정한다(요청값으로 받으면 오픈 리다이렉트 통로가 된다).
// 그래서 떠나기 전에 보던 화면을 이 탭의 저장소에 적어 두고, 돌아와서 safeReturnTarget으로 다시 검사해 쓴다.
const KAKAO_RETURN_KEY = 'safedeal:kakao-return';

export function readKakaoReturn() {
  try {
    return safeReturnTarget(sessionStorage.getItem(KAKAO_RETURN_KEY), null);
  } catch {
    return '/';
  }
}

export function forgetKakaoReturn() {
  try {
    sessionStorage.removeItem(KAKAO_RETURN_KEY);
  } catch {
    // Storage can be unavailable (private mode); the screen then returns home.
  }
}

/**
 * 카카오 로그인 시작. fetch가 아니라 화면 이동이어야 한다: 백엔드가 state 쿠키를 심고 카카오 동의 화면으로
 * 302를 보내는데, fetch는 그 302를 따라 kauth.kakao.com까지 가다 CORS로 막힌다.
 */
export function KakaoStartButton({ returnTarget }: { returnTarget: string }) {
  return (
    <a className="button lg block kakao" href="/api/auth/oauth/kakao" onClick={() => {
      try {
        sessionStorage.setItem(KAKAO_RETURN_KEY, returnTarget);
      } catch {
        // Without storage the login still works and lands on the home screen.
      }
    }}>
      {/* 카카오 디자인 가이드의 말풍선 심벌. 버튼 이름은 글자가 맡는다. */}
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3.5c-5.2 0-9.4 3.3-9.4 7.4 0 2.6 1.7 4.9 4.3 6.2l-.9 3.4c-.1.3.3.6.6.4l4-2.7c.5.1.9.1 1.4.1 5.2 0 9.4-3.3 9.4-7.4S17.2 3.5 12 3.5Z" /></svg>
      카카오로 시작하기
    </a>
  );
}

export function feedback(error: unknown) {
  if (error instanceof ApiError) return error.fieldErrors[0]?.message || error.message;
  if (error instanceof Error) return error.message;
  return '요청을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.';
}

const PASSWORD_MIN = 8;
const PASSWORD_MAX = 64;
const PASSWORD_MAX_BYTES = 72;

type PasswordRuleState = 'idle' | 'met' | 'unmet';

/**
 * 비밀번호 조건과 지금 충족 여부. 규칙은 백엔드 SignupRequest·PasswordResetConfirmRequest와 같다.
 * - 글자 수는 서버(자바 String.length)와 똑같이 UTF-16 단위로 센다. 화면과 서버의 판정이 갈리면 안 된다.
 * - 72바이트 조건(BCrypt 한도)은 넘었을 때만 줄로 보여 준다. 평소에는 사용자가 알 필요가 없는 내부 사정이다.
 * - 아직 아무것도 치지 않았으면 idle: 틀렸다고 먼저 표시하지 않는다.
 */
export function passwordRules(password: string, confirmation: string) {
  const state = (ok: boolean): PasswordRuleState => (password === '' ? 'idle' : ok ? 'met' : 'unmet');
  const rules = [
    { label: `${PASSWORD_MIN}자 이상`, state: state(password.length >= PASSWORD_MIN) },
    { label: `${PASSWORD_MAX}자 이하`, state: state(password.length <= PASSWORD_MAX) },
    { label: '비밀번호 확인과 같음', state: state(password === confirmation) },
  ];
  if (password.length <= PASSWORD_MAX && new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    rules.push({ label: '한글·이모지가 많아 너무 길어요. 조금 줄여 주세요', state: 'unmet' });
  }
  return rules;
}

function PasswordRules({ rules }: { rules: ReturnType<typeof passwordRules> }) {
  return (
    <ul className="password-rules" id="password-rules" aria-label="비밀번호 조건">
      {rules.map((rule) => (
        <li key={rule.label} data-state={rule.state}>
          {/* 색만으로 구분하지 않도록 기호를 함께 쓴다. */}
          {rule.state === 'met' ? <Check size={14} strokeWidth={3} aria-hidden="true" />
            : rule.state === 'unmet' ? <X size={14} strokeWidth={3} aria-hidden="true" />
            : <Minus size={14} strokeWidth={3} aria-hidden="true" />}
          <span>{rule.label}</span>
          {rule.state !== 'idle' && <span className="visually-hidden">{rule.state === 'met' ? ' (충족)' : ' (아직 아님)'}</span>}
        </li>
      ))}
    </ul>
  );
}

export function AuthPage({ kind }: { kind: AuthPageKind }) {
  return <AuthScreen key={kind} kind={kind} />;
}

function AuthScreen({ kind }: { kind: AuthPageKind }) {
  const { authenticated, account, restricted, profileError } = useAuth();
  const [search] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const returnTarget = safeReturnTarget(location.state?.from, search.get('returnTo'));
  const returnState = { from: returnTarget };
  const token = search.get('token')?.trim() || '';
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  // 제출이 성공해 이 폼이 직접 다른 화면으로 떠나는 중. 아래 '로그인한 방문자 돌려보내기'가 그 이동을 덮어쓰지 않게 한다.
  const [leaving, setLeaving] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const passwordFields = kind === 'signup' || kind === 'reset';
  const rules = passwordRules(password, confirmation);
  const rulesMet = rules.every((rule) => rule.state === 'met');

  function clearTokenFromUrl() {
    const next = new URLSearchParams(search);
    next.delete('token');
    const query = next.toString();
    navigate({ pathname: location.pathname, search: query ? `?${query}` : '' }, {
      replace: true,
      state: location.state,
    });
  }

  async function act(work: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setMessage('');
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(feedback(failure));
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    const nickname = String(data.get('nickname') ?? '').trim();
    // 조건을 다 채우기 전에는 버튼이 잠겨 있지만, Enter 제출 같은 다른 길도 여기서 막는다.
    if (passwordFields && !rulesMet) return;

    await act(async () => {
      switch (kind) {
        case 'login':
          await authSession.login(email, password);
          setLeaving(true);
          navigate(returnTarget, { replace: true });
          break;
        case 'signup':
          await authSession.signup(email, password, nickname);
          setLeaving(true);
          navigate('/email/verify', { replace: true, state: returnState });
          break;
        case 'reset-request':
          await authSession.requestReset(email);
          setMessage('등록된 이메일이라면 비밀번호 재설정 링크를 보내드립니다.');
          setCompleted(true);
          break;
        case 'reset':
          await authSession.reset(token, password);
          setMessage('새 비밀번호를 저장했습니다. 로그인해 주세요.');
          setCompleted(true);
          clearTokenFromUrl();
          break;
        case 'verify':
          break;
      }
    });
  }

  async function verify() {
    await act(async () => {
      await authSession.verify(token);
      setMessage('이메일 인증을 완료했습니다.');
      setCompleted(true);
      clearTokenFromUrl();
    });
  }

  async function resend() {
    await act(async () => {
      await authSession.resend();
      setMessage('인증 메일을 다시 보냈습니다.');
    });
  }

  // A signed-in visitor has nothing to do on these forms. A successful submit navigates on its own
  // (signup continues to email verification). That navigation lands after `pending` clears, so
  // `pending` alone cannot hold this redirect back: without `leaving`, a new member is sent home
  // and never sees that the email still has to be verified.
  if (authenticated && !pending && !leaving && (kind === 'login' || kind === 'signup')) {
    return <Navigate to={returnTarget} replace />;
  }

  const unverified = authenticated && account?.emailVerified === false;
  const showsForm = kind !== 'verify' && !completed && (kind !== 'reset' || Boolean(token));
  const verifiedAlready = kind === 'verify' && authenticated && account?.emailVerified === true;
  const Mark = completed || verifiedAlready ? (kind === 'verify' ? MailCheck : BadgeCheck) : marks[kind];

  return (
    <section className="auth-panel panel" aria-labelledby="auth-title">
      <header className="auth-head">
        <span className={'auth-mark' + (completed || verifiedAlready ? ' is-done' : '')} aria-hidden="true"><Mark size={26} /></span>
        <h1 id="auth-title">{titles[kind]}</h1>
        {intros[kind] && !completed && <p className="muted">{intros[kind]}</p>}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="auth-message" role="status">{message}</p>}
      {kind === 'login' && restricted && !error && (
        <p className="error" role="alert">이용이 제한된 계정이라 로그인 상태를 끝냈어요. 자세한 내용은 고객센터로 문의해 주세요.</p>
      )}
      {kind === 'verify' && authenticated && (account === null || account.emailVerified === null) && (
        profileError
          ? <ProfileLoadState />
          : <p className="muted auth-text" role="status">로그인한 계정의 인증 상태를 확인하고 있어요.</p>
      )}
      {showsForm && (
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {kind !== 'reset' && (
            <label className="field">이메일
              <input name="email" type="email" required maxLength={255} placeholder="name@example.com"
                inputMode="email" autoCapitalize="none" spellCheck={false}
                autoComplete={kind === 'login' ? 'username' : 'email'} />
            </label>
          )}
          {kind === 'signup' && (
            <label className="field">닉네임
              <input name="nickname" required minLength={2} maxLength={20} placeholder="2~20자" autoComplete="nickname" />
            </label>
          )}
          {kind !== 'reset-request' && (
            // 길이를 칸에서 잘라 내지 않는다(maxLength 없음). 길게 붙여 넣은 비밀번호가 말없이 잘리면
            // 사용자는 원래 값으로 가입한 줄 알고, 나중에 그 값으로 로그인하지 못한다. 대신 조건 줄이 알려 준다.
            <div className="field">
              <label htmlFor="auth-password">{kind === 'reset' ? '새 비밀번호' : '비밀번호'}</label>
              <span className="input-wrap">
                <input id="auth-password" name="password" type={revealed ? 'text' : 'password'} required value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={passwordFields ? '8자 이상' : undefined}
                  autoComplete={passwordFields ? 'new-password' : 'current-password'}
                  aria-describedby={passwordFields ? 'password-rules' : undefined} />
                {/* 눈 버튼 하나가 비밀번호 칸과 확인 칸을 함께 보여 주거나 가린다. */}
                <button type="button" className="input-toggle" aria-pressed={revealed}
                  aria-label={revealed ? '입력한 글자 가리기' : '입력한 글자 보기'} title={revealed ? '입력한 글자 가리기' : '입력한 글자 보기'}
                  onClick={() => setRevealed((value) => !value)}>
                  {revealed ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </span>
            </div>
          )}
          {passwordFields && (
            <label className="field">비밀번호 확인
              <input name="passwordConfirmation" type={revealed ? 'text' : 'password'} required value={confirmation}
                placeholder="한 번 더 입력"
                onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" />
            </label>
          )}
          {passwordFields && <PasswordRules rules={rules} />}
          {kind === 'login' && (
            <p className="auth-forgot"><Link className="text-link" to="/password/reset-request" state={returnState}>비밀번호 찾기</Link></p>
          )}
          <button className="button primary lg block" type="submit" disabled={pending || (passwordFields && !rulesMet)}>
            {pending ? '처리 중…' : kind === 'reset-request' ? '재설정 링크 받기' : kind === 'reset' ? '비밀번호 저장' : titles[kind]}
          </button>
        </form>
      )}
      {kind === 'reset-request' && completed && (
        <p className="muted auth-text">메일이 보이지 않으면 스팸함도 확인해 주세요.</p>
      )}
      {kind === 'verify' && !completed && (token ? (
        <>
          {/* 버튼 이름이 '완료'면 이미 끝난 것처럼 읽혀서 누르지 않고 창을 닫게 된다. 할 일을 이름으로 쓴다. */}
          <p className="muted auth-text">아직 인증이 끝나지 않았어요. 아래 버튼을 누르면 이메일 인증이 완료돼요.</p>
          <button className="button primary lg block" type="button" disabled={pending} onClick={() => void verify()}>
            {pending ? '인증 중…' : '이메일 인증하기'}
          </button>
        </>
      ) : unverified ? (
        <>
          <p className="muted auth-text">
            {account?.email ? <><strong>{account.email}</strong>(으)로</> : '가입한 이메일로'} 인증 메일을 보냈어요. 메일에 있는 링크를 연 뒤 ‘이메일 인증하기’ 버튼을 눌러 주세요.
          </p>
          <ol className="auth-steps">
            <li>메일함에서 SafeDeal이 보낸 메일을 열어요.</li>
            <li>메일 안의 링크를 누르고, 열린 화면에서 ‘이메일 인증하기’를 눌러요.</li>
          </ol>
          <p className="muted auth-text">메일이 안 보이면 스팸함을 확인하거나 아래에서 다시 받아 주세요.</p>
          <button className="button primary lg block" type="button" disabled={pending} onClick={() => void resend()}>
            {pending ? '발송 중…' : '인증 메일 다시 받기'}
          </button>
        </>
      ) : verifiedAlready ? (
        <p className="muted auth-text">이미 이메일 인증을 마친 계정이에요.</p>
      ) : !authenticated && (
        <p className="muted auth-text">가입한 이메일에서 인증 링크를 연 뒤 ‘이메일 인증하기’ 버튼을 눌러 주세요. 인증 메일을 다시 받으려면 먼저 로그인해 주세요.</p>
      ))}
      {kind === 'reset' && !token && !completed && (
        <p className="muted auth-text">비밀번호를 재설정하려면 이메일로 받은 링크를 열어 주세요.</p>
      )}
      {(kind === 'login' || kind === 'signup') && (
        <div className="auth-social">
          <p className="auth-divider"><span>또는</span></p>
          <KakaoStartButton returnTarget={returnTarget} />
        </div>
      )}
      {kind === 'login' && (
        <nav className="auth-links" aria-label="계정 관련 메뉴">
          <span className="muted">아직 계정이 없나요?</span>
          <Link className="text-link" to="/signup" state={returnState}>회원가입</Link>
        </nav>
      )}
      {kind !== 'login' && (
        <nav className="auth-links" aria-label="계정 화면 이동">
          {kind === 'verify' && authenticated
            // 인증을 아직 안 했으면 '다시 받기'가 주 버튼이다. 인증 없이도 둘러보기는 할 수 있어 나가는 길은 남긴다.
            ? unverified && !completed
              ? <Link className="text-link" to={returnTarget} replace>나중에 하고 계속하기</Link>
              : <Link className="button primary lg block" to={returnTarget} replace>계속하기</Link>
            : completed
              ? <Link className="button primary lg block" to="/login" state={returnState}>로그인으로 돌아가기</Link>
              : <>
                {kind === 'signup' && <span className="muted">이미 계정이 있나요?</span>}
                <Link className="text-link" to="/login" state={returnState}>로그인으로 돌아가기</Link>
              </>}
          {kind === 'reset' && !token && !completed && <Link className="text-link" to="/password/reset-request">새 링크 받기</Link>}
        </nav>
      )}
    </section>
  );
}
