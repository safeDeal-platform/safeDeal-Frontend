import { useEffect, useState } from 'react'
import { ArrowLeft, Compass, Heart, House, MessageCircle, Plus, Search, ShieldCheck, ShoppingCart, TrendingUp, UserRound } from 'lucide-react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api } from './api'
import type { Category } from './api'
import { AuthPage, useAuth } from './auth'
import { KakaoCallbackPage } from './kakao'
import { ListingEditPage } from './listing-edit'
import { BrowsePage, FavoritesPage, ListingPage, SellPage } from './marketplace'
import { useNarrowScreen } from './screen'
import { AccountPage, CartPage, ChatPage, PricesPage, SupportPage } from './services'

/**
 * 검색칸. 상품명 검색 API가 아직 없어 글자를 받지 않는다. 대신 누르면 지금 되는 길(상품군으로 찾기)을 바로 보여 준다.
 * 상품군 목록은 한 번 읽으면 기억한다. 읽지 못했으면 기억하지 않아서, 닫았다가 다시 열 때 한 번 더 읽는다.
 */
function HeaderSearch() {
  const [open, setOpen] = useState(false)
  const [roots, setRoots] = useState<Category[] | null>(null)

  useEffect(() => {
    if (!open || roots) return
    const controller = new AbortController()
    api.categories(controller.signal)
      .then((items) => { if (!controller.signal.aborted) setRoots(items.filter((item) => item.depth === 1)) })
      // 실패를 빈 목록([])으로 적어 두면 '상품군이 0개'로 기억돼 서버가 살아나도 다시 읽지 않는다. roots를 null로 둔다.
      .catch(() => {})
    return () => controller.abort()
  }, [open, roots])

  return (
    <div className="header-search" role="search"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
      onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false) }}>
      <Search size={18} aria-hidden="true" />
      <input type="search" readOnly aria-label="매물 검색" aria-describedby="search-availability"
        aria-controls="search-availability" aria-expanded={open} placeholder="어떤 물건을 찾으세요?"
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} />
      <div id="search-availability" className="search-popover" hidden={!open}>
        <strong>상품군으로 찾아보세요</strong>
        <p>상품명 검색은 준비 중이에요. 지금은 상품군·지역·가격으로 매물을 좁혀 볼 수 있어요.</p>
        <div className="search-popover-chips">
          <Link className="chip" to="/" onClick={() => setOpen(false)}><Compass size={15} aria-hidden="true" />전체 보기</Link>
          {roots?.map((root) => (
            <Link key={root.code} className="chip" to={'/?categoryCode=' + encodeURIComponent(root.code)} onClick={() => setOpen(false)}>{root.name}</Link>
          ))}
        </div>
      </div>
    </div>
  )
}

function Header({ narrow }: { narrow: boolean }) {
  const { authenticated, ready, logout } = useAuth()
  const [unread, setUnread] = useState<number | null>(null)
  const [logoutError, setLogoutError] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    if (!authenticated) return
    let current: AbortController | undefined
    const refresh = () => {
      current?.abort()
      const controller = new AbortController()
      current = controller
      api.unreadNotifications(controller.signal)
        .then((data) => { if (!controller.signal.aborted) setUnread(data.unreadCount) })
        .catch(() => { if (!controller.signal.aborted) setUnread(null) })
    }
    refresh()
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('safedeal:notifications-updated', refresh)
    return () => {
      current?.abort()
      window.clearInterval(timer)
      window.removeEventListener('safedeal:notifications-updated', refresh)
      setUnread(null)
    }
  }, [authenticated])

  async function handleLogout() {
    setLoggingOut(true)
    setLogoutError(false)
    try {
      await logout()
      navigate('/', { replace: true })
    } catch {
      setLogoutError(true)
    } finally {
      setLoggingOut(false)
    }
  }

  const from = location.pathname + location.search
  const unreadBadge = authenticated && unread !== null && unread > 0
    && <span className="count" aria-label={`읽지 않은 알림 ${unread}개`}>{unread > 99 ? '99+' : unread}</span>

  return (
    <>
      <header className="site-header">
        <div className="container header-main">
          <Link to="/" className="brand" aria-label="SafeDeal 홈">
            <span className="brand-symbol"><ShieldCheck size={21} aria-hidden="true" /></span>SafeDeal
          </Link>
          <HeaderSearch />
          <div className="header-actions">
            {/* 좁은 화면의 아래쪽 탭에는 로그인 자리가 없어서, 로그인 전에는 위쪽에 둔다. 로그아웃은 마이페이지에 있다. */}
            {narrow && ready && !authenticated && <Link className="button ghost sm" to="/login" state={{ from }}>로그인</Link>}
            <NavLink to="/sell" className={'button primary' + (narrow ? ' sm' : '')}><Plus size={18} aria-hidden="true" />판매하기</NavLink>
          </div>
        </div>
        {!narrow && (
          <div className="header-nav-wrap">
            <nav className="container header-nav" aria-label="주요 메뉴">
              <NavLink to="/" end>매물 둘러보기</NavLink>
              <NavLink to="/prices"><TrendingUp size={17} aria-hidden="true" />시세</NavLink>
              <NavLink to="/favorites"><Heart size={17} aria-hidden="true" />찜한 매물</NavLink>
              <NavLink to="/cart"><ShoppingCart size={17} aria-hidden="true" />장바구니</NavLink>
              <NavLink to="/chat"><MessageCircle size={17} aria-hidden="true" />채팅</NavLink>
              <span className="nav-spacer" />
              <NavLink to="/account"><UserRound size={17} aria-hidden="true" />마이페이지{unreadBadge}</NavLink>
              {ready && (authenticated
                ? <button className="nav-button" type="button" disabled={loggingOut} onClick={handleLogout}>로그아웃</button>
                : <NavLink to="/login" state={{ from }}>로그인</NavLink>)}
            </nav>
          </div>
        )}
        {logoutError && <p className="container error header-alert" role="alert">로그아웃을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.</p>}
      </header>
      {narrow && (
        <nav className="tabbar" aria-label="주요 메뉴">
          <NavLink to="/" end><House size={21} aria-hidden="true" />홈</NavLink>
          <NavLink to="/prices"><TrendingUp size={21} aria-hidden="true" />시세</NavLink>
          <NavLink to="/favorites"><Heart size={21} aria-hidden="true" />찜</NavLink>
          <NavLink to="/chat"><MessageCircle size={21} aria-hidden="true" />채팅</NavLink>
          <NavLink to="/account"><UserRound size={21} aria-hidden="true" />마이페이지{unreadBadge}</NavLink>
        </nav>
      )}
    </>
  )
}

