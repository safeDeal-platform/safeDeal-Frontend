// 공통 스타일을 가장 먼저 불러와야 화면별 CSS가 그 위에 덮어쓸 수 있다.
import './styles.css'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { App } from './App'
import { AuthProvider } from './auth'
import { loadBodyFont } from './font'

loadBodyFont()

// A data router is what makes useBlocker work (the edit screen asks before in-app navigation drops edits).
// One catch-all route keeps every path, the 404 page and location.state inside App's own <Routes>.
const router = createBrowserRouter([
  { path: '*', element: <AuthProvider><App /></AuthProvider> },
])

createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />)
