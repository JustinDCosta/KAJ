// Pages on the website
import { API } from './net'

export const site = (page: 'privacy' | 'terms' | 'delete-account'): string => `${API}/${page}`
