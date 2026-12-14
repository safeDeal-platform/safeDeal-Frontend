import { useEffect, useState } from 'react'
import { Plus, RefreshCw, RotateCcw, Store } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { ApiError, api, type ListingStatus, type MyListing } from './api'
import { StatusBadge, errorMessage, won } from './marketplace'
import { timeAgo } from './screen'

const statusTabs: { value: ListingStatus | ''; label: string }[] = [
  { value: '', label: '전체' },
  { value: 'ACTIVE', label: '판매중' },
  { value: 'PENDING_VERIFICATION', label: '검증 대기' },
  { value: 'SOLD', label: '판매완료' },
  { value: 'BLOCKED', label: '거래 불가' },
]

const hiddenDetailNotes: Partial<Record<ListingStatus, string>> = {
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
      <MyListingResults key={status} status={status} />
    </section>
  )
}

type Page = { cursor?: string; attempt: number }
type Failure = { message: string; cursor?: string; cursorRejected: boolean }

function MyListingResults({ status }: { status: ListingStatus | '' }) {
  const [items, setItems] = useState<MyListing[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [page, setPage] = useState<Page>({ attempt: 0 })
  const [pending, setPending] = useState(true)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [checkedAt, setCheckedAt] = useState(0)
  const [movedOutNotice, setMovedOutNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const cursor = page.cursor
    api.myListings({ status: status || undefined, cursor }, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setItems((previous) => cursor ? [...previous, ...result.items] : result.items)
      setNext(result.hasNext ? result.nextCursor : null)
      setCheckedAt(Date.now())
      setFailure(null)
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return
      setFailure({ message: errorMessage(cause), cursor, cursorRejected: isCursorRejected(cause) })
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
    if (failure?.cursor && !failure.cursorRejected) load(failure.cursor)
    else {
      setItems([])
      setNext(null)
      load()
    }
  }

  useEffect(() => {
    const upcoming = items.map(revertDeadlineOf).filter((time) => time > checkedAt)
    if (upcoming.length === 0) return
    const timer = window.setTimeout(() => setCheckedAt(Date.now()), Math.min(...upcoming) - Date.now() + 50)
    return () => window.clearTimeout(timer)
  }, [items, checkedAt])

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setCheckedAt(Date.now()) }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [])

  function applyStatusChange(changed: MyListing) {
    if (status && changed.status !== status) {
      setItems((previous) => previous.filter((item) => item.publicId !== changed.publicId))
      setMovedOutNotice(`'${changed.title}' 매물을 판매중으로 되돌렸어요.`)
      return
    }
    setItems((previous) => previous.map((item) => item.publicId === changed.publicId ? changed : item))
  }

  const empty = !pending && !failure && items.length === 0
  return <>
    {movedOutNotice && <p className="callout success my-listing-moved" role="status">{movedOutNotice}</p>}
    {items.length > 0 && <ul className="my-listings">
      {items.map((item) => <MyListingRow key={item.publicId} item={item} checkedAt={checkedAt} onChange={applyStatusChange} />)}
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

function MyListingRow({ item, checkedAt, onChange }: { item: MyListing; checkedAt: number; onChange: (next: MyListing) => void }) {
  const location = useLocation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canOpen = hasPublicDetail(item.status)
  const canRevert = isStillRevertible(item, checkedAt)
  const note = hiddenDetailNotes[item.status]

  async function revert() {
    setBusy(true)
    setError('')
    try {
      const result = await api.changeListingStatus(item.publicId, 'RESTORE_MANUAL_SOLD')
      onChange({ ...item, status: result.status, soldSource: null, revertibleUntil: null })
    } catch (cause) {
      if (isRevertDeadlinePassed(cause)) {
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

function hasPublicDetail(status: ListingStatus) {
  return status === 'ACTIVE' || status === 'SOLD'
}

function revertDeadlineOf(item: MyListing) {
  return item.revertibleUntil ? Date.parse(item.revertibleUntil) : Number.NaN
}

function isStillRevertible(item: MyListing, at: number) {
  return revertDeadlineOf(item) > at
}

function isCursorRejected(cause: unknown) {
  return cause instanceof ApiError && cause.status === 400
}

function isRevertDeadlinePassed(cause: unknown) {
  return cause instanceof ApiError && cause.status === 409
}
