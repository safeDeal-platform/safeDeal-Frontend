import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowRight, BadgeCheck, CircleAlert, Eye, Headphones, Heart, ImageOff, ImagePlus, Laptop, LogIn, MapPin,
  MessageCircle, Package, PencilLine, Plus, SearchX, ShieldAlert, ShieldCheck, ShieldQuestion, Shirt,
  SlidersHorizontal, Sofa, Tent, Trash2, TrendingUp, Watch, X,
} from 'lucide-react'
import { api, authSession } from './api'
import type { Category, ListingSummary, ListingDetail, FavoriteSummary } from './api'
import { useAuth } from './auth'
import { badgeFor, badges } from './badge'
import { ListingReport } from './report'
import { timeAgo, useNarrowScreen } from './screen'
import './marketplace.css'

type Page<T> = { items: T[]; nextCursor: string | null; hasNext: boolean }
type PageLoader<T> = (cursor: string | undefined, signal: AbortSignal) => Promise<Page<T>>

export const won = new Intl.NumberFormat('ko-KR')
const date = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Seoul' })
export const conditionLabels = { NEW: '새 상품', LIKE_NEW: '거의 새것', USED: '사용감 있음', HEAVILY_USED: '사용감 많음' }
const statusLabels: Record<string, string> = {
  ACTIVE: '판매중', SOLD: '판매완료', BLOCKED: '거래 불가', DELETED: '삭제된 매물',
  DRAFT: '작성 중', PENDING_VERIFICATION: '검증 대기',
}
export const regions = [
  '서울특별시', '부산광역시', '대구광역시', '인천광역시', '광주광역시', '대전광역시', '울산광역시',
  '세종특별자치시', '경기도', '강원특별자치도', '충청북도', '충청남도', '전북특별자치도',
  '전라남도', '경상북도', '경상남도', '제주특별자치도',
]

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'
}

export function useCategories() {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api.categories(controller.signal).then((items) => {
      if (!controller.signal.aborted) setCategories(items)
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(cause))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [revision])

  return { categories, loading, error, retry: () => {
    setError('')
    setLoading(true)
    setRevision((value) => value + 1)
  } }
}

function useCursorPage<T>(load: PageLoader<T>) {
  const [items, setItems] = useState<T[]>([])
  const [cursor, setCursor] = useState<string | undefined>()
  const [done, setDone] = useState(false)
  const [pending, setPending] = useState(true)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const seen = useRef(new Set<string>())
  const initialLoad = useRef(load)

  function loadPage(nextCursor: string | undefined, loader: PageLoader<T>) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setError('')
    loader(nextCursor, controller.signal).then((page) => {
      if (controller.signal.aborted) return
      let next = page.hasNext ? page.nextCursor : null
      if (nextCursor) seen.current.add(nextCursor)
      // A cursor the list already visited would only repeat pages, so the list ends here.
      if (next && seen.current.has(next)) next = null
      setItems((previous) => nextCursor ? [...previous, ...page.items] : page.items)
      setCursor(next ?? undefined)
      setDone(!next)
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(cause))
    }).finally(() => {
      if (request.current === controller) {
        request.current = null
        setPending(false)
      }
    })
  }

  useEffect(() => {
    loadPage(undefined, initialLoad.current)
    return () => {
      request.current?.abort()
      request.current = null
    }
  }, [])

  return { items, setItems, pending, error, done, next: () => loadPage(cursor, load) }
}

export function StatusBadge({ status }: { status: string }) {
  return <span className={status === 'ACTIVE' ? 'mp-status active' : 'mp-status'}>{statusLabels[status] ?? '상태 확인 필요'}</span>
}

const badgeIcons = { verified: BadgeCheck, unverified: ShieldQuestion, suspected: ShieldAlert } as const

/** Renders the server's verification badge; renders nothing when the server sent none. */
export function VerificationBadge({ code }: { code?: string | null }) {
  const badge = badgeFor(code)
  if (!badge) return null
  const Icon = badgeIcons[badge.tone]
  return <span className={'mp-verify tone-' + badge.tone} title={badge.description}>
    <Icon size={13} aria-hidden="true" /> {badge.label}
  </span>
}

function ListingGraphic({ categoryCode }: { categoryCode?: string }) {
  const Icon = categoryCode === 'DIGITAL_AUDIO' ? Headphones
    : categoryCode?.startsWith('DIGITAL') ? Laptop
    : categoryCode?.startsWith('FASHION') ? Shirt
    : categoryCode?.startsWith('FURNITURE') ? Sofa
    : categoryCode?.startsWith('SPORT') ? Tent
    : categoryCode?.startsWith('LUXURY') ? Watch
    : Package
  return <span className="mp-listing-art" aria-hidden="true"><Icon /></span>
}

/**
 * 판매중·판매완료가 아닌 매물(제재·삭제·임시저장·검증 대기)은 찜 목록에서 제목·가격을 보여 주지 않는다.
 * 백엔드 isViewable()과 같은 기준이고(#58), 서버도 이 매물의 제목·가격을 null로 보낸다.
 * 어느 상태로 가려졌는지 구별되면 제재 사실이 드러나므로 문구는 한 가지만 쓴다.
 */
function isUnavailable(status: ListingSummary['status']) {
  return status !== 'ACTIVE' && status !== 'SOLD'
}

