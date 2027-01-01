import '@fontsource-variable/archivo/wdth.css'
import '../app/style.css'
import './site.css'

const night = matchMedia('(prefers-color-scheme: dark)')
const paint = () => (document.documentElement.dataset.theme = night.matches ? 'dark' : 'light')
paint()
night.addEventListener('change', paint)
