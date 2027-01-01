// Creates the secrets for the server
import { webcrypto } from 'node:crypto'

/** `contact` is a mailto: or https: address for the push services */
export async function makeSecrets(contact) {
  const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const { kty, crv, x, y, d } = await webcrypto.subtle.exportKey('jwk', pair.privateKey)
  return {
    PEPPER: Buffer.from(webcrypto.getRandomValues(new Uint8Array(32))).toString('base64url'),
    VAPID_KEY: JSON.stringify({ kty, crv, x, y, d }),
    VAPID_CONTACT: contact,
  }
}