function ListingCard({ listing, categoryName, children }: {
  listing: Pick<ListingSummary, 'publicId' | 'title' | 'price' | 'status'> & Partial<ListingSummary>
  categoryName?: string
  children?: ReactNode
}) {
  const location = useLocation()
  const canOpen = listing.status === 'ACTIVE' || listing.status === 'SOLD'
  const region = [listing.regionSido, listing.regionSigungu].filter(Boolean).join(' ')
  const content = <>
    <div className="mp-card-media">
      {listing.thumbnailUrl
        ? <img className="mp-card-photo" src={listing.thumbnailUrl} alt="" loading="lazy" />
        : <ListingGraphic categoryCode={listing.categoryCode} />}
      <VerificationBadge code={listing.verificationBadge} />
    </div>
    <div className="mp-card-info">
      <h3>{listing.title}</h3>
      <strong>{won.format(listing.price)}원</strong>
      <div className="mp-card-status"><StatusBadge status={listing.status} />{categoryName && <span>{categoryName}</span>}</div>
      {(region || listing.createdAt) && <span className="mp-card-region">
        {region && <><MapPin size={13} aria-hidden="true" /><span>{region}</span></>}
        {listing.createdAt && <time dateTime={listing.createdAt}>{timeAgo(listing.createdAt)}</time>}
      </span>}
    </div>
  </>
  return <article className={'mp-listing-card' + (listing.status === 'SOLD' ? ' is-sold' : '')}>
    {canOpen ? <Link className="mp-card-link" to={'/listings/' + encodeURIComponent(listing.publicId)} state={{ from: location.pathname + location.search }}>{content}</Link> : <div>{content}</div>}
    {children}
  </article>
}

function CatalogHero() {
  return <section className="mp-hero">
    <div className="mp-hero-copy">
      <p className="mp-hero-kicker"><ShieldCheck size={16} aria-hidden="true" /> 인증샷 검증 중고마켓</p>
      <h1>인증샷으로 확인한<br />중고거래</h1>
      <p>판매자가 챌린지 코드를 적어 찍은 인증샷을 서버가 검증해, 매물마다 배지로 보여 줘요.</p>
      <div className="mp-hero-actions">
        <Link className="mp-hero-action is-solid" to="/sell"><Plus size={16} aria-hidden="true" /> 내 물건 팔기</Link>
        <Link className="mp-hero-action" to="/prices" state={{ from: '/' }}><TrendingUp size={16} aria-hidden="true" /> 거래 시세 보기 <ArrowRight size={15} aria-hidden="true" /></Link>
      </div>
    </div>
    <ul className="mp-hero-badges" aria-label="검증 배지 안내">
      {Object.values(badges).map((badge) => {
        const Icon = badgeIcons[badge.tone]
        return <li key={badge.tone} className={'tone-' + badge.tone}>
          <strong><Icon size={15} aria-hidden="true" /> {badge.label}</strong>
          <span>{badge.description}</span>
        </li>
      })}
    </ul>
  </section>
}

/** 상품군 바로가기. 누르면 다른 필터는 그대로 두고 상품군만 바꾼다. */
function CategoryShortcuts({ categories, filters }: { categories: Category[]; filters: Filters }) {
  const roots = categories.filter((category) => category.depth === 1)
  if (!roots.length) return null
  const selected = categories.find(({ code }) => code === filters.categoryCode)
  const selectedRoot = selected?.parentCode ?? selected?.code ?? ''
  const target = (code: string) => {
    const next = new URLSearchParams()
    for (const field of filterFields) {
      const value = field === 'categoryCode' ? code : filters[field]
      if (value) next.set(field, value)
    }
    const query = next.toString()
    return query ? '/?' + query : '/'
  }
  return <nav className="mp-shortcuts" aria-label="상품군 바로가기">
    <Link className="chip" to={target('')} aria-current={filters.categoryCode ? undefined : 'true'}>전체</Link>
    {roots.map((root) => <Link key={root.code} className="chip" to={target(root.code)}
      aria-current={selectedRoot === root.code ? 'true' : undefined}>{root.name}</Link>)}
  </nav>
}

function CategoryOptions({ categories }: { categories: Category[] }) {
  const roots = categories.filter((category) => category.depth === 1)
  return roots.map((root) => <optgroup key={root.code} label={root.name}>
    <option value={root.code}>{root.name} 전체</option>
    {categories.filter((category) => category.parentCode === root.code).map((category) =>
      <option key={category.code} value={category.code}>{category.name}</option>)}
  </optgroup>)
}

function RegionSuggestions() {
  return <datalist id="market-regions">{regions.map((region) => <option key={region} value={region} />)}</datalist>
}

const filterFields = ['categoryCode', 'regionSido', 'regionSigungu', 'minPrice', 'maxPrice'] as const
type Filters = Partial<Record<typeof filterFields[number], string>>

