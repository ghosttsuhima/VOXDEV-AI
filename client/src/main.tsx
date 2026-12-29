import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import TitleBar from './components/TitleBar'

const isIdeWindow = new URLSearchParams(window.location.search).get('view') === 'ide'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="app-root">
      {isIdeWindow ? null : <TitleBar />}
      <App />
    </div>
  </StrictMode>
)
