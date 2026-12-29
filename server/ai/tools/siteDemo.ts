export type SiteStack = 'html' | 'react' | 'vue' | 'next' | 'svelte'

type Car = {
  name: string
  type: string
  year: string
  fuel: string
  price: string
  tone: string
}

const CARS: Car[] = [
  { name: 'Apex GT', type: 'SUV', year: '2026', fuel: 'Petrol', price: 'Rs 42.5 Lakh', tone: '#3d4c63' },
  { name: 'Nova Sedan', type: 'Sedan', year: '2025', fuel: 'Hybrid', price: 'Rs 18.9 Lakh', tone: '#6b4a3a' },
  { name: 'Pulse Hatch', type: 'Hatchback', year: '2025', fuel: 'Petrol', price: 'Rs 9.4 Lakh', tone: '#2f5d50' },
  { name: 'Ridge EV', type: 'SUV', year: '2026', fuel: 'Electric', price: 'Rs 28.2 Lakh', tone: '#1f3b57' }
]

export function siteStackFromQuestion(question: string): SiteStack {
  if (/\bnext(?:\.?js)?\b/i.test(question)) return 'next'
  if (/\breact\b/i.test(question)) return 'react'
  if (/\bvue\b/i.test(question)) return 'vue'
  if (/\bsvelte\b/i.test(question)) return 'svelte'
  return 'html'
}

export function isWebsiteDemoRequest(question: string): boolean {
  return /\b(website|webpage|site|demo|coffee|cafe|restaurant|shop|store|portfolio|hotel|gym|clinic|salon|car|showroom|suv|sedan)\b/i.test(
    question
  )
}

function showroomCss(): string {
  return `* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #f4f1ea; background: #10141b; }
a { color: inherit; text-decoration: none; }
button, input, textarea, select { font: inherit; }
.wrap { width: min(1120px, calc(100% - 40px)); margin: 0 auto; }
header { position: sticky; top: 0; z-index: 5; background: rgba(16, 20, 27, 0.94); border-bottom: 1px solid rgba(255,255,255,0.08); }
.bar { display: flex; justify-content: space-between; align-items: center; min-height: 72px; gap: 16px; }
.brand { font-size: 22px; font-weight: 700; letter-spacing: 0.04em; }
nav { display: flex; gap: 18px; align-items: center; }
nav a { font-size: 14px; color: #d7d2c8; }
nav a.is-active, nav a:hover { color: #fff; }
.hero { padding: 84px 0 56px; background: linear-gradient(160deg, #1a2230, #10141b 62%); }
.kicker { letter-spacing: 0.16em; text-transform: uppercase; font-size: 12px; color: #d7a15a; }
h1 { font-size: clamp(40px, 7vw, 72px); line-height: 0.95; margin: 12px 0 16px; max-width: 12ch; }
.lead { max-width: 46ch; font-size: 18px; line-height: 1.5; color: #d7d2c8; }
.cta, .ghost { display: inline-block; margin-top: 24px; border: 0; border-radius: 10px; padding: 12px 18px; cursor: pointer; }
.cta { background: #d7a15a; color: #16120c; font-weight: 700; }
.ghost { background: transparent; color: #fff; border: 1px solid rgba(255,255,255,0.2); margin-left: 10px; }
.section { padding: 36px 0 56px; }
.section h2 { font-size: 32px; margin: 0 0 18px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 18px; }
.card { background: #171d27; border-radius: 18px; overflow: hidden; border: 1px solid rgba(255,255,255,0.06); }
.art { height: 160px; }
.card-body { padding: 16px; }
.card h3 { margin: 0 0 8px; font-size: 22px; }
.meta, .note { margin: 0 0 12px; color: #b7b1a6; font-size: 14px; }
.row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.price { font-weight: 700; color: #d7a15a; }
.view { background: #d7a15a; color: #16120c; border: 0; border-radius: 10px; padding: 10px 14px; cursor: pointer; font-weight: 700; }
.filters { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 18px; }
.filters button { background: #171d27; color: #fff; border: 1px solid rgba(255,255,255,0.12); border-radius: 999px; padding: 8px 14px; cursor: pointer; }
.filters button.is-active { background: #d7a15a; color: #16120c; border-color: #d7a15a; }
.panel { background: #171d27; border-radius: 18px; padding: 22px; border: 1px solid rgba(255,255,255,0.06); }
.split { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 24px; }
form { display: grid; gap: 10px; max-width: 460px; }
input, textarea, select { padding: 12px; border: 1px solid rgba(255,255,255,0.12); border-radius: 10px; background: #10141b; color: #fff; }
footer { padding: 28px 0 40px; color: #9d978c; }
@media (max-width: 720px) {
  nav { display: none; }
  .split { grid-template-columns: 1fr; }
  .ghost { margin-left: 0; }
}
`
}