function CatalogFilters({ filters, categories, update, categoriesLoading }: {
  filters: Filters
  categories: Category[]
  update: (search: URLSearchParams) => void
  categoriesLoading: boolean
}) {
  const narrow = useNarrowScreen()
  const active = filterFields.filter((field) => filters[field]).length
  // 좁은 화면에서는 필터가 첫 화면을 다 차지하지 않게 접어 둔다. 이미 건 필터가 있으면 펼쳐서 보여 준다.
  const [expanded, setExpanded] = useState(active > 0)
  const [error, setError] = useState('')
  const [categoryCode, setCategoryCode] = useState(filters.categoryCode ?? '')
  const open = !narrow || expanded
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const minimum = values.get('minPrice') as string
    const maximum = values.get('maxPrice') as string
    if (minimum && maximum && Number(minimum) > Number(maximum)) {
      setError('최소 가격은 최대 가격 이하여야 합니다.')
      return
    }
    const next = new URLSearchParams()
    for (const field of filterFields) {
      const value = field === 'categoryCode' ? categoryCode : String(values.get(field) ?? '').trim()
      if (value) next.set(field, value)
    }
    setError('')
    update(next)
  }
  return <form className="mp-filters panel" aria-label="매물 필터" onSubmit={submit}>
    {narrow && <button type="button" className="mp-filter-toggle" aria-expanded={expanded} aria-controls="mp-filter-fields"
      onClick={() => setExpanded((value) => !value)}>
      <SlidersHorizontal size={17} aria-hidden="true" /> 상세 필터
      {active > 0 && <span className="pill">{active}개 적용 중</span>}
      <span className="mp-filter-toggle-state">{expanded ? '접기' : '펼치기'}</span>
    </button>}
    <div id="mp-filter-fields" className="mp-filter-body" hidden={!open}>
      <div className="mp-filter-grid">
        <label className="field">카테고리<select name="categoryCode" value={categoryCode} onChange={(event) => setCategoryCode(event.target.value)} disabled={categoriesLoading || !categories.length}>
          <option value="">{categoriesLoading ? '카테고리 불러오는 중' : '전체 카테고리'}</option>
          {categoryCode && !categories.some(({ code }) => code === categoryCode) && <option value={categoryCode}>{categoryCode}</option>}
          <CategoryOptions categories={categories} />
        </select></label>
        <label className="field">시·도<input name="regionSido" list="market-regions" maxLength={20} placeholder="예: 서울특별시" defaultValue={filters.regionSido} /></label>
        <label className="field">시·군·구<input name="regionSigungu" maxLength={20} placeholder="예: 강남구" defaultValue={filters.regionSigungu} /></label>
        <label className="field">최소 가격 (원)<input name="minPrice" type="number" inputMode="numeric" min={0} max={100000000} placeholder="0" defaultValue={filters.minPrice} /></label>
        <label className="field">최대 가격 (원)<input name="maxPrice" type="number" inputMode="numeric" min={0} max={100000000} placeholder="제한 없음" defaultValue={filters.maxPrice} /></label>
        <div className="mp-filter-actions">
          <button className="button ghost" type="button" onClick={(event) => {
            event.currentTarget.form?.reset()
            setCategoryCode('')
            setError('')
            update(new URLSearchParams())
          }}>초기화</button>
          <button className="button primary" type="submit">필터 적용</button>
        </div>
      </div>
      <RegionSuggestions />
      {error && <p className="mp-error" role="alert">{error}</p>}
    </div>
  </form>
}

function CardSkeletons({ label }: { label: string }) {
  return <div className="mp-grid" role="status">
    <span className="visually-hidden">{label}</span>
    {Array.from({ length: 10 }, (_, index) => <div key={index} className="mp-listing-card mp-card-skeleton" aria-hidden="true">
      <div className="mp-card-media skeleton" />
      <div className="mp-card-info">
        <span className="skeleton" /><span className="skeleton" /><span className="skeleton" />
      </div>
    </div>)}
  </div>
}

function ListingResults({ filters, categories }: { filters: Filters; categories: Category[] }) {
  const page = useCursorPage<ListingSummary>((cursor, signal) => api.listings({ ...filters, cursor }, signal))
  const filtered = filterFields.some((field) => filters[field])
  return <section className="mp-results" aria-label="매물 목록">
    {page.items.length > 0 && <div className="mp-grid">
      {page.items.map((listing) => <ListingCard key={listing.publicId} listing={listing} categoryName={categories.find(({ code }) => code === listing.categoryCode)?.name} />)}
    </div>}
    {page.pending && (page.items.length
      ? <p className="mp-loading" role="status">매물을 불러오는 중입니다.</p>
      : <CardSkeletons label="매물을 불러오는 중입니다." />)}
    {page.error && <div className="empty" role="alert">
      <span className="empty-icon is-danger"><CircleAlert size={26} aria-hidden="true" /></span>
      <p>{page.error}</p><button className="button" onClick={page.next}>다시 시도</button>
    </div>}
    {!page.pending && !page.error && !page.items.length && <div className="empty">
      <span className="empty-icon"><SearchX size={26} aria-hidden="true" /></span>
      <strong>조건에 맞는 매물이 없어요.</strong>
      <p>{filtered ? '필터를 바꾸거나 초기화해서 다시 찾아보세요.' : '첫 매물을 올려 보세요.'}</p>
      {filtered ? <Link className="button" to="/">필터 초기화</Link> : <Link className="button primary" to="/sell">판매하기</Link>}
    </div>}
    {!page.pending && !page.error && !page.done && <div className="mp-load-more"><button className="button lg" onClick={page.next}>매물 더 보기</button></div>}
  </section>
}

export function BrowsePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { categories, loading, error, retry } = useCategories()
  const filters: Filters = {}
  for (const field of filterFields) {
    const value = searchParams.get(field)?.trim()
    if (value) filters[field] = value
  }
  // A filter change remounts both the form and the results; as siblings they need distinct keys.
  const filterKey = JSON.stringify(filters)
  return <>
    <CatalogHero />
    <div className="mp-section-heading">
      <h2>전체 매물</h2>
      <span className="mp-sort">최신순</span>
    </div>
    <CategoryShortcuts categories={categories} filters={filters} />
    <CatalogFilters key={'filters:' + filterKey} filters={filters} categories={categories} update={setSearchParams} categoriesLoading={loading} />
    {error && <div className="mp-inline-alert" role="alert"><span>카테고리를 불러오지 못했습니다.</span><button className="button sm" onClick={retry}>다시 시도</button></div>}
    <ListingResults key={'results:' + filterKey} filters={filters} categories={categories} />
  </>
}

type FavoriteState = { value: boolean | null; error: string }

async function collectFavoriteIds() {
  const ids = new Set<string>()
  const visited = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await api.favorites(cursor)
    page.items.forEach((item) => ids.add(item.listing.publicId))
    cursor = page.hasNext ? page.nextCursor ?? undefined : undefined
    if (cursor && visited.has(cursor)) break
    if (cursor) visited.add(cursor)
  } while (cursor)
  return ids
}

// Fallback for when the detail answers favorited: null to a signed-in viewer (for example an
// expired token the server read as anonymous). The favorite list is read once per session and
// kept in sync with this tab's own toggles instead of being scanned on every detail view.
let favoriteCache: { session: number; ids: Promise<Set<string>> } | undefined

