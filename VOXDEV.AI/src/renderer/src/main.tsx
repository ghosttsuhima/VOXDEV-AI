import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import TitleBar from './components/TitleBar'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="app-root">
      <TitleBar />
      <App />
    </div>
  </StrictMode>
)
