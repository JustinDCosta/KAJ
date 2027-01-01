// Send people who already use KAJ straight to the app
try {
  if (localStorage.getItem('kaj.in') && location.pathname === '/' && !location.hash && document.referrer.indexOf(location.origin) !== 0)
    location.replace('/app')
} catch {}