function favoriteIds(session: number) {
  if (favoriteCache?.session === session) return favoriteCache.ids
  const ids: Promise<Set<string>> = collectFavoriteIds().catch((cause: unknown) => {
    if (favoriteCache?.ids === ids) favoriteCache = undefined
    throw cause
  })
  favoriteCache = { session, ids }
  return ids
}

function rememberFavorite(session: number, id: string, favorited: boolean) {
  if (favoriteCache?.session !== session) return
  favoriteCache.ids.then((ids) => { if (favorited) ids.add(id); else ids.delete(id) }, () => undefined)
}

async function findFavorite(session: number, id: string) {
  return (await favoriteIds(session)).has(id)
}

function DetailMedia({ listing }: { listing: ListingDetail }) {
  const images = [...(listing.images ?? [])].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)))
  const [selected, setSelected] = useState(0)
  const current = images[Math.min(selected, images.length - 1)]
  if (!current) {
    return <div className="mp-detail-media panel is-empty">
      <ListingGraphic categoryCode={listing.category.code} />
      <p><ImageOff size={15} aria-hidden="true" /> 등록된 사진이 없어요.</p>
    </div>
  }
  return <div className="mp-detail-media panel">
    <img className="mp-detail-photo" src={current.url} alt={listing.title + ' 사진 ' + (selected + 1)} />
    {images.length > 1 && <div className="mp-thumbs" role="group" aria-label="사진 고르기">
      {images.map((image, index) => <button key={image.url + index} type="button" aria-pressed={index === selected}
        aria-label={'사진 ' + (index + 1) + ' 보기'} onClick={() => setSelected(index)}>
        <img src={image.url} alt="" />
      </button>)}
    </div>}
  </div>
}

type OwnerStep = 'idle' | 'confirm-delete' | 'busy'

function OwnerActions({ listing, onChange }: { listing: ListingDetail; onChange: (next: ListingDetail | null) => void }) {
  const [step, setStep] = useState<OwnerStep>('idle')
  const [error, setError] = useState('')

  async function run(work: () => Promise<void>) {
    setStep('busy')
    setError('')
    try {
      await work()
      setStep('idle')
    } catch (cause) {
      setError(errorMessage(cause))
      setStep('idle')
    }
  }

  const sold = listing.status === 'SOLD'
  return <div className="mp-owner stack">
    <p className="mp-owner-note">내가 올린 매물이에요. 채팅은 구매자가 먼저 시작해요.</p>
    {step === 'confirm-delete' ? <div className="mp-inline-alert" role="alert">
      <span>매물을 삭제하면 목록과 검색에서 사라져요. 삭제할까요?</span>
      <div className="actions">
        <button type="button" className="button mp-danger" onClick={() => void run(async () => {
          await api.deleteListing(listing.publicId)
          onChange(null)
        })}>삭제</button>
        <button type="button" className="button" onClick={() => setStep('idle')}>취소</button>
      </div>
    </div> : <div className="mp-owner-actions">
      <button type="button" className="button primary" disabled={step === 'busy'} onClick={() => void run(async () => {
        const result = await api.changeListingStatus(listing.publicId, sold ? 'RESTORE_MANUAL_SOLD' : 'MARK_SOLD')
        onChange({ ...listing, status: result.status })
      })}>{sold ? '판매중으로 되돌리기' : '판매완료로 바꾸기'}</button>
      {/* The backend edits ACTIVE and PENDING_VERIFICATION listings only, and the detail never shows the latter. */}
      {listing.status === 'ACTIVE' && <Link className="button" to={'/listings/' + encodeURIComponent(listing.publicId) + '/edit'}
        aria-disabled={step === 'busy'} onClick={(event) => { if (step === 'busy') event.preventDefault() }}><PencilLine size={16} aria-hidden="true" />수정</Link>}
      <button type="button" className="button mp-danger" disabled={step === 'busy'} onClick={() => setStep('confirm-delete')}><Trash2 size={16} aria-hidden="true" />삭제</button>
    </div>}
    {sold && <p className="mp-note">직접 판매완료로 바꾼 매물은 24시간 안에만 되돌릴 수 있어요.</p>}
    {error && <p className="mp-error" role="alert">{error}</p>}
  </div>
}