function headerHtml(brand: string, page: string): string {
  const link = (href: string, label: string, id: string): string =>
    `<a href="${href}"${page === id ? ' class="is-active"' : ''}>${label}</a>`
  return `<header>
      <div class="wrap bar">
        <a class="brand" href="index.html">${brand}</a>
        <nav>
          ${link('index.html', 'Home', 'home')}
          ${link('inventory.html', 'Inventory', 'inventory')}
          ${link('services.html', 'Services', 'services')}
          ${link('about.html', 'About', 'about')}
          ${link('contact.html', 'Contact', 'contact')}
        </nav>
      </div>
    </header>`
}

function carCards(cars: Car[]): string {
  return cars
    .map(
      (car) => `        <article class="card" data-type="${car.type}">
          <div class="art" style="background: linear-gradient(160deg, ${car.tone}, #0c1016);"></div>
          <div class="card-body">
            <h3>${car.name}</h3>
            <p class="meta">${car.year} · ${car.type} · ${car.fuel}</p>
            <div class="row">
              <span class="price">${car.price}</span>
              <a class="view" href="contact.html">Book visit</a>
            </div>
          </div>
        </article>`
    )
    .join('\n')
}

function pageShell(brand: string, page: string, title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title} · ${brand}</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    ${headerHtml(brand, page)}
    ${body}
    <footer class="wrap">${brand} car showroom. Demo website.</footer>
    <script src="script.js"></script>
  </body>
</html>
`
}

function homePage(brand: string): string {
  return pageShell(
    brand,
    'home',
    'Home',
    `<main>
      <section class="hero">
        <div class="wrap">
          <p class="kicker">Now open for visits</p>
          <h1>Find the car that fits your road.</h1>
          <p class="lead">${brand} is a car showroom demo with inventory, services, and a visit booking form.</p>
          <a class="cta" href="inventory.html">View inventory</a>
          <a class="ghost" href="contact.html">Book a visit</a>
        </div>
      </section>
      <section class="section wrap">
        <h2>Featured cars</h2>
        <div class="grid">
${carCards(CARS.slice(0, 3))}
        </div>
      </section>
      <section class="section wrap split">
        <div class="panel">
          <h2>Why visit ${brand}</h2>
          <p class="lead">Walk the floor, compare trims, and book a test drive with a showroom advisor.</p>
        </div>
        <div class="panel">
          <h2>Today on the floor</h2>
          <p class="lead">SUV, sedan, hatchback, and electric models are ready to view.</p>
        </div>
      </section>
    </main>`
  )
}

function inventoryPage(brand: string): string {
  return pageShell(
    brand,
    'inventory',
    'Inventory',
    `<main class="section wrap">
      <h1>Inventory</h1>
      <p class="lead">Filter the floor by body type, then book a visit for the car you want to see.</p>
      <div class="filters">
        <button type="button" class="is-active" data-filter="All">All</button>
        <button type="button" data-filter="SUV">SUV</button>
        <button type="button" data-filter="Sedan">Sedan</button>
        <button type="button" data-filter="Hatchback">Hatchback</button>
      </div>
      <div class="grid" id="inventory-grid">
