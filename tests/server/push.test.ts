import { describe, expect, it } from 'vitest'
import { fromBase64Url, toBase64Url } from '../../server/crypto'
import { encrypt, isPushService, publicKeyOf } from '../../server/push'

describe('message encryption', () => {
  it('reproduces the example in RFC 8291', async () => {
    const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
    const raw = fromBase64Url(pub)
    const jwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)) }
    const alg = { name: 'ECDH', namedCurve: 'P-256' }
    const d = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'
    const keys = {
      privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d }, alg, true, ['deriveBits']),
      publicKey: await crypto.subtle.importKey('jwk', jwk, alg, true, []),
    }
    const out = await encrypt(
      'When I grow up, I want to be a watermelon',
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      'BTBZMqHH6r4Tts7J_aSIgg',
      { salt: fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw'), keys },
    )
    expect(toBase64Url(out)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    )
    expect(publicKeyOf(JSON.stringify({ ...jwk, d }))).toBe(pub)
  })
})

it('only posts to real push services', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://web.push.apple.com/Qx',
    'https://wns2-par02p.notify.windows.com/w/?token=x',
  ])
    expect(isPushService(ok), ok).toBe(true)
  for (const bad of [
    'http://fcm.googleapis.com/x',
    'https://fcm.googleapis.com.evil.com/x',
    'https://evilpush.apple.com.x/',
    'https://notpush.apple.community/',
    'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x',
    'https://169.254.169.254/latest',
    'https://localhost/x',
    'nonsense',
  ])
    expect(isPushService(bad), bad).toBe(false)
})
