import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { identityMock } from './test/identity-mock'

vi.mock('@netlify/identity', () => import('./test/identity-mock'))

beforeEach(() => identityMock.reset())
afterEach(() => cleanup())