${carCards(CARS)}
      </div>
    </main>`
  )
}

function servicesPage(brand: string): string {
  return pageShell(
    brand,
    'services',
    'Services',
    `<main class="section wrap">
      <h1>Services</h1>
      <div class="grid">
        <article class="panel"><h2>Test drive</h2><p class="lead">Book a slot and drive the car before you decide.</p></article>
        <article class="panel"><h2>Finance</h2><p class="lead">Ask for a monthly plan that matches your budget.</p></article>
        <article class="panel"><h2>Trade-in</h2><p class="lead">Bring your current car for a same-day valuation.</p></article>
        <article class="panel"><h2>After-sales</h2><p class="lead">Service booking and genuine parts after delivery.</p></article>
      </div>
    </main>`
  )
}

function aboutPage(brand: string): string {
  return pageShell(
    brand,
    'about',
    'About',
    `<main class="section wrap split">
      <div>
        <p class="kicker">The showroom</p>
        <h1>About ${brand}</h1>
        <p class="lead">${brand} is a car showroom demo with a full floor, service desk, and visit booking.</p>
      </div>
      <div class="panel">
        <h2>Visit hours</h2>
        <p class="lead">Monday to Saturday, 10:00 to 19:00.</p>
        <p class="lead">Sunday, 11:00 to 17:00.</p>
        <h2>Location</h2>
        <p class="lead">Showroom Road, City Center.</p>
      </div>
    </main>`
  )
}

function contactPage(brand: string): string {
  return pageShell(
    brand,
    'contact',
    'Contact',
    `<main class="section wrap split">
      <div>
        <h1>Book a visit</h1>
        <p class="lead">Share your details and the team will confirm a showroom slot.</p>
        <form id="visit-form">
          <input name="name" placeholder="Name" required />
          <input name="phone" placeholder="Phone" required />
          <select name="car">
            <option>Apex GT</option>
            <option>Nova Sedan</option>
            <option>Pulse Hatch</option>
            <option>Ridge EV</option>
          </select>
          <textarea name="message" rows="4" placeholder="Preferred day" required></textarea>
          <button class="cta" type="submit">Send request</button>
        </form>
        <p id="status"></p>
      </div>
      <div class="panel">
        <h2>Showroom desk</h2>
        <p class="lead">Phone: +91 90000 00000</p>
        <p class="lead">Email: visit@showroom.demo</p>
      </div>
    </main>`
  )
}

function showroomJs(): string {
  return `document.querySelectorAll('[data-filter]').forEach((button) => {
  button.addEventListener('click', () => {
    const filter = button.getAttribute('data-filter') || 'All'
    document.querySelectorAll('[data-filter]').forEach((item) => item.classList.remove('is-active'))
    button.classList.add('is-active')
    document.querySelectorAll('#inventory-grid .card').forEach((card) => {
      const type = card.getAttribute('data-type')
      card.hidden = filter !== 'All' && type !== filter
    })
  })
})

document.getElementById('visit-form')?.addEventListener('submit', (event) => {
  event.preventDefault()
  const status = document.getElementById('status')
  if (status) status.textContent = 'Visit request received. The showroom desk will confirm the slot.'
})
`
}

function reactShowroom(brand: string): string {
  const cars = JSON.stringify(CARS, null, 2)
  return `import { useMemo, useState } from 'react'
import './site.css'

const cars = ${cars}
const pages = ['Home', 'Inventory', 'Services', 'About', 'Contact']