function ListingDetailContent({ listing, onChange }: { listing: ListingDetail; onChange: (next: ListingDetail | null) => void }) {
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const isOwner = Boolean(listing.seller && auth.account && auth.account.publicId === listing.seller.publicId)
  const badge = badgeFor(listing.verificationBadge)
  const [favorite, setFavorite] = useState<FavoriteState>({ value: null, error: '' })
  const [favoriteRetry, setFavoriteRetry] = useState(0)
  const [favoriteBusy, setFavoriteBusy] = useState(false)
  // favoriteCount is the server's count at load time; this tab's own toggles move it by one.
  const [countDelta, setCountDelta] = useState(0)
  const [chatBusy, setChatBusy] = useState(false)
  const [chatError, setChatError] = useState('')
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!auth.authenticated || isOwner) return
    // When the server says whether this viewer favorited the listing, the list scan is skipped.
    if (typeof listing.favorited === 'boolean') {
      setFavorite({ value: listing.favorited, error: '' })
      return
    }
    const controller = new AbortController()
    findFavorite(auth.sessionKey, listing.publicId).then((value) => {
      if (!controller.signal.aborted) setFavorite({ value, error: '' })
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setFavorite({ value: null, error: errorMessage(cause) })
    })
    return () => controller.abort()
  }, [auth.authenticated, auth.sessionKey, isOwner, listing.publicId, listing.favorited, favoriteRetry])

  const from = location.pathname + location.search
  const signIn = () => navigate('/login', { state: { from } })

  async function toggleFavorite() {
    if (!auth.authenticated) {
      signIn()
      return
    }
    if (favorite.value === null || favoriteBusy) return
    setFavoriteBusy(true)
    setFavorite((current) => ({ ...current, error: '' }))
    try {
      const result = await api.favorite(listing.publicId, !favorite.value)
      rememberFavorite(auth.sessionKey, listing.publicId, result.favorited)
      if (result.favorited !== favorite.value) setCountDelta((delta) => delta + (result.favorited ? 1 : -1))
      setFavorite({ value: result.favorited, error: '' })
    } catch (cause) {
      setFavorite((current) => ({ ...current, error: errorMessage(cause) }))
    } finally {
      setFavoriteBusy(false)
    }
  }

  async function openChat() {
    if (!auth.authenticated) {
      signIn()
      return
    }
    if (chatBusy) return
    setChatBusy(true)
    setChatError('')
    try {
      const result = await api.createChat(listing.publicId)
      if (!mounted.current) return
      navigate('/chat?room=' + encodeURIComponent(result.roomId), { state: {
        from, listing: { publicId: listing.publicId, title: listing.title, price: listing.price },
      } })
    } catch (cause) {
      setChatError(errorMessage(cause))
    } finally {
      setChatBusy(false)
    }
  }

  const favorited = auth.authenticated && favorite.value === true
  const region = [listing.region.sido, listing.region.sigungu].filter(Boolean).join(' ')
  const priceLink = <Link className="button soft block" to={'/prices?category=' + encodeURIComponent(listing.category.code)} state={{ from }}>
    <TrendingUp size={17} aria-hidden="true" /> 시세 보기</Link>
  return <div className="mp-detail-grid">
    <DetailMedia listing={listing} />
    <div className="mp-detail-body panel">
      <p className="mp-detail-path">{[listing.category.parentName, listing.category.name].filter(Boolean).join(' › ')}</p>
      <div className="actions"><StatusBadge status={listing.status} /><VerificationBadge code={listing.verificationBadge} /></div>
      <h1>{listing.title}</h1>
      <strong className="mp-detail-price">{won.format(listing.price)}원</strong>
      <dl className="mp-detail-facts">
        <div><dt>상품 상태</dt><dd>{conditionLabels[listing.itemCondition]}</dd></div>
        <div><dt>등록 지역</dt><dd>{region}</dd></div>
        <div><dt>등록일</dt><dd>{date.format(new Date(listing.createdAt))}</dd></div>
        <div><dt>조회</dt><dd>{won.format(listing.viewCount)} · 찜 {won.format(Math.max(0, listing.favoriteCount + countDelta))}</dd></div>
      </dl>
      {listing.seller ? <div className="mp-seller">
        <span className="mp-avatar" aria-hidden="true">{listing.seller.nickname.slice(0, 1)}</span>
        <span className="mp-seller-name"><small>판매자</small><strong>{listing.seller.nickname}</strong></span>
        <span className="mp-seller-trust">신뢰도 {listing.seller.trustScore.toFixed(1)}</span>
      </div> : <div className="mp-seller">
        <span className="mp-avatar" aria-hidden="true">?</span>
        <span className="mp-seller-name"><strong>판매자 정보 없음</strong><small>탈퇴했거나 확인할 수 없는 회원이에요.</small></span>
      </div>}
      {isOwner ? <OwnerActions listing={listing} onChange={onChange} /> : <div className="mp-detail-cta">
        <button type="button" className="button lg mp-heart-button" aria-pressed={favorited}
          disabled={!auth.ready || favoriteBusy || (auth.authenticated && favorite.value === null) || (listing.status !== 'ACTIVE' && !favorited)}
          onClick={toggleFavorite}><Heart size={18} fill={favorited ? 'currentColor' : 'none'} aria-hidden="true" /> {favorited ? '찜 해제' : '찜하기'}</button>
        <button type="button" className="button primary lg" disabled={!auth.ready || chatBusy} onClick={openChat}>
          <MessageCircle size={18} aria-hidden="true" /> {chatBusy ? '연결 중' : listing.status === 'SOLD' ? '기존 채팅 열기' : '채팅방 열기'}
        </button>
      </div>}
      {priceLink}
      {favorite.error && <div className="mp-inline-alert" role="alert">{favorite.error}
        {favorite.value === null && <button className="button sm" onClick={() => {
          setFavorite({ value: null, error: '' })
          setFavoriteRetry((value) => value + 1)
        }}>찜 상태 다시 확인</button>}
      </div>}
      {chatError && <p className="mp-error" role="alert">{chatError}</p>}
      {!auth.authenticated && auth.ready && !isOwner && <p className="mp-note"><LogIn size={14} aria-hidden="true" /> 찜과 채팅은 로그인한 뒤에 쓸 수 있어요.</p>}
    </div>
    {badge && <div className={'mp-badge-note tone-' + badge.tone}>
      <VerificationBadge code={listing.verificationBadge} />
      <span>{badge.description}</span>
    </div>}
    <section className="mp-detail-description panel">
      <h2>상품 설명</h2>
      <p>{listing.description}</p>
      <p className="mp-detail-stats"><Eye size={14} aria-hidden="true" /> 조회 {won.format(listing.viewCount)} · {timeAgo(listing.createdAt)} 등록</p>
      {!isOwner && <ListingReport key={listing.publicId} listingId={listing.publicId} />}
    </section>
  </div>
}

