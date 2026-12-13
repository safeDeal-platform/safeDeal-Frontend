import { useEffect, useState } from 'react'
import { Plus, RefreshCw, RotateCcw, Store } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { ApiError, api, type ListingStatus, type MyListing } from './api'
import { StatusBadge, errorMessage, won } from './marketplace'
import { timeAgo } from './screen'

/** 상태 탭. 작성 중(DRAFT) 매물은 등록 화면이 만들지 않아 거의 없으므로 전체 탭에만 나온다. */
const statusTabs: { value: ListingStatus | ''; label: string }[] = [
  { value: '', label: '전체' },
  { value: 'ACTIVE', label: '판매중' },
  { value: 'PENDING_VERIFICATION', label: '검증 대기' },
  { value: 'SOLD', label: '판매완료' },
  { value: 'BLOCKED', label: '거래 불가' },
]

/**
 * 상세 화면(GET /api/listings/{id})은 판매중·판매완료만 돌려준다. 다른 상태를 링크로 두면 "매물을 찾을 수 없어요"로 가므로
 * 링크 대신 이유를 적는다. 판매자 본인에게만 보이는 목록이라 거래 불가라는 사실을 밝혀도 된다.
 */
const closedNotes: Partial<Record<ListingStatus, string>> = {
  PENDING_VERIFICATION: '등록 내용을 확인하고 있어요. 확인이 끝나면 공개돼요.',
  BLOCKED: '운영 정책에 따라 다른 사람에게 보이지 않아요.',
  DRAFT: '아직 공개되지 않은 매물이에요.',
}

const deadline = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Seoul' })

export function MyListingsPanel() {
  const [status, setStatus] = useState<ListingStatus | ''>('')
  return (
    <section className="panel service-panel" aria-labelledby="account-selling">
      <div className="service-row">
        <h2 id="account-selling">판매 관리</h2>
        <Link className="button sm" to="/sell"><Plus size={15} aria-hidden="true" />매물 등록</Link>
      </div>
      <div className="my-listing-tabs" role="group" aria-label="매물 상태">
        {statusTabs.map((tab) => (
          <button key={tab.value} type="button" className="chip" aria-pressed={status === tab.value} onClick={() => setStatus(tab.value)}>{tab.label}</button>
        ))}
      </div>
      {/* 탭마다 새로 그린다. 옛 탭의 목록·커서·진행 중 요청이 모두 버려져, 옛 커서를 보내 400을 받거나 늦게 온 옛 응답이 섞이지 않는다. */}
      <MyListingResults key={status} status={status} />
    </section>
  )
}

type Page = { cursor?: string; attempt: number }
type Failure = { message: string; cursor?: string; restart: boolean }

