import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  BadgeCheck, Bell, ChartNoAxesCombined, ChevronRight, CircleAlert, CircleHelp, Flag, Heart, Info, LogOut, Mail,
  MessageCircle, MessagesSquare, Package, Plus, ReceiptText, RefreshCw, ShieldCheck, ShoppingCart, Siren, Sparkles, Store,
  Tag, TrendingUp, UserRound,
} from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api, authSession, type NotificationItem, type PriceStatistics } from './api'
import { ProfileLoadState, feedback, useAuth } from './auth'
import { timeAgo, useNarrowScreen } from './screen'
import './services.css'

type Loader<T> = (signal: AbortSignal) => Promise<T>

function useServiceData<T>(load: Loader<T> | null) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ loader: Loader<T>; attempt: number; data?: T; error?: string }>()
  useEffect(() => {
    if (!load) return
    const controller = new AbortController()
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ loader: load, attempt, data })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setResult({ loader: load, attempt, error: error instanceof Error ? error.message : '정보를 불러오지 못했어요.' })
      },
    )
    return () => controller.abort()
  }, [load, attempt])

  const current = result?.loader === load && result.attempt === attempt ? result : undefined
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(load && !current),
    retry: () => setAttempt((value) => value + 1),
  }
}

const won = new Intl.NumberFormat('ko-KR')
const shortDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

function ServiceHeading({ title, description }: { title: string; description?: string }) {
  return (
    <header className="page-heading">
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </header>
  )
}

function ServiceError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="callout danger wrap" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <p className="callout-body">{message}</p>
      <button className="button sm" type="button" onClick={retry}>다시 시도</button>
    </div>
  )
}

/** 아직 열리지 않은 기능 자리. 무엇이 준비 중인지와, 지금 대신 할 수 있는 일을 함께 보여 준다. */
function ComingSoon({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty service-soon">
      <span className="empty-icon">{icon}</span>
      <strong>{title}</strong>
      <p>{children}</p>
      {action}
    </div>
  )
}

function PriceResult({ stats, category }: { stats: PriceStatistics; category: string }) {
  const { medianPrice, minPrice, maxPrice, calculatedAt } = stats
  // The server decides whether the sample is large enough and omits the prices when it is not.
  const enoughSamples = medianPrice != null && minPrice != null && maxPrice != null
  // 최저~최고 사이에서 중앙값이 놓이는 자리(0~100%). 최저와 최고가 같으면 가운데에 둔다.
  const position = enoughSamples && maxPrice > minPrice ? Math.min(100, Math.max(0, ((medianPrice - minPrice) / (maxPrice - minPrice)) * 100)) : 50
  return (
    <section className="service-price-result" aria-live="polite">
      <div className="service-row">
        <div>
          <p className="eyebrow">거래 통계</p>
          <h2>{category}</h2>
        </div>
        <span className="pill">최근 {stats.period === '30d' ? 30 : 7}일 · 표본 {stats.sampleCount}건</span>
      </div>
      {enoughSamples ? (
        <>
          <dl className="service-price-metrics">
            <div className="is-main"><dt>중앙값</dt><dd>{won.format(medianPrice)}원</dd></div>
            <div><dt>최저 거래가</dt><dd>{won.format(minPrice)}원</dd></div>
            <div><dt>최고 거래가</dt><dd>{won.format(maxPrice)}원</dd></div>
          </dl>
          <div className="service-price-range" aria-hidden="true">
            <span className="service-price-track"><span className="service-price-dot" style={{ left: position + '%' }} /></span>
            <span className="service-price-ends"><span>최저</span><span>최고</span></span>
          </div>
          {calculatedAt && <p className="muted service-small">집계 시각 {shortDate.format(new Date(calculatedAt))}</p>}
        </>
      ) : (
        <p className="callout"><Info size={18} aria-hidden="true" /><span className="callout-body">{stats.message || '시세를 안내할 거래 표본이 부족합니다.'}</span></p>
      )}
    </section>
  )
}