function ListingRequest({ id }: { id: string }) {
  const auth = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const edited = (location.state as { edited?: boolean } | null)?.edited === true
  // favorited and favoriteCount belong to the viewer the detail was fetched for, so a detail
  // loaded under another session (logout, a different account) is never shown and is fetched again.
  const [loaded, setLoaded] = useState<{ listing: ListingDetail; session: number } | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const session = auth.sessionKey
  const listing = loaded?.session === session ? loaded.listing : null

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api.listing(id, controller.signal).then((data) => {
      if (!controller.signal.aborted) setLoaded({ listing: data, session })
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(cause))
    })
    return () => controller.abort()
  }, [id, revision, session])

  if (error) return <div className="empty" role="alert">
    <span className="empty-icon is-danger"><CircleAlert size={26} aria-hidden="true" /></span>
    <p>{error}</p>
    <div className="actions">
      <button className="button" onClick={() => {
        setError('')
        setRevision((value) => value + 1)
      }}>다시 시도</button>
      <Link className="button ghost" to="/">매물 목록으로</Link>
    </div>
  </div>
  if (!listing) return <div className="mp-detail-grid mp-detail-skeleton" role="status">
    <span className="visually-hidden">매물 정보를 불러오는 중입니다.</span>
    <div className="skeleton" aria-hidden="true" /><div className="skeleton" aria-hidden="true" />
  </div>
  return <>
    {edited && <p className="callout success mp-flash" role="status"><BadgeCheck size={18} aria-hidden="true" /><span className="callout-body">매물 정보를 수정했어요.</span></p>}
    <ListingDetailContent key={session} listing={listing} onChange={(next) => {
    // A sold/delete request from an ended session can finish after the new session's detail
    // arrived; applying it would hide that detail (session mismatch) with nothing left to refetch.
    if (authSession.getSnapshot().sessionKey !== session) return
    if (next) setLoaded({ listing: next, session })
    else navigate('/account?tab=selling', { replace: true, state: { deleted: listing.title } })
  }} />
  </>
}

export function ListingPage() {
  const { id } = useParams()
  return id ? <ListingRequest key={id} id={id} /> : <p className="empty">매물을 찾을 수 없습니다.</p>
}

function FavoriteResults({ session }: { session: number }) {
  const page = useCursorPage<FavoriteSummary>((cursor, signal) => api.favorites(cursor, signal))
  const [removing, setRemoving] = useState<string[]>([])
  const [removeError, setRemoveError] = useState('')
  const removed = useRef(new Set<string>())

  async function remove(id: string) {
    setRemoving((previous) => [...previous, id])
    setRemoveError('')
    try {
      const result = await api.favorite(id, false)
      rememberFavorite(session, id, result.favorited)
      if (!result.favorited) {
        removed.current.add(id)
        page.setItems((items) => items.filter((item) => item.listing.publicId !== id))
      }
    } catch (cause) {
      setRemoveError(errorMessage(cause))
    } finally {
      setRemoving((previous) => previous.filter((value) => value !== id))
    }
  }

  const unheart = (id: string, label: string) => <div className="mp-card-actions"><button type="button" className="mp-heart-toggle" aria-pressed="true"
    disabled={removing.includes(id)} aria-label={label} title="찜 해제"
    onClick={() => void remove(id)}><Heart size={18} fill="currentColor" aria-hidden="true" /></button></div>

  return <>
    {removeError && <p className="mp-error" role="alert">{removeError}</p>}
    {page.items.length > 0 && <div className="mp-grid">
      {page.items.filter(({ listing }) => !removed.current.has(listing.publicId)).map(({ listing }) => isUnavailable(listing.status) || listing.title === null || listing.price === null ? (
        <article key={listing.publicId} className="mp-listing-card mp-listing-unavailable">
          <div>
            <div className="mp-card-media"><ListingGraphic /></div>
            <div className="mp-card-info">
              <h3>더 이상 볼 수 없는 매물</h3>
              <span className="muted">지금은 공개되지 않은 매물이에요.</span>
            </div>
          </div>
          {unheart(listing.publicId, '볼 수 없는 매물 찜 해제')}
        </article>
      ) : (
        <ListingCard key={listing.publicId} listing={{ ...listing, title: listing.title ?? '', price: listing.price ?? 0 }}>
          {unheart(listing.publicId, listing.title + ' 찜 해제')}
        </ListingCard>
      ))}
    </div>}
    {page.pending && (page.items.length
      ? <p className="mp-loading" role="status">찜 목록을 불러오는 중입니다.</p>
      : <CardSkeletons label="찜 목록을 불러오는 중입니다." />)}
    {page.error && <div className="empty" role="alert">
      <span className="empty-icon is-danger"><CircleAlert size={26} aria-hidden="true" /></span>
      <p>{page.error}</p><button className="button" onClick={page.next}>다시 시도</button>
    </div>}
    {!page.pending && !page.error && !page.items.length && <div className="empty">
      <span className="empty-icon"><Heart size={26} aria-hidden="true" /></span>
      <strong>찜한 매물이 없어요.</strong>
      <p>마음에 드는 매물에서 하트를 누르면 여기에 모여요.</p>
      <Link className="button primary" to="/">매물 둘러보기</Link>
    </div>}
    {!page.pending && !page.error && !page.done && <div className="mp-load-more"><button className="button lg" onClick={page.next}>찜 목록 더 보기</button></div>}
  </>
}

/** 로그인해야 쓰는 화면에 로그인 전 방문자가 왔을 때. */
export function SignInPrompt({ icon, title, children, from }: { icon: ReactNode; title: string; children: string; from: unknown }) {
  return <div className="empty">
    <span className="empty-icon">{icon}</span>
    <strong>{title}</strong>
    <p>{children}</p>
    <div className="actions">
      <Link className="button primary" to="/login" state={{ from }}>로그인</Link>
      <Link className="button" to="/signup" state={{ from }}>회원가입</Link>
    </div>
  </div>
}

export function FavoritesPage() {
  const auth = useAuth()
  return <section>
    <div className="page-heading"><h1>찜한 매물</h1><p>다시 보고 싶은 매물을 모아 두는 곳이에요.</p></div>
    {!auth.ready ? <CardSkeletons label="로그인 상태를 확인하는 중입니다." /> : auth.authenticated
      ? <FavoriteResults key={auth.sessionKey} session={auth.sessionKey} />
      : <SignInPrompt icon={<Heart size={26} aria-hidden="true" />} title="로그인하면 찜한 매물을 볼 수 있어요." from="/favorites">마음에 드는 매물을 찜해 두고 가격이 내리면 알림을 받아 보세요.</SignInPrompt>}
  </section>
}