function MyListingResults({ status }: { status: ListingStatus | '' }) {
  const [items, setItems] = useState<MyListing[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [page, setPage] = useState<Page>({ attempt: 0 })
  const [pending, setPending] = useState(true)
  const [failure, setFailure] = useState<Failure | null>(null)
  // 되돌리기 버튼을 보일지 정할 때 쓰는 기준 시각. 목록을 받을 때, 가장 가까운 마감이 지날 때, 화면으로 돌아올 때 다시 잰다.
  const [now, setNow] = useState(0)
  const [moved, setMoved] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const cursor = page.cursor
    api.myListings({ status: status || undefined, cursor }, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setItems((previous) => cursor ? [...previous, ...result.items] : result.items)
      setNext(result.hasNext ? result.nextCursor : null)
      setNow(Date.now())
      setFailure(null)
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return
      // 커서가 맞지 않다는 400이면 같은 커서로 다시 불러도 또 실패하므로 첫 쪽부터 다시 부른다.
      setFailure({ message: errorMessage(cause), cursor, restart: cause instanceof ApiError && cause.status === 400 })
    }).finally(() => {
      if (!controller.signal.aborted) setPending(false)
    })
    return () => controller.abort()
  }, [page, status])

  function load(cursor?: string) {
    setPending(true)
    setFailure(null)
    setPage((previous) => ({ cursor, attempt: previous.attempt + 1 }))
  }

  function retry() {
    if (failure?.cursor && !failure.restart) load(failure.cursor)
    else {
      setItems([])
      setNext(null)
      load()
    }
  }

  // 되돌리기 마감이 지나면 버튼과 안내가 저절로 사라지게, 가장 가까운 마감 시각에 맞춰 기준 시각을 다시 잰다.
  useEffect(() => {
    const deadlines = items.map((item) => item.revertibleUntil ? Date.parse(item.revertibleUntil) : NaN).filter((time) => time > now)
    if (deadlines.length === 0) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(...deadlines) - Date.now() + 50)
    return () => window.clearTimeout(timer)
  }, [items, now])

  // 다른 탭에 가 있거나 컴퓨터가 잠든 동안에는 타이머가 늦게 돌 수 있어, 화면으로 돌아오면 시각을 다시 잰다.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setNow(Date.now()) }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [])

  function replace(changed: MyListing) {
    // 전체 탭이 아니면, 상태가 바뀌어 이 탭에 맞지 않게 된 매물은 목록에서 빼고 무엇이 바뀌었는지 알린다.
    if (status && changed.status !== status) {
      setItems((previous) => previous.filter((item) => item.publicId !== changed.publicId))
      setMoved(`'${changed.title}' 매물을 판매중으로 되돌렸어요.`)
      return
    }
    setItems((previous) => previous.map((item) => item.publicId === changed.publicId ? changed : item))
  }

  const empty = !pending && !failure && items.length === 0
  return <>
    {moved && <p className="callout success my-listing-moved" role="status">{moved}</p>}
    {items.length > 0 && <ul className="my-listings">
      {items.map((item) => <MyListingRow key={item.publicId} item={item} now={now} onChange={replace} />)}
    </ul>}
    {pending && <p className="muted" role="status">내 매물을 불러오는 중이에요.</p>}
    {empty && <div className="empty service-soon">
      <span className="empty-icon"><Store size={26} aria-hidden="true" /></span>
      <strong>{status ? '이 상태의 매물이 없어요' : '아직 올린 매물이 없어요'}</strong>
      {!status && <p>위의 매물 등록 버튼으로 첫 매물을 올려 보세요.</p>}
    </div>}
    {failure && <div className="my-listing-failure">
      <p className="error" role="alert">목록을 불러오지 못했어요. {failure.message}</p>
      <button className="button sm" type="button" onClick={retry}><RefreshCw size={15} aria-hidden="true" />다시 시도</button>
    </div>}
    {!pending && !failure && next && <button className="button my-listing-more" type="button" onClick={() => load(next)}>더 보기</button>}
  </>
}

function MyListingRow({ item, now, onChange }: { item: MyListing; now: number; onChange: (next: MyListing) => void }) {
  const location = useLocation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canOpen = item.status === 'ACTIVE' || item.status === 'SOLD'
  // status가 SOLD인지는 보지 않는다. 결제로 팔린 매물(PAYMENT)도 SOLD지만 되돌릴 수 없고, 서버는 되돌릴 수 있을 때만 마감 시각을 준다.
  const canRevert = item.revertibleUntil !== null && Date.parse(item.revertibleUntil) > now
  const note = closedNotes[item.status]

  async function revert() {
    setBusy(true)
    setError('')
    try {
      const result = await api.changeListingStatus(item.publicId, 'RESTORE_MANUAL_SOLD')
      onChange({ ...item, status: result.status, soldSource: null, revertibleUntil: null })
    } catch (cause) {
      // 마감 정각부터 서버는 409를 준다. 이 매물은 더 이상 되돌릴 수 없으니 버튼을 거둔다.
      if (cause instanceof ApiError && cause.status === 409) {
        setError('되돌릴 수 있는 시간이 지났어요.')
        onChange({ ...item, revertibleUntil: null })
      } else setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const body = <>
    <strong className="my-listing-title">{item.title}</strong>
    <span className="my-listing-price">{won.format(item.price)}원</span>
    <span className="my-listing-meta"><StatusBadge status={item.status} /><span>조회 {item.viewCount} · 찜 {item.favoriteCount}</span><time dateTime={item.createdAt}>{timeAgo(item.createdAt)}</time></span>
  </>
  return <li className="my-listing">
    {canOpen
      ? <Link className="my-listing-main" to={'/listings/' + encodeURIComponent(item.publicId)} state={{ from: location.pathname + location.search }}>{body}</Link>
      : <div className="my-listing-main">{body}</div>}
    {note && <p className="my-listing-note">{note}</p>}
    {canRevert && item.revertibleUntil && <div className="my-listing-revert">
      <button className="button sm" type="button" disabled={busy} onClick={() => void revert()}><RotateCcw size={15} aria-hidden="true" />판매중으로 되돌리기</button>
      <span className="muted">{deadline.format(new Date(item.revertibleUntil))}까지 되돌릴 수 있어요</span>
    </div>}
    {error && <p className="my-listing-error" role="alert">{error}</p>}
  </li>
}