export function PricesPage() {
  const [params, setParams] = useSearchParams()
  const requestedCode = params.get('category') ?? ''
  const period = params.get('period') === '30d' ? '30d' : '7d'
  const categories = useServiceData(api.categories)
  const allCategories = categories.data ?? []
  const selected = allCategories.find((item) => item.code === requestedCode && item.depth === 2)
  const loadPrices = useCallback((signal: AbortSignal) => api.priceStatistics(requestedCode, period, signal), [requestedCode, period])
  const prices = useServiceData(selected ? loadPrices : null)

  function changeFilter(key: 'category' | 'period', value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <section className="service-page">
      <ServiceHeading title="매물 시세" description="완료된 거래를 바탕으로 상품 유형별 거래 가격을 알려 드려요." />
      <div className="service-grid">
        <section className="panel service-panel">
          <h2>시세 조회</h2>
          <div className="service-fields">
            <label className="field">
              상품 유형
              <select value={selected?.code ?? ''} disabled={categories.loading || !!categories.error} onChange={(event) => changeFilter('category', event.target.value)}>
                <option value="">상품 유형을 선택하세요</option>
                {allCategories.filter((item) => item.depth === 1).map((parent) => (
                  <optgroup key={parent.code} label={parent.name}>
                    {allCategories.filter((item) => item.depth === 2 && item.parentCode === parent.code).map((item) => (
                      <option key={item.code} value={item.code}>{item.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="field">
              조회 기간
              <select value={period} onChange={(event) => changeFilter('period', event.target.value)}>
                <option value="7d">최근 7일</option>
                <option value="30d">최근 30일</option>
              </select>
            </label>
          </div>
          {categories.error && <ServiceError message={categories.error} retry={categories.retry} />}
          {prices.error && <ServiceError message={prices.error} retry={prices.retry} />}
          {(categories.loading || prices.loading) && <p className="muted" role="status">시세 정보를 불러오는 중이에요.</p>}
          {prices.data && selected && <PriceResult stats={prices.data} category={selected.name} />}
          {!selected && !categories.loading && !categories.error && (
            <div className="empty service-soon">
              <span className="empty-icon"><TrendingUp size={26} aria-hidden="true" /></span>
              <strong>상품 유형을 골라 주세요</strong>
              <p>상품 유형을 선택하면 거래 표본과 가격을 확인할 수 있어요.</p>
            </div>
          )}
        </section>
        <aside className="panel service-panel">
          <span className="service-illustration"><ChartNoAxesCombined size={24} aria-hidden="true" /></span>
          <h2>시세를 보는 법</h2>
          <ul className="service-tips">
            <li><strong>중앙값</strong>거래 가격을 줄 세웠을 때 한가운데 값이에요. 평균보다 튀는 값의 영향을 덜 받아요.</li>
            <li><strong>최저·최고</strong>같은 유형이라도 상태와 구성품에 따라 거래가가 달라져요.</li>
            <li><strong>표본</strong>거래가 충분히 쌓여야 가격을 보여 드려요.</li>
          </ul>
          <p className="callout"><Sparkles size={18} aria-hidden="true" /><span className="callout-body"><strong>AI 시세 챗봇</strong>상품명으로 물어보는 기능을 준비 중이에요.</span></p>
        </aside>
      </div>
    </section>
  )
}

function notificationTarget(item: NotificationItem) {
  if (!item.targetId) return null
  if (item.targetType === 'LISTING') return { href: '/listings/' + encodeURIComponent(item.targetId), label: '매물 보기' }
  if (item.targetType === 'CHAT') return { href: '/chat?room=' + encodeURIComponent(item.targetId), label: '채팅 보기' }
  return null
}

function NotificationPanel() {
  const notifications = useServiceData(useCallback((signal: AbortSignal) => api.notifications(undefined, signal), []))
  const unread = useServiceData(api.unreadNotifications)
  const [marking, setMarking] = useState<number | null>(null)
  const [markError, setMarkError] = useState('')
  const [recentlyRead, setRecentlyRead] = useState<Set<number>>(() => new Set())

  async function markRead(id: number) {
    setMarking(id)
    setMarkError('')
    try {
      await api.readNotification(id)
      setRecentlyRead((read) => new Set(read).add(id))
      unread.retry()
      window.dispatchEvent(new Event('safedeal:notifications-updated'))
    } catch (error: unknown) {
      setMarkError(error instanceof Error ? error.message : '알림을 읽음 처리하지 못했어요.')
    } finally {
      setMarking(null)
    }
  }

  return (
    <section className="panel service-panel" aria-labelledby="account-alerts">
      <div className="service-row">
        <h2 id="account-alerts">알림 {unread.data && unread.data.unreadCount > 0 && <span className="pill">{unread.data.unreadCount > 99 ? '99+' : unread.data.unreadCount}개 안 읽음</span>}</h2>
        <button className="button sm ghost" type="button" onClick={() => { notifications.retry(); unread.retry() }} disabled={notifications.loading}><RefreshCw size={15} aria-hidden="true" />새로고침</button>
      </div>
      {notifications.loading && <p className="muted" role="status">알림을 불러오는 중이에요.</p>}
      {notifications.error && <ServiceError message={notifications.error} retry={notifications.retry} />}
      {unread.error && <ServiceError message={unread.error} retry={unread.retry} />}
      {markError && <p className="callout danger" role="alert"><CircleAlert size={18} aria-hidden="true" /><span className="callout-body">{markError}</span></p>}
      {notifications.data?.items.length === 0 && (
        <div className="empty service-soon">
          <span className="empty-icon"><Bell size={26} aria-hidden="true" /></span>
          <strong>아직 받은 알림이 없어요.</strong>
          <p>찜한 매물의 가격이 내리거나 새 채팅이 오면 여기에서 알려 드려요.</p>
        </div>
      )}
      {notifications.data && notifications.data.items.length > 0 && (
        <ul className="service-notifications">
          {notifications.data.items.map((item) => {
            const isRead = item.isRead || recentlyRead.has(item.notificationId)
            const target = notificationTarget(item)
            const Icon = item.targetType === 'CHAT' ? MessageCircle : item.targetType === 'LISTING' ? Tag : Bell
            return (
              <li key={item.notificationId} className={isRead ? undefined : 'is-unread'}>
                <span className="service-notification-icon" aria-hidden="true"><Icon size={18} /></span>
                <div className="service-notification-body">
                  <h3>{item.title} {!isRead && <span className="pill">새 알림</span>}</h3>
                  <p>{item.body}</p>
                  <time className="muted" dateTime={item.createdAt} title={shortDate.format(new Date(item.createdAt))}>{timeAgo(item.createdAt)}</time>
                </div>
                {(target || !isRead) && <div className="actions">
                  {target && <Link className="button sm" to={target.href}>{target.label}</Link>}
                  {!isRead && <button className="button sm ghost" type="button" disabled={marking !== null} onClick={() => void markRead(item.notificationId)}>{marking === item.notificationId ? '처리 중' : '읽음 처리'}</button>}
                </div>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** 이메일 인증을 아직 안 한 회원에게, 마이페이지에서 바로 인증 메일을 다시 받게 해 준다. */
function VerifyEmailCallout({ email }: { email?: string | null }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')

  async function resend() {
    if (state === 'sending') return
    setState('sending')
    setError('')
    try {
      await authSession.resend()
      setState('sent')
    } catch (failure) {
      setError(feedback(failure))
      setState('idle')
    }
  }

  return (
    <div className="callout warn wrap service-verify">
      <Mail size={20} aria-hidden="true" />
      <div className="callout-body">
        <strong>이메일 인증이 아직 끝나지 않았어요</strong>
        <span>{email ? email + '(으)로 보낸' : '가입할 때 보낸'} 메일의 링크를 연 뒤 ‘이메일 인증하기’ 버튼을 눌러 주세요. 이메일 인증을 마치면 매물 등록과 채팅을 할 수 있어요.</span>
        {state === 'sent' && <span className="service-verify-sent" role="status"><BadgeCheck size={15} aria-hidden="true" /> 인증 메일을 다시 보냈어요. 메일함과 스팸함을 확인해 주세요.</span>}
        {error && <span className="service-verify-error" role="alert">{error}</span>}
      </div>
      <div className="callout-actions">
        <button className="button primary" type="button" disabled={state === 'sending'} onClick={() => void resend()}>
          <Mail size={16} aria-hidden="true" />{state === 'sending' ? '보내는 중…' : '인증 메일 다시 받기'}
        </button>
      </div>
    </div>
  )
}

const accountTabs = [
  { value: 'alerts', label: '알림', icon: Bell },
  { value: 'selling', label: '판매 관리', icon: Store },
  { value: 'orders', label: '주문·거래', icon: ReceiptText },
  { value: 'reports', label: '내 신고', icon: Flag },
  { value: 'profile', label: '프로필·신뢰도', icon: UserRound },
] as const

const joined = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', timeZone: 'Asia/Seoul' })

export function AccountPage() {
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const narrow = useNarrowScreen()
  const [params, setParams] = useSearchParams()
  const [logoutState, setLogoutState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const selected = accountTabs.find((tab) => tab.value === params.get('tab')) ?? accountTabs[0]
  const tabsRef = useRef<HTMLElement>(null)
  const shown = auth.ready && auth.authenticated

  // 좁은 화면에서는 메뉴가 옆으로 넘친다. 고른 메뉴가 가려져 있으면 메뉴 줄만 옆으로 밀어 보이게 한다(화면 전체는 움직이지 않는다).
  useEffect(() => {
    const nav = tabsRef.current
    const current = nav?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!shown || !nav || !current) return
    const left = current.offsetLeft - nav.offsetLeft
    if (left < nav.scrollLeft) nav.scrollLeft = left - 16
    else if (left + current.offsetWidth > nav.scrollLeft + nav.clientWidth - 40) nav.scrollLeft = left + current.offsetWidth - nav.clientWidth + 40
  }, [selected.value, shown])

  if (!auth.ready) return <p className="muted" role="status">로그인 상태를 확인하고 있어요.</p>
  if (!auth.authenticated) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />

  async function logout() {
    setLogoutState('busy')
    try {
      await auth.logout()
      navigate('/', { replace: true })
    } catch {
      setLogoutState('failed')
    }
  }

  const deleted = (location.state as { deleted?: string } | null)?.deleted
  const account = auth.account
  const trust = account ? Math.min(100, Math.max(0, account.trustScore)) : 0
  return (
    <section className="service-page">
      <div className="panel service-account">
        <span className="service-avatar" aria-hidden="true">{account ? account.nickname.slice(0, 1) : '?'}</span>
        <div className="service-account-name">
          <h1>{account ? account.nickname + '님' : '마이페이지'}</h1>
          {account ? (
            <p className="muted">{[
              account.email,
              account.emailVerified === true ? '이메일 인증 완료' : account.emailVerified === false ? '이메일 인증 대기' : '이메일 인증 상태 확인 중',
              account.createdAt && `${joined.format(new Date(account.createdAt))} 가입`,
            ].filter(Boolean).join(' · ')}</p>
          ) : <ProfileLoadState />}
          {/* 계정은 있는데 다시 읽기만 실패한 경우(예: 이메일 인증 직후)에도 재시도할 수 있어야 한다. */}
          {account && auth.profileError && <ProfileLoadState />}
        </div>
        {account && <dl className="service-account-stats">
          <div>
            <dt><ShieldCheck size={14} aria-hidden="true" /> 신뢰도</dt>
            <dd>{account.trustScore.toFixed(1)}<span className="muted"> / 100</span></dd>
            <span className="service-meter" aria-hidden="true"><span style={{ width: trust + '%' }} /></span>
          </div>
        </dl>}
      </div>
      {account?.emailVerified === false && <VerifyEmailCallout email={account.email} />}
      {deleted && <p className="callout success" role="status"><BadgeCheck size={18} aria-hidden="true" /><span className="callout-body">'{deleted}' 매물을 삭제했어요.</span></p>}
      <nav className="service-tabs" aria-label="마이페이지 메뉴" ref={tabsRef}>
        {accountTabs.map((tab) => (
          <button type="button" key={tab.value} aria-pressed={selected.value === tab.value} onClick={() => setParams({ tab: tab.value }, { replace: true })}><tab.icon size={16} aria-hidden="true" />{tab.label}</button>
        ))}
      </nav>
      {selected.value === 'alerts' && <NotificationPanel />}
      {selected.value === 'selling' && (
        <section className="panel service-panel"><h2>판매 관리</h2>
          <ComingSoon icon={<Store size={26} aria-hidden="true" />} title="내 매물 목록은 준비 중이에요"
            action={<Link className="button primary" to="/sell"><Plus size={16} aria-hidden="true" />매물 등록 화면</Link>}>
            판매 중인 매물과 판매 상태를 한곳에서 관리할 수 있게 준비하고 있어요. 지금은 매물 등록 화면에서 판매 정보를 작성해 둘 수 있어요.
          </ComingSoon>
        </section>
      )}
      {selected.value === 'orders' && (
        <section className="panel service-panel"><h2>주문·거래</h2>
          <ComingSoon icon={<ReceiptText size={26} aria-hidden="true" />} title="주문·배송 내역은 준비 중이에요"
            action={<Link className="button" to="/cart"><ShoppingCart size={16} aria-hidden="true" />장바구니</Link>}>
            안전결제가 열리면 주문과 배송 진행 상황을 여기에서 확인할 수 있어요.
          </ComingSoon>
        </section>
      )}
      {selected.value === 'reports' && (
        <section className="panel service-panel"><h2>내 신고</h2>
          <ComingSoon icon={<Flag size={26} aria-hidden="true" />} title="신고 처리 내역은 준비 중이에요"
            action={<Link className="button" to="/support">고객센터</Link>}>
            매물 신고는 매물 상세 화면 아래에서 바로 할 수 있어요. 접수한 신고의 처리 결과와 채팅 신고는 곧 여기에서 볼 수 있어요.
          </ComingSoon>
        </section>
      )}
      {selected.value === 'profile' && (
        <section className="panel service-panel">
          <h2>프로필·신뢰도</h2>
          {auth.account ? (
            <dl className="service-profile">
              <div><dt>닉네임</dt><dd>{auth.account.nickname}</dd></div>
              {auth.account.email && <div><dt>이메일</dt><dd>{auth.account.email}</dd></div>}
              <div><dt>이메일 인증</dt><dd>{auth.account.emailVerified === true ? '완료' : auth.account.emailVerified === false ? '대기' : '확인 중'}</dd></div>
              <div><dt>신뢰도</dt><dd>{auth.account.trustScore.toFixed(1)} / 100</dd></div>
              {auth.account.createdAt && <div><dt>가입일</dt><dd>{joined.format(new Date(auth.account.createdAt))}</dd></div>}
            </dl>
          ) : <ProfileLoadState />}
          {auth.account?.emailVerified === false && <Link className="button" to="/email/verify"><Mail size={16} aria-hidden="true" />이메일 인증</Link>}
        </section>
      )}
      {/* 좁은 화면의 아래쪽 메뉴에는 로그아웃 자리가 없어서 여기에 둔다(넓은 화면은 위쪽 메뉴에 있다). */}
      {narrow && <div className="service-logout">
        <button className="button ghost" type="button" disabled={logoutState === 'busy'} onClick={() => void logout()}><LogOut size={16} aria-hidden="true" />로그아웃</button>
        {logoutState === 'failed' && <p className="error" role="alert">로그아웃을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.</p>}
      </div>}
    </section>
  )
}

export function ChatPage() {
  const [params] = useSearchParams()
  const location = useLocation()
  const auth = useAuth()
  const [attachmentsOpen, setAttachmentsOpen] = useState(false)
  const room = params.get('room')
  const listing = (location.state as { listing?: { publicId: string; title: string; price: number } } | null)?.listing

  if (!auth.ready) return <p className="muted" role="status">로그인 상태를 확인하고 있어요.</p>
  if (!auth.authenticated) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />

  return (
    <section className="service-page">
      <ServiceHeading title="채팅" />
      <div className={'service-grid service-chat-grid' + (room ? ' has-room' : '')}>
        <aside className="panel service-panel service-chat-list">
          <h2>대화 목록</h2>
          {room ? (
            <div className="service-chat-room" aria-current="true">
              <span className="service-notification-icon" aria-hidden="true"><MessageCircle size={18} /></span>
              <span><strong>{listing?.title ?? '선택한 매물'} 채팅방</strong><small className="muted">지금 열려 있는 대화</small></span>
            </div>
          ) : null}
          <p className="muted service-small">지난 대화 목록은 준비 중이에요. 매물 상세에서 언제든 채팅방을 다시 열 수 있어요.</p>
        </aside>
        <section className="panel service-panel service-chat" aria-label="채팅방">
          <div className="service-row">
            <h2>{room ? '판매자와의 채팅' : '판매자와 대화해 보세요'}</h2>
            {room && <div className="actions">
              <button className="button sm ghost" type="button" disabled aria-label="채팅 신고 (준비 중)"><Siren size={17} aria-hidden="true" /></button>
              <button className="button sm ghost" type="button" disabled>나가기</button>
            </div>}
          </div>
          {room && listing && (
            <Link className="service-chat-listing" to={'/listings/' + encodeURIComponent(listing.publicId)}>
              <span className="service-notification-icon" aria-hidden="true"><Package size={18} /></span>
              <span><strong>{listing.title}</strong><small>{won.format(listing.price)}원</small></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )}
          <div className="empty service-soon service-chat-empty">
            <span className="empty-icon"><MessagesSquare size={26} aria-hidden="true" /></span>
            {room
              ? <><strong>채팅방을 열었어요</strong><p>메시지 주고받기는 준비 중이에요. 열리면 이 채팅방에서 바로 대화할 수 있어요.</p></>
              : <><strong>아직 열린 채팅방이 없어요</strong><p>매물 상세에서 판매자와 채팅방을 열 수 있어요.</p></>}
            {!room && <Link className="button primary" to="/">매물 둘러보기</Link>}
          </div>
          {room && (
            <div className="service-chat-controls">
              {attachmentsOpen && <div className="actions" id="chat-attachments">
                <button className="button sm" type="button" disabled>위치 지정</button>
                <button className="button sm" type="button" disabled>사진 촬영·첨부</button>
                <Link className="button sm" to="/support">고객센터</Link>
              </div>}
              <div className="service-chat-compose">
                <button className="button" type="button" aria-expanded={attachmentsOpen} aria-controls={attachmentsOpen ? 'chat-attachments' : undefined} aria-label="채팅 첨부 메뉴" onClick={() => setAttachmentsOpen((open) => !open)}><Plus size={18} aria-hidden="true" /></button>
                <input aria-label="메시지 입력" placeholder="메시지 (준비 중)" disabled />
                <button className="button primary" type="button" disabled>보내기</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </section>
  )
}

export function CartPage() {
  return (
    <section className="service-page">
      <ServiceHeading title="장바구니" />
      <div className="panel empty">
        <span className="empty-icon"><ShoppingCart size={28} aria-hidden="true" /></span>
        <strong>장바구니가 비어 있어요</strong>
        <p>장바구니 담기와 안전결제는 준비 중이에요. 지금은 마음에 드는 매물을 찜해 두고 판매자와 채팅할 수 있어요.</p>
        <div className="actions">
          <Link className="button primary" to="/">매물 둘러보기</Link>
          <Link className="button" to="/favorites"><Heart size={16} aria-hidden="true" />찜한 매물 보기</Link>
        </div>
      </div>
    </section>
  )
}

export function SupportPage() {
  return (
    <section className="service-page">
      <ServiceHeading title="고객센터" description="거래하다 막히는 부분을 빠르게 찾아보세요." />
      <div className="service-help-cards">
        <Link className="panel service-help-card" to="/prices"><TrendingUp size={22} aria-hidden="true" /><strong>시세 조회</strong><span>상품 유형별 거래 가격 확인</span></Link>
        <Link className="panel service-help-card" to="/sell"><Package size={22} aria-hidden="true" /><strong>판매 시작</strong><span>상품 정보 작성과 인증샷 안내</span></Link>
        <Link className="panel service-help-card" to="/account"><UserRound size={22} aria-hidden="true" /><strong>내 계정</strong><span>이메일 인증과 알림 확인</span></Link>
      </div>
      <div className="panel service-panel service-help">
        <h2><CircleHelp size={20} aria-hidden="true" /> 자주 묻는 질문</h2>
        <details><summary>검증 배지는 무엇을 뜻하나요?</summary><p>판매자가 챌린지 코드를 적어 실물과 함께 찍은 인증샷을 서버가 검증한 결과예요. ‘인증됨’은 코드와 실물이 확인된 매물, ‘미인증’은 아직 검증을 받지 않은 매물, ‘위조 의심’은 검수 중인 매물이에요.</p></details>
        <details><summary>거래 시세는 어떻게 확인하나요?</summary><p>매물 상세에서 시세를 열거나 상품 유형과 조회 기간을 선택해 거래 통계를 확인할 수 있어요.</p><Link className="text-link" to="/prices">매물 시세 조회</Link></details>
        <details><summary>이메일 인증 메일이 오지 않아요.</summary><p>스팸함을 먼저 확인해 주세요. 그래도 없으면 마이페이지에서 ‘인증 메일 다시 받기’를 눌러 주세요. 링크가 만료됐을 때도 새 메일의 링크를 연 뒤 ‘이메일 인증하기’ 버튼을 누르면 돼요.</p></details>
        <details><summary>채팅에서 위치나 사진을 공유할 수 있나요?</summary><p>지금은 채팅방을 여는 것까지 할 수 있어요. 메시지, 만날 장소와 사진 공유는 준비 중이에요.</p></details>
        <details><summary>문제가 있는 매물과 대화는 어떻게 신고하나요?</summary><p>매물은 상세 화면 아래의 “이 매물 신고하기”에서 사유를 골라 신고할 수 있어요. 채팅 신고는 준비 중이에요.</p></details>
      </div>
    </section>
  )
}