type SaleDraft = {
  title: string
  description: string
  categoryRoot: string
  categoryCode: string
  condition: keyof typeof conditionLabels | ''
  price: string
  tradeMethod: '' | 'DIRECT' | 'SAFE'
  province: string
  district: string
  meeting: string
  shipping: string
  photos: File[]
}

const emptyDraft: SaleDraft = {
  title: '', description: '', categoryRoot: '', categoryCode: '', condition: '', price: '',
  tradeMethod: '', province: '', district: '', meeting: '', shipping: '', photos: [],
}

// Keep unsent locations and photos only in the current tab's memory.
let rememberedDraft: { owner: number; value: SaleDraft } | undefined

function DraftPhoto({ photo, label, remove }: { photo: File; label: string; remove: () => void }) {
  const [source, setSource] = useState('')
  useEffect(() => {
    const url = URL.createObjectURL(photo)
    setSource(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])
  return <div className="mp-draft-photo">
    {source && <img src={source} alt={label} />}
    <button type="button" aria-label={label + ' 삭제'} onClick={remove}><X size={15} /></button>
  </div>
}

export function formatMoneyInput(value: string, limit: number) {
  const digits = value.replace(/[^0-9]/g, '').slice(0, String(limit).length)
  if (!digits) return ''
  const parsed = Number(digits)
  return parsed <= limit ? won.format(parsed) : null
}

function DraftForm({ owner }: { owner: number }) {
  const { categories, loading, error: categoryError, retry } = useCategories()
  const [draft, setDraft] = useState<SaleDraft>(() =>
    rememberedDraft?.owner === owner ? rememberedDraft.value : emptyDraft)
  const [photoError, setPhotoError] = useState('')
  const [saved, setSaved] = useState(false)

  function update<K extends keyof SaleDraft>(field: K, value: SaleDraft[K]) {
    const next = { ...draft, [field]: value }
    if (field === 'categoryRoot') next.categoryCode = ''
    if (field === 'province') {
      next.district = ''
      next.meeting = ''
    }
    if (field === 'tradeMethod') {
      if (value === 'DIRECT') next.shipping = ''
      if (value === 'SAFE') next.meeting = ''
    }
    setDraft(next)
    rememberedDraft = { owner, value: next }
    setSaved(false)
  }

  function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.currentTarget.files ?? [])
    const accepted = picked.filter((photo) => ['image/jpeg', 'image/png', 'image/webp'].includes(photo.type))
    const room = 5 - draft.photos.length
    if (picked.length !== accepted.length) setPhotoError('JPG, PNG, WEBP 사진만 추가할 수 있어요.')
    else if (accepted.length > room) setPhotoError('상품 사진은 최대 5장까지 추가할 수 있어요.')
    else setPhotoError('')
    update('photos', [...draft.photos, ...accepted.slice(0, room)])
    event.currentTarget.value = ''
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    rememberedDraft = { owner, value: draft }
    setSaved(true)
  }

  const leafCategories = categories.filter((category) => category.parentCode === draft.categoryRoot)
  return <form className="mp-sale-grid" onSubmit={save}>
    <div className="mp-sale-sections">
      <section className="panel mp-sale-panel">
        <div className="mp-sale-panel-header"><div><h2>상품 사진</h2><p>첫 번째 사진이 대표 사진이 돼요. 최대 5장까지 넣을 수 있어요.</p></div><span className="pill neutral">{draft.photos.length} / 5</span></div>
        <div className="mp-photo-grid">
          {draft.photos.map((photo, index) => <DraftPhoto key={photo.name + ':' + photo.lastModified + ':' + index}
            photo={photo} label={index === 0 ? '대표 사진' : '상품 사진 ' + (index + 1)}
            remove={() => { setPhotoError(''); update('photos', draft.photos.filter((_, position) => position !== index)) }} />)}
          {draft.photos.length < 5 && <label className="mp-photo-picker">
            <ImagePlus size={24} aria-hidden="true" /><span>사진 추가</span><input aria-label="상품 사진 추가" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={addPhotos} />
          </label>}
        </div>
        {photoError && <p className="mp-error" role="alert">{photoError}</p>}
        <p className="mp-note">JPG, PNG, WEBP 사진을 고를 수 있어요. 고른 사진은 이 화면에서 미리 볼 수 있어요.</p>
      </section>
      <section className="panel mp-sale-panel">
        <div className="mp-sale-panel-header"><div><h2>상품 정보</h2><p>상품명과 상태를 알아보기 쉽게 적어 주세요.</p></div></div>
        <label className="field">상품명<input value={draft.title} maxLength={100} placeholder="예: 소니 WH-1000XM5 무선 헤드폰" onChange={(event) => update('title', event.target.value)} /></label>
        <div className="mp-fields-two">
          <label className="field">상품군<select disabled={loading || !categories.length} value={draft.categoryRoot} onChange={(event) => update('categoryRoot', event.target.value)}>
            <option value="">상품군 선택</option>
            {categories.filter((category) => category.depth === 1).map((category) => <option key={category.code} value={category.code}>{category.name}</option>)}
          </select></label>
          <label className="field">상품 유형<select disabled={!leafCategories.length} value={draft.categoryCode} onChange={(event) => update('categoryCode', event.target.value)}>
            <option value="">상품 유형 선택</option>
            {leafCategories.map((category) => <option key={category.code} value={category.code}>{category.name}</option>)}
          </select></label>
        </div>
        {categoryError && <div className="mp-inline-alert" role="alert"><span>카테고리를 불러오지 못했습니다.</span><button type="button" className="button sm" onClick={retry}>다시 시도</button></div>}
        <label className="field">상품 상태<select value={draft.condition} onChange={(event) => update('condition', event.target.value as SaleDraft['condition'])}>
          <option value="">상품 상태 선택</option>
          {Object.entries(conditionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="field">상품 설명<textarea value={draft.description} rows={6} maxLength={2000} placeholder="사용 기간, 구성품, 하자 여부를 알려 주세요." onChange={(event) => update('description', event.target.value)} />
          <small className="field-hint mp-count">{draft.description.length.toLocaleString('ko-KR')} / 2,000자</small></label>
      </section>
      <section className="panel mp-sale-panel">
        <div className="mp-sale-panel-header"><div><h2>가격과 거래 방식</h2><p>판매 가격과 거래 방법을 정해 주세요.</p></div></div>
        <label className="field">판매 가격 <span className="mp-money-field"><input value={draft.price} inputMode="numeric" placeholder="0"
          onChange={(event) => { const value = formatMoneyInput(event.target.value, 100000000); if (value !== null) update('price', value) }} /><span>원</span></span></label>
        <fieldset className="mp-trade-choice">
          <legend>거래 방식</legend>
          <label className={draft.tradeMethod === 'DIRECT' ? 'selected' : ''}><input type="radio" name="tradeMethod"
            checked={draft.tradeMethod === 'DIRECT'} onChange={() => update('tradeMethod', 'DIRECT')} /> <span>직거래<small>구매자와 만나 물건을 전달해요.</small></span></label>
          <label className={draft.tradeMethod === 'SAFE' ? 'selected' : ''}><input type="radio" name="tradeMethod"
            checked={draft.tradeMethod === 'SAFE'} onChange={() => update('tradeMethod', 'SAFE')} /> <span>안전거래<small>안전결제로 온라인에서 거래해요.</small></span></label>
        </fieldset>
        {draft.tradeMethod === 'SAFE' && <label className="field">택배비 <span className="mp-money-field"><input value={draft.shipping} inputMode="numeric" placeholder="무료배송은 0"
          onChange={(event) => { const value = formatMoneyInput(event.target.value, 100000000); if (value !== null) update('shipping', value) }} /><span>원</span></span></label>}
        {draft.tradeMethod && <>
          <h3 className="mp-sub-heading">거래 지역 <span className="pill neutral">{draft.tradeMethod === 'DIRECT' ? '직거래 시 필요' : '선택'}</span></h3>
          <div className="mp-fields-two">
            <label className="field">시·도<select value={draft.province} onChange={(event) => update('province', event.target.value)}>
              <option value="">시·도 선택</option>
              {regions.map((region) => <option key={region} value={region}>{region}</option>)}
            </select></label>
            <label className="field">시·군·구<input disabled={!draft.province} value={draft.district} maxLength={20} placeholder="예: 강남구"
              onChange={(event) => update('district', event.target.value)} /></label>
          </div>
        </>}
        {draft.tradeMethod === 'DIRECT' && <label className="field"><span>만날 장소·상세 주소 <span className="field-hint">(선택)</span></span>
          <input value={draft.meeting} maxLength={120} placeholder="예: 강남역 2번 출구"
            onChange={(event) => update('meeting', event.target.value)} />
          <small className="field-hint">상세 주소는 공개 매물에 표시하지 않아요.</small>
        </label>}
      </section>
    </div>
    <aside className="mp-sale-aside">
      <section className="panel mp-sale-panel">
        <h2>게시까지 3단계</h2>
        <ol className="mp-sale-steps">
          <li aria-current="step"><span>1</span><div><strong>상품 정보 작성</strong><small>사진, 가격, 거래 방식 입력</small></div></li>
          <li><span>2</span><div><strong>인증샷 제출</strong><small>챌린지 코드를 적어 실물과 함께 촬영</small></div></li>
          <li><span>3</span><div><strong>검수 결과 확인</strong><small>승인되면 매물이 공개돼요</small></div></li>
        </ol>
      </section>
      <section className="panel mp-sale-panel mp-sale-end">
        <p className="eyebrow">작성 중인 매물</p>
        <h2>{draft.title || '상품명을 입력해 주세요'}</h2>
        <strong className="mp-draft-price">{draft.price ? draft.price + '원' : '가격 미입력'}</strong>
        <p className="mp-note">{[draft.tradeMethod === 'DIRECT' ? '직거래' : draft.tradeMethod === 'SAFE' ? '안전거래' : '',
          draft.province, draft.district].filter(Boolean).join(' · ')}</p>
        <button className="button primary lg block" type="button" disabled>인증샷 촬영으로 <ArrowRight size={16} aria-hidden="true" /></button>
        <button className="button block" type="submit">임시 저장</button>
        {saved && <p className="callout success" role="status"><BadgeCheck size={17} aria-hidden="true" /><span className="callout-body">현재 탭에 임시 저장했어요.</span></p>}
        <p className="mp-note">인증샷 검수가 열리면 여기서 바로 제출할 수 있어요. 그때까지는 작성한 내용을 임시 저장해 둘 수 있어요.</p>
        <Link className="text-link mp-sale-price-link" to={draft.categoryCode ? '/prices?category=' + encodeURIComponent(draft.categoryCode) : '/prices'}
          state={{ from: '/sell' }}><TrendingUp size={15} aria-hidden="true" /> 판매 시세 알아보기</Link>
      </section>
    </aside>
  </form>
}

export function SellPage() {
  const auth = useAuth()
  const owner = auth.sessionKey
  return <section>
    <div className="page-heading"><h1>매물 등록</h1><p>상품 정보를 작성하고 인증샷 검증을 통과하면 매물이 공개돼요.</p></div>
    {!auth.ready ? <p className="mp-loading" role="status">로그인 상태를 확인하는 중입니다.</p> : auth.authenticated
      ? <DraftForm key={owner} owner={owner} />
      : <SignInPrompt icon={<Package size={26} aria-hidden="true" />} title="로그인하면 상품 정보를 작성할 수 있어요." from="/sell">가입은 1분이면 끝나요. 인증샷으로 확인된 매물은 더 빨리 팔려요.</SignInPrompt>}
  </section>
}