export default function App() {
  const [page, setPage] = useState('Home')
  const [filter, setFilter] = useState('All')
  const [status, setStatus] = useState('')
  const visible = useMemo(
    () => cars.filter((car) => filter === 'All' || car.type === filter),
    [filter]
  )

  return (
    <>
      <header>
        <div className="wrap bar">
          <button className="brand" type="button" onClick={() => setPage('Home')}>${brand}</button>
          <nav>
            {pages.map((item) => (
              <a
                key={item}
                href={'#' + item.toLowerCase()}
                className={page === item ? 'is-active' : ''}
                onClick={(event) => {
                  event.preventDefault()
                  setPage(item)
                }}
              >
                {item}
              </a>
            ))}
          </nav>
        </div>
      </header>
      {page === 'Home' && (
        <main>
          <section className="hero">
            <div className="wrap">
              <p className="kicker">Now open for visits</p>
              <h1>Find the car that fits your road.</h1>
              <p className="lead">${brand} is a car showroom demo with inventory, services, and a visit booking form.</p>
              <button className="cta" type="button" onClick={() => setPage('Inventory')}>View inventory</button>
              <button className="ghost" type="button" onClick={() => setPage('Contact')}>Book a visit</button>
            </div>
          </section>
          <section className="section wrap">
            <h2>Featured cars</h2>
            <div className="grid">
              {cars.slice(0, 3).map((car) => (
                <article className="card" key={car.name}>
                  <div className="art" style={{ background: 'linear-gradient(160deg, ' + car.tone + ', #0c1016)' }} />
                  <div className="card-body">
                    <h3>{car.name}</h3>
                    <p className="meta">{car.year} · {car.type} · {car.fuel}</p>
                    <div className="row">
                      <span className="price">{car.price}</span>
                      <button className="view" type="button" onClick={() => setPage('Contact')}>Book visit</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </main>
      )}
      {page === 'Inventory' && (
        <main className="section wrap">
          <h1>Inventory</h1>
          <div className="filters">
            {['All', 'SUV', 'Sedan', 'Hatchback'].map((item) => (
              <button key={item} type="button" className={filter === item ? 'is-active' : ''} onClick={() => setFilter(item)}>{item}</button>
            ))}
          </div>
          <div className="grid">
            {visible.map((car) => (
              <article className="card" key={car.name}>
                <div className="art" style={{ background: 'linear-gradient(160deg, ' + car.tone + ', #0c1016)' }} />
                <div className="card-body">
                  <h3>{car.name}</h3>
                  <p className="meta">{car.year} · {car.type} · {car.fuel}</p>
                  <div className="row">
                    <span className="price">{car.price}</span>
                    <button className="view" type="button" onClick={() => setPage('Contact')}>Book visit</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </main>
      )}
      {page === 'Services' && (
        <main className="section wrap">
          <h1>Services</h1>
          <div className="grid">
            <article className="panel"><h2>Test drive</h2><p className="lead">Book a slot and drive the car before you decide.</p></article>
            <article className="panel"><h2>Finance</h2><p className="lead">Ask for a monthly plan that matches your budget.</p></article>
            <article className="panel"><h2>Trade-in</h2><p className="lead">Bring your current car for a same-day valuation.</p></article>
            <article className="panel"><h2>After-sales</h2><p className="lead">Service booking and genuine parts after delivery.</p></article>
          </div>
        </main>
      )}
      {page === 'About' && (
        <main className="section wrap split">
          <div>
            <p className="kicker">The showroom</p>
            <h1>About ${brand}</h1>
            <p className="lead">${brand} is a car showroom demo with a full floor, service desk, and visit booking.</p>
          </div>
          <div className="panel">
            <h2>Visit hours</h2>
            <p className="lead">Monday to Saturday, 10:00 to 19:00.</p>
            <p className="lead">Sunday, 11:00 to 17:00.</p>
          </div>
        </main>
      )}
      {page === 'Contact' && (
        <main className="section wrap">
          <h1>Book a visit</h1>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              setStatus('Visit request received. The showroom desk will confirm the slot.')
            }}
          >
            <input name="name" placeholder="Name" required />
            <input name="phone" placeholder="Phone" required />
            <select name="car" defaultValue="Apex GT">
              <option>Apex GT</option>
              <option>Nova Sedan</option>
              <option>Pulse Hatch</option>
              <option>Ridge EV</option>
            </select>
            <textarea name="message" rows={4} placeholder="Preferred day" required />
            <button className="cta" type="submit">Send request</button>
          </form>
          <p>{status}</p>
        </main>
      )}
      <footer className="wrap">${brand} car showroom. Demo website.</footer>
    </>
  )
}
`
}

export function completeSiteFiles(
  question: string,
  name: string
): Array<{ path: string; content: string }> {
  const brand = name
  const stack = siteStackFromQuestion(question)
  const css = showroomCss()

  if (stack === 'react') {
    return [
      { path: 'src/App.jsx', content: reactShowroom(brand) },
      { path: 'src/site.css', content: css },
      {
        path: 'src/main.jsx',
        content: `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './site.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
`
      },
      { path: 'src/index.css', content: '/* Showroom styles live in site.css */\n' }
    ]
  }

  return [
    { path: 'index.html', content: homePage(brand) },
    { path: 'inventory.html', content: inventoryPage(brand) },
    { path: 'services.html', content: servicesPage(brand) },
    { path: 'about.html', content: aboutPage(brand) },
    { path: 'contact.html', content: contactPage(brand) },
    { path: 'style.css', content: css },
    { path: 'script.js', content: showroomJs() },
    {
      path: 'README.md',
      content: `# ${brand}\n\nCar showroom demo website.\n\nOpen \`index.html\` in a browser.\n`
    }
  ]
}
