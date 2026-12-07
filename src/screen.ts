import { useSyncExternalStore } from 'react'

const NARROW = '(max-width: 760px)'

/**
 * 좁은 화면(휴대폰)인지. CSS만으로 못 하는 배치에 쓴다: 주요 메뉴를 넓으면 위쪽 한 줄, 좁으면 아래쪽 탭으로
 * 한 번만 그리고(같은 이름의 메뉴가 둘이 되지 않게), 좁은 화면에서는 필터를 접어 둔다.
 */
export function useNarrowScreen() {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(NARROW)
      query.addEventListener('change', notify)
      return () => query.removeEventListener('change', notify)
    },
    () => window.matchMedia(NARROW).matches,
    () => false,
  )
}

const DAY = 86_400_000
const shortDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' })
const fullDate = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' })

/** '방금 전', '3시간 전', '2일 전'. 일주일이 넘으면 날짜로 쓴다(올해가 아니면 연도까지). */
export function timeAgo(iso: string, now = Date.now()) {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const passed = Math.max(0, now - then)
  if (passed < 60_000) return '방금 전'
  if (passed < 3_600_000) return Math.floor(passed / 60_000) + '분 전'
  if (passed < DAY) return Math.floor(passed / 3_600_000) + '시간 전'
  if (passed < 7 * DAY) return Math.floor(passed / DAY) + '일 전'
  const sameYear = new Date(then).getFullYear() === new Date(now).getFullYear()
  return (sameYear ? shortDate : fullDate).format(new Date(then))
}