function BackLink() {
  const location = useLocation()
  const navigate = useNavigate()
  if (location.pathname === '/' && !location.search) return null
  const index: unknown = window.history.state?.idx
  return <div className="back-row"><button type="button" className="button"
    onClick={() => typeof index === 'number' && index > 0 ? navigate(-1) : navigate('/', { replace: true })}>
    <ArrowLeft size={16} aria-hidden="true" />뒤로
  </button></div>
}

/** 새로고침 중 정지 계정으로 확인돼 세션을 끝냈을 때, 어느 화면에 있든 이유를 알린다. 로그인 화면은 자체 안내가 있다. */
function RestrictedNotice() {
  const { restricted } = useAuth()
  const location = useLocation()
  if (!restricted || location.pathname === '/login') return null
  return <p className="error" role="alert">
    이용이 제한된 계정이라 로그인 상태를 끝냈어요. <Link to="/support">고객센터</Link>에서 이유를 확인할 수 있어요.
  </p>
}

function NotFound() {
  return (
    <section className="empty panel">
      <span className="empty-icon"><Compass size={28} aria-hidden="true" /></span>
      <h1>페이지를 찾을 수 없어요</h1>
      <p>주소가 바뀌었거나 없어진 페이지예요. 매물 목록에서 다시 찾아보세요.</p>
      <Link to="/" className="button primary">매물 목록으로</Link>
    </section>
  )
}

export function App() {
  const location = useLocation()
  const narrow = useNarrowScreen()
  useEffect(() => { window.scrollTo(0, 0) }, [location.pathname])
  useEffect(() => {
    document.body.classList.toggle('has-tabbar', narrow)
    return () => document.body.classList.remove('has-tabbar')
  }, [narrow])

  return (
    <>
      <a className="skip-link" href="#main">본문으로 건너뛰기</a>
      <Header narrow={narrow} />
      <main className="container page" id="main">
        <BackLink />
        <RestrictedNotice />
        <Routes>
          <Route path="/" element={<BrowsePage />} />
          <Route path="/listings/:id" element={<ListingPage />} />
          <Route path="/listings/:id/edit" element={<ListingEditPage />} />
          <Route path="/sell" element={<SellPage />} />
          <Route path="/favorites" element={<FavoritesPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/prices" element={<PricesPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/support" element={<SupportPage />} />
          <Route path="/login" element={<AuthPage kind="login" />} />
          <Route path="/signup" element={<AuthPage kind="signup" />} />
          <Route path="/email/verify" element={<AuthPage kind="verify" />} />
          <Route path="/auth/email/verify" element={<AuthPage kind="verify" />} />
          <Route path="/password/reset-request" element={<AuthPage kind="reset-request" />} />
          <Route path="/password/reset" element={<AuthPage kind="reset" />} />
          <Route path="/auth/password/reset" element={<AuthPage kind="reset" />} />
          <Route path="/oauth/callback" element={<KakaoCallbackPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="site-footer">
        <div className="container">
          <div className="footer-brand">
            <strong>SafeDeal</strong>
            <span>인증샷으로 확인하고 거래하는 중고마켓</span>
          </div>
          <nav className="footer-links" aria-label="도움말">
            <Link to="/support">고객센터</Link>
            <span>© 2026 SafeDeal</span>
          </nav>
        </div>
      </footer>
    </>
  )
}
